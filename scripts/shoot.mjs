// Puts each new page beside its prototype twin, and audits it. Look at the pictures in redesign/shots/<row>/.
//   npm run site -- --run "node scripts/shoot.mjs --only ranking"      one group of PAGES below, or several: frame,ranking
//   --only ranking/critpt      one page of a group          --state menu       only this state, not every one the page lists
//   --widths 390,844x390       these instead of all widths and edges              --mode dark        one mode
//   --webkit                   Safari's engine              --row 1.5          save in this row's folder instead
//   --self                     the prototype against itself; needs no site
//   --weight                   only the size of a cold load, as in redesign/page-weight.md, against the old site's
// Each page saves <name>-site.png, -prototype.png, -pair.png and, when they differ, -diff.png: red is a difference, orange
// moved by 2 px at most. The widths where the layout changes (EDGES) are audited without a picture. Everything found is
// printed and in report.json. The exit code is 1 when the audit found a fault the prototype doesn't have; a fault it has
// too, or a difference, is only printed, for you to judge.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { audit } from "./audit-page.mjs";
import { openBrowser } from "./browser.mjs";
import { compareStates } from "./compare-states.mjs";
import { savedStates } from "./saved-states.mjs";
import localHost from "./local-host.cjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FONT = "Hanken Grotesk";
const TALLEST = 12000; // a picture stops here: Chromium's go wrong past 16,384 px, and nobody reads one that long

export const WIDTHS = ["390x844", "760x1024", "1024x768", "1180x820", "1440x900"];
export const EDGES = ["320x640", "359x740", "360x740", "719x900", "720x900", "959x900", "960x900", "1119x900", "1120x900", "1359x900", "1360x900", "1680x1050", "844x390"];

/** Adds the made-up ranking of tests/fixtures to the prototype's own data, on its way in. */
async function twelveModels(page, side) {
  if (side !== "prototype") return;
  await page.addInitScript(({ name, rows }) => {
    const hook = (key, add) => { let held; Object.defineProperty(window, key, { get: () => held, set(value) { add(value); held = value; } }); };
    hook("ATLAS", data => {
      const at = data.evals.length;
      data.evals = [...data.evals, { id: "fixture", name, captured: "2026-12-22", n: rows.length, avg: false, unit: "pct", mul: 100, cost: "own", dec: 2 }];
      data.models.push(...rows.map(row => [row.name, row.setting, row.name, row.company, null, 0, null, null, null, { [at]: [row.rank, row.score] }]));
    });
    hook("ATLAS_MORE", more => { more.sources[Object.keys(more.sources).length] = "https://artificialanalysis.ai/"; });
  }, JSON.parse(await readFile(join(ROOT, "tests/fixtures/ranking-twelve.json"), "utf8")));
}

/**
 * What can be pictured. A row that builds a page adds it here, with the states its brief names.
 * `before`: as in STATES, for this page in every state. `row`: its folder. `site`: address on the site. `proto`: what follows # in the prototype. `states`: from STATES, on top of
 * the plain page. `status`: the expected answer, if not 200. `old`: the old site's address its weight is held against.
 */
