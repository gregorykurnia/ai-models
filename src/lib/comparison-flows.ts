import { readBrowserCopy, removeBrowserCopy, replaceBrowserCopy } from "./browser-suitability-tasks";
import { ComparisonConflictError, ComparisonNotFoundError, createComparisonApi, NoAnswerError, type ComparisonApi } from "./comparison-api";
import { asOwnCopy, comparisonContent, needsCostOrIdentity, withCostsAndIdentity } from "./comparison-draft";
import type { PlannerData, SavedComparison } from "./suitability-storage";
import { markDeletedCopy, SharedServiceUnavailableError, SharedTaskDeletedError } from "./suitability-task-deletion";

/**
 * Saving, opening, picking and deleting one comparison, across the shared database and this browser.
 * A version is `updated_at`. One rule for clashes: a save never replaces a version this editor didn't load.
 * The edit is then kept in this browser as a comparison of its own.
 */
export type OpenComparison = {
  comparison: SavedComparison;
  /** Where this version is. A "browser" one can be a newer edit of a shared one. */
  place: "shared" | "browser";
  /** The shared version a save or delete may replace. Null: there is none. Undefined: it didn't load. */
  shared: string | null | undefined;
  /** The version of this browser's copy, when this editor loaded or wrote it. */
  inBrowser: string | null;
};
export type SaveResult = {
  status: "shared" | "browser-only" | "kept-as-copy" | "deleted-elsewhere" | "not-saved";
  /** What to show and edit next. After "not-saved", the last confirmed one, or null for a new draft. */
  open: OpenComparison | null;
  /** Why it isn't shared, in the server's or the browser's words. */
  reason: string | null;
};
export type OpenResult = { oldListDamaged: boolean } & (
  /** `sharedProblem` says why the shared one didn't load when the browser's copy opened instead. */
  | { status: "opened"; open: OpenComparison; sharedProblem: string | null }
  | { status: "not-found" }
  | { status: "not-loaded"; reason: string }
  /** The page was left first. Nothing was changed. */
  | { status: "left" });
export type DeleteResult = { status: "deleted" } | { status: "changed" | "not-deleted"; open: OpenComparison; reason: string };

export type BrowserCopies = { read: typeof readBrowserCopy; replace: typeof replaceBrowserCopy; remove: typeof removeBrowserCopy };
type Sent = { kind: "shared"; comparison: SavedComparison } | { kind: "changed" | "deleted" | "refused"; reason: string };

const versionOf = (comparison: SavedComparison) => comparison.task.updated_at;
const isNewer = (left: string, right: string) => Date.parse(left) > Date.parse(right);
const reasonOf = (cause: unknown) => cause instanceof Error && cause.message ? cause.message : "Something went wrong.";
const CHANGED = "This comparison was changed somewhere else.";

