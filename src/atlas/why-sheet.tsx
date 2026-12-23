"use client";
import Link from "next/link";
import type { StepData, StepRow } from "@/lib/workflow-data";
import { Sheet, type SheetState } from "./sheet";

export type Why = { step: StepData; row: StepRow };

const AIMS = { high: "High", moderate: "Middle", low: "Low" };
export const whole = (value: number | null) => value === null ? "–" : String(Math.round(value));

/** Why a model got its fit in a step: what the step wants of its writing, and the ranks it needs. `onLeave` runs when the visitor goes on to the model's page. */
export function WhySheet({ sheet, why, onLeave }: { sheet: SheetState; why: Why | null; onLeave: (step: StepData) => void }) {
  return <Sheet sheet={sheet} title={why && [why.row.name, why.row.setting].filter(Boolean).join(" ")}>{why && <WhyTables {...why} onLeave={onLeave} />}</Sheet>;
}

export function WhyTables({ step, row, onLeave }: Why & { onLeave?: (step: StepData) => void }) {
  return <>
    <p className="lead-in">{row.fit === null ? `No fit for “${step.title}” yet. Its writing hasn’t been scored on any of these.`
      : `Fit ${whole(row.fit)} for “${step.title}”. That’s ${row.points.filter(points => points !== null).length === 1 ? "its points below" : "the average of the points below"}.`}</p>
    <table className="sets" style={{ marginTop: 0 }}>
      <thead><tr><th scope="col">Style</th><th scope="col">Percentile</th><th scope="col">Wanted</th><th scope="col">Points</th></tr></thead>
      <tbody>{step.wants.map(({ label, aim }, i) =>
        <tr key={i}><th scope="row">{label}</th><td>{whole(row.percentiles[i])}</td><td>{AIMS[aim]}</td><td>{whole(row.points[i])}</td></tr>)}</tbody>
    </table>
    {!!step.evaluations.length && <table className="sets" style={{ marginTop: 20 }}>
      <thead><tr><th scope="col">Evaluation</th><th scope="col">Rank</th><th scope="col">Needs</th></tr></thead>
      <tbody>{step.evaluations.map(({ name, needs }, i) => { const rank = row.ranks[i]; return (
        <tr key={name}><th scope="row">{name}</th><td>{rank ? `${rank.rank} of ${rank.cohortSize}` : "–"}</td><td>{needs === null ? "–" : `Top ${needs}`}</td></tr>); })}</tbody>
    </table>}
    <div className="acts"><Link className="act" href={`/models/${row.slug}`} prefetch={false} onClick={() => onLeave?.(step)}>See all its ranks</Link></div>
  </>;
}
