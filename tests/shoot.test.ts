// The picture and audit tool: what the audit finds and leaves alone, the comparison, and the prototype against itself.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Browser } from "playwright";
import sharp from "sharp";
import { openBrowser } from "../scripts/browser.mjs";
import { choosePages, chooseSizes, comparePictures, EDGES, PAGES, servePrototype, shootPages, STATES, weigh, WIDTHS } from "../scripts/shoot.mjs";

const fixtures = fileURLToPath(new URL("fixtures/shoot/", import.meta.url));
let browser: Browser, folder: string, prototype: Awaited<ReturnType<typeof servePrototype>>;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "shoot-test-"));
  ({ browser } = await openBrowser());
  prototype = await servePrototype(null);
});
after(async () => { prototype?.close(); await browser?.close(); await rm(folder, { recursive: true, force: true }); });

async function serve(listener: RequestListener) {
  const server = createServer(listener);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}
const fixtureSite = () => serve(async (request, response) => {
  const name = request.url!.slice(1);
  if (name === "favicon.ico") return response.writeHead(204).end();
  if (name === "broken") return response.writeHead(500, { "Content-Type": "text/html" }).end("<!doctype html><p>Broken");
  if (name === "hangs") return request.socket.destroy();
  response.writeHead(200, { "Content-Type": name.endsWith(".html") ? "text/html" : name.endsWith(".css") ? "text/css" : "font/woff2" }).end(await readFile(join(fixtures, name)));
});
const phone = [{ size: "390x844", mode: "light", picture: false }];
const lines: string[] = [];
const shoot = (options: object) => shootPages({ browser, site: null, prototype: prototype.url, pages: [], sizes: phone, folder, say: (line: string) => lines.push(line), ...options });
const page = (site: string, more = {}) => ({ group: "test", name: site.replace(/\W/g, "-"), row: "t", site: `/${site}`, proto: "about", ...more });

test("the audit finds each planted fault, and nothing in a page that only looks wrong", async () => {
  const site = await fixtureSite();
  try {
    const [faults, clean] = await shoot({ site: site.url, pages: [page("faults.html"), page("clean.html")] });
    assert.deepEqual(clean.faults, []);
    const found = faults.faults.filter(fault => fault.kind !== "axe").map(fault => `${fault.kind} ${fault.what}`).sort();
    assert.deepEqual(found, [
      "console Planted console error",
      "console Planted exception",
      "covered button “Half under the bar”",
      "covered button “Wholly covered”",
      "cut input “Names, split by commas”",
      "cut p “Runs past the window’s edge”",
      "cut p “Two lines in a box that is only one line high”",
      "cut p.box “Clipped without a trace here”",
      "cut p.box “Ended with three dots here”",
      "cut p.box “Spills out of its own box”",
      "cut the page scrolls sideways",
      "small p “Twelve pixels tall”",
    ]);
    const axe = faults.faults.filter(fault => fault.kind === "axe");
    assert.deepEqual(axe.map(fault => fault.what.split(":")[0]), ["color-contrast"]);
    assert.match(axe[0].detail!, /^1 × /);
    assert.ok(faults.faults.every(fault => fault.approved === false), "the prototype has none of these");
  } finally { site.close(); }
});

test("a page that answers wrongly or not at all is a fault, the rest goes on, and no old picture or report stays", async () => {
  const site = await fixtureSite();
  try {
    const sizes = [{ size: "390x844", mode: "light", picture: true }];
    await shoot({ site: site.url, sizes, pages: [page("clean.html", { name: "same" })] });
    const picture = join(folder, "t/test-same-390-light-pair.png"), report = join(folder, "t/report.json");
    assert.ok(existsSync(picture));
    assert.equal(JSON.parse(await readFile(report, "utf8"))[0].picture, picture);

    const results = await shoot({ site: site.url, sizes, pages: [page("hangs", { name: "same" }), page("broken"), page("clean.html")] });
    assert.equal(results[0].faults[0].kind, "failed");
    assert.equal(results[0].picture, null);
    assert.equal(existsSync(picture), false);
    assert.ok(results[1].faults.some(fault => fault.what === "the page answered 500, not 200"));
    assert.ok(results[1].faults.some(fault => fault.kind === "font"));
    assert.deepEqual(results[2].faults, []);
    assert.equal(JSON.parse(await readFile(report, "utf8")).length, 3);

    // A page that should answer 404 may; one that should and doesn't is a fault.
    const lost = await shoot({ site: site.url, pages: [page("clean.html", { status: 404 })] });
    assert.deepEqual(lost[0].faults.map(fault => fault.what), ["the page answered 200, not 404"]);
  } finally { site.close(); }
});

