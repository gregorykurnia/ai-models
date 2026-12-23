import OldPage from "@/components/old-page";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Ghost } from "@/atlas/frame";
import { getEvaluationDataset, getEvaluations } from "@/lib/data";
import type { Evaluation } from "@/lib/contract";
import Leaderboard from "@/components/leaderboard";
import { PageHeader } from "@/components/ui/primitives";
import { intelligenceIndexCostsForEntries,intelligenceIndexCostCaptureLabel } from "@/lib/intelligence-index-costs";
import { evaluationTimePerTaskLabel,modelSpeedsForEntries,modelSpeedCaptureLabel } from "@/lib/model-speed";
import { terminalBenchEvaluationId } from "@/lib/evaluation-display";

function ComponentIndexNav({ active, evaluations }: { active: Evaluation; evaluations: Evaluation[] }) {
  const related = evaluations.filter(evaluation => evaluation.metric_group === active.metric_group);
  if (related.length < 2) return null;
  return <section className="metric-group panel" aria-label="AA-Briefcase component indexes">
    <div className="metric-group-copy">
      <div className="eyebrow">AA-Briefcase component indexes</div>
      <p>The source places Analytical Quality and Presentation in one tab with separate graph indicators. Open each complete ranking below.</p>
    </div>
    <nav className="metric-group-links" aria-label="Choose a component index">
      {related.map(evaluation => <Link
        className="metric-group-link"
        href={`/leaderboards/${evaluation.slug}`}
        key={evaluation.id}
        aria-current={evaluation.id === active.id ? "page" : undefined}
      >
        <span
          className={`metric-indicator metric-indicator--${evaluation.metric_indicator}`}
          style={{ backgroundColor: evaluation.metric_color }}
          aria-hidden="true"
        />
        <span><strong>{evaluation.metric_label}</strong><small>{evaluation.source_tab}</small></span>
      </Link>)}
    </nav>
  </section>;
}

export const revalidate = 300;

export async function generateStaticParams() {
  return (await getEvaluations()).map(({ slug }) => ({ evaluationSlug: slug }));
}

// Says "not found" here too, or the browser puts the site's name over the not-found page's title.
export async function generateMetadata({ params }: { params: Promise<{ evaluationSlug: string }> }) {
  const { evaluationSlug } = await params;
  return { title: (await getEvaluations()).find(({ slug }) => slug === evaluationSlug)?.display_name ?? notFound() };
}

export default async function Page({ params }: { params: Promise<{ evaluationSlug: string }> }) {
  const { evaluationSlug } = await params;
  const dataset = await getEvaluationDataset(evaluationSlug);
  if (!dataset) notFound();
  const {evaluations,evaluation,entries} = dataset;
  const benchmarkCost = evaluation.id === terminalBenchEvaluationId;
  const taskCosts = benchmarkCost ? {} : intelligenceIndexCostsForEntries(entries);
  const speeds = modelSpeedsForEntries(entries);
  const capturedDate = new Date(`${evaluation.captured_at}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });

  return <OldPage>
    <PageHeader className="evaluation-page-header">
    <div className="breadcrumb"><Link href="/">Evaluations</Link> / {evaluation.display_name}</div>
    <h1>{evaluation.display_name}</h1>
    <p>As of {capturedDate} · {evaluation.row_count.toLocaleString()} ranked rows · {evaluation.source_url
      ? <a href={evaluation.source_url} target="_blank" rel="noreferrer">Original source ↗</a>
      : "Source: supplied workbook"}</p>
    <p>Artificial Analysis (AA) timings · {modelSpeedCaptureLabel}</p>
    </PageHeader>
    <Suspense fallback={<Ghost />}>
      <Leaderboard entries={entries} evaluation={evaluation} taskCosts={taskCosts} speeds={speeds} costCapturedLabel={benchmarkCost ? capturedDate : intelligenceIndexCostCaptureLabel} />
    </Suspense>
    {evaluation.metric_group && <ComponentIndexNav active={evaluation} evaluations={evaluations} />}
    <details className="evaluation-notes panel">
      <summary>Sources and timing notes</summary>
      <div className="evaluation-notes__body">
        <strong>{evaluation.source_title}</strong>
        {benchmarkCost
          ? <p>Cost per task uses the Artificial Analysis Terminal-Bench 4.1 chart captured {capturedDate}.</p>
          : <p>Cost per Intelligence Index task uses Artificial Analysis profile values captured {intelligenceIndexCostCaptureLabel}, weighted across the Index evaluations.</p>}
        <p>{evaluationTimePerTaskLabel(evaluation.id)} (minutes) and First Answer (seconds to the first answer token on the creator’s API) use Artificial Analysis values captured {modelSpeedCaptureLabel}. Dashes mean missing values and sort last.</p>
        {evaluation.notes && <p>{evaluation.notes}</p>}
      </div>
    </details>
  </OldPage>;
}
