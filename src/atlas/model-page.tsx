import Link from "next/link";
import type { CSSProperties } from "react";
import type { ModelData } from "@/lib/model-data";
import { BackLink } from "./back-link";
import { Page } from "./frame";
import { OtherSettings } from "./other-settings";
import { ModelStar } from "./star";
import { Writing } from "./writing";

function Fact({ label, value, unit }: { label: string; value?: string; unit?: string }) {
  return <div><dt>{label}</dt>{value == null
    ? <dd className="na" aria-label="Not available">–</dd>
    : <dd>{value}{unit && <> <small>{unit}</small></>}</dd>}</div>;
}

export function ModelPage({ data }: { data: ModelData }) {
  const { model, cost, speed, average, dimensions, places, missing, settings, fallback, released, voice } = data;
  const { name, setting, company, full } = model;
  const summary = !places.length ? "Not ranked in any evaluation yet."
    : places.length === 1 ? `Ranked in one evaluation so far: ${places[0].name}.`
    : `Strongest in ${places[0].name}, weakest in ${places.at(-1)!.name}. The further right, the smaller the share of models it beats.`;
  const absent = places.length === 1 && missing.length > 1 ? `the other ${missing.length} evaluations`
    : new Intl.ListFormat("en-GB").format(missing);
  const averageLabel = !average ? "Average rank" : average.count < dimensions
    ? `Average rank (${average.count} of ${dimensions})` : `Average rank (${average.count} evaluations)`;

  return <Page dock={<BackLink fallback={fallback} dock />}>
    <div className="stage one">
      <div className="head in">
        <BackLink fallback={fallback} />
        <h1 id="h" tabIndex={-1}>{name}{setting && <> <span className="set">{setting}</span></>}</h1>
        <p className="say">{company}. {summary}</p>
      </div>
      <aside className="facts" aria-label="Cost and speed">
        <div className="fa in">
          <dl>
            <Fact label={cost?.name ? `Cost per ${cost.name} task` : "Cost per task"} value={cost?.value} />
            <Fact label="Time per task" value={speed?.time_per_task_s == null ? undefined : (speed.time_per_task_s / 60).toFixed(1)} unit="min" />
            <Fact label="First answer after" value={speed?.first_answer_s?.toFixed(1)} unit="s" />
            <Fact label={averageLabel} value={average?.score.toFixed(1)} />
          </dl>
          <ModelStar identity={model.key} />
        </div>
        <div className="fb in">
          <OtherSettings settings={settings} fallback={fallback} />
          {released && <p className="full">Released {released}</p>}
          {full.replace(/[()]/g, "") !== [name, setting].filter(Boolean).join(" ") &&
            <p className="full" style={released ? { marginTop: 8 } : undefined}>Full name: {full}</p>}
        </div>
      </aside>
      <section className="places" aria-labelledby="h">
        {!!places.length && <>
          <p className="in order">{places.length > 1 && "Its rank is on the left, best first. Ties don’t count as beaten."}
            {average && <> <span id="in-average">* Included in the average.</span></>}</p>
          <ol>{places.map(({ slug, name, href, rank, total, beaten, distance, inAverage }) =>
            <li key={slug} className={rank === 1 ? "row best" : "row"} style={{ "--g": (rank === 1 ? 0 : Math.max(distance, .04)).toFixed(4) } as CSSProperties}>
              <span className="n">{rank}</span>
              <span className="way"><i /><span className="who"><b>
                <Link href={href} prefetch={false} aria-describedby={inAverage ? "in-average" : undefined}>{name}</Link>
                {inAverage && <span aria-hidden="true">*</span>}
              </b></span></span>
              <span className="v"><span className="s">{rank === 1 ? "Leads" : `Beats ${Math.floor(beaten * 100)}%`}</span><span className="c">of {total}</span></span>
            </li>)}</ol>
        </>}
        <p className="unranked in">{!!places.length && absent && `No rank in ${absent}.`}</p>
        {voice && <Writing voice={voice} />}
      </section>
    </div>
  </Page>;
}
