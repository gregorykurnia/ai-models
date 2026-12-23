import assert from "node:assert/strict";
import { test } from "node:test";
import { SECTIONS, sectionOf } from "../src/lib/site-nav";

test("every section's own address belongs to it", () => {
  for (const section of SECTIONS) assert.equal(sectionOf(section.href), section);
});

test("pages inside a section mark it", () => {
  const at = (path: string) => sectionOf(path)?.key;
  assert.equal(at("/leaderboards/critpt"), "rankings");
  assert.equal(at("/models/claude-opus-5-6-max"), "rankings");
  assert.equal(at("/personality/warmth"), "personality");
  assert.equal(at("/saved/abc"), "saved");
  assert.equal(at("/saved/abc/edit"), "compare");
  assert.equal(at("/table/critpt"), "table");
  assert.equal(at("/workflows/sales-proposal"), "workflows");
});

test("an unknown address marks nothing, also one named like part of every object", () => {
  assert.equal(sectionOf(null), null);
  for (const path of ["/nowhere", "/constructor", "/__proto__", "/savedx", "/_not-found"]) assert.equal(sectionOf(path), null, path);
});
