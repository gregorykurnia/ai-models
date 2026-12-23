import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import leaderboardSource from "../data/leaderboards.json";
import { dynamicParams, generateStaticParams } from "../src/app/workflows/[slug]/page";
import WorkflowsPage from "../src/app/workflows/page";
import modelListSource from "../workflows/models.json";
import benchmarkBar from "./fixtures/workflows/benchmark-bar.json";
import modelListExample from "./fixtures/workflows/model-list-example.json";
import example from "./fixtures/workflows/scoring-example.json";
import solEfforts from "./fixtures/workflows/sol-efforts.json";
import { WhyTables } from "../src/atlas/why-sheet";
import { WorkflowPage, WorkflowsPage as WorkflowsView } from "../src/atlas/workflow";
import { getMasterDataset } from "../src/lib/data";
import { buildCatalogue } from "../src/lib/catalogue";
import { masterEvaluationLabel, masterIdentityKey, type MasterRow } from "../src/lib/master";
import { getPersonalityDataset, type PersonalityModel } from "../src/lib/personality";
import { workflowData, yourModels, type StepRow } from "../src/lib/workflow-data";
import { workflowModelList, workflows } from "../src/lib/workflow-registry";
import {
  barRank,
  evaluationRanks,
  familyKey,
  onList,
  rankStep,
  scoreTarget,
  stepNotes,
  stepPicks,
  validateModelList,
  validateWorkflow,
  type RankedWorkflowModel,
  type WorkflowModelList,
  type WorkflowStep,
} from "../src/lib/workflows";

const file = "tests/fixtures/workflows/scoring-example.json";
const listFile = "tests/fixtures/workflows/model-list-example.json";
const [step] = validateWorkflow(file, example).steps;
const sincereStep: WorkflowStep = { ...step, targets: [{ trait: "sincere", aim: "high" }] };
const personality = getPersonalityDataset();
const fixtureList = validateModelList(listFile, modelListExample);

function model(
  name: string,
  traits: Record<string, number | null> = {},
  indexPercentiles: Record<string, number | null> = {},
  provider = "Fixture",
): PersonalityModel {
  return {
    name,
    provider,
    identity_key: masterIdentityKey(provider, name),
    index_percentiles: indexPercentiles,
    traits: Object.fromEntries(Object.entries(traits).map(([key, percentile]) =>
      [key, { percentile, elo: null, elo_interval: null }])),
  };
}

function rankCell(slug: string, rank: number) {
  return { entry: { source_rank: rank }, href: `/leaderboards/${slug}` };
}

const benchmarkStep = { ...sincereStep, evaluations: benchmarkBar.evaluations };
const benchmarkDataset = { ...personality, models: benchmarkBar.models.map(({ name, fit, provider }) =>
  model(name, { sincere: fit }, {}, provider)) };
const benchmarkRows = benchmarkBar.models.map(({ name, provider, ranks }) => ({
  identity_key: masterIdentityKey(provider, name),
  cells: Object.fromEntries(benchmarkBar.evaluations.flatMap((slug, index) => {
    const rank = ranks[index];
    return rank === null ? [] : [[slug, rankCell(slug, rank)]];
  })),
}));

async function bundledMasterRows() {
  const previousSource = process.env.DATA_SOURCE;
  delete process.env.DATA_SOURCE;
  try {
    return (await getMasterDataset()).rows;
  } finally {
    if (previousSource !== undefined) process.env.DATA_SOURCE = previousSource;
  }
}

test("target scores reward the chosen aim", () => {
  assert.equal(scoreTarget(80, "high"), 80);
  assert.equal(scoreTarget(80, "low"), 20);
  assert.equal(scoreTarget(80, "moderate"), 40);
  assert.equal(scoreTarget(50, "moderate"), 100);
});

test("Fit averages trait and index scores, skips nulls and sorts missing Fit last", () => {
  const dataset = { ...personality, models: [
    model("A missing", { sincere: null }),
    model("Complete", { sincere: 80, slop: 70 }, { warmth: 80 }),
    model("Zero", { slop: 100 }),
    model("Partial", { sincere: 80, slop: 20 }, { warmth: null }),
  ] };
  const ranked = rankStep(step, dataset, fixtureList, []);
  assert.deepEqual(ranked.map(row => [row.model.name, row.percentiles, row.fit]), [
    ["Partial", [80, null, 20], 80],
    ["Complete", [80, 80, 70], (80 + 40 + 30) / 3],
    ["Zero", [null, null, 100], 0],
    ["A missing", [null, null, null], null],
  ]);
  assert.deepEqual(rankStep({ ...step, evaluations: undefined }, dataset, fixtureList, []), ranked);
});

test("unrounded Fit takes precedence and equal Fit sorts by model name", () => {
  const dataset = { ...personality, models: [
    model("Zulu", { sincere: 80.92 }),
    model("Aaron", { sincere: 80.91 }),
    model("Alpha", { sincere: 80.92 }),
  ] };
  assert.deepEqual(rankStep(sincereStep, dataset, fixtureList, [], 3).map(row => row.model.name), ["Alpha", "Zulu", "Aaron"]);
  assert.equal(rankStep(sincereStep, dataset, fixtureList, [], 2).length, 2);
});

