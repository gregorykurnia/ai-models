"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { buildComparison, type ComparisonDraft } from "@/lib/comparison-draft";
import type { OpenComparison, SaveResult } from "@/lib/comparison-flows";
import { findOrCreateCategory } from "@/lib/saved-categories";
import type { PlannerData, SavedComparison } from "@/lib/suitability-storage";
import { downloadBackup } from "./backup";
import { Icon } from "./icons";
import { api, flows } from "./saved-memory";
import { Sheet, type SheetState } from "./sheet";
import { say } from "./toast";
import { useCategories } from "./use-categories";

const NEW_CATEGORY = "+";
type Field = "title" | "request" | "category" | "newCategory";
type Action = "everyone" | "browser" | "backup";
const reasonOf = (cause: unknown) => cause instanceof Error && cause.message ? cause.message : "Something went wrong.";

/** The browser starts an opened sheet at the field with this attribute, which React's own `autoFocus` doesn't set. */
const focusFirst = (input: HTMLInputElement | null) => input?.setAttribute("autofocus", "");

/**
 * Names a comparison and saves it. What is typed goes into the draft at once, so nothing that happens here loses it.
 * `done` hears of every save that landed somewhere, with the draft that was sent. `settle` hears of a category found
 * while saving, with the draft that asked: by then another may be on screen.
 */
