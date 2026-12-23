"use client";
import { useMemo, useSyncExternalStore } from "react";
import { readModelFavorites, subscribeToModelFavorites, writeModelFavorites } from "@/lib/model-favorites";
import { Icon } from "./icons";
import { say } from "./toast";

const snapshot = () => JSON.stringify(readModelFavorites());

/** The starred models' identity keys, kept in this browser. Call it once per list. */
export function useStars(): ReadonlySet<string> {
  const text = useSyncExternalStore(subscribeToModelFavorites, snapshot, () => "[]");
  return useMemo(() => new Set<string>(JSON.parse(text)), [text]);
}

/** Reads the stars again first: another tab may have changed them. */
export function setStar(key: string, on: boolean) {
  const others = readModelFavorites().filter(each => each !== key);
  if (!writeModelFavorites(on ? [...others, key] : others)) say("That star couldn’t be saved. This browser doesn’t let the site keep anything.");
}

export function Star({ model, on }: { model: { key: string; name: string; setting: string }; on: boolean }) {
  return <button className="st" type="button" aria-pressed={on} aria-label={`Star ${`${model.name} ${model.setting}`.trim()}`} onClick={() => setStar(model.key, !on)}><Icon name="star" /></button>;
}
