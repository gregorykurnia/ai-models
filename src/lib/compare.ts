import { evenWeights, pinnedWeights, weightTotal, type ComparisonDraft } from "./comparison-draft";
import { calculateSuitability, type SuitabilityResult } from "./suitability";
import type { PlannerData } from "./suitability-storage";

/** `href` is empty for an evaluation the site no longer has. */
export type Choice = { id: string; name: string; href: string; count: number };
/** `slug` is empty for a model the site no longer has. */
export type ModelChoice = { id: string; key: string; slug: string; name: string; setting: string; full: string; company: string; order: number };
export type CompareData = { planner: PlannerData; models: ModelChoice[] };
export type Order = { sort: "score" | "cost"; full: boolean };
export const orders = [["score", "Best match first"], ["cost", "Cheapest first"]] as const;
export const listed = (a: string[]) => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
export const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
export const label = (model: ModelChoice) => [model.name, model.setting].filter(Boolean).join(" ");
export const nice = (value: number) => String(Number(value.toFixed(1)));

type Weights = ComparisonDraft["weights"];
export function liveWeights(weights: Weights) {
  const clean = weights.map(w => ({ ...w, weight: Number.isFinite(w.weight) && w.weight > 0 ? w.weight : 0 }));
  // Leave headroom for rank × weight, even when someone pastes an enormous number.
  const max = Math.max(...clean.map(w => w.weight));
  return max > 1e290 ? clean.map(w => ({ ...w, weight: w.weight / max })) : clean;
}

export function scaleWeights(weights: Weights) {
  const clean = liveWeights(weights), total = weightTotal(clean);
  if (!total) {
    const equal = evenWeights(clean.map(w => w.evaluation_id));
    if (equal.length) equal[equal.length - 1].weight = 100 - weightTotal(equal.slice(0, -1));
    return equal;
  }
  const scaled = clean.map(w => ({ ...w, weight: Math.round(100 * (w.weight / total)) }));
  // Put rounding differences on the largest share. Many small shares can round up together.
  for (let delta = 100 - weightTotal(scaled); delta && scaled.length;) {
    const largest = scaled.reduce((a, b) => a.weight >= b.weight ? a : b);
    const change = Math.max(-largest.weight, delta);
    largest.weight += change;
    delta -= change;
  }
  return scaled;
}

export function liveMatches(data: PlannerData, draft: ComparisonDraft) {
  const clean = liveWeights(draft.weights);
  if (!weightTotal(clean) || !draft.models.length) return [];
  const weights = pinnedWeights({ ...draft, weights: clean }, data);
  if (weights.some(w => !w)) throw new Error("Missing evaluation");
  const chosen = new Set(draft.models);
  return calculateSuitability({ ...data, weights: weights.filter(w => w !== null), candidates: data.candidates.filter(c => chosen.has(c.model_id)) });
}

export const costOf = (r: SuitabilityResult) => r.intelligence_index_cost?.cost_usd ?? null;
export function orderedMatches(all: SuitabilityResult[], order: Order) {
  const rows = all.filter(r => !order.full || r.complete_coverage);
  if (order.sort === "cost") rows.sort((a, b) => (costOf(a) ?? Infinity) - (costOf(b) ?? Infinity) || a.model.localeCompare(b.model));
  return rows;
}

export function findModels(models: ModelChoice[], query: string) {
  const terms = query.toLowerCase().split(",").map(t => t.trim()).filter(Boolean).map(t => t.split(/\s+/));
  if (!terms.length) return models;
  return models.filter(m => {
    const text = [label(m), m.full, m.company].join(" ").toLowerCase();
    return terms.some(words => words.every(word => text.includes(word)));
  });
}
