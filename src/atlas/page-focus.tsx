"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

let landedOn: string | null | undefined, moved = false;

/** Call before replacing the page's content without a new address, such as "Try again". */
export function focusNextTitle() { moved = true; }

/**
 * Puts the focus on the page's title after a page change, so a keyboard or screen reader starts there. The first page of
 * a visit is left alone. At an address of a section it is that section's heading. A waiting page and the page that replaces it each do it, because the focus goes with the old title.
 */
export function useTitleFocus() {
  const pathname = usePathname();
  useEffect(() => {
    landedOn ??= pathname;
    if (pathname !== landedOn) moved = true;
    if (!moved) return;
    // An address that ends in a section, such as a task in Picks, starts there. Going back, the browser may already have
    // returned to the exact place, so only a section out of sight is scrolled to.
    const section = location.hash ? document.getElementById(location.hash.slice(1)) : null, heading = section?.querySelector<HTMLElement>(":is(h2, h3)[tabindex]");
    if (section && heading) {
      const { top, bottom } = section.getBoundingClientRect();
      if (bottom <= 0 || top >= innerHeight) section.scrollIntoView({ block: "start" });
      heading.focus({ preventScroll: true });
      // Going back to such an address, the browser looks for the section itself and drops the focus while it does.
      const frame = requestAnimationFrame(() => { if (document.activeElement === document.body) heading.focus({ preventScroll: true }); });
      return () => cancelAnimationFrame(frame);
    }
    const title = document.querySelector<HTMLElement>("#h, main h1");
    if (!title) return;
    if (!title.hasAttribute("tabindex")) title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }, [pathname]);
}
