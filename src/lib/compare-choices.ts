import { hasName } from "./catalogue";
import type { Choice } from "./compare";
import { getMasterDataset } from "./data";
import { masterEvaluationLabel } from "./master";
import { rankingHref } from "./ranking-data";

/** The evaluations a comparison can use, by name, with how many models each ranks. For server pages. */
export async function getChoices(): Promise<Choice[]> {
  const { evaluations, rows } = await getMasterDataset();
  return evaluations.map(e => ({
    id: e.id, name: masterEvaluationLabel(e), href: rankingHref(e.slug),
    count: rows.filter(row => hasName(row) && row.cells[e.id]).length,
  })).sort((a, b) => a.name.localeCompare(b.name));
}
