"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { carryFilters } from "@/lib/filters";
import { display, modelColumn, pickColumns, tableOptions, tableRows, type Column } from "@/lib/table-columns";
import { tableCsv } from "@/lib/table-csv";
import type { TableData } from "@/lib/table-data";
import { Dock, Tap } from "./dock";
import { Ghost, Page } from "./frame";
import { Icon } from "./icons";
import { Caption, FilterSheet, MoreRows, NoneFound, Tools } from "./ranking-tools";
import { Sheet, useSheet } from "./sheet";
import { LinkList } from "./side-list";
import { NO_STARS, useStars } from "./star";
import { rememberList } from "./tab-memory";
import { noFilters, useFilters, type FilterControls } from "./use-filters";

const main = [{ view: "", name: "All ranks" }, { view: "personality", name: "Personality" }];
const groups = (data: TableData) => [{ title: "", items: main }, { title: "One evaluation", items: data.evaluations }, { title: "One trait", items: data.traits }];
const href = (view: string) => view ? "/table/" + view : "/table";

export default function Table({ data }: { data: TableData }) {
  const ids = data.columns.map(c => c.id);
  // Provider is an older order for the company now shown below each model's name.
  const sorts = [data.trait ? "elo" : ids[0], ...ids, "model", "provider"];
  return <Suspense fallback={<View data={data} controls={noFilters(sorts, tableOptions)} built />}>
    <Live data={data} sorts={sorts} />
  </Suspense>;
}

function Live({ data, sorts }: { data: TableData; sorts: string[] }) {
  return <View data={data} controls={useFilters(sorts, tableOptions)} />;
}

// A model's Back link and the browser's Back both restore the scroll inside the table.
let position: { href: string; x: number; y: number } | undefined;