test("Fit ties sort by model name when adding the same scores in a different order", () => {
  const tiedStep: WorkflowStep = { ...step, targets: [
    { trait: "sincere", aim: "high" },
    { trait: "truthful", aim: "high" },
    { trait: "creative", aim: "high" },
  ] };
  const dataset = { ...personality, models: [
    model("Zulu", { sincere: 98.1, truthful: 84.77, creative: 98.1 }),
    model("Alpha", { sincere: 98.1, truthful: 98.1, creative: 84.77 }),
  ] };
  assert.deepEqual(rankStep(tiedStep, dataset, fixtureList, []).map(row => row.model.name), ["Alpha", "Zulu"]);
});

test("detail keeps five Sol variants and the overview picks three families", () => {
  const models = solEfforts.map(({ name, percentile, provider }) => model(name, { sincere: percentile }, {}, provider));
  const dataset = { ...personality, models };
  const ranked = rankStep(sincereStep, dataset, workflowModelList, []);
  assert.deepEqual(ranked.map(row => row.model.name), ["Max", "XHigh", "High", "Medium", "Low"]
    .map(effort => `GPT-6.2 Sol (${effort})`));

  const { pick, runnersUp } = stepPicks(sincereStep, dataset, workflowModelList, []);
  assert.equal(pick?.model.name, "GPT-6.2 Sol (Max)");
  assert.deepEqual(runnersUp.map(row => row.model.name), ["GPT-6.2 Astra (High)", "Claude Sonnet 5.5 (Max with fallback)"]);
  assert.deepEqual(stepPicks(sincereStep, { ...dataset, models: [] }, workflowModelList, []), { pick: null, runnersUp: [] });
});

test("the benchmark bar rounds down with a minimum rank of one", () => {
  assert.deepEqual([157, 158, 3].map(barRank), [39, 39, 1]);
});

test("rank 39 of 157 clears the bar, rank 40 and unranked models miss", () => {
  const atBar = model("At the bar", { sincere: 80 });
  const belowBar = model("Below the bar", { sincere: 90 });
  const unranked = model("Unranked", { sincere: 100 });
  const dataset = { ...personality, models: [unranked, belowBar, atBar] };
  const slug = "briefcase-v1-1";
  const masterRows = Array.from({ length: 157 }, (_, index) => {
    const rank = index + 1;
    const identity_key = rank === 39 ? atBar.identity_key : rank === 40 ? belowBar.identity_key : `other\u0000${rank}`;
    return { identity_key, cells: { [slug]: rankCell(slug, rank) } };
  });

  assert.deepEqual(rankStep(sincereStep, dataset, fixtureList, masterRows, 1).map(row => row.model.name), [atBar.name]);
  const notes = stepNotes(sincereStep, dataset, fixtureList, masterRows);
  assert.deepEqual(notes.belowBar.map(row => [row.model.name, row.missedEvaluations]), [
    [unranked.name, [{ slug, rank: null, cohortSize: 157, barRank: 39 }]],
    [belowBar.name, [{ slug, rank: 40, cohortSize: 157, barRank: 39 }]],
  ]);
  assert.deepEqual(evaluationRanks(atBar.identity_key, [slug], masterRows)[slug], { rank: 39, cohortSize: 157 });

  const allMiss = { ...dataset, models: [unranked, belowBar] };
  assert.deepEqual(stepPicks(sincereStep, allMiss, fixtureList, masterRows), { pick: null, runnersUp: [] });

  const noBar = { ...sincereStep, evaluations: [] };
  assert.equal(stepPicks(noBar, dataset, fixtureList, masterRows).pick?.model.name, unranked.name);
  assert.deepEqual(stepNotes(noBar, dataset, fixtureList, masterRows), { belowBar: [], notOnList: [], skippedEvaluations: [] });
});

test("missing and duplicate evaluation slugs preserve active cutoffs and report each skip once", () => {
  const [first, second] = benchmarkStep.evaluations;
  const evaluations = [first, "gdp-pdf", second, first, "gdp-pdf"];
  const stepWithSkips = { ...benchmarkStep, evaluations };
  const skipped = stepNotes(stepWithSkips, benchmarkDataset, workflowModelList, benchmarkRows);
  const original = stepNotes(benchmarkStep, benchmarkDataset, workflowModelList, benchmarkRows);
  assert.deepEqual(skipped, { ...original, skippedEvaluations: ["gdp-pdf"] });
  assert.deepEqual(rankStep(stepWithSkips, benchmarkDataset, workflowModelList, benchmarkRows).map(row => row.model.name), ["Pick"]);
});

test("step notes show up to three higher-Fit listed families below the bar, off-list ones that clear it, and every missed rank", () => {
  const [briefcase, omniscience] = benchmarkStep.evaluations;
  const { belowBar, notOnList, skippedEvaluations } = stepNotes(benchmarkStep, benchmarkDataset, workflowModelList, benchmarkRows);
  assert.deepEqual(belowBar.map(row => [row.model.name, row.missedEvaluations]), [
    ["Atlas (Max)", [
      { slug: briefcase, rank: 6, cohortSize: 15, barRank: 3 },
      { slug: omniscience, rank: 7, cohortSize: 16, barRank: 4 },
    ]],
    ["Beacon", [{ slug: briefcase, rank: null, cohortSize: 15, barRank: 3 }]],
    ["Cedar", [{ slug: omniscience, rank: 5, cohortSize: 16, barRank: 4 }]],
  ]);
  // Juniper (Fit 96.5) misses the bar but is off the list, so it belongs in neither line.
  assert.ok(![...belowBar, ...notOnList].some(row => row.model.name === "Juniper"));
  assert.deepEqual(notOnList.map(row => row.model.name), ["Alternate (Max)", "Backup", "Contender"]);
  assert.deepEqual(skippedEvaluations, []);

  const models = benchmarkDataset.models.filter(row => (row.traits.sincere.percentile ?? 0) <= 80);
  const dataset = { ...benchmarkDataset, models };
  assert.deepEqual(stepNotes(benchmarkStep, dataset, workflowModelList, benchmarkRows), {
    belowBar: [], notOnList: [], skippedEvaluations: [],
  });
});

