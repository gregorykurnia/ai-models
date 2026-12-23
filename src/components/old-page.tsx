import type { ReactNode } from "react";
import { Page } from "@/atlas/frame";

/** Puts a page that isn't rebuilt yet in the new frame, unstyled. Each row that rebuilds a page drops it; 3.5 the last. */
export default function OldPage({ children }: { children: ReactNode }) {
  return <Page><div className="in">{children}</div></Page>;
}
