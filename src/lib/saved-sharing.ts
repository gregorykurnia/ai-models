import { readBrowserCopies, readBrowserCopy, removeBrowserCopy, replaceBrowserCopy } from "./browser-suitability-tasks";
import { ComparisonNotFoundError, createComparisonApi, type ComparisonApi } from "./comparison-api";
import { asOwnCopy, comparisonContent, movedId, summarizeComparison, withCostsAndIdentity } from "./comparison-draft";
import { calculateSuitability } from "./suitability";
import { normalizeCategoryName } from "./suitability-categories";
import { savedComparisonSchema, type PlannerData, type SavedComparison, type SavedTaskSummary, type SuitabilityCategory } from "./suitability-storage";
import { markDeletedCopy, SharedServiceUnavailableError, SharedTaskDeletedError, withoutDeletedMarker } from "./suitability-task-deletion";

/** Enrich only the response. Older exact-id comparisons cannot borrow today's aliases. */
export async function addRankedCounts(rows: { summary: SavedTaskSummary; candidates: unknown }[], load: () => Promise<PlannerData>) {
  if (!rows.some(row => row.summary.preview)) return;
  let data: PlannerData;
  try { data = await load(); } catch { return; }
  const sizes = new Map<string, number>();
  for (const entry of data.entries) sizes.set(entry.snapshot_id, (sizes.get(entry.snapshot_id) ?? 0) + 1);
  for (const { summary, candidates } of rows) {
    const weights = summary.task.evaluation_weights;
    const id = summary.preview?.model_id;
    if (!id || !Array.isArray(candidates)) continue;
    try {
      const matches = candidates.filter(item => item.model_id === id);
      const aliases = matches[0]?.source_model_ids;
      const today = data.candidates.filter(item => item.model_id === id);
      const current = today[0];
      if (matches.length !== 1 || today.length !== 1 || !Array.isArray(aliases) || !current?.source_model_ids ||
          aliases.length !== current.source_model_ids.length || !current.source_model_ids.every(key => aliases.includes(key))) continue;
      if (!weights.every(w => data.evaluations.some(e => e.id === w.evaluation_id && e.published_snapshot_id === w.snapshot_id && sizes.get(w.snapshot_id) === e.row_count))) continue;
      const [row] = calculateSuitability({ ...data, weights, candidates: [current] });
      if (row.breakdown.every(item => item.cohort_size > 0)) summary.ranked_evaluations = row.ranked_evaluations;
    } catch { /* A missing count must never hide a saved comparison. */ }
  }
}

/** As far as a list's line tells: which models were chosen isn't in it, only how many. */
const lineContent = ({ task, candidate_count }: SavedTaskSummary) => JSON.stringify([task.title, task.request, task.category_id ?? null, task.implementor_model_id ?? null,
  candidate_count, task.evaluation_weights.map(item => [item.evaluation_id, item.snapshot_id, item.weight])]);

/** One line per comparison. This browser's copy goes first, unless it's the same version and says the same. */
export function mergeSaved(shared: SavedTaskSummary[], copies: SavedComparison[]) {
  type Item = { summary: SavedTaskSummary; shared: boolean; hasShared: boolean; localComparison: SavedComparison | null };
  const byId = new Map<string, Item>(shared.map(summary => [summary.task.id, { summary, shared: true, hasShared: true, localComparison: null }]));
  for (const copy of copies) {
    const found = byId.get(copy.task.id), summary = summarizeComparison(copy);
    if (!found || copy.task.updated_at !== found.summary.task.updated_at || lineContent(summary) !== lineContent(found.summary))
      byId.set(copy.task.id, { summary, shared: false, hasShared: !!found?.hasShared, localComparison: copy });
  }
  return [...byId.values()].sort((a, b) => b.summary.task.updated_at.localeCompare(a.summary.task.updated_at) || a.summary.task.id.localeCompare(b.summary.task.id));
}

