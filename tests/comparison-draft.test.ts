import assert from "node:assert/strict";
import test from "node:test";
import { asOwnCopy, buildComparison, draftChanged, draftOf, draftProblems, evenWeights, newComparisonId, newDraft, parseWeight, summarizeComparison, weightsCanBeSaved, withCostsAndIdentity, withModels, withPick } from "../src/lib/comparison-draft";
import { savedComparisonSchema, type PlannerData, type SavedComparison } from "../src/lib/suitability-storage";
import { build, draft, recorded, recording } from "./comparison-helpers";

const undated = ({ task: { id: _id, created_at: _created, updated_at: _updated, last_calculated_at: _calculated, ...task }, ...rest }: SavedComparison) => ({ ...rest, task });

test("each recording of the old site is built the same, apart from ids and dates", () => {
  for (const name of ["equal", "uneven", "pick", "edited", "browser"]) {
    const { form, before, body, backup } = recording(name), expected = body ?? backup;
    // The old site had saved the first version, which gave it its category revision.
    const base = before ? { ...before, category_revision: 1 } : null;
    const from = { ...newDraft(), title: form.title, request: form.request, category: { id: form.category_id, name: "Draft reviews" }, weights: form.evaluation_weights,
      models: form.candidate_model_ids, pick: form.implementor_model_id || null, base };
    const built = buildComparison(from, recorded);
    assert.deepEqual(undated(built), undated(expected), name);
    assert.deepEqual(JSON.parse(JSON.stringify(savedComparisonSchema.parse(built))), JSON.parse(JSON.stringify(built)), name);
    if (before) assert.deepEqual([built.task.id, built.task.created_at], [before.task.id, before.task.created_at]);
  }
});

test("editing keeps the id, creation date and pinned snapshots, and an added evaluation gets the current one", () => {
  const base = build(draft());
  const today: PlannerData = { ...recorded, evaluations: recorded.evaluations.map(item => ({ ...item, published_snapshot_id: `${item.published_snapshot_id}-new`, captured_at: "2027-01-05" })),
    entries: recorded.entries.map(item => ({ ...item, id: `${item.id}-new`, snapshot_id: `${item.snapshot_id}-new` })), availableSnapshotIds: recorded.availableSnapshotIds.map(id => `${id}-new`) };
  const from = draftOf(base);
  const next = buildComparison({ ...from, title: "Renamed", weights: evenWeights(recorded.evaluations.map(item => item.id)) }, today, new Date("2027-01-06T00:00:00Z"));
  assert.deepEqual([next.task.id, next.task.created_at], [base.task.id, base.task.created_at]);
  assert.deepEqual(next.task.evaluation_weights.map(item => item.snapshot_id), [base.task.evaluation_weights[0].snapshot_id, base.task.evaluation_weights[1].snapshot_id, `${recorded.evaluations[2].published_snapshot_id}-new`]);
  assert.equal(next.task.evaluation_weights[2].captured_at, "2027-01-05");
  assert.deepEqual(next.entries.filter(item => item.evaluation_id !== recorded.evaluations[2].id), base.entries);
  assert(next.entries.some(item => item.evaluation_id === recorded.evaluations[2].id));
});

