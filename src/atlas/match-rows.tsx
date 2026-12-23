import { Fragment, type MouseEvent } from "react";
import { costOf, label, plural, type ModelChoice } from "@/lib/compare";
import { formatCost } from "@/lib/score-format";
import type { SuitabilityResult } from "@/lib/suitability";
import { Row, RowNote } from "./row";
import { Star } from "./star";

type Matches = { all: SuitabilityResult[]; models: Map<string, ModelChoice>; pick: string | null };
const gap = (a: SuitabilityResult, b: SuitabilityResult) => (Number(a.score!.toFixed(1)) - Number(b.score!.toFixed(1))).toFixed(1);

export function matchSummary({ all, models, pick }: Matches) {
  if (!all.length) return "Every percentage is 0, so there’s nothing to rank by. Give at least one of them some weight.";
  const [best, next] = all.filter(r => r.complete_coverage);
  if (!best) return "None of these models is ranked in every evaluation you chose.";
  const name = (r: SuitabilityResult) => label(models.get(r.model_id)!);
  const mine = all.find(r => r.model_id === pick);
  if (mine && mine !== best) {
    const a = costOf(best), b = costOf(mine);
    const cheaper = a !== null && b !== null && b < a && formatCost(a) !== formatCost(b) ? ` and costs ${formatCost(b)} a task instead of ${formatCost(a)}` : "";
    const detail = mine.complete_coverage ? `${gap(best, mine) === "0.0" ? "level with it" : `${gap(best, mine)} behind`}${cheaper}` :
      `ranked in only ${mine.ranked_evaluations} of the ${plural(mine.selected_evaluations, "evaluation")}`;
    return `${name(best)} fits best. Your pick, ${name(mine)}, is ${detail}. A match is out of 100.`;
  }
  const ahead = !next ? "" : gap(best, next) === "0.0" ? `, level with ${name(next)}` : `, ${gap(best, next)} ahead of ${name(next)}`;
  return `${name(best)} fits best${ahead}. A match of 100 means first place in every evaluation that counts.`;
}

export function MatchRows({ all, models, pick, rows, flat, stars, why }: Matches & {
  rows: SuitabilityResult[]; flat: boolean; stars: ReadonlySet<string>; why: (event: MouseEvent<HTMLButtonElement>, id: string) => void;
}) {
  const places = new Map(all.map((r, i) => [r, i + 1]));
  const best = all[0], top = best?.score ?? 0, whole = all.filter(r => r.complete_coverage);
  const span = whole.length ? top - whole[Math.min(24, whole.length - 1)].score! || 1 : 1;
  const partial = rows.filter(r => !r.complete_coverage), bare = rows.filter(r => costOf(r) === null);
  let noted = false;
  return <ol className={flat ? "rows flat" : "rows"}>{rows.map(r => {
    const id = r.model_id, model = models.get(id)!;
    const distance = flat ? 0 : Math.max(0, (top - (r.score ?? 0)) / span);
    const explainGap = !noted && r.complete_coverage && distance > 1;
    if (explainGap) noted = true;
    return <Fragment key={id}>
      {!flat && r === partial[0] && <RowNote plain>{partial.length === 1 ? "This model has" : `These ${partial.length} models have`} missing ranks (open ring) and no overall place (dash). Matches use only the available ranks.</RowNote>}
      {explainGap && <RowNote>From here on, the number shows how far behind the best match each model is.</RowNote>}
      {flat && r === bare[0] && <RowNote plain>{bare.length === 1 ? "This model has no published cost." : `These ${bare.length} models have no published cost.`}</RowNote>}
      <Row model={model} onOpen={event => why(event, id)} place={r.complete_coverage ? places.get(r) : "–"}
        first={r === best && r.complete_coverage && !flat} distance={distance} partial={!r.complete_coverage}
        behind={r.complete_coverage ? gap(best, r) : undefined} tag={id === pick ? "Your pick" : undefined}
        far={r.complete_coverage ? undefined : `Ranked in ${r.ranked_evaluations} of ${r.selected_evaluations}`}
        score={r.score?.toFixed(1) ?? "–"} cost={formatCost(costOf(r))}>
        <Star model={model} on={stars.has(model.key)} />
      </Row>
    </Fragment>;
  })}</ol>;
}
