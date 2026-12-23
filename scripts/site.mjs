// The only way to run the site while the redesign is built. Everything it starts can reach this machine only.
//   npm run preview                          build and serve, also for a phone on the same network (Ctrl-C stops it),
//                                            with the sample comparisons of scripts/seed-saved.ts
//   npm run site -- --run "<command>"        build and serve, run the command, stop everything, exit with its code
//   add --firestore to either                the pages read a seeded Firestore emulator instead of the bundled data
// The command gets BASE_URL, FIRESTORE_EMULATOR_HOST and the other safe settings below. Port 3180, one run at a time.
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, open, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import localHost from "./local-host.cjs";

export const PORT = 3180;
export const URL_HERE = `http://127.0.0.1:${PORT}`;
const PROJECT = "demo-ai-models";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const GUARD = fileURLToPath(new URL("./local-only.cjs", import.meta.url));
const CLOCK = fileURLToPath(new URL("./clock.cjs", import.meta.url));
const NEXT = join(ROOT, "node_modules/next/dist/bin/next");

/** What the site and the command run with. Set in the process, these win over `.env.local`, also when empty. */
export function safeEnv({ firestore = false, emulatorPort, log }) {
  return {
    ...process.env,
    DATA_SOURCE: firestore ? "firestore" : "local",
    FIRESTORE_EMULATOR_HOST: `127.0.0.1:${emulatorPort}`,
    FIREBASE_PROJECT_ID: PROJECT,
    GOOGLE_CLOUD_PROJECT: PROJECT,
    GCLOUD_PROJECT: PROJECT,
    FIREBASE_SERVICE_ACCOUNT_JSON: "",
    GOOGLE_APPLICATION_CREDENTIALS: "",
    METADATA_SERVER_DETECTION: "none", // Google's library otherwise asks the network for a login
    VERCEL_PROJECT_PRODUCTION_URL: URL_HERE, // the text copies and the sitemap otherwise link to the live site
    NEXT_TELEMETRY_DISABLED: "1",
    BASE_URL: URL_HERE,
    SITE_GUARD_LOG: log,
  };
}

// ---- Processes: each one leads its own group, so stopping it also stops what it started, and nothing else.

const running = new Set();
let quitting = 0; // the number of the signal that asked to stop (Ctrl-C is 2): nothing new starts after it
// If the runner itself is killed outright, Linux then stops these too, so no run leaves the port taken.
const dieWithRunner = spawnSync("setpriv", ["--pdeathsig", "KILL", "true"]).status === 0 ? ["setpriv", "--pdeathsig", "KILL", "--"] : [];

function signalGroup(child, signal) {
  try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== "ESRCH") throw error; }
}

/** Starts a program. `log` is a file for its output; without one it writes to this terminal. */
async function start(name, args, { env, log }) {
  const file = log ? await open(log, "a") : null;
  if (quitting) { await file?.close(); throw new Error("Stopped."); }
  const [program, ...rest] = [...dieWithRunner, ...args];
  const child = spawn(program, rest, { cwd: ROOT, env, detached: true, stdio: ["ignore", file?.fd ?? "inherit", file?.fd ?? "inherit"] });
  const task = { name, child, log, ended: null };
  running.add(task);
  task.exit = new Promise(resolve => {
    child.once("error", error => resolve({ code: 1, reason: error.message }));
    child.once("exit", (code, signal) => resolve({ code: code ?? 1, reason: signal ? `stopped by ${signal}` : `exit code ${code}` }));
  }).then(async result => {
    task.ended = result;
    running.delete(task);
    if (child.pid) signalGroup(child, "SIGKILL"); // whatever it left behind
    await file?.close();
    return result;
  });
  return task;
}

async function stop(task) {
  if (task.ended) return;
  signalGroup(task.child, "SIGTERM");
  if (await Promise.race([task.exit, sleep(8000, "slow", { ref: false })]) === "slow") signalGroup(task.child, "SIGKILL");
  await task.exit;
}

export async function stopAll() {
  await Promise.all([...running].map(stop));
}

async function failure(task, what) {
  const tail = task.log ? (await readFile(task.log, "utf8")).trim().split("\n").slice(-25).join("\n") : "";
  return new Error(`${what} (${task.ended?.reason ?? "still running"})${tail ? `\n${tail}` : ""}`);
}

