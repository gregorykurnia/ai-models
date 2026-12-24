// Browser checks of the pages: what a visitor does, and what the page answers. Start it through the runner:
//   npm run site -- --run "node scripts/check-site.mjs"                every group
//   npm run site -- --run "node scripts/check-site.mjs --only frame"   one group, or several: frame,ranking
//   add --webkit for Safari's engine
// Each row that builds a page adds its flows to CHECKS. Looks are for shoot.mjs.
import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openBrowser } from "./browser.mjs";
import { advance } from "./clock.cjs";
import localHost from "./local-host.cjs";

const FIRESTORE = process.env.DATA_SOURCE === "firestore";
process.env.DATA_SOURCE = "local"; // for this script's own look at the data: the emulator holds the same, and only Next can read it from there

// For the check of a failing data refresh: a page built at its start, and one that no other model check opens.
const BUILT = "command-a", UNOPENED = "a-x-k2";
let wasBuilt = false;

const PHONE = { width: 390, height: 844 }, LAPTOP = { width: 1440, height: 900 };

const focused = page => page.evaluate(() => {
  const el = document.activeElement;
  return { tag: el?.tagName, text: el?.textContent?.trim() ?? "", inDialog: !!el?.closest("dialog"), area: el?.closest("header, main, footer, .dock")?.className || el?.closest("main")?.tagName };
});
const box = locator => locator.evaluate(el => { const { left, top, right, bottom, width } = el.getBoundingClientRect(); return { left, top, right, bottom, width }; });

// Real viewports complement shoot.mjs's full pages, where the dock is moved to the end.
const modelShot = (page, state) => shot(page, "2.1", `model-${state}`);
const downShot = (page, state, mode) => shot(page, "2.F1", `down-${state}`, mode);
async function shot(page, row, name, mode = "light") {
  const folder = `redesign/shots/${row}`;
  await mkdir(folder, { recursive: true });
  // An open menu can otherwise light up the link that replaced the Menu button under the pointer.
  await page.mouse.move(page.viewportSize().width - 1, 0); // the left edge can be a row of a scrolled list
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(folder, `${name}-${page.viewportSize().width}-${mode}-site.png`) });
}

// Baselines alone can't detect a raised dash in larger type. Compare the ink in the light-mode row.
async function checkDash(page) {
  const row = page.locator(".facts dl div").filter({ hasText: "Time per task" });
  if (!await row.locator("dd.na").count()) return;
  const { data, info: { width, height, channels } } = await sharp(await row.screenshot()).raw().toBuffer({ resolveWithObject: true });
  const middle = (start, end) => {
    let first = height, last = -1;
    for (let y = 0; y < height; y++) for (let x = start; x < end; x++) {
      if (data[(y * width + x) * channels] < 190) {
        first = Math.min(first, y);
        last = y;
      }
    }
    assert.ok(last >= first, "no ink found in the fact row");
    return (first + last) / 2;
  };
  assert.ok(Math.abs(middle(0, width - 24) - middle(width - 24, width)) <= 2, "dash sits above or below its label");
}

/** Follows a link to another page and waits for its title to have the focus. */
const landed = (page, title) => page.waitForFunction(title => document.activeElement?.tagName === "H1" && document.activeElement.textContent === title, title);

/** The same for a list, whose title is also the button that opens the others. */
const arrived = (page, name) => page.waitForFunction(name => document.activeElement?.id === "h" && document.activeElement.querySelector(".wide")?.textContent === name, name);

/** Runs in the page from its first moment: notes every row that is on screen in any frame, in `rowsSeen`. */
function watchRows() {
  const seen = /** @type {any} */ (window).rowsSeen = [], known = new Set();
  (function look() {
    for (const row of document.querySelectorAll(".rows .row")) {
      if (!row.checkVisibility()) continue;
      const one = { name: row.querySelector(".who a").textContent, company: row.querySelector(".co").textContent, pinned: row.classList.contains("ref"), flat: row.parentElement.classList.contains("flat"), path: location.pathname };
      const key = JSON.stringify(one);
      if (!known.has(key)) { known.add(key); seen.push(one); }
    }
    requestAnimationFrame(look);
  })();
}

