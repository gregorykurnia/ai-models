import { replaceBrowserCopy } from "./browser-suitability-tasks";
import { ComparisonConflictError, createComparisonApi, NoAnswerError, type ComparisonApi } from "./comparison-api";
import type { OpenComparison } from "./comparison-flows";
import { createSavedOrder, type OrderOptions, type SavedItem } from "./saved-order";
import { mergeSaved } from "./saved-sharing";
import { compareCategoryNames, normalizeCategoryName } from "./suitability-categories";
import type { SavedComparison, SavedTaskSummary, SuitabilityCategory } from "./suitability-storage";

type Api = Pick<ComparisonApi, "categories" | "createCategory" | "renameCategory" | "deleteCategory" | "assignCategory" | "list" | "readLayout" | "changeLayout">;
type Options = { api?: Api; storage?: OrderOptions["storage"]; replace?: typeof replaceBrowserCopy };

/** One instance per Saved page. Only confirmed changes update the comparisons. */
export function createSavedLibrary(shared: SavedTaskSummary[], copies: SavedComparison[], {
  api = createComparisonApi(), storage, replace = replaceBrowserCopy,
}: Options = {}) {
  let categories: SuitabilityCategory[] | null = null, busy = false, error = "";
  const byName = (a: SuitabilityCategory, b: SuitabilityCategory) => compareCategoryNames(a.name, b.name) || a.id.localeCompare(b.id);
  function items() {
    const rows = mergeSaved(shared, copies);
    if (!categories) return rows;
    const names = new Map(categories.map(c => [c.id, c.name]));
    return rows.map(row => {
      const { task } = row.summary;
      if (!task.category_id) return row;
      const name = names.get(task.category_id);
      const fields = { category_id: name ? task.category_id : null, category_name: name ?? null };
      return { ...row, summary: { ...row.summary, task: { ...task, ...fields } },
        localComparison: row.localComparison && { ...row.localComparison, ...fields } };
    });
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
      if (row.shared) {
        try {
          const result = await api.assignCategory(id, categoryId, task.category_revision ?? 0);
          shared = shared.map(summary => summary.task.id === id ? { ...summary, task: { ...summary.task, ...result } } : summary);
        } catch (cause) {
          if (cause instanceof NoAnswerError) {
            try { shared = await api.list(); } catch { /* The old revision guards a retry. */ }
          }
          throw cause;
        }
      } else {
        const copy = row.localComparison!;
        const updated_at = new Date(Math.max(Date.now(), Date.parse(task.updated_at) + 1)).toISOString();
        const next = { ...copy, category_id: categoryId, category_name: category?.name ?? null,
          task: { ...copy.task, updated_at } };
        if (await replace(next, task.updated_at, undefined, true) !== "saved") throw new Error("The browser copy changed in another tab.");
        copies = copies.map(value => value.task.id === id ? next : value);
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

/** Carry a confirmed assignment into an already open editor, including its conditional write tokens. */
export function afterAssignment(open: OpenComparison, row: SavedItem): OpenComparison {
  const { id, category_id, category_name, category_revision, updated_at } = row.summary.task;
  if (open.comparison.task.id !== id || updated_at < open.comparison.task.updated_at) return open;
  if (row.localComparison) return { ...open, comparison: row.localComparison, place: "browser", inBrowser: updated_at };
  return { ...open, shared: updated_at, place: "shared", comparison: {
    ...open.comparison, category_id, category_name, category_revision, task: { ...open.comparison.task, updated_at },
  } };
}
