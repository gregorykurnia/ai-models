"use client";
import { usePathname } from "next/navigation";
import { Ghost, Page } from "./frame";
import { sectionOf } from "@/lib/site-nav";

/**
 * The whole page while its content is on its way, for a segment's `loading.tsx`. Never at the top of `app/`, nor over
 * pages that look their address up in the data (`leaderboards`, `models`, `table`): Next.js would start answering before
 * the page can say "not found", and an unknown address would get status 200.
 * Nor over a page that has to be readable without scripts: they swap the waiting page for the real one.
 */
export default function Waiting() {
  const name = sectionOf(usePathname())?.label ?? "Model Atlas";
  return <Page><div className="stage"><section aria-labelledby="h">
    <div className="head in"><h1 id="h" tabIndex={-1}>{name}</h1><p className="say">Loading…</p></div>
    <div style={{ height: 28 }} />
    <Ghost />
  </section></div></Page>;
}
