// npm run site -- --run "node --import tsx scripts/seed-saved.ts && node scripts/check-saved.mjs --only compare,save,options,reload,delete,list,category" (add --webkit for Safari)
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { openBrowser } from "./browser.mjs";
import { prepareCompare } from "./compare-states.mjs";
import { WIDTHS } from "./shoot.mjs";
import localHost from "./local-host.cjs";

const site = process.env.BASE_URL;
if (!site || !localHost.isLocalHost(new URL(site).hostname)) throw Error("Start this through scripts/site.mjs");
const folders = new WeakMap(); // where each page's pictures go
const FOLDERS = { list: "redesign/shots/3.5", compare: "redesign/shots/3.3", save: "redesign/shots/3.4a", options: "redesign/shots/3.4b", reload: "redesign/shots/3.F1", delete: "redesign/shots/3.F3", category: "redesign/shots/3.F5" };
const phone = { width: 390, height: 844 }, desktop = { width: 1440, height: 900 };
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const sheet = page => page.locator("dialog[open]");
const close = page => sheet(page).locator(".bar button").click();
const shot = async (page, name) => {
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${folders.get(page)}/${name}${values.webkit ? "-webkit" : ""}.png` });
};
async function views(page, name) {
  for (const size of WIDTHS) {
    const [width, height] = size.split("x").map(Number);
    await page.setViewportSize({ width, height });
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      await noSideways(page);
      await shot(page, `${name}-${width}-${colorScheme}`);
    }
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const last = page.locator(".rows .row, .keep").last(), foot = page.locator("footer p");
    if (width < 1120) {
      const dock = page.locator(".dock");
      await apart(page, [last, dock], [foot, dock]);
    } else {
      const side = page.locator(".side");
      await apart(page, [last, side], [page.locator("footer"), side]);
    }
    await shot(page, `${name}-end-${width}-dark`);
    await page.evaluate(() => scrollTo(0, 0));
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize(phone);
}
/** Ready once it asks for its models. Not when the network is quiet: from the second visit on, Chromium refreshes its own copy too, which takes 30 seconds to end. */
const open = (page, suffix = "") => Promise.all([page.waitForRequest("**/compare/data"), page.goto(new URL("/compare" + suffix, site).href)]);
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

async function centeredAction(page) {
  const action = sheet(page).locator(".bar button");
  await visible(page, action);
  const balance = await action.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect(), button = el.getBoundingClientRect();
    return (text.left - button.left) - (button.right - text.right);
  });
  assert.ok(Math.abs(balance) <= 2, `sheet action padding differs by ${balance}px`);
}

const API = "**/api/suitability/**";
const toast = page => page.locator(".toast");
const field = (page, name) => sheet(page).locator(`[name=${name}]`);
const names = page => page.locator(".rows .row .nm").evaluateAll(els => els.map(el => el.textContent));
const comparisonId = page => /\/saved\/([^/]+)$/.exec(page.url())[1];
const stored = async (page, id) => (await page.request.get(new URL(`/api/suitability/tasks?taskId=${id}`, site).href)).json();
/** A comparison of two evaluations and a few models, ready to save, with the sheet open. */
async function startSave(page, suffix = "") {
  await open(page, suffix);
  await prepareCompare(page, "live");
  await button(page, "Save").click();
}
/** Fills the sheet, presses the button and waits for the comparison's own page. */
async function finishSave(page, title, press = "Save", said = "Saved.") {
  await field(page, "title").fill(title);
  await field(page, "request").fill("Work out what the client needs");
  await button(sheet(page), press).click();
  await toast(page).getByText(said, { exact: true }).waitFor(); // first: it stays for 3 seconds only
  await page.waitForURL("**/saved/*");
  await page.locator(".rows .row").first().waitFor();
}
/** Saves while the server is down. */
async function finishBrowser(page, title) {
  await field(page, "title").fill(title);
  await field(page, "request").fill("Work out what the client needs");
  await button(sheet(page), "Save").click();
  await page.waitForURL("**/saved/*");
  await page.locator(".strip").waitFor();
}
const strip = (page, text) => page.locator(".strip", { hasText: text });
const openOptions = page => page.locator("button:visible", { hasText: "Options" }).click();
const askDelete = async page => { await openOptions(page); await button(sheet(page), "Delete").click(); };
/** Confirms the open question and checks the message during navigation. */
async function deleteShown(page, title) {
  await page.evaluate(() => new MutationObserver(() => { sessionStorage.said = document.querySelector(".toast")?.textContent || sessionStorage.said; })
    .observe(document.body, { subtree: true, childList: true, characterData: true }));
  await button(sheet(page), "Delete").click();
  await page.waitForURL("**/saved");
  assert.equal(await page.evaluate(() => sessionStorage.said), `Deleted “${title}”.`);
}
/** The page and its strips, whole at every size, in both modes. */
async function shootStrips(page, name) {
  for (const [size, viewport, colorScheme] of [["320", { width: 320, height: 640 }, "light"], ["390-dark", phone, "dark"], ["turned", { width: 844, height: 390 }, "light"], ["1180", { width: 1180, height: 820 }, "light"], ["1440-dark", desktop, "dark"]]) {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await noSideways(page);
    for (const one of await page.locator(".strip").all()) {
      const outer = await box(one), words = await box(one.locator("p")), action = await box(one.locator(".link"));
      assert.ok(words.left >= outer.left && words.right <= outer.right && words.bottom <= action.top + 1 && action.bottom <= outer.bottom && action.right <= outer.right, `${name} ${size} fits`);
      assert.ok(action.bottom - action.top >= 44);
    }
    await page.locator(".strip").first().evaluate(el => scrollTo(0, Math.max(0, el.getBoundingClientRect().top + scrollY - (innerHeight < 500 ? 90 : 320))));
    await shot(page, `strip-${name}-${size}`);
  }
  await page.setViewportSize(phone);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
}
/** Changes the stored comparison as someone on another device would. */
async function changeElsewhere(page, id, title) {
  const theirs = await stored(page, id);
  assert.ok((await page.request.post(new URL("/api/suitability/tasks", site).href, { data: { ...theirs, task: { ...theirs.task, title, updated_at: new Date(Date.now() + 1000).toISOString() } } })).ok());
}
const down = route => route.fulfill({ status: 503, json: { error: "The database is down." } });
/** Saves a comparison for everyone, then an edit of it in this browser only. */
async function editKeptHere(page, title, edited) {
  await startSave(page);
  await finishSave(page, title);
  const id = comparisonId(page);
  await button(page, "Edit").click();
  await page.waitForURL("**/edit");
  await button(page, "Save changes").click();
  await field(page, "title").fill(edited);
  await button(sheet(page), "Keep in this browser").click();
  await strip(page, /^Your latest changes are only in this browser/).waitFor();
  return id;
}
/** No two of these lie on each other. */
async function apart(page, ...pairs) {
  for (const [a, b] of pairs) {
    const [one, two] = [await box(a), await box(b)];
    assert.ok(one.bottom <= two.top + 1 || two.bottom <= one.top + 1 || one.right <= two.left + 1 || two.right <= one.left + 1, JSON.stringify([one, two]));
  }
}
const noSideways = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sticks out sideways");

const CHECKS = {
  compare: {
    "a menu opened while a comparison loads is still there when it has loaded": async page => {
      let answer;
      const asked = new Promise(resolve => { answer = resolve; });
      await page.route(url => url.pathname === "/api/suitability/tasks" && url.searchParams.has("taskId"), async route => { await asked; await route.continue(); });
      await page.goto(new URL("/saved/sample-0", site).href);
      await page.getByText("Loading…").waitFor();
      const menu = page.locator(".dock").getByRole("button", { name: "Menu", exact: true });
      await menu.click();
      await sheet(page).getByRole("link", { name: "Rankings" }).waitFor();
      answer();
      await page.locator("h1", { hasText: "Business Idea" }).waitFor();
      await sheet(page).getByRole("link", { name: "Rankings" }).waitFor();
      assert.ok(await page.evaluate(() => document.activeElement.closest("dialog[open]")), "the focus is in the menu");
      await shot(page, "menu-after-loading-390");
      await page.keyboard.press("Escape");
      await sheet(page).waitFor({ state: "detached" });
      assert.ok(await menu.evaluate(el => el === document.activeElement), "the focus is back on Menu");
      // Going somewhere from the menu, and back, leaves it closed.
      await menu.click();
      await sheet(page).getByRole("link", { name: "Personality" }).click();
      await page.waitForURL("**/personality");
      await page.goBack();
      await page.locator("h1", { hasText: "Business Idea" }).waitFor();
      assert.equal(await sheet(page).count(), 0);
      // Back with the menu open closes it too.
      await page.goto(new URL("/personality", site).href);
      await page.locator(".dock").getByRole("button", { name: "Menu", exact: true }).click();
      await sheet(page).getByRole("link", { name: "Saved" }).click();
      await page.waitForURL("**/saved");
      await page.locator(".dock").getByRole("button", { name: "Menu", exact: true }).click();
      await sheet(page).waitFor();
      await page.goBack();
      await page.waitForURL("**/personality");
      await page.locator("h1", { hasText: "Expressiveness" }).waitFor();
      assert.equal(await sheet(page).count(), 0);
    },
    "3.F6 sheet buttons stay centred on rankings, a saved match and its edit": async page => {
      for (const [name, path, opener] of [
        ["filters", "/", () => page.locator(".dock button", { hasText: "Filter" })],
        ["match", "/saved/sample-0", () => page.locator(".rows .row b button").first()],
        ["edit", "/saved/sample-0/edit", () => button(page, "Save changes")],
      ]) {
        await page.setViewportSize(phone);
        await page.goto(new URL(path, site).href, { waitUntil: "networkidle" });
        await opener().press("Enter");
        const action = sheet(page).locator(".bar button");
        await action.focus();
        for (const size of WIDTHS) {
          const [width, height] = size.split("x").map(Number);
          await page.setViewportSize({ width, height });
          for (const colorScheme of ["light", "dark"]) {
            await page.emulateMedia({ colorScheme });
            await centeredAction(page);
            await shot(page, `sheet-${name}-${width}-${colorScheme}`);
          }
        }
      }
    },
    "3.F6 Back keeps the sheet category, including No category, over the link": async page => {
      const [a, b] = await (await page.request.get(categoriesAt)).json();
      await startSave(page, "?category=" + a.id);
      const category = field(page, "category");
      assert.equal(await category.inputValue(), a.id);
      for (const choice of [b.id, ""]) {
        await category.selectOption(choice);
        await close(page);
        await page.locator(".rows .first b button").click();
        await sheet(page).getByText("See all its ranks").click();
        await page.waitForURL("**/models/*");
        await page.goBack();
        await button(page, "Save").click();
        await category.locator(`option[value="${b.id}"]`).waitFor({ state: "attached" });
        assert.equal(await category.inputValue(), choice);
      }
    },
    "3.F6 Compare refreshes models for an evaluation published since opening Saved": async page => {
      await page.setViewportSize(desktop);
      // The first server page and its ranks predate Terminal-Bench. Navigate within the tab
      // so Compare gets today's choices but still has yesterday's in-memory model list.
      const data = await (await page.request.get(new URL("/compare/data", site).href)).json();
      const { id } = data.planner.evaluations.find(e => e.id.startsWith("terminal-bench"));
      const oldData = JSON.stringify(data).replaceAll(id, "retired");
      await page.route("**/saved/sample-0", async route => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replaceAll(id, "retired") });
      });
      let calls = 0;
      await page.route("**/compare/data", route => ++calls === 1 ? route.fulfill({ contentType: "application/json", body: oldData }) : route.continue());
      await page.goto(new URL("/saved/sample-0", site).href);
      await page.locator(".rows .row").first().waitFor();
      await page.waitForLoadState("networkidle");
      assert.equal(calls, 1);
      await page.locator(".site a[href='/compare']").click();
      await prepareCompare(page, "live");
      assert.equal(calls, 2);
      await page.locator(".rows .first .s").waitFor();
    },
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
      await centeredAction(page);
      await shot(page, "end-evaluations-390");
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
      const measure = () => page.locator(".rows .first").evaluate(row => {
        function textBox(selector) {
          const range = document.createRange();
          range.selectNodeContents(row.querySelector(selector));
          return range.getBoundingClientRect();
        }
        const name = textBox("b button"), score = textBox(".s");
        return { offset: Math.round(score.top - name.top), gap: Math.round(score.left - name.right) };
      });
      const alignment = await measure();
      const note = await page.locator(".rows .note.plain").first().innerText();
      assert.deepEqual({
        ...status, aligned: Math.abs(alignment.offset) <= 2, space: alignment.gap >= 12,
        explainsScore: /100 means/.test(await page.locator(".say").innerText()),
        explainsSymbols: /ring/i.test(note) && /dash/i.test(note),
      }, {
        button: false, opacity: "1", fill: "none", aligned: true, space: true, explainsScore: true, explainsSymbols: true,
      }, JSON.stringify(alignment));
      if (await best.textContent() === "Claude Opus 5.6") {
        const lines = await best.evaluate(el => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return new Set([...range.getClientRects()].map(rect => rect.top)).size;
        });
        assert.equal(lines, 1, "the picked name fits in one line at 390 px");
      }
      await page.setViewportSize({ width: 320, height: 640 });
      const narrow = await measure();
      assert.ok(Math.abs(narrow.offset) <= 2 && narrow.gap >= 12, JSON.stringify(narrow));
      await shot(page, "picked-320");
      await views(page, "picked");
      const last = page.locator(".rows .row").last();
      await last.locator("b button").click();
      await button(dialog, "Make it your pick").click();
      await last.locator(".tag").waitFor();
      await last.locator(".st").press("Shift+Tab");
      const ring = await last.locator("b button").evaluate(el => {
        const style = getComputedStyle(el);
        return el.matches(":focus-visible") && parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      });
      assert.ok(ring > 0 && ring <= 2, "the focus ring stays clear of the company below");
      const clearance = await last.evaluate(row => {
        const button = row.querySelector("b button"), bounds = button.getBoundingClientRect();
        const label = document.createRange();
        label.selectNodeContents(button);
        const text = label.getBoundingClientRect();
        return Math.min(text.left - bounds.left, bounds.right - text.right, row.querySelector(".co").getBoundingClientRect().top - bounds.bottom);
      });
      assert.ok(clearance >= 3, `the name and company need space around the ring, got ${clearance}px`);
      await last.evaluate(el => el.scrollIntoView({ block: "center" }));
      await visible(page, last);
      await apart(page, [last, page.locator(".dock")]);
      await shot(page, "picked-last-390");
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

CHECKS.save = {
  "create, edit, new pick and order are right after a reload, a link and Back": async page => {
    const category = `Reports ${Date.now()}`;
    await startSave(page);
    assert.ok(await field(page, "title").evaluate(el => el === document.activeElement), "the sheet starts at the name");
    await field(page, "category").selectOption("+");
    await field(page, "newCategory").fill(category);
    await finishSave(page, "Client reports");
    const id = comparisonId(page), list = await names(page);
    assert.equal(await page.title(), "Client reports – Model Atlas");
    await shot(page, "created-390");
    await page.reload();
    await page.locator(".rows .row").first().waitFor();
    assert.deepEqual(await names(page), list);
    let copy = await stored(page, id);
    assert.deepEqual([copy.task.title, copy.category_name, copy.task.implementor_model_id], ["Client reports", category, null]);
    const all = await (await page.request.get(new URL("/api/suitability/categories", site).href)).json();
    assert.equal(all.filter(c => c.name === category).length, 1);

    // The pick, straight from the list. It is only announced once it is stored.
    const second = page.locator(".rows .row").nth(1), name = await second.locator("b button").innerText();
    await second.locator("b button").click();
    await button(sheet(page), "Make it your pick").click();
    await toast(page).getByText("is now your pick").waitFor();
    await page.reload();
    await page.locator(".row", { hasText: "Your pick" }).getByText(name).waitFor();
    assert.ok((await stored(page, id)).task.implementor_model_id);

    // The order stays after another pick and a visit to a model.
    await page.setViewportSize(desktop);
    await page.locator(".tools select").selectOption("cost");
    await page.locator(".tick input").check();
    const ordered = await names(page);
    await page.locator(".rows b button").first().click();
    await button(sheet(page), "Make it your pick").click();
    await toast(page).getByText("is now your pick").waitFor();
    await page.locator(".rows b button").first().click();
    await sheet(page).getByText("See all its ranks").click();
    await page.waitForURL("**/models/*");
    assert.match(await page.locator(".back").innerText(), /Client reports/);
    await page.goBack();
    await page.locator(".rows .row").first().waitFor();
    assert.equal(await page.locator(".tools select").inputValue(), "cost");
    assert.ok(await page.locator(".tick input").isChecked());
    assert.deepEqual((await names(page)).map(n => n.replace("Your pick", "")), ordered.map(n => n.replace("Your pick", "")));

    // Edit: a weight and the name. The category and pick are still chosen.
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await page.waitForURL("**/edit");
    await page.locator(".side input").first().fill("80");
    await page.locator(".side input").last().fill("20");
    await button(page, "Save changes").click();
    assert.equal(await field(page, "category").locator("option:checked").innerText(), category);
    await field(page, "title").fill("Client reports, second try");
    await button(sheet(page), "Save for everyone").click();
    await page.waitForURL(`**/saved/${id}`);
    await page.getByRole("heading", { name: "Client reports, second try" }).waitFor();
    await page.reload();
    await page.getByRole("heading", { name: "Client reports, second try" }).waitFor();
    copy = await stored(page, id);
    assert.deepEqual(copy.task.evaluation_weights.map(w => w.weight), [80, 20]);
    assert.ok(copy.task.implementor_model_id);
    assert.equal(copy.category_name, category);
    assert.deepEqual(await page.locator(".side output").allInnerTexts(), ["80%", "20%"]);

    // A link to a category has it chosen in the sheet.
    await page.setViewportSize(phone);
    await startSave(page, `?category=${copy.category_id}`);
    await page.waitForFunction(name => document.querySelector("dialog[open] [name=category]")?.selectedOptions[0].text === name, category);
  },
  "every model against every evaluation, in this browser and shared": async page => {
    await page.setViewportSize(desktop);
    await open(page);
    await page.locator(".begin button").first().click();
    for (const input of await sheet(page).locator(".cos input").all()) await input.check();
    await close(page);
    await button(page, "Choose models").click();
    await button(sheet(page), "Add all").click();
    await close(page);
    await button(page, "Scale all to 100%").click().catch(() => {});
    const list = await names(page), asked = [];
    await button(page, "Save").click();
    await field(page, "category").locator("option").nth(1).waitFor({ state: "attached" });
    await page.waitForLoadState("networkidle");
    page.on("request", request => { if (request.method() !== "GET") asked.push(request.url()); });
    await finishSave(page, "Everything, kept here", "Keep in this browser", "Saved in this browser.");
    assert.deepEqual(asked, []);
    await page.reload();
    await page.locator(".rows .row").first().waitFor();
    assert.deepEqual(await names(page), list);
    assert.match(await page.locator(".side .small").innerText(), /Saved in this browser/);
    const id = comparisonId(page);
    assert.equal((await stored(page, id)).error, "This shared task could not be found.");
    // The same one, now for everyone.
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await button(page, "Save changes").click();
    page.setDefaultTimeout(60_000);
    await button(sheet(page), "Save for everyone").click();
    await toast(page).getByText("Saved.", { exact: true }).waitFor();
    await page.waitForURL(`**/saved/${id}`);
    await page.reload();
    await page.locator(".rows .row").first().waitFor();
    assert.deepEqual(await names(page), list);
    assert.equal((await stored(page, id)).task.candidate_model_ids.length, list.length);
    assert.doesNotMatch(await page.locator(".side .small").innerText(), /this browser/);
  },
  "with the server failing, it says only this browser has it, and a reload still shows it": async page => {
    await startSave(page);
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route(API, async route => {
      if (route.request().method() === "POST") await held;
      await route.fulfill({ status: 503, json: { error: "Down." } });
    });
    await field(page, "title").fill("Offline notes");
    await field(page, "request").fill("Summarise");
    await button(sheet(page), "Save").click();
    await button(sheet(page), "Saving…").waitFor();
    assert.equal(await toast(page).count(), 0);
    await shot(page, "saving-390");
    release();
    await page.waitForURL("**/saved/*");
    await strip(page, /^It couldn’t be shared, so for now it’s only in this browser\. Down\./).waitFor();
    assert.equal(await toast(page).count(), 0);
    await shot(page, "browser-only-390");
    await page.reload();
    await page.getByRole("heading", { name: "Offline notes" }).waitFor();
    // Then the server is back, and the same comparison is shared.
    await page.unroute(API);
    await page.reload();
    await button(page, "Edit").click();
    await button(page, "Save changes").click();
    await sheet(page).getByText(/^Anyone who opens this site/).waitFor(); // there is no shared one yet
    await button(sheet(page), "Save for everyone").click();
    await page.waitForURL(url => !url.pathname.endsWith("/edit"));
    await toast(page).getByText("Saved.", { exact: true }).waitFor();
    assert.equal((await stored(page, comparisonId(page))).task.title, "Offline notes");
  },
  "a new category that can't be added, and nothing at all that can be saved, keep what was typed": async page => {
    await page.addInitScript(() => { if (sessionStorage.full) Object.defineProperty(window, "indexedDB", { get() { throw new Error("Storage is off."); } }); });
    await open(page);
    await page.evaluate(() => { sessionStorage.full = "1"; });
    await startSave(page);
    await page.route(API, route => route.fulfill({ status: 503, json: { error: "The database is down." } }));
    await field(page, "title").fill("Typed name");
    await field(page, "request").fill("Typed job");
    await field(page, "category").selectOption("+");
    await field(page, "newCategory").fill("Typed category");
    await button(sheet(page), "Save").click();
    await sheet(page).getByText(/category couldn’t be added/).waitFor();
    assert.equal(await field(page, "newCategory").inputValue(), "Typed category");
    await field(page, "category").selectOption("");
    for (const press of ["Save", "Keep in this browser"]) {
      await button(sheet(page), press).click();
      await sheet(page).getByText(/^It couldn’t be saved\./).waitFor();
      await button(sheet(page), press).waitFor();
    }
    await visible(page, sheet(page).getByText(/^It couldn’t be saved\./));
    await shot(page, "not-saved-390");
    assert.equal(await toast(page).count(), 0);
    await close(page);
    await button(page, "Save").click();
    assert.deepEqual([await field(page, "title").inputValue(), await field(page, "request").inputValue()], ["Typed name", "Typed job"]);
    // Categories failing has its own line, and a way to try again.
    await page.reload();
    await startSave(page);
    await sheet(page).getByText("Categories didn’t load.").waitFor();
    await shot(page, "no-categories-390");
    await page.unroute(API);
    await button(sheet(page), "Try again").click();
    await sheet(page).getByText("Categories didn’t load.").waitFor({ state: "detached" });
  },
  "what is missing is marked, explained and focused, and a browser copy can't make a category": async page => {
    const sent = [];
    await startSave(page);
    page.on("request", request => { if (request.url().includes("/api/")) sent.push(request.url()); });
    await page.waitForLoadState("networkidle");
    sent.length = 0;
    const focused = name => field(page, name).evaluate(el => el === document.activeElement && el.getAttribute("aria-invalid") === "true");
    await button(sheet(page), "Save").click();
    assert.ok(await focused("title"));
    await sheet(page).getByText("Give it a name first.").waitFor();
    await shot(page, "missing-390");
    await field(page, "title").fill("  Named  ");
    await field(page, "title").press("Enter");
    assert.ok(await focused("request"));
    assert.equal(await sheet(page).getByText("Give it a name first.").count(), 0);
    await field(page, "request").fill("A job");
    await field(page, "category").selectOption("+");
    await button(sheet(page), "Save").click();
    assert.ok(await focused("newCategory"));
    await field(page, "newCategory").fill("Mine");
    await button(sheet(page), "Keep in this browser").click();
    assert.ok(await focused("category"));
    await shot(page, "category-browser-390");
    assert.deepEqual(sent, []);
    await field(page, "category").selectOption("");
    const download = page.waitForEvent("download");
    await button(sheet(page), "Backup").click();
    assert.match((await download).suggestedFilename(), /^task-comparison-.+\.json$/);
    await button(sheet(page), "Keep in this browser").click();
    await page.waitForURL("**/saved/*");
    await page.getByRole("heading", { name: "Named", exact: true }).waitFor();
    // Saved, so a new comparison starts empty.
    await page.locator("footer a[href='/compare']").click();
    await page.locator(".begin").waitFor();
  },
  "leaving, Back, unknown and failed addresses": async page => {
    await startSave(page);
    await finishSave(page, "Stays as it was");
    const id = comparisonId(page), address = page.url();
    const edit = async () => { await button(page, "Edit").click(); await page.waitForURL("**/edit"); await page.locator(".dock .pick").click(); };
    await edit();
    await sheet(page).locator("input").first().fill("70");
    await close(page);
    await shot(page, "edit-changed-390");
    // Back from a model, the unsaved change is still there.
    await page.locator(".rows b button").first().click();
    await sheet(page).getByText("See all its ranks").click();
    await page.waitForURL("**/models/*");
    await page.goBack();
    await page.waitForURL("**/edit");
    await page.locator(".dock .pick").click();
    assert.equal(await sheet(page).locator("input").first().inputValue(), "70");
    await close(page);
    await page.getByText("Leave without saving").click();
    await page.waitForURL(address);
    await page.locator(".dock .pick").click();
    assert.equal(await sheet(page).locator("output").first().innerText(), "50%");
    await close(page);
    await edit();
    assert.equal(await sheet(page).locator("input").first().inputValue(), "50");
    await close(page);

    const nothing = page.getByRole("heading", { name: "There’s nothing here" });
    await page.goto(new URL("/saved/no-such-one", site).href);
    await nothing.waitFor();
    await page.goto(new URL("/saved/no-such-one/edit", site).href);
    await nothing.waitFor();
    for (const bad of ["/saved/%ZZ", "/saved/%FF/edit", "/saved/a%20b", "/saved/x/y"])
      assert.equal((await page.request.get(new URL(bad, site).href)).status(), 404, bad);

    await page.route(API, route => route.abort());
    await page.goto(address);
    await button(page, "Try again").waitFor();
    await shot(page, "down-390");
    await page.unroute(API);
    await button(page, "Try again").click();
    await page.getByRole("heading", { name: "Stays as it was" }).waitFor();
    // A pick the server refuses goes back, and says so.
    await page.route(API, route => route.fulfill({ status: 503, json: { error: "Down." } }));
    await page.locator(".rows b button").first().click();
    await button(sheet(page), "Make it your pick").click();
    await toast(page).getByText("That pick couldn’t be saved. Try again.").waitFor();
    assert.equal(await page.locator(".tag").count(), 0);
    assert.equal((await stored(page, id)).task.implementor_model_id, null);
  },
  "someone else's change while editing: the edit becomes a copy, and theirs stays": async page => {
    await startSave(page);
    await finishSave(page, "Shared by two");
    const id = comparisonId(page);
    await button(page, "Edit").click();
    await page.waitForURL("**/edit");
    await button(page, "Save changes").click();
    await field(page, "title").fill("Mine");
    const theirs = await stored(page, id), body = { ...theirs, task: { ...theirs.task, title: "Theirs", updated_at: new Date(Date.now() + 1000).toISOString() } };
    assert.ok((await page.request.post(new URL("/api/suitability/tasks", site).href, { data: body })).ok());
    await button(sheet(page), "Save for everyone").click();
    await page.getByRole("heading", { name: "Mine (browser copy)" }).waitFor();
    await strip(page, /yours was kept as a copy/).waitFor();
    assert.notEqual(comparisonId(page), id);
    await shot(page, "kept-as-copy-390");
    assert.equal((await stored(page, id)).task.title, "Theirs");
  },
  "closing the sheet while it saves and changing more keeps the later change, unsaved": async page => {
    const slow = `Slow one ${Date.now()}`;
    await startSave(page);
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route(API, async route => { if (route.request().method() === "POST") await held; await route.continue(); });
    await field(page, "title").fill(slow);
    await field(page, "request").fill("A job");
    await button(sheet(page), "Save").click();
    await button(sheet(page), "Saving…").dispatchEvent("click"); // a second press does nothing
    await close(page);
    await page.locator(".dock .pick").click();
    await sheet(page).locator("input").first().fill("60");
    await sheet(page).locator("input").last().fill("40");
    await close(page);
    release();
    await toast(page).getByText("Saved. What you changed since isn’t saved yet.").waitFor();
    assert.match(page.url(), /\/compare$/);
    await button(page, "Save").click();
    assert.equal(await field(page, "title").inputValue(), slow);
    await button(sheet(page), "Save").click();
    await page.waitForURL("**/saved/*");
    const list = await (await page.request.get(new URL("/api/suitability/tasks", site).href)).json(), mine = list.filter(row => row.task.title === slow);
    assert.equal(mine.length, 1, "one comparison, not two");
    assert.deepEqual(mine[0].task.evaluation_weights.map(w => w.weight), [60, 40]);
  },
  "a new category that comes back late stays with the comparison that asked, and is made once": async page => {
    const stamp = Date.now(), name = `Late ${stamp}`, second = `Late again ${stamp}`, first = `Asked ${stamp}`, held = [];
    const categories = async () => (await (await page.request.get(new URL("/api/suitability/categories", site).href)).json()).filter(c => c.name.startsWith("Late ") && c.name.endsWith(`${stamp}`));
    const list = async () => (await (await page.request.get(new URL("/api/suitability/tasks", site).href)).json()).filter(row => row.task.title.endsWith(`${stamp}`));
    // The category is made at once, and its answer waits until it's let go.
    await page.route("**/api/suitability/categories", async route => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch();
      await new Promise(resolve => held.push(resolve));
      await route.fulfill({ response });
    });
    const waiting = async () => { for (let tries = 0; !held.length; tries += 1) { assert.ok(tries < 200, "the category was asked for"); await page.waitForTimeout(50); } };
    const ask = async (title, category) => {
      await field(page, "title").fill(title);
      await field(page, "request").fill("A job");
      await field(page, "category").selectOption({ label: "New category…" });
      await field(page, "newCategory").fill(category);
      await button(sheet(page), "Save").click();
      await waiting();
      await close(page);
    };
    await startSave(page);
    await ask(first, name);
    await button(page, "Start over").click();
    await prepareCompare(page, "live");
    await button(page, "Save").click();
    // The next one's sheet is its own: free, empty, and still open after the first one's answer.
    assert.equal(await sheet(page).locator("[inert]").count(), 0);
    await field(page, "title").fill(`Next ${stamp}`);
    held.shift()();
    await toast(page).getByText("Saved.", { exact: true }).waitFor({ state: "attached" });
    assert.deepEqual([await field(page, "title").inputValue(), await field(page, "category").inputValue(), await field(page, "newCategory").count()], [`Next ${stamp}`, "", 0]);
    await field(page, "request").fill("Another job");
    await button(sheet(page), "Save").click();
    await page.waitForURL("**/saved/*");
    const [made, ...more] = await categories();
    assert.equal(more.length, 0);
    assert.deepEqual((await list()).map(row => [row.task.title, row.task.category_id ?? null]).sort(), [[first, made.id], [`Next ${stamp}`, null]]);

    // Left while it waits, and back on the same draft: the answer shows there, and saving again adds nothing.
    await page.locator("a[href='/compare']:visible").first().click();
    await page.waitForURL("**/compare");
    await prepareCompare(page, "live");
    await button(page, "Save").click();
    await ask(`Back ${stamp}`, second);
    await page.locator("a[href='/']:visible").first().click();
    await page.waitForURL(url => url.pathname === "/");
    await page.goBack();
    await button(page, "Save").click();
    assert.equal(await field(page, "title").inputValue(), `Back ${stamp}`);
    held.shift()();
    const { id } = (await categories()).find(c => c.name === second);
    await page.waitForFunction(id => document.querySelector("dialog[open] [name=category]")?.value === id, id);
    await button(sheet(page), "Save").click();
    await page.waitForURL("**/saved/*");
    assert.equal((await categories()).length, 2);
    assert.deepEqual((await list()).filter(row => row.task.title.startsWith("Back")).map(row => row.task.category_id), [id]);
  },
  "the longest and shortest names fit at 320, on a turned phone and with the keyboard up": async page => {
    const title = "Quarterly-reporting summaries for clients, regulators and the investment bankers", category = "Reports for clients, regulators and the investment committee";
    assert.deepEqual([title.length, category.length], [80, 60], "as long as the fields allow");
    await startSave(page);
    await field(page, "category").selectOption("+");
    await field(page, "newCategory").fill(category);
    await page.setViewportSize({ width: 320, height: 640 });
    await finishSave(page, title);
    assert.equal(await page.locator("h1").innerText(), title);
    await noSideways(page);
    await page.waitForTimeout(3300);
    await shot(page, "longest-320");
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await apart(page, [page.locator("footer p"), page.locator(".dock")]);
    await shot(page, "longest-end-320");
    await button(page, "Edit").click();
    await page.waitForURL("**/edit");
    await button(page, "Save changes").waitFor();
    await noSideways(page);
    await shot(page, "longest-edit-320");
    await button(page, "Save changes").click();
    await sheet(page).evaluate(el => el.scrollTop = el.scrollHeight);
    await visible(page, button(sheet(page), "Backup"));
    assert.ok(await sheet(page).evaluate(el => el.scrollWidth <= el.clientWidth));
    await shot(page, "longest-sheet-320");
    for (const [name, size] of [["turned", { width: 844, height: 390 }], ["keyboard", { width: 390, height: 420 }]]) {
      await close(page);
      await page.setViewportSize(size);
      await page.locator("button:visible", { hasText: "Save changes" }).first().click();
      await visible(page, field(page, "title"), (await box(sheet(page).locator(".bar"))).bottom);
      await shot(page, `sheet-${name}`);
      await sheet(page).evaluate(el => el.scrollTop = el.scrollHeight);
      await visible(page, button(sheet(page), "Backup"));
      await visible(page, button(sheet(page), "Cancel"));
      await shot(page, `sheet-${name}-end`);
    }
    await field(page, "title").fill("Pitch");
    await button(sheet(page), "Save for everyone").click();
    await page.getByRole("heading", { name: "Pitch", exact: true }).waitFor();
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForTimeout(3300);
    await shot(page, "shortest-320");
    await page.setViewportSize({ width: 1180, height: 820 });
    await shot(page, "long-category-1180");
  },
};

CHECKS.options = {
  "category, backup and delete are each right after a reload": async page => {
    const name = `Team ${Date.now()}`;
    const made = await (await page.request.post(new URL("/api/suitability/categories", site).href, { data: { name } })).json();
    await startSave(page);
    await finishSave(page, "Options one");
    const id = comparisonId(page);
    await page.waitForTimeout(3300);
    await openOptions(page);
    await sheet(page).getByRole("option", { name }).waitFor({ state: "attached" });
    await shot(page, "options-390");
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route("**/category", async route => { await held; await route.continue(); });
    const select = sheet(page).locator("select");
    await select.selectOption(made.id);
    await sheet(page).getByText("Saving…").waitFor();
    assert.equal(await sheet(page).getByText(/^Saved in/).count(), 0);
    release();
    await sheet(page).getByText(`Saved in “${name}”.`).waitFor();
    await shot(page, "options-moved-390");
    await page.setViewportSize(desktop);
    await shot(page, "options-1440");
    await page.setViewportSize({ width: 844, height: 390 });
    await sheet(page).evaluate(el => el.scrollTop = el.scrollHeight);
    await visible(page, button(sheet(page), "Delete"), (await box(sheet(page).locator(".bar"))).bottom);
    await shot(page, "options-turned-end");
    await page.setViewportSize(phone);
    let file = page.waitForEvent("download");
    await button(sheet(page), "Download a backup").click();
    assert.equal((await file).suggestedFilename(), `task-comparison-${id}.json`);
    await page.unroute("**/category");
    await page.reload();
    await page.locator(".rows .row").first().waitFor();
    assert.equal((await stored(page, id)).category_id, made.id);
    await openOptions(page);
    assert.equal(await sheet(page).locator("select").inputValue(), made.id);
    // One that fails goes back and says so.
    await page.route("**/category", down);
    await sheet(page).locator("select").selectOption("");
    await sheet(page).getByText("The category couldn’t be changed. Try again.").waitFor();
    assert.equal(await sheet(page).locator("select").inputValue(), made.id);
    await shot(page, "options-failed-390");
    await button(sheet(page), "Delete").click();
    await sheet(page).getByText("“Options one” will be deleted for everyone who uses this site. You can’t undo this.").waitFor();
    await shot(page, "delete-390");
    await page.setViewportSize(desktop);
    await shot(page, "delete-1440");
    await page.setViewportSize(phone);
    file = page.waitForEvent("download");
    await button(sheet(page), "Download a backup first").click();
    const chunks = [];
    for await (const chunk of await (await file).createReadStream()) chunks.push(chunk);
    assert.equal(JSON.parse(Buffer.concat(chunks).toString()).task.id, id);
    await close(page); // Cancel
    assert.equal((await stored(page, id)).task.title, "Options one");
    await askDelete(page);
    await deleteShown(page, "Options one");
    await page.goto(new URL(`/saved/${id}`, site).href);
    await page.getByRole("heading", { name: "There’s nothing here" }).waitFor();
  },
  "“Share it now” sends that comparison and no other, and it opens as shared once the server is back": async page => {
    const make = async title => { await startSave(page); await page.route(API, down); await finishBrowser(page, title); return comparisonId(page); };
    const other = await make("Stays here");
    await page.unroute(API);
    const id = await make("To share");
    await shootStrips(page, "unshared");
    await button(page, "Share it now").click();
    await button(page, "Share it now").waitFor();
    await page.reload();
    await strip(page, /shared version didn’t load/).waitFor();
    await shootStrips(page, "unread");
    await page.unroute(API);
    await button(page, "Try again").click();
    await strip(page, /^This comparison is only in this browser/).waitFor();
    await shootStrips(page, "browser");
    const sent = [];
    page.on("request", request => { if (request.method() === "POST") sent.push(request.postDataJSON().task.id); });
    await button(page, "Share it now").dblclick();
    await toast(page).getByText("Shared. Anyone who opens this site can see it.").waitFor();
    assert.deepEqual(sent, [id]);
    assert.equal(await page.locator(".strip").count(), 0);
    await page.reload();
    await page.locator(".rows .row").first().waitFor();
    assert.equal(await page.locator(".strip").count(), 0);
    assert.equal((await stored(page, id)).task.title, "To share");
    assert.equal((await page.request.get(new URL(`/api/suitability/tasks?taskId=${other}`, site).href)).status(), 404);
    await page.goto(new URL(`/saved/${other}`, site).href);
    await page.getByRole("heading", { name: "Stays here" }).waitFor();
    // Only here, so the question says so, and nobody else is asked.
    await askDelete(page);
    await sheet(page).getByText("“Stays here” will be deleted from this browser, the only place it’s kept. You can’t undo this.").waitFor();
    await shot(page, "delete-browser-390");
    await button(sheet(page), "Delete").click();
    await page.waitForURL("**/saved");
    await page.goto(new URL(`/saved/${other}`, site).href);
    await page.getByRole("heading", { name: "There’s nothing here" }).waitFor();
  },
  "shared, then deleted while the category list is late: nothing is left after a reload": async page => {
    const name = `Shelf ${Date.now()}`;
    assert.ok((await page.request.post(new URL("/api/suitability/categories", site).href, { data: { name } })).ok());
    await startSave(page);
    await field(page, "category").selectOption({ label: name });
    await finishSave(page, "Shared too late", "Keep in this browser", "Saved in this browser.");
    const id = comparisonId(page), sent = [];
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route("**/api/suitability/categories", async route => { await held; await route.continue().catch(() => {}); });
    page.on("request", request => { if (["POST", "DELETE"].includes(request.method())) sent.push(request.method()); });
    await button(page, "Share it now").click();
    await askDelete(page);
    await button(sheet(page), "Delete").click();
    await button(sheet(page), "Deleting…").waitFor();
    assert.deepEqual(sent, []);
    release();
    await page.waitForURL("**/saved");
    assert.deepEqual(sent, ["POST", "DELETE"]);
    assert.equal((await page.request.get(new URL(`/api/suitability/tasks?taskId=${id}`, site).href)).status(), 404);
    await page.goto(new URL(`/saved/${id}`, site).href);
    await page.getByRole("heading", { name: "There’s nothing here" }).waitFor();
  },
  "after a clash both versions open, and sharing the copy leaves the shared one alone": async page => {
    await startSave(page);
    await finishSave(page, "Clash");
    const id = comparisonId(page);
    await button(page, "Edit").click();
    await page.waitForURL("**/edit");
    await button(page, "Save changes").click();
    await field(page, "title").fill("Mine");
    await changeElsewhere(page, id, "Theirs");
    await button(sheet(page), "Save for everyone").click();
    await page.getByRole("heading", { name: "Mine (browser copy)" }).waitFor();
    const copy = page.url();
    await shootStrips(page, "copy");
    await page.getByRole("link", { name: "Open theirs" }).click();
    await page.getByRole("heading", { name: "Theirs", exact: true }).waitFor();
    assert.equal(page.url(), new URL(`/saved/${id}`, site).href);
    await page.goBack();
    await page.waitForURL(copy);
    await button(page, "Share it now").click();
    await toast(page).getByText(/^Shared\./).waitFor();
    assert.equal((await stored(page, id)).task.title, "Theirs");
    assert.equal((await stored(page, comparisonId(page))).task.title, "Mine (browser copy)");
    // The same when the clash comes to light on the comparison's own page, which then moves to the copy's.
    await page.goto(new URL(`/saved/${id}`, site).href);
    await button(page, "Edit").click();
    await button(page, "Save changes").click();
    await field(page, "title").fill("Second");
    await button(sheet(page), "Keep in this browser").click();
    await strip(page, /^Your latest changes/).waitFor();
    await changeElsewhere(page, id, "Theirs again");
    await button(page, "Share them now").click();
    await page.getByRole("heading", { name: "Second (browser copy)" }).waitFor();
    await strip(page, /yours was kept as a copy/).waitFor();
    assert.notEqual(comparisonId(page), id);
    assert.equal((await stored(page, id)).task.title, "Theirs again");
  },
  "a delete never removes a version that wasn't shown, and one that fails says why": async page => {
    await startSave(page);
    await finishSave(page, "Delete me");
    const id = comparisonId(page);
    await changeElsewhere(page, id, "Changed since");
    await askDelete(page);
    await button(sheet(page), "Delete").click();
    await toast(page).getByText("It was changed somewhere else, so it wasn’t deleted.").waitFor();
    await page.getByRole("heading", { name: "Changed since" }).waitFor();
    await page.route(API, down);
    await askDelete(page);
    await button(sheet(page), "Delete").click();
    await sheet(page).getByText(/^It couldn’t be deleted\./).waitFor();
    await shot(page, "delete-failed-390");
    await page.unroute(API);
    assert.equal((await stored(page, id)).task.title, "Changed since");
    // Deleted by someone else while this page edits it: kept here, and not offered for sharing.
    await close(page);
    await button(page, "Edit").click();
    await button(page, "Save changes").click();
    const { task } = await stored(page, id);
    assert.ok((await page.request.delete(new URL(`/api/suitability/tasks/${id}`, site).href, { data: { expected_updated_at: task.updated_at } })).ok());
    await button(sheet(page), "Save for everyone").click();
    await strip(page, /^This comparison was deleted for everyone\. It’s kept in this browser\./).waitFor();
    await toast(page).getByText("so it wasn’t deleted").waitFor({ state: "hidden", timeout: 500 }); // no longer true
    assert.equal(await button(page, "Share it now").count(), 0);
    await shootStrips(page, "deleted");
    const file = page.waitForEvent("download");
    await button(page, "Download a backup").click();
    await file;
    await page.reload();
    await strip(page, /deleted for everyone/).waitFor();
  },
  "the other sentences: older matching, categories, a newer version here, and an old list that can't be read": async page => {
    const long = "Quarterly-reporting summaries for clients, regulators and the investment bankers";
    await startSave(page);
    await finishSave(page, long);
    const id = comparisonId(page), value = await stored(page, id);
    const older = { ...value, category_revision: 0, candidates: value.candidates.map(({ source_model_ids, ...rest }) => rest), task: { ...value.task, id: `older-${Date.now()}`, title: "Older matching" } };
    assert.ok((await page.request.post(new URL("/api/suitability/tasks", site).href, { data: older })).ok());
    await page.goto(new URL(`/saved/${older.task.id}`, site).href);
    await strip(page, /knows each model by one name only/).waitFor();
    await shootStrips(page, "older");
    await page.goto(new URL(`/saved/${id}`, site).href);
    await page.locator(".rows .row").first().waitFor();
    // Someone who keeps an edit in this browser has a newer version than everyone else.
    await button(page, "Edit").click();
    await button(page, "Save changes").click();
    await field(page, "request").fill("Only here");
    await button(sheet(page), "Keep in this browser").click();
    await page.waitForURL(url => !url.pathname.endsWith("/edit"));
    await strip(page, /^Your latest changes are only in this browser/).waitFor();
    await page.waitForTimeout(3300);
    await shootStrips(page, "newer");
    await page.route("**/api/suitability/categories", down);
    await page.setViewportSize({ width: 320, height: 640 });
    await openOptions(page);
    await sheet(page).getByText("Categories didn’t load.").waitFor();
    assert.ok(await sheet(page).evaluate(el => el.scrollWidth <= el.clientWidth));
    const [edge, label] = await Promise.all([sheet(page), sheet(page).locator(".fld").first()].map(box)), words = await sheet(page).locator("h2").evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const { top, bottom } = range.getBoundingClientRect();
      return { top, bottom };
    });
    assert.ok(words.top - edge.top >= 12 && label.top - words.bottom >= 12, `room around a long title: ${JSON.stringify({ edge, words, label })}`);
    await shot(page, "options-no-categories-320");
    await page.unroute("**/api/suitability/categories");
    await button(sheet(page), "Try again").click();
    await sheet(page).getByText("Categories didn’t load.").waitFor({ state: "detached" });
    await button(sheet(page), "Delete").click();
    await sheet(page).getByText(/with your changes in this browser/).waitFor();
    await shot(page, "delete-long-320");
    await close(page);
    await page.setViewportSize(phone);
    await page.evaluate(() => localStorage.setItem("model-benchmarks:suitability:v1", "[{broken"));
    await page.reload();
    await strip(page, /older list of comparisons in this browser can’t be read/).waitFor();
    // After the reload nothing tells which version the edit started from, so it is a copy with its own two strips.
    await page.getByRole("link", { name: "Open theirs" }).waitFor();
    assert.equal(await page.locator(".strip").count(), 3);
    await shootStrips(page, "old-list");
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await apart(page, [page.locator("footer p"), page.locator(".dock")]);
    await page.goto(new URL("/saved/nowhere", site).href);
    await strip(page, /older list/).waitFor();
    await shot(page, "nothing-old-list-390");
    const file = page.waitForEvent("download");
    await button(page, "Download it as it is").click();
    assert.equal((await file).suggestedFilename(), "old-comparisons.txt");
    await strip(page, /older list/).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => localStorage.getItem("model-benchmarks:suitability:v1")), "[{broken");
  },
};
CHECKS.reload = {
  "an edit kept here and someone else's change are both there after a reload, and each opens the other": async page => {
    const id = await editKeptHere(page, "Client brief summaries", "Client brief summaries, shorter");
    await changeElsewhere(page, id, "Client brief summaries for the board");
    await page.reload();
    await page.getByRole("heading", { name: "Client brief summaries, shorter (browser copy)" }).waitFor();
    await strip(page, /^Someone else changed this comparison, so yours was kept as a copy\./).waitFor();
    const copy = page.url();
    assert.notEqual(comparisonId(page), id);
    assert.equal(await page.locator(".strip").count(), 2);
    await shootStrips(page, "reload");
    // The last line of the page stays clear of the bar at the bottom.
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await apart(page, [page.locator("footer p"), page.locator(".dock")]);
    // "Ranked in 0 of 2" is about the model, so it never stands behind the company's name.
    assert.ok(await page.locator(".rows .far").evaluateAll(all => all.length > 0 && all.every(far => far.getBoundingClientRect().top >= far.parentElement.querySelector(".co").getBoundingClientRect().bottom - 1)));
    await shot(page, "reload-end-390");
    await page.getByRole("link", { name: "Open theirs" }).click();
    await page.getByRole("heading", { name: "Client brief summaries for the board", exact: true }).waitFor();
    assert.equal(comparisonId(page), id);
    assert.equal(await page.locator(".strip").count(), 0);
    await shot(page, "theirs-390");
    await page.goBack();
    await page.waitForURL(copy);
    await strip(page, /kept as a copy/).waitFor();
    // A pick is saved here, and nothing was refused.
    await page.locator(".rows b button").nth(1).click();
    await button(sheet(page), "Make it your pick").click();
    await toast(page).getByText("is now your pick").waitFor();
    await sheet(page).waitFor({ state: "detached" });
    assert.equal(await strip(page, /couldn’t be shared/).count(), 0);
    // The first answer is lost. Trying again after a reload makes no second one.
    await page.route(API, async route => { if (route.request().method() !== "POST") return route.abort(); await route.fetch(); await route.abort(); });
    await button(page, "Share it now").click();
    await strip(page, /^It couldn’t be shared/).waitFor();
    assert.equal(await page.getByRole("link", { name: "Open theirs" }).count(), 1);
    await shot(page, "share-failed-390");
    await page.unroute(API);
    await page.reload();
    await page.getByRole("heading", { name: "Client brief summaries, shorter (browser copy)" }).waitFor();
    await page.locator(".strip").first().waitFor({ state: "detached" });
    assert.equal((await stored(page, id)).task.title, "Client brief summaries for the board");
    assert.equal(page.url(), copy);
    const titles = (await (await page.request.get(new URL("/api/suitability/tasks", site).href)).json()).map(item => item.task.title);
    assert.equal(titles.filter(title => title.startsWith("Client brief summaries")).length, 2);
  },
  "opened while the server is down: sharing it later keeps theirs, and its edit page moves with the copy": async page => {
    const long = "Quarterly-reporting summaries for clients, regulators and the investment bankers";
    const id = await editKeptHere(page, "Offline", long);
    await changeElsewhere(page, id, "Theirs");
    await page.route(API, down);
    await page.reload();
    await strip(page, /^The shared version didn’t load/).waitFor();
    await shot(page, "offline-390");
    await page.unroute(API);
    await button(page, "Try again").click();
    await strip(page, /kept as a copy/).waitFor();
    assert.notEqual(comparisonId(page), id);
    await page.setViewportSize({ width: 320, height: 640 });
    await noSideways(page);
    assert.equal(await page.locator("h1").innerText(), "Quarterly-reporting summaries for clients, regulators and the… (browser copy)");
    await shot(page, "long-name-320");
    await page.setViewportSize(phone);
    assert.equal((await stored(page, id)).task.title, "Theirs");
    // The edit page, opened by its address.
    const second = await editKeptHere(page, "Second", "Second, mine");
    await changeElsewhere(page, second, "Second, theirs");
    await page.goto(new URL(`/saved/${second}/edit`, site).href);
    await page.waitForURL(url => url.pathname.endsWith("/edit") && url.pathname !== `/saved/${second}/edit`);
    await button(page, "Save changes").click();
    assert.equal(await field(page, "title").inputValue(), "Second, mine (browser copy)");
    await shot(page, "edit-copy-390");
    await button(sheet(page), "Save for everyone").click();
    await toast(page).getByText("Saved.", { exact: true }).waitFor();
    await page.waitForURL(url => !url.pathname.endsWith("/edit"));
    assert.equal((await stored(page, second)).task.title, "Second, theirs");
    assert.equal((await stored(page, comparisonId(page))).task.title, "Second, mine (browser copy)");
  },
  "a leftover of a save that got there clears without a word": async page => {
    await startSave(page);
    await finishSave(page, "Leftover");
    const id = comparisonId(page);
    await page.evaluate(copy => new Promise((resolve, reject) => {
      const request = indexedDB.open("model-benchmarks:suitability");
      request.onsuccess = () => {
        const work = request.result.transaction("tasks", "readwrite");
        work.objectStore("tasks").put(copy);
        work.oncomplete = () => { request.result.close(); resolve(); };
        work.onabort = () => reject(work.error);
      };
    }), await stored(page, id));
    await page.reload();
    await page.locator(".rows .row").first().waitFor();
    await page.waitForFunction(() => new Promise(resolve => {
      const request = indexedDB.open("model-benchmarks:suitability");
      request.onsuccess = () => { const count = request.result.transaction("tasks").objectStore("tasks").count(); count.onsuccess = () => { request.result.close(); resolve(count.result === 0); }; };
    }));
    assert.equal(comparisonId(page), id);
    assert.equal(await page.locator(".strip").count(), 0);
  },
};

/** Another tab of the same browser keeps an edit of the comparison here. */
async function keepInOtherTab(page, id, title) {
  const other = await page.context().newPage();
  await other.goto(new URL(`/saved/${id}`, site).href);
  await button(other, "Edit").click();
  await other.waitForURL("**/edit");
  await button(other, "Save changes").click();
  await field(other, "title").fill(title);
  await button(sheet(other), "Keep in this browser").click();
  await strip(other, /only in this browser/).waitFor();
  await other.close();
}
/** The message is whole, inside the window and clear of the bar at the bottom. */
async function readToast(page, text, name) {
  const message = toast(page).getByText(text, { exact: true });
  await message.waitFor();
  for (const [width, height] of [[320, 640], [390, 844], [844, 390], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await visible(page, message);
    assert.ok(await message.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (await page.locator(".dock").isVisible()) await apart(page, [message, page.locator(".dock")]);
    await noSideways(page);
    if (height !== 390) await shot(page, `${name}-${width}`);
  }
  await page.setViewportSize(phone);
}
CHECKS.delete = {
  "an edit in this browser that wasn't shown stops the delete, and both versions can be opened": async page => {
    await startSave(page);
    await finishSave(page, "Board summary");
    const id = comparisonId(page);
    await keepInOtherTab(page, id, "Board summary, my edit");
    await askDelete(page);
    await sheet(page).getByText("“Board summary” will be deleted for everyone who uses this site. You can’t undo this.").waitFor();
    await button(sheet(page), "Delete").click();
    await readToast(page, "Nothing was deleted: this browser has another edit of it.", "edited-here");
    await page.getByRole("heading", { name: "Board summary, my edit (browser copy)" }).waitFor();
    assert.equal((await stored(page, id)).task.title, "Board summary");
    await page.reload();
    await page.getByRole("heading", { name: "Board summary, my edit (browser copy)" }).waitFor();
    await page.goto(new URL(`/saved/${id}`, site).href);
    await page.getByRole("heading", { name: "Board summary", exact: true }).waitFor();
    await askDelete(page);
    await deleteShown(page, "Board summary");
    assert.equal((await page.request.get(new URL(`/api/suitability/tasks?taskId=${id}`, site).href)).status(), 404);
  },
  "an edit saved here during the delete stays, the message says so, and it opens after a reload": async page => {
    await startSave(page);
    await finishSave(page, "Weekly report");
    const id = comparisonId(page);
    let landed, answer;
    const done = new Promise(resolve => { landed = resolve; }), held = new Promise(resolve => { answer = resolve; });
    await page.route(API, async route => {
      if (route.request().method() !== "DELETE") return route.continue();
      const response = await route.fetch();
      landed(response.status());
      await held;
      await route.fulfill({ response });
    });
    const other = await page.context().newPage();
    await other.goto(new URL(`/saved/${id}`, site).href);
    await button(other, "Edit").click();
    await other.waitForURL("**/edit");
    await button(other, "Save changes").click();
    await field(other, "title").fill("Weekly report, my edit");
    await askDelete(page);
    await button(sheet(page), "Delete").click();
    assert.equal(await done, 200);
    await button(sheet(page), "Deleting…").waitFor();
    await shot(page, "deleting-390");
    await button(sheet(other), "Keep in this browser").click();
    await other.waitForURL(url => !url.pathname.endsWith("/edit"));
    await other.close();
    answer();
    await readToast(page, "Deleted. Another edit of it is still in this browser.", "edit-left");
    await sheet(page).waitFor({ state: "detached" });
    await page.getByRole("heading", { name: "Weekly report, my edit" }).waitFor();
    await strip(page, /^This comparison was deleted for everyone\. It’s kept in this browser\./).waitFor();
    assert.equal(comparisonId(page), id);
    await page.unroute(API);
    await page.reload();
    await strip(page, /deleted for everyone/).waitFor();
    await page.getByRole("heading", { name: "Weekly report, my edit" }).waitFor();
    assert.equal(await page.locator(".strip").count(), 1);
    await shootStrips(page, "left-reloaded");
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await apart(page, [page.locator("footer p"), page.locator(".dock")]);
    await askDelete(page);
    await sheet(page).getByText("“Weekly report, my edit” will be deleted from this browser, the only place it’s kept. You can’t undo this.").waitFor();
    await shot(page, "delete-left-390");
    await deleteShown(page, "Weekly report, my edit");
    await page.goto(new URL(`/saved/${id}`, site).href);
    await page.getByRole("heading", { name: "There’s nothing here" }).waitFor();
  },
};

// Run after seed-saved.ts in the same site runner.
const tasks = new URL("/api/suitability/tasks", site).href, saved = new URL("/saved", site).href;
const rowOf = (page, id) => page.locator(`.keep:has(a[href="/saved/${id}"])`);
const firstGroup = page => page.locator(".group").first();
const visitList = async (page, query = "") => {
  await page.goto(saved + query);
  await page.locator(".keep, .none-found, .group [aria-expanded=false]").first().waitFor();
};
const seedLocal = async (page, copies) => {
  await page.goto(saved);
  await page.evaluate(data => localStorage.setItem("model-benchmarks:suitability:v1", JSON.stringify(data)), copies);
};
const example = async (page, name) => {
  const copy = await stored(page, "sample-40");
  copy.task.id = `list-${name}-${Date.now()}`;
  copy.task.title = name;
  return copy;
};
const publish = async (page, data) => {
  const result = await page.request.post(tasks, { data: { ...data, expected_updated_at: null } });
  assert.ok(result.ok(), await result.text());
};

CHECKS.list = {
  "3.F6 Saved distinguishes an unshared edit from a browser-only comparison": async page => {
    const edit = await stored(page, "sample-40"), local = await example(page, "Private");
    edit.task.title = "Revised here";
    edit.task.updated_at = new Date(Date.parse(edit.task.updated_at) + 1000).toISOString();
    const shared = (await (await page.request.get(tasks)).json()).filter(row => row.task.id === edit.task.id);
    await page.route(tasks, route => route.fulfill({ json: shared }));
    await seedLocal(page, [edit, local]);
    await visitList(page);
    assert.equal(await rowOf(page, edit.task.id).locator(".only").innerText(), "Changes only in this browser");
    assert.match(await page.locator(".strip").first().innerText(), /2 unshared versions/);
    assert.equal(await rowOf(page, local.task.id).locator(".only").innerText(), "Only in this browser");
    await views(page, "versions");
    await seedLocal(page, [edit]);
    await visitList(page);
    await strip(page, "Everyone else still sees the shared version").waitFor();
    await shot(page, "edit-only-390");
    await page.route(tasks, down);
    await visitList(page);
    assert.equal(await rowOf(page, edit.task.id).locator(".only").innerText(), "Saved in this browser");
    await shot(page, "offline-edit-390");
  },
  "3.F6 import identifies a bad file, unavailable models and full browser storage, then retries": async page => {
    const copy = await example(page, "Import-retry");
    await page.route(tasks, route => route.fulfill({ json: [] }));
    await visitList(page);
    const restore = async (text, reason, name) => {
      await page.locator('input[type=file]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
      const message = strip(page, /couldn’t be imported|was imported/);
      await message.waitFor();
      const result = await message.innerText();
      if (name) await shootStrips(page, "import-" + name);
      await button(message, "Dismiss").click();
      assert.match(result, reason);
    };
    const good = JSON.stringify(copy);
    await restore("{broken", /file/, "file");
    await page.route("**/compare/data", down);
    await restore(good, /today’s models/, "models");
    await page.unroute("**/compare/data");
    await page.evaluate(() => {
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        if (args[1] === "readwrite") {
          window.writeBlocked = true;
          throw new DOMException("Full", "QuotaExceededError");
        }
        return transaction.apply(this, args);
      };
    });
    await restore(good, /browser storage/, "storage");
    assert.equal(await page.evaluate(() => window.writeBlocked), true);
    await page.reload();
    await page.getByText(/^Nothing saved yet/).waitFor();
    await restore(good, /was imported/);
    await rowOf(page, copy.task.id).waitFor();
  },
  "first and last options, category editor and footer clear the pinned controls": async page => {
    const data = await (await page.request.get(new URL("/api/suitability/categories", site).href)).json();
    await page.route("**/api/suitability/categories", route => route.fulfill({ json: [...data, ...Array.from({ length: 22 }, (_, i) =>
      ({ ...data[0], id: "extra-" + i, name: "More " + i, normalized_name: "more " + i }))] }));
    await visitList(page, "?q=ranked+in+2+of+5");
    await page.reload();
    await rowOf(page, "sample-40").waitFor();
    await shot(page, "partial-reload-390");
    await page.locator(".find input").fill("");
    await rowOf(page, "sample-0").waitFor();
    for (const viewport of [phone, desktop]) {
      await page.setViewportSize(viewport);
      const { width } = viewport;
      const group = page.locator(".group", { hasText: "Business Related" }).first();
      await page.evaluate(() => scrollTo(0, 0));
      if (width === 1440) {
        const side = page.locator("#saved-categories.more");
        await side.waitFor();
        await visible(page, side);
        assert.match(await side.evaluate(el => getComputedStyle(el, "::after").backgroundImage), /linear-gradient/);
        const numbered = await side.locator("li button").evaluateAll(items => items.map(el => el.firstChild.textContent).filter(name => name.startsWith("More ")));
        assert.deepEqual(numbered, Array.from({ length: 22 }, (_, i) => "More " + i));
      }
      await shot(page, "all-" + width);
      for (const [where, i, off] of [["first", 0, "up"], ["last", -1, "down"]]) {
        const row = group.locator(".keep").nth(i);
        await row.locator(".st").evaluate(el => el.scrollIntoView({ block: "center" }));
        await row.locator(".st").click();
        assert.ok(await button(sheet(page), "Move " + off).isDisabled());
        await shot(page, where + "-options-" + width);
        await close(page);
      }
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      const foot = await box(page.locator(".foot p"));
      if (width === 390) {
        assert.ok(foot.bottom <= (await box(page.locator(".dock"))).top);
        await page.locator(".dock .pick").click();
      } else {
        const side = page.locator(".side");
        assert.ok((await box(side)).bottom <= (await box(page.locator(".foot"))).top + 1);
        await side.evaluate(el => el.scrollTop = el.scrollHeight);
        await page.locator("#saved-categories.more").waitFor({ state: "detached" });
        await visible(page, button(side, "Edit categories"));
      }
      await button(page, "Edit categories").click();
      const dialog = sheet(page);
      await dialog.evaluate(el => el.scrollTop = el.scrollHeight);
      const add = await box(button(dialog, "Add")), bar = await box(dialog.locator(".bar"));
      assert.ok(add.top >= bar.bottom && add.bottom <= (await box(dialog)).bottom);
      await shot(page, "editor-end-" + width);
      await close(page);
    }
  },
  "seeded picks and Back from a model keep the list, its position and both partial matches": async page => {
    const requests = [];
    page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/models/")) requests.push(request.url()); });
    await visitList(page);
    for (const id of ["sample-40", "sample-41"]) {
      const item = rowOf(page, id);
      await item.getByText(/Your pick, ranked in 2 of 5/).waitFor();
      const match = await item.locator(".s").innerText();
      await page.evaluate(() => document.fonts.ready);
      await item.evaluate(el => el.scrollIntoView({ block: "center" }));
      const y = await page.evaluate(() => scrollY);
      if (id === "sample-40") assert.deepEqual(requests, []);
      await item.locator("a").click();
      await page.waitForURL(saved + "/" + id);
      const pick = page.locator(".row", { hasText: "Your pick" });
      await pick.getByText("Ranked in 2 of 5").waitFor().catch(async cause => {
        throw Error(`${id} at ${page.url()}: ${(await page.locator("main").innerText()).slice(0, 300)}`, { cause });
      });
      assert.equal(await pick.locator(".s").innerText(), match);
      if (id === "sample-40") {
        await pick.locator("b button").click();
        await sheet(page).getByText("See all its ranks").click();
        await page.waitForURL("**/models/*");
        await page.goBack();
        await page.waitForURL(saved + "/" + id);
        await pick.waitFor();
      }
      await page.goBack();
      await page.waitForURL(saved);
      await item.waitFor();
      await page.waitForFunction(scroll => Math.abs(scrollY - scroll) < 3, y).catch(async cause => {
        throw Error(`${id}: Back went to ${await page.evaluate(() => scrollY)} instead of ${y}`, { cause });
      });
    }
  },
  "empty Saved on phone and laptop imports the same match, rejects damage and survives reload": async page => {
    const copy = await example(page, "Restore"), id = copy.task.id;
    await visitList(page);
    const match = await rowOf(page, "sample-40").locator(".s").innerText();
    await page.route(tasks, route => route.fulfill({ json: [] }));
    for (const viewport of [phone, desktop]) {
      await page.setViewportSize(viewport);
      await visitList(page);
      const importText = async text => {
        const chooser = page.waitForEvent("filechooser");
        await button(page, "Import a backup").click();
        await (await chooser).setFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
      };
      await importText("{broken");
      await strip(page, "couldn’t be imported").waitFor();
      await importText(JSON.stringify(copy));
      const item = rowOf(page, id);
      await item.getByText(/ranked in 2 of 5/).waitFor();
      await page.reload();
      assert.equal(await item.locator(".s").innerText(), match);
      await item.locator(".st").click();
      const downloading = page.waitForEvent("download");
      await button(sheet(page), "Download a backup").click();
      assert.equal((await downloading).suggestedFilename(), `task-comparison-${id}.json`);
      await button(sheet(page), "Delete").click();
      await button(sheet(page), "Delete").click();
      await page.getByText(/^Nothing saved yet/).waitFor();
    }
  },
  "missing preview, long words, the last line and the 1024 bar fit": async page => {
    const title = "W".repeat(65) + " (browser copy)", name = "W".repeat(60);
    const data = await (await page.request.get(tasks)).json(), categories = await (await page.request.get(new URL("/api/suitability/categories", site).href)).json();
    const item = data.find(row => row.task.id === "sample-0");
    item.task.title = title;
    item.preview = null;
    categories.find(c => c.id === item.task.category_id).name = name;
    await page.route(tasks, route => route.fulfill({ json: data }));
    await page.route("**/api/suitability/categories", route => route.fulfill({ json: categories }));
    await visitList(page, "?category=" + item.task.category_id);
    for (const size of ["320x640", ...WIDTHS]) {
      const [width, height] = size.split("x").map(Number);
      await page.setViewportSize({ width, height });
      const row = rowOf(page, "sample-0");
      assert.equal(await row.locator(".v").textContent(), "––");
      assert.equal(await row.locator(".mod").innerText(), "No model preview");
      assert.equal(await row.locator("a").innerText(), title);
      await page.evaluate(() => scrollTo(0, 0));
      if (width !== 320) await shot(page, "missing-preview-" + width);
      if (width === 320) {
        await page.reload();
        await row.waitFor();
        await page.evaluate(() => document.fonts.ready);
        await shot(page, "long-reloaded-320");
        const dock = await box(page.locator(".dock"));
        const category = page.locator(".dock .pick");
        assert.ok((await box(category.locator("b"))).top - (await box(category.locator("small"))).bottom >= 4, "the category clears its label");
        assert.ok(await page.locator(".group h2 span:last-of-type").evaluate(el => {
          const digits = document.createRange();
          digits.selectNodeContents(el);
          return digits.getClientRects().length === 1;
        }), "the count occupies one line");
        assert.ok((await box(page.locator(".group h2"))).bottom <= dock.top, "the category heading fits above the bar");
        const label = page.locator(".group h2 span:first-child"), count = page.locator(".group h2 span:last-of-type");
        assert.equal(await label.textContent(), name);
        assert.ok(Math.abs((await box(label)).top - (await box(count)).top) < 2, "the count stays on the category line");
        assert.ok((await box(row)).bottom <= dock.top, "the first comparison clears the bar");
        await row.locator("b").evaluate(el => el.scrollIntoView({ block: "start" }));
        assert.ok((await box(row.locator("b"))).bottom <= dock.top);
        await shot(page, "long-title-320");
        await row.locator(".st").click();
        assert.ok(await sheet(page).evaluate(el => el.scrollWidth <= el.clientWidth));
        await close(page);
      }
      if (width < 1120) await page.locator(".dock .pick").click();
      const choice = page.locator(".list button:visible", { hasText: name });
      await choice.waitFor();
      assert.ok(await choice.evaluate(el => el.scrollWidth <= el.clientWidth));
      if (width < 1120) await close(page);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      const last = await box(page.locator(".keep").last());
      await shot(page, "long-end-" + width);
      if (width < 1120) assert.ok(last.bottom <= (await box(page.locator(".dock"))).top);
      else assert.ok(last.right <= (await box(page.locator(".side"))).left);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
  },
  "list, category and order failures stay separate, a failed move restores the row": async page => {
    const bad = route => route.fulfill({ status: 503, json: { error: "Unavailable" } });
    for (const path of ["categories", "layout", "tasks"]) await page.route("**/api/suitability/" + path, bad);
    await visitList(page);
    await strip(page, "shared comparisons didn’t load").waitFor();
    await page.unroute("**/api/suitability/tasks");
    await button(strip(page, "shared comparisons didn’t load"), "Try again").click();
    await page.locator(".keep").first().waitFor();
    await strip(page, "Categories couldn't").waitFor();
    await strip(page, "Shared order couldn't").waitFor();
    await page.unrouteAll();
    await page.reload();
    const group = firstGroup(page), first = group.locator(".keep").first();
    const title = await first.locator("a").innerText();
    await page.route("**/api/suitability/layout", route => route.request().method() === "PATCH" ? bad(route) : route.continue());
    await first.locator(".st").click();
    await button(sheet(page), "Move down").click();
    await sheet(page).getByText(/change couldn't be confirmed/).waitFor();
    await close(page);
    assert.equal(await first.locator("a").innerText(), title);
  },
  "categories, address, moving and collapsing survive reload, No category never writes to the server": async page => {
    await page.setViewportSize(desktop);
    const title = `Shelf ${Date.now()}`, renamed = title + " renamed";
    const a = await example(page, "Item-A"), b = await example(page, "Item-B");
    await publish(page, a);
    await publish(page, b);
    await visitList(page);
    const edit = () => button(page, "Edit categories").click();
    await edit();
    const name = sheet(page).getByLabel("New category");
    await name.fill(" ");
    await button(sheet(page), "Add").click();
    await sheet(page).getByRole("alert").waitFor();
    await name.fill(title);
    await button(sheet(page), "Add").click();
    await sheet(page).getByLabel("Rename " + title).waitFor();
    await name.fill(title.toUpperCase());
    await button(sheet(page), "Add").click();
    await sheet(page).getByRole("alert").waitFor();
    await close(page);
    await page.reload();
    const group = page.locator(".group", { hasText: "No category" }).last();
    let writes = 0;
    page.on("request", req => { if (req.method() !== "GET" && req.url().includes("/api/suitability/")) writes++; });
    const move = async g => {
      const first = g.locator(".keep").first(), last = g.locator(".keep").nth(1);
      const title = await first.locator("a").innerText();
      await first.locator(".st").click();
      assert.ok(await button(sheet(page), "Move up").isDisabled());
      await button(sheet(page), "Move down").click();
      await last.getByText(title, { exact: true }).waitFor();
      await close(page);
      await g.locator("h2 button").click();
      await g.locator("[aria-expanded=false]").waitFor();
      await page.reload();
      await g.locator("[aria-expanded=false]").click();
      await last.getByText(title, { exact: true }).waitFor();
    };
    await move(group);
    assert.equal(writes, 0);
    for (const copy of [a, b]) {
      await rowOf(page, copy.task.id).locator(".st").click();
      await sheet(page).locator("select").selectOption({ label: title });
      await sheet(page).waitFor({ state: "hidden" });
    }
    await page.locator(".side button", { hasText: title }).click();
    await page.getByRole("searchbox").fill("Item-");
    await page.reload();
    assert.equal(new URL(page.url()).searchParams.get("q"), "Item-");
    assert.ok(new URL(page.url()).searchParams.has("category"));
    await page.getByRole("searchbox").fill("");
    await move(firstGroup(page));
    await edit();
    const field = sheet(page).getByLabel("Rename " + title);
    await field.fill(renamed);
    await field.press("Enter");
    await sheet(page).getByLabel("Rename " + renamed).waitFor();
    await close(page);
    await page.reload();
    await page.locator(".group h2", { hasText: renamed }).waitFor();
    const address = page.url();
    await edit();
    await sheet(page).locator(".cat", { has: page.getByLabel("Rename " + renamed) }).getByText("Delete").click();
    await sheet(page).getByText(/2 comparisons move/).waitFor();
    await button(sheet(page), "Delete category").click();
    await button(sheet(page), "Done").waitFor();
    await close(page);
    await visitList(page, new URL(address).search);
    await page.waitForURL(saved);
    await group.getByText("Item-A").waitFor();
    await group.getByText("Item-B").waitFor();
  },
  "Share them now reports a clash, a deleted copy and a success separately": async page => {
    const a = await example(page, "Original"), b = await example(page, "Tombstone"), c = await example(page, "Unsent");
    await publish(page, a);
    await publish(page, b);
    assert.ok((await page.request.delete(tasks + "/" + b.task.id, { data: { expected_updated_at: b.task.updated_at } })).ok());
    a.task.title = "Other edit";
    await seedLocal(page, [a, b, c]);
    await visitList(page);
    await button(page, "Share them now").click();
    await strip(page, "was shared separately").waitFor();
    await strip(page, "was deleted from the shared list").waitFor();
    await strip(page, "“Unsent” was shared.").waitFor();
    await page.reload();
    await rowOf(page, b.task.id).getByText("Deleted from the shared list, kept in this browser").waitFor();
    await rowOf(page, a.task.id).getByText("Original").waitFor();
    await page.locator(".keep").getByText("Other edit (browser copy)", { exact: true }).waitFor();
    await rowOf(page, c.task.id).getByText("Unsent").waitFor();
    assert.equal(await button(page, "Share it now").count(), 0);
  },
  "opening and deleting a comparison while Share them now sends it leaves nothing published": async page => {
    const copy = await example(page, "While-sending"), other = await example(page, "Also-sent");
    await seedLocal(page, [copy, other]);
    await visitList(page);
    const hold = Promise.withResolvers();
    await page.route(tasks, async route => {
      if (route.request().method() === "POST" && route.request().postDataJSON().task.id === copy.task.id) {
        await hold.promise;
      }
      await route.continue();
    });
    const sending = page.waitForRequest(req => req.method() === "POST" && req.url() === tasks && req.postDataJSON().task.id === copy.task.id);
    await button(page, "Share them now").click();
    await sending;
    await rowOf(page, copy.task.id).locator("a").click();
    await page.waitForURL("**/saved/" + copy.task.id);
    hold.resolve();
    await askDelete(page);
    await deleteShown(page, copy.task.title);
    await page.reload();
    await rowOf(page, other.task.id).waitFor();
    assert.equal(await rowOf(page, copy.task.id).count(), 0);
    assert.equal((await page.request.get(tasks + "?taskId=" + copy.task.id)).status(), 404);
  },
};

const categoriesAt = new URL("/api/suitability/categories", site).href;
const addCategory = async (page, name) => (await page.request.post(categoriesAt, { data: { name } })).json();
const side = page => page.locator(".stage > .side");
/** Leaves an edit with other weights open, and moves the comparison from its line in the list. */
async function editThenMove(page, id, category, between = async () => {}) {
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.waitForURL("**/edit");
  await page.locator(".side input").first().fill("80");
  await page.locator(".side input").last().fill("20");
  await between();
  await page.locator("nav.site").getByRole("link", { name: "Saved", exact: true }).click();
  await rowOf(page, id).locator(".st").click();
  await sheet(page).locator("select").selectOption(category.id);
  await sheet(page).waitFor({ state: "hidden" });
  await page.locator(".group", { hasText: category.name }).locator(`a[href="/saved/${id}"]`).click();
  await page.waitForURL(`**/saved/${id}`);
  await side(page).getByText(`${category.name}.`).waitFor();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.waitForURL("**/edit");
  assert.deepEqual(await page.locator(".side input").evaluateAll(els => els.map(el => el.value)), ["80", "20"], "the edit is still open");
  await button(page, "Save changes").click();
}
const lines = async (page, title) => { await visitList(page, "?q=" + encodeURIComponent(title)); return page.locator(".keep a").allInnerTexts(); };

CHECKS.category = {
  "a renamed category shows today's name, and after it is deleted a pick saves in No category": async page => {
    const stamp = Date.now(), category = await addCategory(page, `Before ${stamp}`), today = `Client work renamed since, as long as it can be ${stamp}`.slice(0, 60);
    await page.setViewportSize(desktop);
    await startSave(page, `?category=${category.id}`);
    await finishSave(page, `Named ${stamp}`);
    const id = comparisonId(page);
    await side(page).getByText(`${category.name}.`).waitFor();
    assert.ok((await page.request.patch(`${categoriesAt}/${category.id}`, { data: { name: today } })).ok());
    await page.reload();
    await side(page).getByText(`${today}.`).waitFor();
    assert.equal(await side(page).getByText(category.name).count(), 0);
    assert.equal((await stored(page, id)).category_name, category.name, "what is stored still has the old one");
    await page.waitForTimeout(3300);
    await shot(page, "renamed-1440");
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1180, height: 820 });
    await noSideways(page);
    await shot(page, "renamed-1180-dark");
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.setViewportSize(phone);
    await openOptions(page);
    await page.waitForFunction(name => document.querySelector("dialog[open] select")?.selectedOptions[0].text === name, today);
    await shot(page, "renamed-options-390");
    const file = page.waitForEvent("download");
    await button(sheet(page), "Download a backup").click();
    const chunks = [];
    for await (const chunk of await (await file).createReadStream()) chunks.push(chunk);
    assert.equal(JSON.parse(Buffer.concat(chunks)).category_name, today);

    const there = page.url();
    await visitList(page, "?category=" + category.id);
    for (const [width, height] of [[320, 640], [390, 844], [760, 1000], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      const label = page.locator(".group h2 span:first-child");
      assert.equal(await label.innerText(), today);
      assert.ok(await label.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1), `the whole category name shows at ${width}`);
      await noSideways(page);
      await shot(page, `renamed-list-${width}`);
    }
    await page.goto(there);

    assert.ok((await page.request.delete(`${categoriesAt}/${category.id}`)).ok());
    await page.reload();
    await page.setViewportSize(desktop);
    await side(page).getByText("No category.").waitFor();
    const second = page.locator(".rows .row").nth(1), name = await second.locator("b button").innerText();
    await second.locator("b button").click();
    await button(sheet(page), "Make it your pick").click();
    await toast(page).getByText("is now your pick").waitFor();
    await page.reload();
    await page.locator(".row", { hasText: "Your pick" }).getByText(name).waitFor();
    await side(page).getByText("No category.").waitFor();
    const after = await stored(page, id);
    assert.ok(after.task.implementor_model_id);
    assert.equal(after.category_id, null);
    await shot(page, "pick-after-delete-1440");
    await page.setViewportSize(phone);
    const left = loc => loc.evaluate(el => { const text = document.createRange(); text.selectNodeContents(el); return text.getBoundingClientRect().left; });
    assert.ok(Math.abs(await left(page.locator(".rows .note em")) - await left(page.locator(".rows").locator("xpath=preceding::h1[1]"))) < 1, "the note starts where the title does");
    await shot(page, "pick-after-delete-390");
  },
  ...Object.fromEntries(["shared", "browser", "newer"].map(kind => [`a move from the list reaches an edit left open: ${kind}`, async page => {
    const title = `Moved ${kind} ${Date.now()}`, category = await addCategory(page, `For ${title}`);
    let id;
    if (kind !== "newer") await page.setViewportSize(desktop);
    if (kind === "newer") { id = await editKeptHere(page, title, `${title} edited`); await page.setViewportSize(desktop); }
    else {
      await startSave(page);
      await finishSave(page, title, ...kind === "browser" ? ["Keep in this browser", "Saved in this browser."] : []);
      id = comparisonId(page);
    }
    await editThenMove(page, id, category);
    assert.equal(await field(page, "category").locator("option:checked").innerText(), category.name);
    if (kind === "shared") {
      await shot(page, "edit-after-move-1440");
      await page.setViewportSize(phone);
      await shot(page, "edit-after-move-390");
      await page.setViewportSize(desktop);
    }
    await button(sheet(page), "Save for everyone").or(button(sheet(page), "Save")).click();
    await page.waitForURL(`**/saved/${id}`);
    await toast(page).getByText("Saved.", { exact: true }).waitFor();
    const copy = await stored(page, id);
    assert.deepEqual([copy.category_id, copy.task.evaluation_weights.map(w => w.weight)], [category.id, [80, 20]]);
    assert.deepEqual(await lines(page, title), [kind === "newer" ? `${title} edited` : title], "no second copy");
    assert.equal(await page.locator(".keep .only").count(), 0);
    if (kind === "shared") { await page.setViewportSize(phone); await shot(page, "list-after-save-390"); await page.setViewportSize(desktop); }
  }])),
  "someone else's change before a move from the list still keeps the edit as a copy": async page => {
    await page.setViewportSize(desktop);
    const title = `Theirs ${Date.now()}`, category = await addCategory(page, `For ${title}`);
    await startSave(page);
    await finishSave(page, `${title} first`);
    const id = comparisonId(page);
    await editThenMove(page, id, category, () => changeElsewhere(page, id, title));
    await button(sheet(page), "Save for everyone").click();
    await page.getByRole("heading", { name: `${title} first (browser copy)` }).waitFor();
    await shot(page, "copy-after-theirs-1440");
    const theirs = await stored(page, id);
    assert.deepEqual([theirs.task.title, theirs.category_id, theirs.task.evaluation_weights.map(w => w.weight)], [title, category.id, [50, 50]]);
    assert.deepEqual((await lines(page, title)).sort(), [title, `${title} first (browser copy)`]);
  },
};

const { values } = parseArgs({ options: { only: { type: "string" }, match: { type: "string", default: "" }, // part of a check's name
   webkit: { type: "boolean" } } });
const { browser, blocked } = await openBrowser(values.webkit ? "webkit" : "chromium");
try {
  const groups = values.only?.split(",") ?? Object.keys(CHECKS), queue = groups.flatMap(group => Object.entries(CHECKS[group]).filter(([name]) => name.includes(values.match)).map(([name, check]) => ({ group, name, check })));
  await Promise.all(groups.map(group => mkdir(FOLDERS[group], { recursive: true })));
  // Each check has a browser window and comparisons of its own, so a few run side by side.
  await Promise.all([1, 2, 3].map(async () => {
    for (let next; next = queue.shift();) {
      const { group, name, check } = next, started = Date.now();
      const context = await browser.newContext({ viewport: phone, reducedMotion: "reduce" });
      try {
        const page = await context.newPage(), errors = [];
        folders.set(page, FOLDERS[group]);
        // WebKit words a request to this same site that a reload or a new page cut short this way.
        page.on("pageerror", error => { if (!(values.webkit && error.message.endsWith("due to access control checks."))) errors.push(error.message); });
        page.setDefaultTimeout(10_000);
        page.setDefaultNavigationTimeout(30_000);
        await check(page);
        assert.deepEqual(errors, []);
        console.log("PASS", name, `${Math.round((Date.now() - started) / 1000)} s`);
      } catch (error) {
        console.error("FAIL", name, error);
        process.exitCode = 1;
      } finally { await context.close(); }
    }
  }));
  assert.deepEqual(blocked, []);
} finally { await browser.close(); }
