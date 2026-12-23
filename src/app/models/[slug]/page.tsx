import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { cache } from "react";
import ErrorPage from "@/app/error";
import { ModelPage } from "@/atlas/model-page";
import { getMasterDataset } from "@/lib/data";
import { modelData } from "@/lib/model-data";
import { getPersonalityDataset } from "@/lib/personality";

type Props = { params: Promise<{ slug: string }> };

export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

const profile = cache(async (slug: string) => {
  // A failed on-demand static render would otherwise return Next's bare 500.
  const source = await getMasterDataset().catch(error => {
    console.error("Could not read the model catalogue", error);
    return null;
  });
  if (!source) return null;
  return modelData(slug, source, getPersonalityDataset()) ?? notFound();
});

export async function generateMetadata({ params }: Props) {
  const data = await profile((await params).slug);
  if (!data) return { title: "Rankings" };
  const { model } = data;
  return { title: [model.name, model.setting].filter(Boolean).join(" ") };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const data = await profile(slug);
  if (data) return <ModelPage data={data} />;
  async function retry() {
    "use server";
    revalidatePath(`/models/${encodeURIComponent(slug)}`);
  }
  return <ErrorPage retry={retry} />;
}
