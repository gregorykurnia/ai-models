"use client";
import { useEffect, useMemo, useState } from "react";
import type { Choice, CompareData } from "@/lib/compare";

// Like the last ranking, this lives only until the tab reloads.
let loaded: CompareData | undefined;

async function load(signal: AbortSignal): Promise<CompareData> {
  const response = await fetch("/compare/data", { signal });
  if (!response.ok) throw new Error("Models unavailable");
  const value: CompareData = await response.json();
  const { candidates } = value.planner, ids = new Set(value.models.map(m => m.id));
  if (!ids.size || ids.size !== value.models.length || !candidates.length || candidates.some(c => c.model.trim() && !ids.has(c.model_id)))
    throw new Error("Incomplete model data");
  return value;
}

/** Whether every evaluation on offer has all its rows. */
function whole({ planner: { evaluations, entries, availableSnapshotIds } }: CompareData, choices: Choice[]) {
  const counts = new Map<string, number>();
  for (const row of entries) counts.set(row.snapshot_id, (counts.get(row.snapshot_id) ?? 0) + 1);
  return choices.every(c => evaluations.some(e => e.id === c.id && availableSnapshotIds.includes(e.published_snapshot_id)
    && (counts.get(e.published_snapshot_id) ?? 0) === e.row_count));
}

/** Today's models, for old browser copies that were saved without costs. */
export const currentCandidates = async () => (loaded ?? await load(AbortSignal.timeout(30_000))).planner.candidates;

/** Every model that can be compared, with its ranks. */
export function useModels(choices: Choice[]) {
  const [models, setData] = useState(loaded);
  // A later page in this tab can offer an evaluation the cached ranks don't cover.
  // Withhold them on that very render, before the effect starts a fresh download.
  const data = useMemo(() => models && whole(models, choices) ? models : undefined, [models, choices]);
  const [failed, fail] = useState(false), [attempt, tryAgain] = useState(0);
  useEffect(() => {
    if (data) return;
    if (loaded === models) loaded = undefined;
    fail(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    let current = true;
    load(controller.signal).then(value => {
      if (!whole(value, choices)) throw new Error("Incomplete model data");
      if (current) setData(loaded = value);
    }).catch(() => { if (current) fail(true); }).finally(() => clearTimeout(timer));
    return () => { current = false; controller.abort(); clearTimeout(timer); };
  }, [attempt, choices, data, models]);
  return { data, failed, retry: () => { fail(false); tryAgain(n => n + 1); } };
}