/** Waits until `ready` answers true; throws when the program ends first or takes too long. */
async function until(task, ready, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(150)) {
    if (task.ended) break;
    if (await ready().catch(() => false)) return;
  }
  throw await failure(task, `${task.name} did not start`);
}

// ---- Ports

function listen(port, host) {
  return new Promise((resolve, reject) => {
    const server = createServer(socket => socket.destroy());
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}
const close = server => new Promise(resolve => server.close(resolve));

async function freePort() {
  const server = await listen(0, "127.0.0.1");
  const { port } = server.address();
  await close(server);
  return port;
}

/** Holds the site's port during the build, so a second run stops at once instead of mixing two builds. */
async function holdPort() {
  try { return await listen(PORT, "0.0.0.0"); }
  catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    throw new Error(`Port ${PORT} is taken, by another run of this script or another program. Nothing was started or stopped.`);
  }
}

// ---- The emulator

// Pinned: 1.23 needs Java 25. firebase-tools 15.40.0 is the release that downloads 1.22.0.
const EMULATOR = join(process.env.FIREBASE_EMULATORS_PATH || join(homedir(), ".cache/firebase/emulators"), "cloud-firestore-emulator-v1.22.0.jar");
const EMULATOR_SETUP = ["npx", "--yes", "firebase-tools@15.40.0", "setup:emulators:firestore"];

export async function startEmulator(env, port, folder) {
  if (!existsSync(EMULATOR)) {
    console.log("Downloading the Firestore emulator…");
    const setup = await start("The emulator download", EMULATOR_SETUP, { env, log: join(folder, "download.log") });
    if ((await setup.exit).code !== 0 || !existsSync(EMULATOR)) throw await failure(setup, "The Firestore emulator could not be downloaded");
  }
  const emulator = await start("The Firestore emulator",
    ["java", "-jar", EMULATOR, "--host", "127.0.0.1", "--port", String(port), "--rules", join(ROOT, "firestore.rules")],
    { env, log: join(folder, "emulator.log") });
  await until(emulator, async () => (await fetch(`http://127.0.0.1:${port}/`)).ok, 60);
  return emulator;
}

/** Proves where saves go: a category made through the site has to turn up in the emulator itself. */
export async function proveSaves(site, emulatorHost, seconds = 30) {
  localHost.assertLocalEmulator({ FIRESTORE_EMULATOR_HOST: emulatorHost, FIREBASE_PROJECT_ID: PROJECT });
  const name = `Runner proof ${randomUUID()}`;
  const failed = why => new Error(`Saves are not proven to reach the emulator: ${why}. The site was stopped.`);
  const signal = AbortSignal.timeout(seconds * 1000);
  let response, body;
  try {
    response = await fetch(`${site}/api/suitability/categories`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }), signal });
    body = await response.json();
  } catch (error) { throw failed(error.name === "TimeoutError" ? `the save had no answer in ${seconds} seconds` : error.message); }
  if (response.status !== 201) throw failed(`the save answered ${response.status} (${body?.error})`);

  const documents = `http://${emulatorHost}/v1/projects/${PROJECT}/databases/(default)/documents/sharedSuitabilityCategories/${body.id}`;
  const owner = { headers: { Authorization: "Bearer owner" }, signal };
  const found = await (await fetch(documents, owner)).json();
  if (found.fields?.name?.stringValue !== name) throw failed(`the site saved "${name}", and the emulator doesn't have it`);

  const removed = await fetch(`${site}/api/suitability/categories/${body.id}`, { method: "DELETE", signal });
  // The site keeps a deleted category as a hidden record; take that out too, so runs start empty.
  const erased = await fetch(documents, { ...owner, method: "DELETE" });
  if (!removed.ok || !erased.ok) throw failed(`the test category could not be deleted (${removed.status}, ${erased.status})`);
}

// ---- One run

/**
 * Builds and serves the site, calls `use`, then stops everything, also after a failure.
 * `env` changes the settings for everything, `appEnv` only for the served site; the checks use them to break a run.
 * @param {{ firestore?: boolean, lan?: boolean, build?: boolean, env?: Record<string, string | undefined>, appEnv?: Record<string, string | undefined>,
 *   use: (site: { env: Record<string, string | undefined>, app: any, emulator: any, refusals: () => Promise<string[]> }) => Promise<number> }} options
 */
