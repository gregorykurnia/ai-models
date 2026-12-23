import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Dataset } from "../src/lib/contract";
import { buildPlannerData } from "../src/lib/suitability-data";
import { findModels, liveMatches, orderedMatches, scaleWeights, type ModelChoice } from "../src/lib/compare";
import { parseWeight, weightTotal, weightsCanBeSaved, withModels, withPick } from "../src/lib/comparison-draft";
import { calculateSuitability } from "../src/lib/suitability";
import { draft, recorded } from "./comparison-helpers";

test("200 mixes give the calculator's order, match, coverage, ranks and every point", () => {
  const source: Dataset = JSON.parse(readFileSync(new URL("../data/leaderboards.json", import.meta.url), "utf8"));
  const data = buildPlannerData(source.evaluations, source.entries);
  let seed = 312;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 200; i++) {
    const weights = data.evaluations.filter((_, i) => random() < .35 || i === 0).map((e, i) => ({
      evaluation_id: e.id, captured_at: e.captured_at, snapshot_id: e.published_snapshot_id, weight: i && random() < .3 ? 0 : 1 + random() * 100,
    }));
    const candidates = data.candidates.filter((_, i) => random() < .07 || i === 0);
    const actual = liveMatches(data, draft("Random", { weights: weights.map(({ evaluation_id, weight }) => ({ evaluation_id, weight })), models: candidates.map(c => c.model_id) }));
    assert.deepEqual(orderedMatches(actual, { sort: "score", full: false }), calculateSuitability({ ...data, candidates, weights }));
  }
});

test("blank, negative and zero count as zero, 60 still ranks, only 100 saves", () => {
  const d = draft();
  for (const text of ["", "-3", "0", "no", "1".repeat(400)]) {
    const weights = d.weights.map((w, i) => ({ ...w, weight: i ? parseWeight(text) : 60 }));
    assert.equal(weightsCanBeSaved(weights), false);
    assert.equal(liveMatches(recorded, { ...d, weights })[0].total_weight, 60);
    assert.equal(weightTotal(scaleWeights(weights)), 100);
    weights[0].weight = 0;
    assert.deepEqual(liveMatches(recorded, { ...d, weights }), []);
    assert.equal(weightTotal(scaleWeights(weights)), 100);
  }
  for (const n of [1, 3, 6, 17, 21]) {
    const scaled = scaleWeights(Array.from({ length: n }, (_, i) => ({ evaluation_id: String(i), weight: 0 })));
    assert.equal(weightTotal(scaled), 100);
    assert.ok(weightsCanBeSaved(scaled));
  }
});

test("a missing zero-weight rank is complete, none gets a dash, missing cost comes last", () => {
  const d = draft(), candidate = recorded.candidates[0];
  const candidates = [candidate, { ...candidate, model_id: "absent", source_model_ids: [], intelligence_index_cost: null }];
  const weights = d.weights.map((w, i) => ({ ...w, weight: i ? 0 : 60 }));
  const entries = [{ ...recorded.entries[0], model_id: candidate.model_id, evaluation_id: weights[0].evaluation_id,
    snapshot_id: recorded.evaluations[0].published_snapshot_id }];
  const rows = liveMatches({ ...recorded, candidates, entries }, { ...d, weights, models: [candidate.model_id, "absent"] });
  assert.ok(rows[0].complete_coverage);
  assert.equal(rows[0].ranked_evaluations, 1);
  assert.equal(rows[1].score, null);
  assert.equal(rows[1].complete_coverage, false);
  const paid = { ...rows[0], intelligence_index_cost: { cost_usd: .6, url: "", slug: "", captured_at: "" } };
  assert.deepEqual(orderedMatches([rows[1], paid], { sort: "cost", full: false }), [paid, rows[1]]);
  assert.deepEqual(orderedMatches(rows, { sort: "score", full: true }), [rows[0]]);
});

test("repeated search terms and starred selections cannot duplicate models, removal clears the pick", () => {
  const models: ModelChoice[] = [{ name: "Test", full: "TEST (high)", setting: "High", company: "Lab", id: "m", key: "k", order: 1, slug: "t" }];
  assert.deepEqual(findModels(models, "lab HIGH,  test, LAB"), models);
  assert.deepEqual(findModels(models, ", ,"), models);
  assert.deepEqual(findModels(models, "absent"), []);
  const d = withPick(withModels(draft(), ["m", "m"]), "m");
  assert.deepEqual(d.models, ["m"]);
  assert.equal(withModels(d, []).pick, null);
});
