import { WorkflowPage } from "@/atlas/workflow";
import { getMasterDataset } from "@/lib/data";
import { getPersonalityDataset } from "@/lib/personality";
import { workflowData } from "@/lib/workflow-data";
import { workflows } from "@/lib/workflow-registry";

/** The sales proposal for someone who uses only Upstage, before anything is ranked in GDP.pdf: steps with no pick, with one model, and an evaluation without ranks. Only with SITE_FIXTURES=1. */
export default async function Page() {
  const { evaluations, rows } = await getMasterDataset();
  const without = rows.map(row => ({ ...row, cells: Object.fromEntries(Object.entries(row.cells).filter(([id]) => id !== "gdp-pdf")) }));
  const workflow = workflows.find(({ slug }) => slug === "sales-proposal")!;
  return <WorkflowPage bar={25} workflow={workflowData(workflow, { evaluations, rows: without }, getPersonalityDataset(), { updated: "2026-12-22", providers: ["Upstage"], models: [] })} />;
}