export const PAGES = {
  frame: { row: "1.3b", pages: {
    lost: { site: "/nowhere", proto: "nowhere", status: 404, states: ["menu"] },
    home: { site: "/", proto: "e=intelligence-index", states: ["menu", "end"] },
  } },
  ranking: { row: "1.4", pages: {
    "intelligence-index": { site: "/", proto: "e=intelligence-index", states: ["sheet", "filters", "cheapest", "search", "nothing", "starred"], old: "/leaderboards/intelligence-index" },
    "presentation-elo": { site: "/leaderboards/aa-briefcase-presentation-elo", proto: "e=aa-briefcase-presentation-elo" },
    "swe-atlas-qna": { site: "/leaderboards/swe-atlas-qna-aa", proto: "e=swe-atlas-qna-aa" },
    "omniscience-accuracy": { site: "/leaderboards/aa-omniscience-accuracy", proto: "e=aa-omniscience-accuracy" },
    critpt: { site: "/leaderboards/critpt", proto: "e=critpt", old: "/leaderboards/critpt" },
    // Made-up data, so only in a site built for it: SITE_FIXTURES=1 npm run site -- --run "…"
    ...process.env.SITE_FIXTURES ? { twelve: { site: "/fixture/ranking", proto: "e=fixture", before: twelveModels } } : {},
  } },
  model: { row: "2.1", pages: {
    opus: { site: "/models/claude-opus-5-6-max", proto: "m=58", states: ["end", "traits"] },
    single: { site: "/models/command-a", proto: "m=81" },
    unpriced: { site: "/models/a-x-k2", proto: "m=0" },
    unranked: { site: "/models/gpt-3-5-turbo", proto: "m=703" },
    longest: { site: "/models/gemini-2-5-flash-lite-preview-sep-25-non-reasoning", proto: "m=277" },
    full: { site: "/models/claude-sonnet-5-5-medium", proto: "m=73" },
  } },
  personality: { row: "2.2", pages: {
    expressiveness: { site: "/personality", proto: "p=expressiveness", states: ["sheet", "filters", "search", "end"], old: "/personality" },
    "emotionally-intelligent": { site: "/personality/emotionallyIntelligent", proto: "p=emotionallyIntelligent", states: ["sheet", "least"] },
    slop: { site: "/personality/slop", proto: "p=slop", states: ["least"] },
    sycophantic: { site: "/personality/sycophantic", proto: "p=sycophantic" },
  } },
  table: { row: "2.3", pages: {
    ranks: { site: "/table", proto: "table", old: "/" },
    styles: { site: "/table/personality", proto: "table=styles" },
    evaluation: { site: "/table/aa-briefcase-analytical-quality-elo", proto: "table=aa-briefcase-analytical-quality-elo" },
    trait: { site: "/table/eloquent", proto: "table=eloquent" },
  } },
  workflows: { row: "2.4", pages: {
    list: { site: "/workflows", proto: "workflows", states: ["sheet"] },
    "sales-proposal": { site: "/workflows/sales-proposal", proto: "w=sales-proposal", states: ["sheet", "why", "longer", "end"] },
  } },
  about: { row: "2.4", pages: { data: { site: "/about/data", proto: "about", states: ["sheet", "end"] } } },
  compare: { row: "3.3", pages: { start: { site: "/compare", proto: "compare", old: "/suitability", states: Object.keys(compareStates) } } },
  // These need the samples: npm run site -- --run "node --import tsx scripts/seed-saved.ts && node scripts/shoot.mjs --only comparison"
  comparison: { row: "3.4a", pages: {
    one: { site: "/saved/sample-0", proto: "s=0", states: ["sheet", "end"] },
    long: { site: "/saved/sample-9", proto: "s=9" },
    edit: { site: "/saved/sample-0/edit", proto: "edit=0", states: ["save", "unnamed"] },
  } },
  options: { row: "3.4b", pages: { one: { site: "/saved/sample-0", proto: "s=0", states: ["options", "ask"] } } },
  saved: { row: "3.5", pages: { list: { site: "/saved", proto: "saved", states: [...Object.keys(savedStates), "sheet", "end"] } } },
};

/**
 * `act` brings a page into the state. The new pages keep the prototype's class names, so one function serves both sides;
 * where they differ, it gets the side ("site" or "prototype"). `proto` is added to the prototype's address. `before` runs
 * before the page opens, to hold back or fail requests. `below`: only on narrower windows. `whole`: picture the whole
 * page; the others show the window, because a sheet or the phone bar belongs to it.
 */
