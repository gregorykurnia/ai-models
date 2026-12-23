import assert from "node:assert/strict";
import test from "node:test";
import { modelName, modelSearch, modelSlug } from "../src/lib/model-names";

test("only the last bracket is shortened, retaining versions and named fallbacks", () => {
  const { name, setting } = modelName("Opus (June 2026) (Adaptive Reasoning, max Effort, Opus 4.8 Fallback)");
  assert.equal(name, "Opus (June 2026)");
  assert.equal(setting, "Max, Opus 4.8 fallback");
  assert.equal(modelName("Sol (Adaptive Reasoning, high effort, Default Fallback)").setting, "High");
  for (const part of ["Reasoning", "Non-reasoning", "Jan '25", "0902", "32B"]) {
    assert.equal(modelName("Sol (" + part + ")").setting, part);
  }
  assert.deepEqual(modelName("Command A"), { name: "Command A", setting: "", bracket: "" });
  assert.equal(modelSlug("Command A+"), "command-a-plus");
  assert.equal(modelSlug("Command A"), "command-a");
});

test("full names with commas take priority over lists of word groups", () => {
  const models = ["Sol (Adaptive Reasoning, High Effort, Default Fallback)", "Haiku", "Other (High Effort)"]
    .map(full => ({ full, ...modelName(full) }));
  const find = (q: string) => models.filter(modelSearch(models, q)).map(m => m.name);
  assert.deepEqual(find(models[0].full.toUpperCase()), ["Sol"]);
  assert.deepEqual(find("sol, haiku"), ["Sol", "Haiku"]);
  assert.deepEqual(find("high sol adaptive"), ["Sol"]);
  assert.deepEqual(find(" , "), ["Sol", "Haiku", "Other"]);
  assert.deepEqual(find("z".repeat(10000)), []);
});
