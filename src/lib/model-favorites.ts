export const FAVORITES_STORAGE_KEY = "model-benchmarks:model-favorites:v1";
const changedEvent = "model-benchmarks:favorites-changed";

/** The starred models, or null when there is a list but it can't be read: storage threw, or the record is damaged. Never write over that one. */
export function readModelFavorites(): string[] | null {
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { version, identities } = parsed as { version?: unknown; identities?: unknown };
    if (version !== 1 || !Array.isArray(identities) || !identities.every(value => typeof value === "string" && value)) return null;
    return [...new Set<string>(identities)];
  } catch { return null; }
}

/** Adds or removes one star. It reads the list again first, as another tab may have changed it, and leaves an unreadable one alone. */
export function setModelFavorite(identity: string, on: boolean): "saved" | "unreadable" | "unsaved" {
  const kept = readModelFavorites();
  if (!kept) return "unreadable";
  const others = kept.filter(each => each !== identity);
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify({ version: 1, identities: on ? [...others, identity] : others }));
    window.dispatchEvent(new Event(changedEvent));
    return "saved";
  } catch { return "unsaved"; }
}

export function subscribeToModelFavorites(onChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === FAVORITES_STORAGE_KEY || event.key === null) onChange();
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(changedEvent, onChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(changedEvent, onChange);
  };
}
