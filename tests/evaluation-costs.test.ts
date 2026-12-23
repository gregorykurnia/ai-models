import assert from "node:assert/strict";
import test from "node:test";
import { evaluationCosts } from "../src/lib/evaluation-costs";
import { masterIdentityKey } from "../src/lib/master";
import { formatCost } from "../src/lib/score-format";

const keys = ["a", "b", "c", "d", "e"].map(m => masterIdentityKey("A", m));
const index = new Map(keys.map(k => [k, 2]));
const entry = (evaluation_id: string, model: string, cost_usd: number | null) =>
  ({ evaluation_id, model, provider: "A", cost_usd });

test("borrowed columns never fill individual holes from the Index or a different run", () => {
  for (const id of ["aa-briefcase-analytical-quality-elo", "aa-briefcase-presentation-elo",
    "aa-briefcase-rubric-score", "aa-omniscience-business"]) {
    const source = id.includes("briefcase") ? "briefcase-v1-1" : "aa-omniscience-index";
    const result = evaluationCosts(id, [entry(source, "A", 1), entry(id, "b", 3)], keys, index);
    assert.equal(result.source, source);
    assert.deepEqual(result.costs, [1, null, null, null, null]);
  }
});

test("missing, zero and small costs use the whole ranking's precision", () => {
  const costs = (values: number[]) => evaluationCosts("x",
    values.map((v, i) => entry("x", "abcde"[i], v)), keys, index);
  assert.equal(evaluationCosts("x", [], keys, new Map()).count, 0);
  assert.deepEqual(costs([]).costs, [2, 2, 2, 2, 2]);
  assert.deepEqual(costs([0, 0, 0, 0, 0]).costs, [0, 0, 0, 0, 0]);
  assert.equal(costs([.009, 1, 1, 1, 1]).decimals, 2);
  assert.equal(costs([.009, 1, 1, 1]).decimals, 3);
  assert.deepEqual([null, 0, .0001, .001, 1].map(c => formatCost(c, 3)), ["–", "Free", "<$0.001", "$0.001", "$1.000"]);
});
