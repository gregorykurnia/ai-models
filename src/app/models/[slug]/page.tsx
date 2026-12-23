import { notFound } from "next/navigation";
import { cache } from "react";
import { ModelPage } from "@/atlas/model-page";
import { getMasterDataset } from "@/lib/data";
import { modelData } from "@/lib/model-data";
import { getPersonalityDataset } from "@/lib/personality";

type Props = { params: Promise<{ slug: string }> };

export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

// A failed read throws, so a refresh keeps the page it already has. A first visit then gets global-error.tsx.
const profile = cache(async (slug: string) => modelData(slug, await getMasterDataset(), getPersonalityDataset()) ?? notFound());

export async function generateMetadata({ params }: Props) {
  const { model } = await profile((await params).slug);
  return { title: [model.name, model.setting].filter(Boolean).join(" ") };
}

export default async function Page({ params }: Props) {
  return <ModelPage data={await profile((await params).slug)} />;
}
