// What counts as "this machine", in one place: the runner, the connection guard, the seeder and the test browser use it.
const net = require("node:net");

/** True only for loopback addresses and the name "localhost". Any other name is refused without looking it up. */
function isLocalHost(host) {
  const name = String(host ?? "").trim().toLowerCase().replace(/^\[(.*)\]$/, "$1");
  if (name === "localhost") return true;
  const mapped = name.replace(/^::ffff:/, "");
  if (net.isIPv4(mapped)) return mapped.startsWith("127.");
  return name === "::1";
}

/** Throws unless these settings can only reach a Firestore emulator on this machine. */
function assertLocalEmulator(env) {
  const address = env.FIRESTORE_EMULATOR_HOST ?? "";
  const parts = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(address);
  if (!parts || !isLocalHost(parts[1])) {
    throw new Error(`Refused: FIRESTORE_EMULATOR_HOST is "${address}". It has to be an address on this machine, such as 127.0.0.1:8080.`);
  }
  const project = env.FIREBASE_PROJECT_ID ?? "";
  if (!/^demo-./.test(project)) {
    throw new Error(`Refused: FIREBASE_PROJECT_ID is "${project}". Only a project ID that starts with "demo-" is allowed, because no real project can have one.`);
  }
}

module.exports = { isLocalHost, assertLocalEmulator };
