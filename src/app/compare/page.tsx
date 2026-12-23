import Compare from "@/atlas/compare";
import { hasName } from "@/lib/catalogue";
import { getMasterDataset } from "@/lib/data";
import { masterEvaluationLabel } from "@/lib/master";
import { rankingHref } from "@/lib/ranking-data";

export const revalidate = 300;
export const metadata = { title: "Compare models" };

export default async function ComparePage() {
  const { evaluations, rows } = await getMasterDataset();
  const choices = evaluations.map(e => ({
    id: e.id, name: masterEvaluationLabel(e), href: rankingHref(e.slug),
    count: rows.filter(row => hasName(row) && row.cells[e.id]).length,
  })).sort((a, b) => a.name.localeCompare(b.name));
  return <Compare choices={choices} />;
}
