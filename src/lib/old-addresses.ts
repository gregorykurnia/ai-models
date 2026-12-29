import { terminalBenchRedirect } from "./leaderboard-redirects";
import { personalityHref } from "./personality-ranking";

/** The styles and traits of the old Personality addresses. Written out, since the proxy shouldn't carry the scores; a test holds it to the data. */
export const oldStyles: Record<string, readonly string[]> = {
  expressiveness: ["lexicallyVaried", "eloquent", "literate", "naturalSounding", "metaphorical"],
  organization: ["structured", "scannable", "summarizesBottomLine", "answerFirst"],
  informativeness: ["informationDense", "evidenceBased", "resourceSpecific", "providesActionableGuidance", "pragmatic"],
  transparency: ["truthful", "admitsUncertainty", "disclaimsWithAssumptions", "flagsNuances", "sycophantic"],
  warmth: ["friendly", "humorous", "sincere", "emotionallyIntelligent"],
  conviction: ["direct", "confident", "opinionated", "constructivelyPushesBack"],
  imagination: ["creative", "openEnded"],
  slop: ["slop"],
};
/** Less of these is better, so their pages start with the least. */
export const oldLow: readonly string[] = ["sycophantic", "slop"];

const masterColumns: Record<string, string> = {
  "aggregate-score": "average", "intelligence-index-cost": "cost_usd", "time-per-task": "time_per_task", "first-answer": "first_answer",
};
const leaderboardColumns = ["source_rank", "model", "score_value", "cost_usd", "time_per_task", "first_answer", "release_date_label", "confidence_interval_display"];

const address = (path: string, query: URLSearchParams) => path + (query.size ? `?${query}` : "");

/** The search, companies and stars, under the names they have now. */
function filters(old: URLSearchParams, search: string, company: string, starred: string) {
  const next = new URLSearchParams(), text = old.get(search);
  if (text?.trim()) next.set("q", text);
  for (const name of new Set(old.getAll(company))) if (name) next.append("provider", name);
  if (old.get(starred) === "1") next.set("starred", "1");
  return next;
}

function master(old: URLSearchParams) {
  const next = filters(old, "mq", "mp", "mf"), column = old.get("ms") || "intelligence-index";
  if (column !== "provider") { // the new table isn't ordered by company
    next.set("sort", Object.hasOwn(masterColumns, column) ? masterColumns[column] : column);
    next.set("direction", old.get("md") === "desc" ? "desc" : "asc");
  }
  return address("/table", next);
}

function leaderboard(slug: string, old: URLSearchParams) {
  const next = new URLSearchParams(old);
  // The old page took the last of a repeated key, the new one takes the first.
  for (const name of ["q", "sort", "direction"]) if (old.getAll(name).length > 1) next.set(name, old.getAll(name).at(-1)!);
  for (const name of ["page", "size"]) next.delete(name);
  const sort = next.get("sort") ?? "", descending = next.get("direction") === "desc";
  const column = leaderboardColumns.includes(sort) ? sort : "source_rank";
  const now = slug === terminalBenchRedirect.from ? terminalBenchRedirect.to : slug;
  if (sort === "provider") {
    next.delete("sort");
    next.delete("direction");
  } else if (descending || column !== "source_rank" && column !== "cost_usd") {
    next.set("sort", column);
    next.set("direction", descending ? "desc" : "asc"); // the table starts a score with the highest, the old page with the lowest
    return address(`/table/${now}`, next);
  }
  return address(`/leaderboards/${now}`, next);
}

function personality(old: URLSearchParams) {
  const index = old.get("index"), wanted = old.get("trait") ?? "";
  // An index that isn't one showed every style. A trait counted only within its own index.
  const style = index || Object.keys(oldStyles).find(key => oldStyles[key].includes(wanted)) || "";
  const traits = Object.hasOwn(oldStyles, style) ? oldStyles[style] : null;
  const trait = traits && (traits.includes(wanted) ? wanted : traits.length === 1 ? traits[0] : null);
  const columns = trait ? ["percentile", "elo"] : traits ? [style, ...traits] : Object.keys(oldStyles);

  const sort = old.get("s") ?? "", direction = old.get("d"), known = columns.includes(sort);
  const key = trait ?? (known ? sort : columns[0]), low = oldLow.includes(key);
  const next = filters(old, "q", "p", "f");
  // The old page read a direction only together with a column.
  if (known && (direction === "asc" || direction === "desc") && (direction === "asc") !== low) next.set("sort", "least");
  return address(personalityHref(key), next);
}

function saved(old: URLSearchParams) {
  const next = new URLSearchParams(), text = old.get("q");
  if (text?.trim()) next.set("q", text);
  for (const id of new Set(old.getAll("category"))) if (id) next.append("category", id);
  return address("/saved", next);
}

/**
 * Where an address of the site before the redesign, or of the Workflows pages that Picks replaced, is now, or null when it still works as it is. `path` is as it was asked for,
 * still encoded. proxy.ts calls it for the addresses that can be old: its `matcher` lists them, by the same names as here.
 */
export function newAddress(path: string, old: URLSearchParams): string | null {
  const has = (...names: string[]) => names.some(name => old.getAll(name).some(Boolean));
  const [, section, id, ...rest] = path.split("/");
  if (rest.length) return null;
  if (path === "/") return has("mq", "mp", "mf", "ms", "md", "mi", "mz", "mview") ? master(old) : null;
  if (path === "/personality") return has("index", "trait", "s", "d", "p", "f", "i", "z") ? personality(old) : null;
  if (section === "leaderboards" && id) {
    const next = leaderboard(id, old);
    return next === address(path, old) ? null : next;
  }
  if (section === "workflows") return "/picks";
  if (section !== "suitability") return null;
  if (!id) {
    const category = old.get("category");
    return address("/compare", new URLSearchParams(category ? { category } : {}));
  }
  if (id === "saved") return saved(old);
  return `/saved/${id}${old.get("edit") === "1" ? "/edit" : ""}`;
}
