import type { TableData } from "./table-data";
import type { TableRow } from "./table-columns";

type Cell = string | number | null | undefined;
function csvCell(value: Cell) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csv(rows: Cell[][]) {
  return `\ufeff${rows.map(row => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function ranksCsv(labels: string[], rows: Cell[][], dimensions: number) {
  return csv([["Model", "Provider", "Cost Per Intelligence Index Task (USD)", "Time per Task (minutes)", "First Answer (seconds)",
    "Aggregate Score (average rank)", `Aggregate Score dimensions used (of ${dimensions})`, ...labels], ...rows]);
}

export function tableCsv({ columns, master }: TableData, rows: TableRow[]) {
  if (master) {
    // The original export has a fixed order, independent of the alphabetical headings on screen.
    const order = master.order.map(slug => columns.findIndex(column => column.id === slug));
    return ranksCsv(order.map(i => columns[i].name), rows.map(({ full, company, values, ranks }) => {
      const [average, cost, time, first] = values as (number | null)[];
      return [full, company, cost, typeof time === "number" ? time / 60 : null, first,
        typeof average === "number" ? Math.round(average * 10) / 10 : null, ranks, ...order.map(i => values[i] as number | null)];
    }), master.dimensions);
  }
  const names: Record<string, string> = { cost_usd: "Cost per task (USD)", time_per_task: "Time per task (minutes)", first_answer: "First answer (seconds)" };
  return csv([["Model", "Provider", ...columns.map(c => names[c.id] ?? c.name)], ...rows.map(({ full, company, values }) =>
    [full, company, ...values.map((value, i) => {
      if (Array.isArray(value)) return value.join(columns[i].format === "delta" ? " / " : " to ");
      if (typeof value === "number" && columns[i].id === "time_per_task") return value / 60;
      if (typeof value === "number" && columns[i].format === "average") return Math.round(value * 10) / 10;
      return value;
    })])]);
}
