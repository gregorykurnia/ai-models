import { cache } from "react";
import { hasName } from "./catalogue";
import { getMasterDataset } from "./data";

export type SiteFacts = { models: number; companies: number; evaluations: number; captured: string };

type Source = { evaluations: readonly { captured_at: string }[]; rows: readonly { model: string; provider: string }[] };

/** Counts for the footer and the page description. Null when the data can't be read: that must not take the frame down too. */
export async function readFacts(load: () => Promise<Source>): Promise<SiteFacts | null> {
  try {
    const { evaluations, rows: all } = await load(), rows = all.filter(hasName);
    if (!evaluations.length || !rows.length) return null;
    return {
      models: rows.length,
      companies: new Set(rows.map(row => row.provider)).size,
      evaluations: evaluations.length,
      captured: evaluations.map(evaluation => evaluation.captured_at).sort().at(-1)!, // the newest, when they differ
    };
  } catch (error) {
    console.error("The footer goes without its counts: the data can't be read", error);
    return null;
  }
}

export const getSiteFacts = cache(() => readFacts(getMasterDataset));
