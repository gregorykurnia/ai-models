import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { api as pageApi, carry, flows as pageFlows, sessions, share } from "../src/atlas/saved-memory";
import { readBrowserCopy, removeBrowserCopy, replaceBrowserCopy } from "../src/lib/browser-suitability-tasks";
import { draftOf, summarizeComparison, withPick } from "../src/lib/comparison-draft";
import { createComparisonApi } from "../src/lib/comparison-api";
import { createComparisonFlows, type OpenComparison } from "../src/lib/comparison-flows";
import { isSavedId } from "../src/lib/saved-id";
import { findOrCreateCategory } from "../src/lib/saved-categories";
import { createSavedSharing } from "../src/lib/saved-sharing";
import { TASK_STORAGE_KEY, type SavedComparison } from "../src/lib/suitability-storage";
import { build, draft, fakeServer, installBrowser, never, recorded, recordedList, recording, refuse, tab } from "./comparison-helpers";

let browser: ReturnType<typeof installBrowser>, server: ReturnType<typeof fakeServer>;
beforeEach(() => { browser = installBrowser(); server = fakeServer(); });
/** Saves of tabs that were "closed". Each still gives up after its limit and then uses the server and browser of that moment, so the next test waits for them. */
const closedTabs: Promise<unknown>[] = [];
afterEach(async () => { await Promise.allSettled(closedTabs.splice(0)); });

