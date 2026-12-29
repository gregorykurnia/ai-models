import assert from "node:assert/strict";
import { test } from "node:test";
import { getMasterDataset } from "../src/lib/data";
import type { Entry } from "../src/lib/contract";
import { evaluationCosts } from "../src/lib/evaluation-costs";
import { hasName } from "../src/lib/catalogue";
import { readFilters } from "../src/lib/filters";
import { rawAverageRank, type MasterRow } from "../src/lib/master";
import { evaluationTimePerTask } from "../src/lib/model-speed";
import { newAddress, oldLow, oldStyles } from "../src/lib/old-addresses";
import { getPersonalityDataset } from "../src/lib/personality";
import { voiceData } from "../src/lib/personality-data";
import { voiceRanking } from "../src/lib/personality-ranking";
import { rankingData } from "../src/lib/ranking-data";
import { ranking } from "../src/lib/rankings";
import { tableOptions, tableRows } from "../src/lib/table-columns";
import { tableData } from "../src/lib/table-data";

const at = (old: string) => {
  const { pathname, searchParams } = new URL(old, "https://example.test");
  return newAddress(pathname, searchParams);
};
const goes = (pairs: Record<string, string | null>) => {
  for (const [old, now] of Object.entries(pairs)) {
    assert.equal(at(old), now, old);
    if (now) assert.equal(at(now), null, `${old} redirects twice`);
  }
};

test("the old main table opens the full table", () => goes({
  "/": null, "/?q=opus&provider=OpenAI&sort=cost_usd&starred=1&show=50": null, "/?mq=": null, "/?utm_source=x": null,
  "/?mq=a&mp=X&mf=1&ms=critpt&md=desc": "/table?q=a&provider=X&starred=1&sort=critpt&direction=desc",
  "/?mq=opus": "/table?q=opus&sort=intelligence-index&direction=asc",
  "/?mp=OpenAI&mp=Z.ai&mp=OpenAI&mp=": "/table?provider=OpenAI&provider=Z.ai&sort=intelligence-index&direction=asc",
  "/?mp=&mp=OpenAI": "/table?provider=OpenAI&sort=intelligence-index&direction=asc",
  "/?mf=1": "/table?starred=1&sort=intelligence-index&direction=asc",
  "/?mf=yes": "/table?sort=intelligence-index&direction=asc",
  "/?md=desc": "/table?sort=intelligence-index&direction=desc",
  "/?md=up": "/table?sort=intelligence-index&direction=asc",
  "/?mi=3": "/table?sort=intelligence-index&direction=asc",
  "/?mz=100": "/table?sort=intelligence-index&direction=asc",
  "/?mview=table": "/table?sort=intelligence-index&direction=asc",
  "/?ms=aggregate-score": "/table?sort=average&direction=asc",
  "/?ms=intelligence-index-cost&md=asc": "/table?sort=cost_usd&direction=asc",
  "/?ms=time-per-task": "/table?sort=time_per_task&direction=asc",
  "/?ms=first-answer&md=desc": "/table?sort=first_answer&direction=desc",
  "/?ms=model&md=desc": "/table?sort=model&direction=desc",
  "/?ms=provider&md=desc&mq=opus": "/table?q=opus", // by company: the table's own order
  "/?ms=critpt&ms=gdp-pdf&mq=a&mq=b": "/table?q=a&sort=critpt&direction=asc", // the first counted
  "/?ms=constructor": "/table?sort=constructor&direction=asc", // the table takes an unknown column as its own order
  "/?mq=Claude+Opus+5.6+(max,+thinking)&mp=Anthropic": "/table?q=Claude+Opus+5.6+%28max%2C+thinking%29&provider=Anthropic&sort=intelligence-index&direction=asc",
}));

