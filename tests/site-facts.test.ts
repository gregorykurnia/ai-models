import assert from "node:assert/strict";
import { test } from "node:test";
import { readFacts } from "../src/lib/site-facts";

const day = (captured_at: string) => ({ captured_at }), by = (provider: string, model = "Sol") => ({ provider, model });

test("counts each company once and takes the newest capture", async () => {
  assert.deepEqual(await readFacts(async () => ({ evaluations: [day("2026-12-22"), day("2027-01-03"), day("2026-12-30")], rows: [by("OpenAI"), by("Google"), by("OpenAI")] })),
    { models: 3, companies: 2, evaluations: 3, captured: "2027-01-03" });
});

test("a blank model name counts neither as a model nor for its company", async () => {
  const facts = await readFacts(async () => ({ evaluations: [day("2026-12-22")], rows: [by("OpenAI"), by("OpenAI", ""), by("Google", "  ")] }));
  assert.deepEqual([facts?.models, facts?.companies], [1, 1]);
  assert.equal(await readFacts(async () => ({ evaluations: [day("2026-12-22")], rows: [by("OpenAI", " ")] })), null);
});

test("no data, or data that can't be read, gives no counts instead of an error or zeros", async context => {
  const logged = context.mock.method(console, "error", () => {});
  assert.equal(await readFacts(async () => ({ evaluations: [], rows: [] })), null);
  assert.equal(await readFacts(async () => ({ evaluations: [day("2026-12-22")], rows: [] })), null);
  assert.equal(logged.mock.callCount(), 0);
  assert.equal(await readFacts(async () => { throw new Error("down"); }), null);
  assert.equal(logged.mock.callCount(), 1);
});
