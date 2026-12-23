import { useState } from "react";
import { findModels, plural, type ModelChoice } from "@/lib/compare";
import { Icon } from "./icons";
import { Sheet, type SheetState } from "./sheet";

export function ModelError({ retry, inSheet }: { retry: () => void; inSheet?: boolean }) {
  return <div className={inSheet ? undefined : "none-found in"} role="alert">
    <p className={inSheet ? "lead-in" : undefined}>Models didn’t load. Check your connection, then try again.</p>
    <button className="act" type="button" onClick={retry}>Try again</button></div>;
}

type Picker = { models: ModelChoice[]; starred: string[]; selected: string[]; change: (ids: string[]) => void };
export function PickModels({ sheet, failed, retry, ...props }: Picker & { sheet: SheetState; failed: boolean; retry: () => void }) {
  const n = props.selected.length;
  return <Sheet sheet={sheet} title={n ? plural(n, "model") + " chosen" : "Choose models"} done="Done">
    {failed ? <ModelError retry={retry} inSheet /> : props.models.length ? <ModelList {...props} /> : <p className="lead-in" role="status">Loading models…</p>}
  </Sheet>;
}

function ModelList({ models, starred, selected, change }: Picker) {
  const [query, search] = useState("");
  const chosen = new Set(selected);
  // Freeze the order while ticking boxes. On reopening, the chosen models come first again.
  const [initial] = useState(() => {
    const stars = new Set(starred);
    const group = (m: ModelChoice) => chosen.has(m.id) ? 0 : stars.has(m.id) ? 1 : 2;
    return [...models].sort((a, b) => group(a) - group(b));
  });
  const found = findModels(initial, query), filtered = found !== initial;
  const add = found.filter(m => !chosen.has(m.id)), remove = found.length - add.length;
  function drop() {
    const ids = new Set(found.map(m => m.id));
    change(selected.filter(id => !ids.has(id)));
  }
  return <>
    <label className="find" style={{ marginBottom: 12 }}><Icon name="find" />
      <input type="search" aria-label="Find models or companies" placeholder="Models or companies" autoComplete="off"
        value={query} onChange={e => search(e.target.value)} /></label>
    <p className="small">Separate names with commas.</p>
    <div className="mini">
      {!!add.length && <button type="button" onClick={() => change([...selected, ...add.map(m => m.id)])}>
        {filtered ? add.length === 1 ? "Add it" : `Add ${add.length} matches` : "Add all"}</button>}
      {!!remove && <button type="button" onClick={drop}>{filtered ? remove === 1 ? "Remove it" : `Remove ${remove} matches` : "Remove all"}</button>}
      {!filtered && !!starred.length && <button type="button" onClick={() => change([...selected, ...starred])}>Add my {starred.length} starred</button>}
    </div>
    <div className="cos">{found.map(m => <label key={m.id}>
      <input type="checkbox" value={m.id} checked={chosen.has(m.id)} onChange={e => change(e.target.checked ? [...selected, m.id] : selected.filter(id => id !== m.id))} />
      <b style={{ fontWeight: 500 }}>{m.name} <em style={{ fontWeight: 400 }}>{m.setting}</em></b><span>{m.company}</span>
    </label>)}
    {!found.length && <p className="small" style={{ padding: "16px 0" }}>No models match. Try a shorter name.</p>}</div>
  </>;
}
