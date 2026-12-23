// The runner's safety rules, without a build. `scripts/check-runner.mjs` tests whole runs.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { openBrowser } from "../scripts/browser.mjs";
import { assertLocalEmulator, isLocalHost } from "../scripts/local-host.cjs";
import { proveSaves, runSite, safeEnv } from "../scripts/site.mjs";

const guard = fileURLToPath(new URL("../scripts/local-only.cjs", import.meta.url));
const root = fileURLToPath(new URL("..", import.meta.url));
let folder: string;
let log: string;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "site-runner-test-"));
  log = join(folder, "connections.log");
  process.env.SITE_GUARD_LOG = log; // refusals made on purpose here must not fail a run around these tests
});
after(() => rm(folder, { recursive: true, force: true }));

/** A small local server; answers with its address and a function that closes it. */
async function serve(listener: RequestListener) {
  const server = createServer(listener);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { host, url: `http://${host}`, close: () => { server.closeAllConnections(); server.close(); } };
}

const run = (args: string[], env: Record<string, string | undefined>) => new Promise<{ code: number; output: string }>(resolve => {
  execFile(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, timeout: 60_000 }, (error, stdout, stderr) =>
    resolve({ code: error ? Number(error.code ?? 1) : 0, output: stdout + stderr }));
});

test("only loopback addresses and localhost count as this machine", () => {
  for (const host of ["127.0.0.1", "127.8.9.1", "localhost", "LOCALHOST", "::1", "[::1]", "::ffff:127.0.0.1"]) assert.equal(isLocalHost(host), true, host);
  for (const host of ["example.com", "127.0.0.1.example.com", "localhost.example.com", "10.0.0.5", "169.254.169.254", "0.0.0.0", "::ffff:10.0.0.5", "2001:db8::1", "", undefined, null])
    assert.equal(isLocalHost(host), false, String(host));
});

