import { savedTaskLayoutSchema, type SavedTaskLayout, type SavedTaskLayoutOperation } from "./suitability-layout";
import { readSavedTasks, readSavedTaskSummaries, suitabilityCategorySchema, type SavedComparison, type SavedTaskSummary, type SuitabilityCategory } from "./suitability-storage";
import { SHARED_TASK_DELETED_CODE, SharedServiceUnavailableError, SharedTaskDeletedError, withoutDeletedMarker } from "./suitability-task-deletion";

/** Every request about saved comparisons. Without its database the server answers only after minutes, so each has a limit. */
export const REQUEST_LIMIT_MS = 30_000;

/** There is no such shared comparison, or it was deleted. */
export class ComparisonNotFoundError extends Error { override name = "ComparisonNotFoundError"; }
/** The server refused because the stored version, or something it depends on, is not what the request expected. */
export class ComparisonConflictError extends Error { override name = "ComparisonConflictError"; }
/** Nothing readable came back, so the request may or may not have been carried out. */
export class NoAnswerError extends Error { override name = "NoAnswerError"; }

export type SharedSave = { category_revision: number; category_name: string | null };
export type CategoryAssignment = { category_id: string | null; category_name: string | null; category_revision: number; updated_at: string };
export type ComparisonApi = ReturnType<typeof createComparisonApi>;

const TASKS = "/api/suitability/tasks", CATEGORIES = "/api/suitability/categories", LAYOUT = "/api/suitability/layout";

export function createComparisonApi({ fetch: send = (path, init) => fetch(path, init), limitMs = REQUEST_LIMIT_MS }: {
  fetch?: (path: string, init: RequestInit) => Promise<Response>; limitMs?: number;
} = {}) {
  /** Resolves with the body of a success. Throws one of the errors above, or a plain one with the server's reason. */
  async function request(method: string, path: string, { body, left }: { body?: unknown; left?: AbortSignal } = {}): Promise<unknown> {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined, leave: (() => void) | undefined;
    const stopped = new Promise<never>((_, reject) => {
      const end = (message: string) => { reject(new NoAnswerError(message)); stop.abort(); };
      timer = setTimeout(() => end("The server took too long to answer."), limitMs);
      leave = () => end("The page was left before the answer came.");
      if (left?.aborted) leave(); else left?.addEventListener("abort", leave, { once: true });
    });
    const answer = async () => {
      const response = await send(path, { method, cache: "no-store", signal: stop.signal,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
      return { status: response.status, ok: response.ok, payload: await response.json().catch(() => undefined) as { error?: unknown; code?: unknown } | null | undefined };
    };
    let result: Awaited<ReturnType<typeof answer>>;
    try { result = await Promise.race([answer(), stopped]); }
    catch (cause) { throw cause instanceof NoAnswerError ? cause : new NoAnswerError("The server could not be reached.", { cause }); }
    finally { clearTimeout(timer); if (leave) left?.removeEventListener("abort", leave); }

    const { status, ok, payload } = result;
    if (ok) {
      if (payload === undefined) throw new NoAnswerError("The server's answer could not be read.");
      return payload;
    }
    if (status === 503) throw new SharedServiceUnavailableError(typeof payload?.error === "string" ? payload.error : "The server failed (503).");
    if (typeof payload?.error !== "string") throw new NoAnswerError(`The server failed (${status}).`);
    if (status === 404) throw new ComparisonNotFoundError(payload.error);
    if (status === 409) throw payload.code === SHARED_TASK_DELETED_CODE ? new SharedTaskDeletedError() : new ComparisonConflictError(payload.error);
    throw new Error(payload.error);
  }
  const readable = <T>(read: () => T): T => {
    try { return read(); } catch (cause) { throw new NoAnswerError("The server's answer could not be read.", { cause }); }
  };
  const taskPath = (id: string) => `${TASKS}/${encodeURIComponent(id)}`;

  return {
    /** `expected` is the shared version this replaces: its `updated_at`, or null when there should be none. */
    async save(comparison: SavedComparison, expected: string | null): Promise<SharedSave> {
      const answer = await request("POST", TASKS, { body: { ...withoutDeletedMarker(comparison), expected_updated_at: expected } }) as { taskId?: unknown; category_revision?: unknown; category_name?: unknown } | null;
      if (answer?.taskId !== comparison.task.id || typeof answer.category_revision !== "number") throw new NoAnswerError("The server's answer could not be read.");
      return { category_revision: answer.category_revision, category_name: typeof answer.category_name === "string" ? answer.category_name : null };
    },
    async read(id: string, left?: AbortSignal): Promise<SavedComparison> {
      const answer = await request("GET", `${TASKS}?taskId=${encodeURIComponent(id)}`, { left });
      return readable(() => readSavedTasks(JSON.stringify([answer]))[0]);
    },
    /** Repeating it succeeds. A comparison that isn't there throws ComparisonNotFoundError, another version ComparisonConflictError. */
    async remove(id: string, expected: string): Promise<void> {
      const answer = await request("DELETE", taskPath(id), { body: { expected_updated_at: expected } }) as { deleted?: unknown } | null;
      if (answer?.deleted !== true) throw new NoAnswerError("The server's answer could not be read.");
    },
    async list(left?: AbortSignal): Promise<SavedTaskSummary[]> {
      const answer = await request("GET", TASKS, { left });
      return readable(() => readSavedTaskSummaries(JSON.stringify(answer)));
    },
    async readLayout(left?: AbortSignal): Promise<SavedTaskLayout> {
      const answer = await request("GET", LAYOUT, { left });
      return readable(() => savedTaskLayoutSchema.parse(answer));
    },
    async changeLayout(operation: SavedTaskLayoutOperation): Promise<SavedTaskLayout> {
      const answer = await request("PATCH", LAYOUT, { body: operation });
      return readable(() => savedTaskLayoutSchema.parse(answer));
    },
    async categories(left?: AbortSignal): Promise<SuitabilityCategory[]> {
      const answer = await request("GET", CATEGORIES, { left });
      return readable(() => suitabilityCategorySchema.array().parse(answer));
    },
    async createCategory(name: string): Promise<SuitabilityCategory> {
      const answer = await request("POST", CATEGORIES, { body: { name } });
      return readable(() => suitabilityCategorySchema.parse(answer));
    },
    async renameCategory(id: string, name: string): Promise<SuitabilityCategory> {
      const answer = await request("PATCH", `${CATEGORIES}/${encodeURIComponent(id)}`, { body: { name } });
      return readable(() => suitabilityCategorySchema.parse(answer));
    },
    async deleteCategory(id: string): Promise<void> {
      await request("DELETE", `${CATEGORIES}/${encodeURIComponent(id)}`);
    },
    async assignCategory(id: string, categoryId: string | null, expectedRevision: number): Promise<CategoryAssignment> {
      const answer = await request("PATCH", `${taskPath(id)}/category`, { body: { category_id: categoryId, expected_revision: expectedRevision } }) as CategoryAssignment | null;
      if (typeof answer?.category_revision !== "number" || typeof answer.updated_at !== "string") throw new NoAnswerError("The server's answer could not be read.");
      return answer;
    },
  };
}
