import { z } from "zod";

/** Ids of tasks and categories, first to last. One list serves both: each is only compared with its own neighbours. */
export const picksOrderSchema = z.object({ order: z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).max(1000) });

type Named = { id: string };

/** Puts items, and the tasks within each, in the saved order. New ones follow in the order of the file. */
export function inOrder<Item extends Named & { tasks: Named[] }>(items: readonly Item[], order: readonly string[]): Item[] {
  const at = new Map(order.map((id, i) => [id, i])), place = ({ id }: Named) => at.get(id) ?? order.length;
  const sort = <T extends Named>(list: readonly T[]) => [...list].sort((a, b) => place(a) - place(b));
  return sort(items).map(item => ({ ...item, tasks: sort(item.tasks) }));
}

/** The whole order after one step up (-1) or down (1), or null when there is nothing to change places with. */
export function moved(items: readonly (Named & { tasks: readonly Named[] })[], id: string, by: -1 | 1): string[] | null {
  const next = items.map(item => ({ id: item.id, tasks: item.tasks.map(task => task.id) }));
  const swap = <T>(list: T[], i: number) => {
    if (i < 0 || !(i + by in list)) return false;
    [list[i], list[i + by]] = [list[i + by], list[i]];
    return true;
  };
  // A task on its own has the same id as the item around it, and moves as that item.
  const top = next.findIndex(item => item.id === id);
  const done = top >= 0 ? swap(next, top) : next.some(item => swap(item.tasks, item.tasks.indexOf(id)));
  return done ? [...new Set(next.flatMap(item => [item.id, ...item.tasks]))] : null;
}
