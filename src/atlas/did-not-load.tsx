"use client";
import { useTransition } from "react";
import type { Section } from "@/lib/site-nav";
import { Page } from "./frame";
import { focusNextTitle } from "./page-focus";

/** In place of a page that failed. `section` names it and is marked in the menu. */
export function DidNotLoad({ section, retry }: { section: Section | null; retry: () => void }) {
  const [trying, start] = useTransition();
  return <Page section={section?.key ?? null}><div className="stage"><section aria-labelledby="h">
    <div className="head in"><h1 id="h" tabIndex={-1}>{section?.label ?? "Model Atlas"}</h1></div>
    <div className="none-found in">
      <p>This page didn’t load. Check your connection, then try again.</p>
      <button className="act" type="button" aria-disabled={trying} onClick={() => { if (!trying) { focusNextTitle(); start(() => retry()); } }}>Try again</button>
    </div>
  </section></div></Page>;
}
