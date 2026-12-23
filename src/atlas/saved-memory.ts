"use client";
import { useEffect, useState } from "react";
import type { Order } from "@/lib/compare";
import { createComparisonApi } from "@/lib/comparison-api";
import { draftChanged } from "@/lib/comparison-draft";
import { carryChange, noteOf, type Note, type Session } from "@/lib/comparison-edit";
import { createComparisonFlows, type ListedComparison, type OpenComparison, type SaveResult } from "@/lib/comparison-flows";
import { matchCategory } from "@/lib/saved-sharing";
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
/** The form on screen for each of those. An action still finishing after its own page was left draws its answer here. */
export const onScreen = new Map<string, (session: Session) => void>();
const notes = new Map<string, Note>();
export const noteFor = (id: string) => notes.get(id);
/** Set once the old list in this browser turned out to be unreadable. */
export const oldList = { damaged: false };

/** Remembers where a save, pick or move of comparison `from` went. */
export function remember(from: string, result: SaveResult, onlyBrowser = false) {
  if (result.status === "not-saved" || !result.open) return;
  const { open } = result, { id } = open.comparison.task, note = noteOf(from, result, onlyBrowser, notes.get(id));
  opened.set(id, open);
  if (note) notes.set(id, note); else if (open.place === "shared" || onlyBrowser) notes.delete(id);
}
/** Tells an edit left open about a change made on the comparison's own page or in the list. */
export function carry(open: OpenComparison) {
  const { id } = open.comparison.task, session = sessions.get(id);
  if (!session?.given || !flows.follows(session.given, open)) return;
  const carried = carryChange(session, open);
  sessions.set(id, carried);
  onScreen.get(id)?.(carried);
}
/** Moves a comparison from the Saved list, and tells what this tab still has open of it. */
export async function moveListed(row: ListedComparison, category: { id: string; name: string } | null) {
  const { id } = row, moved = await flows.moveListed(row, category, [sessions.get(id)?.given, opened.get(id)]);
  if (moved.open) { opened.set(id, moved.open); carry(moved.open); } else opened.delete(id);
  return moved;
}
export function forget(id: string) { for (const map of [opened, orders, sessions, notes]) map.delete(id); }

/** Sends one comparison that is only in this browser, by the same rules as saving it. A category that is gone is left out. */
export async function share(open: OpenComparison): Promise<{ result: SaveResult; categoryDropped: boolean }> {
  let categoryDropped = false;
  const result = await flows.save(open, open.comparison, { prepare: async comparison => {
    if (!comparison.category_id && !comparison.category_name) return comparison;
    // Without an answer it is sent as it is, and the server decides.
    const today = await api.categories().catch(() => null);
    if (today) ({ comparison, categoryDropped } = matchCategory(comparison, today));
    return comparison;
  } });
  return { result, categoryDropped };
}

export type Saved = { status: "loading" } | { status: "kept-as-copy"; id: string } | { status: "not-found" } | { status: "not-loaded" } | { status: "opened"; open: OpenComparison };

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
  const [attempt, again] = useState(0), [damaged, setDamaged] = useState(oldList.damaged), [trying, setTrying] = useState(false);
  useEffect(() => {
    // Unsaved work stays where it is. Saving it finds out what changed.
    if (editing && unsaved(id)) return;
    const left = new AbortController();
    void flows.open(id, { left: left.signal, currentCandidates }).then(result => {
      if (left.signal.aborted || result.status === "left") return;
      setTrying(false);
      if (result.oldListDamaged) { oldList.damaged = true; setDamaged(true); }
      if (result.status === "not-found") opened.delete(id);
      if (result.status === "kept-as-copy") {
        // This address is the shared one's from now on.
        opened.delete(id);
        remember(id, { ...result, reason: null });
        if (!unsaved(id)) sessions.delete(id);
      }
      if (result.status === "opened") {
        opened.set(id, result.open);
        if (result.open.place === "shared") notes.delete(id);
      }
      if (editing && unsaved(id)) return;
      // With nothing unsaved, an edit left open earlier starts again from this version.
      if (result.status === "opened") {
        const given = sessions.get(id)?.given;
        if (given && !unsaved(id) && given.comparison.task.updated_at !== result.open.comparison.task.updated_at) sessions.delete(id);
        set({ status: "opened", open: result.open });
      } else if (result.status === "kept-as-copy") set({ status: result.status, id: result.open.comparison.task.id });
      else set(now => result.status === "not-loaded" && now.status === "opened" ? now : { status: result.status });
    });
    return () => left.abort();
  }, [id, editing, attempt]);
  return {
    saved, set, damaged, trying, retry: () => { set({ status: "loading" }); again(n => n + 1); },
    /** Looks again, with what is shown staying until there is an answer. */
    refresh: () => { setTrying(true); again(n => n + 1); },
    oldListHandled: () => { oldList.damaged = false; setDamaged(false); },
  };
}
