import assert from "node:assert/strict";
import { test } from "node:test";
import { ComparisonConflictError, NoAnswerError } from "../src/lib/comparison-api";
import type { Choice, ModelChoice } from "../src/lib/compare";
import { draftOf, withModels } from "../src/lib/comparison-draft";
import { bestFirst, carryChange, choicesWith, deleteSentence, modelsWith, noteOf, newSession, savedSentence, stripsOf, withLateCategory, type Note, type Session } from "../src/lib/comparison-edit";
import type { OpenComparison, SaveResult } from "../src/lib/comparison-flows";
import { findOrCreateCategory } from "../src/lib/saved-categories";
import { isSavedId } from "../src/lib/saved-id";
import type { SuitabilityCategory } from "../src/lib/suitability-storage";
import { recording } from "./comparison-helpers";

const { backup } = recording("pick");
const open = (pick: string | null, updated_at = backup.task.updated_at): OpenComparison =>
  ({ comparison: { ...backup, task: { ...backup.task, implementor_model_id: pick, updated_at } }, place: "shared", shared: updated_at, inBrowser: null });
const session = (given: OpenComparison): Session => ({ ...newSession(), draft: draftOf(given.comparison), order: bestFirst, given });

test("an evaluation the site no longer has keeps its name and count, without a link", () => {
  const [first, ...rest] = backup.evaluations;
  const today: Choice[] = rest.map(e => ({ id: e.id, name: e.display_name, href: "/x", count: 1 }));
  const gone = choicesWith(today, backup).find(c => c.id === first.id)!;
  assert.deepEqual([gone.href, gone.name.length > 0], ["", true]);
  assert.equal(gone.count, new Set(backup.entries.filter(e => e.evaluation_id === first.id).map(e => e.identity_key ?? e.model_id)).size);
  assert.equal(choicesWith(today, null), today);
});

test("a saved model is listed once under its saved id: renumbered, gone from the site, or without a name", () => {
  const [a, b, c] = backup.candidates;
  const today = [a, b].map((m, order): ModelChoice => ({ id: order ? "renumbered" : m.model_id, key: m.identity_key!, slug: `slug-${order}`, name: "N", setting: "", full: m.model, company: m.provider, order }));
  const extra: ModelChoice = { ...today[0], id: "extra", key: "extra", order: 9 };
  const list = modelsWith([...today, extra], { ...backup, candidates: [a, b, { ...c, model: " " }] });
  assert.deepEqual(list.map(m => m.id), [a.model_id, b.model_id, "extra", c.model_id]);
  assert.deepEqual(list.map(m => m.slug), ["slug-0", "slug-1", "slug-0", ""]);
  assert.equal(list[3].name, "Unnamed model");
  // Old copies have no identity key.
  const old = modelsWith(today, { ...backup, candidates: [{ ...b, identity_key: undefined }] });
  assert.equal(old.filter(m => m.slug === "slug-1").length, 1);
});

test("a pick saved on the page reaches an edit left open, unless the edit has its own or lost that model", () => {
  const [one, two, three] = backup.task.candidate_model_ids, before = open(one), after = open(two, "2027-01-01T00:00:00.000Z");
  const carried = carryChange(session(before), after);
  assert.equal(carried.draft.pick, two);
  assert.equal(carried.given, after);
  assert.equal(carried.draft.base, after.comparison);
  const own = session(before);
  assert.equal(carryChange({ ...own, draft: { ...own.draft, pick: three } }, after).draft.pick, three);
  assert.equal(carryChange({ ...own, draft: withModels(own.draft, [one, three]) }, after).draft.pick, one);
  const copy = { ...after, comparison: { ...after.comparison, task: { ...after.comparison.task, id: "other" } } };
  assert.equal(carryChange(own, copy), own);
});

test("a category saved on the page reaches an edit left open, unless the edit has its own", () => {
  const before = open(null), after = { ...before, comparison: { ...before.comparison, category_id: "work", category_name: "Work" } }, own = session(before);
  assert.deepEqual(carryChange(own, after).draft.category, { id: "work", name: "Work" });
  const home = { id: "home", name: "Home" };
  assert.equal(carryChange({ ...own, draft: { ...own.draft, category: home } }, after).draft.category, home);
});

test("each place a comparison can be in has one sentence and one action, and the question says who loses it", () => {
  const known = { ...backup, candidates: backup.candidates.map(c => ({ ...c, source_model_ids: [c.model_id] })) };
  const at = (change: Partial<OpenComparison>, marked = false): OpenComparison =>
    ({ comparison: { ...known, ...(marked ? { shared_deleted_at: "2027-01-01T00:00:00.000Z" } : {}) }, place: "browser", shared: null, inBrowser: null, ...change });
  const keys = (value: OpenComparison, note?: Note) => stripsOf(value, note).map(strip => strip.key), everyone = /everyone/;
  assert.deepEqual(keys(at({ place: "shared", shared: "v" })), []);
  assert.match(deleteSentence(at({ place: "shared", shared: "v" })), everyone);
  assert.deepEqual(keys(at({})), ["browser"]);
  assert.doesNotMatch(deleteSentence(at({})), everyone);
  assert.deepEqual(keys(at({ shared: "v" })), ["newer"]);
  assert.match(deleteSentence(at({ shared: "v" })), everyone);
  assert.deepEqual(keys(at({ shared: undefined })), ["unread"]);
  assert.match(deleteSentence(at({ shared: undefined })), /if it’s shared/);
  assert.deepEqual(keys(at({}, true)), ["deleted"], "one that was deleted for everyone can't be shared again");
  assert.doesNotMatch(deleteSentence(at({}, true)), everyone);
  assert.deepEqual(keys(at({ shared: undefined }), { unshared: "Down." }), ["unshared"]);
  assert.deepEqual(keys(at({}), { copyOf: "theirs" }), ["copy", "browser"]);
  assert.deepEqual(stripsOf(at({}), { copyOf: "theirs" })[0].action, { href: "/saved/theirs" });
  assert.deepEqual(keys({ ...at({ place: "shared", shared: "v" }), comparison: { ...known, candidates: [{ ...known.candidates[0], source_model_ids: undefined }] } }), ["older"]);
});

