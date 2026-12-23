import assert from "node:assert/strict";
import test from "node:test";
import { leadSentence, ranking } from "../src/lib/rankings";

const rows = (scores: number[]) => scores.map((score, i) => ({
  score, rank: i + 1, key: String(i), full: "Model " + i, name: "Model " + i,
  company: "A", setting: "", slug: "model-" + i, cost: null,
}));

test("empty, single, tied and short rankings have finite distances", () => {
  assert.deepEqual(ranking([], "elo").shown, []);
  assert.equal(ranking(rows([1]), "elo").lead, null);
  assert.deepEqual(ranking(rows([5, 5, 5]), "elo").shown.map(m => m.distance), [0, 0, 0]);
  assert.deepEqual(ranking(rows([5, 4, 3]), "elo").shown.map(m => m.distance), [0, .5, 1]);
});

test("a tie at the 25th stays solid, even if all 25 tie", () => {
  for (const top of [Array(25).fill(1), Array.from({ length: 25 }, (_, i) => 25 - i)]) {
    const all = rows([...top, 1, .999]);
    assert.equal(ranking(all, "points").shown.length, 25);
    const result = ranking(all, "points", { limit: 50 });
    assert.deepEqual(result.shown.slice(24).map(m => m.beyond), [false, false, true]);
  }
});

test("hidden leaders stay for reference without affecting counts, distances or percentage scale", () => {
  const all = rows([10, 1, 0]);
  const result = ranking(all, "percentage", { stars: new Set(["1"]) });
  assert.equal(result.reference?.rank, 1);
  assert.equal(result.count, 1);
  assert.equal(result.shown[0].distance, .9);
  assert.equal(result.shown[0].scoreText, "1.0%");
  assert.equal(ranking(all, "percentage", { companies: new Set(["B"]) }).reference, null);
});

test("cheapest first uses raw prices, free first and missing last by rank", () => {
  const all = rows([5, 4, 3, 2, 1]).map((m, i) => ({ ...m, cost: [null, .013, .012, 0, null][i] }));
  const result = ranking(all.reverse(), "points", { order: "cost" });
  assert.deepEqual(result.shown.map(m => m.rank), [4, 3, 2, 1, 5]);
  assert.equal(result.missingCosts, 2);
  assert.equal(result.reference, null);
  assert.ok(result.shown.every(m => !m.distance));
});

test("the sentence names the leader and the lead, or who shares first place", () => {
  const say = (scores: number[], kind: string) => leadSentence(rows(scores), kind);
  const dots = " Dots further right are further behind.";
  assert.equal(say([], "elo"), "");
  assert.equal(say([5], "elo"), "Model 0 is the only model ranked here.");
  assert.equal(say([1510, 1500], "elo"), "Model 0 leads by 10 points." + dots);
  assert.equal(say([1501, 1500], "elo"), "Model 0 leads by 1 point." + dots);
  assert.equal(say([1500.2, 1500.1], "elo"), "Model 0 leads by less than 1 point." + dots);
  assert.equal(say([.62, .6], "percentage"), "Model 0 leads by 2.0 percentage points." + dots);
  assert.equal(say([5.01, 5], "integer_score"), "Model 0 leads by less than 0.1 points." + dots);
  assert.equal(say([5, 5, 4], "integer_score"), "Model 0 and Model 1 share first place." + dots);
  assert.equal(say([5, 5, 5], "integer_score"), "3 models share first place.");
});
