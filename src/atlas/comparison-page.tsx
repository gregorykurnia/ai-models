"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { label, liveMatches, orderedMatches, plural, type Choice, type Order } from "@/lib/compare";
import { draftOf } from "@/lib/comparison-draft";
import { bestFirst, choicesWith, modelsWith, OLD_LIST, savedSentence, stripsOf, type StripMessage } from "@/lib/comparison-edit";
import type { OpenComparison, SaveResult } from "@/lib/comparison-flows";
import { day } from "@/lib/day";
import { withTodaysCategory } from "@/lib/saved-categories";
import { sectionOf } from "@/lib/site-nav";
import { downloadBackup, downloadOldList } from "./backup";
import Compare from "./compare";
import { DeleteSheet } from "./delete-sheet";
import { DidNotLoad } from "./did-not-load";
import { Dock, Tap } from "./dock";
import { Page } from "./frame";
import { Icon } from "./icons";
import { MatchCap, NoneRanked, OrderTools } from "./match-order";
import { MatchRows, matchSummary } from "./match-rows";
import { MatchWhy } from "./match-why";
import { NothingHere } from "./nothing-here";
import { OptionsSheet } from "./options-sheet";
import { carry, flows, forget, noteFor, orders, remember, share, useSaved } from "./saved-memory";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";
import { NO_STARS, useStars } from "./star";
import { Strips } from "./strip";
import { rememberList } from "./tab-memory";
import { say, unsay } from "./toast";
import { useCategories } from "./use-categories";
import { useModels } from "./use-models";
import Waiting from "./waiting";
import { Methodology, Weights } from "./weights";

const NOT_DELETED = "It was changed somewhere else, so it wasn’t deleted.";
const EDITED_HERE = "Nothing was deleted: this browser has another edit of it.";
const EDIT_LEFT = "Deleted. Another edit of it is still in this browser.", UNREAD_LEFT = "Deleted. A copy in this browser can’t be read, so it’s still there.";

type Props = { id: string; choices: Choice[] };

type PageState = Pick<ReturnType<typeof useSaved>, "damaged" | "trying" | "refresh" | "oldListHandled"> & { show: (open: OpenComparison) => void };

/** Only the browser can tell whether there is a comparison at this address: it may be nowhere else. */
function Opened({ id, editing, children }: { id: string; editing?: boolean; children: (open: OpenComparison, page: PageState) => ReactNode }) {
  const { saved, set, retry, ...page } = useSaved(id, editing), pathname = usePathname(), router = useRouter();
  // This browser's copy and the shared one differ, so the copy has an address of its own now.
  const copyId = saved.status === "kept-as-copy" ? saved.id : null;
  useEffect(() => { if (copyId) router.replace(`/saved/${copyId}${editing ? "/edit" : ""}`); }, [copyId, editing, router]);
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
  if (saved.status === "loading" || saved.status === "kept-as-copy") return <Waiting />;
  if (saved.status === "not-found") return <NothingHere>
    {page.damaged && <Strips strips={[OLD_LIST]} busy={null} act={() => { downloadOldList(); page.oldListHandled(); }} />}
  </NothingHere>;
  if (saved.status === "not-loaded") return <DidNotLoad section={sectionOf(pathname)} retry={retry} />;
  return children(saved.open, { ...page, show: open => set({ status: "opened", open }) });
}

export function EditComparison({ id, choices }: Props) {
  // Another version starts a new form. `useSaved` only brings one while nothing is unsaved.
  return <Opened id={id} editing>{open => <Compare key={open.comparison.task.updated_at} {...{ choices }} given={open} />}</Opened>;
}

export function SavedComparisonPage({ id, choices }: Props) {
  return <Opened id={id}>{(open, page) => <Shown {...{ id, choices, open, page }} />}</Opened>;
}

