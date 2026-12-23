"use client";
import Link from "next/link";
import type { ReactNode } from "react";

export type SideLink = { href: string; name: string; extra?: string | number; current?: boolean };

/** One group of links. The same list stands beside the page from 1120 px and in a sheet below that. */
export function LinkList({ title, links }: { title?: string; links: readonly SideLink[] }) {
  return <>{title && <h3>{title}</h3>}<ul>{links.map(({ href, name, extra, current }) =>
    <li key={href}><Link href={href} prefetch={false} aria-current={current ? "page" : undefined}>{name}{extra !== undefined && <span>{extra}</span>}</Link></li>)}</ul></>;
}

export function Side({ title, unit, children }: { title: string; unit?: string; children: ReactNode }) {
  return <nav className="side" aria-label={title}><div className="list"><h2 className="sub">{title} {unit && <small>{unit}</small>}</h2>{children}</div></nav>;
}
