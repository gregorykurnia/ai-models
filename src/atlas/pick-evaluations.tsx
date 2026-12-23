import type { Choice } from "@/lib/compare";
import { evenWeights, type ComparisonDraft } from "@/lib/comparison-draft";
import { Sheet, type SheetState } from "./sheet";

export function PickEvaluations({ sheet, choices, weights, change }: {
  sheet: SheetState; choices: Choice[]; weights: ComparisonDraft["weights"]; change: (weights: ComparisonDraft["weights"]) => void;
}) {
  const ids = weights.map(w => w.evaluation_id);
  return <Sheet sheet={sheet} title="What matters" done="Done">
    <p className="lead-in">Choose what’s closest to the job. The number is how many models each one ranks. Adding or removing one makes them all count equally again.</p>
    <div className="cos duo">{choices.map(({ id, name, count }) =>
      <label key={id}><input type="checkbox" value={id} checked={ids.includes(id)}
        onChange={e => change(e.target.checked ? evenWeights([...ids, id]) : evenWeights(ids.filter(i => i !== id)))} />{name}<span>{count}</span></label>)}</div>
  </Sheet>;
}
