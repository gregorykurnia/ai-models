import { masterIdentityKey } from "./master";
import { calculateSuitability, suitabilityTaskSchema, type EvaluationWeight } from "./suitability";
import { pinComparison, type PlannerData, type SavedComparison, type SavedTaskSummary } from "./suitability-storage";

const NAME_LIMIT = 80, COPY_SUFFIX = " (browser copy)";

/** What the form holds. `weight` is NaN while its field is blank or not a number. */
export type ComparisonDraft = {
  /** Given once, when the draft starts, so pressing Save again can't make a second comparison. */
  id: string;
  title: string; request: string;
  category: { id: string; name: string } | null;
  weights: { evaluation_id: string; weight: number }[];
  models: string[];
  pick: string | null;
  /** The saved comparison being edited. */
  base: SavedComparison | null;
};
export type DraftProblem = "title" | "request" | "evaluations" | "weights" | "models" | "pick";

/** A version 4 UUID. `crypto.randomUUID` is missing on pages without HTTPS, such as the phone preview. */
export function newComparisonId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 0x0f | 0x40;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  return [...bytes].map((byte, index) => ([4, 6, 8, 10].includes(index) ? "-" : "") + byte.toString(16).padStart(2, "0")).join("");
}

export const newDraft = (): ComparisonDraft => ({ id: newComparisonId(), title: "", request: "", category: null, weights: [], models: [], pick: null, base: null });

export function draftOf(comparison: SavedComparison): ComparisonDraft {
  const { task } = comparison;
  return { id: task.id, title: task.title, request: task.request,
    category: comparison.category_id ? { id: comparison.category_id, name: comparison.category_name ?? "" } : null,
    weights: task.evaluation_weights.map(({ evaluation_id, weight }) => ({ evaluation_id, weight })),
    models: [...task.candidate_model_ids], pick: task.implementor_model_id ?? null, base: comparison };
}

/** NaN for blank fields and text, which can't be saved. */
export const parseWeight = (text: string) => /^[+-]?(\d+\.?\d*|\.\d+)$/.test(text.trim()) ? Number(text) : NaN;
export const evenWeights = (evaluationIds: string[]) => evaluationIds.map(evaluation_id => ({ evaluation_id, weight: 100 / evaluationIds.length }));
export const weightTotal = (weights: { weight: number }[]) => weights.reduce((sum, { weight }) => sum + weight, 0);
export const weightsCanBeSaved = (weights: { weight: number }[]) => weights.length > 0
  && weights.every(({ weight }) => Number.isFinite(weight) && weight >= 0) && Math.abs(weightTotal(weights) - 100) <= 0.000001;

/** Taking the picked model off the list clears the pick. */
export function withModels(draft: ComparisonDraft, models: string[]): ComparisonDraft {
  return { ...draft, models: [...new Set(models)], pick: draft.pick && models.includes(draft.pick) ? draft.pick : null };
}
export const withPick = (draft: ComparisonDraft, pick: string | null): ComparisonDraft => ({ ...draft, pick: pick && draft.models.includes(pick) ? pick : null });

/** Today's data, with everything the saved comparison has pinned put over it. */
export function workingData(data: PlannerData, base: SavedComparison | null): PlannerData {
  if (!base) return data;
  const merge = <T>(current: T[], pinned: T[], key: (item: T) => string) => [...new Map([...current, ...pinned].map(item => [key(item), item])).values()];
  return { evaluations: merge(data.evaluations, base.evaluations, item => item.id), candidates: merge(data.candidates, base.candidates, item => item.model_id),
    entries: merge(data.entries, base.entries, item => item.id), availableSnapshotIds: [...new Set([...data.availableSnapshotIds, ...base.availableSnapshotIds])] };
}

/** An evaluation the comparison already had keeps its snapshot; one added now gets the current one. */
export function pinnedWeights(draft: ComparisonDraft, data: PlannerData): (EvaluationWeight | null)[] {
  return draft.weights.map(({ evaluation_id, weight }) => {
    const pinned = draft.base?.task.evaluation_weights.find(item => item.evaluation_id === evaluation_id);
    if (pinned) return { ...pinned, weight };
    const evaluation = data.evaluations.find(item => item.id === evaluation_id);
    return evaluation ? { evaluation_id, weight, snapshot_id: evaluation.published_snapshot_id, captured_at: evaluation.captured_at } : null;
  });
}

/** What keeps this draft from being saved, in the order of the form. */
export function draftProblems(draft: ComparisonDraft, current: PlannerData): DraftProblem[] {
  const data = workingData(current, draft.base), weights = pinnedWeights(draft, data), problems: DraftProblem[] = [];
  const known = new Set(data.candidates.map(item => item.model_id));
  if (!draft.title.trim()) problems.push("title");
  if (!draft.request.trim()) problems.push("request");
  if (!weights.length || new Set(draft.weights.map(item => item.evaluation_id)).size !== weights.length
    || weights.some(item => !item || !data.availableSnapshotIds.includes(item.snapshot_id))) problems.push("evaluations");
  else if (!weightsCanBeSaved(draft.weights)) problems.push("weights");
  if (!draft.models.length || new Set(draft.models).size !== draft.models.length || draft.models.some(id => !known.has(id))) problems.push("models");
  if (draft.pick && !draft.models.includes(draft.pick)) problems.push("pick");
  return problems;
}

