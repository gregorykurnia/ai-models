import assert from "node:assert/strict";
import test from "node:test";
import { ranking } from "../src/lib/rankings";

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
