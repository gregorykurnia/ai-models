import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Entry, Evaluation } from "../src/lib/contract";
import { readFilters, writeFilters } from "../src/lib/filters";
import { getIntelligenceIndexTaskCostMap } from "../src/lib/intelligence-index-costs";
import { aggregateMaster, masterLeaderboardCsv } from "../src/lib/master";
import { getModelSpeedMap } from "../src/lib/model-speed";
import { getPersonalityDataset } from "../src/lib/personality";
import { display, pickColumns, tableOptions, tableRows } from "../src/lib/table-columns";
import { tableCsv } from "../src/lib/table-csv";
import { tableData, type TableData } from "../src/lib/table-data";

const { evaluations, entries } = JSON.parse(readFileSync("data/leaderboards.json", "utf8")) as { evaluations: Evaluation[]; entries: Entry[] };
const people = getPersonalityDataset();
const source = { evaluations, ...aggregateMaster(evaluations, entries, getIntelligenceIndexTaskCostMap(), getModelSpeedMap()) };
const ranks = tableData("", source, people)!;
const sorted = (data: TableData, sort: string, direction: "desc" | "asc" = "asc") =>
  tableRows(data.rows, data.columns, { query: "", companies: new Set(), starred: false, sort, direction, show: 50 }, new Set()).list;

test("each trait has a distinct address and all four views have a cell for every heading", () => {
  const views = ["personality", ...evaluations.map(e => e.slug), ...people.indexes.flatMap(s => s.traits.map(t => t.key))];
  assert.equal(new Set(views).size, views.length);
  assert.equal(tableData("nope", source, people), null);
  for (const view of ["", ...views]) {
    const data = tableData(view, source, people)!;
    assert.ok(data.rows.length && data.rows.every(row => row.values.length === data.columns.length), view);
    assert.equal(new Set(data.rows.map(r => r.key)).size, data.rows.length);
    if (view) {
      const csv = tableCsv(data, data.rows);
      assert.ok(csv.includes(data.columns[0].name));
      assert.equal(csv.split("\r\n").length, data.rows.length + 2);
    }
  }
});

test("all ranks CSV matches master byte for byte, in the same filtered order beyond the first 50", () => {
  const byKey = new Map(source.rows.map(r => [r.identity_key, r]));
  for (const list of [sorted(ranks, "average"), sorted(ranks, "cost_usd", "desc").filter(row => row.company !== "Google")]) {
    assert.ok(list.length > 50);
    assert.equal(tableCsv(ranks, list), masterLeaderboardCsv(list.map(row => byKey.get(row.key)!), evaluations));
  }
});

test("table sorting and export use numeric intervals and consistent scoring, including blanks and both estimate labels", () => {
  const evaluation = evaluations.find(e => e.id === "briefcase-v1-1")!;
  const inputs = entries.filter(e => e.evaluation_id === evaluation.id).slice(0, 5).map((e, i) => ({
    ...e, scoring_status: ["Independently scored", "Estimated", "Estimate pending", " ", null][i],
    confidence_interval_low_delta: i === 4 ? null : -120, confidence_interval_high_delta: [100, -2, 90, 10, null][i],
    confidence_interval_display: i === 4 ? null : "-120 / +1",
  }));
  const data = tableData(evaluation.slug, { evaluations, ...aggregateMaster(evaluations, inputs) }, people)!;
  const index = data.columns.findIndex(c => c.id === "confidence_interval_display");
  const list = sorted(data, "confidence_interval_display");
  assert.deepEqual(list.map(row => display(data.columns[index], row.values[index])),
    ["−120.0 / −2.0", "−120.0 / +10.0", "−120.0 / +90.0", "−120.0 / +100.0", "–"]);
  assert.deepEqual(list.map(row => display(data.columns.at(-1)!, row.values.at(-1)!)), ["Estimate", "–", "Estimate", "Independent", "–"]);
  assert.deepEqual(sorted(data, "confidence_interval_display", "desc"), [...list.slice(0, 4).reverse(), list[4]]);
  const lines = tableCsv(data, list).split("\r\n");
  for (const [i, value] of [-2, 10, 90, 100].entries()) assert.ok(lines[i + 1].includes(`,-120 / ${value},`));
  assert.deepEqual(lines.slice(1, 6).map(line => line.split(",").at(-1)), ["Estimate", "", "Estimate", "Independent", ""]);
});

