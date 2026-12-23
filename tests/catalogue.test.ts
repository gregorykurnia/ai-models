import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCatalogue } from "../src/lib/catalogue";
import { aggregateMaster, masterIdentityKey } from "../src/lib/master";
import { getPersonalityDataset } from "../src/lib/personality";

const row = (model: string, provider: string, source_rank: number) => ({ model, provider, source_rank });

test("every bundled model has a distinct name and setting, key and address", () => {
  const { evaluations, entries } = JSON.parse(readFileSync("data/leaderboards.json", "utf8"));
  const { rows } = aggregateMaster(evaluations, entries);
  const personality = getPersonalityDataset().models;
  const { byKey, bySlug } = buildCatalogue(rows, personality);
  const models = [...byKey.values()];
  assert.equal(new Set(models.map(m => JSON.stringify([m.name, m.setting]))).size, models.length);
  assert.equal(new Set(models.map(m => m.slug)).size, models.length);
  for (const m of models) assert.equal(bySlug.get(m.slug), m);
  for (const m of [...rows, ...personality]) assert.ok(byKey.has(m.identity_key));
});

test("full brackets distinguish settings within a company and the plain URL keeps the best rank", () => {
  const { bySlug } = buildCatalogue([row("Sol (High)", "A", 8), row("Sol (High Effort)", "A", 1)], []);
  assert.equal(bySlug.get("sol-high")?.setting, "High Effort");
  assert.equal(bySlug.get("sol-high-effort")?.setting, "High Effort");
  assert.equal(bySlug.get("sol-high-a")?.setting, "High");
});

test("shared names add companies, ranked spellings win over aliases and personality-only models join", () => {
  const { byKey, bySlug } = buildCatalogue([row("Sol", "A", 4), row("Sol", "Z.ai", 2)], [
    { name: " SOL ", provider: "Z AI" }, { name: "Solo", provider: "B" }, { name: " ", provider: "B" },
  ]);
  assert.equal(byKey.size, 3);
  assert.equal(bySlug.get("sol")?.key, masterIdentityKey("Z AI", "sol"));
  assert.equal(bySlug.get("sol-z-ai")?.full, "Sol");
  assert.equal(bySlug.get("sol-a")?.company, "A");
  assert.equal(bySlug.get("solo")?.company, "B");
});