function View({ data, controls: given, built }: { data: TableData; controls: FilterControls; built?: boolean }) {
  const { view } = data;
  const router = useRouter(), what = useSheet(), choices = useSheet(), evaluations = useSheet();
  const field = useRef<HTMLInputElement>(null), scroller = useRef<HTMLDivElement>(null);
  const [finding, setFinding] = useState(false);
  const picks = given.filters.picks ?? [];
  const { rows, columns, picked } = data.master ? pickColumns(data.rows, data.columns, picks) : { ...data, picked: 0 };
  // The column it was ordered by may not be among the picked ones.
  const hidden = picked > 0 && data.columns.some(c => c.id === given.filters.sort) && !columns.some(c => c.id === given.filters.sort);
  const filters = hidden ? { ...given.filters, sort: "average", direction: undefined } : given.filters;
  const controls = { ...given, filters, clear() { setFinding(false); given.clear(); } };
  const { change } = controls;
  const kept = useStars();
  const { list, descending } = tableRows(rows, columns, filters, kept ?? NO_STARS);
  const companies = useMemo(() => rows.map(r => r.company), [rows]);
  const carry = carryFilters({ ...filters, sort: "", direction: undefined }, [""], tableOptions);
  const count = list.length, total = rows.length;

  const pickedName = picked === 1 ? "1 evaluation" : `${picked} evaluations`;
  const pickedSay = picked === 1 ? "Every model’s rank in the evaluation you picked. Lower is better."
    : `Every model’s rank in the ${picked} evaluations you picked. The average covers only those, skipping blanks, and lower is better.`;

  function find() {
    flushSync(() => setFinding(true));
    scrollTo(0, 0);
    field.current?.focus();
  }
  useEffect(() => {
    if (built) return;
    rememberList({ name: "Full table", href: location.pathname + location.search });
    if (location.hash === "#find") {
      history.replaceState(null, "", location.pathname + location.search);
      const frame = requestAnimationFrame(find);
      return () => cancelAnimationFrame(frame);
    }
  }, [built, controls.carry, filters.show]);

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || built) return;
    const table = box.querySelector("table")!;
    const side = box.parentElement!;
    const edge = () => {
      side.classList.toggle("more", box.scrollLeft + box.clientWidth < box.scrollWidth - 2);
      side.classList.toggle("down", box.scrollTop + box.clientHeight < box.scrollHeight - 2);
    };
    // Open on a row boundary. Names and settings can wrap, so count actual row heights
    // and reserve the border and any horizontal scrollbar. Leave scrolling itself free.
    const fit = () => {
      const limit = parseFloat(getComputedStyle(box).maxHeight);
      let height = table.tHead!.getBoundingClientRect().height + box.offsetHeight - box.clientHeight;
      for (const row of table.tBodies[0].rows) {
        const next = height + row.getBoundingClientRect().height;
        if (next > limit && row.sectionRowIndex > 0) break;
        height = next;
      }
      box.style.height = Math.ceil(height) + "px";
      edge();
    };
    fit();
    if (position?.href === location.pathname + location.search) box.scrollTo(position.x, position.y);
    position = undefined;
    const observer = new ResizeObserver(fit);
    observer.observe(table);
    window.addEventListener("resize", fit);
    box.addEventListener("scroll", edge);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      box.removeEventListener("scroll", edge);
    };
  }, [built, controls.carry, filters.show, kept]);

  function download() {
    // A click can arrive during the short pause between typing and updating the address.
    const query = field.current?.value ?? filters.query;
    const selected = query === filters.query ? list : tableRows(rows, columns, { ...filters, query }, kept ?? NO_STARS).list;
    const url = URL.createObjectURL(new Blob([tableCsv(picked ? { ...data, columns, master: undefined } : data, selected)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = view ? view + ".csv" : picked ? "picked-evaluations.csv" : "master-leaderboard.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function heading({ id, name, high }: Column) {
    const current = filters.sort === id;
    return <th key={id} scope="col" aria-sort={current ? descending ? "descending" : "ascending" : "none"}>
      <button type="button" onClick={() => change({ sort: id, direction: (current ? !descending : high) ? "desc" : "asc", show: filters.show })}>
        {name}{current && <Icon name={descending ? "down" : "up"} />}
      </button>
    </th>;
  }

  return <Page dock={<>
    <Dock small="Showing" name={data.name} onPick={what.open}>
      <Tap icon="find" live={!!filters.query.trim()} onClick={find}>Search</Tap>
      <Tap icon="tune" live={filters.starred || filters.companies.size > 0 || picked > 0} onClick={choices.open}>Filter</Tap>
    </Dock>
    <Sheet sheet={what} title="What the table shows"><div className="list">
      {groups(data).map(({ title, items }) => <LinkList key={title} title={title} links={items.map(item => ({
        ...item, href: href(item.view) + carry, current: view === item.view,
      }))} />)}
    </div></Sheet>
    <FilterSheet sheet={choices} controls={controls} sorts={[]} companies={companies}>
      {data.master && <button type="button" aria-haspopup="dialog" aria-pressed={picked > 0} onClick={evaluations.open}>{picked ? pickedName : "Pick evaluations"}</button>}
      <button type="button" onClick={download}>Export as CSV</button>
    </FilterSheet>
    {data.master && <Sheet sheet={evaluations} title="Pick evaluations" done="Done">
      <p className="lead-in">The table shows the ones you tick, and averages each model’s rank across them. If a model has no rank in one, the average uses the others.</p>
      {picked > 0 && <div className="pickrow"><button type="button" onClick={() => change({ picks: [] })}>Show all evaluations</button></div>}
      <div className="cos duo">{data.evaluations.map(({ view: id, name, extra }) =>
        <label key={id}><input type="checkbox" checked={picks.includes(id)}
          onChange={e => change({ picks: e.target.checked ? [...picks, id] : picks.filter(p => p !== id) })} />{name}<span>{extra}</span></label>)}</div>
    </Sheet>}
  </>}>
    <div className={built ? "stage wide built" : "stage wide"}><section aria-labelledby="h">
      <div className="head in">
        <h1 id="h" tabIndex={-1}>Full table</h1>
        <p className="say">{data.trait && <><b style={{ fontWeight: 600 }}>{data.name}</b>. </>}{picked ? pickedSay : data.say} Tap a heading to sort by it.</p>
        <Tools controls={controls} sorts={[]} finding={finding} field={field} sheet={choices}>
          <span className="sel"><select aria-label="What the table shows" value={view} onChange={event => router.push(href(event.target.value) + carry)}>
            {groups(data).map(({ title, items }) => {
              const options = items.map(item => <option key={item.view} value={item.view}>{item.name}</option>);
              return title ? <optgroup key={title} label={title}>{options}</optgroup> : options;
            })}
          </select><Icon name="down" /></span>
          {data.master && <button type="button" aria-haspopup="dialog" onClick={evaluations.open}><span>{picked ? pickedName : "Pick evaluations"}</span><Icon name="down" /></button>}
          <button type="button" onClick={download}><Icon name="get" />Export as CSV</button>
        </Tools>
        <Caption controls={controls} count={count} total={total} score="" />
      </div>
      {built && <Ghost />}
      <div className="side-on"><div className="tw" ref={scroller} tabIndex={0} role="region" aria-label="Full table, scrolls down and sideways">
        <table className="big">
          <thead><tr>{heading(modelColumn)}{columns.map(heading)}</tr></thead>
          <tbody>{list.slice(0, filters.show).map(row => <tr key={row.key}>
            <th scope="row"><Link href={`/models/${row.slug}`} prefetch={false} onNavigate={() => {
              const box = scroller.current!;
              position = { href: location.pathname + location.search, x: box.scrollLeft, y: box.scrollTop };
            }}><b>{row.name}</b><small>{[row.setting, row.company].filter(Boolean).join(", ")}</small></Link></th>
            {columns.map((c, i) => {
              const v = row.values[i];
              return <td key={c.id} className={v == null ? "no" : c.format === "rank" && v === 1 ? "top1" : c.lead ? "lead" : undefined}>
                {display(c, v)}{c.format === "average" && !!row.ranks && <small>{row.of && row.ranks < row.of ? `${row.ranks} of ${row.of} ranks` : row.ranks === 1 ? "1 rank" : `${row.ranks} ranks`}</small>}
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div><Icon name="down" /></div>
      <div className="in after">{count ? <div className="rest" style={{ paddingBottom: 56 }}>
        <MoreRows controls={controls} count={count} step={tableOptions.first} alwaysOfferAll />
      </div> : <NoneFound controls={controls} stars={kept && kept.size} total={total} />}</div>
    </section></div>
  </Page>;
}
