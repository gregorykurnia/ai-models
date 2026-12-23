"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { label, liveMatches, orderedMatches, plural, type Choice, type Order } from "@/lib/compare";
import { draftOf } from "@/lib/comparison-draft";
import { bestFirst, carryPick, choicesWith, modelsWith, savedSentence } from "@/lib/comparison-edit";
import type { OpenComparison } from "@/lib/comparison-flows";
import { day } from "@/lib/day";
import { sectionOf } from "@/lib/site-nav";
import Compare from "./compare";
import { DidNotLoad } from "./did-not-load";
import { Dock, Tap } from "./dock";
import { Page } from "./frame";
import { Icon } from "./icons";
import { MatchCap, NoneRanked, OrderTools } from "./match-order";
import { MatchRows, matchSummary } from "./match-rows";
import { MatchWhy } from "./match-why";
import { NothingHere } from "./nothing-here";
import { flows, opened, orders, sessions, useSaved } from "./saved-memory";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";
import { NO_STARS, useStars } from "./star";
import { rememberList } from "./tab-memory";
import { say } from "./toast";
import { useModels } from "./use-models";
import Waiting from "./waiting";
import { Methodology, Weights } from "./weights";

type Props = { id: string; choices: Choice[] };

/** Only the browser can tell whether there is a comparison at this address: it may be nowhere else. */
function Opened({ id, editing, children }: { id: string; editing?: boolean; children: (open: OpenComparison, show: (open: OpenComparison) => void) => ReactNode }) {
  const { saved, set, retry } = useSaved(id, editing), pathname = usePathname();
  const title = saved.status === "opened" ? saved.open.comparison.task.title : saved.status === "not-found" ? "Page not found" : null;
  useEffect(() => {
    if (!title) return;
    // Next.js puts the page's own title in a moment after a page change.
    const name = `${title} – Model Atlas`, keep = () => { if (document.title !== name) document.title = name; };
    keep();
    const watch = new MutationObserver(keep);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [title]);
  if (saved.status === "loading") return <Waiting />;
  if (saved.status === "not-found") return <NothingHere />;
  if (saved.status === "not-loaded") return <DidNotLoad section={sectionOf(pathname)} retry={retry} />;
  return children(saved.open, open => set({ status: "opened", open }));
}

export function EditComparison({ id, choices }: Props) {
  // Another version starts a new form. `useSaved` only brings one while nothing is unsaved.
  return <Opened id={id} editing>{open => <Compare key={open.comparison.task.updated_at} {...{ choices }} given={open} />}</Opened>;
}

export function SavedComparisonPage({ id, choices }: Props) {
  return <Opened id={id}>{(open, show) => <Shown {...{ id, choices, open, show }} />}</Opened>;
}

function Shown({ id, choices: today, open, show }: Props & { open: OpenComparison; show: (open: OpenComparison) => void }) {
  const saved = open.comparison, { task } = saved, router = useRouter();
  const [order, keepOrder] = useState<Order>(() => orders.get(id) ?? bestFirst);
  const setOrder = (next: Order) => { orders.set(id, next); keepOrder(next); };
  /** The pick on its way to being saved. */
  const [picking, setPicking] = useState<string | null>(null), turn = useRef(0), here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => { rememberList({ name: task.title, href: `/saved/${id}`, search: false }); }, [id, task.title]);

  const { data } = useModels(today), stars = useStars() ?? NO_STARS;
  const choices = useMemo(() => choicesWith(today, saved), [today, saved]);
  const models = useMemo(() => new Map(modelsWith(data?.models ?? [], saved).map(m => [m.id, m])), [data, saved]);
  const all = useMemo(() => liveMatches(saved, draftOf(saved)), [saved]);
  const rows = orderedMatches(all, order), pick = picking ?? task.implementor_model_id ?? null;
  const weightSheet = useSheet(), why = useSheet(), [explained, explain] = useState("");
  const weights = <Weights weights={task.evaluation_weights} choices={choices} />;

  async function choose(modelId: string) {
    const mine = ++turn.current;
    setPicking(modelId);
    const result = await flows.setPick(open, modelId), last = mine === turn.current;
    const now = result.open!, to = now.comparison.task.id;
    opened.set(to, now);
    const session = sessions.get(id);
    if (session && to === id) sessions.set(id, carryPick(session, now));
    if (last) {
      setPicking(null);
      say(result.status === "not-saved" ? "That pick couldn’t be saved. Try again."
        : result.status === "shared" || result.status === "browser-only" ? `${label(models.get(modelId)!)} is now your pick.` : savedSentence(result.status, false));
    }
    if (!here.current) return;
    if (to === id) show(now); else router.replace(`/saved/${to}`);
  }

  return <Page dock={<Dock small="What matters" name={plural(task.evaluation_weights.length, "evaluation")} onPick={weightSheet.open}>
    <Tap icon="edit" onClick={() => router.push(`/saved/${id}/edit`)}>Edit</Tap>
  </Dock>}>
    <div className="stage weigh"><section aria-labelledby="h">
      <div className="head in">
        <Link className="back" href="/saved" prefetch={false}><Icon name="back" />Saved comparisons</Link>
        <h1 id="h" tabIndex={-1}>{task.title}</h1>
        <p className="say">{task.request}</p>
        <p className="say" style={{ marginTop: 4 }}>{matchSummary({ all, models, pick })}</p>
        <div className="tools">
          <OrderTools {...{ order, setOrder }} />
          <Link className="act" style={{ minHeight: 44, marginLeft: "auto" }} href={`/saved/${id}/edit`} prefetch={false}><Icon name="edit" />Edit</Link>
        </div>
        <MatchCap shown={rows.length} all={all.length} />
      </div>
      <MatchRows {...{ all, rows, models, pick, stars }} flat={order.sort === "cost"} why={(event, model) => { explain(model); why.open(event); }} />
      {!!all.length && !rows.length && <NoneRanked evaluations={task.evaluation_weights.length} show={() => setOrder({ ...order, full: false })} />}
      <div className="in" style={{ paddingTop: 28 }}><Methodology /></div>
    </section><Side title="What matters">{weights}
      <p className="small" style={{ paddingTop: 14 }}>{plural(task.candidate_model_ids.length, "model")}. Saved {open.place === "browser" && "in this browser "}{day(task.updated_at.slice(0, 10))}. {saved.category_name || "No category"}.</p>
    </Side></div>
    <Sheet sheet={weightSheet} title="What matters" done="Done">{weights}</Sheet>
    <MatchWhy sheet={why} row={all.find(r => r.model_id === explained)} model={models.get(explained)} choices={choices}
      picked={pick === explained} choose={() => void choose(explained)} />
  </Page>;
}