test("without an eligible pick, notes show the three best listed families and the picks are empty", () => {
  const dataset = { ...benchmarkDataset, models: benchmarkDataset.models.filter(row => row.name !== "Pick") };
  assert.deepEqual(rankStep(benchmarkStep, dataset, workflowModelList, benchmarkRows), []);
  assert.deepEqual(stepPicks(benchmarkStep, dataset, workflowModelList, benchmarkRows), { pick: null, runnersUp: [] });
  const { belowBar, notOnList } = stepNotes(benchmarkStep, dataset, workflowModelList, benchmarkRows);
  assert.deepEqual(belowBar.map(row => row.model.name), ["Atlas (Max)", "Beacon", "Cedar"]);
  assert.deepEqual(notOnList, []);
});

test("the model list matches providers and canonical model families", () => {
  assert.ok(onList(model("GPT-6.2 Sol (Max)", {}, {}, "OpenAI"), workflowModelList));
  assert.ok(onList(model("gLm-5.3 (MAX)", {}, {}, "Z AI"), workflowModelList));
  assert.ok(onList(model("DeepSeek V4.1 Flash 1017 (Max)", {}, {}, "DeepSeek"), workflowModelList));
  assert.equal(onList(model("DeepSeek V4.1 Flash (Max)", {}, {}, "DeepSeek"), workflowModelList), false);
});

test("every configured provider and family matches a bundled data row", () => {
  assert.deepEqual(workflowModelList, modelListSource);
  const models = [...personality.models, ...leaderboardSource.entries.map(({ provider, model }) => ({
    provider, identity_key: masterIdentityKey(provider, model),
  }))];
  const providers = new Set(models.map(row => row.provider));
  const families = new Set(models.map(row => familyKey(row.identity_key).replace("\u0000", " ")));
  for (const provider of workflowModelList.providers) assert.ok(providers.has(provider), provider);
  for (const { family } of workflowModelList.models) assert.ok(families.has(family), family);
});

test("model list validation names the file and key for missing, mistyped and blank fields", () => {
  const invalidModels = [
    [{ family: "other available model" }, "models[0].label"],
    [{ label: "Available Model", family: 123 }, "models[0].family"],
    [{ label: "   ", family: "other available model" }, "models[0].label"],
  ] as const;
  for (const [entry, key] of invalidModels) {
    assert.throws(() => validateModelList(listFile, { ...modelListExample, models: [entry] }), (error: Error) => {
      assert.ok(error.message.includes(listFile), error.message);
      assert.ok(error.message.includes(key), error.message);
      return true;
    });
  }
});

test("stale entries and long labels validate, and repeated list entries cannot duplicate a pick", () => {
  const unknownFamily = { label: "Long label ".repeat(512), family: "removed model" };
  const source = { ...modelListExample, providers: ["Removed Provider"], models: [unknownFamily] };
  const list = validateModelList(listFile, source);
  assert.deepEqual(list, source);
  const dataset = { ...personality, models: [model("Available Model", { sincere: 90 }, {}, "Other")] };
  assert.deepEqual(rankStep(sincereStep, dataset, list, []), []);

  const entry = fixtureList.models[0];
  const repeats = validateModelList(listFile, { ...source, models: [entry, entry, { ...entry, label: entry.label.toUpperCase() }] });
  assert.equal(rankStep(sincereStep, dataset, repeats, []).length, 1);
});

test("bundled personality identities group only model variants into families", t => {
  const families = new Map<string, string[]>();
  for (const { identity_key: key } of personality.models) {
    const family = familyKey(key);
    const members = families.get(family) ?? [];
    members.push(key);
    families.set(family, members);
  }

  const expected = new Map([
    ["openai\u0000gpt-6.2 sol", 5],
    ["openai\u0000gpt-6.2 astra", 5],
    ["anthropic\u0000claude sonnet 5.5", 2],
    ["anthropic\u0000claude fable 5.1", 1],
    ["anthropic\u0000claude fable 5.2", 1],
  ]);
  for (const [family, keys] of families) {
    if (keys.length < 2) continue;
    if (!expected.has(family)) t.diagnostic(`Additional family: ${keys.map(key => key.replace("\u0000", " / ")).join(", ")}`);
    assert.equal(new Set(keys).size, keys.length, `Duplicate identity in ${family}`);
    for (const key of keys) {
      assert.ok(key.startsWith(family), `${key} must keep its full family name`);
      const suffix = key.slice(family.length);
      assert.ok(suffix === "" || /^ \([^()]+\)$/.test(suffix), `${key} must differ only by the trailing variant`);
    }
  }
  for (const [family, count] of expected) assert.equal(families.get(family)?.length, count, family);
});

