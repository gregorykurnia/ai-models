"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { label, listed, liveMatches, orderedMatches, plural, type Choice } from "@/lib/compare";
import { draftContent, draftOf, weightsCanBeSaved, withModels, withPick, workingData, type ComparisonDraft } from "@/lib/comparison-draft";
import { bestFirst, choicesWith, modelsWith, newSession, savedSentence, withLateCategory, type Session } from "@/lib/comparison-edit";
import type { OpenComparison, SaveResult } from "@/lib/comparison-flows";
import { Dock, Tap } from "./dock";
import { Page } from "./frame";
import { Icon } from "./icons";
import { MatchCap, NoneRanked, OrderSheet, OrderTools } from "./match-order";
import { MatchRows, matchSummary } from "./match-rows";
import { MatchWhy } from "./match-why";
import { PickEvaluations } from "./pick-evaluations";
import { ModelError, PickModels } from "./pick-models";
import { SaveSheet } from "./save-sheet";
import { NEW, onScreen, orders, remember, sessions } from "./saved-memory";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";
import { NO_STARS, useStars } from "./star";
import { rememberList } from "./tab-memory";
import { say } from "./toast";
import { useModels } from "./use-models";
import { Methodology, Weights } from "./weights";

function Address({ restore }: { restore: (value: Session) => void }) {
  const category = useSearchParams()?.get("category");
  useEffect(() => {
    let session = sessions.get(NEW) ?? newSession();
    // A link preselects once. Back to that link keeps even an explicit "No category".
    if (category && category !== session.linkedCategory && category !== session.draft.category?.id)
      session = { ...session, draft: { ...session.draft, category: { id: category, name: "" } } };
    session = { ...session, linkedCategory: category };
    sessions.set(NEW, session);
    restore(session);
  }, [category, restore]);
  return null;
}