export const STATES = {
  ...compareStates,
  ...savedStates,
  plain: { whole: true },
  menu: { below: 1120, act: page => page.locator(".dock button", { hasText: "Menu" }).last().click() },
  sheet: { below: 1120, act: page => page.locator(".dock .pick").click() },
  filters: { act: openFilters },
  cheapest: { whole: true, act: async page => { await openFilters(page); await page.locator("dialog[open] .pickrow button", { hasText: "Cheapest first" }).click(); await page.locator("dialog[open] .bar button").click(); } },
  least: { whole: true, act: async page => { await openFilters(page); await page.locator("dialog[open] .pickrow button").nth(1).click(); await page.locator("dialog[open] .bar button").click(); } }, // Personality's other order
  search: { whole: true, act: page => search(page, "sonnet, astra") },
  nothing: { whole: true, act: page => search(page, "no such model") },
  starred: { whole: true, act: async page => { await openFilters(page); await page.locator("dialog[open] .pickrow button", { hasText: "Starred only" }).click(); await page.locator("dialog[open] .bar button").click(); } },
  save: { act: openSave },
  unnamed: { act: async page => {
    await openSave(page);
    for (const field of await page.locator("dialog[open] :is(input, textarea)").all()) if (await field.isVisible()) await field.fill("");
    await page.locator("dialog[open] .go").click();
  } },
  options: { act: openOptions },
  ask: { act: async page => { await openOptions(page); await page.locator("dialog[open] .opts button", { hasText: "Delete" }).click(); } },
  end: { act: page => page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)) },
  why: { act: page => page.locator(".step .row.first b button").nth(3).click() }, // step 3a, which asks for an evaluation too
  longer: { whole: true, act: async page => { for (const button of await page.locator(".tail .link").all()) await button.click(); await page.evaluate(() => scrollTo(0, 0)); } },
  traits: { whole: true, act: page => page.locator(".writes .rest button").click() },
};

async function openOptions(page) { await page.locator("button:visible", { hasText: "Options" }).first().click(); }
async function openSave(page) {
  for (const button of await page.locator(".head .go").all()) if (await button.isVisible()) return button.click();
}
/** @param {import("playwright").Page} page */
const onPhone = page => page.locator(".dock").isVisible();
async function openFilters(page) {
  await (await onPhone(page) ? page.locator(".dock button", { hasText: "Filter" }) : page.locator(".tools > button").first()).click();
}
async function search(page, names) {
  if (await onPhone(page)) await page.locator(".dock button", { hasText: "Search" }).click();
  await page.locator(".find input").fill(names);
  await page.locator(".clear").waitFor(); // it searches once the typing pauses
}

// ---- The prototype, on a small server of its own

const facesIn = css => (css.match(/@font-face\s*{[^}]*}/g) ?? []).filter(face => /hanken/i.test(face) && /url\(/.test(face));

/** The font the site itself serves, as CSS and files. Before row 1.3b it has none, so a copy of the same font stands in. */
async function fontFiles(site) {
  /** @type {Map<string, Buffer>} */
  const files = new Map();
  let faces = [];
  const read = async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response;
  };
  if (site) {
    const html = await (await fetch(site)).text();
    for (const [tag] of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)) {
      const url = new URL(/href="([^"]+)"/.exec(tag)[1].replaceAll("&amp;", "&"), site);
      for (const face of facesIn(await (await read(url)).text())) {
        const from = new URL(/url\(["']?([^"')]+)/.exec(face)[1], url), name = `font-${files.size}.woff2`;
        files.set(name, Buffer.from(await (await read(from)).arrayBuffer()));
        faces.push(face.replace(/url\([^)]*\)/, `url(${name})`).replace(/font-family:[^;}]*/, `font-family:"${FONT}"`));
      }
    }
  }
  const own = faces.length > 0;
  if (!own) {
    const folder = join(ROOT, "tests/fixtures/shoot");
    faces = facesIn(await readFile(join(folder, "font.css"), "utf8"));
    for (const name of ["hanken-grotesk-latin.woff2", "hanken-grotesk-latin-ext.woff2"]) files.set(name, await readFile(join(folder, name)));
  }
  files.set("font.css", Buffer.from(faces.join("\n")));
  return { files, own };
}

