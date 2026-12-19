import { readFile } from "node:fs/promises";

export const costFile = "data/intelligence-index-costs.json";

export type CostRecord = {
  slug: string;
  name: string;
  provider: string;
  cost_usd: number;
  url: string;
  profile_captured_at?: string;
};

type CostCapture = { captured_at: string; records: CostRecord[] };

export async function readPreviousCosts(): Promise<CostCapture | undefined> {
  try {
    return JSON.parse(await readFile(costFile, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export function mergeIndexCosts(current: CostCapture, modelSlugs: Iterable<string>, previous?: CostCapture) {
  const records = current.records.map(record => ({
    ...record, profile_captured_at: current.captured_at.slice(0, 10),
  }));
  const priced = new Set(records.map(record => record.slug));
  if (previous) {
    for (const record of previous.records) {
      if (priced.has(record.slug)) continue;
      records.push({ ...record, profile_captured_at: record.profile_captured_at ?? previous.captured_at.slice(0, 10) });
      priced.add(record.slug);
    }
  }
  // Include current models without a price and historical models outside the current list.
  return {
    model_count: new Set([...modelSlugs, ...priced]).size,
    cost_count: records.length,
    carried_forward_count: records.length - current.records.length,
    records,
  };
}
