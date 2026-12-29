import Link from "next/link";
import type { CSSProperties, MouseEventHandler, ReactNode } from "react";

type RowProps = {
  model: { name: string; setting: string; company: string };
  /** Where the name leads. Without it or `onOpen` the name is plain text. */
  href?: string;
  /** Instead of leading somewhere, the name opens a sheet. */
  onOpen?: MouseEventHandler<HTMLButtonElement>;
  /** The number on the left. */
  place: ReactNode;
  /** How far behind the leader: 0 on the line, 1 at the end of the strip. Past it the dot opens and `behind` says how far. */
  distance?: number;
  behind?: string;
  /** In a list that starts with the lowest, a model past the strip has that much more, not less. */
  rising?: boolean;
  /** The leader: bigger, with the red dot on the line. */
  first?: boolean;
  /** A leader the filter leaves out, kept at the top to compare with. `far` says so. */
  reference?: boolean;
  partial?: boolean;
  tag?: string;
  far?: string;
  score: ReactNode;
  cost?: string;
  /** What ends the row, such as the star. */
  children?: ReactNode;
};

/** One row of any ranking. */
export function Row({ model, href = "", onOpen, place, distance = 0, behind, rising, first, reference, partial, tag, far, score, cost, children }: RowProps) {
  const over = !first && distance > 1;
  const at = Math.min(first ? 0 : Math.max(distance, .03), 1).toFixed(4);
  return <li className={["row", first && "first", reference && "ref", partial && "part", over && "over"].filter(Boolean).join(" ")} style={{ "--g": at } as CSSProperties}>
    <span className="n">{place}</span>
    <span className="way">
      <i>{over && behind && <em className={rising ? "up" : undefined}>{behind}<span> {rising ? "more" : "behind"}</span></em>}</i>
      <span className="who">
        <span className="nm"><b>{onOpen ? <button type="button" aria-haspopup="dialog" onClick={onOpen}>{model.name}</button> : href ? <Link href={href} prefetch={false}>{model.name}</Link> : model.name}</b>{model.setting && <span className="set">{model.setting}</span>}{tag && <span className="tag">{tag}</span>}</span>
        <span className="co" title={model.company}>{model.company}</span>
        {far && <span className="far">{far}</span>}
      </span>
    </span>
    <span className="v"><span className="s">{score}</span><span className="c">{cost === "–" ? <><span aria-hidden="true">–</span><span className="sr">No cost</span></> : cost}</span></span>
    {children}
  </li>;
}

/** A sentence between two rows. `plain`: without the strip's ground beside it. */
export function RowNote({ plain, children }: { plain?: boolean; children: ReactNode }) {
  return <li className={plain ? "note plain" : "note"}><span><em>{children}</em></span></li>;
}
