import { buildCatalogue } from "./catalogue";
import type { Entry, Evaluation } from "./contract";
import { evaluationCosts } from "./evaluation-costs";
import { aggregateDimensionIds, masterEvaluationLabel, type MasterRow } from "./master";
import type { RankingRow } from "./rankings";

export type RankingLink = { slug: string; name: string; href: string; models: number; average: boolean };
export type RankingData = {
  slug: string; name: string; kind: string; captured: string; source: string | null;
  costDecimals: number; costNote: string; rows: RankingRow[]; evaluations: RankingLink[];
};

const HOME = "intelligence-index";
export const rankingHref = (slug: string) => slug === HOME ? "/" : `/leaderboards/${slug}`;

type Source = { evaluations: readonly Evaluation[]; entries: readonly Entry[]; rows: readonly MasterRow[] };

/** All a ranking's page needs: its own models with their scores and costs, and the list of evaluations. Null for an unknown one. */
export function rankingData(slug: string, { evaluations, entries, rows }: Source, personality: Parameters<typeof buildCatalogue>[1]): RankingData | null {
  const evaluation = evaluations.find(e => e.slug === slug);
  if (!evaluation) return null;
  const { id } = evaluation, { byKey } = buildCatalogue(rows, personality);
  const ranked = rows.filter(row => row.cells[id]);
  const { source, costs, decimals, count } = evaluationCosts(id, entries, ranked.map(row => row.identity_key),
    new Map(rows.map(row => [row.identity_key, row.intelligence_index_cost?.cost_usd ?? null])));
  return {
    slug, name: masterEvaluationLabel(evaluation), kind: evaluation.score_kind, captured: evaluation.captured_at, source: evaluation.source_url,
    costDecimals: decimals,
    costNote: !count ? "None of these models has a published cost."
      : source === id ? ""
      : source === "intelligence-index" ? "This evaluation has no cost of its own, so costs are for one Intelligence Index task."
      : source === "aa-omniscience-index" ? "Costs are for one task in the full Omniscience set." : "", // Briefcase's sub-scores: the same run
    rows: ranked.map((row, i) => {
      const { entry } = row.cells[id], { key, name, setting, company, full, slug } = byKey.get(row.identity_key)!;
      return { key, name, setting, company, full, slug, rank: entry.source_rank, score: entry.score_value, cost: costs[i] };
    }).sort((a, b) => a.rank - b.rank),
    evaluations: evaluations.map(e => ({
      slug: e.slug, name: masterEvaluationLabel(e), href: rankingHref(e.slug), models: rows.filter(row => row.cells[e.id]).length,
      average: (aggregateDimensionIds as readonly string[]).includes(e.id),
    })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
