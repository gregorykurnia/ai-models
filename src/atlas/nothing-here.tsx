import Link from "next/link";
import type { ReactNode } from "react";
import { Page } from "./frame";

export function NothingHere({ children }: { children?: ReactNode }) {
  return <Page section={null}><div className="stage"><section aria-labelledby="h"><div className="head in">
    <h1 id="h" tabIndex={-1}>There’s nothing here</h1>
    <p className="say">The link may be old, or the comparison was deleted.</p>
    <div className="acts"><Link className="go" href="/" prefetch={false}>See the rankings</Link><Link className="act" href="/saved" prefetch={false}>Saved comparisons</Link></div>
  </div>{children}</section></div></Page>;
}
