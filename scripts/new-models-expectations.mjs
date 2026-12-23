import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {mergeBriefcaseComponents} from "../src/lib/aa-briefcase.ts";
import {mergeBriefcaseRubricRefresh} from "../src/lib/aa-briefcase-rubric-refresh.ts";
import {mergeAaModelProfileOverlays} from "../src/lib/aa-model-profile-overlays.ts";

export const newModelNames=[
  ...["Xhigh","High","Medium","Low"].map(effort=>`Gemini 4 Hydrogen (${effort})`),
  "Gemini 4 Argon (Medium)","Qwen4 Max",
];
const allModelNames=[...newModelNames,"Gemini 4 Argon (High)"];
const gptModelNames=["Astra","Sol"].flatMap(family=>
  ["Low","Medium","High","Xhigh","Max"].map(effort=>`GPT-6.2 ${family} (${effort})`),
);
const gpt63ModelNames=["Low","Medium","High","Xhigh","Max","Persistent"].map(effort=>`GPT-6.3 Astra (${effort})`);
const neonModelNames=["Xhigh","High","Medium","Low"].map(effort=>`Gemini 4 Neon (${effort})`);
const dec19Names=[
  "DeepSeek V4.1 Flash 1214 (High)",
  "DeepSeek V4.1 Flash 1214 (Max)",
  "Mistral 5 Flash (Max)",
  "Mistral 5 Nano (Max)",
  "Gemini Helium (Minimal)",
  "Gemini Helium (Low)",
  "Gemini Helium (Medium)",
  "Gemini Helium (High)",
  "Gemini Helium (Xhigh)",
  "Muse Glimmer 1.5 (Xhigh)",
];
const claude56Names=["Opus","Sonnet"].flatMap(family=>
  ["Low","Medium","High","Xhigh","Max"].map(effort=>`Claude ${family} 5.6 (Adaptive Reasoning, ${effort} Effort, Default Fallback)`),
);
const modelSets={
  "claude-5.6":{
    names:claude56Names,
    allNames:claude56Names,
    pattern:/claude (?:opus|sonnet) 5\.6/i,
    provider:()=>"Anthropic",
  },
  dec19:{
    names:dec19Names,
    allNames:dec19Names,
    pattern:/^(?:DeepSeek V4\.1 Flash 1214|Mistral 5 (?:Flash|Nano)|Gemini Helium|Muse Glimmer 1\.5)(?: |$)/i,
    provider:name=>name.startsWith("Gemini")?"Google":name.startsWith("Muse")?"Meta":name.split(" ")[0],
  },
  hydrogen:{
    names:newModelNames,
    allNames:allModelNames,
    pattern:/hydrogen|argon|qwen\s?4(?!\s?\d+b)/i,
    provider:name=>name.startsWith("Qwen")?"Alibaba":"Google",
  },
  "gpt-6.2":{
    names:gptModelNames,
    allNames:gptModelNames,
    pattern:/gpt-6\.2/i,
    provider:()=>"OpenAI",
  },
  "gpt-6.3":{
    names:gpt63ModelNames,
    allNames:gpt63ModelNames,
    pattern:/gpt-6\.3/i,
    provider:()=>"OpenAI",
  },
  neon:{
    names:neonModelNames,
    allNames:neonModelNames,
    pattern:/neon/i,
    provider:()=>"Google",
  },
};

function modelSet(name){
  assert(Object.hasOwn(modelSets,name),`Unknown model set: ${name}`);
  return modelSets[name];
}
const readJson=async file=>JSON.parse(await readFile(new URL(`../data/${file}`,import.meta.url),"utf8"));

export async function readNewModelsDataset(){
  const [base,components,overlays,rubric]=await Promise.all([
    "leaderboards.json","aa-briefcase-components.json","aa-model-profile-overlays.json","aa-briefcase-rubric-refresh.json",
  ].map(readJson));
  return mergeBriefcaseRubricRefresh(mergeAaModelProfileOverlays(mergeBriefcaseComponents(base,components),overlays),rubric);
}

// Fail if a missing/duplicate/spelling variant or a stale
// coverage audit would otherwise make this pass silently check fewer models.
/** @param {import("../src/lib/contract").Dataset} dataset @param {string} coverage */
export function newModelsExpectations(dataset,coverage,setName="hydrogen"){
  const set=modelSet(setName);
  const familyEntries=dataset.entries.filter(entry=>set.pattern.test(entry.model));
  const canonicalNames=[...set.allNames].sort();
  assert.deepEqual([...new Set(familyEntries.map(entry=>entry.model))].sort(),canonicalNames,`${setName}: exact canonical family variants`);
  // The audit predates the 2026-11-16 retirement of these four evaluations; their rows no longer have data to check.
  const retired=setName==="hydrogen"?["gdpval-aa-v2-1","scicode","hle-diamond","aa-lcr-v1-1"]:[];
  const auditRows=coverage.split("\n").filter(line=>/^\|[^|]+\| `[^`]+` \| `[^`]+` \|/.test(line)&&!retired.some(id=>line.includes(`| \`${id}\` |`)));
  assert.equal(auditRows.length,dataset.evaluations.length,"audit covers every bundled evaluation");
  const evaluations=dataset.evaluations.map(evaluation=>{
    const entries=familyEntries.filter(entry=>entry.evaluation_id===evaluation.id).sort((a,b)=>a.source_rank-b.source_rank||a.source_row-b.source_row);
    for(const name of set.allNames){
      const matches=entries.filter(entry=>entry.model===name);
      assert(matches.length<=1,`${evaluation.id}: duplicate ${name}`);
      if(matches.length)assert.equal(matches[0].provider,set.provider(name),`${evaluation.id}: ${name} provider`);
    }
    const audit=auditRows.find(line=>line.includes(`| \`${evaluation.id}\` |`));
    assert(audit,`${evaluation.id}: coverage audit row exists`);
    const cells=audit.split("|").slice(5,-1).map(cell=>cell.trim());
    assert.equal(cells.length,set.names.length,`${evaluation.id}: one coverage cell per audited name`);
    set.names.forEach((name,index)=>{
      const entry=entries.find(entry=>entry.model===name),cell=cells[index];
      if(!entry)assert.match(cell,/^not on AA \(captured \d{4}-\d{2}-\d{2}\)$/,`${evaluation.id}: ${name} absence agrees with audit`);
      else assert.equal(cell,`${Number(entry.score_value.toPrecision(10))} (#${entry.source_rank})`,`${evaluation.id}: ${name} score and rank agree with audit`);
    });
    return {evaluation,entries};
  });
  const index=evaluations.find(({evaluation})=>evaluation.id==="intelligence-index");
  assert(index,"bundled Intelligence Index exists");
  // Index v5.1 omits some configurations that remain in the master. Keep Index order where available.
  const expected=[...index.entries];
  for(const name of canonicalNames){
    if(!expected.some(entry=>entry.model===name))expected.push(familyEntries.find(entry=>entry.model===name));
  }
  return {expected,evaluations:setName==="hydrogen"?evaluations.filter(({entries})=>entries.length):evaluations};
}
