import { masterIdentityKey, type MasterRow } from "./master";
import { modelName, modelSlug } from "./model-names";

type Ranked = Pick<MasterRow, "model" | "provider" | "source_rank">;
type Personality = { name: string; provider: string };

export type CatalogueModel = {
  key: string; full: string; company: string; name: string; setting: string;
  bracket: string; plain: string; slug: string;
};

/** A source row can arrive with a blank model name. It has no page, so no ranking lists or counts it. */
export const hasName = ({ model }: { model: string }) => !!model.trim();

function duplicates(values: string[]) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return repeated;
}

export function buildCatalogue(ranked: readonly Ranked[], personality: readonly Personality[]) {
  const byKey = new Map<string, CatalogueModel>();
  function add(full: string, company: string) {
    if (!hasName({ model: full })) return;
    const key = masterIdentityKey(company, full);
    if (byKey.has(key)) return;
    const { name, setting, bracket } = modelName(full);
    const plain = modelSlug(name + " " + setting) || "model";
    byKey.set(key, { key, full, company, name, setting, bracket, plain, slug: plain });
  }
  for (const row of [...ranked].sort((a, b) => a.source_rank - b.source_rank || a.model.localeCompare(b.model))) {
    add(row.model, row.provider);
  }
  for (const row of personality) add(row.name, row.provider);

  const models = [...byKey.values()];
  const collisions = duplicates(models.map(m => m.plain));
  const bySlug = new Map<string, CatalogueModel>();
  for (const m of models) {
    if (!bySlug.has(m.plain)) bySlug.set(m.plain, m);
    if (collisions.has(m.plain)) {
      m.setting = m.bracket;
      m.slug = modelSlug(m.name + " " + m.setting) || m.plain;
    }
  }
  // Reserve short URLs first, including the aliases that point to the best rank.
  const shared = duplicates(models.map(m => m.slug));
  for (const m of models) {
    const owner = bySlug.get(m.slug);
    if (shared.has(m.slug) || (owner && owner !== m)) {
      m.slug += "-" + (modelSlug(m.company) || "unknown");
    }
    const base = m.slug;
    let suffix = 2;
    while (bySlug.has(m.slug) && bySlug.get(m.slug) !== m) m.slug = base + "-" + suffix++;
    bySlug.set(m.slug, m);
  }
  return { byKey, bySlug };
}
