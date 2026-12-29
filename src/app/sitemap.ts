import type { MetadataRoute } from "next";
import { getEvaluations } from "@/lib/data";
import { siteUrl } from "@/lib/llms-text";

export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const paths = ["/", "/table", "/compare", "/llms.txt", "/llms-full.txt", "/personality", "/picks", "/about/data",
    ...(await getEvaluations()).flatMap(e => [`/leaderboards/${e.slug}`, `/llms/leaderboards/${e.slug}`])];
  return paths.map(path => ({ url: `${base}${path}` }));
}
