import assert from "node:assert/strict";
import test from "node:test";
import type { Entry, Evaluation } from "../src/lib/contract";
import { evaluationCosts } from "../src/lib/evaluation-costs";
import { aggregateMaster, masterIdentityKey } from "../src/lib/master";
import { formatCost } from "../src/lib/score-format";

const key = (model: string) => masterIdentityKey("A", model);
const entry = (evaluation_id: string, model: string, cost_usd: number | null, source_rank = 1) =>
  ({ id: `${evaluation_id}-${model}-${source_rank}`, evaluation_id, model_id: model, model, provider: "A", cost_usd, source_rank, source_row: source_rank }) as Entry;
/** Every model costs $2 on the Index. */
const rowsOf = (entries: Entry[]) => aggregateMaster(
  [...new Set(entries.map(e => e.evaluation_id))].map(id => ({ id, slug: id, display_name: id }) as Evaluation), entries,
  new Map(entries.map(e => [key(e.model), { slug: "", provider: "A", model: e.model, cost_usd: 2, url: "" }]))).rows;
/** One evaluation's costs, in the order of the models asked for. */
const costsOf = (id: string, entries: Entry[], models: string[]) => {
  const { costs, ...rest } = evaluationCosts(id, rowsOf(entries));
  return { ...rest, size: costs.size, costs: models.map(model => costs.get(key(model))) };
};
const borrowers = [["aa-briefcase-analytical-quality-elo", "briefcase-v1-1"], ["aa-briefcase-presentation-elo", "briefcase-v1-1"],
  ["aa-briefcase-rubric-score", "briefcase-v1-1"], ["aa-omniscience-business", "aa-omniscience-index"]];

test("borrowed columns never fill individual holes from the Index or a different run", () => {
  for (const [id, source] of borrowers) {
    const result = costsOf(id, [entry(source, "A", 1), entry(source, "c", 5), entry(id, "a", null), entry(id, "b", 3, 2)], ["a", "b", "c"]);
    assert.equal(result.source, source);
    assert.deepEqual(result.costs, [1, null, undefined], "c isn't in this ranking");
    assert.equal(result.count, 1);
  }
});

test("a duplicate's cost never replaces, fills or stands in for the kept row's, in either order", () => {
  for (const [id, source] of [["x", "x"], ...borrowers]) {
    const others = [entry(source, "b", 7, 3), ...(id === source ? [] : [entry(id, "a", null), entry(id, "b", null, 2)])];
    for (const [kept, dropped, shown] of [[5, 999, 5], [5, null, 5], [0, 999, 0], [null, 999, null]]) {
      const pair = [entry(source, "a", kept, 1), entry(source, " A ", dropped, 2)];
      for (const twice of [pair, [...pair].reverse()]) {
        const { costs, source: from, size } = costsOf(id, [...twice, ...others], ["a", "b"]);
        assert.deepEqual({ costs, from, size }, { costs: [shown, 7], from: source, size: 2 }, `${id}: kept ${kept}, dropped ${dropped}`);
      }
    }
  }
  // The only price is on a dropped row, so the evaluation has none and the whole ranking uses the Index's.
  const only = costsOf("x", [entry("x", "a", 999, 2), entry("x", "a", null, 1), entry("x", "b", null, 3)], ["a", "b"]);
  assert.deepEqual([only.source, only.costs], ["intelligence-index", [2, 2]]);
});

test("a blank name's cost isn't shown, counted, or used to pick the source and the decimals", () => {
  const alone = costsOf("x", [entry("x", "  ", .001), entry("x", "a", null, 2)], ["a", " "]);
  assert.deepEqual(alone, { source: "intelligence-index", decimals: 2, count: 1, size: 1, costs: [2, undefined] });
  const among = costsOf("x", [entry("x", "", .001), entry("x", "a", 1, 2)], ["a"]);
  assert.deepEqual(among, { source: "x", decimals: 2, count: 1, size: 1, costs: [1] });
});

test("missing, zero and small costs use the whole ranking's precision", () => {
  const models = [..."abcde"];
  const costs = (values: number[]) => costsOf("x", models.map((model, i) => entry("x", model, values[i] ?? null, i + 1)), models);
  assert.equal(evaluationCosts("x", rowsOf([entry("x", "a", null)]).map(row => ({ ...row, intelligence_index_cost: null }))).count, 0);
  assert.deepEqual(costs([]).costs, [2, 2, 2, 2, 2]);
  assert.deepEqual(costs([0, 0, 0, 0, 0]).costs, [0, 0, 0, 0, 0]);
  assert.equal(costs([.009, 1, 1, 1, 1]).decimals, 2);
  assert.equal(costs([.009, 1, 1, 1]).decimals, 3);
  assert.deepEqual([null, 0, .0001, .001, 1].map(c => formatCost(c, 3)), ["–", "Free", "<$0.001", "$0.001", "$1.000"]);
});
