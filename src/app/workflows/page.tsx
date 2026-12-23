import { WorkflowsPage } from "@/atlas/workflow";
import { getPersonalityDataset } from "@/lib/personality";
import { yourModels } from "@/lib/workflow-data";
import { workflowModelList, workflows } from "@/lib/workflow-registry";

export const revalidate = 300;

export const metadata = { title: "Workflows" };

export default function Page() {
  return <WorkflowsPage workflows={workflows.map(({ slug, title, summary, updated, steps }) => ({ slug, title, summary, updated, steps: steps.length }))}
    mine={yourModels(workflowModelList, getPersonalityDataset())} />;
}
