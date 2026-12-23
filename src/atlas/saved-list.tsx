"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { readBrowserCopies } from "@/lib/browser-suitability-tasks";
import { plural } from "@/lib/compare";
import { OLD_LIST } from "@/lib/comparison-edit";
import type { OpenComparison } from "@/lib/comparison-flows";
import { modelName } from "@/lib/model-names";
import { createSavedLibrary, withTodaysCategory } from "@/lib/saved-categories";
import type { SavedItem } from "@/lib/saved-order";
import { BackupImportError, createSavedSharing } from "@/lib/saved-sharing";
import { formatCost } from "@/lib/score-format";
import { UNCATEGORIZED_LAYOUT_ID as none } from "@/lib/suitability-layout";
import { downloadBackup, downloadOldList } from "./backup";
import { CategoriesSheet } from "./categories-sheet";
import { DeleteSheet } from "./delete-sheet";
import { Dock, Tap } from "./dock";
import { Ghost, Page } from "./frame";
import { Icon } from "./icons";
import { api, flows, forget, moveListed, opened } from "./saved-memory";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";
import { Strip } from "./strip";
import { currentCandidates } from "./use-models";

const sharing = createSavedSharing({ api, startedFrom: flows.startedFrom });
// An action can finish after leaving Saved. A fresh visit reads the confirmed result.
let writing: Promise<void> | undefined;
let position: { href: string; y: number } | undefined;

async function load() {
  await writing;
  const damaged: string[] = [];
  const [shared, local] = await Promise.all([
    api.list().catch(() => null),
    readBrowserCopies((_, title) => damaged.push(title)).catch(() => null),
  ]);
  const library = createSavedLibrary(shared ?? [], local?.copies ?? [], { api, move: moveListed });
  await Promise.all([library.loadCategories(), library.order.load()]);
  return { library, down: !shared, unread: !local, old: local?.oldListDamaged, damaged };
}

function Comparison({ item, offline, options }: { item: SavedItem; offline: boolean; options: () => void }) {
  const { task, preview, ranked_evaluations: ranked } = item.summary;
  const model = preview && modelName(preview.model), total = task.evaluation_weights.length;
  return <li className="keep">
    <div className="t">
      <div><b><Link href={`/saved/${task.id}`} prefetch={false} onNavigate={() => {
        position = { href: location.href, y: scrollY };
      }}>{task.title || "Untitled comparison"}</Link></b>
        <p>{task.request}</p>
        {!item.shared && <span className="only">{item.localComparison?.shared_deleted_at ? "Deleted from the shared list, kept in this browser" :
          offline ? "Saved in this browser" : item.hasShared ? "Changes only in this browser" : "Only in this browser"}</span>}
      </div>
      <div className="mod">{model && preview ? <>{model.name} <i>{model.setting}</i>
        <small>{preview.model_id === task.implementor_model_id ? "Your pick" : "Best match"}{ranked !== undefined && ranked < total && `, ranked in ${ranked} of ${total}`}</small></> : "No model preview"}</div>
    </div>
    <span className="v"><span className="s">{preview?.score?.toFixed(1) ?? "–"}</span><span className="c">{formatCost(preview?.intelligence_index_cost?.cost_usd ?? null)}</span></span>
    <button className="st" type="button" aria-haspopup="dialog" aria-label={`Options for ${task.title}`} onClick={options}><Icon name="dots" /></button>
  </li>;
}

