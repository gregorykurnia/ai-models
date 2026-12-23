"use client";
import { useEffect, useState } from "react";
import type { Order } from "@/lib/compare";
import { createComparisonApi } from "@/lib/comparison-api";
import { draftChanged } from "@/lib/comparison-draft";
import type { Session } from "@/lib/comparison-edit";
import { createComparisonFlows, type OpenComparison } from "@/lib/comparison-flows";
import { currentCandidates } from "./use-models";

// One of each per tab, until it reloads.
export const api = createComparisonApi();
export const flows = createComparisonFlows({ api });
/** The comparisons this tab has shown or saved, as last confirmed. */
export const opened = new Map<string, OpenComparison>();
/** Each saved comparison's order. */
export const orders = new Map<string, Order>();
/** Unsaved work, by the id of the comparison being edited. The new one is under "". */
export const sessions = new Map<string, Session>();
export const NEW = "";

export type Saved = { status: "loading" } | { status: "not-found" } | { status: "not-loaded" } | { status: "opened"; open: OpenComparison };

const unsaved = (id: string) => { const session = sessions.get(id); return !!session && draftChanged(session.draft); };

/**
 * One saved comparison. What this tab already has is shown at once, then replaced if there is a newer one.
 * `editing`: unsaved work stays on the version it started from, and saving it finds out what changed.
 */
export function useSaved(id: string, editing = false) {
  const [saved, set] = useState<Saved>(() => {
    const open = (editing ? sessions.get(id)?.given : null) ?? opened.get(id);
    return open ? { status: "opened", open } : { status: "loading" };
  });
  const [attempt, again] = useState(0);
  useEffect(() => {
    const left = new AbortController();
    void flows.open(id, { left: left.signal, currentCandidates }).then(result => {
      if (left.signal.aborted || result.status === "left") return;
      if (result.status === "not-found") opened.delete(id);
      if (result.status === "opened") opened.set(id, result.open);
      if (editing && unsaved(id)) return;
      // With nothing unsaved, an edit left open earlier starts again from this version.
      if (result.status === "opened") {
        const given = sessions.get(id)?.given;
        if (given && !unsaved(id) && given.comparison.task.updated_at !== result.open.comparison.task.updated_at) sessions.delete(id);
        set({ status: "opened", open: result.open });
      } else set(now => result.status === "not-loaded" && now.status === "opened" ? now : { status: result.status });
    });
    return () => left.abort();
  }, [id, editing, attempt]);
  return { saved, set, retry: () => { set({ status: "loading" }); again(n => n + 1); } };
}
