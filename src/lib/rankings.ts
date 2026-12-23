import { modelSearch } from "./model-names";
import { scoreFormat } from "./score-format";

export type RankingRow = {
  key: string; name: string; setting: string; company: string; full: string; slug: string;
  rank: number; score: number; cost: number | null;
};

type Filters = {
  query?: string;
  companies?: ReadonlySet<string>;
  stars?: ReadonlySet<string>;
  order?: "score" | "cost";
  limit?: number;
};

export function ranking(rows: readonly RankingRow[], kind: string, filters: Filters = {}) {
  const label = (m: RankingRow) => m.name + " " + m.setting;
  const all = [...rows].sort((a, b) => a.rank - b.rank || label(a).localeCompare(label(b)));
  const leader = all[0];
  const format = scoreFormat(kind, all.map(m => m.score));
  const span = leader ? leader.score - all[Math.min(24, all.length - 1)].score : 0;
  const flat = filters.order === "cost";
  const matches = modelSearch(all, filters.query ?? "");
  const list = all.filter(m => matches(m) && (!filters.companies?.size || filters.companies.has(m.company))
    && (!filters.stars || filters.stars.has(m.key)));
  if (flat) list.sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity) || a.rank - b.rank);
  function display(m: RankingRow) {
    const delta = leader.score - m.score;
    // When the first 25 tie, any lower score is already outside the slope.
    const distance = flat || !delta ? 0 : span ? delta / span : 2;
    return { ...m, distance, beyond: distance > 1, first: !flat && m === leader,
      behind: format.gap(leader.score, m.score), scoreText: format.score(m.score) };
  }
  const shown = list.slice(0, filters.limit ?? 25).map(display);
  return {
    shown, total: all.length, count: list.length, missingCosts: list.filter(m => m.cost == null).length,
    reference: !flat && shown.length && list[0] !== leader ? display(leader) : null,
    leader, lead: all.length > 1 ? format.gap(leader.score, all[1].score) : null,
  };
}

/** The sentence under a ranking's title: who leads and by how much, or who shares first place. Empty for an empty ranking. */
export function leadSentence(rows: readonly RankingRow[], kind: string) {
  const { leader, lead, total } = ranking(rows, kind);
  if (!leader) return "";
  const label = (m: RankingRow) => (m.name + " " + m.setting).trim();
  if (lead === null) return `${label(leader)} is the only model ranked here.`;
  const dots = " Dots further right are further behind.";
  const level = rows.filter(m => m.score === leader.score);
  if (level.length > 1) {
    const second = level.find(m => m !== leader)!;
    return (level.length === 2 ? `${label(leader)} and ${label(second)} share first place.` : `${level.length} models share first place.`)
      + (level.length < total ? dots : "");
  }
  const { percentage } = scoreFormat(kind, []);
  const gap = lead === "0" ? "less than 1" : lead; // an Elo lead under half a point
  return `${label(leader)} leads by ${gap} ${percentage ? "percentage point" : "point"}${/(^| )1$/.test(gap) ? "" : "s"}.${dots}`;
}
