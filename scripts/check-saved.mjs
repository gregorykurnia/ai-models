// npm run site -- --run "node scripts/check-saved.mjs --only compare" (add --webkit for Safari)
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { openBrowser } from "./browser.mjs";
import { prepareCompare } from "./compare-states.mjs";
import localHost from "./local-host.cjs";

const site = process.env.BASE_URL;
if (!site || !localHost.isLocalHost(new URL(site).hostname)) throw Error("Start this through scripts/site.mjs");
const folder = "redesign/shots/3.3";
const phone = { width: 390, height: 844 }, desktop = { width: 1440, height: 900 };
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const sheet = page => page.locator("dialog[open]");
const close = page => sheet(page).locator(".bar button").click();
const shot = async (page, name) => {
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${folder}/${name}.png` });
};
const open = (page, suffix = "") => page.goto(new URL("/compare" + suffix, site).href, { waitUntil: "networkidle" });
const box = loc => loc.evaluate(el => {
  const { top, bottom, left, right } = el.getBoundingClientRect();
  return { top, bottom, left, right };
});
async function visible(page, loc, below = 0) {
  const { width, height } = page.viewportSize(), b = await box(loc);
  assert.ok(b.top >= below - 1 && b.bottom <= height + 1 && b.left >= -1 && b.right <= width + 1, JSON.stringify(b));
}
async function lastItem(page) {
  const dialog = sheet(page);
  await dialog.evaluate(el => el.scrollTop = el.scrollHeight);
  const bar = await box(dialog.locator(".bar")), last = dialog.locator(".cos label").last();
  await visible(page, last, bar.bottom);
  assert.ok((await box(last)).bottom <= (await box(dialog)).bottom + 1);
}

const CHECKS = {
  compare: {
    "leaving a slow request cannot replace the next visit's results": async page => {
      let release, calls = 0;
      const delayed = new Promise(resolve => { release = resolve; });
      await page.route("**/compare/data", async route => {
        if (++calls > 1) return route.continue();
        await delayed;
        await route.fulfill({ status: 503, body: "" }).catch(() => {}); // aborted on leaving
      });
      await page.setViewportSize(desktop);
      await page.goto(new URL("/compare", site).href);
      await page.locator(".begin li").last().locator("button").first().click();
      await sheet(page).getByText("Loading models…").waitFor();
      await close(page);
      await page.locator(".site a[href='/']").click();
      await page.waitForURL(new URL("/", site).href);
      await page.locator(".site a[href='/compare']").click();
      await page.locator(".begin li").last().locator("button").first().click();
      await sheet(page).locator(".cos label").first().waitFor();
      release();
      await page.waitForLoadState("networkidle");
      assert.equal(calls, 2);
      assert.ok(await sheet(page).locator(".cos label").count());
      // Next's route announcer is also an alert.
      assert.equal(await page.locator(".atlas [role=alert]").count(), 0);
      await sheet(page).locator(".cos input").first().check();
      await sheet(page).getByText("1 model chosen").waitFor();
    },
    "slow model list, interrupted download and retry keep the evaluations": async page => {
      let release, calls = 0;
      const delayed = new Promise(resolve => { release = resolve; });
      await page.route("**/compare/data", async route => {
        calls++;
        if (calls === 1) { await delayed; return route.abort(); }
        if (calls === 2) return route.fulfill({ body: '{"planner":', contentType: "application/json" });
        if (calls === 3) {
          const partial = await (await route.fetch()).json();
          partial.planner.entries.pop();
          return route.fulfill({ json: partial });
        }
        return route.continue();
      });
      await page.goto(new URL("/compare?category=reports", site).href);
      await page.locator(".begin").waitFor();
      await page.locator(".dock .pick").click();
      await shot(page, "evaluations-first-390");
      await sheet(page).locator(".cos input").first().check();
      await lastItem(page);
      await shot(page, "evaluations-end-390");
      await close(page);
      await page.locator(".dock .pick").click();
      await sheet(page).getByText("Loading models…").waitFor();
      await shot(page, "loading-390");
      release();
      await button(sheet(page), "Try again").waitFor();
      await shot(page, "failed-390");
      await button(sheet(page), "Try again").click();
      await close(page);
      await button(page, "Try again").click();
      await button(page, "Try again").click();
      await page.locator(".dock .pick").click();
      await sheet(page).locator(".cos label").first().waitFor();
      assert.equal(calls, 4);
      assert.match(await page.locator(".begin p").first().innerText(), /\.$/);
    },
    "keyboard, bulk selection, stars and the last item at 320": async page => {
      await open(page);
      const { models } = await (await page.request.get(new URL("/compare/data", site).href)).json();
      const length = m => m.name.length + m.setting.length;
      const longest = models.reduce((a, b) => length(a) > length(b) ? a : b);
      await page.evaluate(key => localStorage.setItem("model-benchmarks:model-favorites:v1", JSON.stringify({ version: 1, identities: [key, key, "retired"] })), longest.key);
      await page.reload();
      await button(page, "Use my 1 starred").waitFor();
      await page.locator(".dock .pick").click();
      const labels = sheet(page).locator(".cos label");
      const names = await labels.allTextContents();
      await labels.nth(names.indexOf(names.reduce((a, b) => a.length > b.length ? a : b))).locator("input").check();
      await close(page);
      await button(page, "Use my 1 starred").click();
      await page.setViewportSize({ width: 320, height: 640 });
      await page.locator(".rows .row").waitFor();
      assert.ok(await page.locator(".dock .pick").evaluate(el => [...el.children].every(child => child.scrollWidth <= child.clientWidth)));
      await shot(page, "longest-320");
      await page.locator(".rows b button").click();
      await visible(page, sheet(page).locator("table"));
      await shot(page, "why-longest-320");
      await close(page);
      await button(page, "Models").click();
      const hintFits = await sheet(page).locator("input[type=search]").evaluate(input => {
        const style = getComputedStyle(input), ctx = document.createElement("canvas").getContext("2d");
        ctx.font = style.font;
        return ctx.measureText(input.placeholder).width < input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 24;
      });
      assert.ok(hintFits, "the model search hint fits beside the search and clear icons");
      await shot(page, "models-first-320");
      assert.ok(await sheet(page).evaluate(el => el.scrollWidth <= el.clientWidth), "model names fit at 320");
      await lastItem(page);
      await shot(page, "models-end-320");
      const dialog = sheet(page), input = dialog.locator("input[type=search]");
      assert.equal(await dialog.locator(".cos input").count(), models.length);
      await dialog.evaluate(el => el.scrollTop = 0);
      await button(dialog, "Remove all").click();
      await button(dialog, "Add all").click();
      assert.equal(await dialog.locator("input:checked").count(), models.length);
      await button(dialog, "Remove all").click();
      await page.setViewportSize({ width: 390, height: 420 });
      await input.fill(" gPt, GPT, anthropic ");
      const count = await dialog.locator(".cos label").count();
      assert.ok(count > 60);
      await visible(page, input, (await box(dialog.locator(".bar"))).bottom);
      await visible(page, button(dialog, "Done"));
      await visible(page, dialog.locator(".cos label").first());
      await shot(page, "keyboard-390");
      await button(dialog, `Add ${count} matches`).click();
      assert.equal(await dialog.locator("input:checked").count(), count);
      await button(dialog, `Remove ${count} matches`).click();
      assert.equal(await dialog.locator("input:checked").count(), 0);
      await input.fill("zzzz-nonexistent");
      await dialog.getByText(/No models match/).waitFor();
    },
    "weights, order, full coverage and dock through a resize": async page => {
      await open(page);
      await prepareCompare(page, "live");
      const dialog = sheet(page);
      assert.ok(await page.locator(".row.part").count());
      assert.equal(await page.locator(".row.part .n").first().innerText(), "–");
      assert.equal(await page.locator(".row.part .s").last().innerText(), "–");
      assert.match(await page.locator(".row.part .far").first().innerText(), /Ranked in 1 of 2/);
      for (const width of [960, 1024, 1119, 390]) {
        await page.setViewportSize({ width, height: width === 390 ? 420 : 768 });
        for (const [trigger, content] of [[".pick", ".ws"], ["text=Models", ".cos"], ["text=Order", ".pickrow"]]) {
          await page.locator(".dock").locator(trigger).click();
          await dialog.locator(content).waitFor();
          await close(page);
        }
      }
      await page.locator(".dock .pick").click();
      const first = dialog.locator("input").first();
      await first.fill("10");
      await visible(page, first, (await box(dialog.locator(".bar"))).bottom);
      await visible(page, dialog.locator(".sum"));
      await visible(page, button(dialog, "Done"));
      await shot(page, "weights-keyboard-390");
      await close(page);
      await page.setViewportSize(desktop);
      const inputs = page.locator(".side input");
      const initial = await page.locator(".rows .row").evaluateAll(els => els.map(el => el.querySelector(".nm").textContent));
      const save = button(page, "Save");
      assert.ok(await save.isDisabled());
      for (const value of ["", "-5", "12.50", "0"]) {
        await inputs.first().fill(value);
        assert.equal(await inputs.first().inputValue(), value);
        assert.ok(await inputs.first().evaluate(el => el === document.activeElement));
        assert.ok(await save.isDisabled());
      }
      const moved = await page.locator(".rows .row").evaluateAll(els => els.map(el => el.querySelector(".nm").textContent));
      assert.notDeepEqual(moved, initial);
      assert.equal(await page.locator(".row.part").count(), 1);
      await inputs.last().fill("0");
      assert.equal(await page.locator(".rows .row").count(), 0);
      await button(page, "Scale all to 100%").click();
      assert.ok(await save.isEnabled());
      await inputs.first().fill("10");
      await button(page, "Scale all to 100%").click();
      assert.equal(await inputs.evaluateAll(els => els.reduce((n, el) => n + Number(el.value), 0)), 100);
      await button(page, "Make them equal").click();
      await page.locator(".tools select").selectOption("cost");
      assert.ok(await page.locator(".flat .row").count());
      await page.locator(".tick input").check();
      assert.equal(await page.locator(".part").count(), 0);
      await page.setViewportSize(phone);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      assert.ok((await box(page.locator("footer p"))).bottom <= (await box(page.locator(".dock"))).top);
      await shot(page, "end-390");
      await page.locator(".dock .pick").click();
      await button(dialog, "Change evaluations").click();
      await lastItem(page);
      await close(page);
      await button(page, "Start over").click();
      await page.locator(".begin").waitFor();
    },
    "why links, pick, model and Back with no speculative model requests": async page => {
      const requests = [];
      page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/models/")) requests.push(request.url()); });
      await open(page);
      await prepareCompare(page, "live");
      const best = page.locator(".rows .row.first b button"), dialog = sheet(page);
      await best.click();
      await button(dialog, "Make it your pick").click();
      assert.equal(await page.locator(".tag").innerText(), "Your pick");
      await best.click();
      const before = await page.locator(".rows").innerText();
      await shot(page, "why-390");
      const status = await dialog.getByText("Your pick", { exact: true }).evaluate(el => ({
        button: el.matches("button"), opacity: getComputedStyle(el).opacity, fill: getComputedStyle(el.querySelector(".ic")).fill,
      }));
      assert.deepEqual(requests, []);
      await dialog.getByText("See all its ranks").click();
      await page.waitForURL("**/models/*");
      await page.goBack();
      await best.waitFor();
      assert.equal(await page.locator(".rows").innerText(), before);
      await shot(page, "back-390");
      // Measure the lettering, not the line boxes. The pick adds a third line under the name.
      const alignment = await page.locator(".rows .first").evaluate(row => {
        function textBox(selector) {
          const range = document.createRange();
          range.selectNodeContents(row.querySelector(selector));
          return range.getBoundingClientRect();
        }
        const name = textBox("b button"), score = textBox(".s");
        return { offset: Math.round(score.top - name.top), gap: Math.round(score.left - name.right) };
      });
      const note = await page.locator(".rows .note.plain").first().innerText();
      assert.deepEqual({
        ...status, aligned: Math.abs(alignment.offset) <= 2, space: alignment.gap >= 12,
        explainsScore: /100 means/.test(await page.locator(".say").innerText()),
        explainsSymbols: /ring/i.test(note) && /dash/i.test(note),
      }, {
        button: false, opacity: "1", fill: "none", aligned: true, space: true, explainsScore: true, explainsSymbols: true,
      }, JSON.stringify(alignment));
      await best.click();
      const link = dialog.locator("tbody a").last(), href = await link.getAttribute("href");
      assert.match(href, /^\/leaderboards\//);
      await link.click();
      await page.waitForURL(new URL(href, site).href);
      await page.goto(new URL("/compare#methodology", site).href);
      await page.locator("#methodology[open]").waitFor();
      await shot(page, "methodology-390");
    },
  },
};

const { values } = parseArgs({ options: { only: { type: "string" }, webkit: { type: "boolean" } } });
const { browser, blocked } = await openBrowser(values.webkit ? "webkit" : "chromium");
try {
  await mkdir(folder, { recursive: true });
  for (const group of values.only?.split(",") ?? Object.keys(CHECKS)) {
    for (const [name, check] of Object.entries(CHECKS[group])) {
      const context = await browser.newContext({ viewport: phone, reducedMotion: "reduce" });
      try {
        const page = await context.newPage(), errors = [];
        page.on("pageerror", error => errors.push(error.message));
        page.setDefaultTimeout(7000);
        page.setDefaultNavigationTimeout(30000);
        await check(page);
        assert.deepEqual(errors, []);
        console.log("PASS", name);
      } catch (error) {
        console.error("FAIL", name, error);
        process.exitCode = 1;
      } finally { await context.close(); }
    }
  }
  assert.deepEqual(blocked, []);
} finally { await browser.close(); }
