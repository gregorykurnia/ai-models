import { orders, plural, type Order } from "@/lib/compare";
import { Icon } from "./icons";
import { Sheet, type SheetState } from "./sheet";

type Props = { order: Order; setOrder: (order: Order) => void };
const FULL = "Ranked in all of them";

export function OrderTools({ order, setOrder }: Props) {
  return <>
    <span className="sel"><select aria-label="Order" value={order.sort} onChange={e => setOrder({ ...order, sort: e.target.value as Order["sort"] })}>
      {orders.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><Icon name="down" /></span>
    <label className="tick"><input type="checkbox" checked={order.full} onChange={() => setOrder({ ...order, full: !order.full })} />{FULL}</label>
  </>;
}

/** The same choices from the phone's bar. */
export function OrderSheet({ sheet, order, setOrder }: Props & { sheet: SheetState }) {
  return <Sheet sheet={sheet} title="Order" done="Done"><div className="pickrow">
    {orders.map(([v, l]) => <button key={v} type="button" aria-pressed={order.sort === v} onClick={() => setOrder({ ...order, sort: v })}>{l}</button>)}
    <button type="button" aria-pressed={order.full} onClick={() => setOrder({ ...order, full: !order.full })}>{FULL}</button>
  </div></Sheet>;
}

export function MatchCap({ shown, all }: { shown: number; all: number }) {
  return <p className="cap"><span aria-live="polite">{!all ? "" : shown === all ? plural(all, "model") : `${shown} of ${all}`}</span>
    <span className="cols"><span className="c0">Match</span>{" "}<span className="c1">Cost per task</span></span></p>;
}

export function NoneRanked({ evaluations, show }: { evaluations: number; show: () => void }) {
  return <div className="in none-found"><p>None of these models is ranked in {evaluations === 1 ? "the evaluation you chose" : `all ${evaluations} evaluations`}.</p>
    <button type="button" className="link" onClick={show}>Show them anyway</button></div>;
}