/** Serves the prototype with the site's font in place of Google's. */
export async function servePrototype(site) {
  const { files, own } = await fontFiles(site);
  const folder = join(ROOT, "redesign/prototype");
  for (const name of ["atlas.css", "atlas.js", "data.js", "more.js"]) files.set(name, await readFile(join(folder, name)));
  const html = await readFile(join(folder, "index.html"), "utf8");
  const local = html.replace(/<link rel="preconnect"[^>]*>\s*/g, "").replace(/https:\/\/fonts\.googleapis\.com[^"]*/, "font.css");
  if (!local.includes('"font.css"') || local.includes("https://fonts.")) throw new Error("The prototype no longer asks for its font the way servePrototype() expects.");
  files.set("", Buffer.from(local));

  const types = { css: "text/css", js: "text/javascript", woff2: "font/woff2" };
  const server = createServer((request, response) => {
    const name = new URL(request.url, "http://x").pathname.slice(1), file = files.get(name);
    if (name === "favicon.ico") return response.writeHead(204).end();
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, { "Content-Type": `${types[name.split(".").pop()] ?? "text/html"}; charset=utf-8` }).end(file);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const address = /** @type {import("node:net").AddressInfo} */ (server.address());
  return { url: `http://127.0.0.1:${address.port}/`, ownFont: own, close: () => { server.closeAllConnections(); server.close(); } };
}

// ---- Comparing two pictures

const REACH = 2, SAME = 8; // how far an edge may move, and how much a colour channel may differ to count as the same

/**
 * Counts the pixels that differ at all (`changed`) and those with no match within 2 px in the other picture (`beyond`).
 * `where` lists the areas of the latter, top to bottom. `image` marks both; it is null when nothing differs.
 */
export async function comparePictures(one, two) {
  const [a, b] = await Promise.all([one, two].map(async file => {
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  }));
  const width = Math.max(a.width, b.width), height = Math.max(a.height, b.height);
  const near = (from, to, x, y) => {
    const at = (y * from.width + x) * 3;
    for (let v = Math.max(0, y - REACH); v <= Math.min(to.height - 1, y + REACH); v += 1) for (let u = Math.max(0, x - REACH); u <= Math.min(to.width - 1, x + REACH); u += 1) {
      const other = (v * to.width + u) * 3;
      if (Math.abs(from.data[at] - to.data[other]) <= SAME && Math.abs(from.data[at + 1] - to.data[other + 1]) <= SAME && Math.abs(from.data[at + 2] - to.data[other + 2]) <= SAME) return true;
    }
    return false;
  };
  const image = Buffer.alloc(width * height * 3, 255), areas = [];
  let changed = 0, beyond = 0;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const inA = x < a.width && y < a.height, inB = x < b.width && y < b.height, out = (y * width + x) * 3;
    const i = (y * a.width + x) * 3, j = (y * b.width + x) * 3;
    if (inA && inB && a.data[i] === b.data[j] && a.data[i + 1] === b.data[j + 1] && a.data[i + 2] === b.data[j + 2]) {
      for (let c = 0; c < 3; c += 1) image[out + c] = 170 + a.data[i + c] / 3; // the page, faded
      continue;
    }
    changed += 1;
    const moved = inA && inB && near(a, b, x, y) && near(b, a, x, y);
    image.set(moved ? [255, 170, 60] : [225, 0, 30], out);
    if (moved) continue;
    beyond += 1;
    const last = areas.at(-1);
    if (last && y - last.bottom <= 24) { last.bottom = y; last.left = Math.min(last.left, x); last.right = Math.max(last.right, x); }
    else areas.push({ top: y, bottom: y, left: x, right: x });
  }
  return { changed, beyond, where: areas, image: changed ? await sharp(image, { raw: { width, height, channels: 3 } }).png().toBuffer() : null };
}

async function sideBySide(left, right) {
  const [a, b] = await Promise.all([left, right].map(file => sharp(file).metadata()));
  return sharp({ create: { width: a.width + b.width + 24, height: Math.max(a.height, b.height), channels: 3, background: "#e0007a" } })
    .composite([{ input: left, left: 0, top: 0 }, { input: right, left: a.width + 24, top: 0 }]).png().toBuffer();
}

// ---- One page at one size

const first = (text, length = 300) => text.length > length ? `${text.slice(0, length)}…` : text;

/**
 * A press on the waiting page's bar, or before the scripts run, is lost, and a quiet network says neither is over.
 * A page that never gets there is pictured as it is: what doesn't open then is a fault.
 */
const ready = page => page.waitForFunction(() => {
  const button = document.querySelector(".dock button");
  return !document.querySelector(".ghost") && (!button || Object.keys(button).some(key => key.startsWith("__reactProps")));
}).catch(() => {});

/** Opens a page in a fresh window, brings it into its state and hands it to `use`. Returns the browser's own complaints. */
async function visit(browser, { url, status = 200, before, state, side, size, mode }, use) {
  const [width, height] = size.split("x").map(Number);
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: mode, reducedMotion: "reduce", deviceScaleFactor: 1 });
  try {
    const page = await context.newPage(), faults = [];
    page.setDefaultTimeout(10_000); // a button that isn't there; opening the page keeps its 30 seconds
    page.setDefaultNavigationTimeout(30_000);
    page.on("pageerror", error => faults.push({ kind: "console", what: first(error.message) }));
    page.on("console", message => {
      // A page that should answer 404 makes the browser complain about exactly that.
      if (message.type() === "error" && !(status !== 200 && message.location().url === url)) faults.push({ kind: "console", what: first(message.text()) });
    });
    await before?.(page, side);
    await state.before?.(page, side);
    const response = await page.goto(url, { waitUntil: "networkidle" });
    if (response.status() !== status) faults.push({ kind: "answer", what: `the page answered ${response.status()}, not ${status}` });
    if (state.act && side === "site") await ready(page);
    await state.act?.(page, side);
    // Off whatever opened under the pointer: a hovered menu link is red, like the mark of the current page.
    if (state.act) await page.mouse.move(0, 0);
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter(font => font.status === "loaded").map(font => font.family);
    });
    if (!fonts.some(name => name.includes(FONT))) faults.push({ kind: "font", what: `the page doesn't show ${FONT}` });
    await use(page);
    return faults;
  } finally { await context.close(); }
}

