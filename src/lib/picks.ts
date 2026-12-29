import { z } from "zod";
import leaderboardSource from "../../data/leaderboards.json";
import source from "../../picks/picks.json";
import { buildCatalogue, hasName } from "./catalogue";
import type { Evaluation } from "./contract";
import { masterEvaluationLabel, type MasterRow } from "./master";
import { rankingHref } from "./ranking-data";
import { scoreFormat } from "./score-format";
import { rankComponent } from "./suitability";

// picks/picks.json holds what the owner does and the models they chose for it. docs/PICKS.md says how to change it.

const text = z.string().trim().min(1);
const id = z.string().regex(/^[a-z0-9-]{1,80}$/, "Use a-z, 0-9 and -");
const known = new Map(leaderboardSource.evaluations.map(evaluation => [evaluation.slug, evaluation]));

const taskSchema = z.strictObject({
  id, title: text, goal: text,
  /** The end of the model's address on the site: "claude-opus-5-6-max" for /models/claude-opus-5-6-max. */
  pick: id, alternative: id.optional(),
  /** A model that works on the task together with the pick. Never next to an alternative. */
  partner: id.optional(),
  /** A model that looks for gaps in the finished work. Fits next to a partner or an alternative. */
  checker: id.optional(),
  /** The most important first. Empty when no evaluation tests this. */
  evaluations: z.array(z.strictObject({ slug: z.string().refine(slug => known.has(slug), "Unknown evaluation"), why: text })).max(4),
});
const categorySchema = z.strictObject({ id, category: text, tasks: z.array(taskSchema).min(1) });
const picksSchema = z.strictObject({ items: z.array(z.union([categorySchema, taskSchema])) }).superRefine(({ items }, ctx) => {
  const seen = new Set<string>();
  const once = (id: string) => { if (seen.has(id)) ctx.addIssue({ code: "custom", message: `Duplicate id "${id}"` }); seen.add(id); };
  for (const item of items) {
    once(item.id);
    if ("tasks" in item) for (const task of item.tasks) once(task.id);
    for (const task of "tasks" in item ? item.tasks : [item]) {
      if (task.alternative && task.partner) ctx.addIssue({ code: "custom", message: `"${task.id}" has both an alternative and a partner` });
      if (task.partner === task.pick) ctx.addIssue({ code: "custom", message: `"${task.id}" has the same pick and partner` });
      if (task.alternative === task.pick) ctx.addIssue({ code: "custom", message: `"${task.id}" has the same pick and alternative` });
      if (task.checker && [task.pick, task.alternative, task.partner].includes(task.checker)) ctx.addIssue({ code: "custom", message: `"${task.id}" has a checker that already works on it` });
      if (new Set(task.evaluations.map(({ slug }) => slug)).size !== task.evaluations.length) ctx.addIssue({ code: "custom", message: `"${task.id}" names an evaluation twice` });
    }
  }
});

export type Picks = z.infer<typeof picksSchema>;
type Task = z.infer<typeof taskSchema>;

export function validatePicks(file: string, value: unknown): Picks {
  const result = picksSchema.safeParse(value);
  if (!result.success) throw new Error(`Invalid picks ${file}\n${z.prettifyError(result.error)}`);
  return result.data;
}

export const picks = validatePicks("picks/picks.json", source);

export type PickScore = { text: string; rank: number; total: number };
/** One chosen model. `slug` is empty when the data no longer has it. */
export type PickModel = {
  key: string; slug: string; name: string; setting: string; company: string;
  scores: (PickScore | null)[];
  /** The average of its points, 100 for first place and 0 for last, over the evaluations that rank it. */
  overall: number | null;
};
export type PickTask = { id: string; title: string; goal: string; evaluations: { name: string; href: string; why: string }[]; pick: PickModel; alternative: PickModel | null; partner: PickModel | null; checker: PickModel | null };
/** `category` is null for a task on its own. */
export type PickItem = { id: string; category: string | null; tasks: PickTask[] };

type Source = { evaluations: readonly Evaluation[]; rows: readonly MasterRow[] };

/** The picks with today's scores. */
export function picksData({ items }: Picks, { evaluations, rows: all }: Source, personality: Parameters<typeof buildCatalogue>[1]): PickItem[] {
  const rows = all.filter(hasName), byIdentity = new Map(rows.map(row => [row.identity_key, row]));
  const { bySlug } = buildCatalogue(rows, personality);
  const boards = new Map(evaluations.map(evaluation => {
    const entries = rows.flatMap(row => row.cells[evaluation.id]?.entry ?? []);
    return [evaluation.slug, { id: evaluation.id, total: entries.length, format: scoreFormat(evaluation.score_kind, entries.map(entry => entry.score_value)) }];
  }));

  function model(address: string, slugs: string[]): PickModel {
    const found = bySlug.get(address), row = found && byIdentity.get(found.key), points: number[] = [];
    const scores = slugs.map((slug): PickScore | null => {
      const board = boards.get(slug), entry = board && row?.cells[board.id]?.entry;
      if (!entry) return null;
      points.push(rankComponent(entry.source_rank, board.total));
      return { text: board.format.score(entry.score_value), rank: entry.source_rank, total: board.total };
    });
    return { key: found?.key ?? "", slug: found?.slug ?? "", name: found?.name ?? address, setting: found?.setting ?? "", company: found?.company ?? "No longer in the data", scores,
      overall: points.length ? points.reduce((sum, each) => sum + each, 0) / points.length : null };
  }
  function task({ id, title, goal, pick, alternative, partner, checker, evaluations: wanted }: Task): PickTask {
    const slugs = wanted.map(({ slug }) => slug);
    return { id, title, goal, evaluations: wanted.map(({ slug, why }) => ({ name: masterEvaluationLabel(known.get(slug)!), href: boards.has(slug) ? rankingHref(slug) : "", why })),
      pick: model(pick, slugs), alternative: alternative ? model(alternative, slugs) : null, partner: partner ? model(partner, slugs) : null, checker: checker ? model(checker, slugs) : null };
  }
  return items.map(item => "tasks" in item ? { id: item.id, category: item.category, tasks: item.tasks.map(task) } : { id: item.id, category: null, tasks: [task(item)] });
}
