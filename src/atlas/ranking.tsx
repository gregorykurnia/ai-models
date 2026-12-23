"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo } from "react";
import { day } from "@/lib/day";
import type { RankingData } from "@/lib/ranking-data";
import { leadSentence, ranking } from "@/lib/rankings";
import { formatCost } from "@/lib/score-format";
import { ListPage } from "./list-page";
import type { Sort } from "./ranking-tools";
import { Row, RowNote } from "./row";
import { LinkList } from "./side-list";
import { NO_STARS, Star, useStars } from "./star";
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

function View({ data, controls, built }: { data: RankingData; controls: FilterControls; built?: boolean }) {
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

  const one = (row: (typeof shown)[number], leader?: boolean) =>
    <Row key={leader ? "leader" : row.key} model={row} href={`/models/${row.slug}`} place={row.rank} distance={row.distance} behind={row.behind} first={row.first}
      reference={leader} far={leader ? "The leader, for reference" : undefined} score={row.scoreText} cost={formatCost(row.cost, data.costDecimals)}><Star model={row} on={stars.has(row.key)} /></Row>;

  return <ListPage built={built} controls={controls} sorts={SORTS} name={data.name} id={data.slug} choose="Choose another evaluation" small={`One of ${title}`}
    others={{ title, unit: "models", list: <><LinkList title="In the average rank" links={links(true)} /><LinkList title="Not in the average rank" links={links(false)} /></> }}
    say={[cheapest ? "Cheapest first. The number on the left is still each model’s rank." : lead, data.costNote].filter(Boolean).join(" ")}
    score={data.kind === "elo" ? "Elo score" : "Score"} cost="Cost per task" companies={companies} count={count} total={total} stars={kept && kept.size} flat={cheapest}
    link={<Link className="link soft" href={`/table/${data.slug}`} prefetch={false}>Open as a full table</Link>}
    source={<>Captured {day(data.captured)} from {data.source ? <a href={data.source} target="_blank" rel="noreferrer">Artificial Analysis</a> : "Artificial Analysis"}.</>}>
    {reference && one(reference, true)}
    {shown.flatMap((row, i) => [
      i === beyond && <RowNote key="beyond">From here on, the number shows how far behind the leader each model is.</RowNote>,
      i === unpriced && <RowNote key="unpriced" plain>{missingCosts === 1 ? "This model has no published cost." : `These ${missingCosts} models have no published cost. They’re in rank order.`}</RowNote>,
      one(row),
    ])}
  </ListPage>;
}