async function picture(page, whole) {
  if (!whole) return { file: await page.screenshot(), cut: 0 };
  const { width, height, taller } = await page.evaluate(() => ({ width: innerWidth, height: document.documentElement.scrollHeight, taller: document.documentElement.scrollHeight > innerHeight }));
  // In a picture of the whole page a bar pinned to the window lies across the middle and hides what is under it.
  // For the picture it goes to the end of the page, where it is once you have scrolled there.
  const pin = back => page.evaluate(back => {
    if (back) for (const el of document.querySelectorAll("[data-shoot-pinned]")) { /** @type {any} */ (el).style.position = el.getAttribute("data-shoot-pinned"); el.removeAttribute("data-shoot-pinned"); }
    else for (const el of document.body.querySelectorAll("*")) if (getComputedStyle(el).position === "fixed" && el.checkVisibility()) { el.setAttribute("data-shoot-pinned", /** @type {any} */ (el).style.position); /** @type {any} */ (el).style.position = "absolute"; }
    document.documentElement.style.position = back ? "" : "relative";
  }, back);
  if (taller) await pin(false);
  const file = await page.screenshot({ fullPage: true, ...height > TALLEST ? { clip: { x: 0, y: 0, width, height: TALLEST } } : {} });
  if (taller) await pin(true);
  return { file, cut: height > TALLEST ? height : 0 };
}

// ---- A whole run

/**
 * @typedef {{ size: string, mode: string, picture: boolean }} Size
 * @typedef {{ kind: string, what: string, detail?: string, approved?: boolean }} Fault  `approved`: the prototype has it too
 * @typedef {{ row: string, page: string, state: string, size: string, mode: string, faults: Fault[], picture: string | null, cut: number,
 *   difference: { changed: number, beyond: number, where: { top: number, bottom: number, left: number, right: number }[] } | null }} Result
 */

/** Turns `frame,ranking/critpt` into the pages it names. */
export function choosePages(only, pages = PAGES) {
  /** @type {any[]} */
  const all = Object.entries(pages).flatMap(([group, { row, pages: list }]) => Object.entries(list).map(([name, page]) => ({ group, name, row, ...page })));
  if (only === undefined) return all;
  const names = only.split(",").map(name => name.trim()).filter(Boolean);
  const wrong = names.filter(name => !all.some(page => name === page.group || name === `${page.group}/${page.name}`));
  if (wrong.length || !names.length) throw new Error(`No page called "${wrong.join(", ")}". There are: ${Object.keys(pages).join(", ")}, or one of their pages, such as ${all[0].group}/${all[0].name}. PAGES in scripts/shoot.mjs lists them.`);
  return all.filter(page => names.includes(page.group) || names.includes(`${page.group}/${page.name}`));
}

