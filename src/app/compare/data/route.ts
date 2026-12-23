import { gzipSync } from "node:zlib";
import { buildCatalogue } from "@/lib/catalogue";
import type { CompareData } from "@/lib/compare";
import { getMasterDataset } from "@/lib/data";
import { rawAverageRank } from "@/lib/master";
import { getPersonalityDataset } from "@/lib/personality";
import { buildPlannerData } from "@/lib/suitability-data";

export const dynamic = "force-static";
export const revalidate = 300;

export async function GET() {
  const { evaluations, entries, rows } = await getMasterDataset();
  const planner = buildPlannerData(evaluations, entries);
  // Keep the catalogue's disambiguated settings and links separate from what goes into a saved copy.
  const { byKey } = buildCatalogue(rows, getPersonalityDataset().models);
  const ranks = new Map(rows.map(row => [row.identity_key,
    row.cells["intelligence-index"]?.entry.source_rank ?? 500 + (rawAverageRank(row)?.score ?? 900)]));
  const models = planner.candidates.flatMap(candidate => {
    const model = byKey.get(candidate.identity_key!);
    if (!model) return [];
    const { key, slug, name, setting, full, company } = model;
    return [{ id: candidate.model_id, key, slug, name, setting, full, company, order: ranks.get(key)! }];
  }).sort((a, b) => a.order - b.order);
  const body = gzipSync(JSON.stringify({ planner, models } satisfies CompareData));
  return new Response(body, { headers: { "Content-Type": "application/json", "Content-Encoding": "gzip" } });
}