/** Each check gets `open(address, window)`, which gives a fresh page. */
const CHECKS = {
  text: {
    "assistants and crawlers get direct links to public pages": async () => {
      const site = process.env.BASE_URL;
      const read = async path => {
        const response = await fetch(new URL(path, site), { redirect: "manual" });
        assert.equal(response.status, 200, `${path} answered ${response.status}`);
        return response.text();
      };
      const robots = await read("/robots.txt");
      for (const path of ["/saved", "/api/"]) assert.ok(robots.split("\n").includes(`Disallow: ${path}`));
      const xml = await read("/sitemap.xml");
      const links = new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]));
      for (const path of ["/table", "/compare"]) assert.ok(links.has(site + path), path);
      for (const link of links) {
        assert.equal(new URL(link).origin, site);
        assert.doesNotMatch(new URL(link).pathname, /^\/(models|saved)(\/|$)/);
      }
      for (const path of ["/llms.txt", "/llms-full.txt"]) {
        const copy = await read(path);
        if (path === "/llms.txt") assert.ok(copy.includes(`[Full table](${site}/table)`));
        for (const match of copy.matchAll(/https?:\/\/[^\s)]+/g)) {
          const url = new URL(match[0].replace(/\.$/, ""));
          if (url.origin === site) links.add(url.href);
        }
      }
      for (const link of links) await read(link);
      console.log(`Checked ${links.size} public links`);
    },
  },
  old: {
    "an old address answers once, straight with the new one": async open => {
      const site = (await open("/about/data", LAPTOP)).url();
      const ask = async address => {
        const response = await fetch(new URL(address, site), { redirect: "manual" }), to = response.headers.get("location");
        await response.arrayBuffer();
        const { pathname, search } = new URL(to ?? "/", site);
        return [response.status, to && pathname + search];
      };
      const moved = {
        "/?mq=a&mp=X&mf=1&ms=critpt&md=desc": "/table?q=a&provider=X&starred=1&sort=critpt&direction=desc",
        "/?mview=table": "/table?sort=intelligence-index&direction=asc",
        "/?mq=Claude%20Opus%205.6%20(max%2C%20x)": "/table?q=Claude+Opus+5.6+%28max%2C+x%29&sort=intelligence-index&direction=asc",
        ...Object.fromEntries(["mq=a", "mp=X", "mf=1", "ms=critpt", "md=desc", "mi=2", "mz=50"].map(key => ["/?" + key, null])),
        "/leaderboards/critpt?sort=score_value&page=2": "/table/critpt?sort=score_value&direction=asc",
        "/leaderboards/terminal-bench-4-0?sort=time_per_task": "/table/terminal-bench-4-1?sort=time_per_task&direction=asc",
        "/leaderboards/terminal-bench-4-0?direction=desc": "/table/terminal-bench-4-1?direction=desc&sort=source_rank",
        "/leaderboards/terminal-bench-4-0?page=1&q=opus": "/leaderboards/terminal-bench-4-1?q=opus",
        "/leaderboards/terminal-bench-4-0?q=old&q=opus": "/leaderboards/terminal-bench-4-1?q=opus",
        "/leaderboards/terminal-bench-4-0?size=": "/leaderboards/terminal-bench-4-1",
        "/?mp=&mp=OpenAI": "/table?provider=OpenAI&sort=intelligence-index&direction=asc",
        "/personality?p=&p=Anthropic": "/personality?provider=Anthropic",
        "/personality?index=warmth&s=sincere&d=asc": "/personality/sincere?sort=least",
        ...Object.fromEntries(["index=warmth", "trait=sincere", "s=warmth", "d=asc", "p=OpenAI", "f=1", "i=2", "z=50"].map(key => ["/personality?" + key, null])),
        "/suitability": "/compare", "/suitability?category=abc&returnTo=x": "/compare?category=abc",
        "/suitability/saved?q=a&category=b&category=c": "/saved?q=a&category=b&category=c",
        "/suitability/task-1?returnTo=x": "/saved/task-1", "/suitability/task-1?edit=1": "/saved/task-1/edit",
      };
      for (const [old, now] of Object.entries(moved)) {
        const [status, to] = await ask(old);
        assert.equal(status, 307, old);
        if (now) assert.equal(to, now, old);
        assert.deepEqual(await ask(to), [200, null], `${old} → ${to}`);
      }
      for (const same of ["/", "/?q=opus&sort=cost_usd", "/leaderboards/critpt?q=a&sort=cost_usd&direction=asc", "/personality?q=opus&provider=OpenAI&sort=least", "/table?sort=average", "/workflows"])
        assert.deepEqual(await ask(same), [200, null], same);
      assert.deepEqual(await ask("/leaderboards/terminal-bench-4-0?q=opus"), [308, "/leaderboards/terminal-bench-4-1?q=opus"]);
      assert.deepEqual(await ask("/leaderboards/terminal-bench-4-0"), [308, "/leaderboards/terminal-bench-4-1"]);
      for (const gone of ["/workflows/%ZZ", "/suitability/%ZZ", "/leaderboards/%ZZ?sort=model", "/suitability/a/b", "/leaderboards/nope"]) assert.deepEqual(await ask(gone), [404, null], gone);
      assert.deepEqual(await ask("/leaderboards/nope?sort=model"), [307, "/table/nope?sort=model&direction=asc"]);
      assert.deepEqual(await ask("/table/nope?sort=model&direction=asc"), [404, null]);
    },
    "in a browser the old link keeps its place, order and category": async open => {
      const page = await open("/suitability#methodology", LAPTOP);
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).hash, "/compare#methodology");
      await page.locator("#methodology[open]").waitFor();

      await page.goto(new URL("/personality?index=warmth&s=sincere&d=asc", page.url()).href, { waitUntil: "networkidle" });
      await arrived(page, "Sincere").catch(() => {});
      assert.match(await page.locator(".say").first().textContent(), /shows? the least/);

      // Of several categories, the list opens the first that is still there.
      const categories = new URL("/api/suitability/categories", page.url()).href;
      const { id } = await (await page.request.post(categories, { data: { name: `Old link ${Date.now()}` } })).json();
      try {
        await page.goto(new URL(`/suitability/saved?q=a&category=gone&category=${id}&category=later`, page.url()).href);
        await page.waitForURL(url => url.pathname === "/saved" && url.search === `?q=a&category=${id}`);
      } finally { await page.request.delete(`${categories}/${id}`); }
    },
  },
  workflows: {
    "without scripts every step has its goal, pick, runners-up and notes, and the list leads to it": async open => {
      const { steps } = JSON.parse(await readFile("workflows/sales-proposal.json", "utf8"));
      const page = await open("/workflows/sales-proposal", LAPTOP, 200, { javaScriptEnabled: false });
      assert.equal(await page.locator(".step").count(), steps.length);
      for (const { id, title, goal, note, other_checks: check } of steps) {
        const step = page.locator(`#step-${id}`), words = (await step.textContent()).replace(/\s+/g, " ");
        for (const text of [title, goal, note, check]) if (text) assert.ok(words.includes(text.replace(/\s+/g, " ").trim()), `${id}: ${text}`);
        assert.ok(await step.locator(".row.first b").count() === 1 || words.includes("None of your models"), `${id}: no pick`);
        assert.ok(await page.locator(`.side a[href="#step-${id}"]`).isVisible(), id);
      }
      await page.locator('.side a[href="#step-3a"]').click();
      assert.ok(Math.abs((await box(page.locator("#step-3a"))).top) <= 2);
    },
    "unknown and malformed addresses are not found, and an encoded letter opens the workflow": async open => {
      for (const slug of ["nope", "%ZZ", "%FF"]) {
        const page = await open(`/workflows/${slug}`, PHONE, 404);
        assert.equal(await page.locator("#h").textContent(), "There’s nothing here", slug);
      }
      const page = await open("/workflows/%73ales-proposal", PHONE);
      assert.equal(await page.locator("#h").textContent(), "Sales proposal");
    },
    "an address with a step opens on it, also after a reload and from another page": async open => {
      for (const window of [PHONE, { width: 1024, height: 768 }, { width: 844, height: 390 }, LAPTOP]) {
        const page = await open("/workflows/sales-proposal#step-3a", window), at = `at ${window.width}`;
        const there = async when => {
          await page.waitForFunction(() => Math.abs(document.getElementById("step-3a")?.getBoundingClientRect().top ?? 99) <= 2, undefined, { timeout: 3000 }).catch(() => assert.fail(`${when} ${at}: step 3a isn't at the top`));
          assert.ok(await page.locator("#title-3a").evaluate(el => { const { left, top, height } = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(left + 2, top + height / 2)); }), `${when} ${at}: its title is covered`);
          // The mark comes with the scripts, which on a busy machine start after the browser has scrolled.
          await page.waitForFunction(() => document.querySelector('[aria-current="true"]')?.getAttribute("href") === "#step-3a", undefined, { timeout: 3000 }).catch(() => assert.fail(`${when} ${at}: step 3a isn't marked`));
        };
        await there("opened");
        if (window !== PHONE) await shot(page, "2.4", "workflow-step-3a");
        await page.reload({ waitUntil: "networkidle" });
        await there("reloaded");
      }
    },
    "the list follows the scroll to the last step and stays in view, and a link marks its own step however short": async open => {
      for (const window of [LAPTOP, { width: 1180, height: 500 }]) {
        const page = await open("/workflows/sales-proposal", window), mark = page.locator(".side [aria-current]");
        assert.equal(await mark.count(), 1);
        const ids = await page.locator(".step").evaluateAll(steps => steps.map(step => step.id)), seen = [];
        for (let y = 0, end = false; !end; y += 200) {
          end = await page.evaluate(y => { scrollTo(0, y); return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => resolve(scrollY + innerHeight >= document.documentElement.scrollHeight - 1), 20)))); }, y);
          const id = (await mark.getAttribute("href")).slice(1);
          if (seen.at(-1) !== id) seen.push(id);
          const side = await box(page.locator(".side")), one = await box(mark);
          assert.ok(one.top >= side.top - 1 && one.bottom <= side.bottom + 1, `${id} is out of sight in the list`);
        }
        assert.deepEqual(seen, ids);
        await shot(page, "2.4", `workflow-end-${window.height}`);
        for (const id of [...ids].reverse()) {
          await page.locator(`.side a[href="#${id}"]`).click();
          await page.waitForTimeout(60);
          assert.equal(await mark.getAttribute("href"), `#${id}`);
          assert.equal(await page.evaluate(() => document.activeElement?.closest("section")?.id), id);
          assert.ok((await box(page.locator(`#${id} h2`))).top < window.height, id);
        }
        await page.goBack();
        await page.waitForFunction(id => location.hash === `#${id}` && document.querySelector(".side [aria-current]")?.getAttribute("href") === `#${id}`, ids[1]);
      }
    },
    "steps open from the bar, clear of it and of the sheet": async open => {
      for (const window of [{ width: 1024, height: 768 }, PHONE, { width: 844, height: 390 }]) {
        const page = await open("/workflows/sales-proposal", window), sheet = page.locator("dialog[open]");
        await page.locator(".dock .pick").click();
        assert.equal(await sheet.locator("li").count(), 14);
        await sheet.locator('a[href="#step-6"]').click();
        await page.waitForFunction(() => !document.querySelector("dialog[open]") && document.activeElement?.id === "title-6");
        assert.ok(Math.abs((await box(page.locator("#step-6"))).top) <= 2);
        assert.equal(new URL(page.url()).hash, "#step-6");
        await page.locator(".dock .pick").click();
        assert.equal(await sheet.locator("[aria-current]").getAttribute("href"), "#step-6");
        await sheet.evaluate(el => el.scrollTo(0, el.scrollHeight));
        await shot(page, "2.4", "workflow-steps-scrolled");
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => document.activeElement?.className === "pick");
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        assert.ok((await box(page.locator(".foot p"))).bottom <= (await box(page.locator(".dock"))).top);
      }
    },
    "a list scrolled inside its sheet or beside the page cuts no words at its edges, and an arrow says there is more": async open => {
      /** The 6 px along an edge, `inset` px in from the sides, are one plain colour. */
      const plain = async (page, { left, width }, top, inset, at) => {
        const edge = await page.screenshot({ clip: { x: left + inset, y: Math.round(top), width: width - 2 * inset, height: 6 } });
        assert.ok((await sharp(edge).stats()).channels.every(({ min, max }) => max - min <= 2), `words at the edge: ${at}`);
      };
      const has = (page, selector, name, wanted) => page.waitForFunction(([selector, name, wanted]) => document.querySelector(selector)?.classList.contains(name) === wanted, [selector, name, wanted], { timeout: 5000 });
      for (const window of [{ width: 1024, height: 768 }, PHONE, { width: 844, height: 390 }]) {
        const page = await open("/workflows/sales-proposal", window), sheet = page.locator("dialog[open]");
        await page.locator(".dock .pick").click();
        await has(page, "dialog[open]", "down", false);
        for (const by of [40, 58, 66, 74, 82]) {
          await sheet.evaluate((el, by) => { el.scrollTop = by; }, by);
          await has(page, "dialog[open]", "down", true);
          const bar = await box(sheet.locator(".bar"));
          await plain(page, bar, bar.bottom + 1, 0, `under the sheet's title, ${JSON.stringify({ window, by })}`);
        }
        await page.keyboard.press("Escape");
        await page.locator(".dock .pick").click();
        await has(page, "dialog[open]", "down", false);
      }
      for (const [address, window] of [["/workflows/sales-proposal", { width: 1440, height: 900 }], ["/workflows/sales-proposal", { width: 1180, height: 820 }], ["/", { width: 1180, height: 600 }]]) {
        const page = await open(address, window), side = page.locator(".side");
        await has(page, ".side", "more", true);
        await page.evaluate(() => scrollTo(0, 200));
        for (const by of [0, 9, 18, 27]) {
          await side.evaluate((el, by) => { el.scrollTop = by; }, by);
          await plain(page, await box(side), window.height - 7, 24, `at the end of the side list, ${JSON.stringify({ address, by })}`);
        }
        await side.evaluate(el => { el.scrollTop = el.scrollHeight; });
        await has(page, ".side", "more", false);
        assert.ok((await box(side.locator("a").last())).bottom <= window.height - 20);
      }
    },
    "why a model fits, on to its page, and back to the same step": async open => {
      for (const window of [PHONE, LAPTOP]) {
        const page = await open("/workflows/sales-proposal", window), sheet = page.locator("dialog[open]"), requests = [];
        page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/models/")) requests.push(request.url()); });
        const why = page.locator("#step-4 .row b button").nth(1), name = await why.textContent();
        await why.scrollIntoViewIfNeeded();
        await why.click();
        const title = await sheet.locator("h2").textContent();
        assert.ok(title.startsWith(name));
        assert.match(await sheet.locator(".lead-in").textContent(), /^Fit \d+ for “.+”\. That’s the average of the points below\.$/);
        await page.keyboard.press("Escape");
        await page.waitForFunction(name => document.activeElement?.textContent === name && !document.querySelector("dialog[open]"), name);
        assert.deepEqual(requests, [], "a model page was loaded before it was asked for");

        const inView = () => page.waitForFunction(() => { const step = document.getElementById("step-4"); if (!step) return false; const { top, bottom } = step.getBoundingClientRect(); return top < innerHeight * .6 && bottom > innerHeight * .2; }, undefined, { timeout: 5000 });
        for (const way of ["the browser's Back", "the link back"]) {
          await why.click();
          await sheet.getByRole("link", { name: "See all its ranks" }).click();
          await landed(page, title);
          const back = window === PHONE ? page.locator(".dock .bk") : page.locator("a.back");
          assert.match(await back.textContent(), /Sales proposal/);
          if (way === "the link back") await back.click(); else await page.goBack();
          await inView().catch(async () => assert.fail(`${way} at ${window.width}: step 4 isn't in view, ${JSON.stringify(await page.evaluate(() => [location.href, scrollY]))}`));
          await page.waitForFunction(() => document.activeElement?.id === "title-4", undefined, { timeout: 3000 }).catch(async () => assert.fail(`${way} at ${window.width}: the focus is on ${JSON.stringify(await focused(page))}`));
        }
        if (window !== PHONE) continue;
        await shot(page, "2.4", "workflow-returned");
        // A workflow has no search box: the bar's Search goes to a ranking.
        await why.click();
        await sheet.getByRole("link", { name: "See all its ranks" }).click();
        await landed(page, title);
        await page.locator(".dock button", { hasText: "Search" }).click();
        await page.waitForFunction(() => location.pathname === "/" && document.activeElement?.matches(".find input"));
      }
    },
    "a star on a step is the same star on the model's page": async open => {
      const page = await open("/workflows/sales-proposal", PHONE), row = page.locator("#step-1 .row").first();
      await row.locator(".st").click();
      assert.equal(await row.locator(".st").getAttribute("aria-pressed"), "true");
      assert.equal(await page.locator("dialog[open]").count(), 0, "the star opened the sheet");
      await row.locator("b button").click();
      await page.locator("dialog[open]").getByRole("link").click();
      await page.locator(".facts .act.on", { hasText: "Starred" }).waitFor();
    },
    "the longer list opens in place and closes again": async open => {
      const page = await open("/workflows/sales-proposal", PHONE), step = page.locator(".step").filter({ has: page.locator(".tail button") }).first();
      const button = step.locator(".tail button"), rows = step.locator(".row"), before = await rows.count(), count = Number(/Show the top (\d+)/.exec(await button.textContent())[1]);
      await button.evaluate(el => el.scrollIntoView({ block: "center" })); // clear of the bar
      const top = (await box(step)).top;
      await button.click();
      assert.equal(await rows.count(), count);
      assert.deepEqual([await button.textContent(), await button.getAttribute("aria-expanded")], ["Show fewer", "true"]);
      assert.ok(Math.abs((await box(step)).top - top) <= 1, "the page jumped");
      await rows.last().locator("b button").click();
      assert.ok(await page.locator("dialog[open] .sets").count());
      await page.keyboard.press("Escape");
      await button.click();
      assert.equal(await rows.count(), before);
    },
    "the longest words fit at 320 px, on the page and in every sheet": async open => {
      for (const slug of ["sales-proposal", "client-meeting-followup", "meeting-summary"]) {
        const page = await open(`/workflows/${slug}`, { width: 320, height: 640 });
        for (const button of await page.locator(".tail button").all()) await button.click();
        const wide = scope => page.evaluate(scope => [...document.querySelectorAll(scope)].filter(el => {
          if (!el.checkVisibility() || !el.childNodes.length || el.closest(".dock, .sr")) return false;
          const range = document.createRange(); range.selectNodeContents(el);
          const { left, right } = range.getBoundingClientRect();
          return right > innerWidth + .5 || left < -.5;
        }).map(el => el.textContent.slice(0, 60)), scope);
        assert.deepEqual(await wide("main *"), [], slug);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, slug);
        for (const row of await page.locator(".step .row b button").all()) {
          await row.click();
          const sheet = page.locator("dialog[open]"), name = `${slug}: ${await row.textContent()}`;
          const [content, room] = await sheet.evaluate(el => [el.scrollWidth, el.clientWidth]);
          assert.ok(content <= room, `${name}: its sheet scrolls sideways, ${content} in ${room} px`);
          assert.deepEqual(await wide("dialog[open] *"), [], name);
          await page.keyboard.press("Escape");
        }
        if (slug === "sales-proposal") {
          await page.locator(".step .row b button").nth(9).click();
          await shot(page, "2.4", "workflow-why");
        }
      }
    },
    // Made-up data, so only in a site built for it: SITE_FIXTURES=1 npm run site -- --run "…"
    ...process.env.SITE_FIXTURES ? { "a step without a pick says why, and one model stands alone": async open => {
      for (const window of [PHONE, LAPTOP]) {
        const page = await open("/fixture/workflow", window), none = page.locator("#step-1"), alone = page.locator("#step-2");
        assert.match(await none.textContent(), /None of your models ranks high enough for this step\.Fit best, but rank too low: .+Evaluations with no ranks yet: GDP\.pdf\./);
        assert.equal(await none.locator(".row").count(), 0);
        assert.equal(await alone.locator(".row").count(), 1);
        assert.equal(await page.locator('.side a[href="#step-1"] span').textContent(), "No pick");
        await none.evaluate(el => el.scrollIntoView());
        await shot(page, "2.4", "workflow-no-pick");
        await alone.locator("b button").click();
        assert.equal(await page.locator("dialog[open] table").count(), 1);
      }
    } } : {},
    "your models are beside the list of workflows, or in the sheet, at the address that names them": async open => {
      const wide = await open("/workflows#workflow-models", LAPTOP);
      assert.ok(await wide.locator("#workflow-models li").first().isVisible());
      assert.equal(await wide.locator("dialog[open]").count(), 0);
      const phone = await open("/workflows#workflow-models", PHONE);
      await phone.locator("dialog[open] li").first().waitFor();
      assert.equal(await phone.locator("dialog[open] li").count(), await wide.locator("#workflow-models li").count());
      await phone.keyboard.press("Escape");
      await phone.locator(".flow").first().click();
      await landed(phone, "Sales proposal");
      await phone.locator("a.back").click();
      await landed(phone, "Workflows");
      assert.equal(await phone.locator("dialog[open]").count(), 0);
    },
  },
  about: {
    "its sections open from the list and the bar, and the list follows the scroll to the end": async open => {
      const page = await open("/about/data", LAPTOP), mark = page.locator(".side [aria-current]");
      const ids = await page.locator(".prose section").evaluateAll(all => all.map(each => each.id));
      assert.equal(await mark.getAttribute("href"), `#${ids[0]}`);
      for (const id of ids) {
        await page.locator(`.side a[href="#${id}"]`).click();
        await page.waitForTimeout(60);
        assert.equal(await mark.getAttribute("href"), `#${id}`);
        const { top } = await box(page.locator(`#${id} h2`));
        assert.ok(top >= 0 && top < LAPTOP.height, id);
      }
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForFunction(id => document.querySelector(".side [aria-current]").getAttribute("href") === `#${id}`, ids[0]);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForFunction(id => document.querySelector(".side [aria-current]").getAttribute("href") === `#${id}`, ids.at(-1));
      for (const window of [{ width: 1024, height: 768 }, PHONE]) {
        const small = await open("/about/data", window);
        await small.locator(".dock .pick").click();
        assert.equal(await small.locator("dialog[open] li").count(), ids.length);
        await small.locator('dialog[open] a[href="#costs"]').click();
        await small.waitForFunction(() => !document.querySelector("dialog[open]") && document.activeElement?.id === "title-costs");
        assert.ok(Math.abs((await box(small.locator("#costs"))).top - 24) <= 2);
        await shot(small, "2.4", "about-costs");
      }
    },
  },
  table: {
    "cold 404 and the first 50 average ranks without scripts": async open => {
      await open("/table/nope", PHONE, 404);
      const page = await open("/table", PHONE, 200, { javaScriptEnabled: false });
      assert.equal(await page.locator("tbody tr").count(), 50);
      assert.equal(await page.locator("th[aria-sort=ascending]").textContent(), "Average rank");
      const ranks = await page.locator("tbody td:first-of-type").evaluateAll(cells => cells.map(c => Number(c.firstChild.textContent)));
      assert.deepEqual(ranks, ranks.toSorted((a, b) => a - b));
    },
    "every evaluation orders all costs, task times and first answers by raw value both ways, gaps last": async open => {
      const { require: load } = await import("tsx/cjs/api");
      const { getMasterDataset } = load("../src/lib/data.ts", import.meta.url);
      const { evaluationCosts } = load("../src/lib/evaluation-costs.ts", import.meta.url);
      const { evaluationTimePerTask } = load("../src/lib/model-speed.ts", import.meta.url);
      const { formatCost } = load("../src/lib/score-format.ts", import.meta.url);
      const { buildCatalogue } = load("../src/lib/catalogue.ts", import.meta.url);
      const { getPersonalityDataset } = load("../src/lib/personality.ts", import.meta.url);
      const { evaluations, rows } = await getMasterDataset();
      const { byKey } = buildCatalogue(rows, getPersonalityDataset().models);
      const page = await open("/table", LAPTOP);
      for (const { id, slug } of evaluations) {
        const ranked = rows.filter(row => row.model.trim() && row.cells[id]);
        const { costs, decimals } = evaluationCosts(id, rows);
        const byHref = new Map(ranked.map(row => ["/models/" + byKey.get(row.identity_key).slug, row]));
        const response = await page.goto(new URL("/table/" + slug + "?show=all", page.url()).href);
        assert.equal(response.status(), 200);
        await page.locator(".stage:not(.built) tbody tr").last().waitFor();
        for (const [title, read, format] of [
          ["Cost per task", row => costs.get(row.identity_key), v => formatCost(v, decimals)],
          ["Time per task", row => evaluationTimePerTask(id, row.speed), v => (v / 60).toFixed(1) + " min"],
          ["First answer", row => row.speed?.first_answer_s ?? null, v => v.toFixed(1) + " s"],
        ]) {
          const heading = page.getByRole("button", { name: title, exact: true });
          for (const direction of ["ascending", "descending"]) {
            await heading.click();
            const result = await heading.evaluate(button => {
              const th = button.closest("th");
              return { order: th.ariaSort, values: Array.from(th.closest("table").tBodies[0].rows, r =>
                [r.querySelector("a").getAttribute("href"), r.cells[th.cellIndex].textContent]) };
            });
            const where = [slug, title, direction].join(" ");
            assert.equal(result.order, direction, where);
            assert.equal(result.values.length, ranked.length, where);
            const actual = result.values.map(([href, shown]) => {
              const raw = read(byHref.get(href));
              assert.equal(shown, raw == null ? "–" : format(raw), where + " " + href);
              return raw;
            });
            const expected = ranked.map(read).sort((a, b) => a == null ? Number(b != null) : b == null ? -1 : direction === "ascending" ? a - b : b - a);
            assert.deepEqual(actual, expected, where);
          }
        }
      }
    },
    "the download includes filtered rows beyond the first 50, and the phone can change views and export": async open => {
      const page = await open("/table?%71=gpt,claude,gemini", PHONE);
      const count = Number((await page.locator(".cap [aria-live]").textContent()).split(" ")[0]);
      assert.ok(count > 50);
      assert.equal(await page.locator("tbody tr").count(), 50);
      await page.getByRole("button", { name: "Filter", exact: true }).click();
      const download = page.waitForEvent("download");
      await page.locator("dialog[open]").getByText("Export as CSV", { exact: true }).click();
      const file = await download;
      assert.equal(file.suggestedFilename(), "master-leaderboard.csv");
      const lines = (await readFile(await file.path(), "utf8")).trim().split("\r\n").slice(1);
      assert.equal(lines.length, count);
      assert.ok(lines.every(line => /gpt|claude|gemini/i.test(line)));
      await page.locator("dialog[open] .bar button").click();
      await page.locator(".dock .pick").click();
      const last = page.locator("dialog[open] a").last();
      await last.scrollIntoViewIfNeeded();
      const bar = await box(page.locator("dialog[open] .bar")), bottom = await box(last);
      assert.ok(bottom.top >= bar.bottom && bottom.bottom <= PHONE.height);
      await shot(page, "2.3", "table-choices-end");
      await page.locator("dialog[open] a[href^='/table/personality']").click();
      await page.locator("th[aria-sort=descending]", { hasText: "Expressiveness" }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get("q"), "gpt,claude,gemini");
    },
    "picked evaluations narrow the table to their average, which skips blanks, and survive a reload and another view": async open => {
      for (const viewport of [PHONE, LAPTOP]) {
        const page = await open("/table?sort=economics-index", viewport);
        if (viewport === PHONE) await page.getByRole("button", { name: "Filter", exact: true }).click();
        await page.getByRole("button", { name: "Pick evaluations", exact: true }).click();
        const sheet = page.locator("dialog[open]");
        for (const name of [/^CritPt ?\d+$/, /^Terminal-Bench 4\.1 ?\d+$/, /^Intelligence Index ?\d+$/]) await sheet.getByRole("checkbox", { name }).check();
        await sheet.getByRole("button", { name: "Done", exact: true }).click();
        const read = () => page.locator(".stage:not(.built) table").evaluate(table => ({
          heads: [...table.tHead.rows[0].cells].map(c => c.textContent), sorted: table.querySelector("[aria-sort=ascending]")?.textContent,
          rows: [...table.tBodies[0].rows].map(r => [...r.cells].slice(1, 5).map(c => c.firstChild.textContent).concat(r.cells[1].querySelector("small")?.textContent ?? "")),
        }));
        const before = await read();
        assert.equal(before.heads.length, 8);
        assert.equal(before.sorted, "Average rank", "the order falls back when its column is not picked");
        for (const [average, ...rest] of before.rows) {
          const note = rest.pop(), ranks = rest.filter(v => v !== "–").map(Number);
          assert.equal(average, ranks.length ? (ranks.reduce((a, b) => a + b, 0) / ranks.length).toFixed(1) : "–");
          assert.equal(note, !ranks.length ? "" : ranks.length === 3 ? "3 ranks" : `${ranks.length} of 3 ranks`);
        }
        await page.reload();
        await page.locator(".stage:not(.built) tbody tr").first().waitFor();
        assert.deepEqual(await read(), before);
        if (viewport === LAPTOP) {
          const what = page.getByRole("combobox", { name: "What the table shows" });
          await what.selectOption("personality");
          await page.waitForURL("**/table/personality?*");
          await what.selectOption("");
          await page.waitForURL(url => url.pathname === "/table");
          await page.locator("th[aria-sort=ascending]", { hasText: "Average rank" }).waitFor();
          assert.deepEqual((await read()).heads, before.heads);
          await page.getByRole("button", { name: "3 evaluations", exact: true }).click();
          await sheet.getByRole("button", { name: "Show all evaluations", exact: true }).click();
          assert.equal(new URL(page.url()).searchParams.has("pick"), false);
        }
      }
    },
    "an unreadable star list stays untouched, and a fast export already uses the typed filter": async open => {
      const page = await open("/table", LAPTOP);
      const { require: load } = await import("tsx/cjs/api");
      const { FAVORITES_STORAGE_KEY } = load("../src/lib/model-favorites.ts", import.meta.url);
      await page.evaluate(key => localStorage.setItem(key, "broken"), FAVORITES_STORAGE_KEY);
      await page.goto(new URL("/table?starred=1", page.url()).href);
      await page.getByText(/stars can’t be read/).waitFor();
      assert.equal(await page.locator("tbody tr").count(), 0);
      assert.equal(await page.evaluate(key => localStorage.getItem(key), FAVORITES_STORAGE_KEY), "broken");
      await page.locator(".clear").click();
      const pending = page.waitForEvent("download");
      await page.locator(".tools").evaluate(tools => {
        const field = tools.querySelector("input");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "claude");
        field.dispatchEvent(new Event("input", { bubbles: true }));
        tools.querySelector("button:last-child").click();
      });
      const lines = (await readFile(await (await pending).path(), "utf8")).trim().split("\r\n").slice(1);
      assert.ok(lines.length && lines.every(line => /claude/i.test(line)));
    },
    "filtered deep links and reloads never flash other rows": async open => {
      const page = await open("/table", PHONE);
      await page.context().addInitScript(() => {
        window.seen = new Set();
        (function look() {
          for (const name of document.querySelectorAll(".big tbody b")) if (name.checkVisibility()) window.seen.add(name.textContent);
          requestAnimationFrame(look);
        })();
      });
      for (const visit of [() => page.goto(new URL("/table?%71=claude", page.url()).href), () => page.reload()]) {
        await visit();
        await page.locator(".stage:not(.built) tbody b").first().waitFor();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
        const seen = await page.evaluate(() => [...window.seen]);
        assert.ok(seen.length && seen.every(name => /claude/i.test(name)), seen.join(", "));
      }
    },
    "sticky names and headings meet at the corner, the last row clears the dock and sorting survives a model visit": async open => {
      for (const viewport of [PHONE, LAPTOP]) {
        const page = await open("/table?show=all", viewport);
        const tw = page.locator(".tw");
        assert.ok(await page.locator(".side-on.more.down").count());
        await tw.evaluate(el => {
          el.scrollIntoView({ block: "start" });
          el.scrollTo(el.scrollWidth, el.scrollHeight);
        });
        await page.locator(".side-on:not(.more):not(.down)").waitFor();
        const area = await box(tw), head = await box(page.locator("thead th").last()), name = await box(page.locator("tbody th").last());
        const last = await box(page.locator("tbody tr:last-child td:last-child")), dock = await box(page.locator(".dock"));
        assert.ok(Math.abs(area.left - name.left) < 1 && Math.abs(area.top - head.top) < 1);
        assert.ok(head.bottom <= last.top && last.left >= name.right && last.bottom <= (dock.height ? dock.top : viewport.height));
        assert.ok(Math.abs(area.right - last.right) <= 1 && Math.abs(last.bottom - area.bottom) <= 2);
        await shot(page, "2.3", "table-end");
        const before = await tw.evaluate(el => el.scrollLeft);
        const heading = page.locator("thead th").last();
        for (const direction of ["ascending", "descending"]) {
          await heading.locator("button").click();
          assert.equal(await heading.getAttribute("aria-sort"), direction);
          assert.equal(await tw.evaluate(el => el.scrollLeft), before);
        }
        const url = page.url();
        await page.locator("tbody th a").last().click();
        await page.waitForURL("**/models/*");
        await page.goBack();
        await page.locator(".stage:not(.built) th[aria-sort=descending]").waitFor();
        assert.equal(page.url(), url);
        assert.equal(await heading.getAttribute("aria-sort"), "descending");
        assert.equal(await tw.evaluate(el => el.scrollLeft), before);
      }
    },
    "wrapped labels have breathing room and a table opens on a whole row after resizing": async open => {
      const page = await open("/table/aa-briefcase-analytical-quality-elo", PHONE);
      const problems = [];
      const dock = page.locator(".dock .pick");
      const padding = await dock.evaluate(button => {
        const rect = button.getBoundingClientRect();
        return Math.min(button.querySelector("small").getBoundingClientRect().top - rect.top,
          rect.bottom - button.querySelector("b").getBoundingClientRect().bottom);
      });
      if (padding < 8) problems.push("wrapped dock label too close to the edge");
      for (const viewport of [{ width: 1024, height: 768 }, { width: 760, height: 1024 }, LAPTOP, PHONE]) {
        await page.setViewportSize(viewport);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const last = await page.locator(".tw").evaluate(el => {
          const bottom = el.getBoundingClientRect().top + el.clientHeight;
          const row = [...el.querySelectorAll("tbody tr")].filter(r => r.getBoundingClientRect().top < bottom - 1).at(-1);
          return { name: row.querySelector("b").textContent, gap: bottom - row.getBoundingClientRect().bottom };
        });
        if (Math.abs(last.gap) > 1) problems.push(viewport.width + " cuts " + last.name + " by " + -last.gap);
      }
      await page.goto(new URL("/table?show=all", page.url()).href);
      await page.locator(".stage:not(.built) tbody th").last().waitFor();
      const tight = await page.locator("tbody th").evaluateAll(names => names.filter(cell => {
        const rect = cell.getBoundingClientRect();
        return cell.querySelector("b").getBoundingClientRect().top - rect.top < 7 ||
          rect.bottom - cell.querySelector("small").getBoundingClientRect().bottom < 7;
      }).map(cell => cell.querySelector("b").textContent));
      if (tight.length) problems.push(tight.length + " tight model labels, including " + tight.at(-1));
      assert.deepEqual(problems, []);
    },
    "long names, settings, companies and evaluation titles fit at both extremes": async open => {
      for (const width of [320, 1440]) {
        const page = await open("/table?show=all", { ...PHONE, width });
        const long = await page.locator("optgroup[label='One evaluation'] option").evaluateAll(nodes => nodes.sort((a,b) => b.text.length - a.text.length)[0].value);
        const check = async selector => {
          assert.deepEqual(await page.locator(selector).evaluateAll(nodes => nodes.filter(n =>
            n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1).map(n => n.textContent).slice(0, 4)), []);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        };
        await check("tbody th, tbody b, thead button");
        assert.ok(await page.locator(".tw").evaluate(el => {
          const space = el.clientWidth - el.querySelector("th").offsetWidth;
          return [...el.querySelectorAll("thead th:not(:first-child) button")].every(b => b.offsetWidth <= space);
        }), "each heading fits beside the pinned model");
        await page.goto(new URL("/table/" + long, page.url()).href);
        await page.locator(".stage:not(.built) tbody b").first().waitFor();
        await check(width === 320 ? ".dock b, .say" : ".sel select, .say");
        if (width === 320) {
          const button = await box(page.locator(".dock .pick"));
          const top = await box(page.locator(".dock .pick small")), label = await box(page.locator(".dock b"));
          assert.ok(top.top - button.top >= 5 && button.bottom - label.bottom >= 5, "space above and below a wrapped title");
          await shot(page, "2.3", "table-long-title");
        }
      }
    },
  },
  frame: {
    "an unknown address says so, with status 404": async open => {
      for (const address of ["/nowhere", "/leaderboards/nope", "/workflows/nope", "/personality/nope", "/personality/%ZZ", "/leaderboards/%ZZ", "/models/%ZZ", "/table/%ZZ"]) {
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
      await arrived(page, "Expressiveness");
      assert.equal(await page.locator("dialog[open]").count(), 0);
      await page.locator(".foot a", { hasText: "Models for each step" }).click();
      await landed(page, "Workflows");
      await page.goBack();
      await arrived(page, "Expressiveness");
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
  model: {
    "unknown model is a cold 404": async open => {
      const page = await open("/models/nope", PHONE, 404);
      assert.equal(await page.locator("h1").textContent(), "There’s nothing here");
      assert.equal(await page.title(), "Page not found – Model Atlas");
    },
    ...FIRESTORE ? {
      "a page is built now, for the refresh check at the end": async open => {
        const page = await open(`/models/${BUILT}`, PHONE);
        assert.equal(await page.locator("h1").textContent(), "Command A");
        wasBuilt = true;
      },
    } : {},
    "facts, every source rank and all styles arrive without scripts": async open => {
      const page = await open("/models/claude-opus-5-6-max", LAPTOP, 200, { javaScriptEnabled: false });
      await checkDash(page);
      const { require: load } = await import("tsx/cjs/api");
      const { getMasterDataset } = load("../src/lib/data.ts", import.meta.url);
      const { buildCatalogue } = load("../src/lib/catalogue.ts", import.meta.url);
      const { rows, evaluations } = await getMasterDataset();
      const model = buildCatalogue(rows, []).bySlug.get("claude-opus-5-6-max");
      const { cells, speed, intelligence_index_cost } = rows.find(r => r.identity_key === model.key);
      const { aggregateDimensionIds, averageMasterRank } = load("../src/lib/master.ts", import.meta.url);
      const included = aggregateDimensionIds.filter(id => cells[id]);
      assert.deepEqual(await page.locator(".facts dt").allTextContents(), [
        "Cost per task", "Time per task", "First answer after", `Average rank (${included.length} of ${aggregateDimensionIds.length})`,
      ]);
      const { formatCost } = load("../src/lib/score-format.ts", import.meta.url);
      assert.deepEqual(await page.locator(".facts dd").allTextContents(), [
        formatCost(intelligence_index_cost.cost_usd),
        speed?.time_per_task_s == null ? "–" : (speed.time_per_task_s / 60).toFixed(1) + " min",
        speed?.first_answer_s == null ? "–" : speed.first_answer_s.toFixed(1) + " s",
        averageMasterRank({ cells }).score.toFixed(1),
      ]);
      const ranks = await page.locator(".places > ol li").evaluateAll(items => items.map(li => [li.querySelector("a").pathname, Number(li.querySelector(".n").textContent)]));
      assert.deepEqual(ranks.sort(), evaluations.filter(e => cells[e.id]).map(e =>
        [e.slug === "intelligence-index" ? "/" : "/leaderboards/" + e.slug, cells[e.id].entry.source_rank]).sort());
      const marked = await page.locator('.places a[aria-describedby="in-average"]').evaluateAll(links =>
        links.map(link => [link.pathname, link.nextElementSibling?.textContent]));
      assert.deepEqual(marked.sort(), evaluations.filter(e => included.includes(e.id)).map(e =>
        [e.slug === "intelligence-index" ? "/" : "/leaderboards/" + e.slug, "*"]).sort());
      assert.match(await page.locator(".writes h2").textContent(), /Percentiles/);
      assert.equal(await page.locator(".writes li").count(), 8);
    },
    "Back and settings follow the ranking across models, Search opens it, reload forgets it": async open => {
      const page = await open("/leaderboards/terminal-bench-4-1?q=opus", PHONE);
      const requested = [];
      page.on("request", r => { if (new URL(r.url()).pathname.startsWith("/models/")) requested.push(r.url()); });
      await page.locator('a[href="/models/claude-opus-5-6-max"]').first().click();
      await page.locator(".sets caption", { hasText: "Terminal-Bench" }).waitFor();
      assert.equal(await page.locator(".back").getAttribute("href"), "/leaderboards/terminal-bench-4-1?q=opus");
      assert.equal(await page.locator(".dock b").textContent(), "Terminal-Bench 4.1");
      await page.locator(".sets").evaluate(el => el.scrollIntoView({ block: "center" }));
      await modelShot(page, "opus-terminal");
      // The step and the name use different backgrounds. Their bottom hairlines must join without a pale pixel.
      const edge = await box(page.locator(".writes .way > i").nth(-2));
      const line = await page.screenshot({ clip: { x: Math.round(edge.right) - 2, y: Math.round(edge.bottom) - 1, width: 4, height: 1 } });
      assert.ok((await sharp(line).stats()).channels.every(c => c.max - c.min <= 2), "gap in the style divider");
      assert.ok(requested.every(url => new URL(url).pathname === "/models/claude-opus-5-6-max"));
      await page.locator(".sets a").first().click();
      await page.waitForURL(url => !url.pathname.endsWith("-max"));
      assert.equal(await page.locator(".back").textContent(), "Terminal-Bench 4.1");
      await page.locator(".dock button", { hasText: "Search" }).click();
      await page.waitForFunction(() => document.activeElement?.matches(".find input"));
      assert.equal(await page.locator(".find input").inputValue(), "opus");
      await page.locator('a[href="/models/claude-opus-5-6-max"]').first().click();
      await page.locator(".sets caption", { hasText: "Terminal-Bench" }).waitFor();
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await page.locator(".back").textContent(), "Intelligence Index");
      assert.equal(await page.locator(".sets caption").textContent(), "Other settings in Intelligence Index");
      await page.evaluate(() => scrollTo(0, 0));
      await modelShot(page, "opus-reload");
      await checkDash(page);
    },
    "toggle traits without scrolling, facts at 1120, dock and open menu clear the last line": async open => {
      for (const viewport of [PHONE, { width: 844, height: 390 }, { width: 1119, height: 800 }, { width: 1120, height: 800 }]) {
        const page = await open("/models/claude-opus-5-6-max", PHONE);
        if (viewport !== PHONE) await page.setViewportSize(viewport);
        const places = await box(page.locator(".places")), facts = await box(page.locator(".fa"));
        if (viewport.width >= 1120) assert.ok(facts.left >= places.right);
        else assert.ok(facts.bottom <= places.top && places.bottom <= (await box(page.locator(".fb"))).top);
        const button = page.locator(".writes button");
        await button.evaluate(el => el.scrollIntoView({ block: "center" }));
        const y = await page.evaluate(() => scrollY);
        await button.click();
        await page.waitForTimeout(100);
        assert.equal(await page.evaluate(() => scrollY), y);
        assert.equal(await page.locator(".writes .deep").count(), 29); // Slop is its own style
        if (viewport === PHONE) await modelShot(page, "opus-expanded");
        await page.keyboard.press("Enter");
        await page.waitForTimeout(100);
        assert.equal(await page.locator(".writes li").count(), 8);
        assert.equal(await page.evaluate(() => scrollY), y);
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        if (viewport.width >= 1120) continue;
        const bar = await box(page.locator(".dock"));
        assert.ok((await box(page.locator(".foot p"))).bottom <= bar.top);
        await page.locator(".dock button", { hasText: "Menu" }).click();
        const sheet = page.locator("dialog[open]");
        assert.equal(await sheet.evaluate(el => el.scrollTop), 0);
        assert.equal(await sheet.locator("a").first().textContent(), "Rankings");
        if (viewport.height === 390) {
          await page.locator("dialog[open].more").waitFor();
          await modelShot(page, "opus-menu-start");
        }
        await sheet.evaluate(el => { el.scrollTop = el.scrollHeight; });
        if (viewport.width < 720) assert.equal(await page.locator(".dock").isVisible(), false);
        else assert.ok((await box(sheet)).bottom <= bar.top);
        assert.ok((await box(sheet.locator("a").last())).bottom <= (await box(sheet)).bottom);
        await modelShot(page, "opus-menu");
        assert.equal(await sheet.locator("a:hover").count(), 0);
        await page.keyboard.press("Escape");
        await page.locator(".dock button", { hasText: "Menu" }).waitFor();
      }
    },
    "star updates another tab and survives return to the ranking, including a failed write then retry": async open => {
      const page = await open("/", PHONE), tab = await page.context().newPage();
      await tab.goto(page.url(), { waitUntil: "networkidle" });
      const link = 'a[href="/models/claude-opus-5-6-max"]';
      const star = p => p.locator(".row", { has: p.locator(link) }).locator(".st").first();
      await page.locator(link).first().click();
      const button = page.locator(".fa button");
      await page.evaluate(() => { window.write = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error("full"); }; });
      await button.click();
      assert.equal(await button.getAttribute("aria-pressed"), "false");
      await page.getByText(/couldn’t be saved/).waitFor();
      await page.evaluate(() => { Storage.prototype.setItem = window.write; });
      await button.click();
      await tab.waitForFunction(() => document.querySelector(".row .st[aria-pressed=true]"));
      assert.equal(await star(tab).getAttribute("aria-pressed"), "true");
      await modelShot(page, "opus-starred");
      await page.locator(".back").click();
      await star(page).waitFor();
      assert.equal(await star(page).getAttribute("aria-pressed"), "true");
      await star(tab).click();
      await page.waitForFunction(() => !document.querySelector(".row .st[aria-pressed=true]"));
    },
    "every catalogue address answers 200 with the right name, setting and company": async open => {
      const { require: load } = await import("tsx/cjs/api");
      const { getMasterDataset } = load("../src/lib/data.ts", import.meta.url);
      const { buildCatalogue } = load("../src/lib/catalogue.ts", import.meta.url);
      const { getPersonalityDataset } = load("../src/lib/personality.ts", import.meta.url);
      const { rows } = await getMasterDataset();
      const all = [...buildCatalogue(rows, getPersonalityDataset().models).byKey.values()];
      // The refresh check below needs one model nobody has opened yet, and opens it itself.
      const models = FIRESTORE ? all.filter(({ slug }) => slug !== UNOPENED) : all;
      const page = await open("/", PHONE);
      assert.ok(all.length >= rows.length);
      const count = models.length;
      const errors = await page.evaluate(async models => {
        const failed = [];
        const read = async () => {
          while (models.length) {
            const { slug, name, setting, company } = models.pop();
            const response = await fetch("/models/" + slug);
            const doc = new DOMParser().parseFromString(await response.text(), "text/html");
            const title = doc.querySelector("h1")?.textContent;
            if (response.status !== 200 || title !== [name, setting].filter(Boolean).join(" ") ||
                !doc.querySelector(".say")?.textContent.startsWith(company + ". ")) failed.push({ slug, status: response.status, title });
          }
        };
        await Promise.all(Array.from({ length: 4 }, read));
        return failed;
      }, models);
      assert.deepEqual(errors, []);
      console.log(`      ${count} model addresses checked`);
    },
    ...FIRESTORE ? {
      "a failed refresh keeps a built page, a first visit gets the error page, and both load once the data is back": async open => {
        localHost.assertLocalEmulator(process.env);
        const { require: load } = await import("tsx/cjs/api");
        const { adminDb } = load("../src/lib/admin.ts", import.meta.url);
        const ref = adminDb().collection("evaluations").doc("intelligence-index");
        const original = (await ref.get()).get("published_snapshot_id");
        assert.ok(original && wasBuilt);
        const page = await open("/", PHONE);
        const at = path => new URL(path, page.url()).href, unopened = `/models/${UNOPENED}`;
        const read = async path => {
          const response = await fetch(at(path)), text = await response.text();
          return { status: response.status, cache: response.headers.get("x-nextjs-cache"), title: text.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1], down: text.includes("This page didn’t load") };
        };
        const isDown = async page => {
          await page.waitForFunction(() => document.title === "Rankings – Model Atlas");
          assert.equal(await page.locator("h1").textContent(), "Rankings");
          assert.equal(await page.locator(".none-found p").textContent(), "This page didn’t load. Check your connection, then try again.");
          assert.equal(await page.locator("nav.site [aria-current]").textContent(), "Rankings");
        };
        const draft = adminDb().collection("snapshots").doc();
        await draft.create({ status: "draft" });
        try {
          await ref.update({ published_snapshot_id: draft.id });
          await advance(303); // the page and the shared list of evaluations are kept for five minutes
          const caches = [];
          for (let i = 0; i < 6; i += 1, await sleep(2000)) {
            const { cache, ...rest } = await read(`/models/${BUILT}`);
            assert.deepEqual(rest, { status: 200, title: "Command A", down: false });
            caches.push(cache);
          }
          assert.equal(caches[0], "STALE", `no refresh was tried: ${caches}`);

          const plain = await open(unopened, PHONE, 500, { javaScriptEnabled: false });
          assert.equal(await plain.locator("h1").textContent(), "Model Atlas");
          assert.ok(await plain.getByRole("button", { name: "Try again" }).isVisible());
          for (const window of [PHONE, LAPTOP, { width: 1024, height: 768 }, { width: 844, height: 390 }]) for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
            const view = await open(unopened, window, 500, { colorScheme });
            await isDown(view);
            const look = await view.evaluate(() => {
              const icon = /** @type {SVGUseElement} */ (document.querySelector(".dock use"));
              return { wide: document.documentElement.scrollWidth <= innerWidth, font: [...document.fonts].some(font => font.status === "loaded" && /hanken/i.test(font.family)),
                ground: getComputedStyle(document.body).backgroundColor, icon: !!document.querySelector(icon.getAttribute("href")) };
            });
            assert.deepEqual(look, { wide: true, font: true, icon: true, ground: colorScheme === "dark" ? "rgb(20, 21, 27)" : "rgb(255, 255, 255)" });
            await downShot(view, "top", colorScheme);
            await view.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
            if (window.width < 1120) {
              const dock = await box(view.locator(".dock")), last = await box(view.locator(".foot p"));
              assert.ok(last.bottom <= dock.top, `the footer ends at ${last.bottom}, the bar starts at ${dock.top}`);
              await downShot(view, "end", colorScheme);
              await view.locator(".dock .tap").click();
              assert.equal(await view.locator("dialog[open] [aria-current]").textContent(), "Rankings");
              await downShot(view, "menu", colorScheme);
            }
          }

          // Through a link, trying again too early, and a way out.
          await page.goto(at("/leaderboards/critpt?q=A.X-K2"), { waitUntil: "networkidle" });
          await page.locator(`.rows a[href="${unopened}"]`).first().click();
          await isDown(page);
          let loads = 0; // the page's own script asks for its data again; that must not turn into reloads
          page.on("request", request => { if (request.resourceType() === "document") loads += 1; });
          await page.waitForLoadState("networkidle");
          await sleep(2000);
          assert.equal(loads, 0, "the error page reloads by itself");
          assert.equal(new URL(page.url()).pathname, unopened);
          const [again] = await Promise.all([page.waitForResponse(at(unopened)), page.getByRole("button", { name: "Try again" }).click()]);
          assert.equal(again.status(), 500);
          await isDown(page);
          await page.locator(".brand").click();
          await page.locator(".rows .row").first().waitFor();
          await page.goto(at(unopened), { waitUntil: "networkidle" });
          await isDown(page);
        } finally {
          await ref.update({ published_snapshot_id: original });
          await draft.delete();
        }
        await advance(303);
        await page.getByRole("button", { name: "Try again" }).click();
        await page.locator("h1", { hasText: "A.X-K2" }).waitFor();
        assert.ok(await page.locator(".places > ol li").count());
        const { cache: _, ...built } = await read(`/models/${BUILT}`);
        assert.deepEqual(built, { status: 200, title: "Command A", down: false });
      },
    } : {},
  },
  ranking: {
    "every ranking matches its first 25 source rows with scripts off": async open => {
      const { require: load } = await import("tsx/cjs/api");
      const { aggregateMaster, masterIdentityKey } = load("../src/lib/master.ts", import.meta.url);
      const { getIntelligenceIndexTaskCostMap } = load("../src/lib/intelligence-index-costs.ts", import.meta.url);
      const { buildCatalogue } = load("../src/lib/catalogue.ts", import.meta.url);
      const { evaluationCosts } = load("../src/lib/evaluation-costs.ts", import.meta.url);
      const { scoreFormat, formatCost } = load("../src/lib/score-format.ts", import.meta.url);
      const { evaluations, entries } = JSON.parse(await readFile(new URL("../data/leaderboards.json", import.meta.url), "utf8"));
      assert.ok(evaluations.length);
      const { rows } = aggregateMaster(evaluations, entries, getIntelligenceIndexTaskCostMap());
      const { byKey } = buildCatalogue(rows, []);
      const page = await open("/", PHONE, 200, { javaScriptEnabled: false });
      for (const { id, slug, score_kind, row_count } of evaluations) {
        const address = slug === "intelligence-index" ? "/" : "/leaderboards/" + slug;
        const source = entries.filter(entry => entry.evaluation_id === id).map(entry => {
          const key = masterIdentityKey(entry.provider, entry.model);
          const { name, setting } = byKey.get(key);
          return { ...entry, key, name, setting, label: name + " " + setting };
        }).sort((a, b) => a.source_rank - b.source_rank || a.label.localeCompare(b.label));
        assert.equal(source.length, row_count, address);
        const { score } = scoreFormat(score_kind, source.map(row => row.score_value));
        const { costs, decimals } = evaluationCosts(id, rows);
        const expected = source.slice(0, 25).map(row => [
          String(row.source_rank), row.name, row.setting, score(row.score_value), formatCost(costs.get(row.key), decimals)
        ]);
        assert.equal(expected.length, 25, address);
        assert.equal((await page.goto(new URL(address, page.url()).href)).status(), 200, address);
        const actual = await page.locator(".rows .row:visible").evaluateAll(all => all.map(row =>
          [".n", ".who a", ".who .set", ".s", ".c"].map(part => row.querySelector(part)?.textContent.trim() ?? "")));
        assert.equal(actual.length, 25, address);
        for (const [i, row] of actual.entries()) {
          const [rank, name, , value, cost] = row;
          assert.ok(/^\d+$/.test(rank) && name && /^−?[\d,.]+%?$/.test(value) && /^(<?\$[\d.]+|Free|–No cost)$/.test(cost), address);
          if (cost === "–No cost") row[4] = "–";
          assert.deepEqual(row, expected[i], address + " row " + (i + 1) + ": " + JSON.stringify({ actual: row, expected: expected[i] }));
        }
        assert.equal(await page.locator(".ghost:visible").count(), 0, address);
        console.log("      matched 25 rows at " + address);
      }
    },
    "names share one edge, the leader is on the line, and later dots only move right": async open => {
      for (const window of [{ width: 320, height: 640 }, PHONE, { width: 760, height: 900 }, LAPTOP]) for (const slug of ["intelligence-index", "aa-briefcase-presentation-elo", "swe-atlas-qna-aa", "aa-omniscience-accuracy", "critpt"]) {
        const page = await open(`/leaderboards/${slug}?show=75`, window);
        await page.waitForFunction(() => document.querySelectorAll(".rows .row").length > 25);
        const { line, rows } = await page.evaluate(() => ({
          line: parseFloat(getComputedStyle(document.querySelector(".atlas"), "::before").left) + 1,
          rows: [...document.querySelectorAll(".rows .row")].map(row => {
            const strip = row.querySelector(".way > i"), dot = getComputedStyle(strip, "::after");
            return { name: row.querySelector("b").getBoundingClientRect().left, dot: strip.getBoundingClientRect().left + parseFloat(dot.left) + parseFloat(dot.width) / 2,
              open: row.classList.contains("over"), behind: row.querySelector("em")?.textContent ?? "", score: row.querySelector(".s").textContent };
          }),
        }));
        const at = `${slug} at ${window.width}`;
        assert.equal(new Set(rows.map(row => row.name.toFixed(1))).size, 1, `${at}: names start at different places`);
        assert.ok(Math.abs(rows[0].dot - line) <= 1, `${at}: the leader's dot is at ${rows[0].dot}, the line at ${line}`);
        rows.forEach((row, i) => {
          assert.ok(!i || row.dot >= rows[i - 1].dot - .01, `${at}: dot ${i + 1} is left of the one before`);
          assert.equal(!!row.behind, row.open, `${at}: row ${i + 1}`);
          if (i < 25 || row.score === rows[24].score && !row.open) assert.equal(row.open, false, `${at}: row ${i + 1} is no further than the 25th`);
        });
        assert.ok(rows.at(-1).open, `${at}: the last dot is open`);
      }
    },
    "companies have a column from 1360 px and sit under the name below it": async open => {
      const page = await open("/", { width: 1360, height: 900 });
      const lefts = () => page.locator(".rows .row").evaluateAll(rows => rows.map(row => [row.querySelector(".co").getBoundingClientRect().left, row.querySelector("b").getBoundingClientRect().left, row.querySelector(".co").getBoundingClientRect().top - row.querySelector("b").getBoundingClientRect().bottom]));
      assert.equal(new Set((await lefts()).map(([company]) => company.toFixed(1))).size, 1);
      assert.ok((await lefts()).every(([company, name]) => company > name + 100));
      await page.setViewportSize({ width: 1359, height: 900 });
      assert.ok((await lefts()).every(([company, name, gap]) => Math.abs(company - name) < 1 && gap > -8));
    },
    "no name touches a score, and no evaluation's name touches its number": async open => {
      for (const width of [320, 390, 720, 960, 1120, 1360, 1440]) {
        const page = await open("/leaderboards/critpt?show=all", { width, height: 900 });
        await page.waitForFunction(() => document.querySelectorAll(".rows .row").length > 25);
        const touching = await page.evaluate(() => [...document.querySelectorAll(".rows .row")].filter(row => {
          const text = [...row.querySelectorAll(".who b, .who .set, .who .co")].map(el => { const range = document.createRange(); range.selectNodeContents(el); return Math.max(...[...range.getClientRects()].map(rect => Math.min(rect.right, el.closest(".who").getBoundingClientRect().right))); });
          const score = Math.min(...[...row.querySelectorAll(".s, .c")].map(el => el.getBoundingClientRect().left));
          return Math.max(...text) > score - 4 || row.scrollWidth > row.clientWidth + 1;
        }).map(row => row.querySelector(".who").textContent));
        assert.deepEqual(touching, [], `at ${width}`);
        const list = width < 1120 ? "dialog[open]" : ".side";
        if (width < 1120) await page.locator(".dock .pick").click();
        assert.deepEqual(await page.locator(`${list} li a`).evaluateAll(links => links.filter(link => {
          const range = document.createRange(); range.selectNodeContents(link.firstChild);
          return range.getBoundingClientRect().right > link.querySelector("span").getBoundingClientRect().left - 4 || link.scrollWidth > link.clientWidth;
        }).map(link => link.textContent)), [], `the list at ${width}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `sideways at ${width}`);
      }
    },
    "the evaluation sheet, search and filters work from the phone bar": async open => {
      for (const width of [390, 960, 1024, 1119]) {
        const page = await open("/", { width, height: 800 }), tap = name => page.locator(".dock button", { hasText: name });
        await tap("Search").click();
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute("type")), "search");
        await page.keyboard.type("opus, sonnet", { delay: 20 });
        await page.waitForFunction(() => new URLSearchParams(location.search).get("q") === "opus, sonnet");
        assert.ok((await page.locator(".rows .row:not(.ref) .who a").allTextContents()).every(name => /opus|sonnet/i.test(name)));
        assert.match(await tap("Search").getAttribute("class"), /live/);
        await tap("Filter").click();
        await page.locator("dialog[open] label", { hasText: "Anthropic" }).click();
        await page.locator("dialog[open] button", { hasText: "Cheapest first" }).click();
        await page.locator("dialog[open] button", { hasText: "Done" }).click();
        assert.equal(new URL(page.url()).search, "?q=opus%2C+sonnet&provider=Anthropic&sort=cost_usd");
        assert.match(await tap("Filter").getAttribute("class"), /live/);
        await page.locator(".dock .pick").click();
        assert.deepEqual(await page.locator("dialog[open] [aria-current]").allTextContents(), [`Intelligence Index${await page.locator(".side [aria-current] span").textContent()}`]);
        await page.locator("dialog[open] a", { hasText: "GDP.pdf" }).click();
        await page.waitForURL("**/leaderboards/gdp-pdf?q=opus%2C+sonnet&provider=Anthropic&sort=cost_usd");
        await page.locator(".cap .clear").click();
        await page.waitForFunction(() => !location.search && document.querySelectorAll(".rows .row").length === 25);
        assert.equal(await page.locator("dialog[open], .tools.finding").count(), 0);
      }
    },
    "cheapest first: free first, no published cost last under one note, no slope, and the rank stays": async open => {
      const page = await open("/leaderboards/critpt", LAPTOP);
      await page.locator(".tools select").selectOption({ label: "Cheapest first" });
      await page.locator(".rest button", { hasText: "Show all" }).click();
      await page.waitForFunction(() => document.querySelectorAll(".rows .row").length > 600);
      const lines = await page.locator(".rows > li").evaluateAll(all => all.map(li => li.classList.contains("note") ? { note: li.textContent } : { rank: Number(li.querySelector(".n").textContent), cost: li.querySelector(".c").textContent, strip: li.querySelector(".way > i").getBoundingClientRect().width }));
      const at = lines.findIndex(line => line.note), priced = lines.slice(0, at), rest = lines.slice(at + 1);
      const value = cost => cost === "Free" ? 0 : parseFloat(cost.replace(/[<$]/g, ""));
      assert.equal(lines.filter(line => line.note).length, 1);
      assert.equal(lines[at].note, `These ${rest.length} models have no published cost. They’re in rank order.`);
      assert.ok(priced.every((line, i) => !i || value(line.cost) >= value(priced[i - 1].cost)) && rest.every((line, i) => line.cost === "–No cost" && (!i || line.rank >= rest[i - 1].rank)));
      assert.ok(lines.every(line => line.note || line.strip === 0));
      assert.ok(priced.some((line, i) => i && line.rank < priced[i - 1].rank), "the number on the left is the rank, not the place");
      assert.match(await page.locator(".say").textContent(), /^Cheapest first\. The number on the left is still each model’s rank\./);
    },
    "a filtered list keeps its distances and pins the leader; no match offers a way back": async open => {
      const page = await open("/?show=all", LAPTOP);
      const slopes = () => page.locator(".rows .row:not(.ref)").evaluateAll(rows => Object.fromEntries(rows.map(row => [row.querySelector(".who").textContent, `${row.querySelector(".n").textContent} ${row.style.cssText}`])));
      await page.waitForFunction(() => document.querySelectorAll(".rows .row").length > 25);
      const all = await slopes(), leader = await page.locator(".rows .row").first().locator("a").textContent();
      await page.locator(".find input").fill("haiku");
      await page.locator(".rows .ref").waitFor();
      const some = await slopes();
      assert.ok(Object.keys(some).length > 0);
      for (const [name, slope] of Object.entries(some)) assert.equal(slope, all[name], name);
      assert.equal(await page.locator(".rows .ref a").textContent(), leader);
      assert.equal(await page.locator(".rows .ref .far").textContent(), "The leader, for reference");
      assert.match(await page.locator(".cap [aria-live]").textContent(), new RegExp(`^${Object.keys(some).length} of \\d+$`));
      await page.locator(".find input").fill("no such model");
      await page.locator(".none-found").waitFor();
      assert.equal(await page.locator(".rows > li").count(), 0);
      await page.locator(".none-found button").click();
      await page.waitForFunction(() => document.querySelectorAll(".rows .row").length === 25);
      assert.equal(await page.locator(".find input").inputValue(), "");
      assert.equal(new URL(page.url()).search, "");
      await page.locator(".tools button", { hasText: "Starred" }).click();
      assert.match(await page.locator(".none-found p").textContent(), /^Nothing starred yet\./);
      assert.equal(await page.locator(".cap .cols").count(), 0, "column names over no rows");
    },
    "everything chosen is in the address and survives a reload": async open => {
      const page = await open("/leaderboards/aa-omniscience-index", LAPTOP);
      await page.locator(".rows .st").nth(2).click();
      await page.locator(".tools > button").first().click();
      await page.locator("dialog[open] label").nth(0).click();
      await page.locator("dialog[open] label").nth(1).click();
      await page.keyboard.press("Escape");
      assert.equal(await page.locator(".tools > button").first().textContent(), "2 companies");
      await page.locator(".tools select").selectOption({ label: "Cheapest first" });
      await page.locator(".rest button").first().click();
      const seen = () => page.locator(".rows").innerText(), before = await seen(), address = page.url();
      assert.match(new URL(address).search, /^\?provider=[^&]+&provider=[^&]+&sort=cost_usd&show=50$/);
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(page.url(), address);
      assert.equal(await seen(), before);
      await page.goto(new URL("/leaderboards/aa-omniscience-index?starred=1&q=e", address).href, { waitUntil: "networkidle" });
      assert.equal(await page.locator(".rows .row:not(.ref)").count(), 1);
      assert.equal(await page.locator(".find input").inputValue(), "e");
    },
    "quick changes build on each other, and Clear beats a search still being typed": async open => {
      const page = await open("/", LAPTOP), calm = () => page.waitForTimeout(400);
      await page.evaluate(() => { const [, starred] = document.querySelectorAll(".tools > button"); /** @type {any} */ (starred).click(); /** @type {any} */ (starred).click(); /** @type {any} */ (starred).click(); });
      const field = page.locator(".find input");
      await field.pressSequentially("opus max", { delay: 45 });
      await calm();
      assert.equal(await field.inputValue(), "opus max");
      assert.equal(new URL(page.url()).search, "?q=opus+max&starred=1");
      await field.pressSequentially("x");
      await page.locator(".cap .clear").click();
      await calm();
      assert.equal(await field.inputValue(), "");
      assert.equal(new URL(page.url()).search, "");
      // The menu's link to the plain page also clears what this page chose.
      await field.fill("haiku");
      await page.waitForURL("**/?q=haiku");
      await page.locator(".site a", { hasText: "Rankings" }).click();
      await page.waitForFunction(() => !location.search && document.querySelectorAll(".rows .row").length === 25 && /** @type {any} */ (document.querySelector(".find input")).value === "");
    },
    "a filtered address never shows an unfiltered row, opened fresh, by a link or reloaded": async open => {
      const page = await open("/", LAPTOP), slow = await page.context().newCDPSession(page);
      await page.context().addInitScript(watchRows);
      await slow.send("Emulation.setCPUThrottlingRate", { rate: 8 });
      const shots = join(fileURLToPath(new URL("..", import.meta.url)), "redesign/shots/1.4/arriving");
      await rm(shots, { recursive: true, force: true });
      for (const [name, search, right] of /** @type {const} */ ([
        ["search", "?q=haiku", row => /haiku/i.test(row.name)],
        ["company", "?provider=Google", row => row.company === "Google"],
        ["cheapest", "?sort=cost_usd", row => row.flat],
      ])) {
        const address = new URL(`/leaderboards/critpt${search}`, page.url()).href;
        const wrong = async how => {
          await page.locator(".stage:not(.built) .rows .row").first().waitFor({ timeout: 30_000 });
          const seen = await page.evaluate(() => /** @type {any} */ (window).rowsSeen);
          assert.ok(seen.length > 0, `${name} ${how}: nothing was watched`);
          assert.deepEqual(seen.filter(row => !row.pinned && !right(row)).slice(0, 3), [], `${name} ${how}`);
        };
        // Every frame the browser paints, which on this slowed processor is more often than every 50 ms.
        const filmed = async go => {
          const frames = [], keep = ({ data, sessionId }) => { frames.push(data); slow.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); };
          slow.on("Page.screencastFrame", keep);
          await slow.send("Page.startScreencast", { format: "jpeg", quality: 60, everyNthFrame: 1 });
          await go();
          await page.locator(".stage:not(.built) .rows .row").first().waitFor({ timeout: 30_000 });
          await page.waitForTimeout(1500); // the pictures come late from a slowed processor
          await slow.send("Page.stopScreencast");
          slow.off("Page.screencastFrame", keep);
          await mkdir(shots, { recursive: true });
          await Promise.all(frames.map((data, at) => writeFile(join(shots, `${name}-${String(at).padStart(3, "0")}.jpg`), Buffer.from(data, "base64"))));
          assert.ok(frames.length > 1, `${name}: only ${frames.length} pictures`);
        };
        await filmed(() => page.goto(address, { waitUntil: "networkidle" }));
        await wrong("opened fresh");
        await page.reload({ waitUntil: "networkidle" });
        await wrong("reloaded");
        // By a link: the side list of a ranking with the same filter carries it along.
        await page.goto(new URL(`/leaderboards/gdp-pdf${search}`, page.url()).href, { waitUntil: "networkidle" });
        await page.locator(".side a", { hasText: "CritPt" }).first().waitFor();
        await page.locator(".side a", { hasText: /^CritPt\d/ }).click();
        await page.waitForURL(address, { timeout: 30_000 });
        await wrong("by a link");
      }
    },
    "Back from the 60th row's model returns to it without a jump": async open => {
      for (const by of ["the model", "a page of this visit"]) for (const window of [PHONE, LAPTOP]) for (const search of ["", "?sort=cost_usd"]) {
        const page = await open(`/leaderboards/critpt${search}`, window), at = `${by}, ${window.width}${search}`;
        for (let more = 0; more < 2; more += 1) await page.locator(".rest button").first().click();
        const row = page.locator(".rows .row").nth(59), name = await row.locator(".who").textContent();
        await row.scrollIntoViewIfNeeded();
        await page.evaluate(() => scrollBy(0, 200));
        await page.waitForTimeout(200);
        const before = await box(row), depth = await page.evaluate(() => scrollY);
        // From here on every frame of the ranking notes how far down it is.
        const watch = () => { const seen = /** @type {any} */ (window).depths = []; (function look() { if (location.pathname.startsWith("/leaderboards") && document.querySelector(".foot")) seen.push(scrollY); requestAnimationFrame(look); })(); };
        await page.addInitScript(watch);
        await page.evaluate(watch); // the model opens without a new document
        if (by === "the model") { await row.locator("a").click(); await page.waitForURL("**/models/*", { waitUntil: "networkidle" }); }
        else {
          await page.evaluate(() => /** @type {any} */ (document.querySelector(".foot a[href='/about/data']")).click());
          await page.waitForURL("**/about/data");
          await page.locator("h1", { hasText: "About the data" }).or(page.locator("main h1:not(:has(.wide))")).first().waitFor();
          await page.evaluate(watch);
        }
        await page.goBack();
        await page.waitForFunction(() => document.querySelectorAll(".rows .row").length === 75);
        await page.waitForTimeout(500);
        assert.equal(await row.locator(".who").textContent(), name);
        assert.ok(Math.abs((await box(row)).top - before.top) <= 1, `${at}: row 60 was at ${before.top}, now ${(await box(row)).top}`);
        const depths = await page.evaluate(() => /** @type {any} */ (globalThis).depths);
        assert.ok(depths.length > 5, at);
        assert.deepEqual(depths.filter(y => Math.abs(y - depth) > 1), [], `${at}: frames that were not at ${depth}`);
      }
    },
    "a long list reloaded far down stays where it was": async open => {
      for (const search of ["?show=100", "?q=a&show=100"]) {
        const page = await open(`/leaderboards/critpt${search}`, PHONE);
        await page.waitForFunction(() => document.querySelectorAll(".rows .row").length > 90);
        await page.evaluate(() => scrollTo(0, 5000));
        await page.waitForTimeout(300);
        await page.reload({ waitUntil: "networkidle" });
        await page.waitForTimeout(300);
        assert.ok(Math.abs(await page.evaluate(() => scrollY) - 5000) <= 1, `${search}: at ${await page.evaluate(() => scrollY)}`);
      }
    },
    "stars: the old site's show, a new one is everywhere, and a failed one says so": async open => {
      const old = JSON.parse(await readFile(new URL("../tests/fixtures/old-site/local-storage.json", import.meta.url), "utf8"));
      const page = await open("/leaderboards/critpt", PHONE);
      await page.evaluate(entries => { for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value); }, old);
      await page.goto(new URL("/leaderboards/critpt?starred=1", page.url()).href, { waitUntil: "networkidle" });
      assert.deepEqual(await page.locator(".rows .row:not(.ref) .who a").allTextContents(), ["Agnes 2.5 Pro Beta", "A.X-K2"].filter(name => name), "the old site's two stars");
      await page.locator(".cap .clear").click();
      const first = page.locator(".rows .st").first(), label = await first.getAttribute("aria-label");
      await first.click();
      assert.equal(await first.getAttribute("aria-pressed"), "true");
      await page.locator(".dock .pick").click();
      await page.locator("dialog[open] a", { hasText: "Presentation Elo" }).click();
      await page.waitForURL("**/aa-briefcase-presentation-elo");
      const same = page.getByRole("button", { name: label, exact: true });
      assert.equal(await same.getAttribute("aria-pressed"), "true");
      // Another tab adds one: this tab's next change keeps it.
      const other = await page.context().newPage();
      await other.goto(page.url(), { waitUntil: "networkidle" });
      await other.locator(".rows .st[aria-pressed=false]").first().click();
      await page.waitForFunction(() => document.querySelectorAll(".rows .st[aria-pressed=true]").length === 2);
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await same.getAttribute("aria-pressed"), "true");
      await same.click();
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("model-benchmarks:model-favorites:v1"))).identities.length, 3);
      await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
      await same.click();
      assert.match(await page.locator(".toast").textContent(), /^That star couldn’t be saved\./);
      assert.equal(await same.getAttribute("aria-pressed"), "false");
    },
    "stars that can't be read are never written over, and a retry once they can be keeps them": async open => {
      const KEY = "model-benchmarks:model-favorites:v1", shots = join(fileURLToPath(new URL("..", import.meta.url)), "redesign/shots/1.F2");
      const old = JSON.parse(await readFile(new URL("../tests/fixtures/old-site/local-storage.json", import.meta.url), "utf8"))[KEY], before = JSON.parse(old).identities;
      await rm(shots, { recursive: true, force: true });
      await mkdir(shots, { recursive: true });
      for (const [shape, window, colorScheme] of /** @type {const} */ ([["phone", PHONE, "light"], ["phone-dark", PHONE, "dark"], ["narrow", { width: 320, height: 640 }, "light"], ["laptop", LAPTOP, "light"], ["laptop-dark", LAPTOP, "dark"]])) {
        const page = await open("/leaderboards/critpt", window, 200, { colorScheme });
        // `localStorage[KEY]` still answers while getItem throws.
        const stored = () => page.evaluate(key => localStorage[key], KEY), store = text => page.evaluate(([key, text]) => { localStorage[key] = text; }, [KEY, text]);
        const star = page.locator(".rows .st").first(), toast = page.locator(".toast"), pressed = () => star.getAttribute("aria-pressed");
        const refused = async (text, at) => {
          await star.click();
          assert.equal(await toast.textContent(), "That star couldn’t be saved. Your stars can’t be read.", at);
          assert.equal(await stored(), text, `${at}: the record was touched`);
          assert.equal(await pressed(), "false", at);
        };
        const keptAfterRetry = async at => {
          await star.click();
          assert.equal(await pressed(), "true", at);
          assert.equal(await toast.count(), 0, `${at}: it still says the star couldn't be saved`);
          const after = JSON.parse(await stored()).identities;
          assert.deepEqual(after.slice(0, -1), before, at);
          assert.ok(!before.includes(after.at(-1)), at);
          await page.goto(new URL("/leaderboards/critpt?starred=1", page.url()).href, { waitUntil: "networkidle" });
          await page.reload({ waitUntil: "networkidle" });
          assert.equal(await page.locator(".rows .row:not(.ref)").count(), before.length + 1, at);
          assert.deepEqual(JSON.parse(await stored()).identities, after, at);
        };

        /** The message is inside the window. Where there is a bar, at the end of the page it covers neither that nor the footer's text. */
        const clear = async () => {
          await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
          const message = await box(toast), last = await box(page.locator(".foot p"));
          assert.ok(message.left >= 0 && message.right <= window.width && message.bottom <= window.height, `${shape}: the message is cut off`);
          if (await page.locator(".dock").isVisible()) assert.ok(message.top >= last.bottom && message.bottom <= (await box(page.locator(".dock"))).top, `${shape}: the message covers the footer or the bar: ${JSON.stringify({ message, last })}`);
        };

        await store(old);
        await page.reload({ waitUntil: "networkidle" });
        await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
        await star.click();
        assert.equal(await toast.textContent(), "That star couldn’t be saved. This browser can’t keep it.");
        assert.equal(await stored(), old);
        await clear();
        await page.reload({ waitUntil: "networkidle" });
        await page.evaluate(() => { const { getItem } = Storage.prototype; Storage.prototype.getItem = () => { throw new Error("blocked"); }; /** @type {any} */ (globalThis).recover = () => { Storage.prototype.getItem = getItem; }; });
        await refused(old, `${shape}, a thrown read`);
        await page.screenshot({ path: join(shots, `${shape}-thrown.png`) });
        await clear();
        await page.screenshot({ path: join(shots, `${shape}-thrown-end.png`) });
        await refused(old, `${shape}, a second try while it still throws`);
        await page.evaluate(() => /** @type {any} */ (globalThis).recover());
        await keptAfterRetry(`${shape}, reads again`);

        for (const [name, damaged] of [["cut short", old.slice(0, -9)], ["another version", old.replace('"version":1', '"version":2')], ["a broken entry", JSON.stringify({ version: 1, identities: [...before, null] })]]) {
          await store(damaged);
          await page.goto(new URL("/leaderboards/critpt?starred=1", page.url()).href, { waitUntil: "networkidle" });
          assert.equal(await page.locator(".none-found p").textContent(), "Your stars can’t be read. They haven’t been changed.");
          if (name === "cut short") await page.screenshot({ path: join(shots, `${shape}-damaged-starred.png`) });
          await page.locator(".none-found button").click();
          await refused(damaged, `${shape}, ${name}`);
          await store(old);
          await keptAfterRetry(`${shape}, ${name}, repaired`);
        }
      }
    },
    "a borrowed cost says whose it is": async open => {
      for (const [slug, words] of [["aa-omniscience-business", /Costs are for one task in the full Omniscience set\.$/], ["swe-atlas-qna-aa", /This evaluation has no cost of its own, so costs are for one Intelligence Index task\.$/],
        ["aa-briefcase-presentation-elo", /further behind\.$/], ["aa-briefcase-rubric-score", /further behind\.$/], ["aa-briefcase-analytical-quality-elo", /further behind\.$/]]) {
        assert.match(await (await open(`/leaderboards/${slug}`, PHONE)).locator(".say").textContent(), words);
      }
    },
    "all 602 rows ask for no model page": async open => {
      const page = await open("/leaderboards/critpt", LAPTOP), asked = [];
      page.on("request", request => asked.push(new URL(request.url()).pathname));
      await page.locator(".rest button", { hasText: "Show all" }).click();
      const total = Number((await page.locator(".cap [aria-live]").textContent()).split(" ")[0]);
      await page.waitForFunction(total => document.querySelectorAll(".rows .row").length === total, total);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(1000);
      await page.locator(".rows .row a").last().hover();
      await page.waitForTimeout(500);
      assert.deepEqual(asked.filter(path => !path.startsWith("/_next/static")), []);
    },
    "the old Terminal-Bench address keeps its search, and the home page is the Intelligence Index's own address": async open => {
      const page = await open("/leaderboards/terminal-bench-4-0?q=opus", PHONE);
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, "/leaderboards/terminal-bench-4-1?q=opus");
      await page.locator(".cap .clear").waitFor();
      const canonical = async address => new URL(await (await open(address, PHONE)).locator("link[rel=canonical]").getAttribute("href")).pathname;
      assert.equal(await canonical("/leaderboards/intelligence-index"), "/");
      assert.equal(await canonical("/leaderboards/critpt"), "/leaderboards/critpt");
    },
    "a sheet in the middle of the window stays clear of the bar, cuts no words at its edge, and scrolls to its last item": async open => {
      for (const window of [{ width: 720, height: 900 }, { width: 844, height: 390 }, { width: 1024, height: 768 }, { width: 1119, height: 900 }]) {
        const page = await open("/", window);
        for (const opener of [page.locator(".dock .pick"), page.locator(".dock button", { hasText: "Filter" }), page.locator(".dock button", { hasText: "Menu" })]) {
          await opener.click();
          const sheet = await box(page.locator("dialog[open]")), bar = await box(page.locator(".dock")), at = JSON.stringify({ window, sheet, bar });
          assert.ok(sheet.top >= 8 && sheet.bottom <= bar.top - 8, at);
          const edge = await page.screenshot({ clip: { x: sheet.left + 20, y: Math.floor(sheet.bottom) - 7, width: sheet.width - 40, height: 6 } });
          assert.ok((await sharp(edge).stats()).channels.every(({ min, max }) => max - min <= 2), `words at the sheet's edge: ${at}`);
          const more = left => page.waitForFunction(left => { const el = document.querySelector("dialog[open]"); return el?.classList.contains("more") === (left ?? el.scrollHeight - el.clientHeight > 4); }, left);
          await more(null); // the arrow is there exactly when there is more
          await page.locator("dialog[open]").evaluate(el => { el.scrollTop = el.scrollHeight; });
          await more(false);
          const last = page.locator("dialog[open] :is(a, label)").last();
          assert.ok((await box(last)).bottom <= sheet.bottom - 20, at);
          await page.keyboard.press("Escape");
        }
      }
    },
    "at the end of a ranking the bar covers nothing, and the open side list and page don't overlap": async open => {
      for (const window of [PHONE, { width: 1024, height: 768 }, { width: 844, height: 390 }]) {
        const page = await open("/", window);
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        assert.ok((await box(page.locator(".foot p"))).bottom <= (await box(page.locator(".dock"))).top);
      }
      const page = await open("/", { width: 1120, height: 700 });
      await page.evaluate(() => scrollTo(0, 900));
      const side = await box(page.locator(".side")), rows = await box(page.locator(".rows"));
      assert.ok(rows.right <= side.left && side.top >= 0 && side.bottom <= 700, JSON.stringify({ side, rows }));
      await page.locator(".side a").last().focus();
      assert.ok((await box(page.locator(".side a").last())).bottom <= 700, "the last evaluation can be reached");
    },
  },
  personality: {
    "every style and trait answers with its name and its first 25 models with scripts off": async open => {
      const { indexes, models } = JSON.parse(await readFile(new URL("../data/aa-personalitybench.json", import.meta.url), "utf8"));
      const { require: load } = await import("tsx/cjs/api");
      const { modelName } = load("../src/lib/model-names.ts", import.meta.url);
      const page = await open("/personality", PHONE, 200, { javaScriptEnabled: false });
      assert.equal(await page.locator("h1 .narrow").textContent(), "Expressiveness");
      const lists = indexes.flatMap(style => [
        ...style.traits.length > 1 ? [{ ...style, about: style.description, value: m => m.index_percentiles[style.key] }] : [],
        ...style.traits.map(trait => ({ ...trait, about: trait.definition, low: trait.lower_is_better, value: m => m.traits[trait.key].elo, second: m => m.traits[trait.key].percentile })),
      ]);
      assert.equal(lists.length, 37);
      for (const { key, label, about, low, value, second } of lists) {
        const address = key === "expressiveness" ? "/personality" : `/personality/${key}`;
        assert.equal((await page.goto(new URL(address, page.url()).href)).status(), 200, address);
        assert.equal(await page.locator("h1 .narrow").textContent(), label);
        const say = await page.locator(".say").textContent();
        assert.ok(say.startsWith(about), `${address}: ${say}`);
        const sorted = models.toSorted((a, b) => low ? value(a) - value(b) : value(b) - value(a));
        assert.ok(say.includes(`${modelName(sorted[0].name).name} `), `${address}: ${say}`);
        const seen = await page.locator(".rows .row:visible").evaluateAll(rows => rows.map(row => [".who a", ".s", ".c"].map(part => row.querySelector(part).textContent)));
        const read = x => Math.round(x).toLocaleString("en-US").replace("-", "−");
        assert.deepEqual(seen, sorted.slice(0, 25).map(m => [modelName(m.name).name, read(value(m)), second ? read(second(m)) : ""]), address);
        assert.equal(await page.locator(".ghost:visible").count(), 0, address);
      }
      for (const key of ["nope", "Warmth", "warmth/sincere", "%ZZ", "constructor"]) {
        const response = await page.goto(new URL(`/personality/${key}`, page.url()).href);
        assert.equal(response.status(), 404, key);
      }
      await page.goto(new URL("/personality/expressiveness", page.url()).href);
      assert.equal(new URL(await page.locator("link[rel=canonical]").getAttribute("href")).pathname, "/personality");
      assert.equal(await page.title(), "Expressiveness – Model Atlas");
    },
    "the side list opens the current style's traits, the sheet opens all, and both mark the current one": async open => {
      const page = await open("/personality/sincere", LAPTOP), side = page.locator(".side");
      assert.deepEqual(await side.locator(".deep a").allTextContents(), ["Friendly", "Humorous", "Sincere", "Emotionally Intelligent"]);
      assert.deepEqual(await side.locator("[aria-current]").allTextContents(), ["Sincere"]);
      const dot = await side.locator("[aria-current]").evaluate(el => { const { width, height, backgroundColor } = getComputedStyle(el, "::before"); return { width, height, backgroundColor }; });
      assert.ok(parseFloat(dot.width) >= 6 && parseFloat(dot.height) >= 6 && /^rgb\((1[5-9]\d|2\d\d), \d{1,2}, \d{1,2}\)$/.test(dot.backgroundColor), JSON.stringify(dot));
      await side.locator("a", { hasText: "Slop" }).click();
      await arrived(page, "Slop");
      assert.equal(await side.locator(".deep").count(), 0);
      assert.deepEqual(await side.locator("[aria-current]").allTextContents(), ["Slop1 trait"]);

      await page.setViewportSize({ width: 1024, height: 768 });
      await page.locator(".dock .pick").click();
      const sheet = page.locator("dialog[open]");
      assert.equal(await sheet.locator("h2").textContent(), "8 styles, 30 traits");
      assert.equal(await sheet.locator(".list a").count(), 37);
      assert.deepEqual(await sheet.locator("[aria-current]").allTextContents(), ["Slop1 trait"]);
      await sheet.locator("a", { hasText: "Emotionally Intelligent" }).click();
      await arrived(page, "Emotionally Intelligent");
      assert.equal(await page.locator("dialog[open]").count(), 0);
      assert.equal(await page.locator(".dock .pick").innerText().then(text => text.replace(/\s+/g, " ")), "A trait of Warmth Emotionally Intelligent");
    },
    "less is better only for Slop and Sycophantic, and the other order turns the list and its sentence round": async open => {
      for (const [address, first, second, better] of /** @type {const} */ ([["/personality/warmth", "Most first", "Least first", false], ["/personality/friendly", "Most first", "Least first", false], ["/personality/slop", "Least first", "Most first", true], ["/personality/sycophantic", "Least first", "Most first", true]])) {
        const page = await open(`${address}?show=all`, LAPTOP), say = () => page.locator(".say").textContent();
        await page.waitForFunction(() => document.querySelectorAll(".rows .row").length > 25);
        const leader = () => page.locator(".rows .row").first().locator(".who a").textContent();
        const values = () => page.locator(".rows .s").evaluateAll(all => all.map(el => Number(el.textContent.replace(/,/g, "").replace("−", "-"))));
        assert.deepEqual(await page.locator(".tools option").allTextContents(), [first, second]);
        const usual = await values();
        assert.ok(usual.every((value, i) => !i || (better ? value >= usual[i - 1] : value <= usual[i - 1])), address);
        assert.ok((await say()).includes(`${await leader()} `) && (await say()).includes(better ? "shows the least, and less is better here." : "shows the most."), await say());
        const before = await leader();
        await page.locator(".tools select").selectOption({ label: second });
        await page.waitForURL("**/*sort=least*");
        await page.locator(".rest button", { hasText: "Show all" }).click();
        assert.deepEqual(await values(), usual.toReversed());
        assert.notEqual(await leader(), before);
        assert.ok((await say()).includes(`${await leader()} `) && (await say()).includes(better ? "shows the most." : "shows the least."), await say());
        assert.ok(!(await say()).includes("less is better"));
        // Past the strip a list that starts with the least counts up, the other one down.
        const far = () => page.locator(".rows .over em").evaluateAll(all => [...new Set(all.map(em => `${getComputedStyle(em, "::before").content} ${em.querySelector("span").textContent.trim()}`))]);
        assert.deepEqual(await far(), [better ? "none behind" : "none more"]);
        await page.setViewportSize(PHONE);
        assert.deepEqual(await far(), [better ? '"−" behind' : '"+" more']);
      }
    },
    "search, company, starred and order stay in the address, and follow to another trait": async open => {
      const page = await open("/personality/warmth", LAPTOP);
      await page.locator(".tools > button").first().click();
      await page.locator("dialog[open] label", { hasText: "Anthropic" }).click();
      await page.keyboard.press("Escape");
      await page.locator(".find input").fill("claude");
      await page.waitForURL("**/personality/warmth?q=claude&provider=Anthropic");
      await page.locator(".tools select").selectOption({ label: "Least first" });
      await page.waitForURL("**/personality/warmth?q=claude&provider=Anthropic&sort=least");
      const seen = await page.locator(".rows").innerText();
      assert.ok(await page.locator(".rows .row:not(.ref)").count() > 1);
      assert.equal(await page.locator(".rows .ref .far").textContent(), "First, for reference");
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await page.locator(".rows").innerText(), seen);
      await shot(page, "2.2", "personality-filtered-reloaded");
      await shot(await open(new URL(page.url()).pathname + new URL(page.url()).search, PHONE), "2.2", "personality-filtered-link");
      await page.locator(".side .deep a", { hasText: "Sincere" }).click();
      await arrived(page, "Sincere");
      assert.equal(new URL(page.url()).search, "?q=claude&provider=Anthropic&sort=least");
      // "Least first" is Slop's usual order, so it stays on screen without a word in the address.
      await page.locator(".side a", { hasText: "Slop" }).click();
      await arrived(page, "Slop");
      assert.equal(new URL(page.url()).search, "?q=claude&provider=Anthropic");
      assert.equal(await page.locator(".tools select option:checked").textContent(), "Least first");
      await page.locator(".cap .clear").click();
      await page.waitForURL("**/personality/slop");
      assert.equal(await page.locator(".rows .row").count(), 25);
    },
    "a filtered address never shows an unfiltered row, opened fresh, reloaded or by a link": async open => {
      const page = await open("/personality", LAPTOP), slow = await page.context().newCDPSession(page);
      await page.context().addInitScript(watchRows);
      await slow.send("Emulation.setCPUThrottlingRate", { rate: 6 });
      const { models } = JSON.parse(await readFile(new URL("../data/aa-personalitybench.json", import.meta.url), "utf8"));
      const { require: load } = await import("tsx/cjs/api");
      const { modelName } = load("../src/lib/model-names.ts", import.meta.url);
      const least = new Set(models.toSorted((a, b) => a.traits.sincere.elo - b.traits.sincere.elo).slice(0, 25).map(m => modelName(m.name).name));
      for (const [search, right] of /** @type {const} */ ([["?q=haiku", row => /haiku/i.test(row.name)], ["?provider=Google", row => row.company === "Google"], ["?sort=least", row => least.has(row.name)]])) {
        const address = new URL(`/personality/sincere${search}`, page.url()).href;
        const wrong = async how => {
          await page.locator(".stage:not(.built) .rows .row").first().waitFor({ timeout: 30_000 });
          const seen = (await page.evaluate(() => /** @type {any} */ (window).rowsSeen)).filter(row => row.path === "/personality/sincere");
          assert.ok(seen.length > 0, `${search} ${how}: nothing was watched`);
          assert.deepEqual(seen.filter(row => !row.pinned && !right(row)).slice(0, 3), [], `${search} ${how}`);
        };
        await page.goto(address, { waitUntil: "networkidle" });
        await wrong("opened fresh");
        await page.reload({ waitUntil: "networkidle" });
        await wrong("reloaded");
      }
      const address = new URL("/personality/sincere?q=haiku", page.url()).href;
      await page.goto(new URL("/personality/warmth?q=haiku", address).href, { waitUntil: "networkidle" });
      await page.locator(".side .deep a", { hasText: "Sincere" }).click();
      await page.waitForURL(address, { timeout: 30_000 });
      await page.locator("h1 .wide", { hasText: "Sincere" }).waitFor({ state: "attached", timeout: 30_000 });
      const seen = await page.evaluate(() => /** @type {any} */ (window).rowsSeen);
      assert.ok(seen.length > 0);
      assert.deepEqual(seen.filter(row => !row.pinned && !/haiku/i.test(row.name)).slice(0, 3), [], "by a link");
    },
    "Back from a model returns to the same trait and row, and its own link does too": async open => {
      for (const window of [PHONE, LAPTOP]) {
        const page = await open("/personality/slop?sort=least", window);
        await page.locator(".rest button").first().click();
        await page.waitForURL("**show=50");
        const row = page.locator(".rows .row").nth(39), name = await row.locator(".who").textContent();
        await row.scrollIntoViewIfNeeded();
        await page.evaluate(() => scrollBy(0, 200));
        await page.waitForTimeout(200);
        const { top } = await box(row);
        await row.locator("a").click();
        await page.waitForURL("**/models/*", { waitUntil: "networkidle" });
        const back = page.locator(".back");
        await back.filter({ hasText: "Slop" }).waitFor();
        assert.equal(await back.getAttribute("href"), "/personality/slop?sort=least&show=50");
        await page.goBack();
        await page.waitForFunction(() => document.querySelectorAll(".rows .row").length === 50);
        await page.waitForTimeout(500);
        assert.equal(await row.locator(".who").textContent(), name);
        assert.ok(Math.abs((await box(row)).top - top) <= 1, `${window.width}: row 40 was at ${top}, now ${(await box(row)).top}`);
      }
    },
    "a model opened from a style goes back there, and still shows the last ranking's other settings": async open => {
      const page = await open("/leaderboards/terminal-bench-4-1", LAPTOP);
      await page.locator(".site a", { hasText: "Personality" }).click();
      await arrived(page, "Expressiveness");
      await page.locator(".find input").fill("Claude Opus 5.6 max");
      await page.waitForURL("**/personality?q=*");
      await page.locator(".rows a[href='/models/claude-opus-5-6-max']").first().click();
      await page.locator(".sets caption", { hasText: "Terminal-Bench" }).waitFor();
      assert.match(await page.locator(".back").getAttribute("href"), /^\/personality\?q=/);
      assert.equal(await page.locator(".back").textContent(), "Expressiveness");
    },
    "a star set on a ranking shows here, and removing it under Starred empties the list": async open => {
      const page = await open("/?q=claude opus 5.6 max", LAPTOP), star = page.locator(".rows .row:not(.ref) .st").first();
      const label = await star.getAttribute("aria-label");
      await star.click();
      await page.locator(".site a", { hasText: "Personality" }).click();
      await arrived(page, "Expressiveness");
      await page.locator(".tools button", { hasText: "Starred" }).click();
      const starred = page.locator(".rows .row:not(.ref)");
      assert.equal(await starred.count(), 1);
      assert.equal(await starred.locator(".st").getAttribute("aria-label"), label);
      assert.equal(await starred.locator(".st").getAttribute("aria-pressed"), "true");
      await shot(page, "2.2", "personality-one-star");
      await starred.locator(".st").click();
      await page.locator(".none-found").waitFor();
      await shot(page, "2.2", "personality-no-star");
      assert.equal(await page.locator(".rows > li").count(), 0);
      assert.match(await page.locator(".none-found p").textContent(), /^Nothing starred yet\./);
      assert.equal(await page.locator(".cap .cols").count(), 0, "column names over no rows");
      await page.locator(".none-found button").click();
      assert.equal(await page.locator(".rows .row").count(), 25);
    },
    "every name and sentence fits at 320 px, and at the end the bar and side list cover nothing": async open => {
      const page = await open("/personality", { width: 320, height: 640 });
      const { indexes } = JSON.parse(await readFile(new URL("../data/aa-personalitybench.json", import.meta.url), "utf8"));
      for (const key of [...indexes, ...indexes.flatMap(style => style.traits)].map(({ key }) => key)) {
        await page.goto(new URL(`/personality/${key}`, page.url()).href, { waitUntil: "networkidle" });
        const cut = await page.evaluate(() => [...document.querySelectorAll("h1 .narrow, .say, .cap, .rows .row, .source")].filter(el => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth || el.getBoundingClientRect().left < 0).map(el => `${el.className} ${el.textContent.slice(0, 60)}`));
        assert.deepEqual(cut, [], key);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, key);
        if (await page.locator(".cap .c1").count()) assert.match(await page.locator(".source").textContent(), /models that tie can still have different percentiles/, key);
      }
      for (const window of [PHONE, { width: 1024, height: 768 }, { width: 844, height: 390 }]) {
        const page = await open("/personality/emotionallyIntelligent", window);
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        assert.ok((await box(page.locator(".foot p"))).bottom <= (await box(page.locator(".dock"))).top);
        await shot(page, "2.2", "personality-bottom");
      }
      const wide = await open("/personality/truthful", { width: 1120, height: 600 });
      await wide.evaluate(() => scrollTo(0, 900));
      const side = await box(wide.locator(".side")), rows = await box(wide.locator(".rows"));
      assert.ok(rows.right <= side.left && side.top >= 0 && side.bottom <= 600, JSON.stringify({ side, rows }));
      await wide.locator(".side a").last().focus();
      assert.ok((await box(wide.locator(".side a").last())).bottom <= 600, "the last style can be reached");
      const ring = await wide.locator(".side a").last().evaluate(el => el.getBoundingClientRect().right + 5 - el.closest(".side").getBoundingClientRect().right);
      assert.ok(ring <= 0, "the mark around a focused link is cut off");
      await shot(wide, "2.2", "personality-side-scrolled");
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
      const open = async (address, viewport, status = 200, more = {}) => {
        const context = await browser.newContext({ viewport, ...more });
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