/** The sizes and modes to visit. Without `widths`: all widths with pictures in both modes, and the edges in light without. @returns {Size[]} */
export function chooseSizes(widths, mode) {
  if (mode !== undefined && !["light", "dark"].includes(mode)) throw new Error(`--mode is light or dark, not "${mode}".`);
  const modes = mode ? [mode] : ["light", "dark"];
  const shot = sizes => sizes.flatMap(size => modes.map(each => ({ size, mode: each, picture: true })));
  if (widths === undefined) return [...shot(WIDTHS), ...EDGES.map(size => ({ size, mode: modes[0], picture: false }))];
  return shot([...new Set(widths.split(",").map(text => {
    const size = text.trim();
    if (/^\d{3,4}x\d{3,4}$/.test(size)) return size;
    if (!/^\d{3,4}$/.test(size)) throw new Error(`"${text}" is not a width. Use 390 or 844x390.`);
    return [...WIDTHS, ...EDGES].find(known => known.startsWith(`${size}x`)) ?? `${size}x900`;
  }))]);
}

/**
 * Pictures and audits pages. `site` is the site's address, or null to hold the prototype against itself.
 * @param {{ browser: import("playwright").Browser, site: string | null, prototype: string, pages: any[], sizes: Size[], state?: string,
 *   row?: string, folder?: string, suffix?: string, say?: (line: string) => void }} options
 * @returns {Promise<Result[]>}
 */
export async function shootPages({ browser, site, prototype, pages, sizes, state: onlyState, row, folder = join(ROOT, "redesign/shots"), suffix = "", say = console.log }) {
  if (onlyState !== undefined && !Object.hasOwn(STATES, onlyState)) throw new Error(`No state called "${onlyState}". STATES in scripts/shoot.mjs has: ${Object.keys(STATES).join(", ")}.`);
  const views = pages.flatMap(page => (onlyState ? [onlyState] : ["plain", ...page.states ?? []]).flatMap(state => {
    if (!Object.hasOwn(STATES, state)) throw new Error(`${page.group}/${page.name} lists the state "${state}", which STATES doesn't have.`);
    return sizes.filter(({ size }) => !(Number(size.split("x")[0]) >= STATES[state].below)).map(size => ({ page, state, ...size }));
  }));
  if (!views.length) throw new Error("Nothing to picture: that state doesn't exist at those widths.");
  // An earlier run's report goes first, so a run that is stopped halfway can't pass for a finished one.
  for (const each of new Set(pages.map(page => row ?? page.row))) await rm(join(folder, each, `report${suffix}.json`), { force: true });

  const one = async ({ page, state: stateName, size, mode, picture: wanted }) => {
    const state = STATES[stateName], target = join(folder, row ?? page.row);
    const name = [page.group, page.name, ...stateName === "plain" ? [] : [stateName], size === "844x390" ? size : size.split("x")[0], mode].join("-") + suffix;
    const file = part => join(target, `${name}-${part}.png`);
    /** @type {Result} */
    const result = { row: row ?? page.row, page: `${page.group}/${page.name}`, state: stateName, size, mode, faults: [], difference: null, picture: null, cut: 0 };
    try {
      await mkdir(target, { recursive: true });
      // The same for its pictures: a page that fails now must not show an old one.
      if (wanted) await Promise.all(["site", "prototype", "pair", "diff"].map(part => rm(file(part), { force: true })));
      const look = async about => {
        let shot, sheet = false;
        const audited = [], complaints = await visit(browser, { ...about, before: page.before, state, size, mode }, async opened => {
          if (wanted) shot = await picture(opened, state.whole);
          audited.push(...await audit(opened));
          sheet = await opened.locator("dialog[open]").count() > 0;
        });
        return { shot, sheet, faults: [...complaints, ...audited] };
      };
      const address = { url: `${prototype}#${page.proto}${state.proto ?? ""}`, side: "prototype" };
      const left = await look(site ? { url: new URL(page.site, site).href, status: page.status, side: "site" } : address);
      result.faults.push(...left.faults);
      const right = await look(address);
      const broken = right.faults.find(fault => /^(font|console|answer)$/.test(fault.kind));
      if (broken) throw new Error(`the prototype itself is broken: ${broken.what}`);
      if (site) for (const fault of result.faults) fault.approved = right.faults.some(({ kind, what }) => kind === fault.kind && what === fault.what);
      if (left.sheet !== right.sheet) result.faults.push({ kind: "sheet", what: left.sheet ? "a sheet is open that the prototype doesn't have" : "the sheet of this state isn't open" });
      if (!wanted) return result;
      result.cut = Math.max(left.shot.cut, right.shot.cut);
      const { image, ...difference } = await comparePictures(left.shot.file, right.shot.file);
      await Promise.all([writeFile(file("site"), left.shot.file), writeFile(file("prototype"), right.shot.file), image && writeFile(file("diff"), image),
        sideBySide(left.shot.file, right.shot.file).then(pair => writeFile(file("pair"), pair))]);
      Object.assign(result, { difference, picture: file("pair") });
    } catch (error) {
      result.faults.push({ kind: "failed", what: first(error.message.split("\n")[0]) });
    }
    return result;
  };
  // A few windows at a time in the one browser: most of a visit is waiting for the network to go quiet.
  const results = new Array(views.length);
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (next < views.length) { const at = next++; results[at] = await one(views[at]); } }));
  for (const each of new Set(results.map(result => result.row))) {
    await mkdir(join(folder, each), { recursive: true });
    await writeFile(join(folder, each, `report${suffix}.json`), `${JSON.stringify(results.filter(result => result.row === each), null, 1)}\n`);
  }
  print(results, say);
  return results;
}

