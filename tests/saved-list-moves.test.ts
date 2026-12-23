// A category changed in the Saved list, with an edit of the same comparison left open in this tab.
import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { api, carry, flows, moveListed, opened, sessions } from "../src/atlas/saved-memory";
import { removeBrowserCopy } from "../src/lib/browser-suitability-tasks";
import { draftChanged, draftOf, summarizeComparison } from "../src/lib/comparison-draft";
import { bestFirst, newSession } from "../src/lib/comparison-edit";
import type { OpenComparison } from "../src/lib/comparison-flows";
import { createSavedLibrary, withTodaysCategory } from "../src/lib/saved-categories";
import { createSavedSharing } from "../src/lib/saved-sharing";
import { build, draft, fakeServer, installBrowser, recorded, tab } from "./comparison-helpers";

const work = { id: "work", name: "Work" }, home = { id: "home", name: "Home" };
const [first] = recorded.candidates.map(item => item.model_id);
let browser: ReturnType<typeof installBrowser>, server: ReturnType<typeof fakeServer>;
beforeEach(() => { browser = installBrowser(); server = fakeServer(); server.categories = [work, home]; sessions.clear(); opened.clear(); });

const edited = (open: OpenComparison, title: string) => build({ ...draftOf(open.comparison), title });
const all = () => [...server.rows.values()].filter(row => row.active_version).map(row => row.comparison);
/** The Saved page as it loads now. */
async function list() {
  const library = createSavedLibrary(all().map(summarizeComparison), browser.all(), { api, move: moveListed });
  await library.loadCategories();
  return library;
}
async function start(t: TestContext, place: "shared" | "browser" | "newer") {
  t.mock.method(globalThis, "fetch", server.fetch);
  let open = (await flows.save(null, build(draft("Mine")), { onlyBrowser: place === "browser" })).open!;
  if (place === "newer") open = (await flows.save(open, edited(open, "Mine, newer"), { onlyBrowser: true })).open!;
  const { id } = open.comparison.task;
  opened.set(id, open);
  /** An edit with a change that isn't saved. */
  const parked = { ...newSession(), given: open, order: bestFirst, draft: { ...draftOf(open.comparison), request: "Another job" } };
  sessions.set(id, parked);
  return { id, open, parked };
}
/** Saves the edit left open, as its form does. */
const saveEdit = (id: string) => { const { given, draft } = sessions.get(id)!; return flows.save(given, build(draft)); };

for (const place of ["shared", "browser", "newer"] as const) {
  test(`${place}: an edit left open saves over its own comparison, in the new category`, async t => {
    const { id } = await start(t, place), library = await list();
    const row = await library.assign(id, "work");
    assert.deepEqual([row?.summary.task.category_id, row?.summary.task.category_name, row?.shared, library.error], ["work", "Work", place === "shared", ""]);
    const now = sessions.get(id)!;
    assert.deepEqual([now.draft.category?.id, now.draft.request, draftChanged(now.draft)], ["work", "Another job", true]);
    assert.equal(opened.get(id)?.comparison.category_id, "work");
    // A second move, back from the first, and one more.
    assert.ok(await library.assign(id, null));
    assert.ok(await library.assign(id, "home"));
    const saved = await saveEdit(id);
    assert.equal(saved.status, "shared");
    assert.deepEqual([all().map(item => item.task.id), browser.all().length], [[id], 0], "one comparison, and nothing left here");
    assert.deepEqual([server.get(id)?.category_id, server.get(id)?.task.request], ["home", "Another job"]);
  });

  test(`${place}: a form that never heard of the move still keeps it, and a category of its own wins`, async t => {
    const { id, parked } = await start(t, place);
    await (await list()).assign(id, "work");
    assert.equal((await flows.save(parked.given, build(parked.draft))).status, "shared");
    assert.deepEqual([all().length, browser.all().length, server.get(id)?.category_id], [1, 0, "work"]);

    const again = await start(t, place), other = again.id;
    sessions.set(other, { ...again.parked, draft: { ...again.parked.draft, category: home } });
    await (await list()).assign(other, "work");
    assert.equal(sessions.get(other)?.draft.category?.id, "home");
    assert.equal((await saveEdit(other)).status, "shared");
    assert.equal(server.get(other)?.category_id, "home");
  });
}

