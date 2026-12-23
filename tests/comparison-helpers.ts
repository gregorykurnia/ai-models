// Stand-ins for the browser's two stores and for the server, shared by the comparison tests.
import { readFileSync } from "node:fs";
import { createComparisonApi } from "../src/lib/comparison-api";
import { createComparisonFlows } from "../src/lib/comparison-flows";
import { buildComparison, newDraft, summarizeComparison, type ComparisonDraft } from "../src/lib/comparison-draft";
import { savedComparisonSchema, TASK_STORAGE_KEY, type PlannerData, type SavedComparison } from "../src/lib/suitability-storage";
import { isDeletedSharedTask, isLiveSharedTask, isSharedTaskVersion, planSharedTaskDelete, SHARED_TASK_DELETED_CODE } from "../src/lib/suitability-task-deletion";

type Recording = { form: { title: string; request: string; category_id: string; evaluation_weights: ComparisonDraft["weights"]; candidate_model_ids: string[]; implementor_model_id: string };
  before?: SavedComparison; body?: SavedComparison; backup: SavedComparison };
export const recording = (name: string): Recording => JSON.parse(readFileSync(new URL(`./fixtures/old-site/${name}.json`, import.meta.url), "utf8"));
export const recordedList = (name: "legacy" | "damaged"): string => JSON.parse(readFileSync(new URL(`./fixtures/old-site/${name}.json`, import.meta.url), "utf8"))[TASK_STORAGE_KEY];

/** The recorded day's data, put together from the recordings, so a data refresh never moves these tests. */
export const recorded: PlannerData = ["equal", "edited"].map(name => recording(name).backup).reduce<PlannerData>((all, part) => ({
  evaluations: [...all.evaluations, ...part.evaluations.filter(item => !all.evaluations.some(known => known.id === item.id))],
  entries: [...all.entries, ...part.entries.filter(item => !all.evaluations.some(known => known.id === item.evaluation_id))],
  candidates: part.candidates,
  availableSnapshotIds: [...new Set([...all.availableSnapshotIds, ...part.availableSnapshotIds])],
}), { evaluations: [], entries: [], candidates: [], availableSnapshotIds: [] });

export const draft = (title = "Draft review", change: Partial<ComparisonDraft> = {}): ComparisonDraft => ({ ...newDraft(), title, request: "Review the draft.",
  weights: recorded.evaluations.slice(0, 2).map(item => ({ evaluation_id: item.id, weight: 50 })), models: recorded.candidates.map(item => item.model_id), ...change });
export const build = (from: ComparisonDraft) => buildComparison(from, recorded);

/** This browser: IndexedDB with one read-write transaction at a time, all or nothing, and localStorage. */
export function installBrowser() {
  let rows = new Map<string, any>(), line: Promise<unknown> = Promise.resolve();
  const old = new Map<string, string>();
  const state = {
    full: false, blocked: false, writes: 0,
    get: (id: string) => rows.get(id) as SavedComparison | undefined,
    put: (comparison: unknown) => { rows.set((comparison as SavedComparison).task.id, structuredClone(comparison)); },
    all: () => [...rows.values()] as SavedComparison[],
    old,
  };
  const transaction = () => {
    const work: (() => void)[] = [];
    let draftRows = new Map<string, any>(), failed: Error | undefined;
    const ask = (run: () => unknown) => {
      const request: any = {};
      work.push(() => { request.result = run(); request.onsuccess?.(); });
      return request;
    };
    const objectStore = {
      get: (id: string) => ask(() => structuredClone(draftRows.get(id))),
      getAll: () => ask(() => structuredClone([...draftRows.values()])),
      delete: (id: string) => ask(() => { state.writes += 1; draftRows.delete(id); }),
      put: (value: any) => { const row = structuredClone(value); return ask(() => {
        state.writes += 1;
        if (state.full) failed = new Error("Browser storage is full."); else draftRows.set(row.task.id, row);
      }); },
    };
    const tx: any = { error: null, objectStore: () => objectStore };
    line = line.then(async () => {
      draftRows = new Map(rows);
      for (await null; work.length && !failed; await null) work.shift()!();
      if (failed) { tx.error = failed; tx.onabort?.(); } else { rows = draftRows; tx.oncomplete?.(); }
    });
    return tx;
  };
  Object.assign(globalThis, {
    indexedDB: { open: () => {
      const request: any = {};
      queueMicrotask(() => {
        if (state.blocked) { request.error = new Error("Browser storage is off."); request.onerror?.(); }
        else { request.result = { transaction, close() {} }; request.onsuccess?.(); }
      });
      return request;
    } },
    localStorage: { getItem: (key: string) => old.get(key) ?? null, setItem: (key: string, value: string) => { old.set(key, value); }, removeItem: (key: string) => { old.delete(key); } },
  });
  return state;
}