/** One line per fault and page, with every size it shows at, then one per picture that differs. */
function print(results, say) {
  const faults = new Map();
  for (const { page, state, size, mode, faults: found } of results) for (const { kind, what, detail, approved } of found) {
    const key = JSON.stringify([page, state, kind, what, !!approved]);
    if (!faults.has(key)) faults.set(key, { line: `${kind.toUpperCase()} ${page}${state === "plain" ? "" : ` (${state})`}: ${what}${detail ? ` [${detail}]` : ""}${approved ? " (the prototype has it too)" : ""}`, approved, at: new Set() });
    faults.get(key).at.add(`${size === "844x390" ? size : size.split("x")[0]} ${mode}`);
  }
  for (const { line, at } of faults.values()) say(`${line} · ${[...at].join(", ")}`);
  for (const { page, state, size, mode, difference, cut } of results) {
    const name = `${page}${state === "plain" ? "" : ` (${state})`} ${size.split("x")[0]} ${mode}`;
    if (cut) say(`NOTE ${name}: the page is ${cut} px long; the picture shows the first ${TALLEST}`);
    if (!difference?.changed) continue;
    const where = difference.where.slice(0, 4).map(({ top, bottom, left, right }) => `y ${top}–${bottom}, x ${left}–${right}`).join("; ");
    say(`DIFFERS ${name}: ${difference.beyond ? `${difference.beyond} px, at ${where}${difference.where.length > 4 ? ` and ${difference.where.length - 4} more areas` : ""}` : "only edges, by 2 px at most"}`);
  }
  const pictures = results.filter(result => result.difference), shared = [...faults.values()].filter(fault => fault.approved).length;
  say(`${results.length} views: ${faults.size - shared} faults${shared ? `, and ${shared} the prototype has too` : ""}. ${pictures.length} beside the prototype: ${pictures.filter(result => !result.difference.changed).length} the same, ${pictures.filter(result => result.difference.beyond).length} differ by more than 2 px.`);
}

// ---- Weight

/** Compressed bytes of a cold load: the page, its scripts, the data it fetches, and the three together. */
export async function weigh(browser, url) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage(), wrong = [];
    page.on("requestfailed", request => wrong.push(`${request.url()} failed`));
    page.on("response", response => { if (response.status() >= 400) wrong.push(`${response.url()} answered ${response.status()}`); });
    await page.goto(url, { waitUntil: "networkidle" });
    if (page.url() !== url) wrong.push(`it went on to ${page.url()}`);
    if (wrong.length) throw new Error(`${url} can't be weighed: ${wrong[0]}`);
    return await page.evaluate(() => {
      const [html] = /** @type {PerformanceNavigationTiming[]} */ (performance.getEntriesByType("navigation"));
      let js = 0, data = 0;
      for (const entry of /** @type {PerformanceResourceTiming[]} */ (performance.getEntriesByType("resource"))) {
        if (entry.initiatorType === "script" || new URL(entry.name).pathname.endsWith(".js")) js += entry.encodedBodySize;
        else if (["fetch", "xmlhttprequest"].includes(entry.initiatorType)) data += entry.encodedBodySize;
      }
      return { page: html.encodedBodySize, js, data, total: html.encodedBodySize + js + data };
    });
  } finally { await context.close(); }
}

