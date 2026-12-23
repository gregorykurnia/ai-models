// Saves the prototype's 40 comparisons in the runner's emulator, rebuilt on the data the site shows, and two whose picked
// model is ranked in only 2 of their 5 evaluations. Their addresses are /saved/sample-0 to sample-41, in saved.json's order.
//   npm run site -- --run "node --import tsx scripts/seed-saved.ts && …"        `npm run preview` does it by itself
// It goes through the site's own save route, and refuses anything but a site and an emulator on this machine.
import { readFile } from "node:fs/promises";
import type { CompareData } from "../src/lib/compare";
import { createComparisonApi } from "../src/lib/comparison-api";
import { buildComparison, evenWeights, newDraft, type ComparisonDraft } from "../src/lib/comparison-draft";
import { masterIdentityKey } from "../src/lib/master";
import { findOrCreateCategory } from "../src/lib/saved-categories";
import { calculateSuitability } from "../src/lib/suitability";
import localHost from "./local-host.cjs";

localHost.assertLocalEmulator(process.env);
const site = process.env.BASE_URL ?? "";
if (!URL.canParse(site) || !localHost.isLocalHost(new URL(site).hostname)) throw new Error(`Refused: BASE_URL is "${site}". Start this through scripts/site.mjs.`);

type Sample = { title: string; about: string; category: string | null; updated: string; weights: [string, number][]; models: string[]; pick: string | null };
const samples: { categories: string[]; comparisons: Sample[] } = JSON.parse(await readFile(new URL("../redesign/prototype/saved.json", import.meta.url), "utf8"));
const api = createComparisonApi({ fetch: (path, init) => fetch(new URL(path, site), init) });
const answer = await fetch(new URL("/compare/data", site));
if (!answer.ok) throw new Error(`/compare/data answered ${answer.status}`);
const { planner } = await answer.json() as CompareData;

const categories = new Map<string, { id: string; name: string }>();
for (const name of samples.categories) categories.set(name, await findOrCreateCategory(name, await api.categories(), api));

const byName = new Map(planner.candidates.map(c => [`${c.provider}|${c.model}`, c.model_id]));
const byKey = new Map(planner.candidates.map(c => [c.identity_key, c.model_id]));
const model = (key: string) => {
  const cut = key.indexOf("|"), id = byName.get(key) ?? byKey.get(masterIdentityKey(key.slice(0, cut), key.slice(cut + 1)));
  if (!id) console.warn(`Left out: ${key} is no longer in the data.`);
  return id;
};
const drafts: { draft: ComparisonDraft; updated: string }[] = samples.comparisons.map(sample => ({ updated: sample.updated, draft: {
  ...newDraft(), title: sample.title, request: sample.about, category: sample.category ? categories.get(sample.category) ?? null : null,
  weights: sample.weights.map(([evaluation_id, weight]) => ({ evaluation_id, weight })),
  models: [...new Set(sample.models.map(model).filter(id => id !== undefined))], pick: sample.pick && (model(sample.pick) ?? null),
} }));

// Found on today's data: a model ranked in two evaluations or more and missing from three or more.
const rows = calculateSuitability({ ...planner, weights: planner.evaluations.map(e =>
  ({ evaluation_id: e.id, weight: 1, snapshot_id: e.published_snapshot_id, captured_at: e.captured_at })) });
const partial = rows.filter(row => row.ranked_evaluations >= 2 && row.selected_evaluations - row.ranked_evaluations >= 3).slice(0, 2);
if (partial.length < 2) throw new Error("No two models are ranked in only 2 of 5 evaluations.");
for (const [index, row] of partial.entries()) {
  const ranked = row.breakdown.filter(b => b.source_rank !== null).slice(0, 2), missing = row.breakdown.filter(b => b.source_rank === null).slice(0, 3);
  drafts.push({ updated: "2026-12-21", draft: { ...newDraft(), title: `Pick ranked in 2 of 5, number ${index + 1}`, request: "Shows a pick that some evaluations don’t rank.",
    category: index ? { ...categories.get(samples.categories[0])! } : null, weights: evenWeights([...ranked, ...missing].map(b => b.evaluation_id)),
    models: [...rows.slice(0, 6).map(r => r.model_id).filter(id => id !== row.model_id), row.model_id], pick: row.model_id } });
}

const there = new Set((await api.list()).map(item => item.task.id));
let added = 0;
for (const [index, { draft, updated }] of drafts.entries()) {
  const id = `sample-${index}`;
  if (there.has(id)) continue;
  // The first is the newest, as in the prototype.
  const at = new Date(Date.parse(`${updated}T12:00:00Z`) - index * 60_000);
  await api.save(buildComparison({ ...draft, id }, planner, at), null);
  added += 1;
}
console.log(`${added} sample comparisons added, ${there.size} were there. Ranked in 2 of 5: /saved/sample-${drafts.length - 2} and /saved/sample-${drafts.length - 1}.`);