test("blank models disappear, a repeated identity keeps the first price, long quoted names survive export", () => {
  const evaluation = evaluations.find(e => e.id === "terminal-bench-4-1")!;
  const one = { ...entries.find(e => e.evaluation_id === evaluation.id)!, model: 'Big, "name" ' + "X".repeat(200), cost_usd: 0.12341, source_rank: 1 };
  const inputs = [one, { ...one, model: one.model.toLowerCase(), cost_usd: 9, source_rank: 2 }, { ...one, model: "   " }];
  const data = tableData(evaluation.slug, { evaluations, ...aggregateMaster(evaluations, inputs) }, people)!;
  assert.equal(data.rows.length, 1);
  assert.match(tableCsv(data, data.rows), /"Big, ""name"" X{200}".*,0\.12341,/);
});

test("filters keep a table's 50-row step and direction across changes, with invalid values ignored", () => {
  const sorts = ["average", "model"];
  const params = new URLSearchParams("sort=model&direction=desc&show=100");
  const read = (p: URLSearchParams) => readFilters(p, sorts, tableOptions);
  const next = read(writeFilters(params, { query: "a" }, sorts, tableOptions));
  assert.equal(next.show, 50);
  assert.equal(next.direction, "desc");
  assert.equal(read(writeFilters(params, { direction: undefined }, sorts, tableOptions)).direction, undefined);
  assert.equal(read(new URLSearchParams("sort=nope&direction=desc")).direction, undefined);
});

test("picked evaluations show only their columns and average, leaving blanks out", () => {
  const picks = ["critpt", "terminal-bench-4-1", "intelligence-index"].map(id => ranks.columns.find(c => c.id === id)!.id);
  const table = pickColumns(ranks.rows, ranks.columns, [...picks, "nope"]);
  assert.equal(table.picked, 3);
  assert.deepEqual(table.columns.map(c => c.id).filter(id => picks.includes(id)).sort(), [...picks].sort());
  assert.equal(table.columns.filter(c => c.format === "rank").length, 3);
  const seen = new Set<number>();
  table.rows.forEach((row, i) => {
    const before = ranks.rows[i], value = (id: string) => before.values[ranks.columns.findIndex(c => c.id === id)];
    const given = picks.map(value).filter(v => v !== null) as number[];
    seen.add(given.length);
    assert.equal(row.ranks, given.length);
    assert.equal(row.values[0], given.length ? given.reduce((a, b) => a + b, 0) / given.length : null);
    table.columns.slice(1).forEach((c, j) => assert.equal(row.values[j + 1], value(c.id)));
  });
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3], "the data has models with some, all and none of the three");
  assert.equal(pickColumns(ranks.rows, ranks.columns, ["nope"]).rows, ranks.rows);
  const order = sorted({ ...ranks, ...table }, "average").map(row => row.values[0]);
  assert.ok(order.indexOf(null) > 0 && order.slice(order.indexOf(null)).every(v => v === null), "models with none of them come last");
  const lines = tableCsv({ ...ranks, ...table, master: undefined }, table.rows).split("\r\n");
  assert.ok(lines[0].startsWith("\ufeffModel,Provider,Average rank,"));
  assert.equal(lines.length, ranks.rows.length + 2);
});

test("picks stay in the address through other changes, and only on the table", () => {
  const params = new URLSearchParams("pick=critpt&pick=critpt&pick=economics-index");
  assert.deepEqual(readFilters(params, ["average"], tableOptions).picks, ["critpt", "economics-index"]);
  assert.equal(readFilters(params, ["rank"]).picks, undefined);
  assert.equal(writeFilters(params, { query: "a" }, ["average"], tableOptions).toString(), "q=a&pick=critpt&pick=economics-index");
  assert.equal(writeFilters(params, { picks: [] }, ["average"], tableOptions).toString(), "");
});
