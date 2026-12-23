// node --import tsx redesign/prototype/make-more.mts   (from the project root)
// Builds more.js: everything the pages beside the rankings need, worked out by the app's own code so the
// prototype shows the same numbers as the live site. data.js is round 3's file, copied as it was.
import { readFileSync, writeFileSync } from "node:fs";
import { getMasterDataset } from "../../src/lib/data";
import { masterEvaluationLabel, masterIdentityKey } from "../../src/lib/master";
import { evaluationTimePerTask, modelSpeedsForEntries } from "../../src/lib/model-speed";
import { getPersonalityDataset } from "../../src/lib/personality";
import { workflowModelList, workflows } from "../../src/lib/workflow-registry";
import { barRank, evaluationRanks, rankStep, stepNotes, stepPicks, workflowModelFamily, type RankedWorkflowModel } from "../../src/lib/workflows";

delete process.env.DATA_SOURCE; // the bundled data, never a live source
const here = (path: string) => new URL(path, import.meta.url);
const raw = readFileSync(here("data.js"), "utf8");
const atlas = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
const { rows, evaluations, entries } = await getMasterDataset();
const people = getPersonalityDataset();
// Three decimals keep the file small; the page rounds once, when it shows a number.
const round = (value: number | null | undefined) => value == null ? null : Math.round(value * 1000) / 1000;

const place = new Map<string, number>(atlas.models.map((model: string[], i: number) => [masterIdentityKey(model[3], model[2]), i]));
// Three models have a personality score and no rank anywhere. They get a place after the ranked ones.
const extra = people.models.filter(model => !place.has(model.identity_key)).map((model, i) => {
  place.set(model.identity_key, atlas.models.length + i);
  const [, name, set = ""] = model.name.match(/^(.*?)(?: \((.*)\))?$/)!;
  return [name, set, model.name, model.provider];
});
const at = (key: string) => {
  const i = place.get(key);
  if (i === undefined) throw new Error(`No model for ${JSON.stringify(key)}`);
  return i;
};
const evalAt = (slug: string) => {
  const id = evaluations.find(item => item.slug === slug)?.id, i = atlas.evals.findIndex((item: { id: string }) => item.id === id);
  if (i < 0) throw new Error(`No evaluation for ${slug}`);
  return i;
};

const traits = people.indexes.flatMap(index => index.traits);
const personality = {
  captured: people.captured_at.slice(0, 10),
  indexes: people.indexes.map(({ key, label, description, question_count, traits: own }) => ({
    key, label, about: description, questions: question_count,
    traits: own.map(trait => ({ key: trait.key, label: trait.label, about: trait.definition, low: trait.lower_is_better })),
  })),
  // [model, index percentiles, per trait: percentile, Elo, lower, upper]
  models: people.models.map(model => [at(model.identity_key), people.indexes.map(index => round(model.index_percentiles[index.key])),
    traits.map(({ key }) => { const t = model.traits[key]; return t?.percentile == null ? null : [round(t.percentile), round(t.elo), round(t.elo_interval?.lower), round(t.elo_interval?.upper)]; })]),
};

const targetLabel = (target: { index?: string; trait?: string }) => target.index
  ? people.indexes.find(index => index.key === target.index)!.label : traits.find(trait => trait.key === target.trait)!.label;
const flows = workflows.map(flow => ({
  slug: flow.slug, title: flow.title, about: flow.summary, updated: flow.updated,
  steps: flow.steps.map(step => {
    const slugs = [...new Set(step.evaluations ?? [])];
    const line = (row: RankedWorkflowModel) => ({
      m: at(row.model.identity_key), fit: round(row.fit), parts: row.percentiles.map(round),
      ranks: slugs.map(slug => { const rank = evaluationRanks(row.model.identity_key, [slug], rows)[slug]; return rank ? [rank.rank, rank.cohortSize] : null; }),
    });
    const picks = stepPicks(step, people, workflowModelList, rows), notes = stepNotes(step, people, workflowModelList, rows);
    return {
      id: step.id, title: step.title, goal: step.goal, check: step.other_checks, note: step.note,
      wants: step.targets.map(target => [targetLabel(target), target.aim]),
      evals: slugs.map(slug => { const n = rows.filter(row => row.cells[evaluations.find(item => item.slug === slug)!.id]).length; return [evalAt(slug), barRank(n), n]; }),
      picks: [picks.pick, ...picks.runnersUp].filter(row => row !== null).map(line),
      top: rankStep(step, people, workflowModelList, rows).map(line),
      below: notes.belowBar.map(row => ({ ...line(row), missed: row.missedEvaluations.map(miss => [evalAt(miss.slug), miss.rank, miss.cohortSize, miss.barRank]) })),
      off: notes.notOnList.map(line),
      skipped: notes.skippedEvaluations.map(evalAt),
    };
  }),
}));
const scored = new Set(people.models.map(model => workflowModelFamily(model.identity_key)));
const mine = { providers: workflowModelList.providers, models: workflowModelList.models.map(model => [model.label, scored.has(model.family)]) };

// The facts an evaluation's own table shows beside score and cost: interval, time, and AA's scoring label.
const released: Record<number, string> = {}, detail: Record<number, Record<number, (string | number | null)[]>> = {};
for (const evaluation of evaluations) {
  const own = entries.filter(entry => entry.evaluation_id === evaluation.id), speeds = modelSpeedsForEntries(own);
  const e = atlas.evals.findIndex((item: { id: string }) => item.id === evaluation.id);
  detail[e] = {};
  for (const entry of own) {
    const m = at(masterIdentityKey(entry.provider, entry.model));
    if (entry.release_date_label) released[m] = entry.release_date_label;
    const time = evaluationTimePerTask(evaluation.id, speeds[entry.id]);
    const fact = [entry.confidence_interval_display, round(time), entry.scoring_status ?? null];
    if (fact.some(value => value != null)) detail[e][m] ??= fact;
  }
}
const sources = Object.fromEntries(evaluations.map(e => [atlas.evals.findIndex((item: { id: string }) => item.id === e.id), e.source_url]));

// Saved comparisons: saved.json holds what the live site already shows everyone, trimmed. Models by their full name.
const saved = JSON.parse(readFileSync(here("saved.json"), "utf8"));
const full = new Map<string, number>(atlas.models.map((model: string[], i: number) => [`${model[3]}|${model[2]}`, i]));
const comparisons = saved.comparisons.map((item: { models: string[]; pick: string | null; weights: [string, number][] }) => {
  const model = (key: string) => { const [co, name] = key.split("|"), i = full.get(key) ?? place.get(masterIdentityKey(co, name)); if (i === undefined) throw new Error(`No model ${key}`); return i; };
  return { ...item, models: item.models.map(model), pick: item.pick && model(item.pick),
    weights: item.weights.map(([id, weight]) => [atlas.evals.findIndex((e: { id: string }) => e.id === id), weight]) };
});

writeFileSync(here("more.js"), "window.ATLAS_MORE=" + JSON.stringify({ extra, personality, flows, mine, released, detail, sources, categories: saved.categories, comparisons }) + ";\n");
console.log(`${people.models.length} personality models (${extra.length} unranked), ${flows.length} workflows, ${comparisons.length} comparisons`);
for (const e of evaluations) if (masterEvaluationLabel(e) !== atlas.evals.find((item: { id: string }) => item.id === e.id)?.name) console.log("label differs:", masterEvaluationLabel(e), "/", atlas.evals.find((item: { id: string }) => item.id === e.id)?.name);
