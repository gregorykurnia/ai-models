// Browser checks of the pages: what a visitor does, and what the page answers. Start it through the runner:
//   npm run site -- --run "node scripts/check-site.mjs"                every group
//   npm run site -- --run "node scripts/check-site.mjs --only frame"   one group, or several: frame,ranking
//   add --webkit for Safari's engine
// Each row that builds a page adds its flows to CHECKS. Looks are for shoot.mjs.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { openBrowser } from "./browser.mjs";
import localHost from "./local-host.cjs";

const PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1440, height: 900 };

const focused = page => page.evaluate(() => {
  const el = document.activeElement;
  return { tag: el?.tagName, text: el?.textContent?.trim() ?? "", inDialog: !!el?.closest("dialog"), area: el?.closest("header, main, footer, .dock")?.className || el?.closest("main")?.tagName };
});
const box = locator => locator.evaluate(el => { const { left, top, right, bottom, width } = el.getBoundingClientRect(); return { left, top, right, bottom, width }; });
/** Follows a link to another page and waits for its title to have the focus. */
const landed = (page, title) => page.waitForFunction(title => document.activeElement?.tagName === "H1" && document.activeElement.textContent === title, title);

/** Each check gets `open(address, window)`, which gives a fresh page. */
const CHECKS = {
  frame: {
    "an unknown address says so, with status 404": async open => {
      for (const address of ["/nowhere", "/leaderboards/nope", "/workflows/nope", "/personality/nope"]) {
        const page = await open(address, PHONE, 404);
        assert.equal(await page.locator("h1").textContent(), "There’s nothing here");
        assert.equal(await page.title(), "Page not found – Model Atlas");
        assert.equal(await page.locator("[aria-current]").count(), 0);
      }
    },
    "a page's title is its name and the site's": async open => {
      for (const [address, title] of [["/", "Model Atlas"], ["/personality", "Personality – Model Atlas"], ["/leaderboards/critpt", "CritPt – Model Atlas"]]) assert.equal(await (await open(address, PHONE)).title(), title);
    },
    "the header has six links from 960 px and marks the current one": async open => {
      const page = await open("/personality", { width: 960, height: 900 });
      assert.deepEqual(await page.locator(".site a:visible").allTextContents(), ["Rankings", "Compare", "Workflows", "Personality", "Saved", "About the data"]);
      assert.deepEqual(await page.locator(".site [aria-current]").allTextContents(), ["Personality"]);
      await page.setViewportSize({ width: 959, height: 900 });
      assert.equal(await page.locator(".site a:visible").count(), 0);
    },
    "the menu has seven links until 1120 px, marks the current one, and fits at 320 px": async open => {
      const page = await open("/personality", { width: 1119, height: 900 });
      await page.locator(".dock .tap", { hasText: "Menu" }).click();
      const links = page.locator("dialog[open] a");
      assert.deepEqual(await links.allTextContents(), ["Rankings", "Compare", "Workflows", "Personality", "Saved", "Full table", "About the data"]);
      assert.deepEqual(await page.locator("dialog[open] [aria-current]").allTextContents(), ["Personality"]);
      await page.setViewportSize({ width: 320, height: 640 });
      for (const link of await links.all()) {
        const lines = await link.evaluate(el => { const range = document.createRange(); range.selectNodeContents(el); return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size; });
        assert.ok(lines <= 2, `${await link.textContent()} takes ${lines} lines`);
      }
      await page.setViewportSize({ width: 1120, height: 900 });
      assert.equal(await page.locator(".dock").isVisible(), false);
    },
    "a sheet closes on Escape, its button and a click outside, and gives the focus back": async open => {
      const page = await open("/nowhere", PHONE, 404), menu = page.locator(".dock .tap", { hasText: "Menu" }), sheet = page.locator("dialog[open]");
      const closings = {
        Escape: () => page.keyboard.press("Escape"),
        "its button": () => sheet.getByRole("button", { name: "Close" }).click(),
        "a click outside": () => page.mouse.click(195, 60),
      };
      for (const [how, close] of Object.entries(closings)) {
        await menu.click();
        assert.equal(await sheet.count(), 1);
        await close();
        assert.equal(await sheet.count(), 0, how);
        await page.waitForFunction(() => document.activeElement?.textContent === "Menu");
      }
      // Its own edge isn't outside, and neither is a press inside that ends outside.
      await menu.click();
      const edge = await box(sheet);
      await page.mouse.click(edge.left + 5, edge.bottom - 5);
      assert.equal(await sheet.count(), 1, "a click on its padding closed it");
      await page.mouse.move(195, edge.top + 30); await page.mouse.down(); await page.mouse.move(195, 60); await page.mouse.up();
      assert.equal(await sheet.count(), 1, "a drag that ended outside closed it");
    },
    "a sheet keeps the keyboard inside, and there is never a second one": async open => {
      const page = await open("/nowhere", PHONE, 404), menu = page.locator(".dock .tap", { hasText: "Menu" });
      await menu.focus();
      await page.keyboard.press("Enter");
      for (const key of ["Tab", "Shift+Tab"]) for (let step = 0; step < 10; step += 1) {
        await page.keyboard.press(key);
        const at = await focused(page);
        // Past the last link the browser's own bar has its turn, which shows here as the body.
        assert.ok(at.inDialog || at.tag === "BODY", `${key} ${step + 1} reached ${at.tag} “${at.text.slice(0, 40)}”`);
      }
      // Closed and opened again in one go: the late report of the first closing must not empty it.
      await page.evaluate(() => {
        const button = /** @type {HTMLElement} */ (document.querySelector(".dock .tap:last-child"));
        document.querySelector("dialog")?.close(); button.click(); button.click();
      });
      await page.waitForTimeout(100);
      assert.equal(await page.locator("dialog[open]").count(), 1);
      assert.equal(await page.locator("dialog[open] a").count(), 7);
    },
    "after a page change the focus is on the title, and the sheet is gone": async open => {
      const page = await open("/nowhere", PHONE, 404);
      assert.equal((await focused(page)).tag, "BODY", "the first page leaves the focus alone");
      await page.locator(".dock .tap", { hasText: "Menu" }).click();
      await page.locator("dialog[open] a", { hasText: "Personality" }).click();
      await landed(page, "Personality");
      assert.equal(await page.locator("dialog[open]").count(), 0);
      await page.locator(".foot a", { hasText: "Models for each step" }).click();
      await landed(page, "Workflows");
      await page.goBack();
      await landed(page, "Personality");
      // The menu's link to the page you are on only closes it.
      await page.locator(".dock .tap", { hasText: "Menu" }).click();
      await page.locator("dialog[open] a", { hasText: "Personality" }).click();
      await page.waitForFunction(() => !document.querySelector("dialog[open]"));
    },
    "Tab goes through header, content, footer and phone bar": async open => {
      const page = await open("/nowhere", { width: 1024, height: 768 }, 404), order = [];
      for (let step = 0; step < 40; step += 1) {
        await page.keyboard.press("Tab");
        const { area, tag } = await focused(page);
        if (tag === "BODY") break;
        if (order.at(-1) !== area) order.push(area);
      }
      assert.deepEqual(order, ["top", "MAIN", "foot", "dock"]);
    },
    "at the end of a page the bar covers no text, and neither does a two-line message": async open => {
      for (const window of [PHONE, { width: 1024, height: 768 }, { width: 844, height: 390 }]) for (const address of ["/nowhere", "/personality"]) {
        const page = await open(address, window, address === "/nowhere" ? 404 : 200);
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        const last = await box(page.locator(".foot p")), dock = await box(page.locator(".dock"));
        assert.ok(last.bottom <= dock.top, `${address} at ${window.width}: the footer ends at ${last.bottom}, the bar starts at ${dock.top}`);
        assert.ok((await box(page.locator("main"))).bottom <= (await box(page.locator(".foot"))).top);
        // Nothing on these pages says anything yet, so the message is put where the page would put it.
        await page.evaluate(() => {
          const toast = document.createElement("p");
          toast.className = "toast"; toast.textContent = "This comparison is only in this browser for now. Share it from Saved.";
          document.querySelector("body > [role=status]").append(toast);
        });
        const toast = await box(page.locator(".toast"));
        assert.ok(toast.top >= last.bottom && toast.bottom <= dock.top, `${address} at ${window.width}: message ${toast.top}–${toast.bottom}, text to ${last.bottom}, bar from ${dock.top}`);
      }
    },
    "nothing sticks out sideways at any width": async open => {
      const page = await open("/nowhere", PHONE, 404);
      for (const width of [320, 359, 390, 719, 720, 959, 960, 1119, 1120, 1360, 1680]) {
        await page.setViewportSize({ width, height: 700 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `at ${width}`);
      }
    },
    "the red line runs from under the logo to the end of the content": async open => {
      for (const window of [PHONE, LAPTOP]) {
        const page = await open("/nowhere", window, 404);
        const at = await page.evaluate(() => {
          const atlas = document.querySelector(".atlas"), line = getComputedStyle(atlas, "::before"), area = atlas.getBoundingClientRect();
          const logo = document.querySelector(".brand svg").getBoundingClientRect();
          return { x: area.left + parseFloat(line.left) + 1, top: area.top + parseFloat(line.top), bottom: area.top + parseFloat(line.top) + parseFloat(line.height), end: area.bottom, logo: { middle: (logo.left + logo.right) / 2, bottom: logo.bottom } };
        });
        assert.ok(Math.abs(at.x - at.logo.middle) <= 1 && at.top <= at.logo.bottom && Math.abs(at.bottom - at.end) < 1, JSON.stringify(at));
      }
    },
    "the footer's numbers are the data's, and the browser's bar takes the page's colour": async open => {
      const page = await open("/", LAPTOP);
      const words = await page.locator(".foot p").textContent();
      assert.match(words, /^\d{3,} models from \d+ companies\. Rankings captured from Artificial Analysis on \d{1,2} [A-Z][a-z]+ \d{4}\. /);
      assert.match(await page.locator("meta[name=description]").getAttribute("content"), /across \d+ evaluations\.$/);
      assert.equal(await page.locator("link[rel=alternate][type='text/markdown']").count(), 1);
      for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
        await page.emulateMedia({ colorScheme });
        const { bar, ground } = await page.evaluate(() => {
          const meta = [...document.querySelectorAll("meta[name=theme-color]")].find(el => matchMedia(el.getAttribute("media")).matches);
          const probe = document.createElement("i"); probe.style.color = meta.getAttribute("content"); document.body.append(probe);
          return { bar: getComputedStyle(probe).color, ground: getComputedStyle(document.body).backgroundColor };
        });
        assert.equal(bar, ground, colorScheme);
      }
    },
  },
};

