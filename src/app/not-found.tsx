import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/atlas/frame";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return <Page section={null}><div className="stage"><section aria-labelledby="h"><div className="head in">
    <h1 id="h" tabIndex={-1}>There’s nothing here</h1>
    <p className="say">The link may be old, or the comparison was deleted.</p>
    <div className="acts"><Link className="go" href="/" prefetch={false}>See the rankings</Link><Link className="act" href="/saved" prefetch={false}>Saved comparisons</Link></div>
  </div></section></div></Page>;
}
