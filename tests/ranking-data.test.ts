import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Entry, Evaluation } from "../src/lib/contract";
import { getIntelligenceIndexTaskCostMap } from "../src/lib/intelligence-index-costs";
import { aggregateMaster } from "../src/lib/master";
import { rankingData } from "../src/lib/ranking-data";

const { evaluations, entries } = JSON.parse(readFileSync("data/leaderboards.json", "utf8")) as { evaluations: Evaluation[]; entries: Entry[] };
const sourceOf = (entries: Entry[]) => ({ evaluations, rows: aggregateMaster(evaluations, entries, getIntelligenceIndexTaskCostMap()).rows });
const source = sourceOf(entries);

test("every evaluation's page has all its models once, in order, with its own list entry", () => {
  for (const evaluation of evaluations) {
    const data = rankingData(evaluation.slug, source, [])!;
    assert.equal(data.rows.length, evaluation.row_count, evaluation.id);
    assert.equal(new Set(data.rows.map(row => row.slug)).size, data.rows.length);
    assert.ok(data.rows.every((row, i) => !i || row.rank >= data.rows[i - 1].rank));
    assert.equal(data.evaluations.length, evaluations.length);
    assert.equal(data.evaluations.find(each => each.slug === evaluation.slug)!.models, data.rows.length);
  }
  assert.equal(rankingData("nope", source, []), null);
  assert.equal(rankingData("intelligence-index", source, [])!.evaluations.find(each => each.slug === "intelligence-index")!.href, "/");
});

test("only rankings that borrow a different run's costs say so", () => {
  const note = (slug: string) => rankingData(slug, source, [])?.costNote;
  assert.match(note("swe-atlas-qna-aa")!, /one Intelligence Index task/);
  assert.match(note("aa-omniscience-business")!, /full Omniscience set/);
  for (const slug of ["intelligence-index", "aa-omniscience-index", "critpt"]) assert.equal(note(slug), "", slug);
  assert.match(rankingData("critpt", { ...source, rows: source.rows.map(row => ({ ...row, intelligence_index_cost: null, cells: { critpt: { ...row.cells.critpt, entry: { ...row.cells.critpt?.entry, cost_usd: null } } } })) } as typeof source, [])!.costNote, /None of these/);
});

/** The same data with one more row, before and after the rest: the order in the file must not matter. */
const withRow = (entry: Entry) => [sourceOf([entry, ...entries]), sourceOf([...entries, entry])];

test("a duplicate changes nothing, whichever comes first and however it's spelled", () => {
  // CritPt has its own costs, and Omniscience Business shows the full Omniscience set's.
  for (const [slug, from] of [["critpt", "critpt"], ["aa-omniscience-business", "aa-omniscience-business"], ["aa-omniscience-business", "aa-omniscience-index"]]) {
    const before = rankingData(slug, source, [])!, { full, company } = before.rows[0];
    const kept = entries.find(e => e.evaluation_id === from && e.model === full && e.provider === company)!;
    const last = Math.max(...entries.filter(e => e.evaluation_id === from).map(e => e.source_rank));
    const copy = { ...kept, id: "copy", model: kept.model.toLowerCase(), source_rank: last + 1, source_row: 9999, score_value: -5, cost_usd: 999 };
    for (const twice of withRow(copy)) assert.deepEqual(rankingData(slug, twice, []), before, `${slug}, twice in ${from}`);
  }
});

test("a kept row without a cost shows none, even when its duplicate has one", () => {
  const kept = entries.filter(e => e.evaluation_id === "critpt").sort((a, b) => a.source_rank - b.source_rank)[0];
  const rest = entries.filter(e => e !== kept), bare = { ...kept, cost_usd: null }, copy = { ...kept, id: "copy", source_rank: 9999, score_value: -5, cost_usd: 999 };
  for (const pair of [[bare, copy], [copy, bare]]) {
    const { rows } = rankingData("critpt", sourceOf([...pair, ...rest]), [])!;
    const mine = rows.filter(row => row.full === kept.model && row.company === kept.provider);
    assert.deepEqual(mine.map(row => [row.rank, row.score, row.cost]), [[kept.source_rank, kept.score_value, null]]);
  }
});

test("a blank model name is in no ranking and no count, whatever its rank", () => {
  const before = evaluations.map(({ slug }) => rankingData(slug, source, []));
  for (const model of ["", "  ", "\t\n"]) for (const source_rank of [1, 9999]) {
    for (const blank of withRow({ ...entries.find(e => e.evaluation_id === "critpt")!, id: "blank", model, source_rank, cost_usd: .001 }))
      assert.deepEqual(evaluations.map(({ slug }) => rankingData(slug, blank, [])), before);
  }
});
