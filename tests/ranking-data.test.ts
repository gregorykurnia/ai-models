import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Entry, Evaluation } from "../src/lib/contract";
import { getIntelligenceIndexTaskCostMap } from "../src/lib/intelligence-index-costs";
import { aggregateMaster } from "../src/lib/master";
import { rankingData } from "../src/lib/ranking-data";

const { evaluations, entries } = JSON.parse(readFileSync("data/leaderboards.json", "utf8")) as { evaluations: Evaluation[]; entries: Entry[] };
const source = { evaluations, entries, rows: aggregateMaster(evaluations, entries, getIntelligenceIndexTaskCostMap()).rows };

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
  assert.match(rankingData("critpt", { ...source, entries: [], rows: source.rows.map(row => ({ ...row, intelligence_index_cost: null })) }, [])!.costNote, /None of these/);
});
