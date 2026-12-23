import { notFound } from "next/navigation";
import { WorkflowPage } from "@/atlas/workflow";
import { getMasterDataset } from "@/lib/data";
import { getPersonalityDataset } from "@/lib/personality";
import { workflowData } from "@/lib/workflow-data";
import { workflowModelList, workflows } from "@/lib/workflow-registry";
import { BENCHMARK_BAR } from "@/lib/workflows";

type Props = { params: Promise<{ slug: string }> };

export const revalidate = 300;
// Workflows come with the code, so the build knows every address.
export const dynamicParams = false;

export function generateStaticParams() {
  return workflows.map(({ slug }) => ({ slug }));
}

const find = async (params: Props["params"]) => {
  const { slug } = await params;
  return workflows.find(workflow => workflow.slug === slug) ?? notFound();
};

export async function generateMetadata({ params }: Props) {
  return { title: (await find(params)).title };
}

export default async function Page({ params }: Props) {
  const workflow = await find(params);
  return <WorkflowPage workflow={workflowData(workflow, await getMasterDataset(), getPersonalityDataset(), workflowModelList)} bar={BENCHMARK_BAR * 100} />;
}