type Row = { task: SavedComparison["task"]; active_version?: string; deleted_at?: string; comparison: SavedComparison };
/** The save, read and delete routes, by the same rules. comparison-emulator.test.ts checks the real ones. */
export function fakeServer() {
  const rows = new Map<string, Row>(), requests: { method: string; id: string; body: any }[] = [];
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const server = {
    rows, requests,
    /** The categories there are today. Null: every one anybody asks for. */
    categories: null as null | { id: string; name: string }[],
    count: (method: string) => requests.filter(item => item.method === method).length,
    get: (id: string) => { const row = rows.get(id); return row && isLiveSharedTask(row) ? row.comparison : undefined; },
    put: (comparison: SavedComparison) => { rows.set(comparison.task.id, { task: comparison.task, active_version: "v", comparison }); },
    /** Answers instead of the server, before it does anything. Undefined lets the request through. */
    before: undefined as undefined | ((method: string, id: string) => Response | undefined | Promise<Response | undefined>),
    /** Runs after the server did its work. Throwing loses the answer. */
    after: undefined as undefined | ((method: string, id: string) => void | Promise<void>),
    handle(method: string, id: string, body: any): Response {
      const row = rows.get(id), gone = (category: string | null | undefined) => !!category && !!server.categories && !server.categories.some(item => item.id === category);
      if (method === "GET" && id === "categories") return reply(200, (server.categories ?? []).map(item => ({ ...item, normalized_name: item.name.toLowerCase(), created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" })));
      if (method === "GET" && id === "tasks") return reply(200, [...rows.values()].filter(isLiveSharedTask).map(item => summarizeComparison(item.comparison)));
      if (method === "GET") return row && isLiveSharedTask(row) ? reply(200, row.comparison) : reply(404, { error: "This shared task could not be found." });
      if (method === "DELETE") {
        const plan = planSharedTaskDelete(row, body.expected_updated_at);
        if (plan === "not-found") return reply(404, { error: "This shared task could not be found." });
        if (plan === "changed") return reply(409, { error: "This task changed in another tab." });
        rows.set(id, { task: row!.task, deleted_at: "now", comparison: row!.comparison });
        return reply(200, { taskId: id, deleted: true });
      }
      if (method === "PATCH") {
        if (!row || !isLiveSharedTask(row)) return reply(503, { error: "This saved task could not be found." });
        const revision = row.comparison.category_revision ?? 0, { category_id } = body;
        if (revision !== body.expected_revision) return reply(409, { error: "This task's category changed in another tab." });
        if (gone(category_id)) return reply(409, { error: "This category is no longer available." });
        const updated_at = new Date(Math.max(Date.now(), Date.parse(row.task.updated_at) + 1)).toISOString(), category_name = category_id && `Name of ${category_id}`;
        // As the real one: the stored name stays the one from before.
        server.put({ ...row.comparison, category_id, category_revision: revision + 1, task: { ...row.comparison.task, updated_at } });
        return reply(200, { category_id, category_name, category_revision: revision + 1, updated_at });
      }
      const { expected_updated_at: expected } = body, comparison = savedComparisonSchema.parse(body) as SavedComparison;
      if (row && isDeletedSharedTask(row)) return reply(409, { error: "This task was deleted from the shared library.", code: SHARED_TASK_DELETED_CODE });
      const revision = row?.comparison.category_revision ?? 0;
      if ((expected === null ? !!row : !isSharedTaskVersion(row, expected)) || (row && revision !== comparison.category_revision))
        return reply(409, { error: "This task changed while you were editing." });
      if (gone(comparison.category_id)) return reply(409, { error: "This category is no longer available." });
      const category_revision = row && row.comparison.category_id === comparison.category_id ? revision : revision + 1;
      server.put({ ...comparison, category_revision });
      return reply(200, { taskId: id, category_revision, category_name: comparison.category_name ?? null });
    },
    async fetch(path: string, init: RequestInit): Promise<Response> {
      const url = new URL(path, "http://test"), method = init.method!, body = init.body ? JSON.parse(String(init.body)) : undefined;
      const id = url.searchParams.get("taskId") ?? body?.task?.id ?? url.pathname.replace(/\/category$/, "").split("/").pop()!;
      requests.push({ method, id, body });
      const instead = await server.before?.(method, id);
      if (instead) return instead;
      const answer = server.handle(method, id, body);
      await server.after?.(method, id);
      return answer;
    },
  };
  return server;
}

export const refuse = (status: number, error: string) => () => new Response(JSON.stringify({ error }), { status });
export const never = () => new Promise<never>(() => {});
/** One tab. Two of them share the browser's stores and the server. */
export const tab = (server: ReturnType<typeof fakeServer>, options: Partial<Parameters<typeof createComparisonFlows>[0]> & { limitMs?: number } = {}) =>
  createComparisonFlows({ api: createComparisonApi({ fetch: server.fetch, limitMs: options.limitMs ?? 1000 }), ...options });
