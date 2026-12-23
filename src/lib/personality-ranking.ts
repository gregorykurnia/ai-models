import { modelSearch } from "./model-names";

/** `value`: a style's percentile, or a trait's Elo, which comes with its percentile. */
export type VoiceRow = {
  key: string; name: string; setting: string; company: string; full: string; slug: string;
  value: number; percentile: number | null;
};

/** `low`: less of it is better, so its list starts with the least. */
export type VoiceLink = { key: string; label: string; low: boolean };
export type StyleLink = VoiceLink & { traits: VoiceLink[] };

/** All a page of one style or trait needs. `style`: the style a trait is part of, null for a style and for Slop. */
export type VoiceData = VoiceLink & {
  kind: "style" | "trait"; about: string; styleKey: string; style: VoiceLink | null; styles: StyleLink[]; rows: VoiceRow[];
  captured: string; source: string;
};

const HOME = "expressiveness";
export const personalityHref = (key: string) => key === HOME ? "/personality" : `/personality/${key}`;

/** The orders of a page. The second is the flipped one, whichever way that is. */
export const voiceSorts = (low: boolean) => low ? [["score", "Least first"], ["least", "Most first"]] as const : [["score", "Most first"], ["least", "Least first"]] as const;

// An Elo can be below zero, and -0.4 would read "-0".
const whole = (value: number) => (Math.round(value) || 0).toLocaleString("en-US").replace("-", "−");
const label = (m: VoiceRow) => (m.name + " " + m.setting).trim();

type Filters = { query?: string; companies?: ReadonlySet<string>; stars?: ReadonlySet<string>; flipped?: boolean; limit?: number };

/** Ordered on the source's value. A place is by the number shown, so models that read the same share one. */
export function voiceRanking(rows: readonly VoiceRow[], low: boolean, { query = "", companies, stars, flipped = false, limit = 25 }: Filters = {}) {
  const sign = low !== flipped ? 1 : -1;
  const all = [...rows].sort((a, b) => sign * (a.value - b.value) || label(a).localeCompare(label(b)));
  const places = new Map<VoiceRow, number>();
  all.forEach((m, i) => places.set(m, i && whole(all[i - 1].value) === whole(m.value) ? places.get(all[i - 1])! : i + 1));
  const top = all[0], span = top ? Math.abs(top.value - all[Math.min(24, all.length - 1)].value) : 0;
  const matches = modelSearch(all, query);
  const list = all.filter(m => matches(m) && (!companies?.size || companies.has(m.company)) && (!stars || stars.has(m.key)));
  function display(m: VoiceRow) {
    const delta = Math.abs(top.value - m.value), behind = Math.abs(Math.round(top.value) - Math.round(m.value));
    // When the first 25 tie, any other value is already outside the slope.
    const distance = !delta ? 0 : span ? delta / span : 2;
    return { ...m, place: places.get(m)!, distance, beyond: distance > 1, first: m === top,
      behind: behind ? whole(behind) : "less than 1", valueText: whole(m.value), percentileText: m.percentile === null ? "" : whole(m.percentile) };
  }
  const shown = list.slice(0, limit).map(display);
  return { shown, total: all.length, count: list.length, reference: shown.length && list[0] !== top ? display(top) : null, first: all.filter(m => places.get(m) === 1) };
}

/** The sentence under the title: what is judged, and who shows the most or the least of it. */
export function voiceSentence({ about, low, rows }: Pick<VoiceData, "about" | "low" | "rows">, flipped: boolean) {
  const { first } = voiceRanking(rows, low, { flipped });
  const what = /[.?!]$/.test(about) ? about : `${about}.`;
  if (!first.length) return `${what} No model has a score for this yet.`;
  const who = first.length === 1 ? `${label(first[0])} shows` : first.length === 2 ? `${label(first[0])} and ${label(first[1])} show` : `${first.length} models show`;
  const least = low !== flipped;
  return `${what} ${who} the ${least ? "least" : "most"}${low && least ? ", and less is better here" : ""}. This is judged from their writing, separately from the rankings.`;
}