/** Prints the table of page-weight.md with the old site's total beside it. Returns how many pages are over or can't be weighed. */
async function weighPages(browser, site, pages) {
  const report = await readFile(join(ROOT, "redesign/page-weight.md"), "utf8");
  const old = new Map([...report.matchAll(/^\| (\/\S*) \|.*\| (\d+) \|$/gm)].map(match => [match[1], Number(match[2])]));
  const once = new Map();
  for (const page of pages) if (!page.status && (page.old || !once.has(page.site))) once.set(page.site, page);
  let wrong = 0;
  console.log("| Route | Page | JavaScript | Data | Total | Old total | |\n| --- | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const page of once.values()) {
    const limit = page.old && old.get(page.old);
    if (page.old && !limit) throw new Error(`redesign/page-weight.md has no total for ${page.old}.`);
    try {
      // The middle of three: now and then Next.js loads the linked pages twice, which adds up to 290 KB to that one load.
      const loads = [];
      for (let load = 0; load < 3; load += 1) loads.push(await weigh(browser, new URL(page.site, site).href));
      const size = loads.sort((one, two) => one.total - two.total)[1];
      const over = limit && size.total > limit + 500; // compression alone moves a page by a few bytes from load to load
      if (over) wrong += 1;
      console.log(`| ${page.site} | ${size.page} | ${size.js} | ${size.data} | ${size.total} | ${limit ? `${limit} (${page.old})` : "–"} | ${!limit ? "" : over ? `${size.total - limit} OVER` : "ok"} |`);
    } catch (error) {
      wrong += 1;
      console.log(`| ${page.site} | – | – | – | – | – | ${first(error.message.split("\n")[0])} |`);
    }
  }
  return wrong;
}

// ---- Command line

async function main(args) {
  const { values } = parseArgs({ args, options: {
    only: { type: "string" }, state: { type: "string" }, widths: { type: "string" }, mode: { type: "string" }, row: { type: "string" },
    webkit: { type: "boolean" }, self: { type: "boolean" }, weight: { type: "boolean" },
  } });
  const pages = choosePages(values.only), sizes = chooseSizes(values.widths, values.mode);
  if (values.row !== undefined && !/^[\w.]+$/.test(values.row)) throw new Error(`--row is a row of the plan, such as 1.4, not "${values.row}".`);
  if (values.weight && (values.self || values.webkit)) throw new Error("--weight measures the site in Chromium: leave out --self and --webkit.");
  const site = values.self ? null : process.env.BASE_URL;
  if (site === undefined) throw new Error('Start this through the runner: npm run site -- --run "node scripts/shoot.mjs …". Only --self works without the site.');
  if (site && !localHost.isLocalHost(new URL(site).hostname)) throw new Error("BASE_URL is not on this machine.");

  const { browser } = await openBrowser(values.webkit ? "webkit" : "chromium");
  try {
    if (values.weight) return await weighPages(browser, site, pages) ? 1 : 0;
    const prototype = await servePrototype(site);
    try {
      if (!prototype.ownFont) console.log(`NOTE ${site ? "the site serves no Hanken Grotesk, so " : ""}the prototype uses the copy in tests/fixtures/shoot`);
      const results = await shootPages({ browser, site, prototype: prototype.url, pages, sizes, state: values.state, row: values.row ?? (values.self ? "self" : undefined), suffix: values.webkit ? "-webkit" : "" });
      return results.some(result => result.faults.some(fault => !fault.approved) || (values.self && result.difference?.changed)) ? 1 : 0;
    } finally { prototype.close(); }
  } finally { await browser.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 1; });
}
