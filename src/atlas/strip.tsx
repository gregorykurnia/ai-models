"use client";
import Link from "next/link";
import type { StripMessage } from "@/lib/comparison-edit";

/** One sentence about something that needs you, and one thing to do about it. `inSheet`: without the page's indent. */
export function Strip({ text, button, href, busy, inSheet, act }: {
  text: string; button: string; href?: string; busy?: boolean; inSheet?: boolean; act?: () => void;
}) {
  return <div className="strip" style={inSheet ? { margin: "12px 0 0", padding: "14px 16px 10px" } : undefined}><p>{text}</p>
    {href ? <Link className="link" href={href} prefetch={false}>{button}</Link>
      : <button className="link" type="button" aria-disabled={busy} onClick={() => { if (!busy) act?.(); }}>{button}</button>}
  </div>;
}

/** The region is always there, so a screen reader hears a sentence that arrives later. */
export function Strips({ strips, busy, act }: { strips: StripMessage[]; busy: string | null; act: (strip: StripMessage) => void }) {
  return <div aria-live="polite">{strips.map(strip => <Strip key={strip.key} text={strip.text}
    button={busy === strip.key ? strip.action === "share" ? "Sharing…" : "Trying again…" : strip.button} busy={!!busy}
    href={typeof strip.action === "object" ? strip.action.href : undefined} act={() => act(strip)} />)}</div>;
}
