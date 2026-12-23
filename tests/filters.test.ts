import assert from "node:assert/strict";
import test from "node:test";
import { carryFilters, isFiltering, HEAD_SCRIPT, readFilters, writeFilters } from "../src/lib/filters";

const SORTS = ["score", "cost_usd"];
const read = (text: string) => readFilters(new URLSearchParams(text), SORTS);
const write = (text: string, change: Parameters<typeof writeFilters>[1]) => writeFilters(new URLSearchParams(text), change, SORTS).toString();

test("the address and the filters say the same thing, both ways", () => {
  const text = "q=opus%2C+sol&provider=Z+AI&provider=OpenAI&starred=1&sort=cost_usd&show=75";
  const filters = read(text);
  assert.deepEqual(filters, { query: "opus, sol", companies: new Set(["Z AI", "OpenAI"]), starred: true, sort: "cost_usd", show: 75 });
  assert.equal(write("", filters), text);
  assert.equal(write(text, { query: "", companies: new Set(), starred: false, sort: "score", show: 25 }), "");
});

test("odd addresses fall back to the plain list", () => {
  const plain = { query: "", companies: new Set(), starred: false, sort: "score", show: 25 };
  for (const text of ["", "q=&provider=&starred=0&sort=nope&show=-3", "show=1e9&starred=yes", "show=3", "sort=score&direction=desc&page=2&size=50"]) assert.deepEqual(read(text), plain, text);
  assert.equal(read("q=" + "x".repeat(500)).query.length, 200);
  assert.deepEqual(read("provider=A&provider=A").companies, new Set(["A"]));
  assert.equal(read("show=all").show, Infinity);
  assert.equal(write("q=a", { query: "  " }), "");
});

test("any change but to the rows shown goes back to the first rows, and unknown parts stay", () => {
  assert.equal(write("utm=1&show=100&q=a", { query: "b" }), "utm=1&q=b");
  assert.equal(write("q=a", { show: 50 }), "q=a&show=50");
  assert.equal(write("q=a", { show: Infinity }), "q=a&show=all");
});

test("the choices go along to another list, without the rows shown", () => {
  assert.equal(carryFilters(read("q=opus&show=100&utm=1"), SORTS), "?q=opus");
  assert.equal(carryFilters(read("show=100"), SORTS), "");
});

test("only what can leave rows out counts as filtering", () => {
  for (const text of ["", "q=%2C+%2C", "sort=cost_usd", "show=50"]) assert.equal(isFiltering(read(text)), false, text);
  for (const text of ["q=a", "provider=A", "starred=1"]) assert.equal(isFiltering(read(text)), true, text);
});

/** Runs the head's script at an address, with what an earlier page kept. */
function run(search: string, kept: string | null) {
  const set: string[] = [], root = { dataset: {} as Record<string, string>, style: { setProperty: (_: string, value: string) => set.push(value) } };
  new Function("location", "document", "sessionStorage", HEAD_SCRIPT)({ pathname: "/", search }, { documentElement: root }, { getItem: () => kept });
  return { dataset: root.dataset, height: set[0] };
}

test("the page gets back its height only at the address it was kept for, and damaged values do nothing", () => {
  assert.equal(run("?show=75", '["/?show=75",5400]').height, "5400px");
  for (const kept of [null, "", "null", "{", '["/",5400]']) assert.equal(run("?show=75", kept).height, undefined, String(kept));
});

test("the head's script marks every address whose built list would be wrong", () => {
  const marks = (search: string) => "filtered" in run(search, null).dataset;
  for (const search of ["?q=opus", "?%71=opus", "?provider=&%70rovider=Z+AI", "?utm=1&provider=Z+AI", "?show=50&starred=1", "?sort=cost_usd"]) assert.equal(marks(search), true, search);
  for (const search of ["", "?show=50", "?q=", "?faq=1", "?utm=1"]) assert.equal(marks(search), false, search);
});