export function SavedList() {
  const router = useRouter();
  const list = useSheet(), categories = useSheet(), options = useSheet(), question = useSheet();
  const [selected, select] = useState(""), [deleting, confirm] = useState<OpenComparison>();
  const currentOptions = useRef(0);
  const heading = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null), file = useRef<HTMLInputElement>(null);
  const [finding, find] = useState(false), [query, search] = useState(""), [category, filter] = useState("");
  const [data, set] = useState<Awaited<ReturnType<typeof load>>>();
  const [pending, working] = useState(""), [messages, report] = useState<string[]>([]);
  const [attempt, retry] = useState(0);
  const [loading, refresh] = useState(false);
  const busy = pending || (loading ? "reload" : "");
  const reload = () => { refresh(true); retry(n => n + 1); };
  useEffect(() => {
    let here = true;
    const params = new URLSearchParams(location.search);
    search(params.get("q") ?? "");
    filter(params.get("category") ?? "");
    void load().then(value => {
      if (!here) return;
      set(value);
      refresh(false);
    });
    return () => { here = false; };
  }, [attempt]);

  const library = data?.library;
  const all = useMemo(() => data?.library.order.groups().groups ?? [], [data]);
  const rows = all.flatMap(group => group.tasks);
  const counts = new Map(all.map(group => [group.id ?? none, group.tasks.length]));
  const choices = library?.categories?.map(({ id, name }) => ({ id, name })) ?? all.filter(g => g.id).map(g => ({ id: g.id!, name: g.name }));
  if (counts.has(none)) choices.push({ id: none, name: "No category" });
  const chosen = choices.find(c => c.id === category);
  const groups = !query.trim() ? all : library?.order.groups(query).groups ?? [];
  const shown = groups.filter(g => g.tasks.length && (!chosen || (g.id ?? none) === chosen.id));
  const unshared = rows.filter(row => !row.shared && !row.localComparison?.shared_deleted_at);
  const local = unshared.length;
  const shareMessage = unshared.some(row => row.hasShared)
    ? local === 1 ? "Your changes are only in this browser. Everyone else still sees the shared version." : `This browser has ${local} unshared versions. Share them to open them on your other devices.`
    : local === 1 ? "One comparison is only in this browser. Share it to open it on your other devices." : `${local} comparisons are only in this browser. Share them to open them on your other devices.`;
  const row = rows.find(item => item.task.id === selected), group = row && all.find(g => g.tasks.includes(row));
  const task = row?.task;
  const hasList = !!rows.length;
  const failed = data && (data.down || data.unread || data.old || data.damaged.length > 0);

  // Back restores the exact place. On a short phone, start at the title or, if
  // even that leaves the first comparison under the bar, at the category.
  useLayoutEffect(() => {
    if (!hasList) return;
    const previous = position;
    position = undefined;
    if (previous?.href === location.href) {
      scrollTo(0, previous.y);
      return;
    }
    if (!category || scrollY || !heading.current) return;
    const first = heading.current.parentElement?.querySelector(".keep");
    const bar = document.querySelector(".dock");
    if (first && bar?.getClientRects().length) {
      const overflow = first.getBoundingClientRect().bottom - bar.getBoundingClientRect().top;
      if (overflow > 0) {
        const start = overflow <= heading.current.getBoundingClientRect().top ? heading.current : heading.current.parentElement?.querySelector(".heads");
        start?.scrollIntoView({ block: "start" });
      }
    }
  }, [hasList, category]);

  function address(q: string, id: string) {
    const url = new URL(location.href);
    if (q) url.searchParams.set("q", q); else url.searchParams.delete("q");
    if (id) url.searchParams.set("category", id); else url.searchParams.delete("category");
    history.replaceState(null, "", url);
    search(q);
    filter(id);
  }
  useEffect(() => {
    if (!category || !library?.categories || chosen || failed) return;
    // A link from the site before the redesign can name several categories. This list shows one: the first that is still there.
    const named = new URLSearchParams(location.search).getAll("category").find(id => choices.some(c => c.id === id));
    address(query, named ?? "");
  }, [category, library, choices, chosen, failed, query]);

  function run(work: () => Promise<void>, action = "change") {
    if (writing || loading) return;
    working(action);
    report([]);
    writing = work().catch(() => report(["The change couldn’t be confirmed. Try again."])).finally(() => {
      writing = undefined;
      working("");
      // Even a browser-only change can finish within one React update.
      set(value => value && { ...value });
    });
  }

  function restore(backup: File) {
    run(async () => {
      let problem = "This backup couldn’t be imported because the file couldn’t be read. Try again.";
      try {
        const text = await backup.text();
        problem = "This backup couldn’t be imported because today’s models didn’t load. Try again.";
        const candidates = await currentCandidates();
        problem = "This backup couldn’t be imported. Check that browser storage is available and has enough space.";
        const result = await sharing.importBackup(text, candidates, library?.categories ?? undefined);
        const { id, title } = result.comparison.task;
        opened.delete(id);
        report([`“${title}” was imported into this browser${result.categoryDropped ? " without its old category" : ""}.`]);
        if (file.current) address("", "");
        reload();
      } catch (cause) {
        report([cause instanceof BackupImportError ? cause.message : problem]);
      }
    }, "import");
  }

  async function share() {
    try {
      const { results, invalid, stopped } = await sharing.share(undefined, flows.shareTurn);
      const lines = results.map(item => {
        const title = `“${item.title}”`;
        if (item.status === "deleted") return `${title} was deleted from the shared list and stays in this browser.`;
        if (item.status === "failed") return `${title} couldn’t be shared. ${item.reason}`;
        opened.delete(item.id);
        const other = item.comparison.task.id !== item.id;
        return `${title} was shared${other ? ` separately as “${item.comparison.task.title}”` : ""}${item.categoryDropped ? " without its old category" : ""}.`;
      });
      report([...lines, ...invalid.map(item => `“${item.title}” couldn’t be shared. ${item.reason}`),
        ...stopped ? ["Sharing stopped. The remaining copies are still in this browser."] : []]);
    } catch { report(["Sharing couldn’t be confirmed. Try again."]); }
    reload();
  }

  async function full(remove: boolean) {
    if (!task) return;
    const turn = currentOptions.current;
    const result = await flows.open(task.id);
    if (!options.ref.current?.open || turn !== currentOptions.current) return;
    if (result.status !== "opened" || result.open.comparison.task.updated_at !== task.updated_at || result.open.comparison.task.title !== task.title) {
      options.close();
      report(["The comparison changed or couldn’t be opened. Check the list and try again."]);
      reload();
      return;
    }
    if (!remove) return downloadBackup(withTodaysCategory(result.open.comparison, library?.categories));
    flushSync(() => confirm(result.open));
    question.open();
  }

  async function remove() {
    if (!deleting || writing || loading) return "Wait for the current change to finish.";
    let reason: string | null = null;
    run(async () => {
      const result = await flows.remove(deleting);
      if (result.status !== "deleted") {
        reason = result.reason;
        if (!question.ref.current?.open) report([reason]);
        return;
      }
      forget(deleting.comparison.task.id);
      if (result.left) report(["Another edit may still be in this browser. Check the list."]);
      question.close();
      reload();
    });
    await writing;
    return reason;
  }

  const newLink = <Link className="go" href="/compare" prefetch={false}><Icon name="plus" />New comparison</Link>;
  const importFile = () => { list.close(); file.current?.click(); };
  const importButton = <button type="button" disabled={!!busy} onClick={importFile}>{busy === "import" ? "Importing…" : "Import a backup"}</button>;
  const links = <>
    <ul>{[{ id: "", name: "All" }, ...choices].map(c => <li key={c.id}>
      <button type="button" aria-current={(chosen?.id ?? "") === c.id || undefined} onClick={() => {
        address(c.id ? query : "", c.id); list.close(); scrollTo(0, 0);
      }}>{c.name}<span>{c.id ? counts.get(c.id) ?? 0 : rows.length}</span></button>
    </li>)}</ul>
    <div className="mini" style={{ paddingTop: 10 }}>
      <button type="button" disabled={!library?.categories || !!busy} aria-haspopup="dialog" onClick={categories.open}>Edit categories</button>
      <button type="button" disabled={!!busy} className="hide-wide" onClick={importFile}>Import a backup</button>
    </div>
  </>;
  const blocked = !!busy || !!query.trim();
  const orderOff = (remote: boolean) => blocked || (remote && !library?.order.available);
  const again = (text: string) => <Strip text={text} button="Try again" busy={!!busy} act={reload} />;
  const dock = <Dock small={hasList ? chosen ? "Category" : "All categories" : undefined}
    name={hasList ? chosen?.name ?? plural(rows.length, "comparison") : undefined} onPick={hasList ? list.open : undefined}>
    {hasList && <Tap icon="find" live={!!query} onClick={() => {
      flushSync(() => find(true)); scrollTo(0, 0); field.current?.focus();
    }}>Search</Tap>}
    <Tap icon="plus" onClick={() => router.push("/compare")}>New</Tap>
  </Dock>;
  return <Page dock={dock}>
    <div className="stage" style={{ overflowWrap: "anywhere" }}>
      <section aria-labelledby="h">
        <div ref={heading} className="head in">
          <h1 id="h" tabIndex={-1}>Saved comparisons</h1>
          <p className="say">They normally move to the newest ranks after each data update. Ones kept only in this browser don’t. A match is out of 100. Anyone who opens this site can see this list.</p>
          {hasList && <div className={finding || query ? "tools finding" : "tools"} role="search">
            <label className="find"><Icon name="find" /><input type="search" ref={field} value={query} aria-label="Search saved comparisons" placeholder="Search saved" autoComplete="off" onChange={e => address(e.target.value, category)} /></label>
            {newLink}{importButton}
          </div>}
          <input type="file" hidden ref={file} accept=".json,application/json" onChange={e => {
            const backup = e.target.files?.[0]; e.target.value = ""; if (backup) restore(backup);
          }} />
        </div>
        <div aria-live="polite">
          {data?.down && again("Your shared comparisons didn’t load. Only the ones kept in this browser are listed.")}
          {data?.unread && again("The copies in this browser couldn’t be read.")}
          {data?.old && <Strip text={OLD_LIST.text} button={OLD_LIST.button} act={downloadOldList} />}
          {!!data?.damaged.length && again(`These browser copies couldn’t be read: ${data.damaged.join(", ")}.`)}
          {library?.error && again(library.error)}
          {library?.order.error && again(library.order.error)}
          {!!local && !data?.down && <Strip text={shareMessage}
            button={busy === "share" ? "Sharing…" : local === 1 ? "Share it now" : "Share them now"} busy={!!busy} act={() => run(share, "share")} />}
          {messages.map((text, i) => <Strip key={i} text={text} button="Dismiss" act={() => report(messages.filter((_, j) => i !== j))} />)}
        </div>
        {!library ? <><div className="in cap">Loading your comparisons…</div><Ghost /></> :
          !hasList ? <div className="none-found in">
            <p>{failed ? "No comparisons to show." : "Nothing saved yet. Compare a few models for a job, then save it here."}</p>
            <div className="acts">{newLink}<button type="button" className="act" disabled={!!busy} onClick={importFile}>Import a backup</button></div>
          </div> : <>
            <p className="cap heads" aria-hidden="true"><span className="far">Comparison</span><span className="far">Model</span><span className="cols"><span className="c0">Match</span> <span className="c1">Cost per task</span></span></p>
            <div>{shown.map(g => <section className="group" key={g.id ?? none}>
              <h2><button type="button" aria-disabled={orderOff(g.remote)} aria-expanded={!g.collapsed}
                onClick={() => !orderOff(g.remote) && run(async () => { await library.order.change(g.id, { type: "collapse" }, query); })}>
                <span title={g.name}>{g.name}</span> <span>{g.tasks.length}</span><Icon name="down" />
              </button></h2>
              {!g.collapsed && <ul>{g.tasks.map(item => <Comparison key={item.task.id} item={item} offline={!!data?.down} options={() => {
                currentOptions.current++; select(item.task.id); options.open();
              }} />)}</ul>}
            </section>)}
              {!shown.length && <div className="none-found in"><p>{chosen && !query ? `Nothing in ${chosen.name} yet.` : "Nothing saved matches that."}</p>
                <button className="link" type="button" onClick={() => address("", "")}>Show everything</button></div>}
            </div>
          </>}
        <div style={{ height: 56 }} />
      </section>
      {hasList && <Side id="saved-categories" title="Categories">{links}</Side>}
    </div>
    <Sheet sheet={list} title="Categories"><div className="list" style={{ overflowWrap: "anywhere" }}>{links}</div></Sheet>
    {library && <CategoriesSheet sheet={categories} library={library} busy={!!busy} run={run} />}
    <Sheet sheet={options} title={task?.title}>
      {library && task && group && <>
        <label className="fld"><span>Category</span>
          <select disabled={!!busy || !library.categories} value={task.category_id ?? ""} onChange={e => {
            const id = e.target.value || null;
            run(async () => {
              const turn = currentOptions.current;
              if (await library.assign(task.id, id) && turn === currentOptions.current) options.close();
            });
          }}>
            <option value="">No category</option>
            {choices.filter(c => c.id !== none).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {(library.error || library.order.error) && <p role="alert" className="fld"><span className="why">{library.error || library.order.error}</span></p>}
        <div className="opts">
          <Link href={`/saved/${task.id}/edit`} prefetch={false}><Icon name="edit" />Edit</Link>
          {(["up", "down"] as const).map(direction => <button key={direction} type="button"
            disabled={orderOff(group.remote) || group.tasks.at(direction === "up" ? 0 : -1) === row}
            onClick={() => run(async () => { await library.order.change(group.id, { type: "move", direction, taskId: task.id }, query); })}>
            <Icon name={direction} />Move {direction}</button>)}
          <button type="button" disabled={!!busy} onClick={() => run(() => full(false))}><Icon name="get" />Download a backup</button>
          <button type="button" disabled={!!busy} aria-haspopup="dialog" onClick={() => run(() => full(true))}><Icon name="bin" />Delete</button>
        </div>
      </>}
    </Sheet>
    {deleting && <DeleteSheet sheet={question} open={{ ...deleting, comparison: withTodaysCategory(deleting.comparison, library?.categories) }} remove={remove} />}
  </Page>;
}
