// The comparison flows against the real routes, a Firestore emulator and real browser storage. Skipped without the runner:
//   npm run site -- --run "node --import tsx --test tests/comparison-emulator.test.ts"
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { build as bundle } from "esbuild";
import type { Browser, BrowserContext, Page } from "playwright";
import { TASK_STORAGE_KEY, type SavedComparison } from "../src/lib/suitability-storage";
import { build, draft, recorded, recordedList } from "./comparison-helpers";

const site = process.env.BASE_URL, skip = !process.env.FIRESTORE_EMULATOR_HOST || !site ? "needs the runner's emulator" : false;
const [first] = recorded.candidates.map(item => item.model_id);
let browser: Browser, blocked: string[], script: string;

before(async () => {
  if (skip) return;
  const { default: localHost } = await import("../scripts/local-host.cjs");
  localHost.assertLocalEmulator(process.env);
  ({ browser, blocked } = await (await import("../scripts/browser.mjs")).openBrowser() as { browser: Browser; blocked: string[] });
  const built = await bundle({ stdin: { contents: `export * from "./src/lib/comparison-flows"; export * from "./src/lib/comparison-draft"; export { createComparisonApi } from "./src/lib/comparison-api";
    export { createSavedSharing } from "./src/lib/saved-sharing"; export { readBrowserCopies, readBrowserCopy, replaceBrowserCopy } from "./src/lib/browser-suitability-tasks";`, resolveDir: process.cwd(), loader: "ts" },
    bundle: true, write: false, format: "iife", globalName: "atlas", platform: "browser", target: "es2022" });
  script = `${built.outputFiles[0].text}; window.atlas = atlas; window.flows = atlas.createComparisonFlows();`;
});
after(async () => { await browser?.close(); });

