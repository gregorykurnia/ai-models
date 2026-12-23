// Counts how often the site reads the list of evaluations from Firestore, then stops the emulator, starts it again and
// publishes new results. It starts the site itself, with one build: node scripts/check-reads.mjs
// Five minutes pass by moving the site's clock (clock.cjs), so the whole check takes about a minute after the build.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { require as load } from "tsx/cjs/api";
import { openBrowser } from "./browser.mjs";
import clock from "./clock.cjs";
import { prepareCompare } from "./compare-states.mjs";
import { runSite, startEmulator, stopAll, URL_HERE } from "./site.mjs";

const KEPT = 301; // seconds after which the list and the pages are read again
const root = fileURLToPath(new URL("..", import.meta.url));
const { getMasterDataset } = load("../src/lib/data.ts", import.meta.url);
const { buildCatalogue, hasName } = load("../src/lib/catalogue.ts", import.meta.url);
const { getPersonalityDataset } = load("../src/lib/personality.ts", import.meta.url);

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { void stopAll().then(() => process.exit(1)); });

const text = async path => {
  const response = await fetch(URL_HERE + path);
  return { status: response.status, body: await response.text() };
};
const seconds = since => ((Date.now() - since) / 1000).toFixed(1) + " s";

process.exitCode = await runSite({
  firestore: true,
  use: async ({ env, app, emulator }) => {
    process.env.SITE_CLOCK = env.SITE_CLOCK;
    const advance = clock.advance;
    const run = async file => (await promisify(execFile)(process.execPath, ["--import", "tsx", file], { cwd: root, env, maxBuffer: 1e8 })).stdout.trim();
    const reads = async () => (await readFile(app.log, "utf8")).split("Firestore: reading the evaluation list").length - 1;
    const { bySlug, byKey } = buildCatalogue((await getMasterDataset()).rows.filter(hasName), getPersonalityDataset().models);
    const slugs = [...bySlug.keys()];
    let next = 0;
    /** Opens models nobody opened before, all at once, and says how often the list was read for them. */
    const openModels = async (count, about) => {
      const before = await reads(), start = Date.now(), some = slugs.slice(next, next += count);
      assert.equal(some.length, count, "not enough models");
      const pages = await Promise.all(some.map(slug => text(`/models/${slug}`)));
      assert.deepEqual(pages.map(page => page.status).filter(status => status !== 200), [], about);
      await sleep(300);
      const made = await reads() - before;
      console.log(`${about}: ${count} pages answered 200 in ${seconds(start)}, ${made} reads of the list`);
      return made;
    };

    // The build's reads are kept on disk. A cold server has none.
    await rm(new URL("../.next/cache/fetch-cache", import.meta.url), { recursive: true, force: true });
    assert.ok(await openModels(30, "cold server") >= 1);
    assert.equal(await openModels(30, "within 300 seconds"), 0);
    await advance(KEPT);
    assert.ok(await openModels(10, "after 300 seconds") >= 1);

    const port = Number(env.FIRESTORE_EMULATOR_HOST.split(":")[1]);
    process.kill(-emulator.child.pid, "SIGKILL");
    await emulator.exit;
    await openModels(20, "emulator stopped");
    await advance(KEPT);
    await openModels(20, "emulator stopped, and the kept list is over 300 seconds old");

    await startEmulator(env, port, fileURLToPath(new URL(".", `file://${app.log}`)));
    await run("scripts/seed-ranks.ts");
    let start = Date.now();
    await openModels(20, "emulator back");
    const swaps = JSON.parse(await run("scripts/seed-swap.ts"));
    await advance(KEPT);

    // The first visit after five minutes still gets the old page and has it built again. All this fits in ten minutes.
    start = Date.now();
    const [index, bench] = ["intelligence-index", "terminal-bench-4-1"].map(id => swaps.find(swap => swap.id === id));
    const model = [...byKey.values()].find(m => m.full === bench.leader && m.company === bench.provider);
    const first = [...byKey.values()].find(m => m.full === index.leader && m.company === index.provider);
    const firstRow = body => /class="row[^"]*".*?href="\/models\/([^"]+)"/s.exec(body)?.[1];
    const { formatCost } = load("../src/lib/score-format.ts", import.meta.url);
    const { evaluationCosts } = load("../src/lib/evaluation-costs.ts", import.meta.url);
    const { decimals } = evaluationCosts(bench.id, (await getMasterDataset()).rows);
    const shows = {
      "/": body => firstRow(body) === first.slug,
      "/leaderboards/terminal-bench-4-1": body => firstRow(body) === model.slug && body.includes(formatCost(bench.cost, decimals)),
      [`/models/${model.slug}`]: body => /href="\/leaderboards\/terminal-bench-4-1".*?class="n[^"]*">(\d+)</s.exec(body)?.[1] === "1",
      "/table/terminal-bench-4-1": body => /href="\/models\/([^"]+)"/.exec(body)?.[1] === model.slug,
      "/table": body => body.length > 0, // its order is set in the browser, below
      "/compare": body => body.length > 0,
      "/compare/data": body => swaps.every(({ id, snapshot }) => JSON.parse(body).planner.evaluations.find(e => e.id === id).published_snapshot_id === snapshot
        || body.includes(`"${snapshot}"`)),
    };
    const waiting = new Set(Object.keys(shows));
    for (const path of waiting) await text(path);
    while (waiting.size) {
      for (const path of waiting) if (shows[path]((await text(path)).body)) waiting.delete(path);
      if (!waiting.size) break;
      assert.ok(Date.now() - start < 90_000, `still old after ${KEPT} s and another ${seconds(start)}: ${[...waiting].join(", ")}`);
      await sleep(1000);
    }
    console.log(`a new publish shows on ${Object.keys(shows).join(", ")}: ${KEPT} s and another ${seconds(start)} later`);

    const { browser } = await openBrowser("chromium");
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      for (const [id, slug] of [[index.id, first.slug], [bench.id, model.slug]]) {
        await page.goto(`${URL_HERE}/table?sort=${id}&direction=asc`, { waitUntil: "networkidle" });
        assert.equal(await page.locator("tbody a[href^='/models/']").first().getAttribute("href"), `/models/${slug}`, `/table by ${id}`);
      }
      await page.goto(`${URL_HERE}/compare`, { waitUntil: "networkidle" });
      await prepareCompare(page, "live");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      const sheet = page.locator("dialog[open]");
      await sheet.locator("[name=title]").fill("After the publish");
      await sheet.locator("[name=request]").fill("Check the pinned snapshot");
      await sheet.getByRole("button", { name: "Save", exact: true }).click();
      await page.waitForURL("**/saved/*");
      const id = new URL(page.url()).pathname.split("/").at(-1);
      let copy;
      for (let tries = 0; tries < 20 && !copy?.entries; tries += 1, await sleep(250)) copy = await (await fetch(`${URL_HERE}/api/suitability/tasks?taskId=${id}`)).json();
      const pinned = [...new Set(copy.entries.map(entry => entry.snapshot_id))].sort();
      assert.deepEqual(pinned, swaps.map(swap => swap.snapshot).sort());
      console.log(`/table shows it, and a new comparison is pinned to ${pinned.join(" and ")}`);
    } finally { await browser.close(); }
    return 0;
  },
}).catch(error => { console.error(error.message); return 1; });
