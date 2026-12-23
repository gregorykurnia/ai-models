"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

let landedOn: string | undefined, moved = false;

/** Call before replacing the page's content without a new address, such as "Try again". */
export function focusNextTitle() { moved = true; }

/**
 * Puts the focus on the page's title after a page change, so a keyboard or screen reader starts there. The first page of
 * a visit is left alone. A waiting page and the page that replaces it each do it, because the focus goes with the old title.
 */
export function useTitleFocus() {
  const pathname = usePathname();
  useEffect(() => {
    landedOn ??= pathname;
    if (pathname !== landedOn) moved = true;
    if (!moved) return;
    const title = document.querySelector<HTMLElement>("#h, main h1");
    if (!title) return;
    if (!title.hasAttribute("tabindex")) title.tabIndex = -1;
    title.focus({ preventScroll: true });
  }, [pathname]);
}