export function createComparisonFlows({ api = createComparisonApi(), browser = { read: readBrowserCopy, replace: replaceBrowserCopy, remove: removeBrowserCopy }, now = Date.now }: {
  api?: Pick<ComparisonApi, "save" | "read" | "remove" | "assignCategory">; browser?: BrowserCopies; now?: () => number;
} = {}) {
  /** The last action on each comparison: they run one after the other. */
  const turns = new Map<string, Promise<unknown>>();
  /** The save under way, so pressing Save twice is one save. */
  const saving = new Map<string, { content: string; onlyBrowser: boolean; result: Promise<SaveResult> }>();
  /** Versions this tab sent without a clear yes. They may still have landed, and are this editor's own. */
  const unanswered = new Map<string, Set<string>>();
  /** What each version became in this tab, for an action that still holds the version before it. */
  const followed = new Map<string, { content: string; result: SaveResult & { open: OpenComparison }; oneField: boolean }>();
  let saidDamaged = false;

  // A category move advances its revision even if the server clock repeats the editor's timestamp.
  const stepKey = (id: string, open: OpenComparison | null) => `${id} ${open ? versionOf(open.comparison) : ""} ${open?.comparison.category_revision ?? 0}`;
  function catchUp(id: string, open: OpenComparison | null) {
    let oneField = true, step = followed.get(stepKey(id, open));
    while (step) {
      open = step.result.open;
      oneField &&= step.oneField;
      step = followed.get(stepKey(open.comparison.task.id, open));
    }
    return { open, oneField };
  }
  function inTurn<T>(id: string, action: () => Promise<T>): Promise<T> {
    const turn = (turns.get(id) ?? Promise.resolve()).then(action);
    const done = turn.then(() => {}, () => {}).then(() => { if (turns.get(id) === done) turns.delete(id); });
    turns.set(id, done);
    return turn;
  }
  /** Later than every version it follows, also when this device's clock runs behind. */
  function dated(comparison: SavedComparison, open: OpenComparison | null): SavedComparison {
    const seen = [...(open ? [versionOf(open.comparison), open.shared, open.inBrowser] : []), ...(unanswered.get(comparison.task.id) ?? [])];
    const updated_at = new Date(Math.max(now(), ...seen.flatMap(version => version ? [Date.parse(version) + 1] : []))).toISOString();
    return { ...comparison, task: { ...comparison.task, updated_at } };
  }

  /** Sends a version, and finds out what happened when there is no clear yes. */
  async function send(comparison: SavedComparison, open: OpenComparison | null): Promise<Sent> {
    const { id, updated_at: version } = comparison.task;
    const own = unanswered.get(id) ?? new Set<string>();
    const isOwn = (stored: string) => own.has(stored) || (!!open && stored === versionOf(open.comparison));
    let next = comparison, expected = open ? open.shared : null;
    if (expected === undefined) {
      try {
        const stored = await api.read(id);
        if (isNewer(versionOf(stored), versionOf(open!.comparison))) return { kind: "changed", reason: CHANGED };
        expected = versionOf(stored);
      } catch (cause) {
        if (!(cause instanceof ComparisonNotFoundError)) return { kind: "refused", reason: reasonOf(cause) };
        expected = null;
      }
    }
    unanswered.set(id, own.add(version));
    for (let again = false; ; again = true) {
      try {
        const answer = await api.save(next, expected);
        unanswered.delete(id);
        return { kind: "shared", comparison: { ...next, ...answer } };
      } catch (cause) {
        const reason = reasonOf(cause);
        if (cause instanceof SharedTaskDeletedError) { unanswered.delete(id); return { kind: "deleted", reason }; }
        if (cause instanceof SharedServiceUnavailableError) return { kind: "refused", reason };
        const conflict = cause instanceof ComparisonConflictError;
        if (!conflict && !(cause instanceof NoAnswerError)) { own.delete(version); return { kind: "refused", reason }; }
        let stored: SavedComparison;
        try { stored = await api.read(id); }
        catch (unread) {
          // It was there when this editor loaded it.
          if (unread instanceof ComparisonNotFoundError && expected !== null) { unanswered.delete(id); return { kind: "deleted", reason: reasonOf(unread) }; }
          return { kind: "refused", reason };
        }
        const found = versionOf(stored), revision = stored.category_revision ?? 0;
        if (found === version) {
          unanswered.delete(id);
          // Two editors can stamp different changes in the same millisecond.
          if (comparisonContent(stored) !== comparisonContent(next)) return { kind: "changed", reason: CHANGED };
          return { kind: "shared", comparison: { ...next, category_revision: revision, category_name: stored.category_name ?? null } };
        }
        if (conflict && !again && found !== expected && isOwn(found)) {
          // An earlier save of this editor landed after all, so this one follows it.
          expected = found;
          next = { ...next, category_revision: revision };
          continue;
        }
        // The version it expected is still there: the server had another reason, or never got the request.
        if (found === expected && (!conflict || revision === (next.category_revision ?? 0))) {
          if (conflict) own.delete(version);
          return { kind: "refused", reason };
        }
        if (!conflict && isOwn(found)) return { kind: "refused", reason };
        own.delete(version);
        return { kind: "changed", reason: conflict ? reason : CHANGED };
      }
    }
  }

  /** Moves the shared comparison, not a version of it. What someone else changed in the meantime stays, and is what comes back. */
  async function sendCategory(next: SavedComparison, open: OpenComparison): Promise<Sent> {
    const { id } = next.task, wanted = next.category_id ?? null, revision = open.comparison.category_revision ?? 0;
    let problem: unknown;
    try { await api.assignCategory(id, wanted, revision); } catch (cause) { problem = cause; }
    try {
      const stored = await api.read(id);
      // A lost answer to a move that landed looks like this too.
      if ((stored.category_id ?? null) === wanted && (!problem || stored.category_revision === revision + 1)) return { kind: "shared", comparison: stored };
      return { kind: "refused", reason: problem ? reasonOf(problem) : CHANGED };
    } catch (cause) {
      return { kind: cause instanceof ComparisonNotFoundError ? "deleted" : "refused", reason: reasonOf(problem ?? cause) };
    }
  }

  /** `mode` "field" is one change to a shared comparison, which isn't kept in this browser if the server refuses it. */
  async function store(next: SavedComparison, open: OpenComparison | null, mode: "everyone" | "browser" | "field", deliver: () => Promise<Sent> = () => send(next, open)): Promise<SaveResult> {
    const { id, updated_at: version } = next.task;
    const inBrowser = open?.inBrowser ?? null;
    const asCopy = (copy: SavedComparison, reason: string): SaveResult =>
      ({ status: "kept-as-copy", reason, open: { comparison: copy, place: "browser", shared: null, inBrowser: versionOf(copy) } });
    let kept: SavedComparison | null = null, browserReason = "";
    /** Under its own id, unless another tab saved a copy there that this editor didn't load. */
    const keep = async (comparison: SavedComparison, expected: string | null) => {
      try {
        if (await browser.replace(comparison, expected) === "saved") return comparison;
        const copy = asOwnCopy(comparison);
        if (await browser.replace(copy, null) === "saved") return copy;
      } catch (cause) { browserReason = reasonOf(cause); }
      return null;
    };
    const notSaved = (reason: string): SaveResult => ({ status: "not-saved", open, reason: [reason, browserReason].filter(Boolean).join(" ") });

    if (mode !== "field") kept = await keep(next, inBrowser);
    // A comparison deleted for everyone isn't brought back, so it's only kept here.
    if (mode === "browser" || next.shared_deleted_at) {
      if (!kept) return notSaved("");
      if (kept !== next) return asCopy(kept, CHANGED);
      return { status: next.shared_deleted_at ? "deleted-elsewhere" : "browser-only", reason: null,
        open: { comparison: next, place: "browser", shared: open ? open.shared : null, inBrowser: version } };
    }

    const sent = await deliver();
    if (sent.kind === "shared") {
      let left: string | null = null;
      try {
        if (kept && kept !== next) await browser.remove(kept.task.id, [version]);
        else await browser.remove(id, inBrowser ? [version, inBrowser] : [version]);
      } catch { left = kept === next ? version : inBrowser; } // Opening it again clears it.
      return { status: "shared", reason: null, open: { comparison: sent.comparison, place: "shared", shared: versionOf(sent.comparison), inBrowser: left } };
    }
    if (sent.kind === "deleted") {
      if (kept && kept !== next) return asCopy(kept, sent.reason);
      const marked = markDeletedCopy(next, new Date(now()).toISOString());
      const copy = await keep(marked, kept ? version : inBrowser);
      if (copy && copy !== marked) return asCopy(copy, sent.reason);
      if (!copy && !kept) return notSaved(sent.reason);
      // Without the mark the next save learns of the deletion again.
      return { status: "deleted-elsewhere", reason: sent.reason, open: { comparison: copy ?? next, place: "browser", shared: null, inBrowser: version } };
    }
    if (sent.kind === "changed") {
      if (kept && kept !== next) return asCopy(kept, sent.reason);
      const copy = asOwnCopy(next);
      try { if (await browser.replace(copy, null, kept ?? undefined) === "saved") return asCopy(copy, sent.reason); }
      catch (cause) { browserReason = reasonOf(cause); }
    }
    if (!kept || mode === "field") return notSaved(sent.reason);
    if (kept !== next) return asCopy(kept, sent.reason);
    return { status: "browser-only", reason: sent.reason, open: { comparison: next, place: "browser", shared: open ? open.shared : null, inBrowser: version } };
  }
  function follow(id: string, open: OpenComparison | null, content: string, result: SaveResult, oneField = false): SaveResult {
    if (result.status !== "not-saved" && result.open) followed.set(stepKey(id, open), { content, result: { ...result, open: result.open }, oneField });
    return result;
  }

  return {
    /** Only carry a confirmed change from this tab, never a version fetched along with someone else's edit. */
    follows(given: OpenComparison, next: OpenComparison) {
      return followed.get(stepKey(given.comparison.task.id, given))?.result.open === next;
    },

    /**
     * Saves what `buildComparison` made. `given` is the comparison the form was opened with, or null for a new one.
     * `onlyBrowser` ("Keep in this browser") makes no request of any kind.
     */
    save(given: OpenComparison | null, wanted: SavedComparison, { onlyBrowser = false } = {}): Promise<SaveResult> {
      const { id } = wanted.task, content = comparisonContent(wanted), from = stepKey(id, given);
      const busy = saving.get(from);
      if (busy?.content === content && busy.onlyBrowser === onlyBrowser) return busy.result;
      const result = inTurn(id, async () => {
        const done = followed.get(from);
        // Pressed again after it was done. One that reached only this browser is tried again.
        const { open, oneField } = catchUp(id, given);
        if (done && done.result.open === open && done.content === content && !done.oneField && (done.result.status !== "browser-only" || onlyBrowser)) return done.result;
        let next = wanted;
        if (open && open !== given) {
          const { task } = open.comparison, before = given?.comparison.task.implementor_model_id ?? null;
          if (task.id !== id) next = asOwnCopy(next, task.id);
          // A category or a pick chosen after the form was opened stays, unless the form has one of its own.
          if (oneField && (next.category_id ?? null) === (given?.comparison.category_id ?? null))
            next = { ...next, category_id: open.comparison.category_id ?? null, category_name: open.comparison.category_name ?? null };
          if (oneField && (next.task.implementor_model_id ?? null) === before && (!task.implementor_model_id || next.task.candidate_model_ids.includes(task.implementor_model_id)))
            next = { ...next, task: { ...next.task, implementor_model_id: task.implementor_model_id ?? null } };
        }
        const { shared_deleted_at: _marker, ...unmarked } = next, marker = open?.comparison.shared_deleted_at;
        next = dated({ ...unmarked, category_revision: open?.comparison.category_revision ?? 0, ...(marker ? { shared_deleted_at: marker } : {}) }, open);
        next = { ...next, task: { ...next.task, last_calculated_at: next.task.updated_at } };
        return follow(next.task.id, open, content, await store(next, open, onlyBrowser ? "browser" : "everyone"));
      });
      const entry = { content, onlyBrowser, result };
      saving.set(from, entry);
      const clear = () => { if (saving.get(from) === entry) saving.delete(from); };
      result.then(clear, clear);
      return result;
    },

    /** Changes the pick of a saved comparison at once, where that comparison is. Null takes it away. */
    setPick(given: OpenComparison, modelId: string | null): Promise<SaveResult> {
      const { id } = given.comparison.task;
      return inTurn(id, async () => {
        const open = catchUp(id, given).open!, { task } = open.comparison;
        if (modelId && !task.candidate_model_ids.includes(modelId)) return { status: "not-saved", open, reason: "This model isn't in the comparison." };
        if ((task.implementor_model_id ?? null) === modelId)
          return { status: open.place === "shared" ? "shared" : open.comparison.shared_deleted_at ? "deleted-elsewhere" : "browser-only", open, reason: null };
        const next = dated({ ...open.comparison, task: { ...task, implementor_model_id: modelId } }, open);
        return follow(task.id, open, comparisonContent(next), await store(next, open, open.place === "browser" ? "browser" : "field"), true);
      });
    },

    /** Moves a saved comparison to a category at once, where that comparison is. Null is "No category". */
    setCategory(given: OpenComparison, category: { id: string; name: string } | null): Promise<SaveResult> {
      const { id } = given.comparison.task, wanted = category?.id ?? null;
      return inTurn(id, async () => {
        const open = catchUp(id, given).open!, { comparison, place } = open, { task } = comparison;
        if ((comparison.category_id ?? null) === wanted)
          return { status: place === "shared" ? "shared" : comparison.shared_deleted_at ? "deleted-elsewhere" : "browser-only", open, reason: null };
        const next = dated({ ...comparison, category_id: wanted, category_name: category?.name ?? null }, open);
        const result = await store(next, open, place === "browser" ? "browser" : "field", place === "browser" ? undefined : () => sendCategory(next, open));
        // If someone else's change came back with it, an edit that never saw that change may not follow this version.
        const same = result.open && comparisonContent({ ...result.open.comparison, category_id: wanted }) === comparisonContent(next);
        return same || result.status !== "shared" ? follow(task.id, open, comparisonContent(next), result, true) : result;
      });
    },

    /** Aborting `left` when the page is left stops it: nothing is written and the answer is "left". */
    open(id: string, { left, currentCandidates }: { left?: AbortSignal; currentCandidates?: () => Promise<PlannerData["candidates"]> } = {}): Promise<OpenResult> {
      return inTurn(id, async (): Promise<OpenResult> => {
        let copy: SavedComparison | null = null, unreadable: string | null = null, damaged = false;
        const gone = () => !!left?.aborted;
        const answer = <T extends object>(result: T) => {
          if (gone()) return { status: "left" as const, oldListDamaged: false };
          const oldListDamaged = damaged && !saidDamaged;
          if (oldListDamaged) saidDamaged = true;
          return { ...result, oldListDamaged };
        };
        if (gone()) return answer({ status: "left" as const });
        try { ({ copy, oldListDamaged: damaged } = await browser.read(id)); } catch (cause) { unreadable = reasonOf(cause); }
        const openCopy = async (found: SavedComparison, shared: string | null | undefined, sharedProblem: string | null) => {
          let comparison = found;
          if (needsCostOrIdentity(found) && currentCandidates && !gone()) {
            try {
              const migrated = withCostsAndIdentity(found, await currentCandidates());
              if (!gone()) { comparison = migrated; await browser.replace(migrated, versionOf(found)); }
            } catch { /* It opens as it is, and gets them another time. */ }
          }
          return answer({ status: "opened" as const, sharedProblem, open: { comparison, place: "browser" as const, shared, inBrowser: versionOf(found) } });
        };

        let shared: SavedComparison;
        try { shared = await api.read(id, left); }
        catch (cause) {
          const missing = cause instanceof ComparisonNotFoundError;
          if (copy) return openCopy(copy, missing ? null : undefined, missing ? null : reasonOf(cause));
          if (missing && !unreadable) return answer({ status: "not-found" as const });
          return answer({ status: "not-loaded" as const, reason: unreadable && missing ? unreadable : reasonOf(cause) });
        }
        const version = versionOf(shared);
        if (copy && isNewer(versionOf(copy), version)) return openCopy(copy, version, null);
        let inBrowser: string | null = null;
        if (copy && versionOf(copy) === version && !gone()) {
          try { await browser.remove(id, [version]); } catch { inBrowser = version; }
        }
        return answer({ status: "opened" as const, sharedProblem: null, open: { comparison: shared, place: "shared" as const, shared: version, inBrowser } });
      });
    },

    /** Deletes the shared one first, only in the version shown, then this browser's copy. */
    remove(given: OpenComparison): Promise<DeleteResult> {
      const { id } = given.comparison.task;
      return inTurn(id, async (): Promise<DeleteResult> => {
        let open = catchUp(id, given).open!;
        const taskId = open.comparison.task.id, shown = versionOf(open.comparison);
        let held: string | null = null;
        try { const { copy } = await browser.read(taskId); held = copy && versionOf(copy); } catch { /* Removing it below says so. */ }
        if (held && isNewer(held, shown)) return { status: "changed", open, reason: CHANGED };
        if (!open.comparison.shared_deleted_at) {
          let expected = open.shared;
          const own = unanswered.get(taskId);
          if (expected === undefined || own?.size) {
            try {
              const found = versionOf(await api.read(taskId));
              if (found !== expected && found !== shown && !own?.has(found)) return { status: "changed", open, reason: CHANGED };
              expected = found;
            } catch (cause) {
              if (!(cause instanceof ComparisonNotFoundError)) return { status: "not-deleted", open, reason: reasonOf(cause) };
              expected = null;
            }
          }
          if (expected !== null) {
            try { await api.remove(taskId, expected); }
            catch (cause) {
              if (cause instanceof ComparisonConflictError) return { status: "changed", open, reason: reasonOf(cause) };
              const isGone = cause instanceof ComparisonNotFoundError || (cause instanceof NoAnswerError
                && await api.read(taskId).then(() => false, unread => unread instanceof ComparisonNotFoundError));
              if (!isGone) return { status: "not-deleted", open, reason: reasonOf(cause) };
            }
          }
          open = { ...open, shared: null };
        }
        try { await browser.remove(taskId, [shown, open.inBrowser, held].filter(version => version !== null)); }
        catch (cause) {
          if (held || open.inBrowser || open.place === "browser") return { status: "not-deleted", open: { ...open, place: "browser" }, reason: reasonOf(cause) };
        }
        unanswered.delete(taskId);
        for (const key of followed.keys()) if (key.startsWith(`${taskId} `)) followed.delete(key);
        return { status: "deleted" };
      });
    },
  };
}
