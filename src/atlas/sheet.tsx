"use client";
import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";

type From = { currentTarget: EventTarget | null };
export type SheetState = { ref: RefObject<HTMLDialogElement | null>; isOpen: boolean; open: (event?: From) => void; close: () => void; sync: () => void };

/** The button behind each open sheet. Safari doesn't focus a clicked button, so the browser can't always find its way back. */
const openers = new WeakMap<HTMLDialogElement, HTMLElement>();

/** `open` can be a button's onClick. It closes any other sheet first: there is never one on top of another. */
export function useSheet(): SheetState {
  const ref = useRef<HTMLDialogElement>(null);
  const [isOpen, setOpen] = useState(false);
  return {
    ref, isOpen,
    open(event) {
      const dialog = ref.current;
      if (!dialog || dialog.open) return;
      const from = event?.currentTarget ?? document.activeElement;
      const under = from instanceof HTMLElement ? from.closest("dialog") : null;
      const opener = under ? openers.get(under) : from;
      for (const other of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) other.close();
      flushSync(() => setOpen(true)); // the content has to be there when the browser looks for something to focus
      dialog.showModal();
      dialog.scrollTop = 0;
      if (opener instanceof HTMLElement) openers.set(dialog, opener);
    },
    close() { ref.current?.close(); },
    // The browser reports a closed dialog a moment later, when it may be open again: ask the dialog itself.
    sync() {
      const dialog = ref.current;
      if (!dialog) return;
      setOpen(dialog.open);
      if (dialog.open || document.querySelector("dialog[open]")) return;
      if (!document.activeElement || document.activeElement === document.body) openers.get(dialog)?.focus({ preventScroll: true });
    },
  };
}

/**
 * From the bottom on a phone, in the middle from 720 px. Closes on Escape, its button, a click outside and a followed
 * link. Its content exists only while it is open. `done` names the button.
 */
export function Sheet({ sheet, title, done = "Close", children }: { sheet: SheetState; title: ReactNode; done?: string; children: ReactNode }) {
  const id = useId(), pressedOutside = useRef(false), end = useRef<HTMLSpanElement>(null);
  const { ref, isOpen } = sheet;
  // Until the end is in view, a small arrow at the bottom says there is more (`.more` in atlas.css).
  useEffect(() => {
    const dialog = ref.current;
    if (!isOpen || !dialog || !end.current) return;
    const watch = new IntersectionObserver(entries => dialog.classList.toggle("more", !entries.at(-1)!.isIntersecting), { root: dialog, rootMargin: "0px 0px -24px 0px" });
    watch.observe(end.current);
    return () => { watch.disconnect(); dialog.classList.remove("more"); };
  }, [ref, isOpen]);
  const outside = (event: MouseEvent | PointerEvent) => {
    if (event.target !== sheet.ref.current) return false;
    const box = sheet.ref.current!.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  return <dialog ref={sheet.ref} aria-labelledby={id} onClose={sheet.sync}
    // Both the press and the click: selecting text in a field and letting go outside must not close it.
    onPointerDown={event => { pressedOutside.current = outside(event); }}
    onClick={event => {
      const link = (event.target as Element).closest("a");
      const here = link && link.target !== "_blank" && !event.ctrlKey && !event.metaKey && !event.shiftKey;
      if (here || (pressedOutside.current && outside(event))) sheet.close();
    }}>
    {sheet.isOpen && <>
      <div className="bar"><h2 className="sub" id={id}>{title}</h2><button type="button" onClick={sheet.close}>{done}</button></div>
      {children}
      <span className="end" ref={end} aria-hidden="true" />
    </>}
  </dialog>;
}