test("personality identities join to bundled master rows and preserve Briefcase rank and cohort size", async t => {
  const rows = await bundledMasterRows();
  const briefcase = "briefcase-v1-1";
  const masterByIdentity = new Map(rows.map(row => [row.identity_key, row]));
  const cohortSize = rows.filter(row => row.cells[briefcase]).length;
  let matched = 0;
  let ranked = 0;
  for (const { identity_key: key } of personality.models) {
    const master = masterByIdentity.get(key);
    if (master) matched++;
    const actual = evaluationRanks(key, [briefcase], rows)[briefcase];
    if (actual) ranked++;
    const expectedRank = master?.cells[briefcase]?.entry.source_rank;
    assert.deepEqual(actual, expectedRank === undefined ? null : { rank: expectedRank, cohortSize }, key);
  }
  assert.ok(matched >= 45, `Found ${matched} master identities`);
  assert.ok(ranked >= 45, `Found ${ranked} Briefcase ranks`);
  t.diagnostic(`${matched} of ${personality.models.length} master matches, ${ranked} Briefcase ranks, cohort of ${cohortSize}`);
});

test("evaluation ranks tolerate a missing live evaluation, keep ties and count ranked rows", () => {
  const briefcase = "briefcase-v1-1";
  const cell = rankCell(briefcase, 1);
  const rows = [
    { identity_key: "fixture\u0000model (high)", cells: { [briefcase]: cell } },
    { identity_key: "fixture\u0000model (low)", cells: { [briefcase]: cell } },
    { identity_key: "fixture\u0000other model", cells: {} },
  ];
  assert.deepEqual(evaluationRanks(rows[0].identity_key, [briefcase, "gdp-pdf"], rows), {
    [briefcase]: { rank: 1, cohortSize: 2 },
    "gdp-pdf": null,
  });
  assert.deepEqual(evaluationRanks(rows[2].identity_key, [briefcase], rows), { [briefcase]: null });
  assert.deepEqual(evaluationRanks("missing", [briefcase], rows), { [briefcase]: null });
});

test("validation accepts the fixture and preserves long free text", () => {
  assert.deepEqual(validateWorkflow(file, example), example);
  const note = "A detailed note. ".repeat(512);
  const source = { ...example, steps: [{ ...example.steps[0], id: "0", note }] };
  assert.ok(validateWorkflow(file, source).steps[0].note === note);
});

function withStep(changes: Record<string, unknown>) {
  return { ...example, steps: [{ ...example.steps[0], ...changes }] };
}

const invalidCases: [string, unknown, string, string?][] = [
  ["unknown trait", withStep({ targets: [{ trait: "Sincere", aim: "high" }] }), "steps[0].targets[0].trait", "Sincere"],
  ["unknown index", withStep({ targets: [{ index: "invented", aim: "high" }] }), "steps[0].targets[0].index", "invented"],
  ["unknown evaluation slug", withStep({ evaluations: ["gdp-word"] }), "steps[0].evaluations[0]", "gdp-word"],
  ["unknown aim", withStep({ targets: [{ trait: "sincere", aim: "middle" }] }), "steps[0].targets[0].aim", "middle"],
  ["both target keys", withStep({ targets: [{ trait: "sincere", index: "warmth", aim: "high" }] }), "steps[0].targets[0]", "trait or index"],
  ["missing target key", withStep({ targets: [{ aim: "high" }] }), "steps[0].targets[0]", "trait or index"],
  ["no targets", withStep({ targets: [] }), "steps[0].targets"],
  ["missing targets", withStep({ targets: undefined }), "steps[0].targets"],
  ["duplicate ids", { ...example, steps: [example.steps[0], example.steps[0]] }, "steps[1].id", "3a"],
  ["id with a space", withStep({ id: "3 a" }), "steps[0].id", "3 a"],
  ["id with a capital", withStep({ id: "3A" }), "steps[0].id", "3A"],
  ["blank id", withStep({ id: "" }), "steps[0].id"],
  ["blank goal", withStep({ goal: "  " }), "steps[0].goal"],
  ["an updated value that isn't a date", { ...example, updated: "19 Nov" }, "updated", "19 Nov"],
  ["duplicate target", withStep({ targets: [{ trait: "sincere", aim: "high" }, { trait: "sincere", aim: "low" }] }), "steps[0].targets[1]", "trait sincere"],
  ["slug and filename mismatch", { ...example, slug: "another-slug" }, "slug", "another-slug"],
];

for (const [label, source, path, value] of invalidCases) {
  test(`validation rejects ${label} and names the file and field`, () => {
    assert.throws(() => validateWorkflow(file, source), (error: Error) => {
      assert.ok(error.message.includes(file), error.message);
      assert.ok(error.message.includes(path), error.message);
      if (value) assert.ok(error.message.includes(value), error.message);
      return true;
    });
  });
}

test("registry covers every workflow JSON file", () => {
  const files = readdirSync(new URL("../workflows/", import.meta.url))
    .filter(file => file.endsWith(".json") && file !== "models.json");
  assert.deepEqual(workflows.map(workflow => `${workflow.slug}.json`).sort(), files.sort());
});

test("the meeting workflow is linked from the catalog and prerendered by the detail route", () => {
  const slug = "client-meeting-followup";
  const path = `/workflows/${slug}`;
  const markup = renderToStaticMarkup(createElement(WorkflowsPage));
  assert.ok(markup.includes(`href="${path}"`));
  assert.match(markup, /<h2>Client meeting follow-up<\/h2>/);
  assert.match(markup, /<li>Qwen4 Max<\/li>/);
  assert.doesNotMatch(markup, /No personality scores yet for Qwen4 Max\./);
  assert.ok(generateStaticParams().some(params => params.slug === slug));
  assert.equal(dynamicParams, false);
});

