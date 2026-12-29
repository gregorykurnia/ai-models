import { PicksPage } from "@/atlas/picks";
import { getMasterDataset } from "@/lib/data";
import { getPersonalityDataset } from "@/lib/personality";
import { picksData, validatePicks } from "@/lib/picks";
import { readPicksOrder } from "@/lib/picks-order-store";
import example from "../../../../tests/fixtures/picks.json";

export const dynamic = "force-dynamic";

/** Made-up picks with every case: categories and single tasks, with and without an alternative, one evaluation, none, and missing scores. Only with SITE_FIXTURES=1. */
export default async function Page() {
  return <PicksPage items={picksData(validatePicks("tests/fixtures/picks.json", example), await getMasterDataset(), getPersonalityDataset().models)} saved={await readPicksOrder()} />;
}