const [first, second] = recorded.candidates.map(item => item.model_id);
const version = (comparison?: SavedComparison) => comparison?.task.updated_at;
const edit = (open: OpenComparison, title: string) => build({ ...draftOf(open.comparison), title });
const freeze = <T>(value: T): T => { if (value && typeof value === "object" && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
const at = (comparison: SavedComparison, updated_at: string): SavedComparison => ({ ...comparison, task: { ...comparison.task, updated_at } });
/** A comparison saved for everyone, opened in a tab of its own. */
async function shared(title = "Draft review") {
  const flows = tab(server), saved = await flows.save(null, build(draft(title)));
  assert.equal(saved.status, "shared");
  server.requests.length = 0;
  return { flows, open: saved.open!, id: saved.open!.comparison.task.id };
}
async function opened(flows: ReturnType<typeof tab>, id: string) {
  const result = await flows.open(id);
  assert(result.status === "opened", result.status);
  return result;
}

test("the browser copy is written and read back first, removed after the yes, and never rewritten in between", async () => {
  const steps: string[] = [], wanted = build(draft()), { id } = wanted.task;
  const flows = tab(server, { browser: {
    read: readBrowserCopy,
    replace: async (...args) => { const result = await replaceBrowserCopy(...args); steps.push(`kept ${!!browser.get(id)}`); return result; },
    remove: async (...args) => { steps.push("remove"); return removeBrowserCopy(...args); },
  } });
  server.after = method => { steps.push(method); assert.equal(version(browser.get(id)), version(server.get(id))); };
  const saved = await flows.save(null, wanted);
  assert.deepEqual(steps, ["kept true", "POST", "remove"]);
  assert.deepEqual([saved.status, saved.open?.place, saved.open?.shared, saved.open?.inBrowser], ["shared", "shared", version(server.get(id)), null]);
  assert.equal(saved.open?.comparison.category_revision, 1);
  assert.equal(browser.get(id), undefined);
  // The revision it came back with makes the next save work.
  assert.equal((await flows.save(saved.open, edit(saved.open!, "Again"))).status, "shared");
  assert.equal(server.get(id)?.task.title, "Again");
});

test("a server that refuses leaves the browser copy, says why, and is never called saved", async () => {
  for (const [status, reason] of [[503, "Firestore's quota is exhausted."], [413, "This task is too large to sync."], [400, "The saved task data is invalid."]] as const) {
    server.before = refuse(status, reason);
    server.requests.length = 0;
    const flows = tab(server), saved = await flows.save(null, build(draft())), { id } = saved.open!.comparison.task;
    assert.deepEqual([saved.status, saved.reason, saved.open?.place], ["browser-only", reason, "browser"]);
    assert.equal(version(browser.get(id)), version(saved.open!.comparison));
    assert.equal(server.requests.length, 1);
    server.before = undefined;
    assert.equal((await flows.save(saved.open, edit(saved.open!, "Second try"))).status, "shared");
    assert.deepEqual([server.get(id)?.task.title, browser.get(id)], ["Second try", undefined]);
  }
});

test("a server that doesn't answer in time leaves the browser copy", async () => {
  server.before = never;
  const saved = await tab(server, { limitMs: 20 }).save(null, build(draft()));
  assert.deepEqual([saved.status, saved.reason], ["browser-only", "The server took too long to answer."]);
  assert.deepEqual([server.count("POST"), server.count("GET"), browser.all().length], [1, 1, 1]);
});

test("a lost, late or unreadable yes is found by one read, with the server's revision, and the next save works", async () => {
  const lost: [string, () => void | Promise<void>][] = [["no answer", () => { throw new Error("offline"); }], ["timeout", () => never()]];
  for (const [name, after] of lost) {
    server.after = method => method === "POST" ? after() : undefined;
    server.requests.length = 0;
    const flows = tab(server, { limitMs: 30 }), saved = await flows.save(null, build(draft())), { id } = saved.open!.comparison.task;
    assert.deepEqual([saved.status, saved.open?.comparison.category_revision, browser.get(id)], ["shared", 1, undefined], name);
    assert.deepEqual([server.count("POST"), server.count("GET")], [1, 1], name);
    server.after = undefined;
    assert.equal((await flows.save(saved.open, edit(saved.open!, "Next"))).status, "shared", name);
  }
  server.before = method => method === "POST" ? new Response("<html>") : undefined;
  assert.equal((await tab(server).save(null, build(draft()))).status, "browser-only");
});

test("a save that landed though nobody could tell is followed by the next one, in this tab and after a reload", async () => {
  for (const reload of [false, true]) {
    let flows = tab(server);
    server.after = () => { throw new Error("offline"); };
    const saved = await flows.save(null, build(draft())), { id } = saved.open!.comparison.task;
    assert.deepEqual([saved.status, version(server.get(id))], ["browser-only", version(saved.open!.comparison)]);
    server.after = undefined;
    let open = saved.open!;
    if (reload) { flows = tab(server); ({ open } = await opened(flows, id)); assert.deepEqual([open.place, browser.get(id)], ["shared", undefined]); }
    assert.equal((await flows.save(open, edit(open, "Next"))).status, "shared");
    assert.deepEqual([server.get(id)?.task.title, browser.all().length], ["Next", 0]);
  }
});

test("a change made elsewhere is never replaced: the edit becomes a comparison of its own", async () => {
  const { open, id } = await shared(), other = tab(server);
  const theirs = await other.setPick((await opened(other, id)).open, second);
  assert.equal(theirs.status, "shared");
  const mine = await tab(server).save(open, freeze(edit(open, "My edit")));
  assert.equal(mine.status, "kept-as-copy");
  const copy = mine.open!.comparison;
  assert.deepEqual([copy.task.title, mine.open?.shared, copy.category_revision], ["My edit (browser copy)", null, 0]);
  assert.notEqual(copy.task.id, id);
  assert.deepEqual([server.get(id)?.task.title, server.get(id)?.task.implementor_model_id], ["Draft review", second]);
  // After a reload both open, and sharing the copy adds it.
  const later = tab(server);
  assert.equal((await opened(later, id)).open.comparison.task.title, "Draft review");
  const reopened = (await opened(later, copy.task.id)).open;
  assert.equal(reopened.place, "browser");
  assert.equal((await later.save(reopened, build(draftOf(reopened.comparison)))).status, "shared");
  assert.deepEqual([server.rows.size, server.get(id)?.task.title], [2, "Draft review"]);
});

test("a pick on a version that changed elsewhere follows the same rule", async () => {
  const { open, id } = await shared(), other = tab(server);
  await other.save((await opened(other, id)).open, edit(open, "Theirs"));
  const mine = await tab(server).setPick(open, first);
  assert.deepEqual([mine.status, mine.open?.comparison.task.implementor_model_id], ["kept-as-copy", first]);
  assert.deepEqual([server.get(id)?.task.title, server.get(id)?.task.implementor_model_id], ["Theirs", null]);
  assert.deepEqual(browser.all().map(item => item.task.title), ["Draft review (browser copy)"]);
});

test("a comparison moved to another category elsewhere is a change too", async () => {
  const { open, id } = await shared();
  server.put({ ...server.get(id)!, category_revision: 2 });
  assert.equal((await tab(server).save(open, edit(open, "Mine"))).status, "kept-as-copy");
});

test("a 409 for another reason keeps the edit under its own id, with the reason", async () => {
  const { flows, open, id } = await shared();
  server.before = method => method === "POST" ? refuse(409, "This category is no longer available.")() : undefined;
  const saved = await flows.save(open, edit(open, "Mine"));
  assert.deepEqual([saved.status, saved.reason, saved.open?.comparison.task.id], ["browser-only", "This category is no longer available.", id]);
});

test("copies changed in two tabs of one browser are both kept, without a request", async () => {
  const one = tab(server), two = tab(server);
  const start = (await one.save(null, build(draft()), { onlyBrowser: true })).open!, { id } = start.comparison.task;
  const theirs = (await opened(two, id)).open;
  assert.equal((await two.save(theirs, edit(theirs, "Tab two"), { onlyBrowser: true })).status, "browser-only");
  assert.equal((await one.save(start, edit(start, "Tab one"), { onlyBrowser: true })).status, "kept-as-copy");
  assert.deepEqual(browser.all().map(item => item.task.title).sort(), ["Tab one (browser copy)", "Tab two"]);
  assert.equal((await one.setPick(start, first)).status, "browser-only", "the tab goes on with its own copy");
  assert.equal(server.count("POST"), 0);
});

test("two tabs saving the same version at the same moment: one wins, the other is kept", async () => {
  const { open, id } = await shared();
  const results = await Promise.all(["A", "B"].map(title => tab(server).save(open, edit(open, title))));
  assert.deepEqual(results.map(item => item.status).sort(), ["kept-as-copy", "shared"]);
  assert.equal(browser.all().length, 1);
  assert.deepEqual(new Set([server.get(id)!.task.title, browser.all()[0].task.title.replace(" (browser copy)", "")]), new Set(["A", "B"]));
});

test("a 409 with the same millisecond but different content is not a receipt", async () => {
  const { open, id } = await shared(), now = () => Date.parse(open.comparison.task.updated_at) + 1;
  await tab(server, { now }).save(open, edit(open, "Theirs"));
  const mine = await tab(server, { now }).save(open, edit(open, "Mine"));
  assert.equal(mine.status, "kept-as-copy");
  assert.equal(server.get(id)?.task.title, "Theirs");
  assert.equal(browser.get(mine.open!.comparison.task.id)?.task.title, "Mine (browser copy)");
});

test("a copy another tab saves before the server's yes stays", async () => {
  const wanted = build(draft()), { id } = wanted.task, newer = at({ ...wanted, task: { ...wanted.task, title: "Newer" } }, "2030-01-01T00:00:00.000Z");
  server.after = method => { if (method === "POST") browser.put(newer); };
  const saved = await tab(server).save(null, wanted);
  assert.equal(saved.status, "shared");
  assert.deepEqual(browser.get(id), newer);
});

test("a copy this editor never saw stays when it saves for everyone", async () => {
  const { flows, open, id } = await shared(), hidden = at({ ...open.comparison, task: { ...open.comparison.task, title: "Hidden" } }, "2026-01-01T00:00:00.000Z");
  browser.put(hidden);
  assert.equal((await flows.save(open, edit(open, "Mine"))).status, "shared");
  assert.deepEqual(titles(), ["Hidden (browser copy)", "Mine"]);
  const [moved] = browser.all();
  assert.deepEqual([version(moved), moved.entries], [version(hidden), hidden.entries]);
});

test("a full browser still saves for everyone, and if both fail nothing is said to be saved", async () => {
  browser.full = true;
  const flows = tab(server), saved = await flows.save(null, build(draft()));
  assert.equal(saved.status, "shared");
  const wanted = freeze(edit(saved.open!, "Mine")), before = JSON.stringify(wanted);
  server.before = refuse(503, "Down.");
  const failed = await flows.save(saved.open, wanted);
  assert.deepEqual([failed.status, failed.reason, failed.open], ["not-saved", "Down. Browser storage is full.", saved.open]);
  assert.equal(JSON.stringify(wanted), before);
  assert.equal((await tab(server).save(null, build(draft()))).open, null);
  browser.full = false; server.before = undefined;
  assert.equal((await flows.save(failed.open, wanted)).status, "shared");
});

test("a full browser that held an older edit doesn't let it come back", async () => {
  const flows = tab(server), start = (await flows.save(null, build(draft()), { onlyBrowser: true })).open!;
  browser.full = true;
  assert.equal((await flows.save(start, edit(start, "Shared"))).status, "shared");
  assert.equal(browser.all().length, 0);
});

test("Keep in this browser makes no request, and says so when storage fails", async () => {
  const flows = tab(server), saved = await flows.save(null, build(draft()), { onlyBrowser: true });
  assert.deepEqual([saved.status, saved.open?.shared], ["browser-only", null]);
  browser.full = true;
  assert.deepEqual((await flows.save(saved.open, edit(saved.open!, "More"), { onlyBrowser: true })), { status: "not-saved", open: saved.open, reason: "Browser storage is full." });
  browser.blocked = true;
  assert.equal((await flows.save(null, build(draft()), { onlyBrowser: true })).status, "not-saved");
  assert.equal(server.requests.length, 0);
});

test("a comparison deleted elsewhere while it was edited is kept here, marked, and not brought back", async () => {
  for (const pick of [false, true]) {
    const { flows, open, id } = await shared(), other = tab(server);
    assert.equal((await other.remove((await opened(other, id)).open)).status, "deleted");
    const kept = pick ? await flows.setPick(open, first) : await flows.save(open, edit(open, "Mine"));
    assert.equal(kept.status, "deleted-elsewhere");
    assert(browser.get(id)?.shared_deleted_at && kept.open?.comparison.shared_deleted_at);
    server.requests.length = 0;
    const again = await flows.save(kept.open, edit(kept.open!, "More"));
    assert.deepEqual([again.status, browser.get(id)?.task.title, server.requests.length], ["deleted-elsewhere", "More", 0]);
    assert(browser.get(id)?.shared_deleted_at);
    assert.equal(server.get(id), undefined);
    assert.deepEqual([(await flows.remove(again.open!)).status, server.requests.length, browser.get(id)], ["deleted", 0, undefined]);
  }
  const { flows, open } = await shared();
  server.rows.clear();
  assert.equal((await flows.save(open, edit(open, "Mine"))).status, "deleted-elsewhere", "also when nothing is left of it");
});

test("pressing Save twice is one request, during the save and after it", async () => {
  const flows = tab(server), form = draft();
  const [one, two] = await Promise.all([flows.save(null, build(form)), flows.save(null, build(form))]);
  assert.equal(one, two);
  assert.equal((await flows.save(null, build(form))).open, one.open);
  assert.deepEqual([server.requests.length, server.rows.size], [1, 1]);
  server.before = refuse(503, "Down.");
  const next = edit(one.open!, "Next");
  await Promise.all([flows.save(one.open, next), flows.save(one.open, next)]);
  assert.equal(server.requests.length, 2);
  server.before = undefined;
  assert.equal((await flows.save(one.open, next)).status, "shared", "a failed one is tried again");
});

test("a second save with other text waits its turn and follows the first", async () => {
  const flows = tab(server), form = draft();
  const [, last] = await Promise.all([flows.save(null, build(form)), flows.save(null, build({ ...form, title: "Corrected" }))]);
  assert.deepEqual([last.status, server.rows.size, server.get(form.id)?.task.title, browser.all().length], ["shared", 1, "Corrected", 0]);
});

test("returning to the first title after a second save from the same form writes it again", async () => {
  const { flows, open, id } = await shared();
  for (const title of ["A", "B", "A"]) {
    const saved = await flows.save(open, edit(open, title));
    assert.equal(saved.status, "shared");
    assert.equal(server.get(id)?.task.title, title);
  }
});

test("two picks at once end on the last, and one made while saving loses neither", async () => {
  const { flows, open, id } = await shared();
  const [, last] = await Promise.all([flows.setPick(open, first), flows.setPick(open, second)]);
  assert.deepEqual([last.status, server.get(id)?.task.implementor_model_id], ["shared", second]);
  await Promise.all([flows.save(last.open, edit(last.open!, "Edited")), flows.setPick(last.open!, first)]);
  assert.deepEqual([server.get(id)?.task.title, server.get(id)?.task.implementor_model_id], ["Edited", first]);
  const current = (await opened(flows, id)).open;
  await Promise.all([flows.setPick(current, second), flows.save(current, edit(current, "Again"))]);
  assert.deepEqual([server.get(id)?.task.title, server.get(id)?.task.implementor_model_id, browser.all().length], ["Again", second, 0]);
});

test("versions go up even when this device's clock runs behind", async () => {
  const { id } = await shared(), late = tab(server, { now: () => Date.parse("2020-01-01T00:00:00Z") });
  const { open } = await opened(late, id);
  const kept = await late.save(open, edit(open, "Mine"), { onlyBrowser: true });
  assert(version(kept.open!.comparison)! > version(open.comparison)!);
  assert.equal((await opened(late, id)).open.comparison.task.title, "Mine");
});

const LEFTOVER = "2026-01-01T00:00:00.000Z", LATER = "2030-01-01T00:00:00.000Z";
const titled = (comparison: SavedComparison, title: string, updated_at = version(comparison)!): SavedComparison => ({ ...comparison, task: { ...comparison.task, title, updated_at } });
const titles = () => [...[...server.rows.keys()].map(id => server.get(id)?.task.title), ...browser.all().map(item => item.task.title)].sort();

test("opening clears a leftover that says the same as the shared one, whatever its date", async () => {
  const { id } = await shared(), stored = server.get(id)!;
  for (const date of [version(stored)!, LEFTOVER, LATER]) {
    browser.put(at(stored, date));
    const result = await opened(tab(server), id);
    assert.deepEqual([result.open.place, result.open.inBrowser, browser.all().length], ["shared", null, 0], date);
  }
  // It was moved to another category and back since.
  browser.put(stored);
  server.put({ ...stored, category_revision: 5 });
  assert.equal((await opened(tab(server), id)).open.comparison.category_revision, 5);
  assert.equal(browser.all().length, 0);
});

test("after a reload an edit of unknown start and the shared one both open, and sharing it, also twice, replaces nothing", async () => {
  const { id } = await shared("Theirs"), stored = server.get(id)!;
  for (const date of [version(stored)!, LEFTOVER, LATER]) {
    const mine = titled(stored, "Mine", date);
    browser.put(mine);
    const flows = tab(server), result = await flows.open(id);
    assert(result.status === "kept-as-copy", date);
    const copy = result.open.comparison;
    assert.deepEqual([copy.task.title, result.open.shared, result.open.inBrowser, copy.task.updated_at], ["Mine (browser copy)", null, date, date]);
    assert.notEqual(copy.task.id, id);
    assert.deepEqual([browser.get(id), browser.get(copy.task.id)], [undefined, copy]);
    // "Open theirs", and once more.
    for (let visit = 0; visit < 2; visit += 1) assert.equal((await opened(flows, id)).open.comparison.task.title, "Theirs");
    const later = tab(server), again = (await opened(later, copy.task.id)).open;
    server.after = method => { if (method === "POST") throw new Error("offline"); };
    server.before = method => method === "GET" ? refuse(503, "Down.")() : undefined;
    assert.equal((await later.save(again, again.comparison)).status, "browser-only", "the answer is lost");
    server.before = server.after = undefined;
    assert.equal((await later.save(again, again.comparison)).status, "shared");
    assert.deepEqual([server.get(id), server.rows.size, browser.all().length], [stored, 2, 0]);
    server.rows.delete(copy.task.id);
  }
});

test("theirs, stamped in the same millisecond, is edited as theirs after the copy got its own id", async () => {
  const { id } = await shared("Theirs"), flows = tab(server);
  browser.put(titled(server.get(id)!, "Mine"));
  assert.equal((await flows.open(id)).status, "kept-as-copy");
  const theirs = (await opened(flows, id)).open;
  assert.equal((await flows.save(theirs, edit(theirs, "Theirs, edited"))).status, "shared");
  assert.deepEqual(titles(), ["Mine (browser copy)", "Theirs, edited"]);
});

test("opened offline: saving it later replaces only what it shows", async () => {
  for (const date of ["same", LEFTOVER, LATER]) for (const share of [true, false]) {
    server.rows.clear(); browser.all().forEach(item => item && void removeBrowserCopy(item.task.id, [version(item)!]));
    const { id } = await shared("Theirs"), stored = server.get(id)!;
    browser.put(titled(stored, "Mine", date === "same" ? version(stored) : date));
    server.before = refuse(503, "Down.");
    const flows = tab(server), { open } = await opened(flows, id);
    assert.deepEqual([open.place, open.shared], ["browser", undefined]);
    const wanted = share ? open.comparison : edit(open, "Mine, edited");
    const offline = await flows.save(open, wanted);
    assert.equal(offline.status, "browser-only");
    server.before = undefined;
    const saved = await flows.save(offline.open, wanted);
    assert.equal(saved.status, "kept-as-copy");
    assert.deepEqual(titles(), [`${share ? "Mine" : "Mine, edited"} (browser copy)`, "Theirs"]);
    assert.deepEqual(server.get(id), stored);
    assert.equal((await flows.save(saved.open, saved.open!.comparison)).status, "shared");
    assert.deepEqual([server.rows.size, server.get(id)], [2, stored]);
  }
});

test("deleting a copy opened offline never deletes a shared one that says something else", async () => {
  const { id } = await shared("Theirs");
  browser.put(titled(server.get(id)!, "Mine"));
  server.before = refuse(503, "Down.");
  const flows = tab(server), { open } = await opened(flows, id);
  server.before = undefined;
  assert.equal((await flows.remove(open)).status, "changed");
  assert.deepEqual(titles(), ["Mine", "Theirs"]);
});

test("an edit this tab made from the shared version keeps its place, until someone changes that version", async () => {
  const { flows, open, id } = await shared();
  const kept = await flows.save(open, edit(open, "Mine"), { onlyBrowser: true });
  const again = (await opened(flows, id)).open;
  assert.deepEqual([again.place, again.comparison.task.title, again.shared], ["browser", "Mine", open.shared]);
  // A category move is a change too, also when the server repeats the date.
  const moved = { ...server.get(id)!, category_id: "work", category_revision: 2 };
  server.put(moved);
  const split = await flows.open(id);
  assert.equal(split.status, "kept-as-copy");
  assert.deepEqual(server.get(id), moved);
  // The page still showing the edit under its old address goes on with the copy.
  const more = await flows.save(kept.open, edit(kept.open!, "Mine, more"));
  assert.equal(more.status, "shared");
  assert.deepEqual([titles(), server.get(id)], [["Draft review", "Mine, more (browser copy)"], moved]);
});

test("an edit after a save that landed unseen follows it, also when the page is opened in between", async () => {
  const flows = tab(server);
  server.after = () => { throw new Error("offline"); };
  const first = await flows.save(null, build(draft("One"))), { id } = first.open!.comparison.task;
  server.after = undefined;
  await flows.save(first.open, edit(first.open!, "Two"), { onlyBrowser: true });
  const { open } = await opened(flows, id);
  assert.deepEqual([open.place, open.comparison.task.title], ["browser", "Two"]);
  assert.equal((await flows.save(open, open.comparison)).status, "shared");
  assert.deepEqual(titles(), ["Two"]);
});

test("a copy that can't get its own id opens where it is, and nothing is replaced", async () => {
  const { id } = await shared("Theirs"), mine = titled(server.get(id)!, "Mine", LATER), flows = tab(server);
  browser.put(mine);
  browser.full = true;
  const result = await opened(flows, id);
  assert.deepEqual([result.open.place, result.open.shared, result.sharedProblem], ["browser", undefined, "Browser storage is full."]);
  const failed = await flows.save(result.open, result.open.comparison);
  assert.deepEqual([failed.status, failed.open], ["not-saved", result.open]);
  assert.equal((await flows.remove(result.open)).status, "changed");
  assert.deepEqual(titles(), ["Mine", "Theirs"]);
  browser.full = false;
  assert.equal((await flows.open(id)).status, "kept-as-copy");
  assert.deepEqual(titles(), ["Mine (browser copy)", "Theirs"]);
});

test("two tabs opening the same address keep one copy, and an edit landing in between is the one that's kept", async () => {
  const { id } = await shared("Theirs"), stored = server.get(id)!;
  browser.put(titled(stored, "Mine", LATER));
  const both = await Promise.all([tab(server).open(id), tab(server).open(id)]);
  assert.deepEqual(both.map(item => item.status).sort(), ["kept-as-copy", "opened"]);
  assert.deepEqual(titles(), ["Mine (browser copy)", "Theirs"]);
  browser.put(titled(stored, "Before", LATER));
  server.after = () => { browser.put(titled(stored, "After", "2031-01-01T00:00:00.000Z")); };
  assert.equal((await tab(server).open(id)).status, "kept-as-copy");
  assert.deepEqual(titles(), ["After (browser copy)", "Mine (browser copy)", "Theirs"]);
});

test("a page left just as its copy gets its own id says so the next time", async () => {
  const { id } = await shared("Theirs"), left = new AbortController();
  browser.put(titled(server.get(id)!, "Mine", LATER));
  const flows = tab(server, { browser: { read: readBrowserCopy, remove: removeBrowserCopy,
    replace: async (...args) => { const result = await replaceBrowserCopy(...args); left.abort(); return result; } } });
  assert.equal((await flows.open(id, { left: left.signal })).status, "left");
  const next = await flows.open(id);
  assert(next.status === "kept-as-copy");
  assert.equal(next.open.comparison.task.title, "Mine (browser copy)");
  assert.equal((await opened(flows, id)).open.comparison.task.title, "Theirs");
  assert.equal(browser.all().length, 1);
});

test("a differing copy in the old list gets its own id too, and leaves the list", async () => {
  const [task, ...others] = JSON.parse(recordedList("legacy")) as SavedComparison[];
  browser.old.set(TASK_STORAGE_KEY, recordedList("legacy"));
  server.put(titled(task, "Theirs"));
  const result = await tab(server).open(task.task.id);
  assert(result.status === "kept-as-copy");
  assert.deepEqual(JSON.parse(browser.old.get(TASK_STORAGE_KEY)!).map((item: SavedComparison) => item.task.id), others.map(item => item.task.id));
  assert.equal(browser.get(result.open.comparison.task.id)?.task.title, `${task.task.title} (browser copy)`);
  assert.equal(server.get(task.task.id)?.task.title, "Theirs");
});

test("opening when the shared one doesn't load or isn't there", async () => {
  const { open, id } = await shared();
  server.before = refuse(503, "Part of this saved comparison is missing from the database.");
  assert.deepEqual(await tab(server).open(id), { status: "not-loaded", reason: "Part of this saved comparison is missing from the database.", oldListDamaged: false });
  const copy = at(open.comparison, "2030-01-01T00:00:00.000Z");
  browser.put(copy);
  const flows = tab(server), result = await opened(flows, id);
  assert.deepEqual([result.sharedProblem, result.open.place, result.open.shared], ["Part of this saved comparison is missing from the database.", "browser", undefined]);
  // Back up: the shared version is looked at before anything replaces it.
  server.before = undefined;
  assert.equal((await flows.save(result.open, edit(result.open, "Mine"))).status, "shared");
  browser.put(copy); server.rows.clear();
  const alone = await opened(tab(server), id);
  assert.deepEqual([alone.sharedProblem, alone.open.place, alone.open.shared], [null, "browser", null]);
  await removeBrowserCopy(id, [version(copy)!]);
  assert.equal((await tab(server).open(id)).status, "not-found");
  browser.blocked = true;
  assert.deepEqual(await tab(server).open(id), { status: "not-loaded", reason: "This browser's copy could not be read.", oldListDamaged: false });
});

test("a copy opened while the server was down doesn't replace a newer shared one", async () => {
  const { open, id } = await shared();
  browser.put(open.comparison);
  server.before = refuse(503, "Down.");
  const flows = tab(server), result = await opened(flows, id);
  server.before = undefined;
  server.put(at({ ...open.comparison, task: { ...open.comparison.task, title: "Theirs" } }, "2029-01-01T00:00:00.000Z"));
  assert.equal((await flows.remove(result.open)).status, "changed");
  assert.equal((await flows.save(result.open, edit(result.open, "Mine"))).status, "kept-as-copy");
  assert.equal(server.get(id)?.task.title, "Theirs");
});

test("a late reply for a comparison the user has left changes nothing", async () => {
  const { id } = await shared();
  browser.put(server.get(id)!);
  const left = new AbortController(), writes = browser.writes;
  server.after = () => { left.abort(); };
  const candidates = () => { throw new Error("asked"); };
  assert.deepEqual(await tab(server).open(id, { left: left.signal, currentCandidates: candidates }), { status: "left", oldListDamaged: false });
  assert.deepEqual([browser.writes, browser.all().length], [writes, 1]);
  const already = await tab(server).open(id, { left: AbortSignal.abort() });
  assert.equal(already.status, "left");
});

test("a pick stays a draft's, saves at once on a shared one, and stays here on a browser one", async () => {
  assert.equal(withPick(draft(), first).pick, first);
  assert.deepEqual([server.requests.length, browser.writes], [0, 0]);
  const { flows, open, id } = await shared(), picked = await flows.setPick(open, first);
  assert.deepEqual([picked.status, server.get(id)?.task.implementor_model_id], ["shared", first]);
  for (const [name, before] of [["refused", refuse(503, "Down.")], ["offline", () => { throw new Error("offline"); }]] as const) {
    server.before = before as () => Response;
    const failed = await flows.setPick(picked.open!, second);
    assert.deepEqual([failed.status, failed.open], ["not-saved", picked.open], name);
    assert.equal(browser.all().length, 0, name);
  }
  server.before = undefined;
  assert.equal((await flows.setPick(picked.open!, "unknown")).status, "not-saved");
  assert.equal((await flows.setPick(picked.open!, null)).open?.comparison.task.implementor_model_id, null);
  server.requests.length = 0;
  const local = (await flows.save(null, build(draft()), { onlyBrowser: true })).open!, here = await flows.setPick(local, first);
  assert.deepEqual([here.status, browser.get(local.comparison.task.id)?.task.implementor_model_id, server.requests.length], ["browser-only", first, 0]);
  browser.full = true;
  assert.deepEqual((await flows.setPick(here.open!, second)).open, here.open);
});

const work = { id: "work", name: "Work" };
test("a category move stamped in the original millisecond cannot point back to itself", async () => {
  const { flows, open, id } = await shared();
  // The category route uses the server clock, which can match the editor's previous timestamp.
  server.after = method => { if (method === "PATCH") server.put(at(server.get(id)!, open.shared!)); };
  const moved = (await flows.setCategory(open, work)).open!;
  assert.equal(flows.follows(open, moved), true);
  assert.equal(flows.follows(moved, moved), false);
  assert.equal((await flows.setPick(moved, first)).status, "shared");
});

test("a category is changed where the comparison is, and an edit or pick that started before keeps it", async () => {
  const { flows, open, id } = await shared(), form = edit(open, "Renamed");
  const [moved, picked] = await Promise.all([flows.setCategory(open, work), flows.setPick(open, first)]);
  assert.deepEqual([moved.status, picked.status, browser.all().length], ["shared", "shared", 0]);
  assert.deepEqual([server.get(id)?.category_id, server.get(id)?.task.implementor_model_id], ["work", first]);
  const saved = await flows.save(open, form);
  assert.equal(saved.status, "shared", "its own earlier change is no clash");
  assert.deepEqual([server.get(id)?.task.title, server.get(id)?.category_id, server.get(id)?.task.implementor_model_id], ["Renamed", "work", first]);
  server.requests.length = 0;
  assert.deepEqual([(await flows.setCategory(saved.open!, work)).status, server.requests.length], ["shared", 0], "already there");

  const local = (await flows.save(null, build(draft()), { onlyBrowser: true })).open!, here = await flows.setCategory(local, work);
  assert.deepEqual([here.status, browser.get(local.comparison.task.id)?.category_id, server.requests.length], ["browser-only", "work", 0]);
  assert.equal((await flows.setCategory(here.open!, null)).open?.comparison.category_id, null);
});

test("moving a comparison someone else edited keeps their edit, and this tab's older form doesn't replace it", async () => {
  const { flows, open, id } = await shared(), other = tab(server);
  await other.save((await opened(other, id)).open, edit(open, "Theirs"));
  const moved = await flows.setCategory(open, work);
  assert.deepEqual([moved.status, moved.open?.comparison.task.title, server.get(id)?.category_id], ["shared", "Theirs", "work"]);
  assert.equal((await flows.save(open, edit(open, "Mine"))).status, "kept-as-copy");
  assert.equal(server.get(id)?.task.title, "Theirs");
});

test("a move that brings back someone else's title cannot advance a parked edit", async t => {
  const { open, id } = await shared();
  t.mock.method(globalThis, "fetch", server.fetch);
  const draft = { ...draftOf(open.comparison), request: "A different job" };
  sessions.set(id, { form: 1, given: open, draft, fields: {}, order: { sort: "score", full: false } });
  try {
    const picked = (await pageFlows.setPick(open, first)).open!;
    carry(picked);
    assert.equal(sessions.get(id)?.draft.pick, first);
    await tab(server).save(picked, edit(picked, "Theirs"));
    carry((await pageFlows.setCategory(picked, work)).open!);
    const parked = sessions.get(id)!;
    assert.equal((await pageFlows.save(parked.given, build(parked.draft))).status, "kept-as-copy");
    assert.equal(server.get(id)?.task.title, "Theirs");
  } finally { sessions.delete(id); }
});

test("a category that couldn't be saved is never shown as saved, and a lost yes is found", async () => {
  const { flows, open, id } = await shared();
  server.before = refuse(503, "Down.");
  const failed = await flows.setCategory(open, work);
  assert.deepEqual([failed.status, failed.open, browser.all().length], ["not-saved", open, 0]);
  server.before = undefined;
  server.after = method => { if (method === "PATCH") throw new Error("offline"); };
  assert.equal((await flows.setCategory(open, work)).status, "shared");
  server.after = undefined;
  // It landed but nothing could be read back: the next try finds it, and moves nothing twice.
  const next = (await opened(tab(server), id)).open, late = tab(server);
  server.before = method => method === "GET" ? refuse(503, "Down.")() : undefined;
  assert.equal((await late.setCategory(next, null)).status, "not-saved");
  server.before = undefined;
  assert.equal((await late.setCategory(next, null)).status, "shared");
  assert.equal(server.get(id)?.category_revision, 3);
  // Moved by someone else first.
  const seen = (await opened(late, id)).open;
  await tab(server).setCategory(seen, work);
  assert.equal((await tab(server).setCategory(seen, { id: "home", name: "Home" })).status, "not-saved");
  assert.equal(server.get(id)?.category_id, "work");
  // Deleted elsewhere: kept here, marked.
  const last = (await opened(late, id)).open;
  await tab(server).remove(last);
  const gone = await late.setCategory(last, null);
  assert.deepEqual([gone.status, !!browser.get(id)?.shared_deleted_at], ["deleted-elsewhere", true]);
});

test("deleting: only the version shown, the shared one first, and again without harm", async () => {
  const { flows, open, id } = await shared();
  browser.put(at(open.comparison, "2026-01-01T00:00:00.000Z"));
  assert.equal((await flows.remove(open)).status, "deleted");
  assert.deepEqual([server.get(id), browser.get(id), server.requests.map(item => item.method)], [undefined, undefined, ["DELETE"]]);
  assert.equal((await flows.remove(open)).status, "deleted");
  assert.equal((await flows.open(id)).status, "not-found");
});

test("deleting a version that changed elsewhere deletes nothing", async () => {
  const { flows, open, id } = await shared(), other = tab(server);
  await other.setPick((await opened(other, id)).open, first);
  assert.equal((await flows.remove(open)).status, "changed");
  assert(server.get(id));
  // A newer copy from another tab of this browser.
  const now = (await opened(other, id)).open;
  browser.put(titled(at(now.comparison, "2030-01-01T00:00:00.000Z"), "Newer"));
  assert.equal((await other.remove(now)).status, "edited-here");
  assert(server.get(id) && browser.get(id));
});

test("an edit in this browser that wasn't shown stops the delete, whatever its date, and opens after a reload", async () => {
  for (const date of ["2020-01-01T00:00:00.000Z", "same", "2035-01-01T00:00:00.000Z"]) for (const place of ["database", "old list"]) {
    browser = installBrowser(); server = fakeServer();
    const { flows, open, id } = await shared("Theirs"), unseen = titled(at(open.comparison, date === "same" ? version(open.comparison)! : date), "Unseen");
    if (place === "database") browser.put(unseen); else browser.old.set(TASK_STORAGE_KEY, JSON.stringify([unseen]));
    for (let press = 0; press < 2; press += 1) assert.equal((await flows.remove(open)).status, "edited-here", `${date}, ${place}`);
    assert.deepEqual([server.count("DELETE"), server.get(id)?.task.title], [0, "Theirs"]);
    const again = tab(server), found = await again.open(id);
    assert(found.status === "kept-as-copy");
    assert.equal(found.open.comparison.task.title, "Unseen (browser copy)");
    // With that edit under its own id, the shared one can go.
    assert.deepEqual(await again.remove((await opened(again, id)).open), { status: "deleted", left: null });
    assert.deepEqual([server.get(id), browser.all().map(item => item.task.title)], [undefined, ["Unseen (browser copy)"]]);
  }
});

test("an edit saved in another tab during the delete stays, is reported, and no repeat removes it", async () => {
  for (const lost of [false, true]) {
    browser = installBrowser(); server = fakeServer();
    const { flows, open, id } = await shared("Theirs"), other = tab(server), theirs = (await opened(other, id)).open;
    server.after = async method => {
      if (method !== "DELETE") return;
      server.after = undefined;
      assert.equal((await other.save(theirs, edit(theirs, "Meanwhile"), { onlyBrowser: true })).status, "browser-only");
      if (lost) throw new Error("offline");
    };
    const done = await flows.remove(open);
    assert(done.status === "deleted" && done.left && done.left !== "unread");
    assert.deepEqual([done.left.comparison.task.title, done.left.place, done.left.shared, !!done.left.comparison.shared_deleted_at], ["Meanwhile", "browser", null, true]);
    // The same question confirmed again, here, in another tab and after a reload.
    for (const again of [flows, tab(server), tab(server)]) {
      const repeat = await again.remove(open);
      assert(repeat.status === "deleted" && repeat.left && repeat.left !== "unread");
      assert.equal(repeat.left.comparison.task.title, "Meanwhile");
    }
    const found = await opened(tab(server), id);
    assert.deepEqual([found.open.comparison.task.title, !!found.open.comparison.shared_deleted_at], ["Meanwhile", true]);
    assert.equal(server.get(id), undefined);
    // Its own delete is about that edit, and takes it.
    assert.deepEqual(await flows.remove(found.open), { status: "deleted", left: null });
    assert.deepEqual(browser.all(), []);
  }
});

test("a repeated delete that can't ask the server claims nothing and removes nothing", async () => {
  const { flows, open, id } = await shared("Theirs");
  browser.put(titled(at(open.comparison, "2020-01-01T00:00:00.000Z"), "Unseen"));
  server.before = refuse(503, "Down.");
  const result = await flows.remove(open);
  assert.deepEqual([result.status, "reason" in result && result.reason], ["not-deleted", "Down."]);
  assert.deepEqual([server.get(id)?.task.title, browser.get(id)?.task.title], ["Theirs", "Unseen"]);
});

test("deleting a browser-only comparison another tab edited keeps that edit, also when it lands at the last moment", async () => {
  for (const late of [false, true]) {
    browser = installBrowser(); server = fakeServer();
    const start = build(draft("Here")), { id } = start.task, other = tab(server);
    const newer = titled(at(start, "2035-01-01T00:00:00.000Z"), "Newer");
    const flows = tab(server, { browser: { read: readBrowserCopy, replace: replaceBrowserCopy, remove: async (...args) => { if (late) browser.put(newer); return removeBrowserCopy(...args); } } });
    const here = (await flows.save(null, start, { onlyBrowser: true })).open!;
    if (!late) browser.put(newer);
    server.requests.length = 0;
    assert.equal((await flows.remove(here)).status, "edited-here");
    assert.equal(server.requests.length, 0);
    const { open } = await opened(other, id);
    assert.deepEqual([open.comparison.task.title, open.comparison.shared_deleted_at], ["Newer", undefined], "it was never shared, so nothing says it was deleted for everyone");
  }
});

test("after a delete, an older copy in the old list and one that can't be read stay and are reported", async () => {
  const { flows, open, id } = await shared("Theirs");
  const kept = (await flows.save(open, edit(open, "Mine"), { onlyBrowser: true })).open!;
  browser.old.set(TASK_STORAGE_KEY, JSON.stringify([titled(at(open.comparison, "2020-01-01T00:00:00.000Z"), "Older list")]));
  const done = await flows.remove(kept);
  assert(done.status === "deleted" && done.left && done.left !== "unread");
  assert.equal((await opened(tab(server), id)).open.comparison.task.title, "Older list");

  const next = await shared("Next"), broken = { task: { id: next.id, title: "Broken" } };
  browser.put(broken);
  for (let press = 0; press < 2; press += 1) assert.deepEqual(await next.flows.remove(next.open), { status: "deleted", left: "unread" });
  assert.deepEqual([server.get(next.id), browser.get(next.id)], [undefined, broken]);
});

test("when the browser copy can't be removed the shared one is gone, and a retry only touches the copy shown", async () => {
  const { open, id } = await shared("Theirs");
  let blocked = true;
  const flows = tab(server, { browser: { read: readBrowserCopy, replace: replaceBrowserCopy, remove: async (...args) => { if (blocked) throw new Error("Blocked."); return removeBrowserCopy(...args); } } });
  const kept = (await flows.save((await opened(flows, id)).open, edit(open, "Mine"), { onlyBrowser: true })).open!, failed = await flows.remove(kept);
  assert(failed.status === "not-deleted");
  assert.deepEqual([failed.open.shared, !!failed.open.comparison.shared_deleted_at, server.get(id)], [null, true, undefined]);
  blocked = false;
  // Another tab edits the copy before the retry.
  const mine = browser.get(id)!;
  browser.put(titled(at(mine, "2035-01-01T00:00:00.000Z"), "Later"));
  const retry = await flows.remove(failed.open);
  assert(retry.status === "deleted" && retry.left && retry.left !== "unread");
  assert.equal(browser.get(id)?.task.title, "Later");
  browser.put(mine);
  assert.deepEqual(await flows.remove(failed.open), { status: "deleted", left: null });
  assert.equal(server.count("DELETE"), 1);
});

test("an edit another tab removes, or edits again, while it is being marked is neither brought back nor replaced", async () => {
  for (const then of ["removed", "edited"]) {
    browser = installBrowser(); server = fakeServer();
    const { open, id } = await shared("Theirs"), unseen = titled(at(open.comparison, "2035-01-01T00:00:00.000Z"), "Unseen");
    server.after = method => { if (method === "DELETE") browser.put(unseen); };
    let once = true;
    const flows = tab(server, { browser: { read: readBrowserCopy, remove: removeBrowserCopy, replace: async (...args) => {
      if (once) { once = false; if (then === "removed") await removeBrowserCopy(id, [version(unseen)!]); else browser.put(titled(at(unseen, "2036-01-01T00:00:00.000Z"), "Again")); }
      return replaceBrowserCopy(...args);
    } } });
    const done = await flows.remove(open);
    assert(done.status === "deleted" && done.left !== "unread");
    assert.deepEqual([done.left?.comparison.task.title, browser.get(id)?.task.title], then === "removed" ? [undefined, undefined] : ["Again", "Again"]);
  }
});

test("a delete that fails keeps both, and one whose answer is lost is checked", async () => {
  const { flows, open, id } = await shared();
  server.before = refuse(503, "Down.");
  const failed = await flows.remove(open);
  assert.deepEqual([failed.status, "reason" in failed && failed.reason], ["not-deleted", "Down."]);
  assert(server.get(id));
  server.before = undefined;
  server.after = method => { if (method === "DELETE") throw new Error("offline"); };
  assert.equal((await flows.remove(open)).status, "deleted");
});

test("a delete right after sharing in the same tab sends one", async () => {
  const flows = tab(server), local = (await flows.save(null, build(draft()), { onlyBrowser: true })).open!;
  const { open } = await flows.save(local, build(draftOf(local.comparison)));
  server.requests.length = 0;
  assert.equal((await flows.remove(open!)).status, "deleted");
  assert.deepEqual([server.count("DELETE"), server.get(open!.comparison.task.id)], [1, undefined]);
});

test("a delete after a save that landed unseen deletes the shared one too", async () => {
  const flows = tab(server);
  server.after = () => { throw new Error("offline"); };
  const saved = await flows.save(null, build(draft())), { id } = saved.open!.comparison.task;
  assert.equal(saved.status, "browser-only");
  server.after = undefined;
  assert.equal((await flows.remove(saved.open!)).status, "deleted");
  assert.deepEqual([server.get(id), browser.all().length], [undefined, 0]);
});

test("a copy in the old list opens, is shared and leaves the list, and the others stay", async () => {
  browser.old.set(TASK_STORAGE_KEY, recordedList("legacy"));
  const [task, ...others] = JSON.parse(recordedList("legacy")) as SavedComparison[], flows = tab(server);
  const { open } = await opened(flows, task.task.id);
  assert.equal(open.comparison.task.title, task.task.title);
  assert.equal((await flows.setPick(open, first)).status, "browser-only");
  assert.deepEqual(JSON.parse(browser.old.get(TASK_STORAGE_KEY)!).map((item: SavedComparison) => item.task.id), others.map(item => item.task.id));
  const current = (await opened(flows, task.task.id)).open;
  assert.equal((await flows.save(current, build(draftOf(current.comparison)))).status, "shared");
  assert.equal(browser.all().length, 0);
});

test("beside a damaged old list a good copy opens, is shared and cleaned up, and the list is reported once and left alone", async () => {
  const damaged = recordedList("damaged"), { backup } = recording("browser"), flows = tab(server);
  browser.old.set(TASK_STORAGE_KEY, damaged);
  browser.put(backup);
  const result = await opened(flows, backup.task.id);
  assert.equal(result.oldListDamaged, true);
  assert.equal((await flows.open(backup.task.id)).oldListDamaged, false);
  const saved = await flows.save(result.open, build(draftOf(result.open.comparison)));
  assert.deepEqual([saved.status, saved.open?.inBrowser, browser.all().length], ["shared", null, 0]);
  assert.equal((await flows.remove(saved.open!)).status, "deleted");
  assert.equal(browser.old.get(TASK_STORAGE_KEY), damaged);
});

test("an old copy without costs or identity keys gets both when it opens, and only then", async () => {
  const { backup } = recording("browser"), { id } = backup.task;
  const bare = { ...backup, candidates: backup.candidates.map(({ identity_key: _key, intelligence_index_cost: _cost, ...item }) => item) };
  browser.put(bare);
  const failed = await tab(server).open(id, { currentCandidates: () => Promise.reject(new Error("offline")) });
  assert(failed.status === "opened");
  assert.deepEqual([failed.open.comparison.candidates, browser.get(id)], [bare.candidates, bare], "no cost is written as missing when it isn't known");
  const result = await tab(server).open(id, { currentCandidates: async () => recorded.candidates });
  assert(result.status === "opened");
  assert.deepEqual(result.open.comparison.candidates.map(item => [item.identity_key, item.intelligence_index_cost]), backup.candidates.map(item => [item.identity_key, item.intelligence_index_cost]));
  assert.deepEqual(browser.get(id)?.candidates.length, 3);
  assert(browser.get(id)?.candidates.every(item => item.identity_key));
});

test("a copy that can't be read is never written over", async () => {
  const wanted = build(draft()), { id } = wanted.task, broken = { task: { id, updated_at: "2026-01-01T00:00:00.000Z" } };
  browser.put(broken);
  assert.equal((await tab(server).open(id)).status, "not-loaded");
  assert.equal(await replaceBrowserCopy(wanted, null), "changed");
  // One broken copy doesn't stop the others.
  assert.equal((await tab(server).save(null, build(draft()), { onlyBrowser: true })).status, "browser-only");
  assert.deepEqual(browser.get(id), broken);
});

// ---- 3.F2: another tab's edit is under the id when this tab saves for everyone.
const hide = (id: string, title = "Hidden", date = "2026-01-01T00:00:00.000Z") => { const copy = titled(server.get(id)!, title, date); browser.put(copy); return copy; };
const shareAll = () => createSavedSharing({ api: { ...createComparisonApi({ fetch: server.fetch }), categories: async () => [],
  list: async () => [...server.rows.values()].filter(row => server.get(row.task.id)).map(row => summarizeComparison(row.comparison)) } }).share();
/** What a fresh tab ends with after opening the comparison and sharing everything, twice. */
async function settled(id: string) {
  for (let again = 0; again < 2; again += 1) { await tab(server).open(id); await tab(server).open(id); await shareAll(); }
  assert.deepEqual(browser.all(), []);
  return [...server.rows.keys()].map(key => server.get(key)?.task.title).sort();
}

test("a tab closed after its save landed leaves each edit once, opened or shared first", async () => {
  for (const shareFirst of [false, true]) {
    browser = installBrowser(); server = fakeServer();
    const { flows, open, id } = await shared();
    hide(id);
    const landed = new Promise<void>(resolve => { server.after = method => { if (method === "POST") { server.after = undefined; resolve(); return never(); } }; });
    closedTabs.push(flows.save(open, edit(open, "Mine")));
    await landed;
    assert.deepEqual([server.get(id)?.task.title, browser.get(id)?.task.title], ["Mine", "Mine"], "what was sent is under its own id");
    if (shareFirst) await shareAll();
    assert.deepEqual(await settled(id), ["Hidden (browser copy)", "Mine"]);
  }
});

test("beside another tab's edit, a lost reply or a failed clean-up and a retry leave each edit once", async () => {
  for (const lost of ["reply", "reply and read", "clean-up"]) {
    browser = installBrowser(); server = fakeServer();
    const { open, id } = await shared();
    hide(id);
    const flows = tab(server, { browser: { read: readBrowserCopy, replace: replaceBrowserCopy, remove: lost === "clean-up" ? async () => { throw new Error("Blocked."); } : removeBrowserCopy } });
    if (lost !== "clean-up") server.after = method => { if (method === "POST") { if (lost === "reply and read") server.before = refuse(503, "Down."); throw new Error("Lost"); } };
    const mine = await flows.save(open, edit(open, "Mine"));
    assert.equal(mine.status, lost === "reply and read" ? "browser-only" : "shared", lost);
    server.after = server.before = undefined;
    const retried = await flows.save(mine.open, edit(mine.open!, "Mine, again"));
    assert.equal(retried.status, "shared", lost);
    assert.deepEqual(await settled(id), ["Hidden (browser copy)", "Mine, again"], lost);
  }
});

test("a refused save beside another tab's edit keeps both, and the retry adds nothing", async () => {
  const { flows, open, id } = await shared();
  hide(id);
  server.before = refuse(503, "Down.");
  const kept = await flows.save(open, edit(open, "Mine"));
  assert.deepEqual([kept.status, kept.reason, kept.open?.comparison.task.id], ["browser-only", "Down.", id]);
  assert.deepEqual(titles(), ["Draft review", "Hidden (browser copy)", "Mine"]);
  server.before = undefined;
  assert.equal((await flows.save(kept.open, edit(kept.open!, "Mine"))).status, "shared");
  assert.deepEqual(await settled(id), ["Hidden (browser copy)", "Mine"]);
});

test("after saving beside another tab's edit, the next visit tells about that edit once", async () => {
  const { flows, open, id } = await shared();
  hide(id);
  await flows.save(open, edit(open, "Mine"));
  const told = await flows.open(id);
  assert(told.status === "kept-as-copy");
  assert.equal(told.open.comparison.task.title, "Hidden (browser copy)");
  assert.equal((await opened(flows, id)).open.comparison.task.title, "Mine");
});

test("an edit under the id that says what is being saved, or what was loaded, isn't kept a second time", async () => {
  for (const title of ["Mine", "Draft review"]) {
    browser = installBrowser(); server = fakeServer();
    const { flows, open, id } = await shared();
    hide(id, title);
    assert.equal((await flows.save(open, edit(open, "Mine"))).status, "shared");
    assert.deepEqual(await settled(id), ["Mine"]);
  }
});

test("two tabs saving different edits at once, either closing at any point, keep each edit once", async () => {
  // Who gets to the server first, and who is closed right after its request landed or was refused.
  for (const winner of [0, 1]) for (const closed of [[], [0], [1], [0, 1]]) {
    browser = installBrowser(); server = fakeServer();
    const { open, id } = await shared(), names = ["A", "B"], label = `${names[winner]} first, closed ${closed.map(index => names[index])}`;
    const gates = names.map(() => { let go = () => {}; const wait = new Promise<void>(resolve => { go = resolve; }); return { wait, go }; });
    const asked = names.map(() => { let go = () => {}; const wait = new Promise<void>(resolve => { go = resolve; }); return { wait, go }; });
    const done = names.map(() => { let go = () => {}; const wait = new Promise<void>(resolve => { go = resolve; }); return { wait, go }; });
    const saves: Promise<unknown>[] = [];
    for (const [index, title] of names.entries()) {
      const fetch: typeof server.fetch = async (path, init) => {
        if (init.method !== "POST") return server.fetch(path, init);
        asked[index].go(); await gates[index].wait;
        const answer = await server.fetch(path, init);
        done[index].go();
        return closed.includes(index) ? never() : answer;
      };
      const flows = createComparisonFlows({ api: createComparisonApi({ fetch, limitMs: 5000 }), now: () => Date.parse("2030-01-01T00:00:00.000Z") });
      const save = flows.save(open, edit(open, title));
      (closed.includes(index) ? closedTabs : saves).push(save);
      await asked[index].wait;
    }
    for (const index of [winner, 1 - winner]) { gates[index].go(); await done[index].wait; if (!closed.includes(index)) await saves[closed.length ? 0 : index]; }
    await Promise.all(saves);
    assert.deepEqual(await settled(id), [names[winner], `${names[1 - winner]} (browser copy)`].sort(), label);
  }
});

test("a tab whose edit was moved away goes on from it, and the version before it doesn't stay behind", async () => {
  for (const onlyBrowser of [false, true]) {
    browser = installBrowser(); server = fakeServer();
    const { flows, open, id } = await shared(), other = tab(server), theirs = (await opened(other, id)).open;
    const hidden = await other.save(theirs, edit(theirs, "Hidden"), { onlyBrowser: true });
    await flows.save(open, edit(open, "Mine"));
    await other.save(hidden.open, edit(hidden.open!, "Hidden, more"), { onlyBrowser });
    assert.deepEqual(await settled(id), ["Hidden, more (browser copy)", "Mine"], String(onlyBrowser));
  }
});

test("another edit already moved in the same millisecond, one in the old list, and a very long id all keep their text", async () => {
  const { flows, open, id } = await shared();
  hide(id, "One");
  const mine = await flows.save(open, edit(open, "Mine"));
  hide(id, "Two");
  const next = await flows.save(mine.open, edit(mine.open!, "Mine, more"));
  const old = titled(server.get(id)!, "Old", "2035-01-01T00:00:00.000Z");
  browser.old.set(TASK_STORAGE_KEY, JSON.stringify([old]));
  assert.equal((await flows.save(next.open, edit(next.open!, "Mine, last"))).status, "shared");
  assert.equal(browser.old.get(TASK_STORAGE_KEY), undefined);
  assert.deepEqual(await settled(id), ["Mine, last", "Old (browser copy)", "One (browser copy)", "Two (browser copy)"]);
  const long = build(draft("Long")), start = { ...long, task: { ...long.task, id: "x".repeat(128) } };
  const saved = (await flows.save(null, start)).open!;
  hide(start.task.id);
  await flows.save(saved, edit(saved, "Long, more"));
  assert.deepEqual(browser.all().map(item => [item.task.title, isSavedId(item.task.id)]), [["Hidden (browser copy)", true]]);
});

test("beside a copy that can't be read, a tab closed after its save landed leaves the edit once", async () => {
  const { flows, open, id } = await shared(), broken = { task: { id, updated_at: "2026-01-01T00:00:00.000Z" } };
  for (const shareFirst of [false, true]) {
    browser.put(broken);
    const from = (shareFirst ? await tab(server).open(id) : { open }) as { open: OpenComparison };
    const landed = new Promise<void>(resolve => { server.after = method => { if (method === "POST") { server.after = undefined; resolve(); return never(); } }; });
    closedTabs.push((shareFirst ? tab(server) : flows).save(from.open, edit(from.open, `Mine ${shareFirst}`)));
    await landed;
    assert.equal(browser.all().length, 2);
    if (shareFirst) await shareAll(); else await tab(server).open(id);
    assert.deepEqual(browser.all(), [broken]);
    assert.deepEqual([...server.rows.values()].map(row => row.task.title), [`Mine ${shareFirst}`]);
  }
});

test("two tabs saving the very same edit store it once", async () => {
  const { open, id } = await shared();
  const results = await Promise.all([1, 2].map(() => tab(server).save(open, edit(open, "Same"))));
  assert.deepEqual(results.map(item => item.status), ["shared", "shared"]);
  assert.deepEqual(results.map(item => item.open?.shared), [version(server.get(id)), version(server.get(id))]);
  assert.deepEqual(await settled(id), ["Same"]);
});

test("an edit of a moved copy stays when the save it was moved for ends", async () => {
  const { flows, open, id } = await shared(), other = tab(server), theirs = (await opened(other, id)).open;
  const hidden = await other.save(theirs, edit(theirs, "Hidden"), { onlyBrowser: true });
  await flows.save(open, edit(open, "Mine"));
  const [moved] = browser.all(), third = tab(server), found = (await opened(third, moved.task.id)).open;
  await third.save(found, edit(found, "Hidden, edited"), { onlyBrowser: true });
  await other.save(hidden.open, edit(hidden.open!, "Hidden, more"), { onlyBrowser: true });
  assert.deepEqual(await settled(id), ["Hidden, edited", "Hidden, more (browser copy)", "Mine"]);
});

test("deleting a browser comparison deletes it where another tab moved it too", async () => {
  const one = tab(server), two = tab(server), start = build(draft("Here")), { id } = start.task;
  const here = (await one.save(null, start, { onlyBrowser: true })).open!, theirs = (await opened(two, id)).open;
  const hidden = (await two.save(theirs, edit(theirs, "Hidden"), { onlyBrowser: true })).open!;
  await one.save(here, edit(here, "Mine"));
  assert.deepEqual(titles(), ["Hidden (browser copy)", "Mine"]);
  assert.equal((await two.remove(hidden)).status, "deleted");
  assert.deepEqual(titles(), ["Mine"]);
});

/** Everyone's categories, one per name as in the real route. `hold` keeps the next answer to a method back until it's released. */
function categoryServer(...names: string[]) {
  const make = (name: string) => ({ id: `id-${name.toLowerCase()}`, name, normalized_name: name.toLowerCase(), created_at: "2026-12-22T00:00:00.000Z", updated_at: "2026-12-22T00:00:00.000Z" });
  const list = names.map(make), held = new Map<string, Promise<void>>(), reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const state = { list, posts: 0, lost: false,
    hold(method: string) { let release!: () => void; held.set(method, new Promise(resolve => { release = resolve; })); return release; },
    async fetch(path: string, init: RequestInit): Promise<Response> {
      if (!path.endsWith("/categories")) return server.fetch(path, init);
      const wait = held.get(init.method!);
      held.delete(init.method!);
      await wait;
      if (init.method === "GET") return state.lost ? reply(503, { error: "Down." }) : reply(200, list);
      state.posts += 1;
      const made = make(JSON.parse(String(init.body)).name.trim());
      if (list.some(c => c.normalized_name === made.normalized_name)) return reply(409, { error: "A category with this name already exists." });
      list.push(made);
      if (state.lost) throw new Error("offline");
      return reply(201, made);
    } };
  return state;
}
const soon = () => new Promise(resolve => setTimeout(resolve, 20));
/** A comparison with a category, only in this browser. */
async function browserOnly(flows: ReturnType<typeof tab>, title = "Only here") {
  const kept = await flows.save(null, build(draft(title, { category: { id: "id-work", name: "Work" } })), { onlyBrowser: true });
  assert.equal(kept.status, "browser-only");
  return { open: kept.open!, id: kept.open!.comparison.task.id };
}

test("shared, then deleted while the category list is late: nothing is published, also after a reload", async t => {
  const categories = categoryServer("Work");
  t.mock.method(globalThis, "fetch", categories.fetch);
  const { open, id } = await browserOnly(pageFlows), release = categories.hold("GET");
  const sharing = share(open), deleting = pageFlows.remove(open);
  await soon();
  assert.equal(server.requests.length, 0);
  release();
  assert.deepEqual([(await sharing).result.status, (await deleting).status], ["shared", "deleted"]);
  assert.deepEqual(server.requests.map(item => item.method), ["POST", "DELETE"]);
  assert.deepEqual([server.get(id), browser.all().length, (await tab(server).open(id)).status], [undefined, 0, "not-found"]);
  // Pressed on a page that still shows it: it doesn't come back.
  assert.equal((await share(open)).result.status, "not-saved");
  assert.deepEqual([server.get(id), browser.all().length], [undefined, 0]);
});

test("deleted or shared in another tab while the category list is late: neither brought back nor doubled", async t => {
  const categories = categoryServer("Work"), other = tab(server);
  t.mock.method(globalThis, "fetch", categories.fetch);
  const gone = await browserOnly(pageFlows);
  let release = categories.hold("GET"), sharing = share(gone.open);
  await soon();
  assert.equal((await other.remove((await opened(other, gone.id)).open)).status, "deleted");
  release();
  assert.equal((await sharing).result.status, "not-saved");
  assert.deepEqual([server.get(gone.id), browser.all().length], [undefined, 0]);
  const both = await browserOnly(pageFlows);
  release = categories.hold("GET");
  sharing = share(both.open);
  await soon();
  const { open } = await opened(other, both.id);
  assert.equal((await other.save(open, open.comparison)).status, "shared");
  release();
  assert.equal((await sharing).result.status, "shared");
  assert.deepEqual([server.rows.size, browser.all().length], [1, 0]);
});

test("sharing twice while the category list is late sends it once, and a category that is gone is reported", async t => {
  const categories = categoryServer();
  t.mock.method(globalThis, "fetch", categories.fetch);
  const { open, id } = await browserOnly(pageFlows), release = categories.hold("GET"), presses = [share(open), share(open)];
  await soon();
  release();
  assert.deepEqual((await Promise.all(presses)).map(({ result, categoryDropped }) => [result.status, categoryDropped]), [["shared", true], ["shared", true]]);
  assert.deepEqual([server.count("POST"), server.get(id)?.category_id], [1, null]);
});

/** What the save sheet does with a new category. */
const adding = (name: string) => async (wanted: SavedComparison) => {
  const made = await findOrCreateCategory(name, [], pageApi);
  return { ...wanted, category_id: made.id, category_name: made.name };
};

test("an edit saved with a new category, then deleted before that is made: nothing is published", async t => {
  const categories = categoryServer("Work");
  t.mock.method(globalThis, "fetch", categories.fetch);
  const { open, id } = await browserOnly(pageFlows), release = categories.hold("POST");
  const saving = pageFlows.save(open, edit(open, "Edited"), { prepare: adding("Reports") }), deleting = pageFlows.remove(open);
  await soon();
  assert.equal(server.requests.length, 0);
  release();
  assert.deepEqual([(await saving).status, (await deleting).status], ["shared", "deleted"]);
  assert.deepEqual([server.get(id), browser.all().length, (await tab(server).open(id)).status], [undefined, 0, "not-found"]);
});

test("a retry after a lost answer, a failed save or a second press never makes a second category or comparison", async t => {
  const categories = categoryServer();
  t.mock.method(globalThis, "fetch", categories.fetch);
  const wanted = build(draft("With a new one")), { id } = wanted.task, save = () => pageFlows.save(null, wanted, { prepare: adding("Reports") });
  // It was made, but neither that answer nor the list comes back. Nothing is saved, here or for everyone.
  categories.lost = true;
  await assert.rejects(save(), /could not be reached/);
  assert.deepEqual([categories.list.length, server.rows.size, browser.all().length], [1, 0, 0]);
  categories.lost = false;
  // The category is found, and then the save fails.
  server.before = refuse(503, "Down.");
  assert.equal((await save()).status, "browser-only");
  server.before = undefined;
  // Pressed in the sheet and again after leaving and coming back, before the first one has its answer.
  const release = categories.hold("POST"), presses = [save(), save()];
  await soon();
  release();
  assert.deepEqual((await Promise.all(presses)).map(result => result.status), ["shared", "shared"]);
  assert.deepEqual([categories.list.length, server.rows.size, server.get(id)?.category_id, browser.all().length], [1, 1, "id-reports", 0]);
});
