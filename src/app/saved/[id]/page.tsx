import { notFound } from "next/navigation";
import { SavedComparisonPage } from "@/atlas/comparison-page";
import { getChoices } from "@/lib/compare-choices";
import { isSavedId } from "@/lib/saved-id";

export const revalidate = 300;
export const metadata = { title: "Saved comparison" };

export async function generateStaticParams() {
  return [];
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isSavedId(id)) notFound();
  return <SavedComparisonPage key={id} id={id} choices={await getChoices()} />;
}