test("the meeting workflow preserves the eight steps' targets, evaluations and notes from the brief", () => {
  const meeting = workflows.find(workflow => workflow.slug === "client-meeting-followup");
  assert.ok(meeting);
  const steps = meeting.steps.map(({ id, targets, evaluations, note }) => [
    id,
    targets.map(({ aim, trait, index }) => `${aim} ${index === undefined ? trait : `index:${index}`}`),
    evaluations ?? [],
    note ?? null,
  ]);
  assert.deepEqual(steps, [
    ["1", ["high truthful", "high disclaimsWithAssumptions", "high informationDense", "high flagsNuances"],
      ["briefcase-v1-1", "aa-omniscience-index"], null],
    ["2", ["high evidenceBased", "high pragmatic", "high constructivelyPushesBack", "high flagsNuances", "low sycophantic"],
      ["strategy-ops-index", "aa-briefcase-analytical-quality-elo"], null],
    ["2a", ["high evidenceBased", "high admitsUncertainty", "high constructivelyPushesBack", "high providesActionableGuidance", "high pragmatic", "low sycophantic"],
      ["strategy-ops-index", "aa-briefcase-analytical-quality-elo"],
      "No benchmark tests deal forecasting. Ask for a range with its evidence, not one number."],
    ["2b", ["high constructivelyPushesBack", "high evidenceBased", "high flagsNuances", "high opinionated", "low sycophantic"],
      ["strategy-ops-index", "aa-briefcase-analytical-quality-elo"],
      "Use a fresh chat and a different model from steps 2 and 2a. Give it the transcript and the analysis, not your own view of them. Revise the likelihood with what it finds."],
    ["3", ["high providesActionableGuidance", "high pragmatic", "high direct", "high disclaimsWithAssumptions", "low openEnded"],
      ["strategy-ops-index", "briefcase-v1-1"],
      "No benchmark tests date suggestions. Give the model the meeting date and today's date, and check every date by hand."],
    ["4", ["high index:organization", "low slop"],
      ["aa-briefcase-presentation-elo", "aa-briefcase-rubric-score"], null],
    ["5", ["high naturalSounding", "high sincere", "high direct", "moderate index:warmth", "low slop", "low sycophantic"],
      [], null],
    ["6", ["high index:transparency", "high constructivelyPushesBack", "low sycophantic"],
      ["aa-omniscience-index"], "Use a fresh chat and a different model from step 4."],
  ]);
});

test("the meeting workflow pins each independently checked pick and both runners-up", async () => {
  const meeting = workflows.find(workflow => workflow.slug === "client-meeting-followup");
  assert.ok(meeting);
  const masterRows = await bundledMasterRows();
  const picks = meeting.steps.map(step => {
    const { pick, runnersUp } = stepPicks(step, personality, workflowModelList, masterRows);
    return [step.id, [pick, ...runnersUp].map(row => row?.model.identity_key)];
  });
  // Recomputed from the 22 Dec 2026 benchmark cutoffs and personality percentiles.
  assert.deepEqual(picks, [
    ["1", [
      "anthropic\u0000claude opus 5.5 (max with fallback)",
      "anthropic\u0000claude fable 5.1 (max with fallback)",
      "anthropic\u0000claude opus 5.6 (max with fallback)",
    ]],
    ["2", [
      "anthropic\u0000claude opus 5.5 (max with fallback)",
      "anthropic\u0000claude sonnet 5.6 (max with fallback)",
      "anthropic\u0000claude opus 5.6 (max with fallback)",
    ]],
    ["2a", [
      "anthropic\u0000claude opus 5.5 (max with fallback)",
      "anthropic\u0000claude sonnet 5.6 (max with fallback)",
      "anthropic\u0000claude opus 5.6 (max with fallback)",
    ]],
    ["2b", [
      "anthropic\u0000claude opus 5.5 (max with fallback)",
      "anthropic\u0000claude sonnet 5.6 (max with fallback)",
      "anthropic\u0000claude opus 5.6 (max with fallback)",
    ]],
    ["3", [
      "anthropic\u0000claude sonnet 5.6 (max with fallback)",
      "anthropic\u0000claude opus 5.5 (max with fallback)",
      "openai\u0000gpt-6.2 sol (max)",
    ]],
    ["4", [
      "anthropic\u0000claude opus 5.5 (max with fallback)",
      "anthropic\u0000claude sonnet 5.5 (max with fallback)",
      "anthropic\u0000claude sonnet 5.6 (max with fallback)",
    ]],
    ["5", [
      "openai\u0000gpt-6.2 astra (medium)",
      "openai\u0000gpt-6.2 sol (low)",
      "openai\u0000gpt-6 sol (max)",
    ]],
    ["6", [
      "anthropic\u0000claude fable 5.1 (max with fallback)",
      "anthropic\u0000claude opus 5.6 (max with fallback)",
      "anthropic\u0000claude sonnet 5.6 (max with fallback)",
    ]],
  ]);
  assert.deepEqual(evaluationRanks("openai\u0000gpt-6.1 sol (max)", [
    "aa-briefcase-presentation-elo", "aa-briefcase-rubric-score",
  ], masterRows), {
    "aa-briefcase-presentation-elo": { rank: 90, cohortSize: 347 },
    "aa-briefcase-rubric-score": { rank: 47, cohortSize: 347 },
  });
});