export function SaveSheet({ sheet, draft, given, planner, picks, change, settle, done }: {
  sheet: SheetState; draft: ComparisonDraft; given: OpenComparison | null; planner: PlannerData; picks: { id: string; name: string }[];
  change: (patch: Partial<ComparisonDraft>) => void;
  settle: (asked: ComparisonDraft, category: ComparisonDraft["category"]) => void; done: (result: SaveResult, sent: ComparisonDraft, onlyBrowser: boolean) => void;
}) {
  const { categories, setCategories, problem: unread } = useCategories(sheet.isOpen, draft.category?.id);
  const [fresh, setFresh] = useState<string | null>(null); // the new category's name while one is being added
  const [problems, setProblems] = useState<Partial<Record<Field, string>>>({}), [reason, setReason] = useState("");
  const [busy, setBusy] = useState<Action | null>(null), working = useRef(false), form = useRef<HTMLFormElement>(null);
  /** Still this draft's sheet. After "Start over" the dialog belongs to the next one. */
  const here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  // One that was deleted since counts as none.
  const category = draft.category && categories ? categories.find(c => c.id === draft.category!.id) ?? null : draft.category;
  const options = categories ?? (draft.category ? [draft.category] : []);
  const clear = (...fields: Field[]) => setProblems(now => Object.fromEntries(Object.entries(now).filter(([field]) => !fields.includes(field as Field))));

  function check(action: Action) {
    const found: Partial<Record<Field, string>> = {};
    if (!draft.title.trim()) found.title = "Give it a name first.";
    if (!draft.request.trim()) found.request = "Add a line about the job.";
    if (fresh !== null && action === "browser") found.category = "Everyone sees a new category. Choose one that’s already here, or save for everyone.";
    if (fresh !== null && action === "everyone" && !fresh.trim()) found.newCategory = "Give the category a name first.";
    setProblems(found);
    setReason("");
    const [first] = Object.keys(found);
    if (first) form.current?.querySelector<HTMLElement>(`[name=${first}]`)?.focus();
    return !first;
  }

  async function save(action: Action) {
    if (working.current || !check(action)) return;
    working.current = true;
    setBusy(action);
    let sent = { ...draft, category }, adding = false;
    /** Nobody sees the sheet any more, so a sentence outside it has to say so. */
    const unseen = () => { if (!here.current || !sheet.ref.current?.open) say(`“${sent.title.trim()}” couldn’t be saved.`); };
    try {
      if (action === "backup") return downloadBackup(buildComparison(sent, planner));
      if (category?.id !== draft.category?.id) settle(draft, category);
      const asked = sent, addCategory = async (comparison: SavedComparison) => {
        adding = true;
        const made = await findOrCreateCategory(fresh!, categories ?? [], api);
        adding = false;
        // Chosen from now on, also if the save fails, so the next try doesn't make another.
        setCategories(list => [...(list ?? []).filter(c => c.id !== made.id), made].sort((a, b) => a.name.localeCompare(b.name, "en")));
        setFresh(null);
        sent = { ...sent, category: made };
        settle(asked, made);
        return { ...comparison, category_id: made.id, category_name: made.name };
      };
      const onlyBrowser = action === "browser";
      const result = await flows.save(given, buildComparison(sent, planner), { onlyBrowser, prepare: fresh === null ? undefined : addCategory });
      if (result.status === "not-saved") { unseen(); return setReason(`It couldn’t be saved. ${result.reason ?? ""}`.trim()); }
      if (here.current) sheet.close();
      done(result, sent, onlyBrowser);
    } catch (cause) {
      unseen();
      if (adding) setProblems({ newCategory: `The category couldn’t be added. ${reasonOf(cause)}` });
      else setReason(`It couldn’t be saved. ${reasonOf(cause)}`);
    } finally { working.current = false; setBusy(null); }
  }

  const field = (name: Field) => ({ name, className: problems[name] ? "bad" : undefined, "aria-invalid": !!problems[name] || undefined,
    "aria-describedby": problems[name] ? `save-${name}` : undefined });
  const why = (name: Field) => problems[name] && <span className="why" id={`save-${name}`}>{problems[name]}</span>;
  return <Sheet sheet={sheet} title={given ? "Save changes" : "Save this comparison"} done="Cancel">
    <form ref={form} noValidate aria-busy={!!busy} onSubmit={(event: FormEvent) => { event.preventDefault(); void save("everyone"); }}>
      <div inert={!!busy}>
        <label className="fld"><span>Name</span>
          <input {...field("title")} ref={focusFirst} maxLength={80} autoComplete="off" value={draft.title} placeholder="For example, Client research"
            onChange={e => { change({ title: e.target.value }); clear("title"); }} />{why("title")}</label>
        <label className="fld"><span>What’s the job?</span>
          <textarea {...field("request")} rows={3} value={draft.request} placeholder="What the model has to do"
            onChange={e => { change({ request: e.target.value }); clear("request"); }} />{why("request")}</label>
        <div style={{ marginBottom: 18 }}><label className="fld" style={{ margin: 0 }}><span>Category</span>
          <select {...field("category")} value={fresh !== null ? NEW_CATEGORY : category?.id ?? ""} onChange={e => {
            const { value } = e.target;
            clear("category", "newCategory");
            setFresh(value === NEW_CATEGORY ? "" : null);
            if (value !== NEW_CATEGORY) change({ category: options.find(c => c.id === value) ?? null });
          }}>
            <option value="">No category</option>
            {options.map(c => <option key={c.id} value={c.id}>{c.name || "The category you chose"}</option>)}
            <option value={NEW_CATEGORY}>New category…</option>
          </select></label>{problems.category && <p className="fld" style={{ margin: 0 }}>{why("category")}</p>}
          {unread}
        </div>
        {fresh !== null && <label className="fld"><span>New category</span>
          <input {...field("newCategory")} maxLength={60} autoComplete="off" value={fresh} onChange={e => { setFresh(e.target.value); clear("newCategory"); }} />{why("newCategory")}</label>}
        <label className="fld"><span>Your pick <small>shown in the saved list</small></span>
          <select value={draft.pick ?? ""} onChange={e => change({ pick: e.target.value || null })}>
            <option value="">Whichever fits best</option>
            {picks.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
      </div>
      <p className="lead-in" style={{ margin: "4px 0 0" }}>{given && given.shared !== null
        ? "Saving changes it for everyone who opens this site. If you keep your changes in this browser, the shared one stays as it is."
        : "Anyone who opens this site can see what you save. Keep it in this browser if you’d rather they didn’t."}</p>
      {reason && <p className="fld" role="alert" style={{ margin: "12px 0 0" }}><span className="why">{reason}</span></p>}
      <div className="acts" style={{ marginTop: 16 }}>
        <button className="go" type="submit" aria-disabled={!!busy}>{busy === "everyone" ? "Saving…" : given ? "Save for everyone" : "Save"}</button>
        <button className="act" type="button" aria-disabled={!!busy} onClick={() => void save("browser")}>{busy === "browser" ? "Saving…" : "Keep in this browser"}</button>
        <button className="act" type="button" aria-disabled={!!busy} onClick={() => void save("backup")}><Icon name="get" />Backup</button>
      </div>
    </form>
  </Sheet>;
}
