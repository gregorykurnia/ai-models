// Ranks models for an ad hoc task with the Workflows scorer: trait fit among the listed
// models that clear the top-25% bar on every evaluation given. One row per model family.
//   node --import tsx scripts/pick-models.ts --high truthful,index:organization --low slop --evals briefcase-v1-1
//   node --import tsx scripts/pick-models.ts --keys
import { parseArgs } from "node:util";
import { getMasterDataset } from "../src/lib/data";
import { getPersonalityDataset } from "../src/lib/personality";
import { workflowModelList } from "../src/lib/workflow-registry";
import { barRank, evaluationRanks, familyKey, rankStep, stepNotes, validateWorkflow } from "../src/lib/workflows";

const { values } = parseArgs({ options: {
  high: { type: "string", default: "" },
  moderate: { type: "string", default: "" },
  low: { type: "string", default: "" },
  evals: { type: "string", default: "" },
  top: { type: "string", default: "5" },
  all: { type: "boolean", default: false },
  keys: { type: "boolean", default: false },
} });

// Rank from the bundled data, never a live source.
delete process.env.DATA_SOURCE;
const personality = getPersonalityDataset();
const { rows, evaluations } = await getMasterDataset();
const split = (text: string) => text.split(",").map(item => item.trim()).filter(Boolean);

if (values.keys) {
  const traits = personality.indexes.flatMap(index => index.traits);
  console.log("Traits (lower is better marked *):");
  console.log([...new Map(traits.map(trait => [trait.key, `${trait.key}${trait.lower_is_better ? "*" : ""}`])).values()].join(", "));
  console.log("\nIndexes (write as index:<key>):");
  console.log(personality.indexes.map(index => index.key).join(", "));
  console.log("\nEvaluations:");
  for (const evaluation of evaluations) console.log(`${evaluation.slug}  ${evaluation.display_name}`);
  process.exit(0);
}

const targets = (["high", "moderate", "low"] as const).flatMap(aim => split(values[aim]).map(key =>
  key.startsWith("index:") ? { index: key.slice(6), aim } : { trait: key, aim }));
const evaluationSlugs = split(values.evals);
let step;
try {
  [step] = validateWorkflow("workflows/adhoc.json", {
    slug: "adhoc", title: "Ad hoc pick", summary: "Ad hoc pick", updated: "2026-01-01",
    steps: [{ id: "1", title: "Pick", goal: "Pick", targets, ...(evaluationSlugs.length ? { evaluations: evaluationSlugs } : {}) }],
  }).steps;
} catch (error) {
  console.error(`${(error as Error).message}\nRun with --keys to list valid traits, indexes and evaluations.`);
  process.exit(1);
}

const list = values.all
  ? { ...workflowModelList, providers: [...new Set(personality.models.map(model => model.provider))] }
  : workflowModelList;
const top = Math.max(1, Number.parseInt(values.top, 10) || 5);
const families = new Set<string>();
const picks = rankStep(step, personality, list, rows, personality.models.length).filter(({ model }) => {
  const family = familyKey(model.identity_key);
  return families.size < top && !families.has(family) && Boolean(families.add(family));
});

const round = (value: number | null) => value === null ? "-" : String(Math.round(value));
const targetLabels = step.targets.map(target => `${target.aim} ${target.index === undefined ? target.trait : `index:${target.index}`}`);
console.log(`Captured: PersonalityBench ${personality.captured_at.slice(0, 10)}. Models: ${values.all ? "all" : "owner's list"}.`);
console.log(`Targets: ${targetLabels.join(", ")}`);
for (const slug of evaluationSlugs) {
  const cohort = rows.filter(row => row.cells[slug]?.entry?.source_rank !== undefined).length;
  console.log(`Bar: ${slug} top ${barRank(cohort)} of ${cohort}`);
}
console.log("");
picks.forEach(({ model, fit, percentiles }, position) => {
  const ranks = evaluationRanks(model.identity_key, evaluationSlugs, rows);
  const rankText = evaluationSlugs.map(slug => `${slug} #${ranks[slug]?.rank ?? "-"}`).join(", ");
  console.log(`${position + 1}. ${model.name} | fit ${fit === null ? "-" : fit.toFixed(1)} | percentiles ${percentiles.map(round).join("/")}${rankText ? ` | ${rankText}` : ""}`);
});
if (!picks.length) console.log("No model clears every bar.");

const notes = stepNotes(step, personality, list, rows);
const name = ({ model, fit }: (typeof picks)[number]) => `${model.name} (fit ${fit === null ? "-" : fit.toFixed(1)})`;
if (notes.belowBar.length) console.log(`\nHigher fit but below a bar: ${notes.belowBar.map(name).join("; ")}`);
if (notes.notOnList.length) console.log(`Higher fit but not on the list: ${notes.notOnList.map(name).join("; ")}`);
if (notes.skippedEvaluations.length) console.log(`Skipped (no ranked rows): ${notes.skippedEvaluations.join(", ")}`);
