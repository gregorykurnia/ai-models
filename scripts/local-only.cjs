// Preloaded into the running site (NODE_OPTIONS=--require). It refuses and logs every connection that leaves this
// machine. tls, https, http2 and fetch all open their sockets through net.Socket, so that is the one place to stand.
// Node child processes get this same guard; any other program is refused, because its connections can't be watched.
const childProcess = require("node:child_process");
const fs = require("node:fs");
const { syncBuiltinESMExports } = require("node:module");
const net = require("node:net");
const path = require("node:path");
const { isLocalHost } = require("./local-host.cjs");

const INSTALLED = Symbol.for("ai-models.local-only");

function record(kind, detail) {
  const line = `${kind} ${process.pid} ${detail}\n`;
  if (kind === "refused") process.stderr.write(`[local-only] ${line}`);
  if (process.env.SITE_GUARD_LOG) fs.appendFileSync(process.env.SITE_GUARD_LOG, line);
}

function refusal(detail) {
  record("refused", detail);
  return Object.assign(new Error(`Refused by local-only.cjs: ${detail} leaves this machine`), { code: "ERR_LEFT_MACHINE" });
}

function install() {
  if (globalThis[INSTALLED]) return;
  globalThis[INSTALLED] = true;

  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    // net.connect() hands over its arguments already normalized, as one array.
    const [first, second] = Array.isArray(args[0]) ? args[0] : args;
    const options = first !== null && typeof first === "object" ? first
      : typeof first === "string" && !/^\d+$/.test(first) ? { path: first }
      : { port: first, host: typeof second === "string" ? second : undefined };
    if (options.path || isLocalHost(options.host || "localhost")) return connect.apply(this, args);
    const error = refusal(`${options.host}:${options.port}`);
    // Fail the way an unreachable address does: a moment later, once the caller is listening for "error".
    this.connecting = true;
    process.nextTick(() => this.destroy(error));
    return this;
  };

  const preload = `--require ${JSON.stringify(__filename)}`;
  const isNode = file => file === process.execPath || path.basename(String(file)) === "node";
  const withGuard = env => ({
    ...env,
    NODE_OPTIONS: env.NODE_OPTIONS?.includes(__filename) ? env.NODE_OPTIONS : [env.NODE_OPTIONS, preload].filter(Boolean).join(" "),
    ...(process.env.SITE_GUARD_LOG && { SITE_GUARD_LOG: process.env.SITE_GUARD_LOG }),
  });

  const spawn = childProcess.ChildProcess.prototype.spawn;
  childProcess.ChildProcess.prototype.spawn = function (options) {
    if (!isNode(options.file)) throw refusal(`the program ${[options.file, ...(options.args ?? []).slice(1)].join(" ").slice(0, 200)}`);
    const env = options.envPairs ? Object.fromEntries(options.envPairs.map(pair => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)])) : process.env;
    options.envPairs = Object.entries(withGuard(env)).map(([key, value]) => `${key}=${value}`);
    return spawn.call(this, options);
  };
  for (const name of ["spawnSync", "execFileSync"]) {
    const original = childProcess[name];
    childProcess[name] = (file, args, options) => {
      const list = Array.isArray(args) ? args : [];
      const settings = (Array.isArray(args) ? options : args ?? options) ?? {};
      if (!isNode(file) || settings.shell) throw refusal(`the program ${[file, ...list].join(" ").slice(0, 200)}`);
      return original(file, list, { ...settings, env: withGuard(settings.env ?? process.env) });
    };
  }
  childProcess.execSync = command => { throw refusal(`the program ${String(command).slice(0, 200)}`); };
  syncBuiltinESMExports();

  // The runner waits for this line: it proves the guard is inside the process that serves the site.
  record("guarded", "connections that leave this machine are refused");
}

install();
