import { cache } from "react";
import { unstable_cache } from "next/cache";
import leaderboardSource from "../../data/leaderboards.json";
import aaBriefcaseComponents from "../../data/aa-briefcase-components.json";
import aaBriefcaseRubricRefresh from "../../data/aa-briefcase-rubric-refresh.json";
import aaModelProfileOverlays from "../../data/aa-model-profile-overlays.json";
import { adminDb } from "./admin";
import type { Dataset,Entry,Evaluation } from "./contract";
import { mergeBriefcaseComponents,type BriefcaseComponentsSource } from "./aa-briefcase";
import { mergeBriefcaseRubricRefresh,type BriefcaseRubricRefreshSource } from "./aa-briefcase-rubric-refresh";
import { mergeAaModelProfileOverlays,type AaModelProfileOverlay } from "./aa-model-profile-overlays";
import { aggregateMaster } from "./master";
import { getIntelligenceIndexTaskCostMap,intelligenceIndexCostCaptureLabel } from "./intelligence-index-costs";
import { getModelSpeedMap } from "./model-speed";
const componentSource=aaBriefcaseComponents as unknown as BriefcaseComponentsSource;
const rubricRefreshSource=aaBriefcaseRubricRefresh as unknown as BriefcaseRubricRefreshSource;
const profileOverlaySource=aaModelProfileOverlays as unknown as AaModelProfileOverlay;
let bundledDataset: Dataset | undefined;
function local() {
  // Route handlers also reuse the immutable bundled data outside a React render.
  return bundledDataset ??= mergeBriefcaseRubricRefresh(
    mergeAaModelProfileOverlays(mergeBriefcaseComponents(leaderboardSource as unknown as Dataset, componentSource), profileOverlaySource),
    rubricRefreshSource,
  );
}
const remoteEntries=unstable_cache(async(snapshotId:string)=>{
  const ref=adminDb().collection("snapshots").doc(snapshotId);
  if((await ref.get()).data()?.status!=="published")throw new Error("Snapshot is unavailable");
  return (await ref.collection("entries").get()).docs.map(d=>d.data() as Entry).sort((a,b)=>a.source_rank-b.source_rank||a.source_row-b.source_row);
},["published-snapshot-entries"],{revalidate:false});
// Every page needs this list, and hundreds of model pages are built on their first visit. So all of them share one read for
// 300 seconds, and pages that ask while it is under way wait for that same read. A failed read is not kept.
let listRead:Promise<Evaluation[]>|undefined;
async function readList(){
  console.log("Firestore: reading the evaluation list"); // scripts/check-reads.mjs counts these
  return (await adminDb().collection("evaluations").get()).docs.map(d=>d.data() as Evaluation);
}
const remoteEvaluations=unstable_cache(()=>listRead??=readList().finally(()=>{listRead=undefined;}),["published-evaluations"],{revalidate:300});
export const getEvaluations=cache(async({ allowFallback = true } = {}):Promise<Evaluation[]>=>{
  if(process.env.DATA_SOURCE==="firestore"){
    let remote:Evaluation[];
    try{remote=await remoteEvaluations();}
    catch(error){
      const code=(error as {code?:number}).code;
      if(!allowFallback||![4,8,14].includes(code??-1))throw error;
      console.warn("Firestore catalog temporarily unavailable; serving bundled published snapshots",{code});
      return local().evaluations;
    }
    // A missing document can use the bundled component. A document without a snapshot explicitly retires it.
    const byId=new Map(remote.map(evaluation=>[evaluation.id,evaluation]));
    try{
      for(const evaluation of local().evaluations.filter(item=>item.metric_group==="aa-briefcase-components")){
        const publishedEvaluation=byId.get(evaluation.id);
        if(!publishedEvaluation||publishedEvaluation.published_snapshot_id===evaluation.published_snapshot_id)byId.set(evaluation.id,evaluation);
      }
    }catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
    return [...byId.values()].filter(e=>!!e.published_snapshot_id).sort((a,b)=>a.display_name.localeCompare(b.display_name));
  }
  try{return local().evaluations;}catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return [];throw error;}
});
export async function getEntries(evaluation:Evaluation):Promise<Entry[]>{
  if(process.env.DATA_SOURCE==="firestore"){
    const bundled=local();
    if(bundled.evaluations.some(item=>item.id===evaluation.id&&item.published_snapshot_id===evaluation.published_snapshot_id))
      return bundled.entries.filter(entry=>entry.evaluation_id===evaluation.id&&entry.snapshot_id===evaluation.published_snapshot_id).sort((a,b)=>a.source_rank-b.source_rank||a.source_row-b.source_row);
    const remote=await remoteEntries(evaluation.published_snapshot_id);
    const base:Dataset={
      ...bundled,
      evaluations:bundled.evaluations.map(item=>item.id===evaluation.id?evaluation:item),
      entries:[...bundled.entries.filter(entry=>entry.evaluation_id!==evaluation.id),...remote],
    };
    return mergeAaModelProfileOverlays(base,profileOverlaySource).entries
      .filter(entry=>entry.evaluation_id===evaluation.id)
      .sort((a,b)=>a.source_rank-b.source_rank||a.source_row-b.source_row);
  }
  return local().entries.filter(e=>e.evaluation_id===evaluation.id).sort((a,b)=>a.source_rank-b.source_rank||a.source_row-b.source_row);
}
export const getPublishedDataset=cache(async()=>{
  try{
    const evaluations=await getEvaluations();
    const entries=(await Promise.all(evaluations.map(getEntries))).flat();
    return {evaluations,entries};
  }catch(error){
    if(![4,8,14].includes((error as {code?:number}).code??-1))throw error;
    console.warn("Firestore snapshot temporarily unavailable; serving complete bundled dataset");
    const bundled=local();
    return {evaluations:bundled.evaluations,entries:bundled.entries};
  }
});
export const getEvaluationDataset=cache(async(slug:string)=>{
  const evaluations=await getEvaluations();
  const evaluation=evaluations.find(item=>item.slug===slug);
  if(!evaluation)return null;
  try{return {evaluations,evaluation,entries:await getEntries(evaluation)};}
  catch(error){
    if(![4,8,14].includes((error as {code?:number}).code??-1))throw error;
    const bundled=local();
    const fallback=bundled.evaluations.find(item=>item.slug===slug);
    if(!fallback)throw error;
    return {evaluations:bundled.evaluations,evaluation:fallback,entries:bundled.entries.filter(entry=>entry.evaluation_id===fallback.id&&entry.snapshot_id===fallback.published_snapshot_id)};
  }
});
export const getMasterDataset=cache(async()=>{
  const {evaluations,entries}=await getPublishedDataset();
  return {evaluations,entries,...aggregateMaster(evaluations,entries,getIntelligenceIndexTaskCostMap(),getModelSpeedMap()),intelligenceIndexCostCaptureLabel};
});
