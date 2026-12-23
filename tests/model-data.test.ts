import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { Entry, Evaluation } from "../src/lib/contract";
import { aggregateMaster } from "../src/lib/master";
import { beatenPercent, modelData } from "../src/lib/model-data";
import { modelName, modelSlug } from "../src/lib/model-names";
import { getPersonalityDataset } from "../src/lib/personality";

const data = JSON.parse(readFileSync("data/leaderboards.json", "utf8")) as { evaluations: Evaluation[]; entries: Entry[] };
const people = getPersonalityDataset();
const [a, b] = data.evaluations;
const index = data.evaluations.find(e => e.id === "intelligence-index")!;
const entry = (e: Evaluation, model: string, rank: number, cost: number | null = null): Entry => ({
  ...data.entries[0], evaluation_id: e.id, model, provider: "Test", source_rank: rank, cost_usd: cost,
});
function source(entries: Entry[]) {
  const evaluations = [a, b, index];
  return { evaluations, rows: aggregateMaster(evaluations, entries).rows };
}

test("strictly beaten share orders places ahead of raw rank and ignores blank and duplicate entries", () => {
  const entries = [
    entry(a, "First", 1), entry(a, "Tied", 2), entry(a, "Test", 2, .5), entry(a, "TEST", 4, 99), entry(a, " ", 5),
    ...["First", "Second", "Test", "Fourth", "Fifth"].map((m, i) => entry(b, m, i + 1)),
  ];
  for (const data of [source(entries), source(entries.reverse())]) {
    const model = modelData("test", data, people)!;
    assert.deepEqual(model.places.map(p => [p.rank, p.total, p.beaten]), [[3, 5, .5], [2, 3, 0]]);
    assert.equal(model.cost?.value, "$0.50");
    assert.equal(modelData("nope", data, people), null);
  }
});

test("only the ranked evaluations used in the average are marked, including partial coverage", () => {
  const data = source([entry(a, "Test", 1), entry(index, "Test", 7)]);
  const profile = modelData("test", data, people)!;
  assert.deepEqual(profile.places.filter(p => p.inAverage).map(p => p.rank), [7]);
  assert.deepEqual(profile.average, { count: 1, score: 7 });
  const without = modelData("test", source([entry(a, "Test", 1)]), people)!;
  assert.equal(without.average, null);
  assert.ok(without.places.every(p => !p.inAverage));
});

test("Index cost wins even if free, else name the widest measured run, never a missing price", () => {
  const data = source([entry(a, "Test", 1, 1), entry(b, "Test", 1, .002), entry(b, "Other", 2, 2)]);
  const model = modelData("test", data, people)!;
  assert.deepEqual(model.cost, { name: model.places.find(p => p.slug === b.slug)!.name, value: "$0.002" });
  const row = data.rows.find(r => r.model === "Test")!;
  row.intelligence_index_cost = { model: "Test", provider: "Test", cost_usd: 0, slug: "test", url: "https://example.org" };
  assert.deepEqual(modelData("test", data, people)!.cost, { name: "", value: "Free" });
  assert.equal(modelData("test", source([entry(a, "Test", 1)]), people)!.cost, null);
});

test("settings stay with their company in every ranking, defaulting to Index or the most settings", () => {
  const entries = [entry(a, "Test", 1), entry(a, "Test (Low)", 2), { ...entry(a, "Test (Other)", 3), provider: "Other" },
    entry(b, "Test", 1), entry(b, "Test (Low)", 3), entry(b, "Test (High)", 2, 0)];
  const profile = modelData("test", source(entries), people)!;
  assert.equal(profile.fallback.slug, b.slug);
  assert.deepEqual(profile.settings.find(s => s.slug === a.slug)?.others.map(o => o.setting), ["Low"]);
  assert.deepEqual(profile.settings.find(s => s.slug === b.slug)?.others.map(o => o.cost), ["Free", "–"]);
  assert.equal(modelData("test", source([...entries, entry(index, "Test (Low)", 2)]), people)!.fallback.href, "/");
});

test("personality alone has no invented places or facts, missing scores are omitted and Slop appears once", () => {
  const voice = structuredClone(people.models[0]);
  const data = source([]);
  const { name, setting } = modelName(voice.name);
  voice.index_percentiles.expressiveness = null;
  delete voice.traits.structured;
  const profile = modelData(modelSlug(name + " " + setting), data, { ...people, models: [voice] })!;
  assert.equal(profile.places.length, 0);
  assert.equal(profile.cost, null);
  assert.equal(profile.voice?.lines.filter(line => line.key === "slop" && line.low).length, 1);
  assert.ok(!profile.voice?.lines.some(line => ["structured", "expressiveness"].includes(line.key)));
});

test("the share beaten rounds down, but never below a whole percent it reaches", () => {
  for (let beaten = 0; beaten <= 100; beaten++) assert.equal(beatenPercent(beaten / 100), beaten);
  assert.equal(beatenPercent(345 / 346), 99);
});
