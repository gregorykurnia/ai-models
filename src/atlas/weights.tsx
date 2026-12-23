import type { CSSProperties } from "react";
import { liveWeights, nice, scaleWeights, type Choice } from "@/lib/compare";
import { evenWeights, parseWeight, weightsCanBeSaved, weightTotal, type ComparisonDraft } from "@/lib/comparison-draft";
import { Icon } from "./icons";

type Values = ComparisonDraft["weights"];
export function Weights({ weights, fields, choices, change, choose }: {
  weights: Values; fields?: Record<string, string>; choices: Choice[];
  change?: (weights: Values, fields?: Record<string, string>) => void; choose?: () => void;
}) {
  const exact = weightsCanBeSaved(weights), clean = liveWeights(weights);
  const total = weightTotal(clean);
  return <>
    <ul className="ws">{weights.map(({ evaluation_id: id, weight }, index) => {
      const name = choices.find(e => e.id === id)!.name;
      return <li key={id} style={{ "--w": clean[index].weight } as CSSProperties}>
        <span>{name}</span>
        {change ? <label><input type="number" min="0" max="100" step="any" inputMode="decimal"
          value={fields?.[id] ?? nice(weight)} aria-label={`How much ${name} counts, in percent`}
          onChange={({ target: { value } }) => change(weights.map(w => w.evaluation_id === id ? { ...w, weight: parseWeight(value) } : w), { ...fields, [id]: value })} />%</label>
          : <output>{nice(weight)}%</output>}
      </li>;
    })}</ul>
    {change && <>
      <p className={exact ? "sum" : "sum off"} aria-live="polite">{exact ? "Adds up to 100%" :
        total === 100 ? "Fill in every percentage with 0 or more to save." :
        `Adds up to ${nice(total) === "100" ? total : nice(total)}%. It needs to be 100% to save.`}</p>
      <div className="mini">
        {!exact && <button type="button" onClick={() => change(scaleWeights(weights))}>Scale all to 100%</button>}
        <button type="button" onClick={choose}>Change evaluations</button>
        <button type="button" onClick={() => change(evenWeights(weights.map(w => w.evaluation_id)))}>Make them equal</button>
      </div>
    </>}
  </>;
}

export function Methodology() {
  return <details className="how" id="methodology">
    <summary>How the match is worked out<Icon name="down" /></summary>
    <p>In each evaluation, first place is worth 100 points and last place 0, with the rest spread evenly between them. The match is the average of a model’s points, using your percentages.</p>
    <p>If an evaluation doesn’t rank a model, it’s left out of that model’s average. Those models are listed after the ones ranked everywhere.</p>
    <p>Cost is what one Intelligence Index task cost, on average. It never changes the match.</p>
  </details>;
}
