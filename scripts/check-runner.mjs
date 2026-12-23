// Tests whole runs of scripts/site.mjs, with real builds (a few minutes): node scripts/check-runner.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { PORT, runSite, URL_HERE } from "./site.mjs";

const pass = name => console.log(`ok - ${name}`);

/** True when nothing listens there: this script can take the port itself. */
const free = port => new Promise(resolve => {
  const server = createServer().once("error", () => resolve(false));
  server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
});
async function assertFree(ports) {
  for (const port of ports) assert.equal(await free(port), true, `port ${port} is free again`);
}
const portOf = env => Number(env.FIRESTORE_EMULATOR_HOST.split(":")[1]);
const cli = (...args) => {
  const result = spawnSync(process.execPath, ["scripts/site.mjs", ...args], { encoding: "utf8" });
  const emulator = Number(/emulator on 127\.0\.0\.1:(\d+)/.exec(result.stdout)?.[1]);
  return { ...result, ports: emulator ? [PORT, emulator] : [PORT] };
};
const save = () => fetch(`${URL_HERE}/api/suitability/categories`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: `Check ${Date.now()}` }) });

await assertFree([PORT]);

// The proof runs inside every start, so a run that reaches its command has passed it.
for (const mode of [[], ["--firestore"]]) {
  const label = mode[0] ?? "bundled data";
  const good = cli(...mode, "--run", "node --import tsx scripts/check-suitability-emulator.ts");
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /All \d+ emulator checks passed/);
  assert.doesNotMatch(good.stderr, /refused/);
  await assertFree(good.ports);
  pass(`${label}: saves proven, emulator checks pass, no refused connection, both ports free`);
}

const failing = cli("--run", "exit 7");
assert.equal(failing.status, 7, failing.stderr);
await assertFree(failing.ports);
pass("a failing command gives its exit code and frees both ports");

let ports;
await assert.rejects(runSite({ build: false, use: async ({ env }) => { ports = [PORT, portOf(env)]; throw new Error("halfway"); } }), /halfway/);
await assertFree(ports);
pass("a run that fails halfway frees both ports");

// Without the emulator's address the app would look for the real Firestore: the guard refuses, and the proof stops the run.
await assert.rejects(runSite({ build: false, appEnv: { FIRESTORE_EMULATOR_HOST: undefined }, use: async () => assert.fail("the run must stop at the proof") }), /not proven to reach the emulator/);
await assertFree([PORT]);
pass("an app started without the emulator's address stops the run");

await runSite({
  build: false,
  use: async ({ app, emulator, refusals }) => {
    const settings = readFileSync(`/proc/${app.child.pid}/environ`, "utf8").split("\0");
    for (const setting of ["DATA_SOURCE=local", "FIREBASE_PROJECT_ID=demo-ai-models", "FIREBASE_SERVICE_ACCOUNT_JSON=", "GOOGLE_APPLICATION_CREDENTIALS="])
      assert.ok(settings.includes(setting), `the running site has ${setting}`);
    process.kill(emulator.child.pid, "SIGKILL");
    await emulator.exit;
    const started = Date.now();
    assert.equal((await save()).status, 503, "a save with the emulator stopped");
    assert.deepEqual(await refusals(), [], "nothing tried to leave this machine");
    pass(`with the emulator stopped a save fails with 503 after ${Math.round((Date.now() - started) / 1000)} s, and nothing left this machine`);
    return 0;
  },
});

/** Starts the runner in the background and waits until the site serves. */
async function background(...args) {
  const runner = spawn(process.execPath, ["scripts/site.mjs", ...args], { stdio: ["ignore", "pipe", "inherit"] });
  let said = "";
  runner.stdout.on("data", data => { said += data; });
  while (!/The site runs on/.test(said)) { assert.equal(runner.exitCode, null, "the run started"); await sleep(200); }
  return { runner, ports: [PORT, Number(/emulator on 127\.0\.0\.1:(\d+)/.exec(said)[1])] };
}

const preview = await background();
const outside = Object.values(networkInterfaces()).flat().find(item => item.family === "IPv4" && !item.internal);
if (outside) assert.equal((await fetch(`http://${outside.address}:${PORT}/robots.txt`)).ok, true, "the preview answers on the network address");
const stopped = new Promise(resolve => preview.runner.once("exit", resolve));
preview.runner.kill("SIGINT");
assert.equal(await stopped, 130);
await assertFree(preview.ports);
pass("the preview answers on the network, and Ctrl-C frees both ports");

// Killed outright, the runner can't clean up; Linux stops what it started.
const killed = await background("--run", "exec sleep 600");
const second = cli("--run", "true");
assert.equal(second.status, 1);
assert.match(second.stderr, /Port 3180 is taken/);
pass("a second run stops at once and leaves the first alone");
assert.equal((await fetch(`${URL_HERE}/robots.txt`)).ok, true, "the first run still serves");
killed.runner.kill("SIGKILL");
await sleep(1500);
await assertFree(killed.ports);
pass("a runner that is killed leaves no server behind");

console.log("\nAll runner checks passed.");
process.exit(0);
