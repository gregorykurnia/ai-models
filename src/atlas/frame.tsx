"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, type CSSProperties, type ReactNode } from "react";
import type { SiteFacts } from "@/lib/site-facts";
import { SECTIONS, sectionOf, type SectionKey } from "@/lib/site-nav";
import { CurrentSection, Dock } from "./dock";
import { useTitleFocus } from "./page-focus";

/** The counts in the footer. The layout reads them, so no page has to pass them on. */
const Facts = createContext<SiteFacts | null>(null);
export const FrameFacts = Facts.Provider;

const MORE = [
  ["/compare", "Compare models"], ["/saved", "Saved comparisons"], ["/workflows", "Models for each step of a job"],
  ["/personality", "Personality and writing style"], ["/table", "Full table and export"], ["/about/data", "How the data was collected"],
] as const;

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * What every page sits in: header, content on the red line, footer and phone bar, in that order for the Tab key. Every
 * page, waiting page and error page returns one. `dock` is the page's own bar, else the plain one with the menu.
 * `section` is worked out from the address; null marks none.
 */
export function Page({ section, dock, children }: { section?: SectionKey | null; dock?: ReactNode; children: ReactNode }) {
  const pathname = usePathname(), facts = use(Facts);
  const current = section === undefined ? sectionOf(pathname)?.key ?? null : section;
  useTitleFocus();
  return <CurrentSection value={current}>
    <div className="atlas">
      <header className="top">
        <Link className="brand" href="/" prefetch={false}>
          <svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#f4f3ef" stroke="#dddde5" strokeWidth="2" /><path d="m14 47 18-31 18 31" fill="none" stroke="#191a24" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /><path d="m23 47 9-15 9 15" fill="none" stroke="#3d4fd1" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /><circle cx="32" cy="16" r="4" fill="#3d4fd1" /></svg>
          Model Atlas
        </Link>
        <nav className="site" aria-label="Site">{SECTIONS.filter(({ key }) => key !== "table").map(({ key, label, href }) =>
          <Link key={key} href={href} prefetch={false} aria-current={key === current ? "page" : undefined}>{label}</Link>)}</nav>
      </header>
      <main id="main">{children}</main>
    </div>
    <footer className="foot"><div className="in">
      <ul>{MORE.map(([href, name]) => <li key={href}><Link href={href} prefetch={false}>{name}</Link></li>)}</ul>
      <p>{facts && `${facts.models.toLocaleString("en-US")} models from ${facts.companies} companies. Rankings captured from Artificial Analysis on ${day(facts.captured)}. `}In a ranking, cost is what one task in that evaluation cost to run, on average. Anywhere else, it’s one Intelligence Index task unless another is named.</p>
    </div></footer>
    {dock ?? <Dock />}
  </CurrentSection>;
}

/** Grey rows on the line, while a page or a list loads. */
export function Ghost() {
  return <ol className="ghost" aria-hidden="true">{[0, .2, .24, .3, .42, .5, .55, .62].map(g => <li key={g} style={{ "--g": g } as CSSProperties} />)}</ol>;
}
