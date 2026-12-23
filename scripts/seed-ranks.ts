// Fills the runner's Firestore emulator with the bundled rankings, all published, plus one retired evaluation.
// The runner calls it for `--firestore`. It refuses anything but an emulator on this machine and a "demo-" project.
import { readFile } from "node:fs/promises";
import { FieldValue } from "firebase-admin/firestore";
import type { Dataset, Entry, Evaluation } from "../src/lib/contract";
import { adminDb } from "../src/lib/admin";
import { assertLocalEmulator } from "./local-host.cjs";
import { publish } from "./publish-firestore";

assertLocalEmulator(process.env);

const dataset = JSON.parse(await readFile(new URL("../data/leaderboards.json", import.meta.url), "utf8")) as Dataset;
const active = new Set(dataset.evaluations.map(evaluation => evaluation.published_snapshot_id));
const snapshots = dataset.snapshots.filter(snapshot => active.has(String(snapshot.id)));
if (snapshots.length !== active.size) throw new Error(`${active.size - snapshots.length} evaluations point at snapshots missing from the bundled data`);

// Retired the way the live ones are: published once, then its pointer cleared. Pages must not list it.
const source = dataset.evaluations.reduce((smallest, evaluation) => evaluation.row_count < smallest.row_count ? evaluation : smallest);
const retired: Evaluation = { ...source, id: "retired-check", slug: "retired-check", display_name: "Retired check", published_snapshot_id: "retired-check-snapshot" };
const retiredEntries: Entry[] = dataset.entries.filter(entry => entry.snapshot_id === source.published_snapshot_id)
  .map(entry => ({ ...entry, id: `retired-check-${entry.id}`, evaluation_id: retired.id, snapshot_id: retired.published_snapshot_id }));
const retiredSnapshot = { ...snapshots.find(snapshot => snapshot.id === source.published_snapshot_id), id: retired.published_snapshot_id, evaluation_id: retired.id };

await publish({
  ...dataset,
  evaluations: [...dataset.evaluations, retired],
  entries: [...dataset.entries, ...retiredEntries],
  snapshots: [...snapshots, retiredSnapshot],
});
await adminDb().collection("evaluations").doc(retired.id).update({ published_snapshot_id: FieldValue.delete() });
console.log(`Seeded ${dataset.evaluations.length} evaluations and 1 retired one.`);
