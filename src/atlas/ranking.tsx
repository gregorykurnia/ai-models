"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { day } from "@/lib/day";
import type { RankingData } from "@/lib/ranking-data";
import { leadSentence, ranking } from "@/lib/rankings";
import { formatCost } from "@/lib/score-format";
import { Dock, Tap } from "./dock";
import { Ghost, Page } from "./frame";
import { Icon } from "./icons";
import { Caption, FilterSheet, MoreRows, NoneFound, Tools, type Sort } from "./ranking-tools";
import { Row, RowNote } from "./row";
import { Sheet, useSheet } from "./sheet";
import { LinkList, Side } from "./side-list";
import { Star, useStars } from "./star";
import { rememberRanking } from "./tab-memory";
import { noFilters, useFilters, type FilterControls } from "./use-filters";

const SORTS: readonly Sort[] = [["score", "Best first"], ["cost_usd", "Cheapest first"]];
const SORT_NAMES = SORTS.map(([value]) => value);

/** The page of one evaluation. The server draws the first rows; the filters run here. */
export default function Ranking({ data }: { data: RankingData }) {
  return <Suspense fallback={<View data={data} controls={noFilters(SORT_NAMES)} built />}><Live data={data} /></Suspense>;
}

function Live({ data }: { data: RankingData }) {
  const search = useSearchParams();
  useEffect(() => {
    rememberRanking({ slug: data.slug, name: data.name, href: location.pathname + location.search });
  }, [data.slug, data.name, search]);
  return <View data={data} controls={useFilters(SORT_NAMES)} />;
}

const NO_STARS: ReadonlySet<string> = new Set();

/** `built`: the page as it was built, before the address is read. */
function View({ data, controls: given, built }: { data: RankingData; controls: FilterControls; built?: boolean }) {
  const list = useSheet(), choices = useSheet(), field = useRef<HTMLInputElement>(null), [finding, setFinding] = useState(false);
  useEffect(() => {
    if (built || location.hash !== "#find") return;
    history.replaceState(null, "", location.pathname + location.search);
    setFinding(true);
    const frame = requestAnimationFrame(() => { scrollTo(0, 0); field.current?.focus(); });
    return () => cancelAnimationFrame(frame);
  }, [built, data.slug]);
  const controls = { ...given, clear() { setFinding(false); given.clear(); } };
  const { filters, carry } = controls, kept = useStars(), stars = kept ?? NO_STARS;
  const cheapest = filters.sort === "cost_usd";
  const { shown, count, total, reference, missingCosts } = ranking(data.rows, data.kind, {
    query: filters.query, companies: filters.companies, stars: filters.starred ? stars : undefined, order: cheapest ? "cost" : "score", limit: filters.show,
  });
  const lead = useMemo(() => leadSentence(data.rows, data.kind), [data]);
  const companies = useMemo(() => data.rows.map(row => row.company), [data]);
  const beyond = shown.findIndex(row => row.beyond), unpriced = cheapest ? shown.findIndex(row => row.cost === null) : -1;

  const title = `${data.evaluations.length} evaluations`;
  const links = (average: boolean) => data.evaluations.filter(each => each.average === average)
    .map(each => ({ href: each.href + carry, name: each.name, extra: each.models, current: each.slug === data.slug }));
  const evaluations = <><LinkList title="In the average rank" links={links(true)} /><LinkList title="Not in the average rank" links={links(false)} /></>;

  const one = (row: (typeof shown)[number], leader?: boolean) =>
    <Row key={leader ? "leader" : row.key} model={row} href={`/models/${row.slug}`} place={row.rank} distance={row.distance} behind={row.behind} first={row.first}
      reference={leader} far={leader ? "The leader, for reference" : undefined} score={row.scoreText} cost={formatCost(row.cost, data.costDecimals)}><Star model={row} on={stars.has(row.key)} /></Row>;

  return <Page dock={<>
    <Dock small={`One of ${title}`} name={data.name} onPick={list.open}>
      <Tap icon="find" live={!!filters.query.trim()} onClick={() => { flushSync(() => setFinding(true)); scrollTo(0, 0); field.current?.focus(); }}>Search</Tap>
      <Tap icon="tune" live={cheapest || filters.starred || filters.companies.size > 0} onClick={choices.open}>Filter</Tap>
    </Dock>
    <Sheet sheet={list} title={title}><div className="list">{evaluations}</div></Sheet>
    <FilterSheet sheet={choices} controls={controls} sorts={SORTS} companies={companies} />
  </>}>
    <div className={built ? "stage built" : "stage"}>
      <section aria-labelledby="h">
        <div className="head in">
          <h1 id="h" tabIndex={-1}><span className="wide">{data.name}</span><button className="narrow" type="button" aria-haspopup="dialog" aria-label={`${data.name}. Choose another evaluation`} onClick={list.open}>{data.name}<Icon name="down" /></button></h1>
          <p className="say">{[cheapest ? "Cheapest first. The number on the left is still each model’s rank." : lead, data.costNote].filter(Boolean).join(" ")}</p>
          <Tools controls={controls} sorts={SORTS} finding={finding} field={field} sheet={choices} />
          <Caption controls={controls} count={count} total={total} score={data.kind === "elo" ? "Elo score" : "Score"} cost="Cost per task" />
        </div>
        {built && <Ghost />}
        <ol className={cheapest ? "rows flat" : "rows"}>
          {reference && one(reference, true)}
          {shown.flatMap((row, i) => [
            i === beyond && <RowNote key="beyond">From here on, the number shows how far behind the leader each model is.</RowNote>,
            i === unpriced && <RowNote key="unpriced" plain>{missingCosts === 1 ? "This model has no published cost." : `These ${missingCosts} models have no published cost. They’re in rank order.`}</RowNote>,
            one(row),
          ])}
        </ol>
        <div className="in after">
          {count ? <div className="rest"><MoreRows controls={controls} count={count} /><Link className="link soft" href={`/table/${data.slug}`} prefetch={false}>Open as a full table</Link></div>
            : <NoneFound controls={controls} stars={kept && kept.size} total={total} />}
          <p className="small source">Captured {day(data.captured)} from {data.source ? <a href={data.source} target="_blank" rel="noreferrer">Artificial Analysis</a> : "Artificial Analysis"}.</p>
        </div>
      </section>
      <Side title={title} unit="models">{evaluations}</Side>
    </div>
  </Page>;
}
