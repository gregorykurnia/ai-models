import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RankingPage } from "@/atlas/ranking-page";
import { getEvaluations } from "@/lib/data";
import { siteUrl } from "@/lib/llms-text";
import { masterEvaluationLabel } from "@/lib/master";
import { rankingHref } from "@/lib/ranking-data";

type Props = { params: Promise<{ evaluationSlug: string }> };

export const revalidate = 300;

export async function generateStaticParams() {
  return (await getEvaluations()).map(({ slug }) => ({ evaluationSlug: slug }));
}

// Says "not found" here too, or the browser puts the site's name over the not-found page's title.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { evaluationSlug } = await params;
  const evaluation = (await getEvaluations()).find(({ slug }) => slug === evaluationSlug) ?? notFound();
  return {
    title: masterEvaluationLabel(evaluation),
    // The Intelligence Index is the home page as well. `types` is said again: this replaces the layout's `alternates`.
    alternates: { canonical: `${siteUrl()}${rankingHref(evaluationSlug)}`, types: { "text/markdown": "/llms-full.txt" } },
  };
}

export default async function Page({ params }: Props) {
  return <RankingPage slug={(await params).evaluationSlug} />;
}
