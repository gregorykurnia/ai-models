import { readSavedTasks, savedComparisonSchema, TASK_STORAGE_KEY, type SavedComparison } from "./suitability-storage";

const databaseName = "model-benchmarks:suitability";
const storeName = "tasks";

async function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: "task.id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Browser storage could not be opened."));
    request.onblocked = () => reject(new Error("Browser storage is blocked by another tab."));
  });
}

type BadCopy = (id: string, title: string) => void;
async function readIndexedTasks(onBadCopy?: BadCopy): Promise<SavedComparison[]> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).getAll();
    transaction.oncomplete = () => {
      database.close();
      try {
        if (!onBadCopy) return resolve(readSavedTasks(JSON.stringify(request.result)));
        resolve(request.result.flatMap(record => {
          const parsed = savedComparisonSchema.safeParse(record);
          if (parsed.success) return [parsed.data];
          onBadCopy(String(record?.task?.id ?? ""), String(record?.task?.title ?? ""));
          return [];
        }));
      }
      catch (cause) { reject(cause); }
    };
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error("Browser-saved tasks could not be read.")); };
  });
}

/** The old localStorage list. A damaged one is reported and never written to. */
function readOldList(): { records: SavedComparison[]; damaged: boolean } {
  let raw: string | null = null;
  try { raw = localStorage.getItem(TASK_STORAGE_KEY); } catch { return { records: [], damaged: false }; }
  try { return { records: readSavedTasks(raw), damaged: false }; } catch { return { records: [], damaged: true }; }
}

/** Every browser copy, the newest of each, and whether the old localStorage list could not be read. */
export async function readBrowserCopies(onBadCopy?: BadCopy): Promise<{ copies: SavedComparison[]; oldListDamaged: boolean }> {
  let indexed: SavedComparison[] = [];
  let indexedError: unknown;
  try { indexed = await readIndexedTasks(onBadCopy); } catch (cause) { indexedError = cause; }
  const tasks = new Map(indexed.map(comparison => [comparison.task.id, comparison]));
  const legacy = readOldList();
  if (indexedError && !legacy.records.length) throw indexedError;
  for (const comparison of legacy.records) {
    const existing = tasks.get(comparison.task.id);
    if (!existing || comparison.task.updated_at > existing.task.updated_at) tasks.set(comparison.task.id, comparison);
  }
  return { copies: [...tasks.values()], oldListDamaged: legacy.damaged };
}

export async function readBrowserTasks(): Promise<SavedComparison[]> {
  return (await readBrowserCopies()).copies;
}

/** Resolve only after the write commits and the pinned comparison can be read back. */
export async function saveBrowserTask(comparison: SavedComparison): Promise<void> {
  const validated = savedComparisonSchema.parse(comparison);
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(validated);
    transaction.oncomplete = () => { database.close(); resolve(); };
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error("Browser storage is full or unavailable.")); };
  });
  const restored = (await readIndexedTasks()).find(item => item.task.id === validated.task.id);
  if (!restored || JSON.stringify(restored) !== JSON.stringify(validated)) throw new Error("The browser save could not be verified. Download a backup before leaving this page.");
}

/** Remove only the version uploaded, preserving a newer edit made in another tab. */
export async function removeBrowserTask(comparison: SavedComparison): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    const request = store.get(comparison.task.id);
    request.onsuccess = () => {
      if (request.result?.task.updated_at === comparison.task.updated_at) store.delete(comparison.task.id);
    };
    transaction.oncomplete = () => { database.close(); resolve(); };
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error("Browser copy could not be removed.")); };
  });
  const legacy = readSavedTasks(localStorage.getItem(TASK_STORAGE_KEY));
  const remaining = legacy.filter(item => item.task.id !== comparison.task.id || item.task.updated_at !== comparison.task.updated_at);
  if (remaining.length !== legacy.length) {
    if (remaining.length) localStorage.setItem(TASK_STORAGE_KEY, JSON.stringify(remaining));
    else localStorage.removeItem(TASK_STORAGE_KEY);
  }
}

/** Removes one task from the legacy localStorage JSON. Returns null when nothing remains. Throws on malformed data, so nothing is deleted half-way. */
export function withoutLegacyTask(raw: string | null, taskId: string): string | null {
  if (!raw) return null;
  const records = JSON.parse(raw) as Array<{ task?: { id?: unknown } } | null>;
  if (!Array.isArray(records)) throw new Error("Browser-saved tasks could not be read.");
  const remaining = records.filter(record => record?.task?.id !== taskId);
  return remaining.length ? JSON.stringify(remaining) : null;
}

/**
 * Deletes this browser's copy of a task, including a copy kept after its shared task was deleted.
 * Unlike removeBrowserTask there is no updated_at guard, because the user asked for this delete.
 * Makes no server call.
 */
export async function deleteBrowserTask(taskId: string): Promise<void> {
  const raw = localStorage.getItem(TASK_STORAGE_KEY);
  const remaining = withoutLegacyTask(raw, taskId);
  if (remaining !== raw) {
    if (remaining) localStorage.setItem(TASK_STORAGE_KEY, remaining);
    else localStorage.removeItem(TASK_STORAGE_KEY);
  }
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).delete(taskId);
    transaction.oncomplete = () => { database.close(); resolve(); };
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error("Browser copy could not be removed.")); };
  });
}

// ---- One comparison at a time, for the pages that replaced the old planner. A version is a copy's `updated_at`.

