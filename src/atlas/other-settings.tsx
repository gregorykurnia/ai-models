"use client";
import Link from "next/link";
import type { RankingTarget, Settings } from "@/lib/model-data";
import { useLastRanking } from "./tab-memory";

export function OtherSettings({ settings, fallback }: { settings: Settings[]; fallback: RankingTarget }) {
  const { slug } = useLastRanking(fallback);
  const ranking = settings.find(r => r.slug === slug);
  if (!ranking) return null;
  return <table className="sets">
    <caption>Other settings in {ranking.name}</caption>
    <thead><tr><th scope="col">Setting</th><th scope="col">Rank</th><th scope="col">Cost per task</th></tr></thead>
    <tbody>{ranking.others.map(other => <tr key={other.slug}>
      <th scope="row"><Link href={`/models/${other.slug}`} prefetch={false}>{other.setting || "Standard"}</Link></th>
      <td>{other.rank}</td><td>{other.cost}</td>
    </tr>)}</tbody>
  </table>;
}
