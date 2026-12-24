import type { Filters } from "./filters";
import { modelSearch } from "./model-names";
import { formatCost } from "./score-format";

export type Column = {
  id: string; name: string; high?: boolean; lead?: boolean;
  format?: "rank" | "cost" | "average" | "percentile" | "elo" | "interval" | "delta" | "percentage" | "score";
  decimals?: number;
};
export type Value = number | string | [number, number] | null;
export type TableRow = {
  key: string; slug: string; full: string; name: string; setting: string; company: string;
  values: Value[]; ranks?: number; of?: number;
};
export const modelColumn = { id: "model", name: "Model" };
export const tableOptions = { first: 50, directional: true, picks: true };

export function scoring(label?: string | null) {
  if (label?.trim() === "Independently scored") return "Independent";
  return /^estimate/i.test(label?.trim() ?? "") ? "Estimate" : null;
}

const whole = (value: number) => Math.round(value).toLocaleString("en-US");
const delta = (value: number) => (value < 0 ? "−" : "+") + Math.abs(value).toFixed(1);
export function display(column: Column, value: Value) {
  if (value === null) return "–";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return column.format === "delta" ? value.map(delta).join(" / ") : value.map(whole).join(" to ");
  if (column.id === "time_per_task") return (value / 60).toFixed(1) + " min";
  if (column.id === "first_answer") return value.toFixed(1) + " s";
  switch (column.format) {
    case "cost": return formatCost(value, column.decimals);
    case "percentile": return String(Math.round(value));
    case "elo": return whole(value);
    case "average": case "score": case "percentage": return value.toFixed(1).replace("-", "−") + (column.format === "percentage" ? "%" : "");
    default: return String(value);
  }
}

const label = (row: TableRow) => row.name + " " + row.setting;
function sortKey(row: TableRow, index: number, id: string) {
  if (id === "model") return label(row);
  if (id === "provider") return row.company;
  const value = row.values[index];
  if (Array.isArray(value)) return value[1];
  if (id === "release_date_label" && typeof value === "string") {
    const date = Date.parse(value);
    return Number.isNaN(date) ? null : date;
  }
  return value;
}

/** All ranks with only the picked evaluations, and the average of those. A blank is left out of the average, not counted. */
export function pickColumns(rows: TableRow[], columns: Column[], picks: readonly string[]) {
  const at = columns.flatMap((c, i) => c.format === "rank" && picks.includes(c.id) ? [i] : []);
  if (!at.length) return { rows, columns, picked: 0 };
  const rest = columns.flatMap((c, i) => c.format === "rank" || c.format === "average" ? [] : [i]);
  const order = [columns.findIndex(c => c.format === "average"), ...at, ...rest];
  return { picked: at.length, columns: order.map(i => columns[i]), rows: rows.map(row => {
    const ranks = at.map(i => row.values[i]).filter(v => typeof v === "number");
    const average = ranks.length ? ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length : null;
    return { ...row, ranks: ranks.length, of: at.length, values: [average, ...order.slice(1).map(i => row.values[i])] };
  }) };
}

/** The complete filtered order. Only the screen takes a slice of it. */
export function tableRows(rows: TableRow[], columns: Column[], filters: Filters, stars: ReadonlySet<string>) {
  const { query, companies, starred, sort, direction } = filters;
  const matches = modelSearch(rows, query), index = columns.findIndex(column => column.id === sort);
  const descending = direction ? direction === "desc" : !!columns[index]?.high;
  const list = rows.filter(row => matches(row) && (!companies.size || companies.has(row.company)) && (!starred || stars.has(row.key)));
  list.sort((a, b) => {
    const x = sortKey(a, index, sort), y = sortKey(b, index, sort);
    if ((x == null) !== (y == null)) return x == null ? 1 : -1;
    const result = x == null ? 0 : typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return (descending ? -result : result) || label(a).localeCompare(label(b)) || a.company.localeCompare(b.company);
  });
  return { list, descending };
}
