// npm run site -- --run "node scripts/check-phase-two.mjs"
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { require as load } from "tsx/cjs/api";
import { openBrowser } from "./browser.mjs";
import localHost from "./local-host.cjs";

async function checkImports() {
  const clients = readdirSync("src/atlas", { recursive: true }).filter(name => /\.[jt]sx?$/.test(name))
    .map(name => resolve("src/atlas", name)).filter(file => /^\s*["']use client["']/m.test(readFileSync(file, "utf8")));
  assert.ok(clients.length);
  // Bundle in memory to resolve aliases, re-exports and dynamic imports, omitting erased types.
  const { metafile } = await build({
    entryPoints: clients, bundle: true, packages: "external", write: false,
    outdir: "out", metafile: true, treeShaking: false,
  });
  const files = Object.keys(metafile.inputs);
  assert.deepEqual(files.filter(file => resolve(file).startsWith(resolve("data") + "/")), []);
  console.log(clients.length, "clients,", files.length, "modules, no data imports");
}

const viewport = { width: 390, height: 844 };
const site = process.env.BASE_URL;
async function visit(page, path) {
  const response = await page.goto(new URL(path, site).href, { waitUntil: "load" });
  assert.equal(response.status(), 200, path);
}

async function ranks(browser) {
  const { getMasterDataset } = load("../src/lib/data.ts", import.meta.url);
  const { evaluations } = await getMasterDataset();
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const byModel = new Map();
  for (const { slug, row_count } of evaluations) {
    const path = slug === "intelligence-index" ? "/" : "/leaderboards/" + slug;
    await visit(page, path + "?show=all");
    await page.waitForFunction(n => document.querySelectorAll(".rows .row").length === n, row_count);
    const rows = await page.locator(".rows .row").evaluateAll(items =>
      items.map(row => [row.querySelector(".who a").pathname, Number(row.querySelector(".n").textContent)]));
    for (const [model, rank] of rows) {
      if (!byModel.has(model)) byModel.set(model, []);
      byModel.get(model).push([path, rank]);
    }
  }
  const models = [...byModel.keys()].sort();
  assert.ok(models.length >= 40);
  let places = 0;
  for (let i = 0; i < 40; ++i) {
    const path = models[Math.round(i * (models.length - 1) / 39)];
    await visit(page, path);
    const actual = await page.locator(".places > ol li").evaluateAll(items =>
      items.map(li => [li.querySelector("a").pathname, Number(li.querySelector(".n").textContent)]));
    assert.deepEqual(actual.sort(), byModel.get(path).sort(), path);
    places += actual.length;
  }
  console.log(places, "ranks on 40 of", models.length, "ranked models across", evaluations.length, "rankings");
  await context.close();
}

const opus = "/models/claude-opus-5-6-max";
async function phone(browser, colorScheme, path) {
  const context = await browser.newContext({ viewport, colorScheme });
  try {
    const page = await context.newPage(), models = [], errors = [];
    page.setDefaultTimeout(10000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => {
      const url = new URL(r.url());
      if (url.pathname.startsWith("/models/")) models.push(url.pathname);
    });
    await visit(page, path);
    await page.waitForLoadState("networkidle");
    const dark = colorScheme === "dark";
    const colors = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).color]);
    assert.deepEqual(colors, dark ? ["rgb(20, 21, 27)", "rgb(241, 241, 244)"] : ["rgb(255, 255, 255)", "rgb(25, 26, 36)"]);
    const pick = page.locator(".dock button.pick");
    await (await pick.count() ? pick : page.locator(".dock button", { hasText: "Menu" })).click();
    const dialog = page.locator("dialog[open]");
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    if (["/", "/personality", "/table"].includes(path)) {
      const all = page.getByRole("button", { name: /^Show all \d+/ }).first();
      const count = Number((await all.innerText()).match(/\d+/)[0]);
      await all.click();
      const selector = path === "/table" ? "tbody tr" : ".rows .row";
      await page.waitForFunction(([s, n]) => document.querySelectorAll(s).length === n, [selector, count]);
      if (path === "/table") {
        await page.locator(".tw").evaluate(el => el.scrollTo(el.scrollWidth, el.scrollHeight));
        await page.locator(".side-on:not(.more):not(.down)").waitFor();
        const fixed = await page.locator(".tw").evaluate(el => {
          const area = el.getBoundingClientRect();
          return el.scrollTop > 0 && el.scrollLeft > 0 &&
            Math.abs(el.querySelector("thead th:last-child").getBoundingClientRect().top - area.top) < 1 &&
            Math.abs(el.querySelector("tbody tr:last-child th").getBoundingClientRect().left - area.left) < 1;
        });
        assert.ok(fixed, "fixed names and headings");
      } else await page.locator(selector).last().scrollIntoViewIfNeeded();
    }
    if (path === "/workflows") {
      await page.locator('a.flow[href="/workflows/sales-proposal"]').click();
      await page.locator("#step-1").waitFor();
    }
    if (path === opus) await page.locator(".sets a").first().scrollIntoViewIfNeeded();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    assert.deepEqual(models, path === opus ? [opus] : []);
    assert.deepEqual(errors, []);
    console.log("ok WebKit", colorScheme, path);
  } finally { await context.close(); }
}

await checkImports();
assert.ok(site && localHost.isLocalHost(new URL(site).hostname));
for (const engine of ["chromium", "webkit"]) {
  const { browser } = await openBrowser(engine);
  try {
    if (engine === "chromium") await ranks(browser);
    else for (const mode of ["light", "dark"]) {
      for (const path of ["/", "/leaderboards/critpt", opus, "/personality", "/table", "/workflows", "/workflows/sales-proposal", "/about/data"]) {
        try { await phone(browser, mode, path); }
        catch (error) { console.error("FAIL", mode, path, error.message); process.exitCode = 1; }
      }
    }
  } finally { await browser.close(); }
}
