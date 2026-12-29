import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import example from "./fixtures/picks.json";
import { getMasterDataset } from "../src/lib/data";
import { llmsFull, llmsIndex } from "../src/lib/llms-text";
import { getPersonalityDataset } from "../src/lib/personality";
import { picks, picksData, validatePicks, type PickModel } from "../src/lib/picks";
import { inOrder, moved, picksOrderSchema } from "../src/lib/picks-order";
import { calculateSuitability } from "../src/lib/suitability";
import { TaskView } from "../src/atlas/picks";

delete process.env.DATA_SOURCE;
const people = getPersonalityDataset().models, file = "tests/fixtures/picks.json";
const load = async () => { const source = await getMasterDataset(); return { source, items: picksData(validatePicks(file, example), source, people) }; };

test("each pick shows the source's own scores and ranks", async () => {
  const { source, items } = await load(), [analyse] = items[0].tasks;
  const row = source.rows.find(row => /^Claude Opus 5\.6 \(.*Max/.test(row.model))!;
  assert.deepEqual([analyse.pick.name, analyse.pick.setting], ["Claude Opus 5.6", "Max"]);
  example.items[0].tasks![0].evaluations.forEach(({ slug }, i) => {
    const { id } = source.evaluations.find(evaluation => evaluation.slug === slug)!, { entry } = row.cells[id];
    const score = analyse.pick.scores[i]!;
    assert.equal(score.rank, entry.source_rank);
    assert.ok(Math.abs(Number(score.text.replace(/[,%]/g, "").replace("−", "-")) - entry.score_value) <= .5, `${slug}: ${score.text} for ${entry.score_value}`);
  });
});

test("Overall is the match Compare gives with even weights", async () => {
  const { source, items } = await load();
  let compared = 0;
  items.forEach((item, at) => item.tasks.forEach((task, i) => {
    const from = example.items[at], slugs = (from.tasks?.[i] ?? from).evaluations!.map(({ slug }) => slug);
    if (!slugs.length) return;
    const used = slugs.map(slug => source.evaluations.find(evaluation => evaluation.slug === slug)!);
    const weights = used.map(({ id, published_snapshot_id, captured_at }) => ({ evaluation_id: id, weight: 100 / used.length, snapshot_id: published_snapshot_id!, captured_at }));
    for (const model of [task.pick, task.alternative, task.checker].filter((each): each is PickModel => !!each)) {
      const { model_id, model: name, provider, source_entries } = source.rows.find(row => row.identity_key === model.key)!;
      const [match] = calculateSuitability({ evaluations: source.evaluations, entries: source.entries, weights, availableSnapshotIds: weights.map(each => each.snapshot_id),
        candidates: [{ model_id, model: name, provider, source_model_ids: source_entries.map(entry => entry.model_id) }] });
      if (match.score === null) assert.equal(model.overall, null, task.id);
      else assert.ok(Math.abs(match.score - model.overall!) < 1e-9, `${task.id}, ${name}: ${model.overall} here, ${match.score} in Compare`);
      compared++;
    }
  }));
  assert.ok(compared >= 8);
});

test("a model or an evaluation that left the data keeps its place, with dashes", async () => {
  const { source } = await load(), task = { id: "a", title: "A", goal: "B", pick: "gone-model", evaluations: [{ slug: "critpt", why: "C" }, { slug: "gdp-pdf", why: "D" }] };
  const without = { ...source, evaluations: source.evaluations.filter(({ slug }) => slug !== "gdp-pdf") };
  const [{ tasks: [gone] }] = picksData(validatePicks("x", { items: [task] }), without, people);
  assert.deepEqual([gone.pick.name, gone.pick.slug, gone.pick.overall, gone.pick.scores], ["gone-model", "", null, [null, null]]);
  assert.deepEqual(gone.evaluations.map(({ href }) => !!href), [true, false]);
  const markup = renderToStaticMarkup(createElement(TaskView, { task: gone, stars: new Set<string>(), onLeave() {} }));
  assert.ok(!markup.includes('href="/models/') && markup.includes("gone-model has no score in"));
});

test("the page says what is missing, and which model is ahead only when both have every score", async () => {
  const { items } = await load();
  const draw = (id: string, change = {}) => renderToStaticMarkup(createElement(TaskView, { task: { ...items.flatMap(item => item.tasks).find(task => task.id === id)!, ...change }, stars: new Set<string>(), onLeave() {} }));
  const { pick, alternative } = items[0].tasks[0], better = pick.overall! > alternative!.overall!;
  assert.equal(/The alternative scores [\d.]+ higher overall\./.test(draw("analyse-meeting")), !better);
  assert.equal(/The alternative scores [\d.]+ higher overall\./.test(draw("analyse-meeting", { pick: alternative, alternative: pick })), better);
  const together = draw("analyse-meeting", { pick: alternative, alternative: null, partner: pick });
  assert.ok(together.includes("Partner") && together.includes("Main") && !/alternative/i.test(together));
  const roles = (markup: string) => [...markup.matchAll(/class="tag">([^<]+)/g)].map(([, role]) => role);
  assert.deepEqual(roles(draw("analyse-meeting", { alternative: null, partner: alternative, checker: pick })), ["Main", "Partner", "Checker"]);
  assert.deepEqual(roles(draw("fix-bug")), ["Pick", "Alternative", "Checker"]);
  assert.deepEqual(roles(draw("analyse-meeting", { alternative: null, checker: alternative })), ["Pick", "Checker"]);
  assert.match(draw("recap-email"), /No evaluation on this site tests this/);
  assert.ok(!draw("read-long-pdf").includes("Overall"));
  const { pick: astra } = items[1].tasks[0], first = { ...astra, scores: [{ ...astra.scores[0]!, rank: 1 }], overall: 100 };
  assert.match(draw("read-long-pdf", { alternative: first }), /The alternative ranks higher\./);
  assert.doesNotMatch(draw("read-long-pdf", { pick: first, alternative: astra }), /ranks higher/);
  const partial = draw("fix-bug");
  assert.match(partial, /class="row part"[^>]*--g:1\.0000/);
  assert.match(partial, /has no score in .+/);
  assert.doesNotMatch(partial, /The alternative scores/);
});

test("a broken file is refused, by name and place", () => {
  const task = { id: "a", title: "A", goal: "B", pick: "m", evaluations: [] };
  assert.deepEqual(validatePicks("x", { items: [] }), { items: [] });
  for (const [items, says] of [
    [[{ ...task, evaluations: [{ slug: "nope", why: "C" }] }], ""], [[task, task], 'Duplicate id "a"'],
    [[task, { id: "b", category: "B", tasks: [task] }], 'Duplicate id "a"'], [[{ id: "b", category: "B", tasks: [] }], ""],
    [[{ ...task, evaluations: ["critpt", "gdp-pdf", "mmmu-pro", "critpt-v2-full", "critpt-v2-hard"].map(slug => ({ slug, why: "C" })) }], ""],
    [[{ ...task, alternative: "m" }], "same pick and alternative"], [[{ ...task, partner: "m" }], "same pick and partner"],
    [[{ ...task, alternative: "n", partner: "o" }], "both an alternative and a partner"], [[{ ...task, checker: "m" }], "checker that already works on it"], [[{ ...task, partner: "o", checker: "o" }], "checker that already works on it"], [[{ ...task, extra: 1 }], ""], [[{ ...task, title: " " }], ""],
    [[{ ...task, evaluations: [{ slug: "critpt", why: "C" }, { slug: "critpt", why: "D" }] }], "names an evaluation twice"],
  ] as const) assert.throws(() => validatePicks("picks/x.json", { items }), (error: Error) => error.message.includes("picks/x.json") && error.message.includes(says), JSON.stringify(items));
});

test("the owner's picks are all in today's data", async () => {
  for (const { tasks } of picksData(picks, await getMasterDataset(), people)) for (const { id, pick, alternative, partner, checker } of tasks) {
    assert.ok(pick.slug, `${id}: ${pick.name} isn't on the site`);
    if (alternative) assert.ok(alternative.slug, `${id}: ${alternative.name} isn't on the site`);
    if (partner) assert.ok(partner.slug, `${id}: ${partner.name} isn't on the site`);
    if (checker) assert.ok(checker.slug, `${id}: ${checker.name} isn't on the site`);
  }
});

test("order: categories and single tasks move among each other, tasks within their category", () => {
  const items = [{ id: "a", tasks: [{ id: "a1" }, { id: "a2" }] }, { id: "b", tasks: [{ id: "b" }] }, { id: "c", tasks: [{ id: "c1" }] }];
  const ids = (list: typeof items) => list.map(({ id, tasks }) => [id, ...tasks.map(task => task.id)].join(" "));
  const after = (id: string, by: -1 | 1, from = items) => ids(inOrder(items, moved(from, id, by)!));
  assert.deepEqual(after("a", 1), ["b b", "a a1 a2", "c c1"]);
  assert.deepEqual(after("b", -1), ["b b", "a a1 a2", "c c1"]);
  assert.deepEqual(after("a2", -1), ["a a2 a1", "b b", "c c1"]);
  assert.deepEqual(after("c", -1, inOrder(items, moved(items, "a", 1)!)), ["b b", "c c1", "a a1 a2"]);
  for (const [id, by] of [["a", -1], ["c", 1], ["a1", -1], ["a2", 1], ["c1", 1], ["nope", 1]] as const) assert.equal(moved(items, id, by), null, id);
  assert.deepEqual(ids(inOrder(items, [])), ids(items));
  assert.deepEqual(ids(inOrder(items, ["c", "gone", "a2"])), ["c c1", "a a2 a1", "b b"], "new ones follow, one that left is skipped");
});

test("only a list of ids is accepted as an order", () => {
  assert.ok(picksOrderSchema.safeParse({ order: ["a-1", "b"] }).success);
  for (const order of [undefined, "a", ["A b"], ["x".repeat(81)], Array(1001).fill("a"), [1]]) assert.ok(!picksOrderSchema.safeParse({ order }).success);
});

test("the text copies list Picks and no longer Workflows", async () => {
  for (const text of [await llmsIndex(), await llmsFull()]) assert.ok(/picks/i.test(text) && !/workflow/i.test(text));
});