for (const when of ["before the list loaded", "after the list loaded", "just after the move", "with the move"] as const) for (const place of ["shared", "newer"] as const)
  test(`${place}: someone else's change ${when} still gives a copy`, async t => {
    const { id } = await start(t, place), other = tab(server);
    const theirs = async () => {
      const found = structuredClone(server.get(id)!);
      const at = new Date(Date.parse(found.task.updated_at) + 5).toISOString();
      server.put({ ...found, task: { ...found.task, title: "Theirs", updated_at: at } });
    };
    if (when === "before the list loaded") await theirs();
    const library = await list();
    if (when === "after the list loaded") await theirs();
    // Between the server's move and the look at what is there now.
    if (when === "with the move") server.after = async method => { if (method === "PATCH") { server.after = undefined; await theirs(); } };
    assert.ok(await library.assign(id, "work"), library.error);
    if (when === "just after the move" || (when === "with the move" && place === "newer")) await theirs();
    server.after = undefined;
    const saved = await saveEdit(id);
    assert.equal(saved.status, "kept-as-copy");
    assert.deepEqual([server.get(id)?.task.title, server.get(id)?.task.request], ["Theirs", "Review the draft."]);
    assert.equal(browser.all().length, 1);
    assert.equal(browser.all()[0].task.request, "Another job");
    assert.equal((await other.open(id)).status, "opened");
  });

test("moving the browser's newer edit isn't a clash when it is opened or shared next", async t => {
  for (const next of ["open", "share"] as const) {
    const { id } = await start(t, "newer");
    sessions.clear();
    opened.clear(); // the list forgets what it moved or imported
    assert.ok(await (await list()).assign(id, "work"));
    if (next === "open") {
      const found = await flows.open(id);
      assert.deepEqual([found.status, "open" in found && found.open.comparison.task.id], ["opened", id]);
    } else {
      const { results } = await createSavedSharing({ api, startedFrom: flows.startedFrom }).share(id, flows.shareTurn);
      assert.deepEqual(results.map(item => [item.status, item.comparison.task.id]), [["shared", id]]);
      assert.deepEqual([server.get(id)?.task.title, server.get(id)?.category_id], ["Mine, newer", "work"]);
    }
  }
});

test("a move whose answer is lost is found, and one that never got there changes nothing", async t => {
  const { id } = await start(t, "shared"), library = await list();
  server.after = method => { if (method === "PATCH") throw new Error("offline"); };
  assert.ok(await library.assign(id, "work"), library.error);
  server.after = undefined;
  server.before = method => { if (method === "PATCH") throw new Error("offline"); return undefined; };
  assert.equal(await library.assign(id, "home"), undefined);
  assert.ok(library.error);
  server.before = undefined;
  assert.equal(sessions.get(id)?.draft.category?.id, "work");
  assert.equal((await saveEdit(id)).status, "shared");
  assert.deepEqual([all().length, server.get(id)?.category_id, server.get(id)?.category_revision], [1, "work", 2]);
});

test("a move of a line someone else moved first is refused, and their category stays", async t => {
  const { id, open } = await start(t, "shared"), library = await list();
  await tab(server).setCategory(open, home);
  assert.equal(await library.assign(id, "work"), undefined);
  assert.match(library.error, /changed in another tab/);
  assert.deepEqual([server.get(id)?.category_id, sessions.get(id)?.given], ["home", open]);
});

test("a move pressed while a pick is still on its way follows it, and the edit gets both", async t => {
  const { id, open } = await start(t, "shared"), library = await list();
  const picking = flows.setPick(open, first).then(result => carry(result.open!));
  const [moved] = await Promise.all([library.assign(id, "work"), picking]);
  assert.ok(moved, library.error);
  assert.deepEqual([sessions.get(id)?.draft.pick, sessions.get(id)?.draft.category?.id], [first, "work"]);
  assert.equal((await saveEdit(id)).status, "shared");
  assert.deepEqual([server.get(id)?.task.implementor_model_id, server.get(id)?.category_id, all().length], [first, "work", 1]);
});

