import { readBrowserCopy, removeBrowserCopy, replaceBrowserCopy } from "./browser-suitability-tasks";
import { ComparisonConflictError, ComparisonNotFoundError, createComparisonApi, NoAnswerError, type CategoryAssignment, type ComparisonApi } from "./comparison-api";
import { asOwnCopy, comparisonContent, movedId, needsCostOrIdentity, withCostsAndIdentity } from "./comparison-draft";
import type { PlannerData, SavedComparison } from "./suitability-storage";
import { markDeletedCopy, SharedServiceUnavailableError, SharedTaskDeletedError } from "./suitability-task-deletion";

/**
 * Saving, opening, picking and deleting one comparison, across the shared database and this browser.
 * A version is `updated_at`. One rule for clashes: a save never replaces a version this editor didn't load.
 * The edit is then kept in this browser as a comparison of its own. After a reload nothing tells which version a
 * browser copy started from, and a later date doesn't either: unless it says the same as the shared one, both stay.
 * What is sent to the server waits under its own id in this browser, so a tab closed halfway leaves a leftover that opening
 * clears. If another tab's edit is there, that one gets its own id first (`movedId`).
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
  /** This browser's copy and the shared one differ. The copy is now a comparison of its own, and the shared one opens under the id asked for. */
  | { status: "kept-as-copy"; open: OpenComparison }
  | { status: "not-found" }
  | { status: "not-loaded"; reason: string }
  /** The page was left first. */
  | { status: "left" });
export type DeleteResult =
  /** `left` is an edit under the same id that wasn't shown, so it's still in this browser. "unread": there is a copy nobody can read. */
  | { status: "deleted"; left: OpenComparison | "unread" | null }
  /** Nothing was deleted. "changed": the shared one isn't the version shown. "edited-here": this browser has an edit that wasn't shown. */
  | { status: "changed" | "edited-here" | "not-deleted"; open: OpenComparison; reason: string };

/** A line of the Saved list: the shared version and category revision it shows, and this browser's copy under that id. */
export type ListedComparison = { id: string; shared: boolean; revision: number; copy: SavedComparison | null };
/**
 * `open` is the moved version when this tab knows all of it, for an edit left open. `copy` is this browser's copy from now on.
 * `assigned` is what the server answered, for a shared one.
 */
export type ListMove = { open: OpenComparison | null; copy: SavedComparison | null; assigned: CategoryAssignment | null };

export type BrowserCopies = { read: typeof readBrowserCopy; replace: typeof replaceBrowserCopy; remove: typeof removeBrowserCopy };
type Sent = { kind: "shared"; comparison: SavedComparison } | { kind: "deleted" | "refused"; reason: string; conflict?: boolean } | { kind: "changed"; reason: string; stored?: SavedComparison };

const versionOf = (comparison: SavedComparison) => comparison.task.updated_at;
const revisionOf = (comparison: SavedComparison) => comparison.category_revision ?? 0;
const sameContent = (left: SavedComparison, right: SavedComparison) => comparisonContent(left) === comparisonContent(right);
const reasonOf = (cause: unknown) => cause instanceof Error && cause.message ? cause.message : "Something went wrong.";
/** A copy that is nowhere but in this browser. */
const onlyHere = (copy: SavedComparison): OpenComparison => ({ comparison: copy, place: "browser", shared: null, inBrowser: versionOf(copy) });
const CHANGED = "This comparison was changed somewhere else.", EDITED_HERE = "This browser has another edit of it.";

