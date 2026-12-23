"use client";
import { useState } from "react";
import type { createSavedLibrary } from "@/lib/saved-categories";
import type { SuitabilityCategory } from "@/lib/suitability-storage";
import { Sheet, useSheet, type SheetState } from "./sheet";

type Props = {
  library: ReturnType<typeof createSavedLibrary>;
  sheet: SheetState;
  busy: boolean;
  run: (work: () => Promise<void>) => void;
};

function Rename({ category, busy, save, ask }: {
  category: SuitabilityCategory; busy: boolean; save: (name: string) => void; ask: () => void;
}) {
  const [name, set] = useState(category.name);
  return <form className="cat" onSubmit={e => { e.preventDefault(); save(name); }}>
    <input value={name} onChange={e => set(e.target.value)} maxLength={60} aria-label={`Rename ${category.name}`} disabled={busy} />
    <button type="submit" disabled={busy || name.trim() === category.name}>Rename</button>
    <button type="button" disabled={busy} onClick={ask}>Delete</button>
  </form>;
}

export function CategoriesSheet({ library, sheet, busy, run }: Props) {
  const question = useSheet();
  const [target, choose] = useState<SuitabilityCategory>();
  const [name, set] = useState("");
  const count = target && question.isOpen ? library.items().filter(row => row.summary.task.category_id === target.id).length : 0;
  const error = library.error && <p className="fld" role="alert"><span className="why">{library.error}</span></p>;
  return <>
    <Sheet sheet={sheet} title="Categories" done="Done">
      {library.categories?.map(c => <Rename key={c.id + ":" + c.name} category={c} busy={busy}
        save={value => run(async () => { await library.saveCategory(value, c.id); })}
        ask={() => { choose(c); question.open(); }} />)}
      {!library.categories?.length && !error && <p className="lead-in">No categories yet.</p>}
      <form className="cat" style={{ marginTop: 20, gridTemplateColumns: "minmax(0,1fr) auto" }} onSubmit={e => {
        e.preventDefault();
        run(async () => { if (await library.saveCategory(name)) set(""); });
      }}>
        <input maxLength={60} placeholder="New category" aria-label="New category" value={name} onChange={e => set(e.target.value)} disabled={busy} />
        <button className="go" type="submit" disabled={busy || !library.categories} style={{ padding: "0 18px" }}>Add</button>
      </form>
      {error}
    </Sheet>
    <Sheet sheet={question} title={`Delete “${target?.name}”?`} done="Cancel">
      <p className="lead-in">{count ? `Its ${count === 1 ? "comparison moves" : count + " comparisons move"} to “No category”. Nothing else is deleted.` : "It’s empty, so nothing else changes."}</p>
      {error}
      <button className="go" type="button" disabled={busy || !target} onClick={() => run(async () => {
        if (target && await library.deleteCategory(target.id) && question.ref.current?.open) sheet.open();
      })}>Delete category</button>
    </Sheet>
  </>;
}