test("sales proposal registers all 14 source steps and pins the filtered picks", async () => {
  const proposal = workflows.find(workflow => workflow.slug === "sales-proposal");
  assert.ok(proposal);
  assert.deepEqual(proposal.steps.map(step => step.id), [
    "0", "1", "2", "3a", "3b", "3c", "3d", "3e", "3f", "4", "5", "6", "7", "8",
  ]);

  const masterRows = await bundledMasterRows();
  // Recomputed from the 22 Dec 2026 benchmark cutoffs and personality percentiles.
  const checkedPicks: Record<string, string[]> = {
    "0": [
      "Claude Fable 5.2 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "Claude Sonnet 5.5 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "GPT-6.2 Sol (Max)",
    ],
    "1": [
      "Claude Sonnet 5.5 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "Claude Fable 5.2 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "GPT-6.2 Sol (Max)",
    ],
    "2": [
      "Gemini 3.8 Flash (High)",
      "Gemini 3.1 Pro Preview",
      "Claude Fable 5.1 (Adaptive Reasoning, Max Effort, Default Fallback)",
    ],
    "3a": [
      "Claude Haiku 5.5 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "Claude Fable 5.2 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "Claude Sonnet 5.6 (Adaptive Reasoning, Max Effort, Default Fallback)",
    ],
    "3b": [
      "Claude Fable 5.1 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "DeepSeek V4.1 Flash 1017 (Max)",
      "GPT-6.2 Sol (High)",
    ],
    "3c": [
      "Claude Fable 5.1 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "Claude Opus 5.5 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "Claude Sonnet 5.5 (Adaptive Reasoning, Max Effort, Default Fallback)",
    ],
    "3d": [
      "GPT-6.1 Sol (Max)",
      "Claude Fable 5.2 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "GPT-6 Astra (Max)",
    ],
    "3e": [
      "DeepSeek V4.1 Flash 1017 (Max)",
      "Claude Haiku 5.5 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "Claude Sonnet 5.6 (Adaptive Reasoning, Max Effort, Default Fallback)",
    ],
    "3f": [
      "DeepSeek V4.1 Flash 1017 (Max)",
      "GPT-6.2 Sol (High)",
      "Claude Sonnet 5.6 (Adaptive Reasoning, Max Effort, Default Fallback)",
    ],
    "4": [
      "Claude Opus 5 (Max)",
      "Qwen4 Max",
      "Claude Fable 5.1 (Adaptive Reasoning, Max Effort, Default Fallback)",
    ],
    "5": [
      "Claude Sonnet 5.5 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "Claude Fable 5.2 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "GPT-6.2 Sol (Max)",
    ],
    "6": [
      "DeepSeek V4.1 Flash 1017 (Max)",
      "Claude Sonnet 4.6 (Max)",
      "Claude Opus 4.6 (Max)",
    ],
    "7": [
      "Claude Fable 5.2 (Adaptive Reasoning, Max Effort, Default Fallback)",
      "GPT-5.6 Sol (Max)",
      "GPT-6.2 Sol (Medium)",
    ],
    "8": [
      "GPT-6.2 Astra (Medium)",
      "GPT-6.2 Sol (Xhigh)",
      "GPT-6.3 Astra (Max)",
    ],
  };
  for (const step of proposal.steps) {
    const { pick, runnersUp } = stepPicks(step, personality, workflowModelList, masterRows);
    assert.ok(pick && pick.fit !== null, `Missing pick for ${step.id}`);
    const ranked = [pick, ...runnersUp];
    assert.deepEqual(ranked.map(row => row.model.name), checkedPicks[step.id], step.id);
    assert.equal(new Set(ranked.map(row => familyKey(row.model.identity_key))).size, ranked.length, step.id);
  }
  assert.deepEqual(evaluationRanks("openai\u0000gpt-6.2 sol (medium)", [
    "aa-briefcase-presentation-elo",
  ], masterRows), {
    "aa-briefcase-presentation-elo": { rank: 61, cohortSize: 347 },
  });
});

// The page: src/lib/workflow-data.ts and what src/atlas/workflow.tsx makes of it.

const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** The rankings' own rows, made up like the fixtures above: one per personality model with a rank. */
const rankedRows = (rows: readonly { identity_key: string; cells: object }[], models: readonly PersonalityModel[]) => rows.map((row, i) => {
  const { name = "", provider = "" } = models.find(model => model.identity_key === row.identity_key) ?? {};
  return { ...row, model: name, provider, source_rank: i + 1 } as unknown as MasterRow;
});

function renderStep(step: WorkflowStep, { dataset = benchmarkDataset, rows = benchmarkRows, list = workflowModelList }: { dataset?: typeof personality; rows?: typeof benchmarkRows; list?: WorkflowModelList } = {}) {
  const workflow = { ...validateWorkflow(file, example), steps: [step] };
  const data = workflowData(workflow, { evaluations: [], rows: rankedRows(rows, dataset.models) }, dataset, list);
  const markup = renderToStaticMarkup(createElement(WorkflowPage, { workflow: data, bar: 25 }));
  const start = markup.indexOf(`<section class="step" id="step-${step.id}"`), end = markup.indexOf('<nav class="side"');
  assert.ok(start > 0 && end > start);
  return { data: data.steps[0], section: markup.slice(start, end), side: markup.slice(end), markup };
}
const rowNames = (markup: string) => Array.from(markup.matchAll(/<button type="button" aria-haspopup="dialog">([^<]+)<\/button>/g), match => match[1]).filter(name => name !== "Menu");