export function createComparisonFlows({ api = createComparisonApi(), browser = { read: readBrowserCopy, replace: replaceBrowserCopy, remove: removeBrowserCopy }, now = Date.now }: {
  api?: Pick<ComparisonApi, "save" | "read" | "remove" | "assignCategory" | "categories">; browser?: BrowserCopies; now?: () => number;
} = {}) {
  // A browser-only page can still be on screen when the list sends its copy, even if the reply is lost.
  const sentFromList = new Set<string>();
  /** The last action on each comparison: they run one after the other. */
  const turns = new Map<string, Promise<unknown>>();
  /** The save under way, so pressing Save twice is one save. */
  const saving = new Map<string, { content: string; onlyBrowser: boolean; result: Promise<SaveResult> }>();
  /** Versions this tab sent without a clear yes, and what was in them. They may still have landed, and are this editor's own. */
  const unanswered = new Map<string, Map<string, string>>();
  /** What each version became in this tab, for an action that still holds the version before it. */
  const followed = new Map<string, { content: string; result: SaveResult & { open: OpenComparison }; oneField: boolean }>();
  /** Copies given an id of their own just as the page was left, by the id they had: the next visit says so. */
  const untold = new Map<string, string>();
  let saidDamaged = false;

  // A category move can repeat the editor's timestamp with a new revision, and two devices can stamp different edits in one millisecond.
  const stepKey = (id: string, open: OpenComparison | null) => `${id} ${open ? `${versionOf(open.comparison)} ${revisionOf(open.comparison)} ${comparisonContent(open.comparison)}` : ""}`;
  /** Whether the shared version is one this tab sent. */
  const isOwn = (stored: SavedComparison) => unanswered.get(stored.task.id)?.get(versionOf(stored)) === comparisonContent(stored);
  /** Whether this tab made the browser copy from this very shared version, so that it may take its place. */
  const startedFrom = (copy: SavedComparison, stored: SavedComparison) => [...followed.values()].some(({ result: { open } }) =>
    open.place === "browser" && open.comparison.task.id === copy.task.id && versionOf(open.comparison) === versionOf(copy) && sameContent(open.comparison, copy)
    && (isOwn(stored) || (open.shared === versionOf(stored) && revisionOf(open.comparison) === revisionOf(stored))));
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
  /**
   * Puts an edit under an id of its own, in place of `instead`. Null: `instead` changed first (with `mustHold`), or another tab took the id.
   * Another tab may have done the same already. That one counts.
   */
  async function moveAway(edit: SavedComparison, instead?: SavedComparison, mustHold = false): Promise<SavedComparison | null> {
    const place = asOwnCopy(edit, movedId(edit)), there = await browser.read(place.task.id).then(result => result.copy, () => undefined);
    if (there && versionOf(there) === versionOf(place) && sameContent(there, place)) {
      if (instead) await browser.remove(instead.task.id, [versionOf(instead)]);
      return there;
    }
    const own = there === null ? place : asOwnCopy(edit);
    return await browser.replace(own, null, instead, mustHold) === "saved" ? own : null;
  }
  /** This very version is saved, replaced or deleted, so the copy another tab moved away isn't needed. An edit of that copy stays. */
  async function dropMoved(comparison: SavedComparison) {
    const place = asOwnCopy(comparison, movedId(comparison));
    try {
      const { copy } = await browser.read(place.task.id);
      if (copy && versionOf(copy) === versionOf(place) && sameContent(copy, place)) await browser.remove(place.task.id, [versionOf(place)]);
    } catch { /* Opening the comparison tries again. */ }
  }
  /** What a delete left in this browser, marked as deleted for everyone, so nobody is told it can be shared. */
  async function markLeft(copy: SavedComparison): Promise<OpenComparison | null> {
    let left: SavedComparison | null = copy;
    try {
      for (let tries = 0; left && !left.shared_deleted_at && tries < 3; tries += 1) {
        const marked: SavedComparison = markDeletedCopy(left, new Date(now()).toISOString());
        // Only over that very edit: one removed in another tab doesn't come back.
        if (await browser.replace(marked, versionOf(left), undefined, true) === "saved") return onlyHere(marked);
        left = (await browser.read(left.task.id)).copy;
      }
    } catch { /* Without the mark, sharing it learns of the deletion. */ }
    return left && onlyHere(left);
  }
  /** Later than every version it follows, also when this device's clock runs behind. */
  function dated(comparison: SavedComparison, open: OpenComparison | null): SavedComparison {
    const seen = [...(open ? [versionOf(open.comparison), open.shared, open.inBrowser] : []), ...(unanswered.get(comparison.task.id)?.keys() ?? [])];
    const updated_at = new Date(Math.max(now(), ...seen.flatMap(version => version ? [Date.parse(version) + 1] : []))).toISOString();
    return { ...comparison, task: { ...comparison.task, updated_at } };
  }

  /** A comparison that was in this browser and now is nowhere was deleted, here or in another tab. Saving it would bring it back. */
  async function deletedMeanwhile(open: OpenComparison | null): Promise<SaveResult | null> {
    if (!open?.inBrowser) return null;
    const { id } = open.comparison.task;
    // One that can't be read is still there.
    if (await browser.read(id).then(({ copy }) => copy !== null, () => true)) return null;
    // Another tab may have shared it instead.
    try { await api.read(id); return null; }
    catch (cause) { return { status: "not-saved", open, reason: reasonOf(cause) }; }
  }

  /** Sends a version, and finds out what happened when there is no clear yes. */
  async function send(comparison: SavedComparison, open: OpenComparison | null): Promise<Sent> {
    const { id, updated_at: version } = comparison.task;
    const own = unanswered.get(id) ?? new Map<string, string>();
    /** Nothing in it is new to this editor. */
    const isKnown = (stored: SavedComparison) => isOwn(stored) || (!!open && sameContent(stored, open.comparison));
    let next = comparison, expected = open ? open.shared : null;
    if (expected === undefined) {
      try {
        const stored = await api.read(id);
        if (!isKnown(stored)) return { kind: "changed", reason: CHANGED, stored };
        expected = versionOf(stored);
        next = { ...next, category_revision: revisionOf(stored) };
      } catch (cause) {
        if (!(cause instanceof ComparisonNotFoundError)) return { kind: "refused", reason: reasonOf(cause) };
        expected = null;
      }
    }
    unanswered.set(id, own.set(version, comparisonContent(comparison)));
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
        const found = versionOf(stored), revision = revisionOf(stored);
        if (found === version) {
          unanswered.delete(id);
          // Two editors can stamp different changes in the same millisecond.
          if (!sameContent(stored, next)) return { kind: "changed", reason: CHANGED, stored };
          return { kind: "shared", comparison: { ...next, category_revision: revision, category_name: stored.category_name ?? null } };
        }
        if (conflict && !again && found !== expected && isKnown(stored)) {
          // An earlier save of this editor landed after all, so this one follows it.
          expected = found;
          next = { ...next, category_revision: revision };
          continue;
        }
        // The version it expected is still there: the server had another reason, or never got the request.
        if (found === expected && (!conflict || revision === (next.category_revision ?? 0))) {
          if (conflict) own.delete(version);
          return { kind: "refused", reason, conflict };
        }
        if (!conflict && isKnown(stored)) return { kind: "refused", reason };
        own.delete(version);
        // Another tab or device saved the very same thing.
        if (sameContent(stored, next)) return { kind: "shared", comparison: stored };
        return { kind: "changed", reason: conflict ? reason : CHANGED, stored };
      }
    }
  }

  /** A category deleted since would make the server refuse every pick, so the comparison goes to "No category" with it. */
  async function sendPick(next: SavedComparison, open: OpenComparison): Promise<Sent> {
    const sent = await send(next, open);
    if (sent.kind !== "refused" || !sent.conflict || !next.category_id) return sent;
    const today = await api.categories().catch(() => null);
    if (!today || today.some(category => category.id === next.category_id)) return sent;
    return send({ ...next, category_id: null, category_name: null }, open);
  }

  /** Whether a move brought back nothing but the category. An edit that never saw someone else's change may not follow it. */
  const onlyMoved = (from: SavedComparison, to: SavedComparison) => sameContent({ ...from, category_id: null }, { ...to, category_id: null });

  /** Moves the shared comparison, not a version of it. What someone else changed in the meantime stays, and is what comes back. */
  async function sendCategory(next: SavedComparison, open: OpenComparison): Promise<Sent> {
    const { id } = next.task, wanted = next.category_id ?? null, revision = open.comparison.category_revision ?? 0;
    let problem: unknown;
    try { await api.assignCategory(id, wanted, revision); } catch (cause) { problem = cause; }
    try {
      const stored = await api.read(id);
      // A lost answer to a move that landed looks like this too.
      if ((stored.category_id ?? null) === wanted && (!problem || stored.category_revision === revision + 1)) return { kind: "shared", comparison: { ...stored, category_name: next.category_name } }; // its stored name is the one from before
      return { kind: "refused", reason: problem ? reasonOf(problem) : CHANGED };
    } catch (cause) {
      return { kind: cause instanceof ComparisonNotFoundError ? "deleted" : "refused", reason: reasonOf(problem ?? cause) };
    }
  }

  /** `mode` "field" is one change to a shared comparison, which isn't kept in this browser if the server refuses it. */
  async function store(next: SavedComparison, open: OpenComparison | null, mode: "everyone" | "browser" | "field", deliver: () => Promise<Sent> = () => send(next, open)): Promise<SaveResult> {
    const { id } = next.task;
    let version = versionOf(next);
    const inBrowser = open?.inBrowser ?? null;
    const asCopy = (copy: SavedComparison, reason: string): SaveResult =>
      ({ status: "kept-as-copy", reason, open: onlyHere(copy) });
    const sends = mode === "everyone" && !next.shared_deleted_at;
    /** The browser copy this editor loaded, which this save replaces. */
    const before = open && inBrowser === versionOf(open.comparison) ? open.comparison : null;
    let kept: SavedComparison | null = null, browserReason = "", movedOut: string | null = null;
    /** Under its own id. If another tab saved a copy there that this editor didn't load, one of them gets another id: that one when `makeRoom`. */
    const keep = async (comparison: SavedComparison, expected: string | null, makeRoom = false) => {
      try {
        for (let tries = 0; ; tries += 1) {
          if (await browser.replace(comparison, expected) === "saved") return comparison;
          if (!makeRoom || tries === 3) break;
          const held = await browser.read(id).then(result => result.copy, () => undefined);
          if (held === undefined) break; // It can't be read, so it can't be moved.
          if (!held) continue;
          if (sameContent(held, comparison) || (open && sameContent(held, open.comparison))) { expected = versionOf(held); continue; }
          if (versionOf(held) === version) {
            // Two tabs saved in the same millisecond. Nobody may take one for the other.
            version = new Date(Date.parse(version) + 1).toISOString();
            comparison = next = { ...next, task: { ...next.task, updated_at: version, last_calculated_at: version } };
          }
          const moved = await moveAway(held, held, true);
          if (!moved) continue;
          movedOut = moved.task.id;
          follow(id, onlyHere(held), comparisonContent(held), { status: "kept-as-copy", open: onlyHere(moved), reason: CHANGED });
        }
        return await moveAway(comparison);
      } catch (cause) { browserReason = reasonOf(cause); }
      return null;
    };
    const notSaved = (reason: string): SaveResult => ({ status: "not-saved", open, reason: [reason, browserReason].filter(Boolean).join(" ") });

    if (mode !== "field") kept = await keep(next, inBrowser, sends);
    if (kept && before) await dropMoved(before);
    // A comparison deleted for everyone isn't brought back, so it's only kept here.
    if (mode === "browser" || next.shared_deleted_at) {
      if (!kept) return notSaved("");
      if (kept !== next) return asCopy(kept, CHANGED);
      return { status: next.shared_deleted_at ? "deleted-elsewhere" : "browser-only", reason: null,
        open: { comparison: next, place: "browser", shared: open ? open.shared : null, inBrowser: version } };
    }

    const sent = await deliver();
    // Another tab's save, moved away while it was on its way, got there.
    if (sent.kind === "changed" && sent.stored) await dropMoved(sent.stored);
    if (sent.kind === "shared") {
      if (movedOut) untold.set(id, movedOut);
      if (sends) for (const done of new Set([next, sent.comparison, ...(before && !kept ? [before] : [])])) await dropMoved(done);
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
      try { const copy = await moveAway(next, kept ?? undefined); if (copy) return asCopy(copy, sent.reason); }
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
    /** For sharing several at once: whether this tab knows that the browser copy was made from this shared version. */
    startedFrom,
    shareTurn(id: string, send: () => Promise<void>) {
      return inTurn(id, () => {
        sentFromList.add(id);
        return send();
      });
    },

    /**
     * Saves what `buildComparison` made. `given` is the comparison the form was opened with, or null for a new one.
     * `onlyBrowser` ("Keep in this browser") makes no request of any kind.
     * `prepare` asks the server what the save needs first, such as its category. It's part of the save, so a delete
     * pressed meanwhile waits for both. If it throws, nothing was saved and the save throws the same.
     */
    save(given: OpenComparison | null, wanted: SavedComparison, { onlyBrowser = false, prepare }: { onlyBrowser?: boolean; prepare?: (wanted: SavedComparison) => Promise<SavedComparison> } = {}): Promise<SaveResult> {
      const { id } = wanted.task, from = stepKey(id, given);
      let content = comparisonContent(wanted);
      const busy = saving.get(from);
      if (!prepare && busy?.content === content && busy.onlyBrowser === onlyBrowser) return busy.result;
      const result = inTurn(id, async () => {
        if (prepare) {
          wanted = await prepare(wanted);
          content = comparisonContent(wanted);
          const gone = await deletedMeanwhile(catchUp(id, given).open);
          if (gone) return gone;
        }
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
      // What a prepared one will hold isn't known yet. Pressed again, it waits its turn and finds the first one done.
      if (prepare) return result;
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
        return follow(task.id, open, comparisonContent(next), await store(next, open, open.place === "browser" ? "browser" : "field", () => sendPick(next, open)), true);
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
        return result.status !== "shared" || onlyMoved(next, result.open!.comparison) ? follow(task.id, open, comparisonContent(next), result, true) : result;
      });
    },

    /**
     * Moves a comparison from its line in the Saved list. `known` are the versions this tab still holds, such as the one an open edit
     * started from. Throws the reason if it wasn't moved, and a NoAnswerError if nobody can tell.
     */
    moveListed({ id, shared, revision, copy }: ListedComparison, category: { id: string; name: string } | null, known: (OpenComparison | null | undefined)[]): Promise<ListMove> {
      const wanted = category?.id ?? null, category_name = category?.name ?? null;
      return inTurn(id, async () => {
        const held = known.flatMap(open => open?.comparison.task.id === id ? [catchUp(id, open).open!] : []);
        const carried = (from: OpenComparison[], open: OpenComparison) => {
          for (const start of from) follow(id, start, comparisonContent(open.comparison), { status: open.place === "shared" ? "shared" : "browser-only", open, reason: null }, true);
        };
        if (!shared) {
          if (!copy) throw new Error("This comparison is no longer available.");
          const isCopy = (open: OpenComparison) => open.place === "browser" && open.comparison.task.id === id && versionOf(open.comparison) === versionOf(copy) && sameContent(open.comparison, copy);
          // One made in this tab says which shared version it started from.
          const from = [...held, ...[...followed.values()].map(step => step.result.open)].filter(isCopy), start = from[0];
          const next = dated({ ...copy, category_id: wanted, category_name, category_revision: revisionOf(start?.comparison ?? copy) }, start ?? onlyHere(copy));
          if (await browser.replace(next, versionOf(copy), undefined, true) !== "saved") throw new Error("The browser copy changed in another tab.");
          await dropMoved(copy);
          if (!start) return { open: null, copy: next, assigned: null };
          const open: OpenComparison = { ...start, comparison: next, inBrowser: versionOf(next), ...next.shared_deleted_at ? { shared: null } : {} };
          carried(from, open);
          return { open, copy: next, assigned: null };
        }

        let assigned: CategoryAssignment | null = null, stored: SavedComparison | null = null;
        try { assigned = await api.assignCategory(id, wanted, revision); }
        catch (cause) {
          if (!(cause instanceof NoAnswerError)) throw cause;
          stored = await api.read(id).catch(() => null);
          if (!stored || (stored.category_id ?? null) !== wanted || stored.category_revision !== revision + 1) throw cause;
          assigned = { category_id: wanted, category_name, category_revision: revision + 1, updated_at: versionOf(stored) };
        }
        // The line's own copy said the same as the shared one. Left behind, it would look like an edit.
        let left = copy;
        if (copy) try { await browser.remove(id, [versionOf(copy)]); left = null; } catch { /* Opening it tells. */ }
        // With nothing of it open, nobody needs the rest.
        const from = held.filter(open => open.place === "shared" && revisionOf(open.comparison) === revision);
        if (from.length) stored ??= await api.read(id).catch(() => null);
        if (!from.length || !stored) return { open: null, copy: left, assigned };
        // Changed again before it was read.
        if (versionOf(stored) !== assigned.updated_at || revisionOf(stored) !== assigned.category_revision) return { open: null, copy: left, assigned };
        const open: OpenComparison = { comparison: { ...stored, category_name: assigned.category_name }, place: "shared", shared: versionOf(stored), inBrowser: left && versionOf(left) };
        carried(from.filter(start => onlyMoved(start.comparison, stored)), open);
        return { open, copy: left, assigned };
      });
    },

    /** Aborting `left` when the page is left stops it: the answer is "left", and a copy that just got its own id is told about next time. */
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
        const before = untold.get(id);
        if (before) {
          const earlier = await browser.read(before).then(result => result.copy, () => null);
          if (gone()) return answer({ status: "left" as const });
          untold.delete(id);
          if (earlier) return answer({ status: "kept-as-copy" as const, open: onlyHere(earlier) });
        }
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
        await dropMoved(shared);
        let inBrowser: string | null = null, problem = CHANGED;
        for (let again = false; copy; again = true) {
          const mine: SavedComparison = copy;
          if (gone()) return answer({ status: "left" as const });
          if (sameContent(mine, shared)) {
            // Left over from a save that got there.
            try { await browser.remove(id, [versionOf(mine)]); } catch { inBrowser = versionOf(mine); }
            break;
          }
          if (startedFrom(mine, shared)) return openCopy({ ...mine, category_revision: revisionOf(shared) }, version, null);
          try {
            const own = await moveAway(mine, mine, true);
            if (own) {
              const open = onlyHere(own);
              // A form still open on it saves to where it is now.
              follow(id, onlyHere(mine), comparisonContent(mine), { status: "kept-as-copy", open, reason: CHANGED });
              if (gone()) untold.set(id, own.task.id);
              return answer({ status: "kept-as-copy" as const, open });
            }
            // Another tab was first, with an edit or with this same step.
            if (!again) { ({ copy } = await browser.read(id)); continue; }
          } catch (cause) { problem = reasonOf(cause); }
          // It can't be moved, so it opens where it is. Saving it looks at the shared one again.
          return openCopy(mine, undefined, problem);
        }
        return answer({ status: "opened" as const, sharedProblem: null, open: { comparison: shared, place: "shared" as const, shared: version, inBrowser } });
      });
    },

    /** Deletes the shared one first, then this browser's copy, each only in the version shown. Any other edit here stays, whatever its date. */
    remove(given: OpenComparison): Promise<DeleteResult> {
      const { id } = given.comparison.task;
      return inTurn(id, async (): Promise<DeleteResult> => {
        let open = catchUp(id, given).open!;
        const { comparison, inBrowser } = open, taskId = comparison.task.id, shown = versionOf(comparison);
        const isSeen = (copy: SavedComparison) => sameContent(copy, comparison) || (inBrowser !== shown && versionOf(copy) === inBrowser);
        let held: SavedComparison | null = null, gone = !!comparison.shared_deleted_at;
        try { held = (await browser.read(taskId)).copy; } catch { /* Removing it below says so. */ }
        if (held && !isSeen(held)) {
          // Perhaps this delete was already done, and that edit is what it left.
          if (!gone && typeof open.shared === "string") {
            try { await api.read(taskId); }
            catch (cause) {
              if (!(cause instanceof ComparisonNotFoundError)) return { status: "not-deleted", open, reason: reasonOf(cause) };
              gone = true;
            }
          }
          return gone ? { status: "deleted", left: await markLeft(held) } : { status: "edited-here", open, reason: EDITED_HERE };
        }
        if (!gone) {
          let expected = open.shared;
          const own = unanswered.get(taskId);
          if (expected === undefined || own?.size || (open.place === "browser" && sentFromList.has(taskId))) {
            try {
              const stored = await api.read(taskId), found = versionOf(stored);
              if (found !== expected && !isOwn(stored) && !sameContent(stored, comparison)) return { status: "changed", open, reason: CHANGED };
              expected = found;
            } catch (cause) {
              if (!(cause instanceof ComparisonNotFoundError)) return { status: "not-deleted", open, reason: reasonOf(cause) };
              gone = typeof expected === "string";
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
            gone = true;
          }
          open = { ...open, shared: null, comparison: gone ? markDeletedCopy(comparison, new Date(now()).toISOString()) : comparison };
        }
        // An edit may have been saved in another tab while the server was busy, so this looks again.
        let here: Awaited<ReturnType<BrowserCopies["remove"]>> = { removed: false, left: null };
        try { here = await browser.remove(taskId, isSeen); }
        catch (cause) {
          if (held || inBrowser || open.place === "browser") return { status: "not-deleted", open: { ...open, place: "browser" }, reason: reasonOf(cause) };
        }
        const { left } = here;
        if (left && !gone && !here.removed) return { status: "edited-here", open, reason: EDITED_HERE };
        await dropMoved(comparison);
        unanswered.delete(taskId);
        sentFromList.delete(taskId);
        for (const key of followed.keys()) if (key.startsWith(`${taskId} `)) followed.delete(key);
        return { status: "deleted", left: !left || left === "unread" ? left : gone ? await markLeft(left) : onlyHere(left) };
      });
    },
  };
}
