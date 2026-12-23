"use client";
import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { useMore } from "./more";

export type SideLink = { href: string; name: string; extra?: string | number; current?: boolean };

/** One line of a list. `extra`: the small count at its end. */
export function ListLink({ href, name, extra, current }: SideLink) {
  return <li><Link href={href} prefetch={false} aria-current={current ? "page" : undefined}>{name}{extra !== undefined && <span>{extra}</span>}</Link></li>;
}

/** One group of links. The same list stands beside the page from 1120 px and in a sheet below that. */
export function LinkList({ title, links }: { title?: string; links: readonly SideLink[] }) {
  return <>{title && <h3>{title}</h3>}<ul>{links.map(link => <ListLink key={link.href} {...link} />)}</ul></>;
}

export function Side({ title, unit, id, children }: { title: string; unit?: string; id?: string; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), end = useRef<HTMLSpanElement>(null);
  useMore(box, end);
  return <nav className="side" id={id} aria-label={title} ref={box}><div className="list"><h2 className="sub">{title} {unit && <small>{unit}</small>}</h2>{children}</div><span className="end" ref={end} aria-hidden="true" /></nav>;
}
