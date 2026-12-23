import assert from "node:assert/strict";
import test from "node:test";
import { createComparisonApi } from "../src/lib/comparison-api";
import { summarizeComparison } from "../src/lib/comparison-draft";
import { addRankedCounts, createSavedSharing, mergeSaved } from "../src/lib/saved-sharing";
import { readSavedTaskSummaries, type SavedComparison } from "../src/lib/suitability-storage";
import { withoutDeletedMarker } from "../src/lib/suitability-task-deletion";
import { build, draft, fakeServer, installBrowser, recorded, recording, refuse } from "./comparison-helpers";

const earlier = "2020-01-01T00:00:00.000Z", later = "2035-01-01T00:00:00.000Z";
const version = (c: SavedComparison, updated_at: string) => ({ ...c, task: { ...c.task, updated_at } });
function setup() {
  const db = installBrowser(), server = fakeServer();
  const api = {
    ...createComparisonApi({ fetch: server.fetch, limitMs: 1000 }),
    list: async () => [...server.rows.keys()].flatMap(id => server.get(id) ? [summarizeComparison(server.get(id)!)] : []),
    categories: async () => [],
  };
  const open = () => createSavedSharing({ api });
  const add = (name: string) => { const copy = build(draft(name)); db.put(copy); return copy; };
  return { db, server, api, add, open, ...open() };
}

test("one of two sends the observed version, all skips leftovers already shared", async () => {
  const { add, server, db, share } = setup();
  const a = add("A"), b = add("B");
  server.put(version(a, earlier));
  await share(a.task.id);
  assert.deepEqual(server.requests.map(r => [r.id, r.body.expected_updated_at]), [[a.task.id, earlier]]);
  assert.deepEqual(db.all(), [b]);
  server.put(b);
  assert.equal((await share()).results[0].status, "shared");
  assert.equal(server.requests.length, 1);
  assert.equal(db.all().length, 0);
});

for (const clash of ["newer", "category"]) test(clash + " clash persists before POST and survives a lost reply and reload", async () => {
  const { db, add, server, share, open } = setup();
  const a = add("a".repeat(80));
  const original = clash === "newer" ? version(a, later) : { ...version(a, earlier), category_revision: 4 };
  server.put(original);
  let held: SavedComparison | undefined;
  server.before = (_, id) => { held = db.get(id); return undefined; };
  server.after = () => { throw new Error("lost"); };
  assert.equal((await share()).results[0].status, "failed");
  assert.ok(held);
  assert.notEqual(held.task.id, a.task.id);
  assert.match(held.task.title, / \(browser copy\)$/);
  assert.equal(held.task.title.length, 80);
  assert.equal(server.requests[0].body.expected_updated_at, null);
  assert.deepEqual(db.all(), [held]);
  assert.equal((await open().share()).results[0].status, "shared");
  assert.equal(server.requests.length, 1);
  assert.equal(server.rows.size, 2);
  assert.deepEqual(server.get(a.task.id), original);
  assert.equal(db.all().length, 0);
});

test("one refusal continues, a 503 stops before the next copy even without JSON", async () => {
  const { db, add, server, share } = setup();
  const a = add("Bad"), b = add("Good"), c = add("Unavailable"), d = add("Later");
  server.before = (_, id) => id === a.task.id ? refuse(400, "Bad data")() : id === c.task.id ? new Response("", { status: 503 }) : undefined;
  const run = await share();
  assert.match(run.stopped!, /503/);
  const first = run.results[0];
  assert.ok(first.status === "failed" && first.title === "Bad" && first.reason === "Bad data");
  assert.deepEqual(server.requests.map(r => r.id), [a,b,c].map(x => x.task.id));
  assert.deepEqual(db.all(), [a,c,d]);
});

test("deleted copies stay marked and are never retried or marked in backups", async () => {
  const { db, add, api, server, share } = setup();
  const a = add("Deleted");
  server.put(a);
  await api.remove(a.task.id, a.task.updated_at);
  assert.equal((await share()).results[0].status, "deleted");
  assert.ok(db.all()[0].shared_deleted_at);
  assert.deepEqual(withoutDeletedMarker(db.all()[0]), a);
  assert.deepEqual((await share()).results, []);
  assert.equal(server.count("POST"), 1);
});

test("a late success leaves the other tab's newer copy intact", async () => {
  const { db, server, share, add } = setup();
  const a = add("A");
  server.after = () => db.put(version(a, later));
  await share();
  assert.deepEqual(db.all(), [version(a, later)]);
});

test("two tabs can claim a clash only once, a failed transaction sends nothing", async () => {
  const { db, server, share, open, add } = setup();
  const a = add("A");
  server.put(version(a, later));
  db.full = true;
  assert.equal((await share()).results[0].status, "failed");
  assert.equal(server.requests.length, 0);
  assert.deepEqual(db.all(), [a]);
  db.full = false;
  await Promise.all([share(), open().share()]);
  assert.equal(server.rows.size, 2);
  assert.equal(server.count("POST"), 1);
});

test("import matches category by id, normalized name or none and strips list-only fields", async () => {
  const { db, importBackup } = setup();
  const copy = recording("equal").backup;
  const categories = [{ id: "other", name: "Code review" }, { id: copy.category_id!, name: "Renamed" }];
  for (const [id, expected] of [[copy.category_id, copy.category_id], ["missing", "other"], ["missing", null]]) {
    const file = { ...copy, category_id: id, category_name: " CODE   Review ", ranked_evaluations: 1 };
    const result = await importBackup(JSON.stringify(file), recorded.candidates, expected ? categories : []);
    assert.equal(result.categoryDropped, !expected);
    assert.equal(db.all()[0].category_id, expected);
    assert.ok(!("ranked_evaluations" in db.all()[0]));
  }
});

