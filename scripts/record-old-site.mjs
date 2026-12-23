// npm run site -- --run "node --import tsx scripts/record-old-site.mjs"
// Run on the old UI only. Keep the recordings frozen when the redesign replaces it.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { openBrowser } from "./browser.mjs";
import { withoutLegacyTask } from "../src/lib/browser-suitability-tasks.ts";
import { FAVORITES_STORAGE_KEY } from "../src/lib/model-favorites.ts";
import { SAVED_TASK_LAYOUT_STORAGE_KEY, savedTaskLayoutSchema } from "../src/lib/suitability-layout.ts";
import { readSavedTasks, savedComparisonSchema, TASK_STORAGE_KEY } from "../src/lib/suitability-storage.ts";

const baseURL = "http://127.0.0.1:3180";
assert(process.env.SITE_GUARD_LOG && process.env.BASE_URL === baseURL && /^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST));
const files = new Map();
const record = (name, value) => files.set(name, JSON.stringify(value) + "\n");

async function weights(browser) {
  const rows = [];
  for (const path of ["/", "/leaderboards/critpt", "/leaderboards/intelligence-index", "/personality", "/suitability"]) {
    const page = await browser.newPage({ baseURL });
    const errors = [];
    page.on("requestfailed", req => errors.push(req.url()));
    page.on("response", res => { if (res.status() >= 400) errors.push(res.url()); });
    await page.goto(path, { waitUntil: "networkidle" });
    assert.equal(new URL(page.url()).pathname, path);
    assert.deepEqual(errors, []);
    const sizes = await page.evaluate(() => {
      const html = performance.getEntriesByType("navigation")[0].encodedBodySize;
      let js = 0, data = 0;
      for (const entry of performance.getEntriesByType("resource")) {
        if (entry.initiatorType === "script" || new URL(entry.name).pathname.endsWith(".js")) js += entry.encodedBodySize;
        else if (["fetch", "xmlhttprequest"].includes(entry.initiatorType)) data += entry.encodedBodySize;
      }
      return [html, js, data, html + js + data];
    });
    assert(sizes[0] && sizes[1]);
    rows.push('| ' + path + ' | ' + sizes.join(' | ') + ' |');
    await page.close();
  }
  return `# Old site page weights

Cold Chromium loads in a fresh context per route, bundled data, through network idle.
Bytes are Resource Timing encodedBodySize after HTTP compression, excluding headers.
Total adds the navigation document, scripts (script initiator or .js path, including preloads)
and remaining fetch/XHR responses. Inline data counts in the document. CSS, fonts and images are excluded.

| Route | Page | JavaScript | Data | Total |
| --- | ---: | ---: | ---: | ---: |
${rows.join("\n")}

Recorded with scripts/record-old-site.mjs on the old site.
`;
}

function indexed(page) {
  return page.evaluate(async () => {
    const read = request => new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await read(indexedDB.open("model-benchmarks:suitability"));
    try { return await read(db.transaction("tasks").objectStore("tasks").getAll()); }
    finally { db.close(); }
  });
}

