import { buildCatalogue, hasName } from "./catalogue";
import type { Evaluation } from "./contract";
import { evaluationCosts } from "./evaluation-costs";
import { aggregateDimensionIds, averageMasterRank, masterEvaluationLabel, orderMasterEvaluations, type MasterRow } from "./master";
import type { PersonalityDataset } from "./personality";
import { rankingHref } from "./ranking-data";
import { formatCost } from "./score-format";

export type RankingTarget = { slug: string; name: string; href: string };
export type Settings = RankingTarget & { others: { slug: string; setting: string; rank: number; cost: string }[] };
type Source = { evaluations: readonly Evaluation[]; rows: readonly MasterRow[] };

function writing(key: string, people: PersonalityDataset) {
  const voice = people.models.find(m => m.identity_key === key);
  if (!voice) return null;
  const lines = people.indexes.flatMap(style => {
    const solo = style.traits.length === 1;
    const value = voice.index_percentiles[style.key];
    const lines = value == null ? [] : [{
      key: style.key, label: style.label, value, low: solo && style.traits[0].lower_is_better, about: style.description, deep: false,
    }];
    if (!solo) for (const trait of style.traits) {
      const score = voice.traits[trait.key]?.percentile;
      if (score != null) lines.push({ key: trait.key, label: trait.label, value: score, low: trait.lower_is_better, about: "", deep: true });
    }
    return lines;
  });
  return { lines, models: people.models.length, traits: people.indexes.reduce((sum, style) => sum + style.traits.length, 0) };
}

/** Rounded down, so only a model that beats every other reads 100%. 29 of 100 is 28.999999999999996 in floating point. */
export const beatenPercent = (share: number) => Math.floor(share * 100 + 1e-9);

/** Build only one profile. Other settings can follow the last ranking in this tab without another read. */
export function modelData(slug: string, source: Source, people: PersonalityDataset) {
  const rows = source.rows.filter(hasName);
  const { byKey, bySlug } = buildCatalogue(rows, people.models);
  const model = bySlug.get(slug);
  if (!model) return null;
  const row = rows.find(r => r.identity_key === model.key);
  const siblings = rows.filter(r => {
    const other = byKey.get(r.identity_key)!;
    return other.key !== model.key && other.name === model.name && other.company === model.company;
  });
  const settings: Settings[] = [], missing: string[] = [];
  const places: (RankingTarget & { rank: number; total: number; beaten: number; distance: number; inAverage: boolean })[] = [];
  const indexCost = row?.intelligence_index_cost?.cost_usd;
  let cost = indexCost == null ? null : { name: "", value: formatCost(indexCost) };
  let mostCosts = 0, released = null, mostSettings = 0;
  let fallback: RankingTarget = { slug: "intelligence-index", name: "Intelligence Index", href: "/" };
  for (const evaluation of orderMasterEvaluations(source.evaluations)) {
    const { id, slug } = evaluation, name = masterEvaluationLabel(evaluation);
    const target = { slug, name, href: rankingHref(slug) };
    const entry = row?.cells[id]?.entry;
    if (entry) {
      released = entry.release_date_label || released;
      const ranked = rows.filter(r => r.cells[id]);
      const rank = entry.source_rank, total = ranked.length;
      const beaten = total === 1 ? 1 : ranked.filter(r => r.cells[id].entry.source_rank > rank).length / (total - 1);
      const inAverage = aggregateDimensionIds.some(dimension => dimension === id);
      places.push({ ...target, rank, total, beaten, distance: rank === 1 ? 0 : 1 - beaten, inAverage });
    } else missing.push(name);

    const kin = siblings.filter(r => r.cells[id]);
    if (!kin.length && (indexCost != null || entry?.cost_usd == null)) continue;
    const { costs, count, decimals, source: from } = evaluationCosts(id, rows);
    if (indexCost == null && from === id && count > mostCosts && entry?.cost_usd != null) {
      mostCosts = count;
      cost = { name, value: formatCost(entry.cost_usd, decimals) };
    }
    if (!kin.length) continue;
    const others = kin.map(r => {
      const { slug, setting } = byKey.get(r.identity_key)!;
      return { slug, setting, rank: r.cells[id].entry.source_rank, cost: formatCost(costs.get(r.identity_key), decimals) };
    }).sort((a, b) => a.rank - b.rank).slice(0, 6);
    settings.push({ ...target, others });
    const countSettings = kin.length + Number(!!entry);
    if (id === "intelligence-index" || countSettings > mostSettings) {
      fallback = target;
      mostSettings = id === "intelligence-index" ? Infinity : countSettings;
    }
  }
  places.sort((a, b) => a.distance - b.distance || a.rank - b.rank);
  return {
    model, places, missing, settings, fallback, cost, released, speed: row?.speed,
    average: row && averageMasterRank(row), dimensions: aggregateDimensionIds.length, voice: writing(model.key, people),
  };
}

export type ModelData = NonNullable<ReturnType<typeof modelData>>;
