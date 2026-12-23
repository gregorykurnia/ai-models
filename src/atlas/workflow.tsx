"use client";
import Link from "next/link";
import { Fragment, useEffect, useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { day } from "@/lib/day";
import type { StepData, StepNote, StepRow, WorkflowData, YourModels } from "@/lib/workflow-data";
import { Dock } from "./dock";
import { Page } from "./frame";
import { Icon } from "./icons";
import { Row } from "./row";
import { useScrollSpy } from "./scroll-spy";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";
import { NO_STARS, Star, useStars } from "./star";
import { rememberList } from "./tab-memory";
import { WhySheet, whole, type Why } from "./why-sheet";

const list = new Intl.ListFormat("en-GB"), listed = (names: string[]) => list.format(names);
const stepsIn = (count: number) => `${count} step${count === 1 ? "" : "s"}`;
const WANT = { high: "Strong on", moderate: "Balanced on", low: "Low on" };
/** A dot at the end of the strip is this much fit behind the pick. */
const STRIP = 30;

type Listed = Omit<WorkflowData, "steps"> & { steps: number };

/** All workflows, and the models their picks come from. */
export function WorkflowsPage({ workflows, mine: { labels, unscored } }: { workflows: readonly Listed[]; mine: YourModels }) {
  const sheet = useSheet(), { open } = sheet;
  // `/workflows#workflow-models` leads to the list beside the page. Where that is hidden, the same list is in the sheet.
  useEffect(() => {
    if (location.hash !== "#workflow-models" || document.getElementById("workflow-models")?.checkVisibility()) return;
    const frame = requestAnimationFrame(() => open());
    return () => cancelAnimationFrame(frame);
  }, []); // on arrival only
  const mine = <>
    <ul className="plain-list">{labels.map(label => <li key={label}>{label}</li>)}</ul>
    {!!unscored.length && <p className="small" style={{ paddingTop: 12 }}>No personality scores yet for {listed(unscored)}.</p>}
  </>;
  return <Page dock={<>
    <Dock small="Picks come from" name="Your models" onPick={sheet.open} />
    <Sheet sheet={sheet} title="Your models"><div className="list">{mine}</div></Sheet>
  </>}>
    <div className="stage">
      <section aria-labelledby="h">
        <div className="head in">
          <h1 id="h" tabIndex={-1}>Workflows</h1>
          <p className="say">A job, step by step, with the model that suits each step. Picks come only from the models you use.</p>
        </div>
        <div style={{ padding: "18px 0 72px" }}>
          {workflows.map(({ slug, title, summary, steps, updated }) => <Link key={slug} className="flow" href={`/workflows/${slug}`} prefetch={false}>
            <h2>{title}</h2><p>{summary}</p><p className="small">{stepsIn(steps)}, updated {day(updated)}</p>
          </Link>)}
          {!workflows.length && <div className="none-found in"><p>No workflows yet.</p></div>}
        </div>
      </section>
      <Side title="Your models" id="workflow-models">{mine}</Side>
    </div>
  </Page>;
}

/** One workflow: each step with what it needs, the pick on the line and its runners-up behind it. `bar`: the best this many percent of an evaluation are good enough. */
export function WorkflowPage({ workflow, bar }: { workflow: WorkflowData; bar: number }) {
  const { slug, title, summary, updated, steps } = workflow;
  const stars = useStars() ?? NO_STARS, list = useSheet(), sheet = useSheet(), [why, setWhy] = useState<Why | null>(null);
  const link = useScrollSpy(steps.map(({ id }) => `step-${id}`));
  const links = <ul>{steps.map(({ id, title, picks: [pick] }) =>
    <li key={id} className="two"><a {...link(`step-${id}`)}><i>{id}</i>{title}<span>{pick ? nameOf(pick) : "No pick"}</span></a></li>)}</ul>;

  /** On the way to a model: both its link back and the browser's return to this step. */
  function leave({ id }: StepData) {
    const hash = `#step-${id}`;
    if (location.hash !== hash) history.replaceState(null, "", hash);
    rememberList({ name: title, href: `/workflows/${slug}${hash}`, search: false });
  }

  return <Page dock={<>
    <Dock small="Steps and picks" name={title} onPick={list.open} />
    <Sheet sheet={list} title={stepsIn(steps.length)}><div className="list">{links}</div></Sheet>
    <WhySheet sheet={sheet} why={why} onLeave={leave} />
  </>}>
    <div className="stage">
      <section aria-labelledby="h">
        <div className="head in">
          <Link className="back" href="/workflows" prefetch={false}><Icon name="back" />Workflows</Link>
          <h1 id="h" tabIndex={-1}>{title}</h1>
          <p className="say">{summary}</p>
          <p className="small" style={{ marginTop: 12 }}>Fit is how closely a model’s <Link href="/personality" prefetch={false}>writing style</Link> suits a step, out of 100. A pick must also be in the top {bar}% of every evaluation the step names. Updated {day(updated)}.</p>
        </div>
        {steps.map(step => <Step key={step.id} step={step} bar={bar} stars={stars} onWhy={(row, event) => { setWhy({ step, row }); sheet.open(event); }} />)}
        {!steps.length && <div className="none-found in"><p>This workflow has no steps yet.</p></div>}
        <div style={{ height: 72 }} />
      </section>
      <Side title={stepsIn(steps.length)}>{links}</Side>
    </div>
  </Page>;
}

/** The workflow files leave the last full stop out now and then. */
const sentence = (text: string) => /[.!?]$/.test(text.trim()) ? text : `${text.trim()}.`;
const nameOf = ({ name, setting }: Pick<StepRow, "name" | "setting">) => [name, setting].filter(Boolean).join(" ");

function Step({ step, bar, stars, onWhy }: { step: StepData; bar: number; stars: ReadonlySet<string>; onWhy: (row: StepRow, event: MouseEvent<HTMLButtonElement>) => void }) {
  const [open, setOpen] = useState(false);
  const { id, title, goal, wants, evaluations, picks, top, below, off, skipped, check, note } = step;
  const rows = open ? top : picks, best = rows[0]?.fit ?? null;
  const longer = top.map(({ key }) => key).join() !== picks.map(({ key }) => key).join();
  function toggle() {
    // Rows come and go above the button. Keep the reader on the same part of the page.
    const top = window.scrollY;
    flushSync(() => setOpen(!open));
    window.scrollTo(0, top);
  }
  const names = (notes: StepNote[]) => listed(notes.map(({ label, fit }) => `${label} (${whole(fit)})`));

  return <section className="step" id={`step-${id}`} aria-labelledby={`title-${id}`}>
    <header><span className="n">{id}</span><div>
      <h2 id={`title-${id}`} tabIndex={-1}>{title}</h2>
      <p>{sentence(goal)}</p>
      <dl className="look">
        {(["high", "moderate", "low"] as const).map(aim => {
          const own = wants.filter(want => want.aim === aim);
          return !!own.length && <Fragment key={aim}><dt>{WANT[aim]}</dt><dd>{own.map(({ label }) => label).join(", ")}</dd></Fragment>;
        })}
        {!!evaluations.length && <><dt>Top {bar}% in</dt><dd>{evaluations.map(({ name }) => name).join(", ")}</dd></>}
      </dl>
    </div></header>
    {rows.length ? <ol className="rows" id={`rows-${id}`}>{rows.map((row, i) => <Row key={row.key} model={row} onOpen={event => onWhy(row, event)} place=""
      first={i === 0} distance={best === null || row.fit === null ? 1 : (best - row.fit) / STRIP} behind={best === null || row.fit === null ? undefined : String(Math.round(best) - Math.round(row.fit))}
      score={whole(row.fit)} cost={i === 0 ? "Fit" : ""}><Star model={row} on={stars.has(row.key)} /></Row>)}</ol>
      : <div className="none-found in" style={{ padding: "20px 0 0" }}><p>{below.length ? "None of your models ranks high enough for this step." : "None of your models has a personality score yet."}</p></div>}
    <div className="in tail">
      {longer && <button className="link soft" type="button" aria-expanded={open} aria-controls={`rows-${id}`} onClick={toggle}>{open ? "Show fewer" : `Show the top ${top.length}`}</button>}
      {!!below.length && <p className="small"><b>{picks.length ? "Fit as well or better" : "Fit best"}, but rank too low:</b> {names(below)}.</p>}
      {!!off.length && <p className="small"><b>Fit as well or better, but not on your list:</b> {names(off)}.</p>}
      {!!skipped.length && <p className="small"><b>Evaluations with no ranks yet:</b> {listed(skipped)}.</p>}
      {check && <p className="small"><b>Check elsewhere:</b> {sentence(check)}</p>}
      {note && <p className="small"><b>Tip:</b> {sentence(note)}</p>}
    </div>
  </section>;
}