/** A new comparison, or with `given` the edit of a saved one. */
export default function Compare({ choices: today, given }: { choices: Choice[]; given?: OpenComparison }) {
  const key = given?.comparison.task.id ?? NEW, saved = given?.comparison ?? null;
  const [session, setSession] = useState(() => sessions.get(key)
    ?? (given ? { ...newSession(), draft: draftOf(given.comparison), order: orders.get(key) ?? bestFirst, given } : newSession()));
  const { draft, order, fields } = session, { weights, models: selected, pick } = draft;
  const router = useRouter(), here = useRef(false);
  useEffect(() => {
    here.current = true;
    onScreen.set(key, setSession);
    return () => { here.current = false; if (onScreen.get(key) === setSession) onScreen.delete(key); };
  }, [key]);
  /** On top of the latest, which a save under way may have changed since this was drawn. */
  function update(next: Partial<Session> | ((now: Session) => Partial<Session>)) {
    if (!here.current && !sessions.has(key)) return; // left without saving
    const now = sessions.get(key) ?? session;
    const value = { ...now, ...typeof next === "function" ? next(now) : next };
    sessions.set(key, value);
    (onScreen.get(key) ?? setSession)(value);
  }
  useEffect(() => { rememberList({ name: saved ? `Edit ${saved.task.title}` : "Compare models", href: location.pathname + location.search, search: false }); }, [saved]);

  const { data, failed, retry } = useModels(today);
  const choices = useMemo(() => choicesWith(today, saved), [today, saved]);
  // A saved comparison has all it needs for its own ranking, so an edit can start before today's models are here.
  const current = useMemo(() => data && workingData(data.planner, saved), [data, saved]);
  const planner = current ?? (saved && weights.every(w => saved.evaluations.some(e => e.id === w.evaluation_id)) ? saved : null);
  const known = useMemo(() => modelsWith(data?.models ?? [], saved), [data, saved]);
  const models = useMemo(() => new Map(known.map(m => [m.id, m])), [known]);
  const stars = useStars() ?? NO_STARS;
  const starred = data ? known.filter(m => stars.has(m.key)).map(m => m.id) : [];
  const evalSheet = useSheet(), modelSheet = useSheet(), weightSheet = useSheet(), orderSheet = useSheet(), why = useSheet(), saveSheet = useSheet();
  const [explained, explain] = useState("");
  const stepTwo = weights.length > 0, ready = stepTwo && selected.length > 0 && !!planner;
  const all = useMemo(() => planner ? liveMatches(planner, draft) : [], [planner, draft]);
  const rows = orderedMatches(all, order);
  function change(next: ComparisonDraft["weights"], text = {}) {
    update(now => ({ draft: { ...now.draft, weights: next }, fields: text }));
  }
  const changeModels = (ids: string[]) => update(now => ({ draft: withModels(now.draft, ids) }));
  const setOrder = (order: Session["order"]) => update({ order });
  const controls = <Weights {...{ weights, fields, choices, change }} choose={evalSheet.open} />;
  function done(result: SaveResult, sent: ComparisonDraft, onlyBrowser: boolean) {
    if (result.status === "not-saved" || !result.open) return;
    const { id } = result.open.comparison.task, now = sessions.get(key) ?? session;
    const same = now.draft.id === sent.id && draftContent(now.draft) === draftContent(sent);
    remember(sent.id, result, onlyBrowser);
    if (same) sessions.delete(key);
    // Its own page has a strip about anything but a plain yes.
    const opens = here.current && same;
    if (!opens || result.status === "shared" || onlyBrowser) say(savedSentence(result.status, onlyBrowser) + (here.current && !same && now.draft.id === sent.id ? " What you changed since isn’t saved yet." : ""));
    if (opens) router[given ? "replace" : "push"](`/saved/${id}`);
  }
  const actions = (wide: boolean) => <>
    <button type="button" className="go" disabled={!weightsCanBeSaved(weights)} style={wide ? { marginLeft: "auto" } : undefined} onClick={saveSheet.open}>{saved ? "Save changes" : "Save"}</button>
    {!saved && <button type="button" className={wide ? undefined : "act"} onClick={() => { update(newSession()); window.scrollTo(0, 0); }}>Start over</button>}
  </>;
  const dock = ready ? <Dock small="What matters" name={plural(weights.length, "evaluation")} onPick={weightSheet.open}>
    <Tap icon="pick" onClick={modelSheet.open}>Models</Tap>
    <Tap icon="tune" live={order.full || order.sort === "cost"} onClick={orderSheet.open}>Order</Tap>
  </Dock> : <Dock small={stepTwo ? "Step 2 of 2" : "Step 1 of 2"} name={stepTwo ? "Choose models" : "Choose evaluations"} onPick={stepTwo ? modelSheet.open : evalSheet.open} />;

  useEffect(() => {
    function openMethod() {
      const method = document.querySelector<HTMLDetailsElement>("#methodology");
      if (method && location.hash === "#methodology") {
        method.open = true;
        method.scrollIntoView();
      }
    }
    openMethod();
    window.addEventListener("hashchange", openMethod);
    return () => window.removeEventListener("hashchange", openMethod);
  }, [ready]);

  return <Page dock={dock}>
    {!saved && <Suspense><Address restore={setSession} /></Suspense>}
    <div className={ready ? "stage weigh" : "stage"}><section aria-labelledby="h">
      <div className="head in">
        {saved && <Link className="back" href={`/saved/${key}`} prefetch={false} onClick={() => sessions.delete(key)}><Icon name="back" />Leave without saving</Link>}
        <h1 id="h" tabIndex={-1}>{saved?.task.title ?? "Compare models"}</h1>
        <p className="say">{ready ? matchSummary({ all, models, pick }) : "Say what matters for a job, and see which models fit it best."}</p>
        {ready && <>
          <div className="acts hide-wide">{actions(false)}</div>
          <div className="tools">
            <button type="button" onClick={modelSheet.open}><Icon name="pick" /><span>{plural(selected.length, "model")}</span><Icon name="down" /></button>
            <OrderTools {...{ order, setOrder }} />
            {actions(true)}
          </div>
          <MatchCap shown={rows.length} all={all.length} />
        </>}
      </div>
      {!ready ? <ol className="begin" style={{ paddingTop: 18 }}>
        <li className="row"><span className="n">1</span><div className="who"><b>What matters</b>
          <p>{stepTwo ? listed(weights.map(w => choices.find(e => e.id === w.evaluation_id)!.name)) + "." : "Choose the evaluations closest to the job. You decide how much each one counts."}</p>
          <button className={stepTwo ? "act" : "go"} type="button" onClick={evalSheet.open}>{stepTwo ? "Change evaluations" : "Choose evaluations"}</button>
        </div></li>
        <li className="row"><span className="n">2</span><div className="who"><b>Which models</b>
          <p>{selected.length ? plural(selected.length, "model") + " chosen." : `Pick them by name or company${starred.length ? ", or use the ones you starred" : ""}.`}</p>
          <div className="acts" style={{ margin: 0 }}>
            <button type="button" className={!selected.length && stepTwo ? "go" : "act"} onClick={modelSheet.open}>Choose models</button>
            {!!starred.length && !selected.length && <button className="act" type="button" onClick={() => changeModels(starred)}><Icon name="star" />Use my {starred.length} starred</button>}
          </div>
        </div></li>
      </ol> : <MatchRows {...{ all, rows, models, pick, stars }} flat={order.sort === "cost"} why={(event, id) => { explain(id); why.open(event); }} />}
      {failed && !modelSheet.isOpen && <ModelError retry={retry} />}
      {ready && !!all.length && !rows.length && <NoneRanked evaluations={weights.length} show={() => setOrder({ ...order, full: false })} />}
      <div className="in" style={{ paddingTop: 28 }}><Methodology /></div>
    </section>{ready && <Side title="What matters">{controls}</Side>}</div>
    <PickEvaluations sheet={evalSheet} {...{ choices, weights, change }} />
    <PickModels sheet={modelSheet} {...{ selected, starred, failed, retry }} models={data ? known : []} change={changeModels} />
    <Sheet sheet={weightSheet} title="What matters" done="Done">{controls}</Sheet>
    <OrderSheet sheet={orderSheet} {...{ order, setOrder }} />
    <MatchWhy sheet={why} row={all.find(r => r.model_id === explained)} model={models.get(explained)} choices={choices}
      picked={pick === explained} choose={() => update(now => ({ draft: withPick(now.draft, explained) }))} />
    {planner && <SaveSheet key={session.form} sheet={saveSheet} {...{ draft, planner, done }} given={session.given}
      picks={all.map(r => ({ id: r.model_id, name: label(models.get(r.model_id)!) }))}
      change={patch => update(now => ({ draft: { ...now.draft, ...patch } }))}
      settle={(asked, category) => update(now => withLateCategory(now, session.form, asked, category))} />}
  </Page>;
}
