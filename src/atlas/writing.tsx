"use client";
import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import type { ModelData } from "@/lib/model-data";
import { personalityHref } from "@/lib/personality-ranking";

export function Writing({ voice }: { voice: NonNullable<ModelData["voice"]> }) {
  const [open, setOpen] = useState(false);
  function toggle() {
    // Rows are inserted above the focused button. Keep the reader on the same part of the page.
    const top = window.scrollY;
    flushSync(() => setOpen(!open));
    window.scrollTo(0, top);
  }
  return <div className="writes">
    <div className="in"><h2 className="sub">How it writes · Percentiles</h2>
      <p className="order">Higher numbers mean more of each trait among {voice.models} models. Dots closer to the line mean more, except for Slop.</p>
    </div>
    <ol id="writing">{voice.lines.map(({ key, label, value, low, about, deep }) => {
      if (deep && !open) return null;
      const distance = Math.min(1, Math.max(.04, (low ? value : 100 - value) / 100));
      return <li key={key} className={deep ? "row deep" : "row"} style={{ "--g": distance.toFixed(4) } as CSSProperties}>
        <span className="n">{Math.round(value)}</span>
        <span className="way"><i /><span className="who">
          <b><Link href={personalityHref(key)} prefetch={false}>{label}</Link></b>
          {about && <span className="co">{about}</span>}
        </span></span>
        <span className="v" />
      </li>;
    })}</ol>
    <div className="in rest"><button className="link soft" type="button" aria-expanded={open} aria-controls="writing" onClick={toggle}>
      {open ? "Hide the traits" : `Show all ${voice.traits} traits`}
    </button></div>
  </div>;
}
