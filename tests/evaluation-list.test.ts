// The shared read of the evaluation list, with Firestore and Next's cache replaced: no emulator, no network.
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import "next/dist/server/node-environment.js";

const saved = { ...process.env };
Object.assign(process.env, { DATA_SOURCE: "firestore", FIRESTORE_EMULATOR_HOST: "127.0.0.1:9", FIREBASE_PROJECT_ID: "demo-ai-models", FIREBASE_SERVICE_ACCOUNT_JSON: "" });
const { Query } = await import("firebase-admin/firestore");
const { getEvaluations } = await import("../src/lib/data");

const kept = new Map<string, { value: unknown; isStale: boolean }>();
Object.assign(globalThis, { __incrementalCache: {
  generateSimpleCacheKey: async (key: string) => key,
  get: async (key: string) => kept.get(key) ?? null,
  set: async (key: string, value: unknown) => { kept.set(key, { value, isStale: false }); },
} });
const real = Query.prototype.get;
let reads = 0, answer: () => Promise<unknown[]>;
const evaluation = (id: string, published: string | null = `${id}-1`) => ({ id, slug: id, display_name: id, published_snapshot_id: published });
const fail = (code: number) => async () => { throw Object.assign(new Error("down"), { code }); };
const has = async (id: string) => (await getEvaluations()).some(e => e.id === id);

beforeEach(() => {
  kept.clear();
  reads = 0;
  answer = async () => [evaluation("fresh"), evaluation("retired", null)];
  mock.method(console, "log", () => {});
  mock.method(console, "warn", () => {});
  Query.prototype.get = async function () {
    reads += 1;
    return { docs: (await answer()).map(data => ({ data: () => data })) } as never;
  };
});
afterEach(() => { Query.prototype.get = real; mock.restoreAll(); });
process.once("exit", () => { process.env = saved; });

test("pages that ask at once share one read, later ones use the kept list, and a retired evaluation is left out", async () => {
  const lists = await Promise.all(Array.from({ length: 30 }, () => getEvaluations()));
  assert.equal(reads, 1);
  assert.ok(lists.every(list => list.some(e => e.id === "fresh") && !list.some(e => e.id === "retired")));
  assert.ok(await has("fresh"));
  assert.equal(reads, 1);
  for (const entry of kept.values()) entry.isStale = true;
  answer = async () => [evaluation("newer")];
  assert.ok(await has("newer"));
  assert.equal(reads, 2);
});

test("a retired Briefcase component stays retired after expiry, even with a bundled copy", async () => {
  const id = "aa-briefcase-rubric-score";
  assert.ok(await has(id)); // no remote document yet
  for (const entry of kept.values()) entry.isStale = true;
  answer = async () => [{ id }, evaluation("fresh")]; // retirement deletes the snapshot pointer
  assert.equal(await has(id), false);
  assert.equal(await has(id), false);
  assert.ok(await has("fresh"));
  assert.equal(reads, 2);
});

test("while Firestore can't answer the bundled list is served, and it isn't kept", async () => {
  for (const code of [4, 8, 14]) {
    answer = fail(code);
    assert.ok(await has("intelligence-index"), String(code));
    await assert.rejects(getEvaluations({ allowFallback: false }), { code });
  }
  assert.equal(kept.size, 0);
  answer = async () => [evaluation("back")];
  assert.ok(await has("back"));
  assert.ok(!await has("intelligence-index"));
});

test("callers share a failed read but keep their own fallback policy on a timeout", async () => {
  answer = fail(4);
  const [bundled] = await Promise.all([
    has("intelligence-index"),
    assert.rejects(getEvaluations({ allowFallback: false }), { code: 4 }),
  ]);
  assert.ok(bundled);
  assert.equal(reads, 1);
  answer = async () => [evaluation("back")];
  assert.ok(await has("back"));
  assert.equal(reads, 2);
});

test("any other failure is not hidden, and the next page reads again", async () => {
  answer = fail(7);
  await assert.rejects(getEvaluations(), { code: 7 });
  answer = async () => [evaluation("fresh")];
  assert.ok(await has("fresh"));
});