/** The comparison to save. The save itself dates it. */
export function buildComparison(draft: ComparisonDraft, current: PlannerData, now = new Date()): SavedComparison {
  const problems = draftProblems(draft, current);
  if (problems.length) throw new Error(`This comparison can't be saved yet: ${problems.join(", ")}.`);
  const { base } = draft, data = workingData(current, base), date = now.toISOString();
  const task = suitabilityTaskSchema.parse({ id: base?.task.id ?? draft.id, title: cut(draft.title.trim(), NAME_LIMIT), request: draft.request.trim(),
    evaluation_weights: pinnedWeights(draft, data), candidate_model_ids: draft.models, implementor_model_id: draft.pick || null,
    score_method: "rank_percentile_v1", missing_policy: "exclude_and_show_coverage",
    created_at: base?.task.created_at ?? date, updated_at: date, last_calculated_at: date, schema_version: 1 });
  return { ...pinComparison(task, data), category_id: draft.category?.id ?? null, category_name: draft.category?.name ?? null,
    category_revision: base?.category_revision ?? 0, ...(base?.shared_deleted_at ? { shared_deleted_at: base.shared_deleted_at } : {}) };
}

/** Everything a person can change, for telling edits apart. Leaves out ids, dates and the category's revision. */
export function comparisonContent({ task, category_id }: SavedComparison): string {
  return JSON.stringify([task.title, task.request, category_id ?? null, task.candidate_model_ids, task.implementor_model_id ?? null,
    task.evaluation_weights.map(item => [item.evaluation_id, item.snapshot_id, item.weight])]);
}

/** Whether leaving the form would lose something. */
export function draftChanged(draft: ComparisonDraft): boolean {
  return draftContent(draft) !== draftContent(draft.base ? draftOf(draft.base) : newDraft());
}
/** What a person entered, for telling whether a draft changed while it was being saved. */
export const draftContent = ({ title, request, category, weights, models, pick }: ComparisonDraft) =>
  JSON.stringify([title, request, category?.id ?? null, weights, models, pick]);

/** Cuts without leaving half of an emoji behind. */
const cut = (text: string, length: number) => text.slice(0, length).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
/** Cut after a whole word, with "…". One very long word is cut inside. */
const shorten = (text: string, length: number) => {
  if (text.length <= length) return text;
  const start = cut(text, length - 1), words = /\s/.test(text[start.length]) ? start : start.replace(/\s+\S*$/, "");
  return `${(words.length >= length / 2 ? words : start).replace(/[\s,;:–—-]+$/, "")}…`;
};

/** An edit that may not replace the stored version becomes a comparison of its own. */
export function asOwnCopy(comparison: SavedComparison, id = newComparisonId()): SavedComparison {
  const { shared_deleted_at: _marker, ...rest } = comparison;
  const name = rest.task.title.endsWith(COPY_SUFFIX) ? rest.task.title.slice(0, -COPY_SUFFIX.length) : rest.task.title;
  return { ...rest, category_revision: 0, task: { ...rest.task, id, title: shorten(name, NAME_LIMIT - COPY_SUFFIX.length) + COPY_SUFFIX } };
}

/**
 * The id a browser copy gets when it leaves its own to another edit. One version always gets the same id, so whoever finds
 * that version saved after all, also after a reload, can tell that the moved copy is a leftover of it.
 */
export function movedId({ task: { id, updated_at } }: { task: Pick<SavedComparison["task"], "id" | "updated_at"> }): string {
  const moved = `${id}-${Date.parse(updated_at).toString(36)}`;
  return moved.length <= 128 && !moved.endsWith("NaN") ? moved : newComparisonId();
}

/** The list's line for a comparison that is only in this browser. */
export function summarizeComparison(comparison: SavedComparison): SavedTaskSummary {
  const { task } = comparison;
  let ranked: number | undefined;
  let preview: SavedTaskSummary["preview"] = null;
  try {
    const rows = calculateSuitability({ ...comparison, weights: task.evaluation_weights, candidates: comparison.candidates.filter(item => task.candidate_model_ids.includes(item.model_id)) });
    const row = rows.find(item => item.model_id === task.implementor_model_id) ?? rows[0];
    ranked = row?.ranked_evaluations;
    if (row) preview = { model_id: row.model_id, model: row.model, provider: row.provider, score: row.score, intelligence_index_cost: row.intelligence_index_cost ?? null };
  } catch { /* Missing pinned data is reported when the comparison is opened. */ }
  return {
    task: { id: task.id, title: task.title, request: task.request, evaluation_weights: task.evaluation_weights, implementor_model_id: task.implementor_model_id ?? null,
      created_at: task.created_at, updated_at: task.updated_at, category_id: comparison.category_id ?? null, category_name: comparison.category_name ?? null,
      category_revision: comparison.category_revision ?? 0 },
    ...(ranked === undefined ? {} : { ranked_evaluations: ranked }),
    candidate_count: task.candidate_model_ids.length, evaluations: comparison.evaluations, preview,
  };
}

/** Copies from before costs or identity keys were pinned. */
export const needsCostOrIdentity = (comparison: SavedComparison) => comparison.candidates.some(item => !item.identity_key || item.intelligence_index_cost === undefined);
export function withCostsAndIdentity(comparison: SavedComparison, current: PlannerData["candidates"]): SavedComparison {
  return { ...comparison, category_id: comparison.category_id ?? null, category_name: comparison.category_name ?? null, category_revision: comparison.category_revision ?? 0,
    candidates: comparison.candidates.map(candidate => {
      const identity_key = candidate.identity_key ?? masterIdentityKey(candidate.provider, candidate.model);
      if (candidate.intelligence_index_cost !== undefined) return { ...candidate, identity_key };
      const match = current.find(item => item.model_id === candidate.model_id) ?? current.find(item => item.identity_key === identity_key);
      return { ...candidate, identity_key, intelligence_index_cost: match?.intelligence_index_cost ?? null };
    }) };
}