const documents = async () => (await import("../src/lib/admin")).adminDb().collection("sharedSuitabilityTasks");
const post = (body: unknown) => fetch(`${site}/api/suitability/tasks`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const read = (id: string) => fetch(`${site}/api/suitability/tasks?taskId=${id}`);
async function open(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${site}/robots.txt`);
  await page.evaluate(script);
  return page;
}
async function reload(page: Page) { await page.reload(); await page.evaluate(script); }
/** Runs in the page, where `flows` are its own and `window.open_` is what it has open. */
const run = <T>(page: Page, code: string, argument?: unknown): Promise<T> => page.evaluate(`(async argument => { ${code} })(${JSON.stringify(argument) ?? "undefined"})`);
const load = (page: Page, id: string) => run<{ status: string; title?: string; place?: string; damaged: boolean; reason?: string; problem?: string | null }>(page,
  `const r = await flows.open(argument); window.current = r.open; return { status: r.status, title: r.open?.comparison.task.title, place: r.open?.place, damaged: r.oldListDamaged, reason: r.reason, problem: r.sharedProblem };`, id);
const rename = (page: Page, title: string, onlyBrowser = false) => run<{ status: string; id: string }>(page,
  `const next = structuredClone(window.current.comparison); next.task.title = argument.title; const r = await flows.save(window.current, next, { onlyBrowser: argument.onlyBrowser }); window.current = r.open; return { status: r.status, id: r.open?.comparison.task.id };`, { title, onlyBrowser });
const pick = (page: Page, model: string) => run<{ status: string }>(page, `const r = await flows.setPick(window.current, argument); window.current = r.open; return { status: r.status };`, model);
const create = (page: Page, comparison: SavedComparison, onlyBrowser = false) => run<{ status: string }>(page,
  `const r = await flows.save(null, argument.comparison, { onlyBrowser: argument.onlyBrowser }); window.current = r.open; return { status: r.status };`, { comparison, onlyBrowser });

test("the save route checks the version it is given, stores nothing extra, and without one behaves as before", { skip }, async () => {
  const comparison = build(draft("Route")), { id, updated_at } = comparison.task, ref = (await documents()).doc(id);
  assert.equal((await post({ ...comparison, expected_updated_at: updated_at })).status, 409, "a version of something that isn't there");
  assert.equal((await post({ ...comparison, expected_updated_at: null })).status, 200);
  assert.equal((await post({ ...comparison, expected_updated_at: 7 })).status, 400);
  const next = { ...comparison, category_revision: 1, task: { ...comparison.task, title: "Next", updated_at: "2030-01-01T00:00:00.000Z" } };
  for (const expected_updated_at of [null, "2000-01-01T00:00:00.000Z", ""]) assert.equal((await post({ ...next, expected_updated_at })).status, 409);
  assert.equal((await ref.get()).get("task.title"), "Route");
  assert.equal((await ref.collection("versions").listDocuments()).length, 1, "a refused save leaves no version behind");
  assert.equal((await post({ ...next, expected_updated_at: updated_at })).status, 200);
  assert.equal((await post({ ...next, task: { ...next.task, title: "Unchecked" } })).status, 200);
  const stored = (await ref.get()).data()!;
  assert.equal(stored.task.title, "Unchecked");
  assert(!("expected_updated_at" in stored));
});

test("two saves of one version at the same moment: one is stored", { skip }, async () => {
  const comparison = build(draft("Race")), { id, updated_at } = comparison.task;
  await post({ ...comparison, expected_updated_at: null });
  const answers = await Promise.all(["A", "B"].map((title, index) => post({ ...comparison, category_revision: 1, expected_updated_at: updated_at,
    task: { ...comparison.task, title, updated_at: `2030-01-0${index + 1}T00:00:00.000Z` } })));
  assert.deepEqual(answers.map(item => item.status).sort(), [200, 409]);
  const stored = await (await read(id)).json() as SavedComparison;
  assert.equal(stored.task.title, answers[0].status === 200 ? "A" : "B");
  assert.equal(stored.entries.length, comparison.entries.length);
});

test("missing chunks answer 503, never fewer rows, and a browser copy opens instead", { skip }, async () => {
  const comparison = build(draft("Chunks")), { id } = comparison.task, ref = (await documents()).doc(id);
  assert(comparison.entries.length > 200);
  await post(comparison);
  const { active_version } = (await ref.get()).data()!, version = ref.collection("versions").doc(active_version);
  const page = await open(await browser.newContext());
  await version.collection("entryChunks").doc("000001").delete();
  const answer = await read(id);
  assert.deepEqual([answer.status, await answer.json()], [503, { error: "Part of this saved comparison is missing from the database." }]);
  const failed = await load(page, id);
  assert.deepEqual([failed.status, failed.reason], ["not-loaded", "Part of this saved comparison is missing from the database."]);
  await create(page, comparison, true);
  await reload(page);
  const opened = await load(page, id);
  assert.deepEqual([opened.status, opened.place, opened.problem], ["opened", "browser", "Part of this saved comparison is missing from the database."]);
  await version.delete();
  assert.equal((await read(id)).status, 503, "also when the whole version is gone");
  await page.context().close();
});

test("a comparison read while it is saved again and again is always whole", { skip }, async () => {
  const comparison = build(draft("Busy")), { id } = comparison.task;
  await post(comparison);
  let saving = true;
  const saves = (async () => { for (let count = 0; count < 12; count += 1) assert.equal((await post({ ...comparison, category_revision: 1 })).status, 200); saving = false; })();
  const seen = new Set<string>();
  while (saving) { const answer = await read(id); seen.add(`${answer.status} ${answer.status === 200 ? (await answer.json() as SavedComparison).entries.length : ""}`); }
  await saves;
  seen.delete("503 "); // Three saves in a row can still outrun it. It then says so.
  assert.deepEqual([...seen], [`200 ${comparison.entries.length}`]);
});

test("a lost reply and closing before a reply leave one shared comparison on reload", { skip }, async () => {
  const context = await browser.newContext(), page = await open(context);
  try {
    const comparison = build(draft("Lost reply")), { id } = comparison.task;
    await run(page, `
      const send = window.fetch;
      window.fetch = async (...args) => {
        const response = await send(...args);
        if (args[1]?.method === "POST" && response.ok) throw new Error("Reply lost");
        return response;
      };`);
    assert.equal((await create(page, comparison)).status, "shared");
    await reload(page);
    assert.equal((await load(page, id)).place, "shared");
    // Stop after the route commits but before the editor can remove its browser copy.
    await run(page, `
      const send = window.fetch;
      await new Promise((resolve, reject) => {
        window.fetch = async (...args) => {
          const response = await send(...args);
          if (args[1]?.method !== "POST") return response;
          if (response.ok) resolve(); else reject(new Error("Save failed"));
          return new Promise(() => {});
        };
        const next = structuredClone(window.current.comparison);
        next.task.title = "Closed";
        flows.save(window.current, next).then(reject, reject);
      });`);
    await page.close();
    const again = await open(context);
    const restored = await load(again, id);
    assert.deepEqual([restored.title, restored.place], ["Closed", "shared"]);
    assert.equal(await run(again, "return (await atlas.readBrowserCopies()).copies.length"), 0);
    assert.equal((await rename(again, "Next edit")).status, "shared");
    assert.equal((await (await read(id)).json()).task.title, "Next edit");
  } finally { await context.close(); }
});

test("closing right after a save landed, a lost reply or a failed clean-up beside another tab's edit leaves each edit once", { skip }, async () => {
  const context = await browser.newContext();
  try {
    for (const how of ["closed", "closed, then shared first", "reply lost", "clean-up failed"]) {
      const [page, other] = [await open(context), await open(context)], comparison = build(draft(`Start, ${how}`)), { id } = comparison.task;
      assert.equal((await create(page, comparison)).status, "shared");
      assert.equal((await load(other, id)).place, "shared");
      assert.equal((await rename(other, `Hidden, ${how}`, true)).status, "browser-only");
      if (how.startsWith("closed")) await run(page, `
        const send = window.fetch;
        await new Promise((resolve, reject) => {
          window.fetch = async (...args) => {
            const response = await send(...args);
            if (args[1]?.method !== "POST") return response;
            if (response.ok) resolve(); else reject(new Error("Save failed"));
            return new Promise(() => {});
          };
          const next = structuredClone(window.current.comparison);
          next.task.title = argument;
          flows.save(window.current, next).then(reject, reject);
        });`, `Mine, ${how}`);
      else {
        // The server gets it, but the reply and the look that follows are both lost, or the browser copy can't be removed.
        await run(page, how === "reply lost" ? `
          const send = window.fetch;
          window.fetch = async (...args) => {
            const response = await send(...args);
            if (args[1]?.method === "POST" && response.ok) { window.fetch = () => Promise.reject(new Error("Offline")); throw new Error("Reply lost"); }
            return response;
          };` : `
          window.flows = atlas.createComparisonFlows({ browser: { read: atlas.readBrowserCopy, replace: atlas.replaceBrowserCopy, remove: () => Promise.reject(new Error("Blocked")) } });`);
        assert.equal((await rename(page, `Mine, ${how}`)).status, how === "reply lost" ? "browser-only" : "shared");
      }
      assert.equal((await (await read(id)).json()).task.title, `Mine, ${how}`);
      await page.close();
      await other.close();
      const again = await open(context), shareAll = () => run<{ results: { status: string }[] }>(again, "return atlas.createSavedSharing().share()");
      if (how.endsWith("first")) assert.deepEqual((await shareAll()).results.map(item => item.status), ["shared", "shared"], how);
      const restored = await load(again, id);
      assert.deepEqual([restored.status, restored.title, restored.place], ["opened", `Mine, ${how}`, "shared"]);
      assert.equal((await rename(again, `Mine, ${how}`)).status, "shared", "the retry");
      await shareAll();
      await shareAll();
      assert.equal(await run(again, "return (await atlas.readBrowserCopies()).copies.length"), 0, how);
      const names = (await (await fetch(`${site}/api/suitability/tasks`)).json()).map((item: SavedComparison) => item.task.title).filter((title: string) => title.includes(`, ${how}`) && !title.includes(`${how},`));
      assert.deepEqual(names.sort(), [`Hidden, ${how} (browser copy)`, `Mine, ${how}`], how);
      await again.close();
    }
  } finally { await context.close(); }
});

test("on two devices, a pick and an edit of one version: the second is kept as its own comparison", { skip }, async () => {
  const [one, two] = await Promise.all([1, 2].map(async () => open(await browser.newContext())));
  const comparison = build(draft("Shared")), { id } = comparison.task;
  assert.equal((await create(one, comparison)).status, "shared");
  assert.equal((await load(two, id)).place, "shared");
  assert.equal((await pick(two, first)).status, "shared");
  const mine = await rename(one, "Mine");
  assert.equal(mine.status, "kept-as-copy");
  await reload(one);
  assert.equal((await load(one, id)).title, "Shared");
  assert.equal(await run(one, "return window.current.comparison.task.implementor_model_id"), first);
  const copy = await load(one, mine.id);
  assert.deepEqual([copy.title, copy.place], ["Mine (browser copy)", "browser"]);
  assert.equal((await rename(one, "Mine")).status, "shared");
  assert.equal((await load(two, mine.id)).title, "Mine");
  // Deleted on one device while the other edits it.
  await load(one, id); await load(two, id);
  assert.equal(await run(two, "return (await flows.remove(window.current)).status"), "deleted");
  assert.equal((await rename(one, "Late")).status, "deleted-elsewhere");
  assert.equal((await read(id)).status, 404);
  await reload(one);
  assert.equal((await load(one, id)).title, "Late");
  assert(await run(one, "return window.current.comparison.shared_deleted_at"));
  await Promise.all([one, two].map(page => page.context().close()));
});

test("after a reload, an edit and someone else's version stay apart through open, share one, share all and retry", { skip }, async () => {
  const context = await browser.newContext();
  try {
    let page = await open(context);
    for (const date of ["same", "2020-01-01T00:00:00.000Z", "2035-01-01T00:00:00.000Z"]) for (const all of [false, true]) {
      const theirs = build(draft("Theirs")), { id, updated_at } = theirs.task;
      assert.equal((await post({ ...theirs, expected_updated_at: null })).status, 200);
      const stored = await (await read(id)).json();
      const mine = { ...stored, task: { ...stored.task, title: "Unseen edit", updated_at: date === "same" ? updated_at : date } };
      assert.equal(await run(page, "return atlas.replaceBrowserCopy(argument, null)", mine), "saved");
      await reload(page);
      if (!all) {
        const copy = await load(page, id);
        assert.deepEqual([copy.status, copy.title, copy.place], ["kept-as-copy", "Unseen edit (browser copy)", "browser"]);
        assert.equal(await run(page, "const copy = window.current; const r = await flows.open(argument); window.current = copy; return r.open.comparison.task.title", id), "Theirs");
      }
      // The answer to the first try is lost, and the page is closed.
      await run(page, `
        const send = window.fetch;
        window.fetch = async (...args) => {
          const response = await send(...args);
          if (args[1]?.method === "POST" && response.ok) { window.fetch = () => Promise.reject(new Error("Offline")); throw new Error("Reply lost"); }
          return response;
        };
        if (argument) await atlas.createSavedSharing().share(); else await flows.save(window.current, window.current.comparison);`, all);
      await page.close();
      page = await open(context);
      const { results } = await run<{ results: { id: string; status: string; comparison: SavedComparison }[] }>(page, "return atlas.createSavedSharing().share()");
      assert.deepEqual(results.map(item => item.status), ["shared"], date);
      assert.deepEqual(await (await read(id)).json(), stored, "theirs is untouched");
      assert.equal((await (await read(results[0].comparison.task.id)).json()).task.title, "Unseen edit (browser copy)");
      assert.equal(await run(page, "return (await atlas.readBrowserCopies()).copies.length"), 0);
      const names = (await (await fetch(`${site}/api/suitability/tasks`)).json()).filter((item: SavedComparison) => item.task.title === "Unseen edit (browser copy)");
      assert(names.length >= 1);
      assert.equal(new Set(names.map((item: SavedComparison) => item.task.id)).size, names.length);
      for (const { task } of names) await fetch(`${site}/api/suitability/tasks/${task.id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expected_updated_at: task.updated_at }) });
      assert.equal(names.length, 1, "one new comparison, not two");
    }
  } finally { await context.close(); }
});

