/** What a visitor chose over a list. It lives in the address, so a link, a reload and Back all bring it back. */
export type Filters = { query: string; companies: ReadonlySet<string>; starred: boolean; sort: string; show: number; direction?: "asc" | "desc"; picks?: readonly string[] };

export const FIRST_ROWS = 25;
/** `picks`: the page lets a visitor choose evaluations. */
export type ListOptions = { first?: number; directional?: boolean; picks?: boolean };
const LONGEST_QUERY = 200;

/** `sorts`: the orders the page offers. The first is the usual one and stays out of the address. */
export function readFilters(params: URLSearchParams, sorts: readonly string[], options: ListOptions = {}): Filters {
  const sort = params.get("sort") ?? "", show = params.get("show") ?? "";
  const first = options.first ?? FIRST_ROWS, direction = params.get("direction");
  return {
    ...(options.directional && (!sort || sorts.includes(sort)) && (direction === "desc" || direction === "asc") ? { direction } : {}),
    ...(options.picks ? { picks: [...new Set(params.getAll("pick").filter(Boolean))] } : {}),
    query: (params.get("q") ?? "").slice(0, LONGEST_QUERY),
    companies: new Set(params.getAll("provider").filter(Boolean)),
    starred: params.get("starred") === "1",
    sort: sorts.includes(sort) ? sort : sorts[0],
    show: show === "all" ? Infinity : /^\d{1,6}$/.test(show) ? Math.max(first, Number(show)) : first,
  };
}

/** The address after a change. Any change but to `show` goes back to the first rows. What the page doesn't know stays as it is. */
export function writeFilters(params: URLSearchParams, change: Partial<Filters>, sorts: readonly string[], options: ListOptions = {}) {
  const first = options.first ?? FIRST_ROWS;
  const next = new URLSearchParams(params), { query, companies, starred, sort, show, direction, picks } = { ...readFilters(params, sorts, options), show: first, ...change };
  for (const name of ["q", "provider", "starred", "sort", "show"]) next.delete(name);
  if (query.trim()) next.set("q", query.slice(0, LONGEST_QUERY));
  for (const company of companies) next.append("provider", company);
  if (starred) next.set("starred", "1");
  if (sort !== sorts[0]) next.set("sort", sort);
  if (options.directional) {
    next.delete("direction");
    if (direction) next.set("direction", direction);
  }
  if (options.picks) {
    next.delete("pick");
    for (const id of picks ?? []) next.append("pick", id);
  }
  if (show > first) next.set("show", show === Infinity ? "all" : String(show));
  return next;
}

/** Whether some rows can be left out. The order alone leaves out none. */
export const isFiltering = ({ query, companies, starred }: Filters) => query.split(",").some(part => part.trim()) || companies.size > 0 || starred;

/** The same choices for another list: `?q=opus`, or nothing. It starts there with the first rows. */
export function carryFilters(filters: Filters, sorts: readonly string[], options: ListOptions = {}) {
  const text = writeFilters(new URLSearchParams(), { ...filters, show: options.first ?? FIRST_ROWS }, sorts, options).toString();
  return text && `?${text}`;
}

/**
 * Runs in the page's head, before anything is drawn. The built page holds the plain list, so an address with a filter is
 * marked, and atlas.css shows waiting rows in place of that list until the filter is applied. The page also gets the height
 * it had when it was left (`keepHeight`), or after a reload the browser couldn't scroll back down to where the reader was.
 */
export const HEAD_SCRIPT = `(function(e){new URLSearchParams(location.search).forEach(function(v,k){if(v&&/^(q|provider|starred|sort|direction|pick)$/.test(k))e.dataset.filtered=""});`
  + `try{var h=JSON.parse(sessionStorage.getItem("atlas:height"));if(h&&h[0]===location.pathname+location.search)e.style.setProperty("--height",+h[1]+"px")}catch(x){}})(document.documentElement)`;

/** Call when a list's page is left. Only the last one is kept. */
export function keepHeight(height: number) {
  try { sessionStorage.setItem("atlas:height", JSON.stringify([location.pathname + location.search, height])); } catch { /* it opens at the top */ }
}
