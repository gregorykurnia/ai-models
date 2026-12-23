import { buildCatalogue, hasName } from "./catalogue";
import type { Evaluation } from "./contract";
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

type Source = { evaluations: readonly Evaluation[]; rows: readonly MasterRow[] };

/** All a ranking's page needs: its own models with their scores and costs, and the list of evaluations. Null for an unknown one. */
export function rankingData(slug: string, { evaluations, rows: all }: Source, personality: Parameters<typeof buildCatalogue>[1]): RankingData | null {
  const evaluation = evaluations.find(e => e.slug === slug);
  if (!evaluation) return null;
  const rows = all.filter(hasName);
  const { id } = evaluation, { byKey } = buildCatalogue(rows, personality);
  const ranked = rows.filter(row => row.cells[id]);
  const { source, costs, decimals, count } = evaluationCosts(id, rows);
  return {
    slug, name: masterEvaluationLabel(evaluation), kind: evaluation.score_kind, captured: evaluation.captured_at, source: evaluation.source_url,
    costDecimals: decimals,
    costNote: !count ? "None of these models has a published cost."
      : source === id ? ""
      : source === "intelligence-index" ? "This evaluation has no cost of its own, so costs are for one Intelligence Index task."
      : source === "aa-omniscience-index" ? "Costs are for one task in the full Omniscience set." : "", // Briefcase's sub-scores: the same run
    rows: ranked.map(row => {
      const { entry } = row.cells[id], { key, name, setting, company, full, slug } = byKey.get(row.identity_key)!;
      return { key, name, setting, company, full, slug, rank: entry.source_rank, score: entry.score_value, cost: costs.get(row.identity_key) ?? null };
    }).sort((a, b) => a.rank - b.rank),
    evaluations: evaluations.map(e => ({
      slug: e.slug, name: masterEvaluationLabel(e), href: rankingHref(e.slug), models: rows.filter(row => row.cells[e.id]).length,
      average: (aggregateDimensionIds as readonly string[]).includes(e.id),
    })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}