test("a tab remembers why a comparison isn't shared and whose copy it is, and nothing after a plain yes", () => {
  const result = (status: SaveResult["status"], id = "mine"): SaveResult => ({ status, reason: "Down.", open: { ...open(null), comparison: { ...backup, task: { ...backup.task, id } } } });
  assert.deepEqual(noteOf("mine", result("browser-only"), false), { unshared: "Down." });
  assert.equal(noteOf("mine", result("browser-only"), true), null);
  assert.deepEqual(noteOf("mine", result("kept-as-copy", "copy"), false), { copyOf: "mine" });
  for (const status of ["shared", "deleted-elsewhere"] as const) assert.equal(noteOf("mine", result(status), false), null);
  // A pick on one that is only here was never refused.
  assert.equal(noteOf("mine", { ...result("browser-only"), reason: null }, false), null);
  // A copy that couldn't be shared still leads to theirs.
  const both = noteOf("copy", result("browser-only", "copy"), false, { copyOf: "mine" });
  assert.deepEqual(both, { unshared: "Down.", copyOf: "mine" });
  assert.deepEqual(stripsOf({ ...open(null), place: "browser", shared: null }, both).map(item => item.key), ["copy", "unshared"]);
});

test("only a confirmed shared save says just “Saved.”", () => {
  const sentences = (["shared", "browser-only", "kept-as-copy", "deleted-elsewhere"] as const).map(status => savedSentence(status, false));
  assert.deepEqual(sentences.map(s => s === "Saved."), [true, false, false, false]);
  assert.ok(sentences.slice(1).every(s => /this browser/.test(s)));
  assert.equal(savedSentence("browser-only", true), "Saved in this browser.");
});

test("a new category is made once: known in other capitals, made in another tab, or its answer lost", async () => {
  const made = (name: string): SuitabilityCategory => ({ id: name, name, normalized_name: name.toLowerCase(), created_at: "2026-12-22T00:00:00.000Z", updated_at: "2026-12-22T00:00:00.000Z" });
  let stored = [made("Reports")], posts = 0, after: Error | null = null;
  const api = { categories: async () => stored, createCategory: async (name: string) => {
    posts += 1;
    if (stored.some(c => c.normalized_name === name.trim().toLowerCase())) throw new ComparisonConflictError("exists");
    stored = [...stored, made(name)];
    if (after) throw after;
    return stored.at(-1)!;
  } };
  assert.equal((await findOrCreateCategory("  rePORTS ", stored, api)).id, "Reports");
  assert.equal(posts, 0);
  assert.equal((await findOrCreateCategory("reports", [], api)).id, "Reports");
  after = new NoAnswerError("lost");
  assert.equal((await findOrCreateCategory("Sales", stored, api)).id, "Sales");
  assert.equal(stored.length, 2);
  // Nothing was made, and the lookup fails too: the first reason is the one shown.
  const down = { categories: async () => { throw new Error("down"); }, createCategory: async () => { throw new NoAnswerError("no answer"); } };
  await assert.rejects(findOrCreateCategory("Other", [], down), /no answer/);
  await assert.rejects(findOrCreateCategory("Other", [], { ...down, createCategory: async () => { throw new Error("60 characters"); } }), /60 characters/);
});

test("a category that comes back late goes to the form that asked, and nowhere else", () => {
  const made = { id: "made", name: "Made" }, asked = newSession(), of = (now: Session) => withLateCategory(now, asked.form, asked.draft, made).draft.category;
  assert.deepEqual(of(asked), made);
  // Typed on since: the rest stays.
  const typed = { ...asked, draft: { ...asked.draft, title: "Later title" } };
  assert.deepEqual(withLateCategory(typed, asked.form, asked.draft, made).draft, { ...typed.draft, category: made });
  // Started over, with and without a category of its own.
  const next = newSession(), own = { ...next, draft: { ...next.draft, category: { id: "own", name: "Own" } } };
  assert.deepEqual([of(next), of(own)], [null, own.draft.category]);
  // The same form, but another category was chosen meanwhile.
  assert.deepEqual(of({ ...asked, draft: own.draft }), own.draft.category);
  assert.deepEqual(of({ ...asked, draft: { ...asked.draft, category: own.draft.category } }), own.draft.category);
  // Left without saving and opened again: the same comparison, another form. A pick carried into it keeps the form.
  const edit = session(open(null)), again = session(open(null));
  assert.equal(withLateCategory(again, edit.form, edit.draft, made), again);
  assert.equal(carryChange(edit, open(null, "2030-01-01T00:00:00.000Z")).form, edit.form);
});

test("only ids the save route accepts are looked up", () => {
  assert.ok(isSavedId("sample-0") && isSavedId(backup.task.id));
  for (const id of ["", "a b", "%ZZ", "é", "a/b", "x".repeat(129)]) assert.ok(!isSavedId(id), id);
});
