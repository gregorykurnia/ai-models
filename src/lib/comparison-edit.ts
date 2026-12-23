import type { Choice, ModelChoice, Order } from "./compare";
import type { OpenComparison, SaveResult } from "./comparison-flows";
import { newDraft, type ComparisonDraft } from "./comparison-draft";
import { masterEvaluationLabel, masterIdentityKey } from "./master";
import { modelName } from "./model-names";
import type { SavedComparison } from "./suitability-storage";

/**
 * One comparison being made or edited. `given` is the saved one it started from.
 * `form` stays through every change. Starting over, or opening an edit again, gives another.
 */
export type Session = { form: number; draft: ComparisonDraft; fields: Record<string, string>; order: Order; given: OpenComparison | null; linkedCategory?: string | null };
export const bestFirst: Order = { sort: "score", full: false };
let forms = 0;
export const newSession = (): Session => ({ form: ++forms, draft: newDraft(), fields: {}, order: bestFirst, given: null });

/** A category that a save made or found, for the form that asked for it (`form`, as `asked`). Another form, or a category chosen since, stays as it is. */
export function withLateCategory(now: Session, form: number, asked: ComparisonDraft, category: ComparisonDraft["category"]): Session {
  if (now.form !== form || now.draft.id !== asked.id || (now.draft.category?.id ?? null) !== (asked.category?.id ?? null)) return now;
  return { ...now, draft: { ...now.draft, category } };
}

/** Today's evaluations, and the ones a saved comparison has that the site no longer does. */
export function choicesWith(choices: Choice[], saved: SavedComparison | null): Choice[] {
  const known = new Set(choices.map(c => c.id)), gone = saved?.evaluations.filter(e => !known.has(e.id)) ?? [];
  if (!saved || !gone.length) return choices;
  return [...choices, ...gone.map(e => ({ id: e.id, name: masterEvaluationLabel(e), href: "",
    count: new Set(saved.entries.filter(row => row.evaluation_id === e.id).map(row => row.identity_key ?? row.model_id)).size }))]
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Today's models, with a saved comparison's own in their place: a data update can give a model another id, and a model
 * that is gone has only what was saved with it.
 */
export function modelsWith(models: ModelChoice[], saved: SavedComparison | null): ModelChoice[] {
  if (!saved) return models;
  const byId = new Map(models.map(m => [m.id, m])), byKey = new Map(models.map(m => [m.key, m]));
  const own = saved.candidates.map((c): ModelChoice => {
    const key = c.identity_key ?? masterIdentityKey(c.provider, c.model), today = byId.get(c.model_id) ?? byKey.get(key);
    if (today) return { ...today, id: c.model_id };
    const { name, setting } = modelName(c.model);
    return { id: c.model_id, key, slug: "", name: name || "Unnamed model", setting, full: c.model, company: c.provider, order: Infinity };
  });
  const ids = new Set(own.map(m => m.id)), keys = new Set(own.map(m => m.key));
  return [...own, ...models.filter(m => !ids.has(m.id) && !keys.has(m.key))].sort((a, b) => a.order === b.order ? 0 : a.order - b.order);
}

/** A pick or category saved on the comparison's own page, carried into an edit of it that was left open. One chosen in the edit stays. */
export function carryChange(session: Session, open: OpenComparison): Session {
  const { draft, given } = session, { task } = open.comparison, pick = task.implementor_model_id ?? null;
  if (!given || task.id !== given.comparison.task.id) return session;
  const untouched = draft.pick === (given.comparison.task.implementor_model_id ?? null) && (!pick || draft.models.includes(pick));
  const { category_id, category_name } = open.comparison, stayed = (draft.category?.id ?? null) === (given.comparison.category_id ?? null);
  return { ...session, given: open, draft: { ...draft, base: open.comparison, pick: untouched ? pick : draft.pick,
    category: stayed ? category_id ? { id: category_id, name: category_name ?? "" } : null : draft.category } };
}

/** What this tab knows about a comparison that isn't stored with it: why it isn't shared, or whose copy it is. */
export type Note = { unshared: string; copyOf?: string } | { copyOf: string };
export function noteOf(from: string, { status, open, reason }: SaveResult, onlyBrowser: boolean, before?: Note): Note | null {
  // Without a reason nobody tried to share it, as with a pick on a comparison that is only here.
  if (status === "browser-only" && !onlyBrowser && reason !== null) return { unshared: reason, ...before?.copyOf && { copyOf: before.copyOf } };
  return status === "kept-as-copy" && open && open.comparison.task.id !== from ? { copyOf: from } : null;
}

export type StripAction = "share" | "retry" | "backup" | "old-list" | { href: string };
export type StripMessage = { key: string; text: string; button: string; action: StripAction };
/** What needs you on a saved comparison: a sentence and one thing to do about it. The most pressing first. */
export function stripsOf({ comparison, place, shared }: OpenComparison, note?: Note | null): StripMessage[] {
  const strips: StripMessage[] = [], add = (key: string, text: string, button: string, action: StripAction) => { strips.push({ key, text, button, action }); };
  if (place === "browser") {
    if (note?.copyOf) add("copy", "Someone else changed this comparison, so yours was kept as a copy.", "Open theirs", { href: `/saved/${note.copyOf}` });
    if (comparison.shared_deleted_at) add("deleted", "This comparison was deleted for everyone. It’s kept in this browser.", "Download a backup", "backup");
    else if (note && "unshared" in note) add("unshared", `It couldn’t be shared, so for now it’s only in this browser.${note.unshared && ` ${note.unshared}`}`, "Share it now", "share");
    else if (shared === undefined) add("unread", "The shared version didn’t load. This is the copy in this browser.", "Try again", "retry");
    else if (shared) add("newer", "Your latest changes are only in this browser. Everyone else sees the version before them.", "Share them now", "share");
    else add("browser", "This comparison is only in this browser. Share it to open it on your other devices.", "Share it now", "share");
  }
  if (comparison.candidates.some(c => !c.source_model_ids))
    add("older", "This older comparison knows each model by one name only, so some ranks may be missing.", "Start a new one", { href: "/compare" });
  return strips;
}
export const OLD_LIST: StripMessage = { key: "old-list", text: "An older list of comparisons in this browser can’t be read. Nothing in it was changed.", button: "Download it as it is", action: "old-list" };

/** Who loses it, which depends on where it is. */
export function deleteSentence({ comparison: { task: { title }, shared_deleted_at }, place, shared }: OpenComparison): string {
  const where = shared_deleted_at || shared === null ? "from this browser, the only place it’s kept"
    : shared === undefined ? "from this browser, and for everyone else if it’s shared"
    : place === "browser" ? "for everyone who uses this site, with your changes in this browser" : "for everyone who uses this site";
  return `“${title}” will be deleted ${where}. You can’t undo this.`;
}

/** One sentence on where a comparison went. "Saved." alone means the server said yes. */
export function savedSentence(status: Exclude<SaveResult["status"], "not-saved">, onlyBrowser: boolean): string {
  if (status === "shared") return "Saved.";
  if (status === "browser-only") return onlyBrowser ? "Saved in this browser." : "It couldn’t be saved for everyone. For now it’s only in this browser.";
  if (status === "kept-as-copy") return "Someone else changed this comparison. Yours is kept in this browser as a copy.";
  return "This comparison was deleted for everyone. Yours is kept in this browser.";
}
