"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo } from "react";
import { day } from "@/lib/day";
import { carryFilters } from "@/lib/filters";
import { personalityHref, voiceRanking, voiceSentence, voiceSorts, type VoiceData, type VoiceLink } from "@/lib/personality-ranking";
import { ListPage } from "./list-page";
import { Row, RowNote } from "./row";
import { ListLink } from "./side-list";
import { NO_STARS, Star, useStars } from "./star";
import { rememberList } from "./tab-memory";
import { noFilters, useFilters, type FilterControls } from "./use-filters";

const SORT_NAMES = voiceSorts(false).map(([value]) => value);

/** The page of one style or trait: the ranking again, by how a model writes. */
export default function Personality({ data }: { data: VoiceData }) {
  return <Suspense fallback={<View data={data} controls={noFilters(SORT_NAMES)} built />}><Live data={data} /></Suspense>;
}

function Live({ data }: { data: VoiceData }) {
  const search = useSearchParams();
  useEffect(() => { rememberList({ name: data.label, href: location.pathname + location.search }); }, [data.label, search]);
  return <View data={data} controls={useFilters(SORT_NAMES)} />;
}

/** The styles, with the traits of the current one, or of `all`. */
function Styles({ data: { styles, styleKey, key: now, low: nowLow }, filters, all }: { data: VoiceData; filters: FilterControls["filters"]; all?: boolean }) {
  function link({ key, label, low }: VoiceLink, traits?: number) {
    // The flipped order is the least of one and the most of another. Between those two, the other's usual order is what was on screen.
    const carry = carryFilters(low === nowLow ? filters : { ...filters, sort: SORT_NAMES[0] }, SORT_NAMES);
    return <ListLink key={key} href={personalityHref(key) + carry} name={label} extra={traits && `${traits} trait${traits === 1 ? "" : "s"}`} current={key === now} />;
  }
  return <ul>{styles.flatMap(style => [
    link(style, style.traits.length),
    (all || style.key === styleKey) && style.traits.length > 1 && <li key={`${style.key} traits`}><ul className="deep">{style.traits.map(trait => link(trait))}</ul></li>,
  ])}</ul>;
}

function View({ data, controls, built }: { data: VoiceData; controls: FilterControls; built?: boolean }) {
  const { filters } = controls, kept = useStars(), stars = kept ?? NO_STARS;
  const { low, rows, styles, style } = data, flipped = filters.sort === "least", trait = data.kind === "trait";
  const { shown, count, total, reference } = voiceRanking(rows, low, {
    query: filters.query, companies: filters.companies, stars: filters.starred ? stars : undefined, flipped, limit: filters.show,
  });
  const say = useMemo(() => voiceSentence(data, flipped), [data, flipped]);
  const companies = useMemo(() => rows.map(row => row.company), [rows]);
  const beyond = shown.findIndex(row => row.beyond);
  const title = `${styles.length} styles`, traits = styles.reduce((sum, each) => sum + each.traits.length, 0);

  const one = (row: (typeof shown)[number], first?: boolean) =>
    <Row key={first ? "first" : row.key} model={row} href={`/models/${row.slug}`} place={row.place} distance={row.distance} behind={row.behind} rising={low !== flipped} first={row.first}
      reference={first} far={first ? "First, for reference" : undefined} score={row.valueText} cost={row.percentileText}><Star model={row} on={stars.has(row.key)} /></Row>;

  return <ListPage built={built} controls={controls} sorts={voiceSorts(low)} name={data.label} id={data.key} choose="Choose another style"
    small={style ? `A trait of ${style.label}` : `One of ${title}`}
    others={{ title, list: <Styles data={data} filters={filters} />, sheetTitle: `${title}, ${traits} traits`, sheetList: <Styles data={data} filters={filters} all /> }}
    say={say} score={trait ? "Elo score" : "Percentile"} cost={trait ? "Percentile" : undefined} companies={companies} count={count} total={total} stars={kept && kept.size}
    link={trait ? <Link className="link soft" href={`/table/${data.key}`} prefetch={false}>Open as a full table</Link>
      : <Link className="link soft" href="/table/personality" prefetch={false}>All {title} in one table</Link>}
    source={<>
      {trait ? "Elo comes from judging two answers at a time. It’s rounded here, so models that tie can still have different percentiles." : "A percentile says how a model compares with the others tested: 90 means it shows more of this than about 90% of them."}
      {style && <> {data.label} is part of <Link href={personalityHref(style.key)} prefetch={false}>{style.label}</Link>.</>}
      {" "}Captured {day(data.captured)} from <a href={data.source} target="_blank" rel="noreferrer">Artificial Analysis</a>.
    </>}>
    {reference && one(reference, true)}
    {shown.flatMap((row, i) => [
      i === beyond && <RowNote key="beyond">From here on, the number shows how far each model is from the first.</RowNote>,
      one(row),
    ])}
  </ListPage>;
}