test("in two tabs of one browser, both edits are there after a reload, beside a damaged old list", { skip }, async () => {
  const context = await browser.newContext(), one = await open(context), two = await open(context), damaged = recordedList("damaged");
  await one.evaluate(([key, value]) => localStorage.setItem(key, value), [TASK_STORAGE_KEY, damaged]);
  const requests: string[] = [];
  context.on("request", request => { if (request.method() !== "GET") requests.push(request.url()); });
  const { id } = await (async () => { const comparison = build(draft("Here")); await create(one, comparison, true); return comparison.task; })();
  assert.equal((await load(two, id)).damaged, true);
  assert.equal((await rename(two, "Tab two", true)).status, "browser-only");
  const kept = await rename(one, "Tab one", true);
  assert.equal(kept.status, "kept-as-copy");
  assert.deepEqual(requests, []);
  await reload(one);
  assert.equal((await load(one, id)).title, "Tab two");
  assert.equal((await rename(one, "Tab two")).status, "shared");
  assert.equal((await load(one, kept.id)).title, "Tab one (browser copy)");
  const left = await one.evaluate(async () => {
    const database = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open("model-benchmarks:suitability"); request.onsuccess = () => resolve(request.result); });
    return new Promise<string[]>(resolve => { const request = database.transaction("tasks").objectStore("tasks").getAllKeys(); request.onsuccess = () => { database.close(); resolve(request.result as string[]); }; });
  });
  assert.deepEqual(left, [kept.id], "the shared one left the browser");
  assert.equal(await one.evaluate(key => localStorage.getItem(key), TASK_STORAGE_KEY), damaged);
  await context.close();
  assert.deepEqual(blocked, []);
});