test("a leftover of a save doesn't turn into an edit when its line is moved", async t => {
  const { id, open } = await start(t, "shared");
  sessions.clear();
  opened.clear();
  browser.put(open.comparison);
  const library = await list();
  assert.equal((await library.assign(id, "work"))?.shared, true);
  assert.deepEqual([browser.all().length, library.items().length, library.items()[0].summary.task.category_id], [0, 1, "work"]);
  assert.equal(server.count("GET"), 1, "nothing is open, so only the categories were read");
});

test("a browser copy another tab changed or removed is neither moved, doubled nor brought back", async t => {
  const { id, open } = await start(t, "browser");
  const library = await list();
  await tab(server).save(open, edited(open, "In another tab"), { onlyBrowser: true });
  assert.equal(await library.assign(id, "work"), undefined);
  assert.deepEqual(browser.all().map(item => [item.task.title, item.category_id ?? null]), [["In another tab", null]]);
  const again = await list();
  await removeBrowserCopy(id, [browser.get(id)!.task.updated_at]);
  assert.equal(await again.assign(id, "work"), undefined);
  assert.equal(browser.all().length, 0);
  assert.deepEqual([sessions.get(id)?.given, server.requests.filter(item => item.method === "PATCH").length], [open, 0]);
});

test("a copy deleted for everyone keeps its mark when it is moved", async t => {
  const { id, open } = await start(t, "browser");
  browser.put({ ...open.comparison, shared_deleted_at: "2026-12-01T00:00:00.000Z" });
  assert.ok(await (await list()).assign(id, "work"));
  assert.ok(browser.get(id)?.shared_deleted_at);
  assert.equal((await saveEdit(id)).status, "deleted-elsewhere");
  assert.equal(all().length, 0);
});

test("a pick on a comparison whose category is gone saves it in “No category”, and an open edit follows", async t => {
  const { id, open } = await start(t, "shared");
  const moved = (await flows.setCategory(open, work)).open!;
  carry(moved);
  server.categories = [home];
  const picked = await flows.setPick(moved, first);
  assert.deepEqual([picked.status, picked.open?.comparison.category_id, picked.open?.comparison.category_name], ["shared", null, null]);
  assert.deepEqual([server.get(id)?.task.implementor_model_id, server.get(id)?.category_id, browser.all().length], [first, null, 0]);
  carry(picked.open!);
  assert.deepEqual([sessions.get(id)?.draft.pick, sessions.get(id)?.draft.category], [first, null]);
  assert.equal((await saveEdit(id)).status, "shared");
  assert.equal(all().length, 1);
});

test("a pick refused while its category is still there, or nobody can tell, stays refused", async t => {
  const { id, open } = await start(t, "shared"), moved = (await flows.setCategory(open, work)).open!;
  const refused = () => new Response(JSON.stringify({ error: "Another reason." }), { status: 409 });
  server.before = method => method === "POST" ? refused() : undefined;
  assert.deepEqual([(await flows.setPick(moved, first)).status, server.get(id)?.category_id], ["not-saved", "work"]);
  server.categories = [home];
  server.before = (_, asked) => asked === "categories" ? refused() : undefined;
  assert.deepEqual([(await flows.setPick(moved, first)).status, server.get(id)?.category_id], ["not-saved", "work"]);
});

test("a stored category gets today's name, and none when it is gone", () => {
  const stored = { category_id: "work", category_name: "Before" };
  assert.deepEqual(withTodaysCategory(stored, [work]), { category_id: "work", category_name: "Work" });
  assert.deepEqual(withTodaysCategory(stored, [home]), { category_id: null, category_name: null });
  assert.equal(withTodaysCategory(stored, null), stored, "not known yet");
  const none = { category_id: null, category_name: "No category" };
  assert.equal(withTodaysCategory(none, [{ id: "real", name: "No category" }]), none);
});
