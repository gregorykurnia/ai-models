import type { Entry } from "./contract";
import { masterIdentityKey } from "./master";

const sameRun = new Map([
  ["aa-briefcase-analytical-quality-elo", "briefcase-v1-1"],
  ["aa-briefcase-presentation-elo", "briefcase-v1-1"],
  ["aa-briefcase-rubric-score", "briefcase-v1-1"],
  ["aa-omniscience-business", "aa-omniscience-index"],
]);

export function costEvaluation(id: string) {
  return sameRun.get(id) ?? id;
}

type CostEntry = Pick<Entry, "evaluation_id" | "provider" | "model" | "cost_usd">;

export function evaluationCosts(id: string, entries: readonly CostEntry[], keys: readonly string[],
  indexCosts: ReadonlyMap<string, number | null>) {
  const from = costEvaluation(id);
  const measured = new Map<string, number>();
  for (const row of entries) {
    if (row.evaluation_id === from && row.cost_usd != null) {
      measured.set(masterIdentityKey(row.provider, row.model), row.cost_usd);
    }
  }
  const source = measured.size ? from : "intelligence-index";
  const column = measured.size ? measured : indexCosts;
  const costs = keys.map(key => column.get(key) ?? null);
  const known = costs.filter(c => c !== null);
  const decimals = known.filter(c => c > 0 && c < .01).length > known.length / 5 ? 3 : 2;
  return { source, costs, decimals, count: known.length };
}

export function formatCost(value: number | null | undefined, decimals = 2) {
  if (value == null) return "–";
  if (value === 0) return "Free";
  const minimum = 10 ** -decimals;
  return value < minimum ? "<$" + minimum.toFixed(decimals) : "$" + value.toFixed(decimals);
}
