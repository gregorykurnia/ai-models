"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import type { PickItem, PickModel, PickTask } from "@/lib/picks";
import { inOrder, moved } from "@/lib/picks-order";
import { Dock } from "./dock";
import { Page } from "./frame";
import { Icon } from "./icons";
import { Row } from "./row";
import { useScrollSpy } from "./scroll-spy";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";
import { NO_STARS, Star, useStars } from "./star";
import { Strip } from "./strip";
import { rememberList } from "./tab-memory";

/** A dot at the end of the strip is this many points behind the pick. */
const STRIP = 30;
const listed = new Intl.ListFormat("en-GB");
const nameOf = ({ name, setting }: PickModel) => [name, setting].filter(Boolean).join(" ");
const count = (tasks: readonly unknown[]) => `${tasks.length} task${tasks.length === 1 ? "" : "s"}`;
const place = (id: string) => `pick-${id}`;

async function send(order: string[]) {
  const response = await fetch("/api/picks/order", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order }), keepalive: true, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`The order wasn't saved (${response.status})`);
}

/** What the owner does, the model they picked for it, and how it scores in the evaluations that matter. `saved`: the saved order, or null when it didn't load. */
export function PicksPage({ items: given, saved }: { items: readonly PickItem[]; saved: string[] | null }) {
  const router = useRouter(), stars = useStars() ?? NO_STARS, list = useSheet(), sorting = useSheet();
  const [order, setOrder] = useState<string[] | null>(null), [problem, setProblem] = useState("");
  const kept = useRef<string[] | null>(null), wanted = useRef<string[] | null>(null), sending = useRef(false);
  const items = inOrder(given, order ?? saved ?? []), tasks = items.flatMap(item => item.tasks);
  const link = useScrollSpy(tasks.map(({ id }) => place(id)));

  /** Shows a new order at once and saves it. Moves made meanwhile go together in the next request. */
  async function keep(next: string[]) {
    setOrder(wanted.current = next);
    setProblem("");
    if (sending.current) return;
    sending.current = true;
    try {
      while (kept.current !== wanted.current) { const now = wanted.current!; await send(now); kept.current = now; }
    } catch {
      setOrder(wanted.current = kept.current);
      setProblem("The new order couldn’t be confirmed. Check the order and try again.");
    } finally {
      sending.current = false;
      router.refresh(); // Back to this page then shows the new order too, and after a failure this reads what was really kept
    }
  }
  // What the server says replaces what this page remembers.
  useEffect(() => { if (saved && !sending.current) setOrder(wanted.current = kept.current = null); }, [saved]);

  /** On the way to a model: both its link back and the browser's return to this task. */
  function leave({ id }: PickTask) {
    const hash = `#${place(id)}`;
    if (location.hash !== hash) history.replaceState(null, "", hash);
    rememberList({ name: "Picks", href: `/picks${hash}`, search: false });
  }

  const one = ({ id, title, pick }: PickTask) => <li key={id} className="two"><a {...link(place(id))}>{title}<span>{nameOf(pick)}</span></a></li>;
  const movable = saved !== null && (items.length > 1 || items.some(item => item.tasks.length > 1));
  const links = <>
    {items.map(({ id, category, tasks }) => category === null ? <ul key={id}>{tasks.map(one)}</ul>
      : <Fragment key={id}><h3>{category}</h3><ul className="deep">{tasks.map(one)}</ul></Fragment>)}
    {movable && <div className="mini" style={{ paddingTop: 10 }}><button type="button" aria-haspopup="dialog" onClick={sorting.open}>Change order</button></div>}
  </>;

  return <Page dock={tasks.length ? <>
    <Dock small="Your picks" name={count(tasks)} onPick={list.open} />
    <Sheet sheet={list} title="Picks"><div className="list">{links}</div></Sheet>
    <Sheet sheet={sorting} title="Change order" done="Done"><Order items={items} problem={problem} keep={keep} /></Sheet>
  </> : undefined}>
    <div className="stage">
      <section aria-labelledby="h">
        <div className="head in">
          <h1 id="h" tabIndex={-1}>Picks</h1>
          <p className="say">What you use AI for, the model you pick for it, and how that model scores where it matters.</p>
          {!!tasks.length && <p className="small" style={{ marginTop: 12 }}>Overall puts evaluations with different scales together. In each one, first place is worth 100 points and last place 0, and Overall is the average.</p>}
        </div>
        {saved === null && <Strip text="Your own order didn’t load, so this is the usual one." button="Try again" act={() => router.refresh()} />}
        {problem && !sorting.isOpen && <div role="alert"><Strip text={problem} button="Change order" act={() => sorting.open()} /></div>}
        {items.map(({ id, category, tasks }) => category === null
          ? <section key={id} className="item task" id={place(id)} aria-labelledby={`title-${id}`}><TaskView task={tasks[0]} alone stars={stars} onLeave={leave} /></section>
          : <section key={id} className="item" aria-labelledby={`title-${id}`}>
            <h2 className="in" id={`title-${id}`}>{category} <small>{count(tasks)}</small></h2>
            {tasks.map(task => <section key={task.id} className="task" id={place(task.id)} aria-labelledby={`title-${task.id}`}><TaskView task={task} stars={stars} onLeave={leave} /></section>)}
          </section>)}
        {!tasks.length && <div className="none-found in"><p>Nothing here yet. Tell Claude in chat what you want to do and which model you’d pick, and it shows up here.</p></div>}
        <div style={{ height: 72 }} />
      </section>
      {!!tasks.length && <Side title="Picks" unit={count(tasks)}>{links}</Side>}
    </div>
  </Page>;
}

