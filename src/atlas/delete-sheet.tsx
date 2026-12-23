"use client";
import { useRef, useState } from "react";
import { deleteSentence } from "@/lib/comparison-edit";
import type { OpenComparison } from "@/lib/comparison-flows";
import { downloadBackup } from "./backup";
import { Icon } from "./icons";
import { Sheet, type SheetState } from "./sheet";

/** `remove` answers with what went wrong, or null. */
type Props = { open: OpenComparison; remove: () => Promise<string | null> };

export function DeleteSheet({ sheet, ...props }: Props & { sheet: SheetState }) {
  return <Sheet sheet={sheet} title="Delete this comparison?" done="Cancel"><Question {...props} /></Sheet>;
}

function Question({ open, remove }: Props) {
  const [busy, setBusy] = useState(false), working = useRef(false), [reason, setReason] = useState<string | null>(null);
  async function press() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setReason(null);
    setReason(await remove());
    working.current = false;
    setBusy(false);
  }
  return <>
    <p className="lead-in">{deleteSentence(open)}</p>
    {reason && <p className="fld" role="alert" style={{ margin: "0 0 16px" }}><span className="why">{reason}</span></p>}
    <div className="acts">
      <button className="go" type="button" aria-disabled={busy} onClick={() => void press()}>{busy ? "Deleting…" : "Delete"}</button>
      <button className="act" type="button" onClick={() => downloadBackup(open.comparison)}><Icon name="get" />Download a backup first</button>
    </div>
  </>;
}
