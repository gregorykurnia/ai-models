"use client";
import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { Page } from "@/atlas/frame";
import { focusNextTitle } from "@/atlas/page-focus";
import { sectionOf } from "@/lib/site-nav";

export default function ErrorPage({ retry }: { retry: () => void }) {
  const name = sectionOf(usePathname())?.label ?? "Model Atlas";
  const [trying, start] = useTransition();
  return <Page><div className="stage"><section aria-labelledby="h">
    <div className="head in"><h1 id="h" tabIndex={-1}>{name}</h1></div>
    <div className="none-found in">
      <p>This page didn’t load. Check your connection, then try again.</p>
      <button className="act" type="button" aria-disabled={trying} onClick={() => { if (!trying) { focusNextTitle(); start(() => retry()); } }}>Try again</button>
    </div>
  </section></div></Page>;
}