test("a delete takes only the versions shown: an unseen edit stops it, and one saved during it stays", { skip }, async () => {
  const context = await browser.newContext();
  const remove = (page: Page) => run<{ status: string; left?: string }>(page, "const r = await flows.remove(window.current); return { status: r.status, left: r.left?.comparison.task.title ?? 'nothing' };");
  try {
    const page = await open(context), other = await open(context);
    // An edit kept here, then a newer one by someone else, whose version is what this page shows.
    const before = build(draft("Before")), { id } = before.task;
    assert.equal((await create(page, before)).status, "shared");
    assert.equal((await load(other, id)).place, "shared");
    assert.equal((await rename(other, "Unseen", true)).status, "browser-only");
    const stored = await (await read(id)).json() as SavedComparison;
    assert.equal((await post({ ...stored, expected_updated_at: stored.task.updated_at, task: { ...stored.task, title: "Theirs", updated_at: "2035-01-01T00:00:00.000Z" } })).status, 200);
    await run(page, `window.current = { comparison: await atlas.createComparisonApi().read(argument), place: "shared", shared: "2035-01-01T00:00:00.000Z", inBrowser: null };`, id);
    for (let press = 0; press < 2; press += 1) assert.equal((await remove(page)).status, "edited-here");
    assert.equal((await (await read(id)).json()).task.title, "Theirs");
    await reload(page);
    const copy = await load(page, id);
    assert.deepEqual([copy.status, copy.title], ["kept-as-copy", "Unseen (browser copy)"]);
    assert.equal((await load(page, id)).title, "Theirs");
    assert.deepEqual(await remove(page), { status: "deleted", left: "nothing" });
    assert.equal((await read(id)).status, 404);
    assert.equal(await run(page, "return (await atlas.readBrowserCopies()).copies.map(copy => copy.task.title).join()"), "Unseen (browser copy)");

    // An edit saved here in another tab after the server deleted it, before this page has the answer.
    for (const lost of [false, true]) {
      const during = build(draft(`During, ${lost}`)), key = during.task.id;
      assert.equal((await create(page, during)).status, "shared");
      assert.equal((await load(other, key)).place, "shared");
      await run(page, `
        const send = window.fetch;
        window.landed = new Promise(landed => {
          window.fetch = async (...args) => {
            const response = await send(...args);
            if (args[1]?.method !== "DELETE") return response;
            window.fetch = send;
            landed(response.status);
            await new Promise(resolve => { window.answer = resolve; });
            if (argument) throw new Error("Reply lost");
            return response;
          };
        });
        window.first = window.current;
        window.deleting = flows.remove(window.first);`, lost);
      assert.equal(await run(page, "return window.landed"), 200);
      assert.equal((await rename(other, "Meanwhile", true)).status, "browser-only");
      assert.deepEqual(await run(page, "window.answer(); const r = await window.deleting; return [r.status, r.left.comparison.task.title];"), ["deleted", "Meanwhile"]);
      assert.deepEqual(await remove(page), { status: "deleted", left: "Meanwhile" }, "the same delete again");
      await reload(page);
      const left = await load(page, key);
      assert.deepEqual([left.status, left.title, left.place], ["opened", "Meanwhile", "browser"]);
      assert(await run(page, "return window.current.comparison.shared_deleted_at"));
      assert.equal((await rename(page, "Meanwhile, more")).status, "deleted-elsewhere", "it isn't brought back for everyone");
      assert.deepEqual(await remove(page), { status: "deleted", left: "nothing" });
      assert.equal((await read(key)).status, 404);
      assert.equal((await load(page, key)).status, "not-found");
    }
  } finally { await context.close(); }
});
