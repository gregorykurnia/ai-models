"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Dock, Tap } from "./dock";
import { Ghost, Page } from "./frame";
import { Icon } from "./icons";
import { Caption, FilterSheet, MoreRows, NoneFound, Tools, type Sort } from "./ranking-tools";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";
import type { FilterControls } from "./use-filters";

type ListPageProps = {
  /** The page as it was built, before the address is read. */
  built?: boolean;
  controls: FilterControls;
  sorts: readonly Sort[];
  name: string;
  /** Tells this list from the others the same component shows. */
  id: string;
  /** What the title's button and the bar say about the name: "Choose another evaluation", "One of 21 evaluations". */
  choose: string;
  small: string;
  /** The other lists: beside the page, and in the sheet, where they can be more. */
  others: { title: string; unit?: string; list: ReactNode; sheetTitle?: string; sheetList?: ReactNode };
  say: string;
  /** Over the two columns of numbers. */
  score: string;
  cost?: string;
  /** Of every model in the list, for the filter. */
  companies: readonly string[];
  count: number;
  total: number;
  /** How many stars there are, or null when they can't be read. */
  stars: number | null;
  /** Without the strip and its dots. */
  flat?: boolean;
  /** The rows. */
  children: ReactNode;
  /** After "Show more". */
  link: ReactNode;
  source: ReactNode;
};

/** The page of a ranked list of models: an evaluation's, a style's or a trait's. */
export function ListPage({ built, controls: given, sorts, name, id, choose, small, others, say, score, cost, companies, count, total, stars, flat, children, link, source }: ListPageProps) {
  const list = useSheet(), choices = useSheet(), field = useRef<HTMLInputElement>(null), sought = useRef(false), [finding, setFinding] = useState(false);
  useEffect(() => {
    if (built || location.hash !== "#find") return;
    history.replaceState(null, "", location.pathname + location.search);
    sought.current = true;
    setFinding(true);
  }, [built, id]);
  // On a phone the field only shows once `finding` is on the page, which on a slow one can take longer than a frame.
  useEffect(() => {
    if (!finding || !sought.current) return;
    sought.current = false;
    scrollTo(0, 0);
    field.current?.focus();
  }, [finding]);
  const controls = { ...given, clear() { setFinding(false); given.clear(); } };
  const { filters } = controls;

  return <Page dock={<>
    <Dock small={small} name={name} onPick={list.open}>
      <Tap icon="find" live={!!filters.query.trim()} onClick={() => { flushSync(() => setFinding(true)); scrollTo(0, 0); field.current?.focus(); }}>Search</Tap>
      <Tap icon="tune" live={filters.sort !== sorts[0][0] || filters.starred || filters.companies.size > 0} onClick={choices.open}>Filter</Tap>
    </Dock>
    <Sheet sheet={list} title={others.sheetTitle ?? others.title}><div className="list">{others.sheetList ?? others.list}</div></Sheet>
    <FilterSheet sheet={choices} controls={controls} sorts={sorts} companies={companies} />
  </>}>
    <div className={built ? "stage built" : "stage"}>
      <section aria-labelledby="h">
        <div className="head in">
          <h1 id="h" tabIndex={-1}><span className="wide">{name}</span><button className="narrow" type="button" aria-haspopup="dialog" aria-label={`${name}. ${choose}`} onClick={list.open}>{name}<Icon name="down" /></button></h1>
          <p className="say">{say}</p>
          <Tools controls={controls} sorts={sorts} finding={finding} field={field} sheet={choices} />
          <Caption controls={controls} count={count} total={total} score={score} cost={cost} />
        </div>
        {built && <Ghost />}
        <ol className={flat ? "rows flat" : "rows"}>{children}</ol>
        <div className="in after">
          {count ? <div className="rest"><MoreRows controls={controls} count={count} />{link}</div>
            : <NoneFound controls={controls} stars={stars} total={total} />}
          <p className="small source">{source}</p>
        </div>
      </section>
      <Side title={others.title} unit={others.unit}>{others.list}</Side>
    </div>
  </Page>;
}
