import assert from "node:assert/strict";
import test from "node:test";
import { createComparisonFlows } from "../src/lib/comparison-flows";
import { createComparisonApi } from "../src/lib/comparison-api";
import { summarizeComparison } from "../src/lib/comparison-draft";
import { addRankedCounts, createSavedSharing, BackupImportError, mergeSaved } from "../src/lib/saved-sharing";
import { readSavedTaskSummaries, type SavedComparison } from "../src/lib/suitability-storage";
import { withoutDeletedMarker } from "../src/lib/suitability-task-deletion";
import { removeBrowserCopy } from "../src/lib/browser-suitability-tasks";
import { build, draft, fakeServer, installBrowser, recorded, recording, refuse } from "./comparison-helpers";

const earlier = "2020-01-01T00:00:00.000Z", later = "2035-01-01T00:00:00.000Z";
const version = (c: SavedComparison, updated_at: string) => ({ ...c, task: { ...c.task, updated_at } });
const titled = (c: SavedComparison, title: string, updated_at = c.task.updated_at) => ({ ...c, task: { ...c.task, title, updated_at } });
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
  const { add, server, db, api } = setup();
  const a = add("A"), b = add("B"), before = titled(a, "Before", earlier);
  server.put(before);
  const { share } = createSavedSharing({ api, startedFrom: (copy, stored) => copy.task.id === a.task.id && stored.task.updated_at === earlier });
  await share(a.task.id);
  assert.deepEqual(server.requests.filter(r => r.method === "POST").map(r => [r.id, r.body.expected_updated_at]), [[a.task.id, earlier]]);
  assert.equal(server.get(a.task.id)?.task.title, "A");
  assert.deepEqual(db.all(), [b]);
  server.put(b);
  assert.equal((await share()).results[0].status, "shared");
  assert.equal(server.count("POST"), 1);
  assert.equal(db.all().length, 0);
});

for (const clash of ["newer", "older", "same time", "category"]) test(clash + " clash persists before POST and survives a lost reply and reload", async () => {
  const { db, add, server, share, open } = setup();
  const a = add("a".repeat(80));
  const original = clash === "category" ? { ...version(a, earlier), category_id: "work", category_revision: 4 }
    : titled(a, "Theirs", { newer: later, older: earlier, "same time": a.task.updated_at }[clash]);
  server.put(original);
  let held: SavedComparison | undefined;
  server.before = (method, id) => { if (method === "POST") held = db.get(id); return undefined; };
  server.after = method => { if (method === "POST") throw new Error("lost"); };
  assert.equal((await share()).results[0].status, "failed");
  assert.ok(held);
  assert.notEqual(held.task.id, a.task.id);
  assert.match(held.task.title, / \(browser copy\)$/);
  assert.equal(held.task.title.length, 80);
  assert.equal(server.requests.find(r => r.method === "POST")!.body.expected_updated_at, null);
  assert.deepEqual(db.all(), [held]);
  assert.equal((await open().share()).results[0].status, "shared");
  assert.equal(server.count("POST"), 1);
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
  const next = add("Still share this");
  const run = await share();
  assert.equal(run.results.find(row => row.comparison.task.id === a.task.id)?.status, "deleted");
  assert.equal(server.get(next.task.id)?.task.title, "Still share this");
  assert.ok(db.all()[0].shared_deleted_at);
  assert.deepEqual(withoutDeletedMarker(db.all()[0]), a);
  assert.deepEqual((await share()).results, []);
  assert.equal(server.count("POST"), 2);
});

for (const sameTime of [false, true]) test("a late success leaves the other tab’s edit intact " + (sameTime ? "at the same time" : "at a later time"), async () => {
  const { db, server, share, add } = setup();
  const a = add("A");
  const edit = sameTime ? titled(a, "New work") : version(a, later);
  server.after = () => db.put(edit);
  await share();
  assert.deepEqual(db.all(), [edit]);
});

test("two tabs can claim a clash only once, a failed transaction sends nothing", async () => {
  const { db, server, share, open, add } = setup();
  const a = add("A");
  server.put(titled(a, "Theirs", later));
  db.full = true;
  assert.equal((await share()).results[0].status, "failed");
  assert.equal(server.count("POST"), 0);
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
    assert.equal(db.all().length, 1);
    assert.equal(db.all()[0].category_id, expected);
    assert.ok(!("ranked_evaluations" in db.all()[0]));
    await removeBrowserCopy(copy.task.id, [copy.task.updated_at]);
  }
});