/** Runs `work` in one transaction and resolves with what it returned through `done`, once that is committed. */
async function inStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      let result: { value: T } | undefined;
      transaction.oncomplete = () => result ? resolve(result.value) : reject(new Error("Browser storage gave no answer."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage is full or unavailable."));
      work(transaction.objectStore(storeName), value => { result = { value }; });
    });
  } finally { database.close(); }
}

const versionOf = (record: unknown) => (record as { task?: { updated_at?: unknown } } | undefined)?.task?.updated_at;
const isNewer = (left: unknown, right: unknown) => Date.parse(String(left)) > Date.parse(String(right));
const oldCopyOf = (id: string) => readOldList().records.filter(item => item.task.id === id)
  .reduce<SavedComparison | undefined>((newest, item) => newest && !isNewer(versionOf(item), versionOf(newest)) ? newest : item, undefined);
/** The copy that counts: the database's, unless the old list has a newer one. */
const newestOf = <T>(indexed: T | undefined, old: T | undefined) => !indexed || (old && isNewer(versionOf(old), versionOf(indexed))) ? old : indexed;

/** Which copies may go: these versions, or whatever the caller recognises. */
type Known = string[] | ((copy: SavedComparison) => boolean);
const isKnown = (known: Known, copy: SavedComparison) => typeof known === "function" ? known(copy) : known.includes(copy.task.updated_at);

/** Takes the known versions of one copy off the old list. Leaves a list it can't read alone. */
function dropFromOldList(id: string, known: Known): boolean {
  const { records } = readOldList();
  const left = records.filter(item => item.task.id !== id || !isKnown(known, item));
  if (left.length === records.length) return false;
  if (left.length) localStorage.setItem(TASK_STORAGE_KEY, JSON.stringify(left));
  else localStorage.removeItem(TASK_STORAGE_KEY);
  return true;
}

/** One comparison's copy. Throws when there may be one that can't be read, so nobody takes it for missing. */
export async function readBrowserCopy(id: string): Promise<{ copy: SavedComparison | null; oldListDamaged: boolean }> {
  const old = oldCopyOf(id);
  let copy: SavedComparison | undefined;
  try {
    const record = await inStore<unknown>("readonly", (store, done) => {
      const request = store.get(id);
      request.onsuccess = () => done(request.result);
    });
    if (record !== undefined) copy = savedComparisonSchema.parse(record) as SavedComparison;
  } catch (cause) {
    if (!old) throw new Error("This browser's copy could not be read.", { cause });
  }
  return { copy: newestOf(copy, old) ?? null, oldListDamaged: readOldList().damaged };
}

/**
 * Writes a copy and reads it back, only if this browser still holds the version `expected` (null: none) or nothing.
 * Anything else was saved in another tab: it stays, and the answer is "changed".
 * `instead` is a copy this one takes the place of, removed in the same transaction if it's still that version.
 */
export async function replaceBrowserCopy(comparison: SavedComparison, expected: string | null, instead?: SavedComparison, requireSource = false): Promise<"saved" | "changed"> {
  const copy = savedComparisonSchema.parse(comparison) as SavedComparison;
  const { id, updated_at } = copy.task;
  const outcome = await inStore<"saved" | "changed">("readwrite", (store, done) => {
    const request = store.get(id);
    request.onsuccess = () => {
      const held = newestOf<unknown>(request.result, oldCopyOf(id));
      if (requireSource && !instead && held === undefined) return done("changed");
      if (held !== undefined && versionOf(held) !== expected) return done("changed");
      if (!instead) {
        store.put(copy);
        return done("saved");
      }
      const replaced = store.get(instead.task.id);
      replaced.onsuccess = () => {
        // Only one tab may claim a clash for sharing under a new id.
        const source = newestOf<unknown>(replaced.result, oldCopyOf(instead.task.id));
        if (requireSource && versionOf(source) !== instead.task.updated_at) return done("changed");
        store.put(copy);
        if (versionOf(replaced.result) === instead.task.updated_at) store.delete(instead.task.id);
        done("saved");
      };
    };
  });
  if (outcome === "changed") return outcome;
  if (requireSource && instead) dropFromOldList(instead.task.id, [instead.task.updated_at]);
  const stored = await inStore<unknown>("readonly", (store, done) => {
    const request = store.get(id);
    request.onsuccess = () => done(request.result);
  });
  if (JSON.stringify(stored) !== JSON.stringify(copy)) throw new Error("The browser save could not be verified.");
  // The new copy is safe, so an old-list one it was made from has done its work.
  try { if (expected) dropFromOldList(id, [expected, updated_at]); } catch { /* It's older, so it never opens. */ }
  return outcome;
}

/**
 * Removes a copy only if it is a known one, looked at in the same transaction, so an edit from another tab stays.
 * `left` is what this browser still holds under that id: "unread" is a copy nobody can read, which stays too.
 */
export async function removeBrowserCopy(id: string, known: Known): Promise<{ removed: boolean; left: SavedComparison | "unread" | null }> {
  const { removed, left } = await inStore<{ removed: boolean; left: SavedComparison | "unread" | null }>("readwrite", (store, done) => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result === undefined) return done({ removed: false, left: null });
      const { success, data } = savedComparisonSchema.safeParse(request.result);
      if (success ? !isKnown(known, data as SavedComparison) : typeof known === "function" || !known.includes(String(versionOf(request.result))))
        return done({ removed: false, left: success ? data as SavedComparison : "unread" });
      store.delete(id);
      done({ removed: true, left: null });
    };
  });
  const dropped = dropFromOldList(id, known), old = oldCopyOf(id);
  return { removed: removed || dropped, left: left === "unread" ? old ?? left : newestOf(left ?? undefined, old) ?? null };
}
