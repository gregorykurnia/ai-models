import { AboutPage } from "@/atlas/about";
import { getMasterDataset } from "@/lib/data";
import { day } from "@/lib/day";
import { costEvaluation, evaluationCosts } from "@/lib/evaluation-costs";
import { aggregateDimensionIds, masterEvaluationLabel } from "@/lib/master";
import { getPersonalityDataset } from "@/lib/personality";

/** Written by hand: what the newest copy of the data added. Update it on each data refresh (docs/DATA_DICTIONARY.md). */
const LAST_COPY = "The 22 Dec copy added five settings each of Claude Opus 5.6 and Claude Sonnet 5.6, SubQ Savant 1.5, and two settings of Muse Ember 1.1.";

export const revalidate = 300;

export const metadata = { title: "About the data" };

const list = new Intl.ListFormat("en-GB"), listed = (names: string[]) => list.format(names);
const inWords = (count: number) => ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][count] ?? String(count);

export default async function Page() {
  const { evaluations, rows } = await getMasterDataset(), people = getPersonalityDataset();
  const names = (ids: readonly string[]) => evaluations.filter(({ id }) => ids.includes(id)).map(masterEvaluationLabel).sort((a, b) => a.localeCompare(b));
  const averaged = names(aggregateDimensionIds);
  const briefcase = evaluations.filter(({ id }) => costEvaluation(id) === "briefcase-v1-1").length;
  const borrowed = names(evaluations.map(({ id }) => id).filter(id => id !== "intelligence-index" && evaluationCosts(id, rows).source === "intelligence-index"));
  const captured = evaluations.map(evaluation => evaluation.captured_at).sort().at(-1);
  const prompts = people.indexes.reduce((sum, style) => sum + style.question_count, 0), traits = people.indexes.reduce((sum, style) => sum + style.traits.length, 0);

  return <AboutPage parts={[
    { id: "ranks", title: "Ranks and scores", body: <>
      <p>A <b>rank</b> is a model’s place in one evaluation. Lower is better, and models can tie. A <b>score</b> is what that evaluation measured: points, a percentage or an Elo rating. Scores from different evaluations can’t be compared with each other. In SWE-Atlas QnA, each model was tested inside a coding agent.</p>
      <p>Settings such as Max or High are ranked as separate models, because they score and cost differently.</p>
    </> },
    { id: "average", title: "The average rank", body: <>
      <p>The average covers {inWords(averaged.length)} of the {evaluations.length} evaluations: {listed(averaged)}.</p>
      <p>It’s the plain average of the ranks a model has. If one is missing, the rest are averaged, so check how many ranks it’s based on. It isn’t an overall score.</p>
    </> },
    { id: "costs", title: "Costs", body: <>
      <p>In a ranking, cost is what one task in that evaluation cost to run, on average, in US dollars.
        {briefcase > 1 && ` The ${inWords(briefcase)} Briefcase rankings share one cost, because they come from the same run.`} Omniscience Business shows the cost of the full Omniscience set.
        {!!borrowed.length && ` ${listed(borrowed)} ${borrowed.length === 1 ? "has no cost of its own, so it shows" : "have no costs of their own, so they show"} the cost of one Intelligence Index task.`}</p>
      <p>Compare, saved comparisons and the full table of all ranks use the cost of one Intelligence Index task. A dash means no cost was published. If Artificial Analysis stops listing a cost, the last one stays. Cost never changes a rank.</p>
    </> },
    { id: "speed", title: "Speed", body:
      <p><b>Time per task</b> is in minutes. <b>First answer</b> is how many seconds pass before a model starts to answer, measured on its maker’s own service. A dash means it wasn’t measured.</p> },
    { id: "match", title: "The match in Compare", body: <>
      <p>In each evaluation, first place is worth 100 points and last place 0. The match is the average of a model’s points, using the percentages you chose. An evaluation that doesn’t rank a model is left out of its average, and that model is listed after the ones ranked everywhere.</p>
      <p>Shared comparisons normally move to the newest ranks and costs after each data update. One kept only in your browser stays as you saved it.</p>
    </> },
    { id: "personality", title: "Personality", body: <>
      <p>Artificial Analysis gives models {prompts} prompts and has a panel of AI judges compare the answers two at a time. That makes a score for each of {traits} traits, grouped into {people.indexes.length} styles. A percentile compares a model with the {people.models.length} tested.</p>
      <p>It describes how a model writes, not how good it is, and it doesn’t change any rank.</p>
    </> },
    { id: "source", title: "Where it comes from", body: <>
      <p>Everything is copied from <a href="https://artificialanalysis.ai/methodology/" target="_blank" rel="noreferrer">Artificial Analysis</a>.{captured && ` This copy is from ${day(captured)}.`} Each new copy is added beside the older ones, so earlier results are never overwritten.</p>
      <p>{LAST_COPY}</p>
    </> },
  ]} />;
}
