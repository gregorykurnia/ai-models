import { hasName } from "./catalogue";
import type { MasterRow } from "./master";

const sameRun = new Map([
  ["aa-briefcase-analytical-quality-elo", "briefcase-v1-1"],
  ["aa-briefcase-presentation-elo", "briefcase-v1-1"],
  ["aa-briefcase-rubric-score", "briefcase-v1-1"],
  ["aa-omniscience-business", "aa-omniscience-index"],
]);

export function costEvaluation(id: string) {
  return sameRun.get(id) ?? id;
}

type CostRow = Pick<MasterRow, "identity_key" | "model" | "intelligence_index_cost"> & {
  cells: Record<string, { entry: Pick<MasterRow["cells"][string]["entry"], "cost_usd"> }>;
};

/** The costs of one ranking's models, by identity key. `rows` are all of `aggregateMaster`'s: a price comes from the entry it kept, never from a duplicate it dropped. */
export function evaluationCosts(id: string, rows: readonly CostRow[]) {
  const from = costEvaluation(id), named = rows.filter(hasName);
  const own = (row: CostRow) => row.cells[from]?.entry.cost_usd ?? null;
  const measured = named.some(row => own(row) !== null);
  const source = measured ? from : "intelligence-index";
  const costs = new Map(named.filter(row => row.cells[id])
    .map(row => [row.identity_key, measured ? own(row) : row.intelligence_index_cost?.cost_usd ?? null]));
  const known = [...costs.values()].filter(c => c !== null);
  const decimals = known.filter(c => c > 0 && c < .01).length > known.length / 5 ? 3 : 2;
  return { source, costs, decimals, count: known.length };
}
