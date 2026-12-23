"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, useLayoutEffect, useRef, type MouseEventHandler, type ReactNode } from "react";
import { SECTIONS, type SectionKey } from "@/lib/site-nav";
import { Icon, type IconName } from "./icons";
import { Sheet, useSheet } from "./sheet";

/** The section the page around it belongs to, for the red mark in the menu. */
export const CurrentSection = createContext<SectionKey | null>(null);

/** One of the small controls between the dark button and Menu. `live`: it is changing what the page shows. */
export function Tap({ icon, live, onClick, children }: { icon: IconName; live?: boolean; onClick: MouseEventHandler<HTMLButtonElement>; children: ReactNode }) {
  return <button className={live ? "tap live" : "tap"} type="button" onClick={onClick}><Icon name={icon} />{children}</button>;
}

/** The page whose menu was open when its bar went. A waiting page has a bar of its own, so the real page's bar opens the menu again. */
let leftOpen: string | null = null;

/**
 * The bar at the bottom until the side list appears at 1120 px. The dark button is the page's main choice: `onPick` opens
 * it, `back` makes it a link back instead, and with neither it opens the menu. `children` are the page's own `Tap`s.
 */
export function Dock({ small = "Go to", name = "Menu", onPick, back, children }: {
  small?: string; name?: string; onPick?: MouseEventHandler<HTMLButtonElement>; back?: string; children?: ReactNode;
}) {
  const menu = useSheet(), current = use(CurrentSection), button = useRef<HTMLButtonElement>(null), pathname = usePathname();
  useLayoutEffect(() => {
    const dialog = menu.ref.current;
    // Before the browser paints, but not inside the effect: opening renders the content at once.
    if (leftOpen === pathname) queueMicrotask(() => menu.open({ currentTarget: button.current }));
    leftOpen = null;
    return () => { leftOpen = dialog?.open ? pathname : null; };
  }, [pathname]);
  const words = <><small>{small}</small><b>{name}</b></>;
  return <>
    <nav className="dock" aria-label="Controls">
      {back !== undefined
        ? <Link className="pick bk" href={back} prefetch={false}>{words}<Icon name="back" /></Link>
        : <button className="pick" type="button" aria-haspopup="dialog" onClick={onPick ?? menu.open}>{words}<Icon name="up" /></button>}
      {children}
      <button ref={button} className="tap" type="button" aria-haspopup="dialog" onClick={menu.open}><Icon name="menu" />Menu</button>
    </nav>
    {/* Outside the bar: from 1120 px that is hidden, and an open sheet inside it would lock the page unseen. */}
    <Sheet sheet={menu} title="Model Atlas">
      <div className="list"><ul>{SECTIONS.map(({ key, label, href }) =>
        <li key={key}><Link href={href} prefetch={false} aria-current={key === current ? "page" : undefined}>{label}</Link></li>)}</ul></div>
    </Sheet>
  </>;
}
