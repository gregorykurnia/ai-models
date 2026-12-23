import { readBrowserCopies, readBrowserCopy, removeBrowserCopy, replaceBrowserCopy } from "./browser-suitability-tasks";
import { createComparisonApi, type ComparisonApi } from "./comparison-api";
import { asOwnCopy, summarizeComparison, withCostsAndIdentity } from "./comparison-draft";
import { calculateSuitability } from "./suitability";
import { normalizeCategoryName } from "./suitability-categories";
import { browserTaskNeedsSharedCopy, savedComparisonSchema, type PlannerData, type SavedComparison, type SavedTaskSummary, type SuitabilityCategory } from "./suitability-storage";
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

export function mergeSaved(shared: SavedTaskSummary[], copies: SavedComparison[]) {
  type Item = { summary: SavedTaskSummary; shared: boolean; hasShared: boolean; localComparison: SavedComparison | null };
  const byId = new Map<string, Item>(shared.map(summary => [summary.task.id, { summary, shared: true, hasShared: true, localComparison: null }]));
  for (const copy of copies) {
    const found = byId.get(copy.task.id);
    if (!found || copy.task.updated_at >= found.summary.task.updated_at)
      byId.set(copy.task.id, { summary: summarizeComparison(copy), shared: false, hasShared: !!found?.hasShared, localComparison: copy });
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
type ShareApi = Pick<ComparisonApi, "list" | "save" | "categories">;
type Outcome = { id: string; title: string; comparison: SavedComparison; categoryDropped: boolean } &
  ({ status: "shared" } | { status: "failed" | "deleted"; reason: string });
const reason = (error: unknown) => error instanceof Error ? error.message : "Sharing failed.";
const changed = "The browser copy changed in another tab.";

export function createSavedSharing({ api = createComparisonApi(), browser = browserStore }: {
  api?: ShareApi; browser?: typeof browserStore;
} = {}) {
  async function importBackup(text: string, current: PlannerData["candidates"], categories?: Category[]) {
    const copy = withCostsAndIdentity(withoutDeletedMarker(savedComparisonSchema.parse(JSON.parse(text))), current);
    validate(copy);
    const result = categories ? matchCategory(copy, categories) : { comparison: copy, categoryDropped: false };
    const { copy: existing } = await browser.read(copy.task.id);
    const expected = existing?.task.updated_at ?? null;
    if (expected && Date.parse(expected) > Date.parse(copy.task.updated_at)) throw new Error("A newer copy is already saved in this browser.");
    if (await browser.replace(result.comparison, expected) !== "saved") throw new Error(changed);
    return result;
  }

  async function share(id?: string) {
    const invalid: { id: string; title: string; reason: string }[] = [];
    const { copies, oldListDamaged } = await browser.list((key, title) => {
      if (id === undefined || id === key) invalid.push({ id: key, title, reason: "The browser copy is damaged." });
    });
    const pending = copies.filter(copy => !copy.shared_deleted_at && !invalid.some(item => item.id === copy.task.id) && (id === undefined || id === copy.task.id));
    const results: Outcome[] = [];
    if (!pending.length) return { results, invalid, oldListDamaged };
    const shared = await api.list();
    const byId = new Map(shared.map(row => [row.task.id, row]));
    const needsCategories = pending.some(c => (c.category_id || c.category_name) && byId.get(c.task.id)?.task.updated_at !== c.task.updated_at);
    const categories = needsCategories ? await api.categories() : [];
    for (const copy of pending) {
      const { id, title, updated_at } = copy.task;
      const item = { id, title, comparison: copy, categoryDropped: false };
      try {
        const remote = byId.get(id);
        if (remote?.task.updated_at !== updated_at) {
          validate(copy);
          Object.assign(item, matchCategory(copy, categories));
          const clash = browserTaskNeedsSharedCopy(copy, remote);
          if (clash) {
            const separate = asOwnCopy(item.comparison);
            if (await browser.replace(separate, null, copy, true) !== "saved") throw new Error(changed);
            item.comparison = separate;
          }
          const saved = await api.save(item.comparison, clash ? null : remote?.task.updated_at ?? null);
          item.comparison = { ...item.comparison, ...saved };
        }
        await browser.remove(item.comparison.task.id, [updated_at]);
        results.push({ ...item, status: "shared" });
      } catch (error) {
        if (error instanceof SharedTaskDeletedError) {
          const marked = markDeletedCopy(item.comparison, new Date().toISOString());
          try {
            if (await browser.replace(marked, updated_at) !== "saved") throw new Error(changed);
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
