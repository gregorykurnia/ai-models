import { PicksPage } from "@/atlas/picks";
import { getMasterDataset } from "@/lib/data";
import { getPersonalityDataset } from "@/lib/personality";
import { picks, picksData } from "@/lib/picks";
import { readPicksOrder } from "@/lib/picks-order-store";

// The order is read on every visit, so a change shows at once on every device.
export const dynamic = "force-dynamic";
export const metadata = { title: "Picks" };

export default async function Page() {
  const items = picksData(picks, await getMasterDataset(), getPersonalityDataset().models);
  return <PicksPage items={items} saved={items.length ? await readPicksOrder() : []} />;
}
