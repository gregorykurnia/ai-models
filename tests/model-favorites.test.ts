import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { FAVORITES_STORAGE_KEY as KEY, readModelFavorites, setModelFavorite, subscribeToModelFavorites } from "../src/lib/model-favorites";

let kept: Map<string, string>, failing: "read" | "write" | undefined, writes: number;
const record = (...identities: unknown[]) => JSON.stringify({ version: 1, identities });

beforeEach(() => {
  kept = new Map(); failing = undefined; writes = 0;
  (globalThis as { window?: unknown }).window = Object.assign(new EventTarget(), { localStorage: {
    getItem(key: string) { if (failing === "read") throw new Error("blocked"); return kept.get(key) ?? null; },
    setItem(key: string, value: string) { writes += 1; if (failing === "write") throw new Error("full"); kept.set(key, value); },
  } });
});
afterEach(() => { delete (globalThis as { window?: unknown }).window; });

test("no record, a blank one and an empty list are empty, and take a first star", () => {
  for (const raw of [undefined, "", record()]) {
    if (raw === undefined) kept.delete(KEY); else kept.set(KEY, raw);
    assert.deepEqual(readModelFavorites(), []);
    assert.equal(setModelFavorite("a", true), "saved");
    assert.equal(kept.get(KEY), record("a"));
  }
});

test("a damaged record is unreadable, and adding or removing never writes", () => {
  for (const raw of ["{", " ", "null", "[]", "7", "{}", '{"version":1}', '{"version":1,"identities":"a"}', '{"version":2,"identities":["a"]}', record("a", null), record("a", "")]) {
    kept.set(KEY, raw);
    assert.equal(readModelFavorites(), null, raw);
    assert.equal(setModelFavorite("b", true), "unreadable", raw);
    assert.equal(setModelFavorite("a", false), "unreadable", raw);
    assert.equal(kept.get(KEY), raw);
  }
  assert.equal(writes, 0);
});

test("a read that throws writes nothing, and a retry keeps the old stars and adds the new one once", () => {
  kept.set(KEY, record("a", "b"));
  failing = "read";
  assert.equal(setModelFavorite("c", true), "unreadable");
  assert.equal(writes, 0);
  failing = undefined;
  assert.equal(setModelFavorite("c", true), "saved");
  assert.equal(setModelFavorite("c", true), "saved");
  assert.deepEqual(readModelFavorites(), ["a", "b", "c"]);
});

test("a write that throws says so, tells no listener and keeps the old record", () => {
  kept.set(KEY, record("a"));
  let told = 0;
  const stop = subscribeToModelFavorites(() => { told += 1; });
  failing = "write";
  assert.equal(setModelFavorite("b", true), "unsaved");
  assert.deepEqual([told, kept.get(KEY)], [0, record("a")]);
  failing = undefined;
  assert.equal(setModelFavorite("b", true), "saved");
  assert.equal(told, 1);
  stop();
});

test("each change builds on what is stored now, and a repeated star is kept once", () => {
  kept.set(KEY, record("a", "a", "b"));
  assert.deepEqual(readModelFavorites(), ["a", "b"]);
  setModelFavorite("c", true);
  kept.set(KEY, record("a", "b", "c", "from another tab"));
  setModelFavorite("a", false);
  assert.deepEqual(readModelFavorites(), ["b", "c", "from another tab"]);
});