test("in a picture of the whole page a pinned bar is at the end, not across the middle", async () => {
  const site = await fixtureSite();
  try {
    const [result] = await shoot({ site: site.url, sizes: [{ size: "390x844", mode: "light", picture: true }], pages: [page("clean.html", { name: "bar" })] });
    assert.deepEqual(result.faults, [], "and it is pinned again for the audit");
    const { data, info } = await sharp(result.picture!.replace("-pair", "-site")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (y: number) => data[(y * info.width + 380) * 3];
    assert.ok(info.height > 1200);
    assert.deepEqual([at(800), at(info.height - 50)], [255, 238]);
  } finally { site.close(); }
});

test("a sheet that is open in the prototype only is a fault, also without a picture", async () => {
  const site = await fixtureSite();
  const opens = (where: string) => async (tab: import("playwright").Page, side: string) => {
    if (side === where || where === "both") await tab.addInitScript(() => addEventListener("load", () => {
      const sheet = document.createElement("dialog");
      sheet.innerHTML = "<h2>Filter and order</h2><button>Done</button>";
      document.body.append(sheet);
      sheet.showModal();
    }));
  };
  try {
    const kinds = async (where: string) => (await shoot({ site: site.url, pages: [page("clean.html", { before: opens(where) })] }))[0].faults.filter(fault => fault.kind === "sheet").map(fault => fault.what);
    assert.deepEqual(await Promise.all(["prototype", "site", "both"].map(kinds)),
      [["the sheet of this state isn't open"], ["a sheet is open that the prototype doesn't have"], []]);
  } finally { site.close(); }
});

test("a fault the prototype has too is marked as such", async () => {
  // The site here is the prototype itself, whose phone bar shortens this name.
  const [result] = await shoot({ site: prototype.url, pages: [{ group: "test", name: "own", row: "t", site: "/#e=aa-omniscience-accuracy", proto: "e=aa-omniscience-accuracy" }] });
  assert.ok(result.faults.length);
  assert.ok(result.faults.every(fault => fault.approved));
  assert.match(lines.at(-1)!, /^1 views: 0 faults, and \d+ the prototype has too/);
});

test("the prototype against itself shows no difference, in its own font, light and dark", async () => {
  const results = await shoot({ pages: choosePages("ranking/critpt,frame/lost"), sizes: chooseSizes("390,1440") });
  assert.equal(results.length, 2 * 4 + 2); // both pages, and the menu on the phone
  for (const result of results) {
    assert.deepEqual(result.difference, { changed: 0, beyond: 0, where: [] }, `${result.page} ${result.size} ${result.mode}`);
    assert.ok(!result.faults.some(fault => /font|console|failed/.test(fault.kind)), JSON.stringify(result.faults));
    assert.ok(existsSync(result.picture!));
    assert.ok(!existsSync(result.picture!.replace("-pair", "-diff")));
  }
  const [light, dark] = ["light", "dark"].map(mode => readFile(join(folder, `1.4/ranking-critpt-1440-${mode}-site.png`)));
  assert.ok((await comparePictures(await light, await dark)).beyond > 10_000, "dark mode is really dark");
});

test("every page in the list opens in the prototype, and every state exists", async () => {
  const context = await browser.newContext();
  const tab = await context.newPage();
  for (const { group, name, proto, states = [] } of choosePages(undefined)) {
    await tab.goto("about:blank");
    await tab.goto(`${prototype.url}#${proto}`);
    assert.equal(await tab.locator("h1").innerText() === "There’s nothing here" || /not found/i.test(await tab.title()), name === "lost", `${group}/${name}`);
    for (const state of states) assert.ok(Object.hasOwn(STATES, state), state);
  }
  await context.close();
});

test("pictures: the same, moved by 2 px, moved by 3 px, another colour, another height", async () => {
  const draw = (left: number, color = "#d02020", height = 100) => sharp({ create: { width: 200, height, channels: 3, background: "#ffffff" } })
    .composite([{ input: { create: { width: 40, height: 20, channels: 3, background: color } }, left, top: 30 }]).png().toBuffer();
  const base = await draw(50);
  assert.deepEqual(await comparePictures(base, await draw(50)), { changed: 0, beyond: 0, where: [], image: null });
  const near = await comparePictures(base, await draw(52));
  assert.deepEqual([near.changed, near.beyond], [80, 0]);
  const far = await comparePictures(base, await draw(53));
  assert.ok(far.beyond > 0);
  assert.deepEqual([far.where[0].top, far.where[0].bottom], [30, 49]);
  const colour = await comparePictures(base, await draw(50, "#d04020"));
  assert.deepEqual(colour.where, [{ top: 30, bottom: 49, left: 50, right: 89 }]);
  const taller = await comparePictures(base, await draw(50, undefined, 110));
  assert.deepEqual([taller.beyond, taller.where], [2000, [{ top: 100, bottom: 109, left: 0, right: 199 }]]);
});

test("names, widths and modes: the plan's sizes by default, and a clear message for a wrong one", async () => {
  assert.equal(choosePages("frame, ranking/critpt").length, Object.keys(PAGES.frame.pages).length + 1);
  assert.throws(() => choosePages("ranking,rankings"), /No page called "rankings"/);
  assert.throws(() => choosePages(" "), /No page called/);
  const all = chooseSizes();
  assert.deepEqual([all.filter(size => size.picture).length, all.filter(size => !size.picture).length], [WIDTHS.length * 2, EDGES.length]);
  assert.deepEqual(chooseSizes("390, 390,844x390,500", "dark").map(size => size.size), ["390x844", "844x390", "500x900"]);
  assert.throws(() => chooseSizes("wide"), /not a width/);
  assert.throws(() => chooseSizes("390", "dim"), /light or dark/);
  await assert.rejects(shoot({ pages: choosePages("ranking"), state: "nope" }), /No state called "nope"/);
  await assert.rejects(shoot({ pages: choosePages("ranking"), sizes: chooseSizes("1440"), state: "menu" }), /Nothing to picture/);
});

test("a cold load counts the page, its scripts and its data, and no styles or fonts", async () => {
  const bodies: Record<string, [string, string]> = {
    "/": ["text/html", '<!doctype html><link rel="icon" href="data:,"><link rel="stylesheet" href="/a.css"><link rel="preload" as="script" href="/early.js"><script src="/late.js"></script>'],
    "/a.css": ["text/css", "p{color:red}"], "/early.js": ["text/javascript", "//2345678"], "/late.js": ["text/javascript", 'fetch("/data")'], "/data": ["application/json", "[1,2,3]"],
  };
  const site = await serve((request, response) => {
    if (request.url === "/moved") return response.writeHead(307, { Location: "/" }).end();
    const body = bodies[request.url!];
    if (!body) return response.writeHead(404).end();
    response.writeHead(200, { "Content-Type": body[0], "Content-Length": body[1].length }).end(body[1]);
  });
  try {
    const page = bodies["/"][1].length;
    assert.deepEqual(await weigh(browser, site.url), { page, js: 23, data: 7, total: page + 30 });
    await assert.rejects(weigh(browser, `${site.url}gone`), /can't be weighed/);
    await assert.rejects(weigh(browser, `${site.url}moved`), /it went on to/);
  } finally { site.close(); }
});

test("before the site has the font a copy stands in; afterwards the prototype gets the site's own", async () => {
  assert.equal(prototype.ownFont, false);
  const file = await readFile(join(fixtures, "hanken-grotesk-latin.woff2"));
  const site = await serve((request, response) => {
    if (request.url === "/") return response.writeHead(200, { "Content-Type": "text/html" }).end('<link rel="stylesheet" href="/_next/a.css?x=1&amp;y=2" data-precedence="next">');
    if (request.url === "/_next/a.css?x=1&y=2") return response.end('@font-face{font-family:Hanken Grotesk;font-weight:100 900;src:url(../media/h.woff2) format("woff2")}@font-face{font-family:Hanken Grotesk Fallback;src:local(Arial)}');
    if (request.url === "/media/h.woff2") return response.end(file);
    response.writeHead(404).end();
  });
  const own = await servePrototype(site.url);
  try {
    assert.equal(own.ownFont, true);
    const css = await (await fetch(`${own.url}font.css`)).text();
    assert.equal(css, '@font-face{font-family:"Hanken Grotesk";font-weight:100 900;src:url(font-0.woff2) format("woff2")}');
    assert.deepEqual(Buffer.from(await (await fetch(`${own.url}font-0.woff2`)).arrayBuffer()), file);
  } finally { own.close(); site.close(); }
});
