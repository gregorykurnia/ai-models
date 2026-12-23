"use client";
import { useSyncExternalStore } from "react";
import type { RankingTarget } from "@/lib/model-data";

/** `search: false`: the page has no search box of its own. */
type List = Pick<RankingTarget, "name" | "href"> & { search?: boolean };

// Lists write on arrival, model pages only read. A reload or another tab starts with the server's choice.
let lastList: List | undefined, lastRanking: RankingTarget | undefined;
/** Any list of models, for the way back to it. */
export function rememberList(target: List) {
  lastList = target;
}
/** The ranking of an evaluation, which also decides whose "Other settings" a model page shows. */
export function rememberRanking(target: RankingTarget) {
  lastList = lastRanking = target;
}

const subscribe = () => () => {};
export function useLastList(fallback: List): List {
  return useSyncExternalStore(subscribe, () => lastList ?? fallback, () => fallback);
}
export function useLastRanking(fallback: RankingTarget) {
  return useSyncExternalStore(subscribe, () => lastRanking ?? fallback, () => fallback);
}
