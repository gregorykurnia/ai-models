"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { SavedComparison, SuitabilityCategory } from "@/lib/suitability-storage";
import { downloadBackup } from "./backup";
import { Icon } from "./icons";
import { Sheet, type SheetState } from "./sheet";
import { useCategories } from "./use-categories";

type Category = { id: string; name: string } | null;

/** What can be done with one saved comparison. `move` answers whether the category was saved. `heard` gets today's categories. */
type Props = { comparison: SavedComparison; heard: (categories: SuitabilityCategory[]) => void; move: (category: Category) => Promise<boolean>; remove: (event: MouseEvent) => void };

export function OptionsSheet({ sheet, ...props }: Props & { sheet: SheetState }) {
  return <Sheet sheet={sheet} title={props.comparison.task.title}><Options {...props} /></Sheet>;
}

/** Drawn anew each time the sheet opens. */
function Options({ comparison, heard, move, remove }: Props) {
  const { task, category_id, category_name } = comparison;
  const { categories, reload, problem } = useCategories(true);
  useEffect(() => { if (categories) heard(categories); }, [categories, heard]);
  /** The category on its way to being saved. */
  const [moving, setMoving] = useState<{ to: Category } | null>(null), working = useRef(false), [said, say] = useState<{ bad: boolean; text: string } | null>(null);
  const saved: Category = category_id ? { id: category_id, name: category_name || "The category you chose" } : null;
  const options = categories ?? (saved ? [saved] : []), shown = moving ? moving.to : saved;

  async function choose(id: string) {
    if (working.current) return;
    const to = options.find(c => c.id === id) ?? null;
    working.current = true;
    setMoving({ to });
    say({ bad: false, text: "Saving…" });
    const done = await move(to);
    working.current = false;
    setMoving(null);
    say(done ? { bad: false, text: `Saved in “${to?.name ?? "No category"}”.` } : { bad: true, text: "The category couldn’t be changed. Try again." });
    if (!done) reload(); // it may be gone
  }
  return <>
    <div style={{ marginBottom: 18 }}>
      <label className="fld" style={{ margin: 0 }}><span>Category</span>
        <select value={shown && options.some(c => c.id === shown.id) ? shown.id : ""} aria-disabled={!!moving} onChange={e => void choose(e.target.value)}>
          <option value="">No category</option>
          {options.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
      <div className="fld" style={{ margin: 0 }} role="status">{said && (said.bad ? <span className="why">{said.text}</span> : <p className="small" style={{ marginTop: 6 }}>{said.text}</p>)}</div>
      {problem}
    </div>
    <div className="opts">
      <Link href={`/saved/${task.id}/edit`} prefetch={false}><Icon name="edit" />Edit</Link>
      <button type="button" onClick={() => downloadBackup(comparison)}><Icon name="get" />Download a backup</button>
      <button type="button" aria-haspopup="dialog" onClick={remove}><Icon name="bin" />Delete</button>
    </div>
  </>;
}
