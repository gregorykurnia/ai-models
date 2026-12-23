import { notFound } from "next/navigation";
import { getMasterDataset } from "@/lib/data";
import { getPersonalityDataset } from "@/lib/personality";
import { voiceData } from "@/lib/personality-data";
import Personality from "./personality";

/** Reads one style or trait on the server. The rankings' rows give the models the same names and addresses as everywhere else. */
export async function PersonalityPage({ voice }: { voice: string }) {
  return <Personality data={voiceData(voice, (await getMasterDataset()).rows, getPersonalityDataset()) ?? notFound()} />;
}
