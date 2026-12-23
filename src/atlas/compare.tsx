"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { listed, liveMatches, orderedMatches, orders, plural, type Choice, type CompareData, type Order } from "@/lib/compare";
import { newDraft, weightsCanBeSaved, withModels, withPick, type ComparisonDraft } from "@/lib/comparison-draft";
import { Dock, Tap } from "./dock";
import { Page } from "./frame";
import { Icon } from "./icons";
import { MatchRows, matchSummary } from "./match-rows";
import { MatchWhy } from "./match-why";
import { PickEvaluations } from "./pick-evaluations";
import { ModelError, PickModels } from "./pick-models";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";
import { NO_STARS, useStars } from "./star";
import { rememberList } from "./tab-memory";
import { Methodology, Weights } from "./weights";

type Session = { draft: ComparisonDraft; fields: Record<string, string>; order: Order };
const fresh = (): Session => ({ draft: newDraft(), fields: {}, order: { sort: "score", full: false } });
// Like the last ranking, these live only until this tab reloads.
let remembered: Session | undefined, loaded: CompareData | undefined;

function Address({ restore }: { restore: (value: Session) => void }) {
  const category = useSearchParams()?.get("category");
  useEffect(() => {
    const session = remembered ?? fresh();
    remembered = category && category !== session.draft.category?.id
      ? { ...session, draft: { ...session.draft, category: { id: category, name: "" } } }
      : session;
    restore(remembered);
    rememberList({ name: "Compare models", href: location.pathname + location.search, search: false });
  }, [category, restore]);
  return null;
}

function useModels(choices: Choice[]) {
  const [data, setData] = useState<CompareData | undefined>(loaded);
  const [failed, fail] = useState(false), [attempt, tryAgain] = useState(0);
  useEffect(() => {
    if (loaded) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    let current = true;
    async function load() {
      try {
        const response = await fetch("/compare/data", { signal: controller.signal });
        if (!response.ok) throw new Error("Models unavailable");
        const value: CompareData = await response.json();
        const { candidates, evaluations, availableSnapshotIds, entries } = value.planner;
        const counts = new Map<string, number>();
        for (const row of entries) counts.set(row.snapshot_id, (counts.get(row.snapshot_id) ?? 0) + 1);
        const ids = new Set(value.models.map(m => m.id));
        if (!ids.size || ids.size !== value.models.length || !candidates.length ||
            candidates.some(c => c.model.trim() && !ids.has(c.model_id)) ||
            choices.some(c => !evaluations.some(e => e.id === c.id && availableSnapshotIds.includes(e.published_snapshot_id)
              && (counts.get(e.published_snapshot_id) ?? 0) === e.row_count))) {
          throw new Error("Incomplete model data");
        }
        if (current) setData(loaded = value);
      } catch {
        if (current) fail(true);
      } finally { clearTimeout(timer); }
    }
    void load();
    return () => { current = false; controller.abort(); clearTimeout(timer); };
  }, [attempt, choices]);
  return { data, failed, retry: () => { fail(false); tryAgain(n => n + 1); } };
}

export default function Compare({ choices }: { choices: Choice[] }) {
  const [session, setSession] = useState(() => remembered ?? fresh());
  const { draft, order, fields } = session, { weights, models: selected, pick } = draft;
  function update(next: Partial<Session>) {
    setSession(remembered = { ...session, ...next });
  }
  const { data, failed, retry } = useModels(choices);
  const models = useMemo(() => new Map(data?.models.map(m => [m.id, m])), [data]);
  const stars = useStars() ?? NO_STARS;
  const starred = data?.models.filter(m => stars.has(m.key)).map(m => m.id) ?? [];
  const evalSheet = useSheet(), modelSheet = useSheet(), weightSheet = useSheet(), orderSheet = useSheet(), why = useSheet();
  const [explained, explain] = useState("");
  const stepTwo = weights.length > 0, ready = stepTwo && selected.length > 0 && !!data;
  const all = useMemo(() => data ? liveMatches(data.planner, draft) : [], [data, draft]);
  const rows = orderedMatches(all, order);
  function change(next: ComparisonDraft["weights"], text = {}) {
    update({ draft: { ...draft, weights: next }, fields: text });
  }
  const changeModels = (ids: string[]) => update({ draft: withModels(draft, ids) });
  const controls = <Weights {...{ weights, fields, choices, change }} choose={evalSheet.open} />;
  const full = "Ranked in all of them";
  const toggle = () => update({ order: { ...order, full: !order.full } });
  const sort = (sort: Order["sort"]) => update({ order: { ...order, sort } });
  const actions = (wide: boolean) => <>
    <button type="button" className="go" disabled={!weightsCanBeSaved(weights)} style={wide ? { marginLeft: "auto" } : undefined}>Save</button>
    <button type="button" className={wide ? undefined : "act"} onClick={() => { update(fresh()); window.scrollTo(0, 0); }}>Start over</button>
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
    <Suspense><Address restore={setSession} /></Suspense>
    <div className={ready ? "stage weigh" : "stage"}><section aria-labelledby="h">
      <div className="head in">
        <h1 id="h" tabIndex={-1}>Compare models</h1>
        <p className="say">{ready ? matchSummary({ all, models, pick }) : "Say what matters for a job, and see which models fit it best."}</p>
        {ready && <>
          <div className="acts hide-wide">{actions(false)}</div>
          <div className="tools">
            <button type="button" onClick={modelSheet.open}><Icon name="pick" /><span>{plural(selected.length, "model")}</span><Icon name="down" /></button>
            <span className="sel"><select aria-label="Order" value={order.sort} onChange={e => sort(e.target.value as Order["sort"])}>
              {orders.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><Icon name="down" /></span>
            <label className="tick"><input type="checkbox" checked={order.full} onChange={toggle} />{full}</label>
            {actions(true)}
          </div>
          <p className="cap"><span aria-live="polite">{!all.length ? "" : rows.length === all.length ? plural(all.length, "model") : `${rows.length} of ${all.length}`}</span>
            <span className="cols"><span className="c0">Match</span>{" "}<span className="c1">Cost per task</span></span></p>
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
      {ready && !!all.length && !rows.length && <div className="in none-found"><p>None of these models is ranked in {weights.length === 1 ? "the evaluation you chose" : `all ${weights.length} evaluations`}.</p>
        <button type="button" className="link" onClick={toggle}>Show them anyway</button></div>}
      <div className="in" style={{ paddingTop: 28 }}><Methodology /></div>
    </section>{ready && <Side title="What matters">{controls}</Side>}</div>
    <PickEvaluations sheet={evalSheet} {...{ choices, weights, change }} />
    <PickModels sheet={modelSheet} {...{ selected, starred, failed, retry }} models={data?.models ?? []} change={changeModels} />
    <Sheet sheet={weightSheet} title="What matters" done="Done">{controls}</Sheet>
    <Sheet sheet={orderSheet} title="Order" done="Done"><div className="pickrow">
      {orders.map(([v, l]) => <button key={v} type="button" aria-pressed={order.sort === v} onClick={() => sort(v)}>{l}</button>)}
      <button type="button" aria-pressed={order.full} onClick={toggle}>{full}</button>
    </div></Sheet>
    <MatchWhy sheet={why} row={all.find(r => r.model_id === explained)} model={models.get(explained)} choices={choices}
      picked={pick === explained} choose={() => update({ draft: withPick(draft, explained) })} />
  </Page>;
}