test("a ranking keeps the orders it has, and the others open its table", () => goes({
  "/leaderboards/critpt": null, "/leaderboards/critpt?q=opus&provider=OpenAI": null, "/leaderboards/critpt?sort=cost_usd": null,
  "/leaderboards/critpt?sort=cost_usd&direction=asc": null, "/leaderboards/critpt?sort=source_rank&direction=asc": null,
  "/leaderboards/critpt?sort=cost_usd&starred=1&show=all": null, "/leaderboards/critpt?direction=asc": null,
  "/leaderboards/critpt?sort=": null, "/leaderboards/critpt?sort=nope": null, "/leaderboards/critpt?utm_source=x": null,
  "/leaderboards/critpt?page=2": "/leaderboards/critpt", "/leaderboards/critpt?size=100&q=a": "/leaderboards/critpt?q=a",
  "/leaderboards/critpt?page=&page=3&size=": "/leaderboards/critpt",
  "/leaderboards/critpt?sort=model&provider=OpenAI&provider=Anthropic&size=&page=": "/table/critpt?sort=model&provider=OpenAI&provider=Anthropic&direction=asc",
  "/leaderboards/critpt?page=1&sort=cost_usd&direction=asc": "/leaderboards/critpt?sort=cost_usd&direction=asc",
  "/leaderboards/critpt?direction=desc": "/table/critpt?direction=desc&sort=source_rank",
  "/leaderboards/critpt?sort=nope&direction=desc": "/table/critpt?sort=source_rank&direction=desc",
  "/leaderboards/critpt?sort=cost_usd&direction=desc": "/table/critpt?sort=cost_usd&direction=desc",
  // The old page started every column with the lowest, the table starts a score with the highest.
  "/leaderboards/critpt?sort=score_value": "/table/critpt?sort=score_value&direction=asc",
  "/leaderboards/critpt?page=1&q=a&provider=X&provider=Y&sort=score_value&direction=desc&size=25": "/table/critpt?q=a&provider=X&provider=Y&sort=score_value&direction=desc",
  "/leaderboards/critpt?sort=provider&direction=desc&q=a": "/leaderboards/critpt?q=a",
  "/leaderboards/critpt?sort=time_per_task": "/table/critpt?sort=time_per_task&direction=asc",
  "/leaderboards/critpt?sort=time_per_task&direction=desc": "/table/critpt?sort=time_per_task&direction=desc",
  "/leaderboards/critpt?sort=first_answer": "/table/critpt?sort=first_answer&direction=asc",
  "/leaderboards/critpt?sort=first_answer&direction=desc": "/table/critpt?sort=first_answer&direction=desc",
  "/leaderboards/critpt?sort=cost_usd&sort=time_per_task": "/table/critpt?sort=time_per_task&direction=asc", // the last counted
  "/leaderboards/critpt?sort=time_per_task&sort=cost_usd": "/leaderboards/critpt?sort=cost_usd",
  "/leaderboards/intelligence-index?sort=model": "/table/intelligence-index?sort=model&direction=asc",
  "/leaderboards/terminal-bench-4-0?sort=time_per_task": "/table/terminal-bench-4-1?sort=time_per_task&direction=asc",
  "/leaderboards/terminal-bench-4-0?sort=cost_usd": "/leaderboards/terminal-bench-4-1?sort=cost_usd",
  "/leaderboards/terminal-bench-4-0?direction=desc": "/table/terminal-bench-4-1?direction=desc&sort=source_rank",
}));

test("an old Personality address opens the style or trait it was about", () => goes({
  "/personality": null, "/personality?q=opus": null, "/personality?sort=least&provider=X&starred=1": null, "/personality/warmth": null, "/personality?s=": null,
  "/personality?index=warmth": "/personality/warmth", "/personality?index=expressiveness": "/personality", "/personality?index=slop": "/personality/slop",
  "/personality?index=warmth&trait=sincere": "/personality/sincere", "/personality?trait=sincere": "/personality/sincere",
  "/personality?index=warmth&trait=creative": "/personality/warmth", // another index's trait
  "/personality?index=warmth&trait=creative&s=sincere": "/personality/sincere",
  "/personality?index=nope": "/personality", "/personality?trait=nope": "/personality", "/personality?index=nope&trait=sincere": "/personality",
  "/personality?index=constructor": "/personality", "/personality?index=warmth&trait=nope": "/personality/warmth",
  "/personality?s=warmth": "/personality/warmth", "/personality?s=warmth&d=asc": "/personality/warmth?sort=least",
  "/personality?s=slop": "/personality/slop", "/personality?s=slop&d=desc": "/personality/slop?sort=least", "/personality?s=slop&d=asc": "/personality/slop",
  "/personality?index=warmth&s=sincere&d=asc": "/personality/sincere?sort=least",
  "/personality?index=transparency&s=sycophantic&d=desc": "/personality/sycophantic?sort=least",
  "/personality?index=transparency&trait=sycophantic&s=elo&d=asc": "/personality/sycophantic",
  "/personality?trait=sincere&s=percentile&d=asc": "/personality/sincere?sort=least",
  "/personality?index=warmth&s=creative&d=asc": "/personality/warmth", // a column it didn't have: the usual order
  "/personality?index=warmth&d=asc": "/personality/warmth", // a direction counted only with a column
  "/personality?d=asc": "/personality", "/personality?s=warmth&d=up": "/personality/warmth",
  "/personality?index=warmth&s=model&d=desc": "/personality/warmth", "/personality?s=provider": "/personality",
  "/personality?p=OpenAI&p=Z.ai&p=OpenAI": "/personality?provider=OpenAI&provider=Z.ai", "/personality?f=1": "/personality?starred=1", "/personality?f=0": "/personality",
  "/personality?i=2": "/personality", "/personality?z=50&q=a": "/personality?q=a",
  "/personality?index=warmth&index=slop": "/personality/warmth",
  "/personality?p=&p=Anthropic": "/personality?provider=Anthropic",
  "/personality?index=slop&s=elo&d=desc&f=1&p=A&p=B&z=50": "/personality/slop?provider=A&provider=B&starred=1&sort=least",
}));

