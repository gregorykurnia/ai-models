"use client";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { FIRST_ROWS, isFiltering } from "@/lib/filters";
import { Icon } from "./icons";
import { Sheet, type SheetState } from "./sheet";
import type { FilterControls } from "./use-filters";

/** An order the list can have: its name in the address, and on the page. */
export type Sort = readonly [value: string, label: string];

/** The search field. It searches once the typing pauses, and a pause that ends after "Clear" searches nothing. */
function Find({ controls: { filters, change }, field }: { controls: FilterControls; field: RefObject<HTMLInputElement | null> }) {
  const [typed, setTyped] = useState<string | null>(null), pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(pause.current), []);
  return <label className="find"><Icon name="find" />
    <input ref={field} type="search" value={typed ?? filters.query} maxLength={200} aria-label="Find models by name, several at once" placeholder="Names, split by commas" autoComplete="off"
      onChange={({ target: { value } }) => {
        setTyped(value);
        clearTimeout(pause.current);
        pause.current = setTimeout(() => { change({ query: value }); setTyped(null); }, 120);
      }} />
  </label>;
}

/** The controls over a list from 1120 px. Below that the phone bar has them, and only the search field shows, when `finding`. */
export function Tools({ controls, sorts, finding, field, sheet, children }: {
  controls: FilterControls; sorts: readonly Sort[]; finding: boolean; field: RefObject<HTMLInputElement | null>; sheet: SheetState; children?: ReactNode;
}) {
  const { filters: { companies, sort, starred }, change, cleared } = controls;
  return <div className={finding ? "tools finding" : "tools"} role="search">
    <Find key={cleared} controls={controls} field={field} />
    <button type="button" aria-haspopup="dialog" onClick={sheet.open}><span>{companies.size === 0 ? "All companies" : companies.size === 1 ? [...companies][0] : `${companies.size} companies`}</span><Icon name="down" /></button>
    {!!sorts.length && <span className="sel"><select aria-label="Order" value={sort} onChange={event => change({ sort: event.target.value })}>{sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><Icon name="down" /></span>}
    <button type="button" className={starred ? "on" : undefined} aria-pressed={starred} onClick={() => change({ starred: !starred })}><Icon name="star" />Starred</button>
    {children}
  </div>;
}

/** The line over the rows: how many there are, "Clear", and what the columns hold. */
export function Caption({ controls: { filters, clear }, count, total, score, cost }: { controls: FilterControls; count: number; total: number; score: string; cost?: string }) {
  const filtering = isFiltering(filters);
  return <p className="cap">
    <span><span aria-live="polite">{filtering ? `${count} of ${total}` : `${total} model${total === 1 ? "" : "s"}`}</span>{filtering && <button className="clear" type="button" onClick={clear}>Clear</button>}</span>
    {count > 0 && <span className="cols"><span className="c0">{score}</span>{cost && <> <span className="c1">{cost}</span></>}</span>}
  </p>;
}

/** Order, stars and companies, in one sheet. `companies` are those of the list's models. */
export function FilterSheet({ sheet, controls: { filters, change }, sorts, companies, children }: { children?: ReactNode; sheet: SheetState; controls: FilterControls; sorts: readonly Sort[]; companies: readonly string[] }) {
  // A company chosen on another list may have nothing here. It stays in the sheet, or it couldn't be unticked.
  const models = new Map([...filters.companies].map(company => [company, 0]));
  for (const company of companies) models.set(company, (models.get(company) ?? 0) + 1);
  function choose(company: string, on: boolean) {
    const next = new Set(filters.companies);
    if (on) next.add(company); else next.delete(company);
    change({ companies: next });
  }
  return <Sheet sheet={sheet} title={sorts.length ? "Filter and order" : "Filter"} done="Done">
    <div className="pickrow">
      {sorts.map(([value, label]) => <button key={value} type="button" aria-pressed={filters.sort === value} onClick={() => change({ sort: value })}>{label}</button>)}
      <button type="button" aria-pressed={filters.starred} onClick={() => change({ starred: !filters.starred })}>Starred only</button>
      {children}
    </div>
    <h2 className="sub">Companies</h2>
    <div className="cos duo">{[...models].sort(([a, m], [b, n]) => n - m || a.localeCompare(b)).map(([company, count]) =>
      <label key={company}><input type="checkbox" checked={filters.companies.has(company)} onChange={event => choose(company, event.target.checked)} />{company}<span>{count}</span></label>)}</div>
  </Sheet>;
}

/** "Show 25 more" and "Show all" under the rows. */
export function MoreRows({ controls: { filters, change }, count, step = FIRST_ROWS, alwaysOfferAll }: { controls: FilterControls; count: number; step?: number; alwaysOfferAll?: boolean }) {
  const left = count - filters.show;
  if (left <= 0) return null;
  return <>
    <button className="link" type="button" onClick={() => change({ show: filters.show + step })}>Show {Math.min(step, left)} more</button>
    {(alwaysOfferAll || left > step) && <button className="link soft" type="button" onClick={() => change({ show: Infinity })}>Show all {count}</button>}
  </>;
}

/** In place of the rows when a filter leaves none. */
/** `stars`: how many there are, or null when they can't be read. */
export function NoneFound({ controls: { filters, clear }, stars, total }: { controls: FilterControls; stars: number | null; total: number }) {
  return <div className="none-found">
    <p>{filters.starred && stars === null ? "Your stars can’t be read. They haven’t been changed." : filters.starred && !stars ? "Nothing starred yet. Tap the star beside a model to keep it here." : "No models match. Try a shorter name or fewer filters."}</p>
    <button className="link" type="button" onClick={clear}>Show all {total} models</button>
  </div>;
}