export function TaskView({ task, alone, stars, onLeave }: { task: PickTask; alone?: boolean; stars: ReadonlySet<string>; onLeave: (task: PickTask) => void }) {
  const { id, title, goal, evaluations, pick, alternative, partner } = task, second = alternative ?? partner, total = evaluations.length, several = total > 1;
  const names = partner ? ["Main", "Partner"] : ["Pick", "Alternative"];
  const models = second ? [pick, second] : [pick], ranked = (model: PickModel) => model.scores.filter(Boolean).length;
  const ahead = alternative && pick.overall !== null && alternative.overall !== null && ranked(pick) === total && ranked(alternative) === total ? alternative.overall - pick.overall : 0;
  const behind = (model: PickModel) => pick.overall === null ? 0 : model.overall === null ? STRIP : Math.max(pick.overall - model.overall, 0);
  return <>
    <header className="in">
      {alone ? <h2 id={`title-${id}`} tabIndex={-1}>{title} <small>Single task</small></h2> : <h3 id={`title-${id}`} tabIndex={-1}>{title}</h3>}
      <p>{goal}</p>
    </header>
    {/* Before the link itself acts, so this entry in the browser's history gets the task's address. */}
    <ol className="rows" onClickCapture={event => { if ((event.target as Element).closest("a")) onLeave(task); }}>{models.map((model, i) =>
      <Row key={i} model={model} href={model.slug ? `/models/${model.slug}` : undefined} place="" first={!i} tag={names[i]}
        distance={behind(model) / STRIP} behind={behind(model).toFixed(1)} partial={several && ranked(model) < total}
        score={several ? model.overall?.toFixed(1) ?? "–" : ""} cost={several && !i ? "Overall" : ""}>
        {model.key ? <Star model={model} on={stars.has(model.key)} /> : <span className="st" />}
      </Row>)}</ol>
    <div className="in">
      {total ? <table className="sets">
        <thead><tr><th scope="col">What matters</th>{models.map((_, i) => <th key={i} scope="col">{names[i]}</th>)}</tr></thead>
        <tbody>{evaluations.map(({ name, href, why }, at) => <tr key={name}>
          <th scope="row">{href ? <Link href={href} prefetch={false}>{name}</Link> : name}<small>{why}</small></th>
          {models.map(({ scores }, i) => { const score = scores[at]; return score
            ? <td key={i}>{score.text}<small>#{score.rank}</small></td>
            : <td key={i} className="no"><span aria-hidden="true">–</span><span className="sr">No score</span></td>; })}
        </tr>)}</tbody>
      </table> : <p className="small">No evaluation on this site tests this, so there are no scores to show.</p>}
      {ahead >= (several ? .05 : Number.EPSILON) && <p className="small">{several ? `The alternative scores ${ahead.toFixed(1)} higher overall.` : "The alternative ranks higher."}</p>}
      {models.filter(model => ranked(model) < total).map(model => <p key={model.slug || model.name} className="small">
        {nameOf(model)} has no score in {listed.format(evaluations.filter((_, i) => !model.scores[i]).map(({ name }) => name))}{several && ranked(model) > 0 ? `, so its Overall covers ${ranked(model)} of ${total}` : ""}.</p>)}
    </div>
  </>;
}

/** Every category and task with a button up and down. A category takes its tasks along. */
function Order({ items, problem, keep }: { items: readonly PickItem[]; problem: string; keep: (order: string[]) => void }) {
  const pressed = useRef<HTMLButtonElement>(null), [said, say] = useState("");
  // Moving a row in the page takes the focus off its button.
  const now = items.flatMap(item => [item.id, ...item.tasks.map(task => task.id)]).join();
  useEffect(() => { pressed.current?.focus(); }, [now]);
  const line = (id: string, name: string, kind: "category" | "task" | "deep") => <div key={id} className={kind === "deep" ? "move deep" : "move"}>
    <span>{kind === "category" ? <b>{name}</b> : name}</span>
    {([["up", -1], ["down", 1]] as const).map(([way, by]) => {
      const next = moved(items, id, by);
      return <button key={way} type="button" aria-label={`Move ${name} ${way}`} aria-disabled={!next} onClick={event => {
        if (!next) return;
        pressed.current = event.currentTarget;
        say(`${name} moved ${way}.`);
        keep(next);
      }}><Icon name={way} /></button>;
    })}
  </div>;
  return <>
    <p className="lead-in">A category moves with its tasks. The order changes for everyone who opens this site.</p>
    {items.map(({ id, category, tasks }) => category === null ? line(id, tasks[0].title, "task")
      : <div key={id}>{line(id, category, "category")}{tasks.map(task => line(task.id, task.title, "deep"))}</div>)}
    <div className="fld" role="status" style={{ marginTop: 10 }}>{problem ? <span className="why">{problem}</span> : <span className="sr">{said}</span>}</div>
  </>;
}