test("the old planner's addresses open Compare and Saved", () => goes({
  "/suitability": "/compare", "/suitability?category=abc": "/compare?category=abc", "/suitability?category=a&category=b": "/compare?category=a",
  "/suitability?category=": "/compare", "/suitability?returnTo=%2Fsuitability%2Fsaved": "/compare",
  "/suitability/saved": "/saved", "/suitability/saved?q=a+b&category=c": "/saved?q=a+b&category=c", "/suitability/saved?q=+": "/saved",
  "/suitability/saved?category=__uncategorized__&category=b&category=b&category=": "/saved?category=__uncategorized__&category=b",
  "/suitability/saved?notice=saved&edited=x&title=T": "/saved",
  "/suitability/task-1_A": "/saved/task-1_A", "/suitability/task-1?edit=1&returnTo=%2Fsuitability%2Fsaved": "/saved/task-1/edit",
  "/suitability/task-1?edit=0": "/saved/task-1", "/suitability/task-1?edit=1&edit=0": "/saved/task-1/edit", "/suitability/a%2Fb": "/saved/a%2Fb",
  "/suitability/a/b": null, "/api/suitability/tasks": null, "/about/data?ms=1": null,
}));

test("the Workflows addresses open Picks", () => goes({
  "/workflows": "/picks", "/workflows/sales-proposal": "/picks", "/workflows/x?a=1": "/picks", "/workflows/a/b": null, "/picks": null,
}));

test("the styles and traits written out are the ones in the data", () => {
  const { indexes } = getPersonalityDataset();
  assert.deepEqual(oldStyles, Object.fromEntries(indexes.map(style => [style.key, style.traits.map(trait => trait.key)])));
  assert.deepEqual([...oldLow].sort(), indexes.flatMap(style => style.traits).filter(trait => trait.lower_is_better).map(trait => trait.key).sort());
});

// ---- The same first five. The old orders are written out here from the site at 2fb9671.

type Value = number | string | null;
type Old = { key: string; value: Value };
const first = 5;
/** Models that tie can swap: the two sites settle a tie differently. */
function sameStart(old: Old[], now: string[], descending: boolean, about: string) {
  const values = new Map(old.map(({ key, value }) => [key, value])), sign = descending ? -1 : 1;
  const sorted = [...old].sort((a, b) => a.value === null || b.value === null ? Number(a.value === null) - Number(b.value === null)
    : sign * (typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : String(a.value).localeCompare(String(b.value))));
  assert.ok(sorted.length >= first, about);
  assert.deepEqual(now.slice(0, first).map(key => values.get(key)), sorted.slice(0, first).map(({ value }) => value), about);
}

const source = await getMasterDataset(), people = getPersonalityDataset();
const rows = source.rows.filter(hasName);
function once<T>(make: (key: string) => T) {
  const made = new Map<string, T>();
  return (key: string) => made.get(key) ?? made.set(key, make(key)).get(key)!;
}
const tableOf = once(view => tableData(view, source, people)!), voiceOf = once(key => voiceData(key, source.rows, people)!);
const rankingOf = once(slug => rankingData(slug, source, people.models)!);
/** What the page at an address of the new site lists. */
function listed(address: string) {
  const { pathname, searchParams } = new URL(address, "https://example.test"), [, section, view = ""] = pathname.split("/");
  if (section === "table") {
    const data = tableOf(view), sorts = [data.columns[0].id, ...data.columns.map(c => c.id), "model", "provider"];
    return tableRows(data.rows, data.columns, readFilters(searchParams, sorts, tableOptions), new Set()).list;
  }
  if (section === "personality") {
    const { rows, low } = voiceOf(view || "expressiveness"), { query, companies, sort } = readFilters(searchParams, ["score", "least"]);
    return voiceRanking(rows, low, { query, companies, flipped: sort === "least", limit: Infinity }).shown;
  }
  const { query, companies, sort } = readFilters(searchParams, ["rank", "cost_usd"]);
  const { rows, kind } = rankingOf(view);
  return ranking(rows, kind, { query, companies, order: sort === "cost_usd" ? "cost" : "score", limit: Infinity }).shown;
}

