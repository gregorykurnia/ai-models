export function scoreFormat(kind: string, scores: readonly number[]) {
  const elo = kind === "elo";
  const percentage = kind === "percentage";
  const multiplier = percentage && scores.length && scores.every(v => v <= 1) ? 100 : 1;
  const shown = (v: number) => (v * multiplier).toFixed(1);
  function score(value: number) {
    return elo ? Math.round(value).toLocaleString("en-US")
      : shown(value).replace("-", "−") + (percentage ? "%" : "");
  }
  function gap(top: number, value: number) {
    if (elo) return (Math.round(top) - Math.round(value)).toLocaleString("en-US");
    const difference = Number(shown(top)) - Number(shown(value));
    return difference < .05 ? "less than 0.1" : difference.toFixed(1);
  }
  return { score, gap, multiplier, percentage, elo };
}

export function formatCost(value: number | null | undefined, decimals = 2) {
  if (value == null) return "–";
  if (value === 0) return "Free";
  const minimum = 10 ** -decimals;
  return value < minimum ? "<$" + minimum.toFixed(decimals) : "$" + value.toFixed(decimals);
}
