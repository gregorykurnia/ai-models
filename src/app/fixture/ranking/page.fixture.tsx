import Ranking from "@/atlas/ranking";
import { getMasterDataset } from "@/lib/data";
import { rankingData } from "@/lib/ranking-data";
import twelve from "../../../../tests/fixtures/ranking-twelve.json";

/** Twelve models, two tied for first, no costs, and one name that needs its whole bracket. Only with SITE_FIXTURES=1. */
export default async function Page() {
  const { evaluations } = rankingData("critpt", await getMasterDataset(), [])!;
  return <Ranking data={{
    ...twelve, slug: "fixture", kind: "percentage", captured: "2026-12-22", source: "https://artificialanalysis.ai/", costDecimals: 2,
    costNote: "None of these models has a published cost.",
    rows: twelve.rows.map((row, i) => ({ ...row, key: `fixture-${i}`, slug: `fixture-${i}`, full: `${row.name} (${row.setting})`, cost: null })),
    evaluations: [...evaluations, { slug: "fixture", name: twelve.name, href: "/fixture/ranking", models: twelve.rows.length, average: false }].sort((a, b) => a.name.localeCompare(b.name)),
  }} />;
}
