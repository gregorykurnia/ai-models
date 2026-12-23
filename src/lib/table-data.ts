import { buildCatalogue, hasName, type CatalogueModel } from "./catalogue";
import type { Evaluation } from "./contract";
import { evaluationMetricLabel } from "./evaluation-display";
import { aggregateDimensionIds, masterEvaluationLabel, masterIdentityKey, orderMasterEvaluations, rawAverageRank, type MasterRow } from "./master";
import { evaluationTimePerTask } from "./model-speed";
import type { PersonalityDataset } from "./personality";
import { rankingData } from "./ranking-data";
import { scoreFormat } from "./score-format";
import { scoring, type Column, type TableRow, type Value } from "./table-columns";

type Choice = { view: string; name: string; extra?: number | string };
export type TableData = {
  view: string; name: string; say: string; trait?: boolean;
  evaluations: Choice[]; traits: Choice[]; columns: Column[]; rows: TableRow[];
  master?: { order: string[]; dimensions: number };
};

const timings: Column[] = [{ id: "time_per_task", name: "Time per task" }, { id: "first_answer", name: "First answer" }];
const cost: Column = { id: "cost_usd", name: "Cost per task", format: "cost" };

function identity({ key, slug, name, setting, company, full }: CatalogueModel) {
  return { key, slug, name, setting, company, full };
}

type Source = { evaluations: Evaluation[]; rows: MasterRow[] };
/** Only values for this view cross into the browser. All identities, costs and times use the retained entries. */
export function tableData(view: string, source: Source, people: PersonalityDataset): TableData | null {
  const ranked = source.rows.filter(hasName);
  const ordered = [...source.evaluations].sort((a, b) => masterEvaluationLabel(a).localeCompare(masterEvaluationLabel(b)));
  const evaluations = ordered.map(e => ({ view: e.slug, name: masterEvaluationLabel(e), extra: ranked.filter(r => r.cells[e.id]).length }));
  const traits = people.indexes.flatMap(style => style.traits.map(t => ({
    view: t.key, name: t.label, extra: style.traits.length > 1 ? style.label : undefined,
  })));
  const choices = { evaluations, traits, view };
  const trait = people.indexes.flatMap(s => s.traits).find(t => t.key === view);
  const { byKey } = buildCatalogue(ranked, people.models);

  if (!view) {
    const dimensions = aggregateDimensionIds.length;
    const limit = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][dimensions] ?? dimensions;
    const columns: Column[] = [{ id: "average", name: "Average rank", format: "average", lead: true }, cost, ...timings,
      ...evaluations.map(e => ({ id: e.view, name: e.name, format: "rank" as const }))];
    const rows = ranked.map(row => {
      const average = rawAverageRank(row);
      return { ...identity(byKey.get(row.identity_key)!), ranks: average?.count, values: [
        average?.score ?? null, row.intelligence_index_cost?.cost_usd ?? null, row.speed?.time_per_task_s ?? null,
        row.speed?.first_answer_s ?? null, ...ordered.map(e => row.cells[e.id]?.entry.source_rank ?? null),
      ] };
    });
    return { ...choices, name: "All ranks", columns, rows, master: { order: orderMasterEvaluations(source.evaluations).map(e => e.slug), dimensions },
      say: `Every model’s rank in all ${ordered.length} evaluations. The average covers up to ${limit} of them, and lower is better.` };
  }

  if (view === "personality" || trait) {
    const columns: Column[] = trait ? [
      { id: "percentile", name: "Percentile", format: "percentile", high: true },
      { id: "elo", name: "Elo score", format: "elo", high: !trait.lower_is_better, lead: true },
      { id: "interval", name: "95% interval", format: "interval", high: true },
    ] : people.indexes.map(s => ({ id: s.key, name: s.label, format: "percentile", high: !(s.traits.length === 1 && s.traits[0].lower_is_better) }));
    const rows = new Map<string, TableRow>();
    for (const person of people.models) {
      const model = byKey.get(masterIdentityKey(person.provider, person.name));
      if (!model || rows.has(model.key)) continue;
      const x = person.traits[view], ci = x?.elo_interval;
      const values: Value[] = trait ? [x?.percentile ?? null, x?.elo ?? null, ci ? [ci.lower, ci.upper] : null]
        : columns.map(c => person.index_percentiles[c.id] ?? null);
      rows.set(model.key, { ...identity(model), values });
    }
    return { ...choices, name: trait?.label ?? "Personality", trait: !!trait, columns, rows: [...rows.values()],
      say: trait ? trait.definition + (trait.lower_is_better ? " Lower is better." : "")
        : "How every tested model writes, in percentiles. For Slop, lower is better." };
  }

  const evaluation = ordered.find(e => e.slug === view);
  if (!evaluation) return null;
  const { id, score_kind } = evaluation;
  const ranking = rankingData(view, source, people.models)!;
  const models = new Map(ranked.map(row => [row.identity_key, row]));
  const entries = ranking.rows.map(r => models.get(r.key)!.cells[id].entry);
  const { multiplier, elo, percentage } = scoreFormat(score_kind, ranking.rows.map(m => m.score));
  const interval = entries.some(e => e.confidence_interval_display || e.confidence_interval_high_delta != null);
  const status = entries.some(e => scoring(e.scoring_status));
  const columns: Column[] = [
    { id: "source_rank", name: "Rank", format: "rank" },
    { id: "score_value", name: evaluationMetricLabel(evaluation), format: elo ? "elo" : percentage ? "percentage" : "score", high: true, lead: true },
  ];
  if (interval) columns.push({ id: "confidence_interval_display", name: "95% interval", format: "delta" });
  columns.push({ ...cost, decimals: ranking.costDecimals }, ...timings, { id: "release_date_label", name: "Released", high: true });
  if (status) columns.push({ id: "scoring_status", name: "Scoring" });
  const rows = ranking.rows.map(({ rank, score, cost, ...model }, i) => {
    const row = models.get(model.key)!, entry = entries[i];
    const values: Value[] = [rank, score * multiplier];
    if (interval) {
      const { confidence_interval_low_delta: low, confidence_interval_high_delta: high } = entry;
      values.push(low == null || high == null ? null : [low, high]);
    }
    const released = entry.release_date_label || Object.values(row.cells).find(c => c.entry.release_date_label)?.entry.release_date_label;
    values.push(cost, evaluationTimePerTask(id, row.speed), row.speed?.first_answer_s ?? null, released || null);
    if (status) values.push(scoring(entry.scoring_status));
    return { ...model, values };
  });
  return { ...choices, name: ranking.name, columns, rows,
    say: [`Everything we have on ${ranking.name}.`, ranking.costNote].filter(Boolean).join(" ") };
}