test("the main table's orders start with the same five models, both ways", () => {
  const columns: Record<string, (row: MasterRow) => Value> = {
    model: row => row.model, "aggregate-score": row => rawAverageRank(row)?.score ?? null,
    "intelligence-index-cost": row => row.intelligence_index_cost?.cost_usd ?? null,
    "time-per-task": row => row.speed?.time_per_task_s ?? null, "first-answer": row => row.speed?.first_answer_s ?? null,
    ...Object.fromEntries(source.evaluations.map(({ id }) => [id, (row: MasterRow) => row.cells[id]?.entry.source_rank ?? null])),
  };
  for (const [column, value] of Object.entries(columns)) for (const direction of ["asc", "desc"]) {
    const old = `/?ms=${column}&md=${direction}`;
    sameStart(rows.map(row => ({ key: row.identity_key, value: value(row) })), listed(at(old)!).map(m => m.key), direction === "desc", old);
  }
});

test("a ranking's orders start with the same five models, both ways", () => {
  for (const { id, slug, has_confidence_interval } of source.evaluations) {
    // By name goes by the name as it is shown now, without brackets: "Muse Wonder Full" sorts before "Muse Wonder Max".
    const shownName = new Map(rankingOf(slug).rows.map(m => [m.key, `${m.name} ${m.setting}`]));
    const own = evaluationCosts(id, rows), ranked = rows.filter(row => row.cells[id]);
    const columns: Record<string, (row: MasterRow, entry: Entry) => Value> = {
      source_rank: (_, entry) => entry.source_rank, model: row => shownName.get(row.identity_key)!, score_value: (_, entry) => entry.score_value,
      time_per_task: row => evaluationTimePerTask(id, row.speed) ?? null, first_answer: row => row.speed?.first_answer_s ?? null,
      cost_usd: row => own.costs.get(row.identity_key) ?? null, // each ranking has its own cost now
      release_date_label: (_, entry) => entry.release_date_label ? Date.parse(entry.release_date_label) : null,
      ...has_confidence_interval ? { confidence_interval_display: (_: MasterRow, entry: Entry) => entry.confidence_interval_high_delta } : {},
    };
    for (const [column, value] of Object.entries(columns)) for (const direction of ["asc", "desc"]) {
      const old = `/leaderboards/${slug}?sort=${column}&direction=${direction}`;
      sameStart(ranked.map(row => ({ key: row.identity_key, value: value(row, row.cells[id].entry) })), listed(at(old) ?? old).map(m => m.key), direction === "desc", old);
    }
  }
});

test("Personality's orders start with the same five models, both ways", () => {
  const check = (old: string, key: string, descending: boolean, read: (model: typeof people.models[number]) => Value) => {
    const { rows } = voiceOf(key), names = new Map(rows.map(m => [m.full + m.company, m.key]));
    const values = people.models.flatMap(m => names.has(m.name + m.provider) ? [{ key: names.get(m.name + m.provider)!, value: read(m) }] : []);
    sameStart(values, listed(at(old)!).map(m => m.key), descending, old);
  };
  for (const [style, traits] of Object.entries(oldStyles)) for (const direction of ["asc", "desc"]) {
    const down = direction === "desc";
    check(`/personality?s=${style}&d=${direction}`, style, down, m => m.index_percentiles[style] ?? null);
    for (const trait of traits) {
      // Slop's index opened its one trait, which had only the two columns below.
      if (traits.length > 1) check(`/personality?index=${style}&s=${trait}&d=${direction}`, trait, down, m => m.traits[trait]?.percentile ?? null);
      for (const column of ["percentile", "elo"] as const)
        check(`/personality?index=${style}&trait=${trait}&s=${column}&d=${direction}`, trait, down, m => m.traits[trait]?.[column] ?? null);
    }
  }
});

test("a link with a model's full name finds that model, also with commas and brackets", () => {
  const odd = rows.filter(row => /[,()&+%#]/.test(row.model));
  assert.ok(odd.some(row => /,/.test(row.model)) && odd.some(row => /\(/.test(row.model)));
  for (const { model, provider, identity_key } of odd) {
    const old = `/?mq=${encodeURIComponent(model)}&mp=${encodeURIComponent(provider)}#master-leaderboard`;
    assert.ok(listed(at(old)!).some(m => m.key === identity_key), model);
  }
});
