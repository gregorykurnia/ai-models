import { buildCatalogue, hasName } from "./catalogue";
import { masterIdentityKey, type MasterRow } from "./master";
import type { PersonalityDataset, PersonalityIndex, PersonalityModel } from "./personality";
import type { StyleLink, VoiceData, VoiceRow } from "./personality-ranking";

/** Slop has one trait, so its style and its trait are one page, which shows the trait. */
const solo = (style: PersonalityIndex) => style.traits.length === 1;

export function voiceLinks({ indexes }: Pick<PersonalityDataset, "indexes">): StyleLink[] {
  return indexes.map(style => ({
    key: solo(style) ? style.traits[0].key : style.key, label: style.label, low: solo(style) && style.traits[0].lower_is_better,
    traits: style.traits.map(({ key, label, lower_is_better }) => ({ key, label, low: lower_is_better })),
  }));
}

/** Every address under /personality/, each once. */
export const voiceKeys = (people: Pick<PersonalityDataset, "indexes">) =>
  [...new Set(voiceLinks(people).flatMap(({ key, traits }) => [key, ...traits.map(trait => trait.key)]))];

/** One style or trait with the models that have a score for it. Null for an unknown key. `ranked`: the rankings' rows, for the models' names and addresses. */
export function voiceData(key: string, ranked: readonly MasterRow[], people: PersonalityDataset): VoiceData | null {
  const { indexes, models, captured_at: captured } = people;
  const style = indexes.find(style => style.key === key && !solo(style));
  const home = style ?? indexes.find(style => style.traits.some(trait => trait.key === key));
  if (!home) return null;
  const trait = style ? undefined : home.traits.find(trait => trait.key === key)!;
  const styles = voiceLinks(people), homeLink = styles[indexes.indexOf(home)];

  const { byKey } = buildCatalogue(ranked.filter(hasName), models), rows = new Map<string, VoiceRow>();
  const read = (m: PersonalityModel) => trait ? m.traits[trait.key]?.elo : m.index_percentiles[key];
  for (const person of models) {
    const value = read(person), model = byKey.get(masterIdentityKey(person.provider, person.name));
    if (value == null || !model || rows.has(model.key)) continue;
    const { key: identity, name, setting, company, full, slug } = model;
    rows.set(identity, { key: identity, name, setting, company, full, slug, value, percentile: trait ? person.traits[trait.key].percentile : null });
  }
  return {
    key, label: trait?.label ?? home.label, about: trait?.definition ?? home.description, low: trait?.lower_is_better ?? false,
    kind: trait ? "trait" : "style", styleKey: homeLink.key, style: trait && !solo(home) ? homeLink : null, styles, rows: [...rows.values()],
    captured, source: trait?.source_url || people.source_url,
  };
}
