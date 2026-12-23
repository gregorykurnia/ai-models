import { useEffect, type RefObject } from "react";

/** Until `end`, the last thing in a list that scrolls inside `box`, is in view, a small arrow at the bottom says there is more (`.more` in atlas.css). */
export function useMore(box: RefObject<HTMLElement | null>, end: RefObject<HTMLElement | null>, on = true) {
  useEffect(() => {
    const root = box.current;
    if (!on || !root || !end.current) return;
    const watch = new IntersectionObserver(entries => root.classList.toggle("more", !entries.at(-1)!.isIntersecting), { root, rootMargin: "0px 0px -24px 0px" });
    watch.observe(end.current);
    return () => { watch.disconnect(); root.classList.remove("more"); };
  }, [box, end, on]);
}
