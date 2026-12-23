import type { Choice, ModelChoice, Order } from "./compare";
import type { OpenComparison, SaveResult } from "./comparison-flows";
import { newDraft, type ComparisonDraft } from "./comparison-draft";
import { masterEvaluationLabel, masterIdentityKey } from "./master";
import { modelName } from "./model-names";
import type { SavedComparison } from "./suitability-storage";

/** One comparison being made or edited. `given` is the saved one it started from. */
export type Session = { draft: ComparisonDraft; fields: Record<string, string>; order: Order; given: OpenComparison | null };
export const bestFirst: Order = { sort: "score", full: false };
export const newSession = (): Session => ({ draft: newDraft(), fields: {}, order: bestFirst, given: null });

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

/** A pick saved on the comparison's own page, carried into an edit of it that was left open. A pick made in the edit stays. */
export function carryPick(session: Session, open: OpenComparison): Session {
  const { draft, given } = session, { task } = open.comparison, pick = task.implementor_model_id ?? null;
  if (!given || task.id !== given.comparison.task.id) return session;
  const untouched = draft.pick === (given.comparison.task.implementor_model_id ?? null) && (!pick || draft.models.includes(pick));
  return { ...session, given: open, draft: { ...draft, base: open.comparison, pick: untouched ? pick : draft.pick } };
}

/** One sentence on where a comparison went. "Saved." alone means the server said yes. */
export function savedSentence(status: Exclude<SaveResult["status"], "not-saved">, onlyBrowser: boolean): string {
  if (status === "shared") return "Saved.";
  if (status === "browser-only") return onlyBrowser ? "Saved in this browser." : "It couldn’t be saved for everyone. For now it’s only in this browser.";
  if (status === "kept-as-copy") return "Someone else changed this comparison. Yours is kept in this browser as a copy.";
  return "This comparison was deleted for everyone. Yours is kept in this browser.";
}
