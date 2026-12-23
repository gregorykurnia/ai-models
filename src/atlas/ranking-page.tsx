import { notFound } from "next/navigation";
import { getMasterDataset } from "@/lib/data";
import { getPersonalityDataset } from "@/lib/personality";
import { rankingData } from "@/lib/ranking-data";
import Ranking from "./ranking";

/** Reads one evaluation's ranking on the server. Asks for no more than the frame's footer already reads. */
export async function RankingPage({ slug }: { slug: string }) {
  return <Ranking data={rankingData(slug, await getMasterDataset(), getPersonalityDataset().models) ?? notFound()} />;
}
