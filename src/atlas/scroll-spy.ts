"use client";
import { useEffect, useState, type MouseEvent } from "react";

/** Which of a page's sections is being read. */
function reading(ids: readonly string[]) {
  const end = document.documentElement.scrollHeight - innerHeight, left = Math.max(end - scrollY, 0), last = Math.min(end, innerHeight * .6);
  // A section counts once it is in the upper part of the window. Near the end of the page that part grows to the whole
  // window, or the last sections, which can't scroll up that far, would never count.
  const line = innerHeight * (.4 + (last > 0 ? .6 * Math.max(0, 1 - left / last) : 0));
  let now = ids[0];
  for (const id of ids) {
    const section = document.getElementById(id);
    if (!section) continue;
    const { top } = section.getBoundingClientRect();
    // Exactly where its link lands: it's the one that was asked for, even when it's so short that the next is in view too.
    if (location.hash === `#${id}` && Math.abs(Math.min(top - parseFloat(getComputedStyle(section).scrollMarginTop), left)) <= 2) return id;
    if (top < line) now = id;
  }
  return now;
}

/** Marks the section being read in a list of links to them. `link(id)` gives the props of an `<a>` to one. Without scripts they are plain links. */
export function useScrollSpy(ids: readonly string[]) {
  const [now, setNow] = useState(ids[0]), all = ids.join(" ");
  useEffect(() => {
    let frame = 0;
    const look = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setNow(reading(all.split(" ")))); };
    look();
    addEventListener("scroll", look, { passive: true });
    addEventListener("resize", look);
    return () => { cancelAnimationFrame(frame); removeEventListener("scroll", look); removeEventListener("resize", look); };
  }, [all]);

  // A list beside the page that is longer than the window follows along.
  useEffect(() => {
    const mark = document.querySelector(".side [aria-current]"), side = mark?.closest(".side");
    if (!mark || !side || side.scrollHeight <= side.clientHeight) return;
    const one = mark.getBoundingClientRect(), whole = side.getBoundingClientRect();
    if (one.bottom > whole.bottom - 56 || one.top < whole.top + 40) side.scrollTop += one.top - whole.top - whole.height / 2;
  }, [now]);

  return (id: string) => ({
    href: `#${id}`,
    "aria-current": id === now ? "true" as const : undefined,
    onClick(event: MouseEvent) {
      const section = document.getElementById(id);
      if (!section || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      // The sheet first: closing it gives the focus back to its button, and the focus belongs on the section.
      for (const sheet of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) sheet.close();
      if (location.hash !== `#${id}`) history.pushState(null, "", `#${id}`);
      section.scrollIntoView({ block: "start" });
      section.querySelector<HTMLElement>(":is(h2, h3)[tabindex]")?.focus({ preventScroll: true });
      setNow(id);
    },
  });
}
