// Run under site.mjs with a temporary directory as the first argument. Use --backup on a fresh
// emulator (records deletes the same id), then --old on the archived site with the same directory.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openBrowser } from "./browser.mjs";
import { prepareCompare } from "./compare-states.mjs";
import localHost from "./local-host.cjs";

localHost.assertLocalEmulator(process.env);
const baseURL = process.env.BASE_URL;
assert(process.env.SITE_GUARD_LOG && baseURL === "http://127.0.0.1:3180");
const directory = process.argv[2];
const state = join(directory, "browser-state.json"), file = join(directory, "comparison.json");
const json = async path => JSON.parse(await readFile(path, "utf8"));
const fixture = name => json(new URL(`../tests/fixtures/old-site/${name}.json`, import.meta.url));
const button = (page, name) => page.getByRole("button", { name, exact: true });
const row = (page, id) => page.locator(`.keep:has(a[href="/saved/${id}"])`);
const dialog = "dialog[open]";
const { browser, blocked } = await openBrowser();
async function tab(engine = browser, storageState) {
  const context = await engine.newContext({ baseURL, storageState, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  context.setDefaultTimeout(10000);
  return context.newPage();
}
async function download(page, name) {
  const event = page.waitForEvent("download");
  await button(page, name).click();
  return json(await (await event).path());
}
async function restore(page, path) {
  await page.goto("/saved");
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Import a backup").click();
  await (await chooser).setFiles(path);
}
async function create(page, title) {
  await page.goto("/compare");
  await prepareCompare(page, "live");
  await button(page, "Save").click();
  await page.locator('[name=title]').fill(title);
  await page.locator('[name=request]').fill("Review this draft");
  await button(page, "Keep in this browser").click();
  await page.waitForURL("**/saved/*");
  await page.locator(".rows .row").first().waitFor();
  return page.url().split("/").at(-1);
}
async function rollback(importFile) {
  const { task } = await json(file);
  const page = await tab(browser, importFile ? undefined : state);
  if (importFile) {
    await page.goto("/suitability/saved");
    await page.locator("#task-backup").setInputFiles(file);
    await page.getByText(/Backup imported and saved/).waitFor();
  }
  await page.goto("/suitability/" + task.id);
  await button(page, "Edit settings").waitFor();
  assert.deepEqual((await download(page, "Download backup")).task, task);
  await page.context().close();
}
async function crossBrowser() {
  const page = await tab();
  const id = await create(page, "Round trip");
  const scores = p => p.locator(".rows .row .s").allTextContents();
  const before = await scores(page);
  assert.ok(before.some(value => /\d/.test(value)));
  await page.context().storageState({ indexedDB: true, path: state });
  await button(page, "Options").click();
  await writeFile(file, JSON.stringify(await download(page, "Download a backup")));
  await page.context().close();
  const second = await openBrowser("webkit");
  try {
    const other = await tab(second.browser);
    await restore(other, file);
    await row(other, id).locator("a").click();
    await other.locator(".rows .row").first().waitFor();
    assert.deepEqual(await scores(other), before);
    assert.deepEqual(second.blocked, []);
  } finally { await second.browser.close(); }
}
async function records() {
  const page = await tab();
  const storage = { ...await fixture("local-storage"), ...await fixture("legacy") };
  const { indexedDB } = await fixture("browser");
  await page.goto("/about/data");
  await page.evaluate(async ({ storage, copy }) => {
    for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
    await new Promise((resolve, reject) => {
      const open = window.indexedDB.open("model-benchmarks:suitability", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("tasks", { keyPath: "task.id" });
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("tasks", "readwrite");
        tx.objectStore("tasks").put(copy);
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onabort = () => reject(tx.error);
      };
    });
  }, { storage, copy: indexedDB });
  await page.goto("/leaderboards/critpt?starred=1");
  await page.locator(".rows .row:not(.ref) .who a").nth(1).waitFor();
  assert.deepEqual(await page.locator(".rows .row:not(.ref) .who a").allTextContents(), ["Agnes 2.5 Pro Beta", "A.X-K2"]);
  // Supply the old library's category. Its layout was recorded with the server unavailable.
  const category = {
    id: indexedDB.category_id, name: indexedDB.category_name, normalized_name: indexedDB.category_name.toLowerCase(),
    created_at: indexedDB.task.created_at, updated_at: indexedDB.task.updated_at,
  };
  await page.route("**/api/suitability/categories", r => r.fulfill({ json: [category] }));
  await page.route("**/api/suitability/layout", r => r.fulfill({ status: 503 }));
  await page.goto("/saved");
  const group = page.locator(".group", { hasText: indexedDB.category_name });
  await group.locator("[aria-expanded=false]").click();
  const order = JSON.parse(storage["model-benchmarks:suitability:layout:v1"]).categories[indexedDB.category_id].task_ids;
  assert.deepEqual(await group.locator(".keep a").evaluateAll(links => links.map(a => a.pathname.split("/").at(-1))), order);
  await page.unrouteAll();
  for (const id of order) await editShareDelete(page, id);
  await page.context().close();
}
async function editShareDelete(page, id) {
  await page.goto("/saved/" + id);
  await button(page, "Edit").click();
  await button(page, "Save changes").click();
  const title = "Edited " + id;
  await page.locator('[name=title]').fill(title);
  await button(page, "Keep in this browser").click();
  await button(page, "Share it now").click();
  await page.getByText(/^Shared\. Anyone who opens this site can see it\./).waitFor();
  const read = () => page.request.get("/api/suitability/tasks?taskId=" + id);
  assert.equal((await (await read()).json()).task.title, title);
  await button(page, "Options").click();
  await button(page.locator(dialog), "Delete").click();
  await button(page.locator(dialog), "Delete").click();
  await page.waitForURL("**/saved");
  assert.equal((await read()).status(), 404);
}
async function damaged() {
  const page = await tab();
  const storage = await fixture("damaged");
  await page.goto("/about/data");
  await page.evaluate(values => Object.assign(localStorage, values), storage);
  await page.goto("/saved");
  await page.locator(".strip").first().waitFor();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), Object.keys(storage)[0]), Object.values(storage)[0]);
  await page.context().close();
}
async function oldBackup() {
  const page = await tab();
  const { backup } = await fixture("pick");
  await restore(page, { name: "old.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await row(page, backup.task.id).waitFor();
  await editShareDelete(page, backup.task.id);
  await page.context().close();
}
async function overlap() {
  const page = await tab();
  const one = await create(page, "First"), two = await create(page, "Second");
  const other = await page.context().newPage();
  await other.goto("/saved");
  await row(other, two).waitFor();
  const release = Promise.withResolvers();
  const sent = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/api/suitability/tasks"));
  await page.route("**/api/suitability/tasks", async route => {
    if (route.request().method() === "POST") await release.promise;
    await route.continue();
  });
  await button(page, "Share it now").click();
  try {
    assert.equal((await sent).postDataJSON().task.id, two);
    await row(other, two).locator(".st").click();
    await button(other.locator(dialog), "Move down").click();
    await other.locator(".keep").nth(1).getByText("Second", { exact: true }).waitFor();
  } finally { release.resolve(); }
  await page.getByText(/^Shared\. Anyone who opens this site can see it\./).waitFor();
  await other.reload();
  await row(other, two).waitFor();
  assert.deepEqual(await other.locator(".keep a").evaluateAll(links => links.map(a => a.pathname)), ["/saved/" + one, "/saved/" + two]);
  const shared = await (await page.request.get("/api/suitability/tasks")).json();
  assert.deepEqual(shared.map(item => item.task.id), [two]);
  const { origins } = await page.context().storageState({ indexedDB: true });
  const db = origins[0].indexedDB.find(db => db.name === "model-benchmarks:suitability");
  assert.deepEqual(db.stores.find(store => store.name === "tasks").records.map(record => record.value.task.id), [one]);
}
const checks = process.argv.includes("--old") ? { browserData: () => rollback(false), backup: () => rollback(true) }
  : process.argv.includes("--backup") ? { oldBackup } : { crossBrowser, damaged, records, overlap };
try {
  for (const [name, check] of Object.entries(checks)) {
    try { await check(); console.log("PASS", name); }
    catch (error) { console.error("FAIL", name, error); process.exitCode = 1; }
  }
  assert.deepEqual(blocked, []);
} finally { await browser.close(); }
