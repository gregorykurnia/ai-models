"use client";
import { useMemo, useSyncExternalStore } from "react";
import { readModelFavorites, setModelFavorite, subscribeToModelFavorites } from "@/lib/model-favorites";
import { Icon } from "./icons";
import { say, unsay } from "./toast";

const snapshot = () => JSON.stringify(readModelFavorites());

// Two lines at most at 320 px: the room under the footer's last line.
const FAILED = {
  unreadable: "That star couldn’t be saved. Your stars can’t be read.",
  unsaved: "That star couldn’t be saved. This browser can’t keep it.",
};

/** The starred models' identity keys, kept in this browser, or null when they can't be read. Call it once per list. */
export function useStars(): ReadonlySet<string> | null {
  const text = useSyncExternalStore(subscribeToModelFavorites, snapshot, () => "[]");
  return useMemo(() => {
    const keys: string[] | null = JSON.parse(text);
    return keys && new Set(keys);
  }, [text]);
}

/** While the stars can't be read. */
export const NO_STARS: ReadonlySet<string> = new Set();

export function setStar(key: string, on: boolean) {
  const result = setModelFavorite(key, on);
  if (result === "saved") Object.values(FAILED).forEach(unsay);
  else say(FAILED[result]);
}

export function Star({ model, on }: { model: { key: string; name: string; setting: string }; on: boolean }) {
  return <button className="st" type="button" aria-pressed={on} aria-label={`Star ${`${model.name} ${model.setting}`.trim()}`} onClick={() => setStar(model.key, !on)}><Icon name="star" /></button>;
}

export function ModelStar({ identity }: { identity: string }) {
  const on = useStars()?.has(identity) ?? false;
  return <button className={on ? "act on" : "act"} type="button" aria-pressed={on} onClick={() => setStar(identity, !on)}>
    <Icon name="star" /><span>{on ? "Starred" : "Star this model"}</span>
  </button>;
}