type Category = Pick<SuitabilityCategory, "id" | "name">;
/** The category as it is today, by id or else by name. One that is gone is left out. */
export function matchCategory(copy: SavedComparison, categories: Category[]) {
  const name = normalizeCategoryName(copy.category_name ?? "");
  const match = categories.find(item => item.id === copy.category_id)
    ?? categories.find(item => name && normalizeCategoryName(item.name) === name);
  return {
    comparison: { ...copy, category_id: match?.id ?? null, category_name: match?.name ?? null },
    categoryDropped: !match && !!(copy.category_id || copy.category_name),
  };
}

function validate(copy: SavedComparison) {
  const { task, candidates } = copy;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(task.id)) throw new Error("The comparison ID is invalid.");
  if (task.candidate_model_ids.some(id => !id.trim() || !candidates.some(item => item.model_id === id)))
    throw new Error("A chosen model is missing.");
  const [row] = calculateSuitability({ ...copy, weights: task.evaluation_weights });
  if (row.breakdown.some(item => !item.cohort_size)) throw new Error("A selected evaluation has no rows.");
}

const browserStore = { list: readBrowserCopies, read: readBrowserCopy, replace: replaceBrowserCopy, remove: removeBrowserCopy };
type ShareApi = Pick<ComparisonApi, "list" | "read" | "save" | "categories">;
type Outcome = { id: string; title: string; comparison: SavedComparison; categoryDropped: boolean } &
  ({ status: "shared" } | { status: "failed" | "deleted"; reason: string });
const reason = (error: unknown) => error instanceof Error ? error.message : "Sharing failed.";
const sameContent = (left: SavedComparison, right: SavedComparison) => comparisonContent(left) === comparisonContent(right);
const changed = "The browser copy changed in another tab.";

export class BackupImportError extends Error {}

/**
 * `startedFrom` says whether a copy was made from this shared version, which only the tab that made it knows
 * (`flows.startedFrom`). Any other copy that differs from the shared one is shared as a comparison of its own.
 */