test("every step shows the pick, runners-up, longer list, reasons and notes that stepPicks, rankStep and stepNotes give", async () => {
  const source = await getMasterDataset(), { rows, evaluations } = source, { byKey } = buildCatalogue(rows, personality.models);
  const nameOf = new Map(evaluations.map(evaluation => [evaluation.slug, masterEvaluationLabel(evaluation)]));
  const wantName = new Map(personality.indexes.flatMap(index => [[index.key, index.label], ...index.traits.map(trait => [trait.key, trait.label])] as [string, string][]));
  let longer = 0;
  for (const workflow of workflows) {
    const data = workflowData(workflow, source, personality, workflowModelList);
    const markup = renderToStaticMarkup(createElement(WorkflowPage, { workflow: data, bar: 25 }));
    assert.equal(data.steps.length, workflow.steps.length);
    for (const [i, step] of workflow.steps.entries()) {
      const shown = data.steps[i], at = `${workflow.slug} ${step.id}`, slugs = [...new Set(step.evaluations)];
      const same = (own: StepRow, ranked: RankedWorkflowModel) => {
        const model = byKey.get(ranked.model.identity_key)!;
        assert.deepEqual([own.key, own.name, own.setting, own.slug, own.fit, own.percentiles], [model.key, model.name, model.setting, model.slug, ranked.fit, ranked.percentiles], at);
        const ranks = evaluationRanks(ranked.model.identity_key, slugs, rows);
        assert.deepEqual(own.ranks, slugs.map(slug => ranks[slug]), at);

        const sheet = renderToStaticMarkup(createElement(WhyTables, { step: shown, row: own }));
        const [style, ranking] = sheet.split("</table>").map(table => Array.from(table.matchAll(/<tr><th scope="row">(.*?)<\/th>(.*?)<\/tr>/g), ([, name, rest]) => [name, ...Array.from(rest.matchAll(/<td>(.*?)<\/td>/g), cell => cell[1])]));
        const plain = (value: number | null) => value === null ? "–" : String(Math.round(value));
        assert.deepEqual(style, step.targets.map((target, n) => {
          const percentile = target.index !== undefined ? ranked.model.index_percentiles[target.index] ?? null : ranked.model.traits[target.trait].percentile;
          return [wantName.get(target.index ?? target.trait!), plain(percentile), { high: "High", moderate: "Middle", low: "Low" }[target.aim], plain(percentile === null ? null : scoreTarget(percentile, target.aim))];
        }), at);
        if (!slugs.length) assert.equal(sheet.split("<table").length, 2, at);
        else assert.deepEqual(ranking, slugs.map(slug => {
          const cohort = rows.filter(row => row.cells[evaluations.find(evaluation => evaluation.slug === slug)!.id]).length, rank = ranks[slug];
          return [nameOf.get(slug)!.replace("&", "&amp;"), rank ? `${rank.rank} of ${cohort}` : "–", `Top ${barRank(cohort)}`];
        }), at);
      };
      const { pick, runnersUp } = stepPicks(step, personality, workflowModelList, rows), picks = pick ? [pick, ...runnersUp] : [];
      const top = rankStep(step, personality, workflowModelList, rows), notes = stepNotes(step, personality, workflowModelList, rows);
      assert.equal(shown.picks.length, picks.length, at);
      assert.equal(shown.top.length, top.length, at);
      picks.forEach((ranked, n) => same(shown.picks[n], ranked));
      top.forEach((ranked, n) => same(shown.top[n], ranked));
      if (shown.top.map(row => row.key).join() !== shown.picks.map(row => row.key).join()) longer += 1;
      const label = ({ model }: RankedWorkflowModel) => { const { name, setting } = byKey.get(model.identity_key)!; return setting ? `${name} ${setting}` : name; };
      assert.deepEqual(shown.below, notes.belowBar.map(row => ({ label: label(row), fit: row.fit })), at);
      assert.deepEqual(shown.off, notes.notOnList.map(row => ({ label: label(row), fit: row.fit })), at);

      // As built, so what a visitor without scripts gets.
      const section = markup.slice(markup.indexOf(`<section class="step" id="step-${step.id}"`)).split("</section>")[0], words = text(section).replaceAll("&amp;", "&").replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
      assert.deepEqual(rowNames(section), shown.picks.map(row => row.name), at);
      for (const own of [step.title, step.goal, step.note, step.other_checks]) if (own) assert.ok(words.includes(own.replace(/\s+/g, " ").trim()), `${at}: ${own}`);
      for (const note of [...shown.below, ...shown.off]) assert.ok(words.includes(note.label), `${at}: ${note.label}`);
    }
  }
  assert.ok(longer > 0, "no step has a longer list");
});

test("each step is a place on the page, with a link to it and ids of its own", () => {
  const workflow = validateWorkflow(file, example);
  workflow.steps.push({ ...workflow.steps[0], id: "3a-title" }, { ...workflow.steps[0], id: "title-3a" });
  const markup = renderToStaticMarkup(createElement(WorkflowPage, { workflow: workflowData(workflow, { evaluations: [], rows: [] }, personality, workflowModelList), bar: 25 }));
  for (const { id } of workflow.steps) assert.ok(markup.includes(`href="#step-${id}"`) && markup.includes(`<section class="step" id="step-${id}"`), id);
  const ids = Array.from(markup.matchAll(/\sid="([^"]+)"/g), match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test("a workflow without steps, and no workflows at all, say so", () => {
  const data = workflowData({ ...validateWorkflow(file, example), steps: [] }, { evaluations: [], rows: [] }, personality, workflowModelList);
  assert.match(renderToStaticMarkup(createElement(WorkflowPage, { workflow: data, bar: 25 })), /This workflow has no steps yet\./);
  assert.match(renderToStaticMarkup(createElement(WorkflowsView, { workflows: [], mine: { labels: [], unscored: [] } })), /No workflows yet\./);
});