async function main() {
  const { values } = parseArgs({ options: { only: { type: "string" }, webkit: { type: "boolean" } } });
  const names = values.only?.split(",") ?? Object.keys(CHECKS), unknown = names.filter(name => !Object.hasOwn(CHECKS, name));
  if (unknown.length) throw new Error(`No group called "${unknown.join(", ")}". There are: ${Object.keys(CHECKS).join(", ")}.`);
  const site = process.env.BASE_URL;
  if (!site || !localHost.isLocalHost(new URL(site).hostname)) throw new Error('Start this through the runner: npm run site -- --run "node scripts/check-site.mjs"');

  const { browser } = await openBrowser(values.webkit ? "webkit" : "chromium");
  let failed = 0, passed = 0;
  try {
    for (const group of names) for (const [name, check] of Object.entries(CHECKS[group])) {
      const contexts = [], errors = [];
      const open = async (address, viewport, status = 200) => {
        const context = await browser.newContext({ viewport });
        contexts.push(context);
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        page.on("pageerror", error => errors.push(error.message));
        const response = await page.goto(new URL(address, site).href, { waitUntil: "networkidle" });
        assert.equal(response.status(), status, `${address} answered ${response.status()}`);
        return page;
      };
      try {
        await check(open);
        assert.deepEqual(errors, [], "errors in the page");
        passed += 1;
        console.log(`ok    ${group}: ${name}`);
      } catch (error) {
        failed += 1;
        console.log(`FAIL  ${group}: ${name}\n      ${error.message.split("\n").slice(0, 12).join("\n      ")}`);
      } finally { await Promise.all(contexts.map(context => context.close())); }
    }
  } finally { await browser.close(); }
  console.log(`${passed} passed, ${failed} failed`);
  return failed ? 1 : 0;
}

main().then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 1; });
