import { TablePage } from "@/atlas/table-page";
import { getEvaluations } from "@/lib/data";
import { getPersonalityDataset } from "@/lib/personality";

export const revalidate = 300;
export const metadata = { title: "Full table" };

export async function generateStaticParams() {
  return [{ view: "personality" }, ...(await getEvaluations()).map(e => ({ view: e.slug })),
    ...getPersonalityDataset().indexes.flatMap(s => s.traits.map(t => ({ view: t.key })))];
}

export default async function Page({ params }: { params: Promise<{ view: string }> }) {
  return <TablePage view={(await params).view} />;
}