test("a step with no pick says why, and which models come closest", () => {
  const dataset = { ...benchmarkDataset, models: benchmarkDataset.models.filter(model => model.name !== "Pick") };
  const { data, section, side } = renderStep(benchmarkStep, { dataset });
  assert.deepEqual([data.picks, data.top, data.off], [[], [], []]);
  assert.match(text(section), /None of your models ranks high enough for this step\. Fit best, but rank too low: Atlas Max \(99\)/);
  assert.match(section, /Beacon \(97\)/);
  assert.doesNotMatch(section, /<ol|as well or better|Show the top/);
  assert.match(side, /<span>No pick<\/span>/);
  assert.match(renderStep(sincereStep, { dataset: { ...personality, models: [] } }).section, /None of your models has a personality score yet\./);
});

test("one runner-up, and a model off the list, are shown behind the pick", () => {
  const runner = model("Runner-up", { sincere: 78 }, {}, "OpenAI");
  const dataset = { ...benchmarkDataset, models: [...benchmarkDataset.models, runner] };
  const rows = [...benchmarkRows, { identity_key: runner.identity_key, cells: Object.fromEntries(benchmarkStep.evaluations.map(slug => [slug, rankCell(slug, 2)])) }];
  const { data, section } = renderStep(benchmarkStep, { dataset, rows });
  assert.deepEqual(rowNames(section), ["Pick", "Runner-up"]);
  assert.equal(section.match(/class="row first"/g)?.length, 1);
  assert.deepEqual(data.top, data.picks);
  assert.doesNotMatch(section, /Show the top/);
  assert.match(text(section), /Fit as well or better, but not on your list: Alternate Max \(93\)/);
});

test("an evaluation without ranks is named once and asks for nothing", () => {
  const { data, section } = renderStep({ ...benchmarkStep, evaluations: [...benchmarkStep.evaluations, "gdp-pdf", "gdp-pdf"] });
  assert.match(text(section), /Evaluations with no ranks yet: GDP\.pdf\./);
  assert.deepEqual(data.evaluations.at(-1), { name: "GDP.pdf", needs: null });
  assert.equal(data.evaluations.filter(({ name }) => name === "GDP.pdf").length, 1);
  assert.match(renderToStaticMarkup(createElement(WhyTables, { step: data, row: data.picks[0] })), /GDP\.pdf<\/th><td>–<\/td><td>–<\/td>/);
  const without = renderStep({ ...benchmarkStep, evaluations: [] });
  assert.doesNotMatch(without.section, /Top 25% in|no ranks yet/);
  assert.equal(renderToStaticMarkup(createElement(WhyTables, { step: without.data, row: without.data.picks[0] })).split("<table").length, 2);
});

test("missing scores are dashes, and a blank or repeated model name breaks nothing", () => {
  const partial: WorkflowStep = { ...step, targets: [{ trait: "sincere", aim: "high" }, { index: "warmth", aim: "moderate" }], evaluations: [] }, half = model("Half", { sincere: 80 }, {}, "OpenAI"), none = model("None", {}, {}, "OpenAI");
  const dataset = { ...personality, models: [half, model(" ", { sincere: 99 }, { warmth: 50 }, "OpenAI"), none] };
  const { data, section } = renderStep(partial, { dataset, rows: [] });
  assert.deepEqual(data.picks.map(({ name, fit }) => [name, fit]), [["Half", 80], ["None", null]]);
  assert.deepEqual([data.picks[0].percentiles.includes(null), data.picks[0].points.includes(null)], [true, true]);
  assert.match(section, /<span class="s">–<\/span>/);
  assert.doesNotMatch(section, /NaN|null/);
  const sheet = text(renderToStaticMarkup(createElement(WhyTables, { step: data, row: data.picks[1] })));
  assert.match(sheet, /^No fit for “Draft” yet\./);
  assert.match(text(renderToStaticMarkup(createElement(WhyTables, { step: data, row: data.picks[0] }))), /^Fit 80 for “Draft”\. That’s its points below\./);
});

test("your models leave out the note about scores when every family has them", () => {
  const mine = yourModels(fixtureList, { models: [model("Available Model (Max)", {}, {}, "Other")] });
  assert.ok(mine.labels.includes("Any Fixture model") && mine.labels.includes("Available Model"));
  assert.deepEqual(mine.unscored, []);
  assert.doesNotMatch(renderToStaticMarkup(createElement(WorkflowsView, { workflows: [], mine })), /No personality scores yet/);
});

test("your models show a stale long label, and a repeated one once", () => {
  const label = "LongUnscoredModelLabel".repeat(20), entry = { label, family: "other removed model" };
  const list = validateModelList(listFile, { ...modelListExample, models: [entry, entry] });
  const markup = renderToStaticMarkup(createElement(WorkflowsView, { workflows: [], mine: yourModels(list, benchmarkDataset) }));
  assert.equal(markup.split(`<li>${label}</li>`).length, 2);
  assert.ok(markup.includes(`No personality scores yet for ${label}.</p>`));
});
