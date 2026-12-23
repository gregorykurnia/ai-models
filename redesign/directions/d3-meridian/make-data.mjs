// node make-data.mjs: round 2's data plus the cost each evaluation measured itself.
// A ranking only ever shows one kind of cost, so the column can be compared top to bottom.
import { readFileSync, writeFileSync } from "node:fs";
const here = p => new URL(p, import.meta.url);
const old = readFileSync(here("../d2-meridian/data.js"), "utf8");
const atlas = JSON.parse(old.slice(old.indexOf("{"), old.lastIndexOf("}") + 1));
const site = JSON.parse(readFileSync(here("../../../data/leaderboards.json"), "utf8"));
const live = new Set(site.evaluations.map(e => e.published_snapshot_id));

// Rankings scored from the same run as another evaluation use that run's cost.
const sameRun = {
  "aa-briefcase-analytical-quality-elo": "briefcase-v1-1", "aa-briefcase-presentation-elo": "briefcase-v1-1",
  "aa-briefcase-rubric-score": "briefcase-v1-1", "aa-omniscience-business": "aa-omniscience-index",
};
const costs = new Map();
for (const e of site.entries) if (live.has(e.snapshot_id) && e.cost_usd != null) costs.set(e.evaluation_id + "|" + e.model, e.cost_usd);
const short = n => +n.toPrecision(6);

atlas.evals.forEach((e, i) => {
  const from = sameRun[e.id] ?? e.id, own = atlas.models.map(m => costs.get(from + "|" + m[2]) ?? null);
  const measured = own.some(c => c != null);
  // "index": this evaluation has no cost of its own, so its column shows the Intelligence Index task cost.
  e.cost = !measured ? "index" : from === e.id ? "own" : from;
  const shown = [];
  atlas.models.forEach((m, k) => {
    if (!m[9][i]) return;
    const c = measured ? own[k] : m[6];
    m[9][i] = m[9][i].slice(0, 2);
    if (c != null) { m[9][i].push(short(c)); shown.push(c); }
  });
  e.costs = shown.length;
  // Evaluations made of small questions cost under a cent, so they get a third decimal.
  e.dec = shown.filter(c => c > 0 && c < .01).length > shown.length / 5 ? 3 : 2;
});
writeFileSync(here("data.js"), "window.ATLAS=" + JSON.stringify(atlas) + ";\n");
const any = atlas.models.filter(m => m[6] != null || Object.values(m[9]).some(c => c.length > 2)).length;
console.log(`${any} of ${atlas.models.length} models have a cost`);
for (const e of atlas.evals) console.log(e.name.padEnd(26), `${e.costs}/${e.n}`, e.cost, e.dec);
