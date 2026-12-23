import Link from "next/link";
import { label, listed, nice, type Choice, type ModelChoice } from "@/lib/compare";
import type { SuitabilityResult } from "@/lib/suitability";
import { Icon } from "./icons";
import { Sheet, type SheetState } from "./sheet";

export function MatchWhy({ sheet, row, model, choices, picked, choose }: {
  sheet: SheetState; row?: SuitabilityResult; model?: ModelChoice; choices: Choice[]; picked: boolean; choose: () => void;
}) {
  const evaluation = (id: string) => choices.find(e => e.id === id)!;
  const missed = row?.breakdown.filter(b => b.source_rank === null && b.weight > 0).map(b => evaluation(b.evaluation_id).name) ?? [];
  return <Sheet sheet={sheet} title={model && label(model)}>
    {row && model && <>
      <p className="lead-in">{row.score === null
        ? row.ranked_evaluations ? "It’s ranked only in evaluations with no weight." : "It isn’t ranked in any of these evaluations."
        : `Match ${row.score.toFixed(1)} out of 100. Its average rank, weighted the same way, is ${row.weighted_average_rank!.toFixed(1)}.`}
        {!!missed.length && row.score !== null && ` ${listed(missed)} ${missed.length === 1 ? "doesn’t" : "don’t"} rank it, so the others count for more.`}</p>
      <table className="sets" style={{ marginTop: 0 }}>
        <thead><tr><th scope="col">Evaluation</th><th scope="col">Rank</th><th scope="col">Weight</th><th scope="col">Points</th></tr></thead>
        <tbody>{row.breakdown.map(b => {
          const e = evaluation(b.evaluation_id);
          return <tr key={e.id}><th scope="row">{e.href ? <Link href={e.href} prefetch={false}>{e.name}</Link> : e.name}</th>
            <td>{b.source_rank === null ? "–" : `${b.source_rank} of ${b.cohort_size}`}</td>
            <td>{nice(b.weight)}%</td><td>{b.contribution?.toFixed(1) ?? "–"}</td></tr>;
        })}</tbody>
        {row.score !== null && <tfoot><tr><th scope="row">Match</th><td /><td /><td>{row.score.toFixed(1)}</td></tr></tfoot>}
      </table>
      <div className="acts">
        {picked ? <span className="act"><Icon name="tick" />Your pick</span> :
          <button className="act" type="button" onClick={() => { choose(); sheet.close(); }}>
            <Icon name="tick" />Make it your pick</button>}
        {model.slug && <Link className="act" href={`/models/${model.slug}`} prefetch={false}>See all its ranks</Link>}
      </div>
    </>}
  </Sheet>;
}
