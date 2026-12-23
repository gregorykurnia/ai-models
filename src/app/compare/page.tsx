import Compare from "@/atlas/compare";
import { getChoices } from "@/lib/compare-choices";

export const revalidate = 300;
export const metadata = { title: "Compare models" };

export default async function ComparePage() {
  return <Compare choices={await getChoices()} />;
}