test("a remote emulator address and a real project ID are refused", () => {
  const good = { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080", FIREBASE_PROJECT_ID: "demo-ai-models" };
  assert.doesNotThrow(() => assertLocalEmulator(good));
  assert.doesNotThrow(() => assertLocalEmulator({ ...good, FIRESTORE_EMULATOR_HOST: "[::1]:8080" }));
  for (const address of [undefined, "", "127.0.0.1", "firestore.googleapis.com:443", "10.0.0.5:8080", "127.0.0.1.example.com:80", "127.0.0.1:80@example.com:80"])
    assert.throws(() => assertLocalEmulator({ ...good, FIRESTORE_EMULATOR_HOST: address }), /FIRESTORE_EMULATOR_HOST/, String(address));
  for (const project of [undefined, "", "demo-", "ai-models-72d27", "my-demo-project", "Demo-x"])
    assert.throws(() => assertLocalEmulator({ ...good, FIREBASE_PROJECT_ID: project }), /FIREBASE_PROJECT_ID/, String(project));
});

test("the runner refuses both before it starts anything", async () => {
  const use = async () => assert.fail("the site must not start");
  await assert.rejects(runSite({ env: { FIRESTORE_EMULATOR_HOST: "firestore.googleapis.com:443" }, use }), /Refused: FIRESTORE_EMULATOR_HOST/);
  await assert.rejects(runSite({ env: { FIREBASE_PROJECT_ID: "ai-models-72d27" }, use }), /Refused: FIREBASE_PROJECT_ID/);
});

for (const seeder of ["seed-ranks", "seed-saved"]) test(`${seeder} refuses both before any write`, async () => {
  let requests = 0;
  const server = await serve((_request, response) => { requests += 1; response.end(); });
  try {
    const seed = ["--import", "tsx", `scripts/${seeder}.ts`];
    const safe = { BASE_URL: `http://${server.host}`, FIREBASE_SERVICE_ACCOUNT_JSON: "", GOOGLE_APPLICATION_CREDENTIALS: "" };
    const project = await run(seed, { ...safe, FIRESTORE_EMULATOR_HOST: server.host, FIREBASE_PROJECT_ID: "ai-models-72d27" });
    assert.notEqual(project.code, 0);
    assert.match(project.output, /Refused: FIREBASE_PROJECT_ID/);
    const remote = await run(seed, { ...safe, FIRESTORE_EMULATOR_HOST: "example.com:80", FIREBASE_PROJECT_ID: "demo-ai-models" });
    assert.notEqual(remote.code, 0);
    assert.match(remote.output, /Refused: FIRESTORE_EMULATOR_HOST/);
    assert.equal(requests, 0, "nothing reached the server");
  } finally { server.close(); }
});

test("the site's settings leave no way to a real project", () => {
  const env: Record<string, string | undefined> = safeEnv({ emulatorPort: 4000, log });
  assert.equal(env.FIREBASE_SERVICE_ACCOUNT_JSON, "");
  assert.equal(env.GOOGLE_APPLICATION_CREDENTIALS, "");
  assert.equal(env.DATA_SOURCE, "local");
  assert.equal(safeEnv({ firestore: true, emulatorPort: 4000, log }).DATA_SOURCE, "firestore");
  assert.doesNotThrow(() => assertLocalEmulator(env));
});

test("the guard refuses every way out and lets this machine through", async () => {
  const server = await serve((_request, response) => response.end("here"));
  const probe = `
    import { exec, execFileSync, execSync, fork, spawn, spawnSync } from "node:child_process";
    import http2 from "node:http2"; import https from "node:https"; import net from "node:net"; import tls from "node:tls";
    const code = error => error?.cause?.code ?? error?.code ?? String(error);
    const event = emitter => new Promise(resolve => { emitter.on("error", error => resolve(code(error))); emitter.on("connect", () => resolve("connected")); });
    const attempt = action => { try { action(); return "ran"; } catch (error) { return code(error); } };
    const inChild = "fetch('http://example.com').then(() => console.log('connected'), error => console.log(error.cause?.code))";
    const child = spawn(process.execPath, ["-e", inChild], { env: { PATH: process.env.PATH } });
    let said = ""; child.stdout.on("data", data => { said += data; });
    const result = {
      fetch: await fetch("https://example.com").then(() => "connected", code),
      https: await event(https.get("https://example.com")),
      http2: await event(http2.connect("https://example.com")),
      net: await event(net.connect(80, "example.com")),
      address: await event(net.connect({ port: 80, host: "93.184.215.14" })),
      tls: await event(tls.connect(443, "example.com")),
      child: await new Promise(resolve => child.on("close", () => resolve(said.trim()))),
      childSync: spawnSync(process.execPath, ["-e", inChild], { env: {} }).stdout.toString().trim(),
      spawn: attempt(() => spawn("curl", ["http://example.com"])),
      exec: attempt(() => exec("curl http://example.com")),
      execSync: attempt(() => execSync("curl http://example.com")),
      execFileSync: attempt(() => execFileSync("curl", ["http://example.com"])),
      local: await fetch("${server.url}").then(response => response.text(), code),
      localName: await fetch("${server.url.replace("127.0.0.1", "localhost")}").then(response => response.text(), code),
    };
    console.log(JSON.stringify(result)); process.exit(0);`;
  try {
    const { output } = await run(["--input-type=module", "-e", probe], { NODE_OPTIONS: `--require ${JSON.stringify(guard)}` });
    const line = output.split("\n").find(text => text.startsWith("{"));
    assert.ok(line, output);
    const { local, localName, ...outside } = JSON.parse(line) as Record<string, string>;
    assert.equal(local, "here");
    assert.equal(localName, "here");
    for (const [way, result] of Object.entries(outside)) assert.equal(result, "ERR_LEFT_MACHINE", way);
    const refused = (await readFile(log, "utf8")).split("\n").filter(text => text.startsWith("refused "));
    assert.equal(refused.length, Object.keys(outside).length, "each refusal is logged once");
  } finally { server.close(); }
});

test("the test browser blocks and reports other machines, also after a redirect", async () => {
  const server = await serve((request, response) => {
    if (request.url === "/away") { response.writeHead(302, { Location: "http://example.com/redirected" }).end(); return; }
    response.writeHead(200, { "Content-Type": "text/html" }).end(`<title>here</title><img src="https://example.com/picture.png"><script>new WebSocket("wss://example.com/socket")</script>`);
  });
  const { browser, blocked } = await openBrowser();
  try {
    const page = await browser.newPage();
    await page.goto(server.url);
    assert.equal(await page.title(), "here");
    await assert.rejects(page.goto("http://example.com/direct"));
    await assert.rejects(page.goto(`${server.url}/away`));
    for (const address of ["https://example.com/picture.png", "wss://example.com/socket", "http://example.com/direct", "http://example.com/redirected"])
      assert.ok(blocked.includes(address), `${address} is reported`);
    assert.ok(blocked.every(address => address.includes("example.com")), "nothing on this machine is reported");
  } finally { await browser.close(); server.close(); }
});

test("the proof fails when a save lands anywhere but the emulator, or doesn't land", async () => {
  const emulator = await serve((_request, response) => response.writeHead(404).end(JSON.stringify({ error: { status: "NOT_FOUND" } })));
  const elsewhere = await serve((_request, response) => response.writeHead(201).end(JSON.stringify({ id: "saved-elsewhere" })));
  const broken = await serve((_request, response) => response.writeHead(503).end(JSON.stringify({ error: "down" })));
  const silent = await serve(() => {});
  try {
    await assert.rejects(proveSaves(elsewhere.url, emulator.host), /the emulator doesn't have it/);
    await assert.rejects(proveSaves(broken.url, emulator.host), /answered 503/);
    await assert.rejects(proveSaves(silent.url, emulator.host, 0.3), /no answer/);
    await assert.rejects(proveSaves(elsewhere.url, "example.com:80"), /Refused/);
  } finally { for (const server of [emulator, elsewhere, broken, silent]) server.close(); }
});