function Shown({ id, choices: today, open, page }: Props & { open: OpenComparison; page: PageState }) {
  const { comparison } = open, inCategory = !!comparison.category_id, router = useRouter();
  // What is stored with it keeps the name its category had then.
  const { categories, setCategories, unread } = useCategories(inCategory, comparison.category_id ?? undefined);
  const saved = useMemo(() => withTodaysCategory(comparison, categories), [comparison, categories]), { task } = saved;
  const [order, keepOrder] = useState<Order>(() => orders.get(id) ?? bestFirst);
  const setOrder = (next: Order) => { orders.set(id, next); keepOrder(next); };
  /** The pick on its way to being saved. */
  const [picking, setPicking] = useState<string | null>(null), turn = useRef(0), here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  useEffect(() => { rememberList({ name: task.title, href: `/saved/${id}`, search: false }); }, [id, task.title]);
  // Someone else may delete it moments after a delete here was refused.
  useEffect(() => { if (saved.shared_deleted_at) { unsay(NOT_DELETED); unsay(EDITED_HERE); } }, [saved.shared_deleted_at]);

  const { data } = useModels(today), stars = useStars() ?? NO_STARS;
  const choices = useMemo(() => choicesWith(today, saved), [today, saved]);
  const models = useMemo(() => new Map(modelsWith(data?.models ?? [], saved).map(m => [m.id, m])), [data, saved]);
  const all = useMemo(() => liveMatches(saved, draftOf(saved)), [saved]);
  const rows = orderedMatches(all, order), pick = picking ?? task.implementor_model_id ?? null;
  const weightSheet = useSheet(), why = useSheet(), options = useSheet(), question = useSheet(), [explained, explain] = useState("");
  const weights = <Weights weights={task.evaluation_weights} choices={choices} />;

  /** Shows where a change went: here, or on the page of the copy it became. */
  function land(result: SaveResult) {
    if (result.status === "not-saved" || !result.open) return;
    const to = result.open.comparison.task.id;
    remember(id, result);
    if (to === id) carry(result.open);
    if (!here.current) return;
    if (to === id) page.show(result.open); else router.replace(`/saved/${to}`);
  }
  async function choose(modelId: string) {
    const mine = ++turn.current;
    setPicking(modelId);
    const result = await flows.setPick(open, modelId);
    if (mine === turn.current) {
      setPicking(null);
      say(result.status === "not-saved" ? "That pick couldn’t be saved. Try again."
        : result.status === "shared" || result.status === "browser-only" ? `${label(models.get(modelId)!)} is now your pick.` : savedSentence(result.status, false));
    }
    land(result);
  }
  async function move(category: { id: string; name: string } | null) {
    const result = await flows.setCategory(open, category);
    land(result);
    // Someone else may have moved or deleted it, so the next try starts from what is there now.
    if (result.status === "not-saved" && here.current) page.refresh();
    return result.status !== "not-saved";
  }
  async function remove(): Promise<string | null> {
    const result = await flows.remove(open), showing = question.ref.current?.open;
    if (result.status === "deleted") {
      const { left } = result;
      forget(id);
      if (left && left !== "unread") {
        // The edit that wasn't shown takes this page's place.
        remember(id, { status: "deleted-elsewhere", open: left, reason: null });
        if (here.current) page.show(left);
        question.close();
        say(EDIT_LEFT);
        return null;
      }
      say(left ? UNREAD_LEFT : `Deleted “${task.title}”.`);
      if (here.current) {
        question.close();
        rememberList({ name: "Saved comparisons", href: "/saved", search: false });
        router.replace("/saved");
      }
      return null;
    }
    if (result.status === "changed" || result.status === "edited-here") {
      if (here.current) page.refresh();
      question.close();
      say(result.status === "changed" ? NOT_DELETED : EDITED_HERE);
      return null;
    }
    const gone = open.shared !== null && result.open.shared === null;
    if (gone && here.current) page.show(result.open);
    const reason = gone ? "It’s deleted for everyone, but the copy in this browser couldn’t be removed. Try again." : `It couldn’t be deleted. ${result.reason}`;
    if (!showing) say(reason);
    return reason;
  }
  const [acting, setActing] = useState<string | null>(null), strips = [...stripsOf(open, noteFor(id)), ...page.damaged ? [OLD_LIST] : []];
  async function act({ key, action }: StripMessage) {
    if (action === "backup") return downloadBackup(saved);
    if (action === "old-list") { downloadOldList(); return page.oldListHandled(); }
    if (action === "retry") return page.refresh();
    if (action !== "share" || acting) return;
    setActing(key);
    const { result, categoryDropped } = await share(open);
    setActing(null);
    land(result);
    if (result.status === "shared") say(`Shared. Anyone who opens this site can see it.${categoryDropped ? " Its category is gone, so it’s in “No category”." : ""}`);
    else if (result.status === "not-saved") {
      say("It couldn’t be shared. Try again.");
      if (here.current) page.refresh(); // it may have been deleted meanwhile
    }
    else if (!here.current) say(savedSentence(result.status, false));
  }

  return <Page dock={<Dock small="What matters" name={plural(task.evaluation_weights.length, "evaluation")} onPick={weightSheet.open}>
    <Tap icon="edit" onClick={() => router.push(`/saved/${id}/edit`)}>Edit</Tap>
    <Tap icon="dots" onClick={options.open}>Options</Tap>
  </Dock>}>
    <div className="stage weigh"><section aria-labelledby="h">
      <div className="head in">
        <Link className="back" href="/saved" prefetch={false}><Icon name="back" />Saved comparisons</Link>
        <h1 id="h" tabIndex={-1}>{task.title}</h1>
        <p className="say">{task.request}</p>
        <p className="say" style={{ marginTop: 4 }}>{matchSummary({ all, models, pick })}</p>
      </div>
      <Strips strips={strips} busy={acting ?? (page.trying ? "unread" : null)} act={strip => void act(strip)} />
      <div className="in">
        <div className="tools">
          <OrderTools {...{ order, setOrder }} />
          <Link className="act" style={{ minHeight: 44, marginLeft: "auto" }} href={`/saved/${id}/edit`} prefetch={false}><Icon name="edit" />Edit</Link>
          <button type="button" aria-haspopup="dialog" onClick={options.open}><Icon name="dots" />Options</button>
        </div>
        <MatchCap shown={rows.length} all={all.length} />
      </div>
      <MatchRows {...{ all, rows, models, pick, stars }} flat={order.sort === "cost"} why={(event, model) => { explain(model); why.open(event); }} />
      {!!all.length && !rows.length && <NoneRanked evaluations={task.evaluation_weights.length} show={() => setOrder({ ...order, full: false })} />}
      <div className="in" style={{ paddingTop: 28 }}><Methodology /></div>
    </section><Side title="What matters">{weights}
      <p className="small" style={{ paddingTop: 14 }}>{plural(task.candidate_model_ids.length, "model")}. Saved {open.place === "browser" && "in this browser "}{day(task.updated_at.slice(0, 10))}.{(!inCategory || categories || unread) && ` ${saved.category_name || "No category"}.`}</p>
    </Side></div>
    <Sheet sheet={weightSheet} title="What matters" done="Done">{weights}</Sheet>
    <MatchWhy sheet={why} row={all.find(r => r.model_id === explained)} model={models.get(explained)} choices={choices}
      picked={pick === explained} choose={() => void choose(explained)} />
    <OptionsSheet sheet={options} comparison={saved} heard={setCategories} move={move} remove={event => {
      question.open(event);
      if (open.place === "browser") page.refresh(); // another tab may have shared it, which the question has to say
    }} />
    <DeleteSheet sheet={question} open={{ ...open, comparison: saved }} remove={remove} />
  </Page>;
}
