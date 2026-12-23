"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { carryFilters, FIRST_ROWS, keepHeight, readFilters, writeFilters, type Filters, type ListOptions } from "@/lib/filters";

export type FilterControls = {
  filters: Filters;
  change: (change: Partial<Filters>) => void;
  /** Back to the whole list in its usual order. `cleared` counts the times, so a search box can drop what is typed in it. */
  clear: () => void;
  cleared: number;
  /** The choices as the end of a link to another list. */
  carry: string;
};

/** What a page shows before the address can be read: while it is built, and with scripts off. */
export const noFilters = (sorts: readonly string[], options: ListOptions = {}): FilterControls =>
  ({ filters: readFilters(new URLSearchParams(), sorts, options), change() {}, clear() {}, cleared: 0, carry: "" });

/**
 * The filters in the address. A change shows at once and replaces the address, so Back leaves the page. Only inside a
 * `Suspense`: everything up to there is missing from the built page.
 */
export function useFilters(sorts: readonly string[], options: ListOptions = {}): FilterControls {
  const address = useSearchParams()!.toString();
  // Next.js reports a new address a moment after we set it. Until then `mine` holds what we set, so quick changes build
  // on each other. An address that is neither the one before nor one of ours came from elsewhere, and wins.
  const [mine, setMine] = useState<{ before: string; ours: string[] } | null>(null);
  const [cleared, setCleared] = useState(0);
  const newest = mine?.ours.at(-1), waiting = mine && address !== newest && (address === mine.before || mine.ours.includes(address));
  const text = waiting ? newest! : address;
  useEffect(() => { if (mine && !waiting) setMine(null); }, [mine, waiting]);

  const latest = useRef(text);
  useEffect(() => { latest.current = text; }, [text]);

  useEffect(() => {
    const leave = () => keepHeight(document.querySelector<HTMLElement>(".stage")?.offsetHeight ?? 0);
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, []);

  function change(values: Partial<Filters>) {
    const before = latest.current, next = writeFilters(new URLSearchParams(before), values, sorts, options).toString();
    if (next === before) return;
    latest.current = next;
    setMine(held => ({ before: held?.before ?? before, ours: [...held?.ours ?? [], next] }));
    window.history.replaceState(null, "", `${window.location.pathname}${next && `?${next}`}${window.location.hash}`);
  }
  const filters = readFilters(new URLSearchParams(text), sorts, options);
  return {
    filters, change, cleared, carry: carryFilters(filters, sorts, options),
    clear() {
      setCleared(count => count + 1);
      change({ query: "", companies: new Set(), starred: false, sort: sorts[0], direction: undefined, show: options.first ?? FIRST_ROWS });
    },
  };
}