async function comparisons(page) {
  const posts = [];
  await page.route("**/api/suitability/tasks", async route => {
    if (route.request().method() === "POST") {
      posts.push({ body: route.request().postDataJSON(), pending: await indexed(page) });
    }
    await route.continue();
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const evaluations = page.getByRole("heading", { name: /Choose evaluations/ }).locator("..").getByRole("checkbox");
  const inputs = page.locator('input[id^="weight-"]');
  const pick = page.locator("#task-implementor");
  const storage = key => page.evaluate(key => localStorage.getItem(key), key);
  const tasks = [];
  for (const name of ["equal", "uneven", "pick", "edited", "browser"]) {
    console.log("Recording", name);
    const local = name === "browser";
    const start = posts.length;
    await page.goto("/suitability");
    await page.locator("#task-title").fill("Compare " + name);
    await page.locator("#task-request").fill("Review the draft and explain the main trade-offs.");
    // Firestore rejects the reserved uncategorized layout key.
    if (name === "equal") {
      await button("Create category").click();
      await page.getByLabel("New category name").fill("Draft reviews");
      await button("Save category").click();
    }
    await page.locator("#task-category").selectOption({ label: "Draft reviews" });
    await evaluations.nth(0).check();
    await evaluations.nth(1).check();
    const models = page.getByRole("checkbox", { name: /^Select / });
    for (let i = 0; i < 3; i++) await models.nth(i).check();
    if (name === "equal") {
      const stars = page.getByRole("button", { name: / to favorites$/ });
      await stars.first().click();
      await stars.nth(1).click();
    }
    if (name === "uneven") {
      await inputs.first().fill("75");
      await inputs.nth(1).fill("25");
    }
    if (name === "pick") await pick.selectOption({ index: 2 });
    const save = button("Save task and compare models");
    const edit = button("Edit settings");
    const fixture = {};
    if (name === "edited") {
      await save.click();
      await edit.click();
      fixture.before = posts[start].body;
      await evaluations.nth(0).uncheck();
      await evaluations.nth(2).check();
    }
    fixture.form = {
      title: await page.locator("#task-title").inputValue(),
      request: await page.locator("#task-request").inputValue(),
      category_id: await page.locator("#task-category").inputValue(),
      evaluation_weights: await inputs.evaluateAll(items => items.map(input => ({
        evaluation_id: input.id.slice(7), weight: input.valueAsNumber,
      }))),
      candidate_model_ids: await pick.locator("option").evaluateAll(options => options.map(o => o.value).filter(Boolean)),
      implementor_model_id: await pick.inputValue(),
    };
    await (local ? button("Save in this browser") : fixture.before ? button("Save settings and update comparison") : save).click();
    await edit.waitFor();
    await page.waitForURL(/\/suitability\/[^/]+$/);
    const download = page.waitForEvent("download");
    await button("Download backup").click();
    fixture.backup = JSON.parse(await readFile(await (await download).path(), "utf8"));
    const { task } = savedComparisonSchema.parse(fixture.backup);
    assert.equal(task.title, fixture.form.title);
    assert.equal(task.request, fixture.form.request);
    assert.deepEqual(task.evaluation_weights.map(({ evaluation_id, weight }) => ({ evaluation_id, weight })), fixture.form.evaluation_weights);
    assert.deepEqual(task.candidate_model_ids, fixture.form.candidate_model_ids);
    assert.equal(task.implementor_model_id, fixture.form.implementor_model_id || null);
    assert.equal(Boolean(task.implementor_model_id), name === "pick");
    assert.equal(posts.length - start, local ? 0 : fixture.before ? 2 : 1);
    if (fixture.before) {
      assert.equal(task.id, fixture.before.task.id);
      assert.notDeepEqual(task.evaluation_weights, fixture.before.task.evaluation_weights);
    }
    const after = await indexed(page);
    if (local) {
      assert.deepEqual(after, [fixture.backup]);
      fixture.indexedDB = after[0];
    } else {
      for (const { body, pending } of posts.slice(start)) {
        savedComparisonSchema.parse(body);
        assert.deepEqual(pending, [body]);
      }
      fixture.body = posts.at(-1).body;
      fixture.indexedDB = posts.at(-1).pending[0];
      assert.deepEqual(fixture.body.task, task);
      assert.deepEqual(after, []);
    }
    tasks.push(fixture.backup);
    record(name + ".json", fixture);
  }

  await page.goto("/suitability/saved");
  const moved = page.waitForResponse(response => response.url().endsWith("/api/suitability/layout") && response.request().method() === "PATCH");
  await button("Move Compare equal up").click();
  const response = await moved;
  assert(response.ok(), await response.text());
  savedTaskLayoutSchema.parse(await response.json());
  const category = tasks[0].category_id;
  assert(category && tasks.every(item => item.category_id === category));
  const ordered = JSON.parse(await storage(SAVED_TASK_LAYOUT_STORAGE_KEY)).categories[category].task_ids;
  assert.deepEqual(new Set(ordered), new Set(tasks.map(item => item.task.id)));
  assert.equal(ordered.at(-2), tasks[0].task.id);
  // The old UI persists collapse locally only when shared layout is unavailable.
  await page.route("**/api/suitability/layout", route => route.fulfill({ status: 503 }));
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Draft reviews/, expanded: true }).click();
  const layout = await storage(SAVED_TASK_LAYOUT_STORAGE_KEY);
  assert.deepEqual(savedTaskLayoutSchema.parse(JSON.parse(layout)).categories[category], { task_ids: ordered, collapsed: true });
  const stars = await storage(FAVORITES_STORAGE_KEY);
  assert.equal(new Set(JSON.parse(stars).identities).size, 2);
  record("local-storage.json", { [FAVORITES_STORAGE_KEY]: stars, [SAVED_TASK_LAYOUT_STORAGE_KEY]: layout });
  const legacy = withoutLegacyTask(JSON.stringify(tasks), tasks.at(-1).task.id);
  assert.equal(readSavedTasks(legacy).length, 4);
  const damaged = legacy.slice(0, -1);
  assert.throws(() => readSavedTasks(damaged));
  record("legacy.json", { [TASK_STORAGE_KEY]: legacy });
  record("damaged.json", { [TASK_STORAGE_KEY]: damaged });
}

const { browser, blocked } = await openBrowser();
try {
  const report = await weights(browser);
  await comparisons(await browser.newPage({ baseURL }));
  assert.deepEqual(blocked, []);
  const folder = "tests/fixtures/old-site";
  await mkdir(folder, { recursive: true });
  for (const [name, contents] of files) await writeFile(folder + "/" + name, contents);
  await writeFile("redesign/page-weight.md", report);
} finally {
  await browser.close();
}