test("weights that don't add up to 100, and blank, negative and text ones, can't be saved", () => {
  const ids = recorded.evaluations.map(item => item.id);
  const typed = (...texts: string[]) => texts.map((text, index) => ({ evaluation_id: ids[index], weight: parseWeight(text) }));
  for (const texts of [["33.3", "33.3", "33.3"], ["100", ""], ["100", " "], ["150", "-50"], ["100", "ten"], ["0x64"], ["1e2"], ["50", "50,"], ["Infinity"], []]) {
    const from = draft("Weights", { weights: typed(...texts) });
    assert.equal(weightsCanBeSaved(from.weights), false, texts.join("/"));
    assert.deepEqual(draftProblems(from, recorded), [texts.length ? "weights" : "evaluations"]);
    assert.throws(() => build(from), /can't be saved/);
  }
  for (const texts of [["33.4", "33.3", "33.3"], ["100", "0"], [" 62.5 ", "37.5"], ["99.5", ".5"]]) assert.deepEqual(draftProblems(draft("Weights", { weights: typed(...texts) }), recorded), [], texts.join("/"));
  for (let count = 1; count <= 30; count += 1) assert(weightsCanBeSaved(evenWeights(Array.from({ length: count }, (_, index) => `e${index}`))));
});

test("the pick has to be one of the models, and removing that model clears it", () => {
  const [first, second, third] = recorded.candidates.map(item => item.model_id);
  const picked = withPick(draft(), second);
  assert.equal(picked.pick, second);
  assert.equal(withPick(draft(), "unknown").pick, null);
  assert.deepEqual(draftProblems({ ...picked, pick: "unknown" }, recorded), ["pick"]);
  assert.equal(withModels(picked, [first, third]).pick, null);
  assert.deepEqual([withModels(picked, [second, second]).pick, withModels(picked, [second, second]).models], [second, [second]]);
});

test("missing, blank, unknown and repeated choices are named, never dropped", () => {
  assert.deepEqual(draftProblems({ ...newDraft(), title: "  " }, recorded), ["title", "request", "evaluations", "models"]);
  const [model] = recorded.candidates, [evaluation] = recorded.evaluations;
  assert.deepEqual(draftProblems(draft("x", { models: [model.model_id, "gone"] }), recorded), ["models"]);
  assert.deepEqual(draftProblems(draft("x", { models: [model.model_id, model.model_id] }), recorded), ["models"]);
  assert.deepEqual(draftProblems(draft("x", { weights: [{ evaluation_id: "gone", weight: 100 }] }), recorded), ["evaluations"]);
  assert.deepEqual(draftProblems(draft("x", { weights: [1, 2].map(() => ({ evaluation_id: evaluation.id, weight: 50 })) }), recorded), ["evaluations"]);
  assert.deepEqual(draftProblems(draft(), { ...recorded, availableSnapshotIds: [] }), ["evaluations"]);
});

test("names are cut to 80 characters, also with the copy's ending, and never inside an emoji", () => {
  const long = build(draft(`${"a".repeat(79)}🎉 more`));
  assert.equal(long.task.title, "a".repeat(79));
  const copy = asOwnCopy({ ...long, category_revision: 4, shared_deleted_at: "x" });
  assert.equal(copy.task.title, `${"a".repeat(64)}… (browser copy)`);
  assert.equal(copy.task.title.length, 80);
  const named = (title: string) => asOwnCopy({ ...long, task: { ...long.task, title } }).task.title;
  assert.equal(named("Quarterly-reporting summaries for clients, regulators and the investment bankers"), "Quarterly-reporting summaries for clients, regulators and the… (browser copy)");
  assert.equal(named(`${"a".repeat(58)} five, and more`), `${"a".repeat(58)} five… (browser copy)`);
  assert.equal(named(`${"a".repeat(63)}🎉 more`), `${"a".repeat(63)}… (browser copy)`);
  assert.equal(named("b".repeat(65)), `${"b".repeat(65)} (browser copy)`);
  assert.equal(asOwnCopy({ ...long, task: { ...long.task, title: named(`${"word ".repeat(15)}end`) } }).task.title, named(`${"word ".repeat(15)}end`));
  assert.notEqual(copy.task.id, long.task.id);
  assert.deepEqual([copy.category_revision, "shared_deleted_at" in copy], [0, false]);
  assert.equal(asOwnCopy(copy).task.title, copy.task.title);
});

test("ids are made without randomUUID, which a page without HTTPS doesn't have", t => {
  t.mock.method(crypto, "randomUUID", () => { throw new Error("missing"); });
  const ids = Array.from({ length: 200 }, newComparisonId);
  assert.equal(new Set(ids).size, 200);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("a draft counts as changed only when something a person set is different", () => {
  assert.equal(draftChanged(newDraft()), false);
  assert.equal(draftChanged({ ...newDraft(), title: "x" }), true);
  const from = draftOf(recording("pick").backup);
  assert.equal(draftChanged(from), false);
  assert.equal(draftChanged(withPick(from, null)), true);
});

test("the summary's first match is the pick, or the best one", () => {
  const { backup } = recording("pick"), summary = summarizeComparison(backup);
  assert.equal(summary.preview?.model_id, backup.task.implementor_model_id);
  assert.equal(typeof summary.preview?.score, "number");
  assert.equal(summary.candidate_count, 3);
  assert.equal(summarizeComparison({ ...backup, availableSnapshotIds: [] }).preview, null);
});

test("an old copy without costs or identity keys gets both, and one that has them keeps its own", () => {
  const { backup } = recording("equal"), [first] = backup.candidates;
  const bare = { ...backup, category_revision: undefined, candidates: backup.candidates.map(({ identity_key: _key, intelligence_index_cost: _cost, ...item }) => item) };
  const today = recorded.candidates.map(item => ({ ...item, intelligence_index_cost: { slug: "x", cost_usd: 9, url: "https://example.com", captured_at: "2026-12-22" } }));
  const filled = withCostsAndIdentity(bare, today);
  assert.deepEqual(filled.candidates.map(item => item.intelligence_index_cost?.cost_usd), [9, 9, 9]);
  assert.equal(filled.candidates[0].identity_key, first.identity_key);
  assert.equal(filled.category_revision, 0);
  // Listed under another id today: found by its identity.
  assert.equal(withCostsAndIdentity(bare, today.map(item => ({ ...item, model_id: `${item.model_id}-new` }))).candidates[0].intelligence_index_cost?.cost_usd, 9);
  assert.equal(withCostsAndIdentity(bare, []).candidates[0].intelligence_index_cost, null);
  assert.deepEqual(withCostsAndIdentity(backup, today).candidates, backup.candidates);
});
