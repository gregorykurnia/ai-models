"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { RankingTarget } from "@/lib/model-data";
import { Dock, Tap } from "./dock";
import { Icon } from "./icons";
import { useLastList, useLastRanking } from "./tab-memory";

export function BackLink({ fallback, dock }: { fallback: RankingTarget; dock?: boolean }) {
  const { href, name, search } = useLastList(fallback), ranking = useLastRanking(fallback);
  const router = useRouter();
  if (dock) return <Dock small="Back to" name={name} back={href}>
    <Tap icon="find" onClick={() => router.push((search === false ? ranking.href : href) + "#find")}>Search</Tap>
  </Dock>;
  return <Link className="back" href={href} prefetch={false}><Icon name="back" />{name}</Link>;
}