export function createSavedSharing({ api = createComparisonApi(), browser = browserStore, startedFrom = () => false }: {
  api?: ShareApi; browser?: typeof browserStore; startedFrom?: (copy: SavedComparison, shared: SavedComparison) => boolean;
} = {}) {
  async function importBackup(text: string, current: PlannerData["candidates"], categories?: Category[]) {
    let copy: SavedComparison;
    try {
      copy = withCostsAndIdentity(withoutDeletedMarker(savedComparisonSchema.parse(JSON.parse(text))), current);
      validate(copy);
    } catch (cause) {
      throw new BackupImportError("This backup couldn’t be imported. Check the file and try again.", { cause });
    }
    const result = categories ? matchCategory(copy, categories) : { comparison: copy, categoryDropped: false };
    const { copy: existing } = await browser.read(copy.task.id);
    const expected = existing?.task.updated_at ?? null;
    if (expected && Date.parse(expected) > Date.parse(copy.task.updated_at)) throw new BackupImportError("A newer copy is already saved in this browser.");
    if (existing && !sameContent(existing, result.comparison)) {
      // An edit nobody else has may be in the way, so both stay. The same backup again adds nothing.
      const separate = asOwnCopy(result.comparison), { copies } = await browser.list(() => {});
      const already = copies.find(item => sameContent(item, separate));
      if (!already && await browser.replace(separate, null) !== "saved") throw new BackupImportError(changed);
      return { ...result, comparison: already ?? separate };
    }
    if (await browser.replace(result.comparison, expected) !== "saved") throw new BackupImportError(changed);
    return result;
  }

  /** Null: it was deleted since the list. One that can't be read doesn't stop the others. */
  async function readShared(id: string) {
    try { return await api.read(id); }
    catch (cause) {
      if (cause instanceof ComparisonNotFoundError) return null;
      throw new Error(reason(cause), { cause });
    }
  }

  async function share(id?: string, inTurn: (id: string, send: () => Promise<void>) => Promise<void> = (_, send) => send()) {
    const invalid: { id: string; title: string; reason: string }[] = [];
    const { copies, oldListDamaged } = await browser.list((key, title) => {
      if (id === undefined || id === key) invalid.push({ id: key, title, reason: "The browser copy is damaged." });
    });
    const pending = copies.filter(copy => !copy.shared_deleted_at && !invalid.some(item => item.id === copy.task.id) && (id === undefined || id === copy.task.id));
    const results: Outcome[] = [];
    if (!pending.length) return { results, invalid, oldListDamaged };
    const shared = await api.list();
    const listed = new Set(shared.map(row => row.task.id));
    let categories: Category[] | undefined;
    for (const copy of pending) {
      const { id, title, updated_at } = copy.task;
      const item = { id, title, comparison: copy, categoryDropped: false };
      const matches = (value: SavedComparison, source: SavedComparison) =>
        !value.shared_deleted_at && value.task.updated_at === updated_at && sameContent(value, source);
      /** The server has it, so a copy that can't be removed doesn't make it a failure. Opening or sharing it again clears it. */
      async function clear(held: string, source: SavedComparison) {
        try { await browser.remove(held, value => matches(value, source)); } catch { /* It stays as a leftover. */ }
      }
      async function checkSource() {
        const held = (await browser.read(id)).copy;
        if (!held || !matches(held, copy)) throw new Error(changed);
      }
      try {
        await inTurn(id, async () => {
          // A delete or another save may have finished while this copy was waiting.
          await checkSource();
          // Moved away by another tab while its save was on its way, which then got there: nothing is left to share.
          const origin = listed.has(id) ? undefined : shared.find(row => row.task.updated_at === updated_at && movedId(row) === id);
          const landed = origin && await readShared(origin.task.id);
          if (landed && landed.task.updated_at === updated_at && sameContent(asOwnCopy(landed, id), copy)) {
            await clear(id, copy);
            results.push({ ...item, comparison: landed, status: "shared" });
            return;
          }
          const remote = listed.has(id) ? await readShared(id) : null;
          if (!remote || !sameContent(copy, remote)) {
            if (copy.category_id || copy.category_name) categories ??= await api.categories();
            Object.assign(item, matchCategory(copy, categories ?? []));
          }
          if (!remote || !sameContent(item.comparison, remote)) {
            await checkSource();
            validate(copy);
            const follows = !!remote && startedFrom(copy, remote);
            if (follows) item.comparison = { ...item.comparison, category_revision: remote.category_revision ?? 0 };
            if (remote && !follows) {
              const separate = asOwnCopy(item.comparison);
              if (await browser.replace(separate, null, copy, true) !== "saved") throw new Error(changed);
              item.comparison = separate;
            } else if (!sameContent(item.comparison, copy)) {
              // What is kept has to say what is sent, or a lost answer would leave two.
              if (await browser.replace(item.comparison, updated_at, undefined, true) !== "saved") throw new Error(changed);
            }
            const saved = await api.save(item.comparison, follows ? remote.task.updated_at : null);
            item.comparison = { ...item.comparison, ...saved };
          } else item.comparison = remote;
          await clear(item.comparison.task.id, item.comparison);
          results.push({ ...item, status: "shared" });
        });
      } catch (error) {
        if (error instanceof SharedTaskDeletedError) {
          const marked = markDeletedCopy(item.comparison, new Date().toISOString());
          try {
            if (await browser.replace(marked, updated_at, undefined, true) !== "saved") throw new Error(changed);
            results.push({ ...item, comparison: marked, status: "deleted", reason: reason(error) });
            continue;
          } catch (failure) { error = failure; }
        }
        results.push({ ...item, status: "failed", reason: reason(error) });
        if (error instanceof SharedServiceUnavailableError) return { results, invalid, oldListDamaged, stopped: reason(error) };
      }
    }
    return { results, invalid, oldListDamaged };
  }
  return { share, importBackup };
}
