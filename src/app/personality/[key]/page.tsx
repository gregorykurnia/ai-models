import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PersonalityPage } from "@/atlas/personality-page";
import { siteUrl } from "@/lib/llms-text";
import { getPersonalityDataset } from "@/lib/personality";
import { voiceKeys, voiceLinks } from "@/lib/personality-data";
import { personalityHref } from "@/lib/personality-ranking";

type Props = { params: Promise<{ key: string }> };

export const revalidate = 300;
// The styles and traits come with the code, so the build knows every address.
export const dynamicParams = false;

export function generateStaticParams() {
  return voiceKeys(getPersonalityDataset()).map(key => ({ key }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  const voice = voiceLinks(getPersonalityDataset()).flatMap(style => [style, ...style.traits]).find(each => each.key === key) ?? notFound();
  return {
    title: voice.label,
    // Expressiveness is the section's first page as well. `types` is said again: this replaces the layout's `alternates`.
    alternates: { canonical: `${siteUrl()}${personalityHref(key)}`, types: { "text/markdown": "/llms-full.txt" } },
  };
}

export default async function Page({ params }: Props) {
  return <PersonalityPage voice={(await params).key} />;
}
