"use client";
import { useSyncExternalStore } from "react";

let text = "", timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const show = (next: string) => { text = next; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Shows one short sentence for a moment. A newer one replaces it. It lies behind an open sheet, so close that first. */
export function say(sentence: string) {
  clearTimeout(timer);
  show(sentence);
  timer = setTimeout(() => show(""), 3200);
}

/** Takes a sentence back once it's no longer true. A newer one stays. */
export function unsay(sentence: string) {
  if (text !== sentence) return;
  clearTimeout(timer);
  show("");
}

/** In the layout, so a message outlives the page change that caused it. The region is always there, or screen readers miss it. */
export function Toast() {
  const sentence = useSyncExternalStore(subscribe, () => text, () => "");
  return <div role="status">{sentence && <p className="toast">{sentence}</p>}</div>;
}
