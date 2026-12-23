import { ComparisonConflictError, createComparisonApi, NoAnswerError, type ComparisonApi } from "./comparison-api";
import type { ListedComparison, ListMove } from "./comparison-flows";
import { createSavedOrder, type OrderOptions } from "./saved-order";
import { mergeSaved } from "./saved-sharing";
import { compareCategoryNames, normalizeCategoryName } from "./suitability-categories";
import type { SavedComparison, SavedTaskSummary, SuitabilityCategory } from "./suitability-storage";

type Api = Pick<ComparisonApi, "categories" | "createCategory" | "renameCategory" | "deleteCategory" | "assignCategory" | "list" | "readLayout" | "changeLayout">;
type Category = Pick<SuitabilityCategory, "id" | "name">;
/** The tab's own flows, so that an edit left open hears of it. */
type Move = (row: ListedComparison, category: Category | null) => Promise<ListMove>;
type Options = { api?: Api; storage?: OrderOptions["storage"]; move: Move };

/** With its category as it is today: renamed, or none when it was deleted. The stored name is the one from its last save. */
export function withTodaysCategory<T extends { category_id?: string | null; category_name?: string | null }>(comparison: T, categories: Category[] | null | undefined): T {
  if (!categories || !comparison.category_id) return comparison;
  const found = categories.find(c => c.id === comparison.category_id);
  return { ...comparison, category_id: found?.id ?? null, category_name: found?.name ?? null };
}

/** One instance per Saved page. Only confirmed changes update the comparisons. */
export function createSavedLibrary(shared: SavedTaskSummary[], copies: SavedComparison[], {
  api = createComparisonApi(), storage, move,
}: Options) {
  let categories: SuitabilityCategory[] | null = null, busy = false, error = "";
  const byName = (a: SuitabilityCategory, b: SuitabilityCategory) => compareCategoryNames(a.name, b.name) || a.id.localeCompare(b.id);
  function items() {
    const rows = mergeSaved(shared, copies);
    if (!categories) return rows;
    return rows.map(row => ({ ...row, summary: { ...row.summary, task: withTodaysCategory(row.summary.task, categories) },
      localComparison: row.localComparison && withTodaysCategory(row.localComparison, categories) }));
  }
  const order = createSavedOrder(() => {
    const rows = items();
    const fallback = new Map<string, string>();
    if (!categories) for (const { summary: { task } } of rows) {
      const id = task.category_id;
      if (id && !fallback.get(id)) fallback.set(id, task.category_name?.trim() ?? "");
    }
    return { items: rows, categories: categories ?? Array.from(fallback, ([id, name]) => ({ id, name: name || "Category unavailable" })),
      browserIds: new Set(copies.map(copy => copy.task.id)) };
  }, { api, storage }, () => busy);

  async function loadCategories() {
    if (busy) return;
    busy = true;
    error = "";
    try { categories = (await api.categories()).sort(byName); }
    catch { categories = null; error = "Categories couldn't be loaded, please try again."; }
    finally { busy = false; }
  }

  async function edit<T>(action: (current: SuitabilityCategory[]) => Promise<T>) {
    if (busy || order.busy || !categories) return;
    busy = true;
    error = "";
    try { return await action(categories); }
    catch (cause) {
      if (cause instanceof NoAnswerError) {
        try { categories = (await api.categories()).sort(byName); } catch { categories = null; }
      }
      error = cause instanceof Error ? cause.message : "The category change couldn't be confirmed.";
    } finally { busy = false; }
  }

  function saveCategory(name: string, id?: string) {
    return edit(async current => {
      const saved = id === undefined ? await api.createCategory(name) : await api.renameCategory(id, name);
      categories = [...current.filter(c => c.id !== saved.id), saved].sort(byName);
      return saved;
    });
  }

  function deleteCategory(id: string) {
    return edit(async current => {
      if (!current.some(c => c.id === id)) return true; // an earlier try got there without an answer
      await api.deleteCategory(id);
      categories = current.filter(c => c.id !== id);
      return true;
    });
  }

  function assign(id: string, categoryId: string | null) {
    return edit(async current => {
      const category = current.find(c => c.id === categoryId);
      if (categoryId !== null && !category) throw new Error("This category is no longer available.");
      const row = items().find(item => item.summary.task.id === id);
      if (!row) throw new Error("This comparison is no longer available.");
      const task = row.summary.task;
      if ((task.category_id ?? null) === categoryId) return row;
      const copy = copies.find(value => value.task.id === id) ?? null;
      try {
        const moved = await move({ id, shared: row.shared, revision: task.category_revision ?? 0, copy }, category ?? null);
        copies = copies.flatMap(value => value.task.id !== id ? [value] : moved.copy ? [moved.copy] : []);
        if (moved.assigned) shared = shared.map(summary => summary.task.id === id ? { ...summary, task: { ...summary.task, ...moved.assigned } } : summary);
      } catch (cause) {
        if (row.shared && cause instanceof NoAnswerError) {
          try { shared = await api.list(); } catch { /* The old revision guards a retry. */ }
        }
        throw cause;
      }
      return items().find(item => item.summary.task.id === id);
    });
  }

  return {
    loadCategories, saveCategory, deleteCategory, assign, items,
    get categories() { return categories; }, get error() { return error; }, get busy() { return busy; },
    order,
  };
}

/**
 * The category with this name, made for everyone if there is none. When the answer is lost, or another tab was first,
 * the stored one is looked up, so trying again never makes a second.
 */
export async function findOrCreateCategory(name: string, known: SuitabilityCategory[], api: Pick<ComparisonApi, "categories" | "createCategory">) {
  const wanted = normalizeCategoryName(name), same = (list: SuitabilityCategory[]) => list.find(c => c.normalized_name === wanted);
  const already = same(known);
  if (already) return already;
  try { return await api.createCategory(name); }
  catch (cause) {
    const found = cause instanceof NoAnswerError || cause instanceof ComparisonConflictError ? same(await api.categories().catch(() => [])) : undefined;
    if (found) return found;
    throw cause;
  }
}
