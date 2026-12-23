import { createComparisonApi, type ComparisonApi } from "./comparison-api";
import { groupSavedTaskIds } from "./suitability-categories";
import {
  emptySavedTaskLayout, savedTaskLayoutSchema, SAVED_TASK_LAYOUT_STORAGE_KEY as key,
  UNCATEGORIZED_LAYOUT_ID as none, type SavedTaskLayout, type SavedTaskLayoutOperation,
} from "./suitability-layout";
import type { mergeSaved } from "./saved-sharing";

export type SavedItem = ReturnType<typeof mergeSaved>[number];
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
type Source = { items: SavedItem[]; categories: { id: string; name: string }[]; browserIds: Set<string> };
export type OrderOptions = { api?: Pick<ComparisonApi, "readLayout" | "changeLayout">; storage?: Storage };

export function createSavedOrder(source: () => Source, { api = createComparisonApi(), storage }: OrderOptions = {}, editing = () => false) {
  const store = () => storage ?? localStorage;
  let shared: SavedTaskLayout | null = null, local = emptySavedTaskLayout();
  let busy = false, error = "", raw: string | null | undefined;
  const storageError = "This browser couldn't save the layout, so the previous layout is shown.";

  function readLocal() {
    raw = undefined;
    const value = store().getItem(key);
    // As the old site did: a bare list of groups counts, and one that can't be read starts over, or nothing could be moved again.
    let stored: unknown = null;
    try { stored = JSON.parse(value ?? "null"); } catch { /* It starts over. */ }
    const read = savedTaskLayoutSchema.safeParse({ revision: 0, categories: (stored as { categories?: unknown } | null)?.categories ?? stored });
    local = read.success ? read.data : emptySavedTaskLayout();
    raw = value;
  }

  async function load() {
    if (busy) return;
    busy = true;
    error = "";
    try { readLocal(); } catch { error = "This browser's layout couldn't be read."; }
    try { shared = await api.readLayout(); }
    catch { error = "Shared order couldn't be loaded."; }
    finally { busy = false; }
  }

  function groups(query = "", selected: string[] = []) {
    const { items, categories, browserIds } = source();
    const rows = items.map(item => ({ ...item, task: item.summary.task }));
    const grouped = groupSavedTaskIds(rows, selected, categories);
    const order: Record<string, string[]> = Object.create(null);
    const entries = grouped.groups.map(group => {
      const id = group.id ?? none;
      const browser = id === none || group.tasks.some(row => browserIds.has(row.task.id));
      const remote = id !== none && group.tasks.some(row => row.hasShared);
      const server = remote ? shared?.categories[id] : undefined;
      const saved = browser ? local.categories[id] : undefined;
      // Keep browser-only rows in their slots even when another device reordered shared rows.
      if (saved && server) {
        const ids = new Set(group.tasks.filter(row => row.hasShared).map(row => row.task.id));
        const slots = new Set(saved.task_ids.filter(task => ids.has(task)));
        const current = [...new Set(server.task_ids.filter(task => slots.has(task)))];
        let index = 0;
        order[id] = [...new Set(saved.task_ids)].map(task => slots.has(task) ? current[index++] ?? task : task);
        order[id].push(...server.task_ids);
      } else order[id] = (remote && !shared ? undefined : saved ?? server)?.task_ids ?? [];
      return [id, { browser, remote, collapsed: !query.trim() && (server?.collapsed ?? saved?.collapsed ?? false) }] as const;
    });
    const flags = new Map(entries);
    const result = groupSavedTaskIds(rows, selected, categories, query, order);
    return { ...result, groups: result.groups.map(group => ({
      ...group, ...flags.get(group.id ?? none)!, name: group.id === null ? "No category" : group.name,
    })) };
  }

  type Change = { type: "collapse" } | { type: "move"; taskId: string; direction: "up" | "down" };
  async function change(category: string | null, action: Change, query = "") {
    if (busy || editing() || query.trim()) return false;
    const id = category ?? none;
    const group = groups().groups.find(g => (g.id ?? none) === id);
    if (!group || (group.remote && !shared)) return false;
    const rows = group.tasks.slice();
    if (action.type === "move") {
      const i = rows.findIndex(row => row.task.id === action.taskId);
      const j = i + (action.direction === "up" ? -1 : 1);
      if (i < 0 || !rows[j]) return false;
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    const collapsed = action.type === "collapse" ? !group.collapsed : group.collapsed;
    const previous = raw, previousLocal = local;
    busy = true;
    error = "";
    try {
      if (group.browser) {
        const entry = { collapsed, task_ids: rows.map(row => row.task.id) };
        const next = savedTaskLayoutSchema.parse({ revision: 0, categories: { ...local.categories, [id]: entry } });
        if (previous === undefined || store().getItem(key) !== previous) {
          readLocal();
          error = "The browser layout changed, please try again.";
          return false;
        }
        const value = JSON.stringify(next);
        store().setItem(key, value);
        local = next;
        raw = value;
      }
      if (group.remote && shared) {
        const base = { category_id: id, expected_revision: shared.revision };
        const operation: SavedTaskLayoutOperation = action.type === "collapse" ? { ...base, type: "collapse", collapsed }
          : { ...base, type: "move", task_ids: rows.filter(row => row.hasShared).map(row => row.task.id) };
        try { shared = await api.changeLayout(operation); }
        catch {
          error = "Check the layout before retrying because the change couldn't be confirmed.";
          if (group.browser && previous !== undefined) {
            local = previousLocal;
            try {
              if (store().getItem(key) === raw) {
                if (previous === null) store().removeItem(key);
                else store().setItem(key, previous);
              }
              readLocal();
            } catch {
              raw = undefined;
              error = "This browser couldn't restore the previous layout in storage.";
            }
          }
          try { shared = await api.readLayout(); } catch { /* Keep the last confirmed order. */ }
          return false;
        }
      }
      return true;
    } catch { error = storageError; return false; }
    finally { busy = false; }
  }

  return { load, groups, change, get available() { return !!shared; }, get busy() { return busy; }, get error() { return error; } };
}
