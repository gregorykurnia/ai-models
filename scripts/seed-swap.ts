// Publishes a complete new snapshot of two evaluations to the runner's emulator, in which the first two models have swapped
// places, scores and costs. check-reads.mjs uses it to see when the pages show a new publish. Prints what changed as JSON.
import { readFile } from "node:fs/promises";
import type { Dataset } from "../src/lib/contract";
import { assertLocalEmulator } from "./local-host.cjs";
import { publish } from "./publish-firestore";

assertLocalEmulator(process.env);

const dataset = JSON.parse(await readFile(new URL("../data/leaderboards.json", import.meta.url), "utf8")) as Dataset;
const evaluations = dataset.evaluations.filter(({ id }) => ["intelligence-index", "terminal-bench-4-1"].includes(id));
const swaps = evaluations.map(evaluation => {
  const id = `${evaluation.id}-swapped`, old = dataset.entries.filter(entry => entry.snapshot_id === evaluation.published_snapshot_id);
  const [first, second] = [...old].sort((a, b) => a.source_rank - b.source_rank || a.source_row - b.source_row);
  const result = ({ source_rank, source_row, score_value, score_display, cost_usd, cost_display, cost_status }: typeof first) =>
    ({ source_rank, source_row, score_value, score_display, cost_usd, cost_display, cost_status });
  return {
    evaluation: { ...evaluation, published_snapshot_id: id },
    snapshot: { ...dataset.snapshots.find(snapshot => snapshot.id === evaluation.published_snapshot_id), id },
    entries: old.map(entry => ({ ...entry, ...entry === first ? result(second) : entry === second ? result(first) : {}, snapshot_id: id })),
    said: { id: evaluation.id, snapshot: id, leader: second.model, provider: second.provider, cost: first.cost_usd ?? null },
  };
});
const log = console.log;
console.log = () => {}; // publish() reports too, and the check reads one line
await publish({
  ...dataset, providers: [], models: [], issues: [], evaluations: swaps.map(swap => swap.evaluation),
  snapshots: swaps.map(swap => swap.snapshot), entries: swaps.flatMap(swap => swap.entries),
});
log(JSON.stringify(swaps.map(swap => swap.said)));