export async function runSite({ firestore = false, lan = false, build = true, env: overrides = {}, appEnv = {}, use }) {
  const folder = await mkdtemp(join(tmpdir(), "ai-models-site-"));
  const log = join(folder, "connections.log");
  const connections = async kind => (await readFile(log, "utf8").catch(() => "")).split("\n").filter(line => line.startsWith(`${kind} `));
  const refusals = () => connections("refused");
  let port, clean = false;
  try {
    const emulatorPort = await freePort();
    const env = { ...safeEnv({ firestore, emulatorPort, log }), SITE_CLOCK: join(folder, "clock"), ...overrides };
    localHost.assertLocalEmulator(env);
    port = await holdPort();

    const emulator = await startEmulator(env, emulatorPort, folder);
    if (firestore) {
      const seed = await start("The seeding", [process.execPath, "--import", "tsx", "scripts/seed-ranks.ts"], { env, log: join(folder, "seed.log") });
      if ((await seed.exit).code !== 0) throw await failure(seed, "The emulator could not be seeded");
    }
    if (build) {
      console.log("Building the site…");
      await rm(join(ROOT, ".next/cache/fetch-cache"), { recursive: true, force: true }); // reads from an earlier emulator
      const built = await start("The build", [process.execPath, NEXT, "build"], { env, log: join(folder, "build.log") });
      if ((await built.exit).code !== 0) throw await failure(built, "The build failed");
    }

    await close(port);
    port = undefined;
    const guarded = [env.NODE_OPTIONS, ...[GUARD, CLOCK].map(file => `--require ${JSON.stringify(file)}`)].filter(Boolean).join(" ");
    const app = await start("The site", [process.execPath, NEXT, "start", "-H", lan ? "0.0.0.0" : "127.0.0.1", "-p", String(PORT)],
      { env: { ...env, NODE_OPTIONS: guarded, ...appEnv }, log: join(folder, "site.log") });
    await until(app, async () => (await connections("guarded")).some(line => line.startsWith(`guarded ${app.child.pid} `)) && (await fetch(`${URL_HERE}/robots.txt`)).ok, 60);
    await proveSaves(URL_HERE, env.FIRESTORE_EMULATOR_HOST);
    console.log(`The site runs on ${URL_HERE}, pages from ${firestore ? "the emulator" : "the bundled data"}, saves in the emulator on ${env.FIRESTORE_EMULATOR_HOST}.`);

    const code = await Promise.race([
      use({ env, app, emulator, refusals }),
      app.exit.then(async () => { throw await failure(app, "The site stopped by itself"); }),
    ]);
    const refused = await refusals();
    if (refused.length) console.error(`${refused.length} connections to other machines were refused:\n${[...new Set(refused)].slice(0, 20).join("\n")}`);
    clean = code === 0 && !refused.length;
    return code || (refused.length ? 1 : 0);
  } finally {
    if (port) await close(port);
    await stopAll();
    if (clean || quitting || !(await readdir(folder)).length) await rm(folder, { recursive: true, force: true });
    else console.error(`Logs: ${folder}`);
  }
}

/** Runs a shell command against the site. */
export async function runCommand(command, env) {
  return (await (await start("The command", ["sh", "-c", command], { env })).exit).code;
}

// ---- Command line

async function main(args) {
  let firestore = false, command;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--firestore") firestore = true;
    else if (args[index] === "--run" && args[index + 1]?.trim()) command = args[index += 1];
    else throw new Error(`Unknown or incomplete option "${args[index]}". Use --firestore and --run "<command>".`);
  }
  for (const [signal, number] of [["SIGINT", 2], ["SIGTERM", 15], ["SIGHUP", 1]]) {
    process.on(signal, () => { quitting = number; void stopAll(); }); // the run then ends below, after its own clean-up
  }
  return runSite({
    firestore, lan: !command,
    use: async ({ env, app }) => {
      if (command) return runCommand(command, env);
      const samples = await start("The sample comparisons", [process.execPath, "--import", "tsx", "scripts/seed-saved.ts"], { env });
      if ((await samples.exit).code !== 0) throw await failure(samples, "The sample comparisons could not be saved");
      const addresses = Object.values(networkInterfaces()).flat().filter(item => item.family === "IPv4" && !item.internal);
      console.log(["On your phone, same network:", ...addresses.map(item => `  http://${item.address}:${PORT}`), "Ctrl-C stops it."].join("\n"));
      return (await app.exit).code;
    },
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2)).then(code => process.exit(quitting ? 128 + quitting : code), error => {
    if (!quitting) console.error(error.message);
    process.exit(quitting ? 128 + quitting : 1);
  });
}
