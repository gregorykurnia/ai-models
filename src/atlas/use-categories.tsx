"use client";
import { useEffect, useState } from "react";
import type { SuitabilityCategory } from "@/lib/suitability-storage";
import { api } from "./saved-memory";
import { Strip } from "./strip";

/**
 * Everyone's categories, read again each time the sheet opens: someone else may have added or renamed one.
 * Read once more when the `chosen` one isn't there: it may have been made after the list was read.
 */
export function useCategories(isOpen: boolean, chosen?: string) {
  const [categories, setCategories] = useState<SuitabilityCategory[] | null>(null), [unread, setUnread] = useState(false), [attempt, again] = useState(0);
  const missing = chosen && categories && !categories.some(c => c.id === chosen) ? chosen : null;
  useEffect(() => {
    if (!isOpen) return;
    const left = new AbortController();
    api.categories(left.signal).then(list => { if (!left.signal.aborted) { setCategories(list); setUnread(false); } },
      () => { if (!left.signal.aborted) setUnread(true); });
    return () => left.abort();
  }, [isOpen, attempt, missing]);
  return { categories, setCategories, unread, reload: () => again(n => n + 1),
    problem: unread && !categories && <div role="alert"><Strip inSheet text="Categories didn’t load." button="Try again" act={() => { setUnread(false); again(n => n + 1); }} /></div> };
}