test("bad JSON, shape, blank, duplicate, missing inputs, empty cohort or older backup never writes", async () => {
  const { db, importBackup } = setup();
  const copy = recording("equal").backup;
  const restore = (value: unknown) => importBackup(JSON.stringify(value), recorded.candidates);
  await assert.rejects(importBackup("{", []), BackupImportError);
  for (const bad of [{}, { ...copy, task: { ...copy.task, title: " " } }, { ...copy, candidates: [...copy.candidates,copy.candidates[0]] },
    { ...copy, availableSnapshotIds: [] }, { ...copy, candidates: copy.candidates.slice(1) },
    { ...copy, entries: copy.entries.filter(e => e.evaluation_id !== copy.task.evaluation_weights[0].evaluation_id) }]) await assert.rejects(restore(bad), BackupImportError);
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
  assert.equal(db.all().at(-1)?.candidates.at(-1)?.model_id, "none");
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
  assert.equal(mergeSaved([summary], [copy])[0].shared, true);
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

test("a copy deleted or edited while the categories are looked up isn't shared as it was", async () => {
  const { api, db, server, add } = setup(), gone = add("Gone"), edited = add("Edited");
  for (const copy of [gone, edited]) db.put({ ...copy, category_id: "a", category_name: "A" });
  const { share } = createSavedSharing({ api: { ...api, categories: async () => {
    await removeBrowserCopy(gone.task.id, () => true);
    db.put(titled(edited, "Edited again"));
    return [{ id: "a", name: "A", normalized_name: "a", created_at: earlier, updated_at: earlier }];
  } } });
  assert.deepEqual((await share()).results.map(r => r.status), ["failed", "failed"]);
  assert.equal(server.rows.size, 0);
  assert.deepEqual(db.all().map(c => c.task.title), ["Edited again"]);
});

test("a remote edit between list and save survives, then retry separates the local edit", async () => {
  const { db, server, add, api } = setup();
  const copy = add("Race"), { share } = createSavedSharing({ api, startedFrom: (_, stored) => stored.task.updated_at === earlier });
  server.put(titled(copy, "Before", earlier));
  server.before = method => { if (method === "POST") server.put(titled(copy, "Theirs", later)); return undefined; };
  assert.equal((await share()).results[0].status, "failed");
  assert.deepEqual(db.all(), [copy]);
  server.before = undefined;
  assert.equal((await share()).results[0].status, "shared");
  assert.equal(server.rows.size, 2);
  assert.deepEqual(server.get(copy.task.id), titled(copy, "Theirs", later));
});

test("a restored backup dated after the shared one becomes a comparison of its own, once", async () => {
  const { db, server, importBackup, share, open } = setup(), copy = recording("equal").backup;
  const theirs = titled(copy, "Theirs");
  for (const date of [later, copy.task.updated_at, earlier]) {
    server.rows.clear();
    server.put(theirs);
    await importBackup(JSON.stringify(titled(copy, "Restored", date)), recorded.candidates);
    assert.equal((await share()).results[0].status, "shared");
    assert.deepEqual([...server.rows.keys()].map(id => server.get(id)!.task.title), ["Theirs", "Restored (browser copy)"]);
    assert.deepEqual([server.get(copy.task.id), db.all().length], [theirs, 0]);
    assert.deepEqual((await open().share()).results, []);
  }
});

test("a backup never takes the place of another edit in this browser, and restoring it again adds nothing", async () => {
  const { db, importBackup } = setup(), copy = recording("equal").backup;
  for (const date of [copy.task.updated_at, later]) {
    db.put(titled(copy, "Mine"));
    const file = JSON.stringify(titled(copy, "Restored", date));
    const one = await importBackup(file, recorded.candidates), two = await importBackup(file, recorded.candidates);
    assert.deepEqual(two.comparison, one.comparison);
    assert.deepEqual(db.all().map(item => item.task.title), ["Mine", "Restored (browser copy)"]);
    assert.equal(db.get(copy.task.id)?.task.title, "Mine");
  }
});

test("a leftover clears at any date, also when its category had to change to be shared", async () => {
  const { db, server, api, add } = setup(), { share } = createSavedSharing({ api });
  const copy = { ...add("Lost category"), category_id: "gone", category_name: "Gone" };
  db.put(copy);
  server.after = method => { if (method === "POST") throw new Error("lost"); };
  assert.equal((await share()).results[0].status, "failed");
  server.after = undefined;
  assert.equal(db.get(copy.task.id)?.category_id, null, "what is kept says what was sent");
  assert.equal((await share()).results[0].status, "shared");
  for (const date of [earlier, later]) {
    db.put(version(server.get(copy.task.id)!, date));
    assert.equal((await share()).results[0].status, "shared");
  }
  assert.deepEqual([server.count("POST"), server.rows.size, db.all().length], [1, 1, 0]);
});

test("a shared one that can't be read keeps its copy and doesn't stop the others", async () => {
  const { db, server, add, share } = setup();
  const a = add("A"), b = add("B"), theirs = titled(a, "Theirs", earlier);
  server.put(theirs);
  server.before = method => method === "GET" ? refuse(503, "Part of it is missing.")() : undefined;
  const run = await share();
  assert.deepEqual([run.stopped, run.results.map(r => r.status)], [undefined, ["failed", "shared"]]);
  assert.deepEqual([db.all(), server.get(a.task.id), server.get(b.task.id)?.task.title], [[a], theirs, "B"]);
});

test("the list shows this browser's edit whatever its date, and a leftover as shared", () => {
  setup();
  const copy = build(draft("Mine")), line = (title: string, date: string) => mergeSaved([summarizeComparison(titled(copy, title, date))], [copy])[0];
  for (const date of [earlier, copy.task.updated_at, later]) {
    const { shared, hasShared, summary } = line("Theirs", date);
    assert.deepEqual([shared, hasShared, summary.task.title], [false, true, "Mine"], date);
  }
  assert.equal(line("Mine", copy.task.updated_at).shared, true);
  // The list doesn't say which models the shared one has, so another version is never taken for the same.
  assert.equal(line("Mine", later).shared, false);
});

test("a delete pressed on a browser page waits for sharing from Saved, even with a lost reply", async () => {
  for (const lost of [true, false]) {
    const { api, server, add, db } = setup(), copy = add("Send then delete"), id = copy.task.id;
    const flows = createComparisonFlows({ api }), { share } = createSavedSharing({ api, startedFrom: flows.startedFrom });
    const page = await flows.open(id);
    assert.equal(page.status, "opened");
    const sending = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    server.before = async method => {
      if (method === "POST") { sending.resolve(); await finish.promise; }
      return undefined;
    };
    server.after = method => { if (lost && method === "POST") throw new Error("lost"); };
    const first = share(undefined, flows.shareTurn);
    await sending.promise;
    const deletion = flows.remove(page.open);
    finish.resolve();
    await first;
    assert.equal((await deletion).status, "deleted");
    assert.deepEqual([server.get(id), db.get(id)], [undefined, undefined]);
  }
});

test("a copy deleted while Share them now loads the shared list is never sent", async () => {
  const { api, server, add } = setup(), copy = add("Delete first"), id = copy.task.id;
  const flows = createComparisonFlows({ api }), page = await flows.open(id);
  assert.equal(page.status, "opened");
  const sharing = createSavedSharing({ api: { ...api, list: async () => {
    assert.equal((await flows.remove(page.open)).status, "deleted");
    return [];
  } } });
  await sharing.share(undefined, flows.shareTurn);
  assert.equal(server.requests.filter(r => r.method === "POST").length, 0);
});

test("a copy that can't be removed after its share landed is still reported as shared", async () => {
  const { db, add, server, share } = setup();
  const a = add("A");
  server.after = method => { if (method === "POST") db.blocked = true; };
  assert.equal((await share()).results[0].status, "shared");
  db.blocked = false;
  assert.deepEqual(db.all(), [a]);
  assert.equal((await share()).results[0].status, "shared");
  assert.equal(server.count("POST"), 1);
  assert.equal(db.all().length, 0);
});
