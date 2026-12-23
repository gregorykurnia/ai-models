import leaderboardSource from "../../data/leaderboards.json";
import { buildCatalogue, hasName } from "./catalogue";
import type { Evaluation } from "./contract";
import { masterEvaluationLabel, masterIdentityKey, type MasterRow } from "./master";
import type { PersonalityDataset, PersonalityModel } from "./personality";
import {
  barRank, evaluationCohortSize, evaluationRanks, rankStep, scoreTarget, stepNotes, stepPicks, workflowModelFamily,
  type EvaluationRank, type RankedWorkflowModel, type Workflow, type WorkflowModelList, type WorkflowStep,
} from "./workflows";

/** One model in a step's list, with all its "why" sheet shows. `percentiles` and `points` follow the step's `wants`, `ranks` its `evaluations`. */
export type StepRow = {
  key: string; name: string; setting: string; company: string; slug: string;
  fit: number | null; percentiles: (number | null)[]; points: (number | null)[]; ranks: (EvaluationRank | null)[];
};
export type StepNote = { label: string; fit: number | null };
export type StepData = {
  id: string; title: string; goal: string; check?: string; note?: string;
  wants: { label: string; aim: WorkflowStep["targets"][number]["aim"] }[];
  /** `needs`: the lowest rank that is good enough. Null when nothing is ranked there yet, so it isn't asked for. */
  evaluations: { name: string; needs: number | null }[];
  /** The pick first, then its runners-up from other families. Empty when no model qualifies. */
  picks: StepRow[];
  /** The best few in order, where one family can have several. */
  top: StepRow[];
  below: StepNote[]; off: StepNote[]; skipped: string[];
};
export type WorkflowData = { slug: string; title: string; summary: string; updated: string; steps: StepData[] };
export type YourModels = { labels: string[]; unscored: string[] };

type Source = { evaluations: readonly Pick<Evaluation, "id" | "slug" | "display_name">[]; rows: readonly MasterRow[] };

/** A workflow as its page shows it: `stepPicks`, `rankStep` and `stepNotes` with the names and addresses the rest of the site uses. */
export function workflowData(workflow: Workflow, { evaluations, rows: all }: Source, everyone: PersonalityDataset, list: WorkflowModelList): WorkflowData {
  const rows = all.filter(hasName), people = { ...everyone, models: everyone.models.filter(model => hasName({ model: model.name })) };
  const { byKey } = buildCatalogue(rows, people.models);
  const known = new Map([...leaderboardSource.evaluations, ...evaluations].map(evaluation => [evaluation.slug, evaluation]));
  const nameOf = (slug: string) => { const evaluation = known.get(slug); return evaluation ? masterEvaluationLabel(evaluation) : slug; };
  const labels = new Map(people.indexes.flatMap(index => [[`index ${index.key}`, index.label], ...index.traits.map(trait => [`trait ${trait.key}`, trait.label])] as [string, string][]));
  const modelOf = ({ provider, name }: PersonalityModel) => byKey.get(masterIdentityKey(provider, name))!;

  const steps = workflow.steps.map((step): StepData => {
    const slugs = [...new Set(step.evaluations)];
    const cohorts = slugs.map(slug => evaluationCohortSize(known.get(slug)?.id ?? slug, rows));
    const line = ({ model, fit, percentiles }: RankedWorkflowModel): StepRow => {
      const { key, name, setting, company, slug } = modelOf(model), ranks = evaluationRanks(model.identity_key, slugs, rows);
      return {
        key, name, setting, company, slug, fit, percentiles,
        points: percentiles.map((percentile, i) => percentile === null ? null : scoreTarget(percentile, step.targets[i].aim)),
        ranks: slugs.map(slug => ranks[slug]),
      };
    };
    const note = ({ model, fit }: RankedWorkflowModel): StepNote => {
      const { name, setting } = modelOf(model);
      return { label: [name, setting].filter(Boolean).join(" "), fit };
    };
    const { pick, runnersUp } = stepPicks(step, people, list, rows), notes = stepNotes(step, people, list, rows);
    return {
      id: step.id, title: step.title, goal: step.goal, check: step.other_checks, note: step.note,
      wants: step.targets.map(({ index, trait, aim }) => ({ label: labels.get(index !== undefined ? `index ${index}` : `trait ${trait}`)!, aim })),
      evaluations: slugs.map((slug, i) => ({ name: nameOf(slug), needs: cohorts[i] ? barRank(cohorts[i]) : null })),
      picks: pick ? [pick, ...runnersUp].map(line) : [],
      top: rankStep(step, people, list, rows).map(line),
      below: notes.belowBar.map(note), off: notes.notOnList.map(note), skipped: notes.skippedEvaluations.map(nameOf),
    };
  });
  const { slug, title, summary, updated } = workflow;
  return { slug, title, summary, updated, steps };
}

/** The models picks may come from, each once, and those that can't be picked yet because nobody has scored their writing. */
export function yourModels(list: WorkflowModelList, people: Pick<PersonalityDataset, "models">): YourModels {
  const scored = new Set(people.models.map(model => workflowModelFamily(model.identity_key)));
  return {
    labels: [...new Set([...list.providers.map(provider => `Any ${provider} model`), ...list.models.map(model => model.label)])],
    unscored: [...new Set(list.models.filter(model => !scored.has(model.family)).map(model => model.label))],
  };
}