test("bad JSON, shape, blank, duplicate, missing inputs, empty cohort or older backup never writes", async () => {
  const { db, importBackup } = setup();
  const copy = recording("equal").backup;
  const restore = (value: unknown) => importBackup(JSON.stringify(value), recorded.candidates);
  await assert.rejects(importBackup("{", []));
  for (const bad of [{}, { ...copy, task: { ...copy.task, title: " " } }, { ...copy, candidates: [...copy.candidates,copy.candidates[0]] },
    { ...copy, availableSnapshotIds: [] }, { ...copy, candidates: copy.candidates.slice(1) },
    { ...copy, entries: copy.entries.filter(e => e.evaluation_id !== copy.task.evaluation_weights[0].evaluation_id) }]) await assert.rejects(restore(bad));
  db.put(version(copy, later));
  await assert.rejects(restore(copy), /newer/);
  assert.equal(db.writes, 0);
});

test("today's backup and an unranked chosen model both import", async () => {
  const { db, importBackup } = setup();
  const copy = recording("equal").backup;
  await importBackup(JSON.stringify(copy), recorded.candidates);
  assert.deepEqual(db.all(), [copy]);
  copy.candidates.push({ model_id: "none", model: "None", provider: "Test" });
  copy.task.candidate_model_ids.push("none");
  await importBackup(JSON.stringify(version(copy, later)), recorded.candidates);
  assert.equal(db.all()[0].candidates.at(-1)?.model_id, "none");
});

test("merged browser and shared counts agree including zero weight, without storing the count", async () => {
  const copy = recording("equal").backup;
  copy.task.evaluation_weights[0].weight = 100;
  copy.task.evaluation_weights[1].weight = 0;
  const local = mergeSaved([], [copy])[0].summary;
  const { ranked_evaluations, ...summary } = local;
  assert.equal(ranked_evaluations, 2);
  await addRankedCounts([{ summary, candidates: copy.candidates }], async () => recorded);
  assert.deepEqual(readSavedTaskSummaries(JSON.stringify([summary]))[0].ranked_evaluations, 2);
  assert.equal(mergeSaved([summary], [version(copy, earlier)])[0].shared, true);
  assert.equal(JSON.stringify(withoutDeletedMarker(copy)).includes("ranked_evaluations"), false);
});

test("older matching, aliases, missing preview, stale snapshots and unreadable rankings omit counts", async () => {
  const copy = recording("equal").backup;
  const { ranked_evaluations: _, ...summary } = summarizeComparison(copy);
  const rows = [undefined, ["wrong"]].map(source_model_ids => ({ summary: { ...summary }, candidates: copy.candidates.map(c => ({ ...c, source_model_ids })) }));
  await addRankedCounts(rows, async () => recorded);
  for (const row of rows) assert.ok(!("ranked_evaluations" in row.summary));
  const row = { summary, candidates: copy.candidates };
  await addRankedCounts([{ ...row, summary: { ...summary, preview: null } }], async () => recorded);
  for (const load of [async () => { throw new Error("offline"); }, async () => ({ ...recorded, evaluations: [] }), async () => ({ ...recorded, entries: [] })]) {
    await addRankedCounts([row], load);
    assert.ok(!("ranked_evaluations" in summary));
  }
});

test("a damaged browser record reports its title without blocking another copy", async () => {
  const { db, server, share, add } = setup();
  const bad = add("Broken");
  db.put({ ...bad, entries: null });
  const good = add("Good");
  const { invalid } = await share();
  assert.equal(invalid[0].title, "Broken");
  assert.match(invalid[0].reason, /damaged/);
  assert.ok(server.get(good.task.id));
  assert.ok(db.get(bad.task.id));
});

test("sharing uses the matched category, reports a dropped one and sends no list counts", async () => {
  const { api, db, server, add } = setup();
  const categories = [{ id: "a", name: "New name" }, { id: "b", name: "Test cases" }]
    .map(c => ({ ...c, normalized_name: c.name.toLowerCase(), created_at: earlier, updated_at: earlier }));
  const { share } = createSavedSharing({ api: { ...api, categories: async () => categories } });
  for (const [category_id, category_name] of [["a", "Test cases"], ["old", " TEST  cases "], ["lost", "Unknown"]])
    db.put({ ...add(category_id), category_id, category_name });
  const { results } = await share();
  assert.deepEqual(results.map(r => r.categoryDropped), [false, false, true]);
  assert.deepEqual(server.requests.map(r => r.body.category_id), ["a", "b", null]);
  assert.ok(server.requests.every(r => !("ranked_evaluations" in r.body)));
});

test("a remote edit between list and save survives, then retry separates the local edit", async () => {
  const { db, server, add, share } = setup();
  const copy = add("Race");
  server.put(version(copy, earlier));
  server.before = () => { server.put(version(copy, later)); return undefined; };
  assert.equal((await share()).results[0].status, "failed");
  assert.deepEqual(db.all(), [copy]);
  server.before = undefined;
  assert.equal((await share()).results[0].status, "shared");
  assert.equal(server.rows.size, 2);
  assert.deepEqual(server.get(copy.task.id), version(copy, later));
});
