"use client";
import { useSyncExternalStore } from "react";
import type { RankingTarget } from "@/lib/model-data";

// Rankings write on arrival, profiles only read. A reload or another tab starts with the server's choice.
let last: RankingTarget | undefined;
export function rememberRanking(target: RankingTarget) {
  last = target;
}

const subscribe = () => () => {};
export function useLastRanking(fallback: RankingTarget) {
  return useSyncExternalStore(subscribe, () => last ?? fallback, () => fallback);
}
