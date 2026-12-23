import OldPage from "@/components/old-page";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui/primitives";
import { WorkflowModelsCard } from "@/components/workflow-view";
import { getPersonalityDataset } from "@/lib/personality";
import { workflowModelList, workflows } from "@/lib/workflow-registry";

export const metadata = { title: "Workflows" };

export default function WorkflowsPage() {
  return <OldPage>
    <PageHeader><h1>Workflows</h1></PageHeader>
    {workflows.length === 0
      ? <Card><EmptyState title="No workflows yet" /></Card>
      : <div className="catalog workflow-catalog">
          {workflows.map(workflow => (
            <Card as="article" key={workflow.slug}>
              <h2>{workflow.title}</h2>
              <p>{workflow.summary}</p>
              <Badge className="self-start">{workflow.steps.length} {workflow.steps.length === 1 ? "step" : "steps"}</Badge>
              <LinkButton href={`/workflows/${workflow.slug}`} size="compact" className="self-start" aria-label={`Open ${workflow.title}`}>
                Open →
              </LinkButton>
            </Card>
          ))}
        </div>}
    <WorkflowModelsCard list={workflowModelList} dataset={getPersonalityDataset()} />
  </OldPage>;
}
