import assert from "node:assert/strict";
import test from "node:test";
import { buildComparison, summarizeComparison } from "../src/lib/comparison-draft";
import { readSavedTaskSummaries } from "../src/lib/suitability-storage";
import { buildPlannerData } from "../src/lib/suitability-data";
import { draft } from "./comparison-helpers";

const site = process.env.BASE_URL;
test("the real list counts current matches without changing Firestore or backups", {
  skip: !site || !process.env.FIRESTORE_EMULATOR_HOST,
}, async () => {
  const { default: localHost } = await import("../scripts/local-host.cjs");
  localHost.assertLocalEmulator(process.env);
  process.env.DATA_SOURCE = "local"; // the emulator holds the same rankings, and only Next can read its shared list
  const { getPublishedDataset } = await import("../src/lib/data");
  const { evaluations, entries } = await getPublishedDataset();
  const data = buildPlannerData(evaluations, entries);
  const copy = buildComparison(draft("Current", {
    weights: [{ evaluation_id: evaluations[0].id, weight: 100 }],
    models: [data.candidates.find(c => c.source_model_ids?.includes(data.entries.find(e => e.evaluation_id === evaluations[0].id)!.model_id))!.model_id],
  }), data);
  const url = site + "/api/suitability/tasks";
  const post = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...copy, expected_updated_at: null }) });
  assert.equal(post.status, 200);
  const list = readSavedTaskSummaries(await (await fetch(url)).text());
  const row = list.find(item => item.task.id === copy.task.id)!;
  assert.equal(row.ranked_evaluations, 1);
  assert.equal(row.ranked_evaluations, summarizeComparison(copy).ranked_evaluations);
  const db = (await import("../src/lib/admin")).adminDb();
  const stored = await db.collection("sharedSuitabilityTasks").doc(copy.task.id).get();
  assert.equal(JSON.stringify(stored.data()).includes("ranked_evaluations"), false);
  const opened = await fetch(url + "?taskId=" + copy.task.id);
  assert.equal(opened.status, 200);
  assert.equal((await opened.text()).includes("ranked_evaluations"), false);
});
