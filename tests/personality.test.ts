import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import DataPage from "../src/app/about/data/page";
import { getMasterDataset } from "../src/lib/data";
import { day } from "../src/lib/day";
import { aggregateDimensionIds, masterEvaluationLabel, masterIdentityKey } from "../src/lib/master";
import { modelData } from "../src/lib/model-data";
import { display } from "../src/lib/table-columns";
import { formatPercentile, getPersonalityDataset, type PersonalityDataset, type PersonalityModel } from "../src/lib/personality";
import { voiceData, voiceKeys, voiceLinks } from "../src/lib/personality-data";
import { personalityHref, voiceRanking, voiceSentence, voiceSorts, type VoiceRow } from "../src/lib/personality-ranking";

const dataset = getPersonalityDataset();

const { evaluations, rows: ranked } = await getMasterDataset();

test("About the data takes its numbers from the data, and its one hand-written sentence is about the newest copy", async () => {
  const text = renderToStaticMarkup(await DataPage()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const newest = day(evaluations.map(evaluation => evaluation.captured_at).sort().at(-1)!);
  const averaged = evaluations.filter(({ id }) => (aggregateDimensionIds as readonly string[]).includes(id)).map(masterEvaluationLabel);
  assert.equal(averaged.length, 9);
  assert.ok(text.includes(`The average covers nine of the ${evaluations.length} evaluations: `));
  for (const name of averaged) assert.ok(text.includes(name), name);
  assert.ok(text.includes("The four Briefcase rankings share one cost"));
  assert.ok(text.includes("SWE-Atlas QnA has no cost of its own, so it shows the cost of one Intelligence Index task."));
  assert.ok(text.includes(`compares a model with the ${dataset.models.length} tested`));
  assert.ok(text.includes("gives models 900 prompts") && text.includes("each of 30 traits, grouped into 8 styles"));
  assert.ok(text.includes(`This copy is from ${newest}.`));
  assert.ok(text.includes(`The ${newest.replace(/ \d{4}$/, "")} copy added`), "update LAST_COPY in src/app/about/data/page.tsx");
});

test("percentiles and Elo read as whole numbers in the table, a missing one as a dash", () => {
  assert.equal(formatPercentile(80.4), "80");
  assert.equal(formatPercentile(80.6), "81");
  assert.equal(formatPercentile(null), "—");
  const elo = { id: "elo", name: "Elo", format: "elo" } as const;
  const interval = { id: "interval", name: "Interval", format: "interval" } as const;
  assert.equal(display(elo, 1268.34), "1,268");
  assert.equal(display(elo, null), "–");
  assert.equal(display(interval, [1268.2, 1316.9]), "1,268 to 1,317");
  assert.equal(display(interval, null), "–");
});

test("8 styles and 30 traits have 37 addresses: Slop's style and trait share one", () => {
  const keys = voiceKeys(dataset), traits = dataset.indexes.flatMap(style => style.traits);
  assert.equal(dataset.indexes.length, 8);
  assert.equal(traits.length, 30);
  assert.equal(keys.length, 37);
  assert.deepEqual(new Set(keys), new Set([...dataset.indexes, ...traits].map(({ key }) => key)));
  for (const key of keys) assert.match(key, /^[a-zA-Z]+$/);
  assert.equal(personalityHref("expressiveness"), "/personality");
  assert.equal(personalityHref("slop"), "/personality/slop");
});

test("every address has its name, its words and every model with a score", () => {
  for (const key of voiceKeys(dataset)) {
    const data = voiceData(key, ranked, dataset)!, style = dataset.indexes.find(style => style.key === key), trait = dataset.indexes.flatMap(style => style.traits).find(trait => trait.key === key);
    assert.equal(data.label, (trait ?? style)!.label);
    assert.equal(data.about, trait?.definition ?? style!.description);
    assert.equal(data.kind, trait ? "trait" : "style");
    assert.equal(data.rows.length, dataset.models.filter(m => (trait ? m.traits[key]?.elo : m.index_percentiles[key]) != null).length, key);
    assert.equal(new Set(data.rows.map(row => row.slug)).size, data.rows.length, key);
    assert.ok(data.source.startsWith("https://artificialanalysis.ai/"));
  }
  for (const key of ["", "nope", "Warmth", "constructor", "__proto__"]) assert.equal(voiceData(key, ranked, dataset), null, key);
});

test("only Slop and Sycophantic start with the least", () => {
  assert.deepEqual(voiceKeys(dataset).filter(key => voiceData(key, ranked, dataset)!.low).sort(), ["slop", "sycophantic"]);
  assert.deepEqual([...new Set(voiceLinks(dataset).flatMap(style => [style, ...style.traits]).filter(each => each.low).map(each => each.key))].sort(), ["slop", "sycophantic"]);
  assert.deepEqual(voiceSorts(true).map(([, name]) => name), ["Least first", "Most first"]);
  assert.deepEqual(voiceSorts(false).map(([, name]) => name), ["Most first", "Least first"]);
});

test("a trait names the style it is part of; a style and Slop stand on their own", () => {
  const at = (key: string) => { const { styleKey, style } = voiceData(key, ranked, dataset)!; return [styleKey, style?.label]; };
  assert.deepEqual(at("sycophantic"), ["transparency", "Transparency"]);
  assert.deepEqual(at("warmth"), ["warmth", undefined]);
  assert.deepEqual(at("slop"), ["slop", undefined]);
});

test("models have the same name, address and star here as on their own page, also without a ranking", () => {
  for (const row of voiceData("warmth", ranked, dataset)!.rows) {
    const { model } = modelData(row.slug, { evaluations, rows: ranked }, dataset)!;
    assert.deepEqual([row.key, row.name, row.setting, row.company], [model.key, model.name, model.setting, model.company]);
  }
});

const rows = (...values: number[]): VoiceRow[] => values.map((value, i) => ({ key: `k${i}`, name: `Model ${i}`, setting: "", company: i % 2 ? "Odd" : "Even", full: `Model ${i}`, slug: `model-${i}`, value, percentile: 50 }));
const about = "Is it warm?";

test("the order follows the source's value, and models that read the same share a place", () => {
  const { shown } = voiceRanking(rows(80.4, 90, 80.6, 79.6, 12), false);
  assert.deepEqual(shown.map(m => [m.name, m.place, m.valueText]), [["Model 1", 1, "90"], ["Model 2", 2, "81"], ["Model 0", 3, "80"], ["Model 3", 3, "80"], ["Model 4", 5, "12"]]);
  const least = voiceRanking(rows(80.4, 90, 80.6, 79.6, 12), false, { flipped: true });
  assert.deepEqual(least.shown.map(m => [m.name, m.place]), [["Model 4", 1], ["Model 3", 2], ["Model 0", 2], ["Model 2", 4], ["Model 1", 5]]);
  const low = voiceRanking(rows(3, 1, 2), true);
  assert.deepEqual(low.shown.map(m => m.name), ["Model 1", "Model 2", "Model 0"]);
  assert.deepEqual(voiceRanking(rows(3, 1, 2), true, { flipped: true }).shown.map(m => m.name), ["Model 0", "Model 2", "Model 1"]);
});

test("every real page is in the raw order both ways, and its dots only move right", () => {
  for (const key of voiceKeys(dataset)) for (const flipped of [false, true]) {
    const data = voiceData(key, ranked, dataset)!, { shown } = voiceRanking(data.rows, data.low, { flipped, limit: Infinity });
    const least = data.low !== flipped;
    shown.forEach((m, i) => {
      if (!i) return assert.ok(m.first && m.distance === 0 && m.place === 1);
      assert.ok(least ? m.value >= shown[i - 1].value : m.value <= shown[i - 1].value, key);
      assert.ok(m.distance >= shown[i - 1].distance && m.place >= shown[i - 1].place, key);
      assert.equal(m.beyond, i > 24 && m.value !== shown[24].value, key);
    });
  }
});

test("below zero has a real minus, nothing reads -0, and a gap that rounds to none says so", () => {
  const { shown } = voiceRanking(rows(-577.13, 2118.04, -0.3), false);
  assert.deepEqual(shown.map(m => m.valueText), ["2,118", "0", "−577"]);
  assert.equal(shown[2].behind, "2,695");
  const close = voiceRanking(rows(...Array.from({ length: 25 }, () => 10), 9.8), false).shown.length;
  assert.equal(close, 25);
  assert.equal(voiceRanking(rows(...Array.from({ length: 25 }, () => 10), 9.8), false, { limit: 30 }).shown[25].behind, "less than 1");
});

test("a filter keeps places and distances, and pins the first model it leaves out", () => {
  const all = voiceRanking(rows(5, 4, 3, 2), false), odd = voiceRanking(rows(5, 4, 3, 2), false, { companies: new Set(["Odd"]) });
  assert.deepEqual(odd.shown, all.shown.filter(m => m.company === "Odd"));
  assert.equal(odd.reference?.name, "Model 0");
  assert.equal(all.reference, null);
  assert.deepEqual(voiceRanking(rows(5, 4, 3), false, { stars: new Set() }), { ...voiceRanking(rows(5, 4, 3), false), shown: [], count: 0 });
  assert.deepEqual(voiceRanking(rows(5, 4, 3), false, { query: "model 1, model 2" }).shown.map(m => m.name), ["Model 1", "Model 2"]);
});

test("the sentence names who comes first in both orders, and says less is better only for Slop and Sycophantic", () => {
  for (const key of voiceKeys(dataset)) for (const flipped of [false, true]) {
    const data = voiceData(key, ranked, dataset)!, say = voiceSentence(data, flipped), { shown } = voiceRanking(data.rows, data.low, { flipped });
    assert.ok(say.startsWith(data.about), say);
    assert.ok(say.includes(shown[0].name), say);
    assert.ok(say.includes(data.low !== flipped ? "the least" : "the most"), say);
    assert.equal(say.includes("less is better"), data.low && !flipped, say);
  }
  const say = (low: boolean, ...values: number[]) => voiceSentence({ about, low, rows: rows(...values) }, false);
  const end = " This is judged from their writing, separately from the rankings.";
  assert.equal(say(false, 9, 7), `${about} Model 0 shows the most.${end}`);
  assert.equal(say(true, 9, 7), `${about} Model 1 shows the least, and less is better here.${end}`);
  assert.equal(say(false, 9.2, 9.1, 7), `${about} Model 0 and Model 1 show the most.${end}`);
  assert.equal(say(false, 9, 9, 9), `${about} 3 models show the most.${end}`);
  assert.equal(say(false), `${about} No model has a score for this yet.`);
  assert.ok(voiceSentence({ about: "Friendly", low: false, rows: rows(1) }, false).startsWith("Friendly. Model 0"));
});

test("odd data: a missing score, a blank name and a repeated model leave the rest alone", () => {
  const model = (name: string, warmth: number | null, elo: number | null): PersonalityModel => ({
    name, provider: "Fixture", identity_key: masterIdentityKey("Fixture", name), index_percentiles: { warmth },
    traits: elo === null ? {} : { sincere: { percentile: null, elo, elo_interval: null } },
  });
  const trait = { key: "sincere", label: "Sincere", definition: about, lower_is_better: false, source_url: "" };
  const odd: PersonalityDataset = {
    captured_at: "2026-11-19T07:36:14.917Z", source_url: "https://example.test",
    indexes: [{ key: "warmth", label: "Warmth", description: "Warm", question_count: 1, traits: [trait, { ...trait, key: "friendly", label: "Friendly" }] }],
    models: [model("Bravo", 40, null), model("  ", 99, 99), model("Alpha (High)", null, 70), model("bravo", 10, 5), model(`${"Long ".repeat(60)}name`, 1, 2)],
  };
  assert.deepEqual(voiceData("warmth", [], odd)!.rows.map(row => [row.name.slice(0, 5), row.value]), [["Bravo", 40], ["Long ", 1]]);
  const sincere = voiceData("sincere", [], odd)!;
  assert.deepEqual(sincere.rows.map(row => [row.name.slice(0, 5), row.setting, row.value]), [["Alpha", "High", 70], ["Bravo", "", 5], ["Long ", "", 2]]);
  assert.equal(sincere.source, "https://example.test");
  assert.equal(voiceRanking(sincere.rows, false).shown[0].percentileText, "");
  assert.deepEqual(voiceData("friendly", [], odd)!.rows, []);
});
