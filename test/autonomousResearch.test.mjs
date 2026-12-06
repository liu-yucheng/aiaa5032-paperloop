// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {test} from "node:test";
import {buildLayout} from "../lib/paths.js";
import {createRunState} from "../lib/runner.js";
import {readSubagentConfigAtVersion} from "../lib/config.js";
import {recordResearchObservation} from "../lib/researchObservation.js";
import {runResearchTrial,applyResearchTrial} from "../lib/researchLearning.js";
import {writeJsonFile,writeTextFile} from "../lib/files.js";

async function setup(t, split="train") {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"paperloop-autonomous-"));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const layout=buildLayout(path.join(root,"app"),path.join(root,"work"),0,"synthetic-new-paper",split);
  await fs.cp(fileURLToPath(new URL("../default_app_data",import.meta.url)),layout.appData,{recursive:true});
  const state=await createRunState(layout,"new-paper.pdf","","","new-paper.pdf","English");
  const config=await readSubagentConfigAtVersion(layout,"researcher",0);
  const title="Explore "+path.basename(root);
  const node=(id, title, children) => ({id,title,children,verdict:"keep",rationale:"Observed in a measured trial.",
    evidence:[{source:"Coder run",finding:"Direction measured"}],hypothesis:"Candidate may improve quality.",
    experiment:{change:"tune",control:"fixed",measure:"quality",successCriterion:"increase"}});
  await writeTextFile(layout.reproductionReportPage,'<script type="application/json">'+
    JSON.stringify({root:node("root","Result",[node("x",title,[])])})+'</script>');
  await writeJsonFile(layout.explorationDecision,{round:1,selectedDirection:"different",exploreMore:false});
  await recordResearchObservation(layout,state,config,1,"Review the actual tree");
  return {layout,state,config,title};
}
const review=selectedDirection=>({reviews:[{round:1,selectedDirection}]});
test("a novel tree handoff error triggers autonomous proposal, same-input replay, and publication",async t=>{
  const {layout,state,title,config}=await setup(t);
  const roles=[];
  const ask=async(role,prompt)=>{
    roles.push(role);
    if(role==="evolver") return {diagnosis:"The handoff skipped the first retained child.",rounds:[1],
      rule:"Choose the first retained non-root branch for handoff."};
    assert.ok(!prompt.includes("firstRetained"));
    return review(roles.length===1?"different":title);
  };
  const trial=await runResearchTrial(layout,state,ask);
  assert.equal(trial.status,"accepted");
  assert.deepEqual(roles,["researcher","evolver","researcher"]);
  assert.equal(trial.before[0].comparison,null); assert.equal(trial.attempts[0].after[0].handoff,1);
  assert.deepEqual(trial.calls[0].prompt.split("Inputs:\n")[1],trial.calls[2].prompt.split("Inputs:\n")[1]);
  await runResearchTrial(layout,state,()=>{throw Error("An identical completed trial must be reused")});
  const next=path.join(layout.configsReadWrite,"v1");
  await fs.cp(path.join(layout.configsReadWrite,"v0"),next,{recursive:true});
  await writeTextFile(path.join(next,"EVOLUTION.md"),"Configuration candidate");
  await applyResearchTrial(layout,state.sessionId,0,1); await applyResearchTrial(layout,state.sessionId,0,1);
  const active=await readSubagentConfigAtVersion(layout,"researcher",1);
  assert.deepEqual(active.promptStatements.slice(0,-1),config.promptStatements);
  assert.equal(active.promptStatements.at(-1).text,trial.rule);
});
test("two failing or duplicate proposals leave the active prompt intact",async t=>{
  const {layout,state,config}=await setup(t);
  const trial=await runResearchTrial(layout,state,async(role)=>role==="researcher"?review("wrong"):
    {diagnosis:"Wrong handoff",rounds:[1],rule:"Read the tree."});
  assert.equal(trial.status,"rejected"); assert.equal(trial.attempts.length,2);
  const next=path.join(layout.configsReadWrite,"v1");
  await fs.cp(path.join(layout.configsReadWrite,"v0"),next,{recursive:true});
  await writeTextFile(path.join(next,"EVOLUTION.md"),"Candidate");
  await writeJsonFile(path.join(next,"researcher/prompts.json"),{statements:[{id:"unchecked",text:"Guess.",addedAtVersion:1}]});
  await applyResearchTrial(layout,state.sessionId,0,1);
  assert.deepEqual((await readSubagentConfigAtVersion(layout,"researcher",1)).promptStatements,config.promptStatements);
});
test("validation and test never generate a learning proposal or a new revision",async t=>{
  for(const split of ["validation","test"]) {
    const {layout,state}=await setup(t,split);
    assert.equal(await runResearchTrial(layout,state,()=>{throw Error("held-out inference requested")}),undefined);
    await applyResearchTrial(layout,state.sessionId,0,1);
    assert.equal(await fs.stat(path.join(layout.configsReadWrite,"v1")).catch(()=>null),null);
  }
});
test("a failure that does not recur on baseline replay cannot promote a rule",async t=>{
  const {layout,state,title}=await setup(t);
  const trial=await runResearchTrial(layout,state,async role=>{assert.equal(role,"researcher");return review(title)});
  assert.equal(trial.status,"not-reproduced");assert.equal(trial.rule,undefined);
});
test("open-ended diagnostics persist as hypotheses without publishing a self-scored change",async t=>{
  const {layout,state,title,config}=await setup(t);
  await writeJsonFile(layout.explorationDecision,{round:1,selectedDirection:title});
  await recordResearchObservation(layout,state,config,1,"Updated public review");
  const trial=await runResearchTrial(layout,state,async(role,prompt)=>{
    assert.equal(role,"evolver"); assert.match(prompt,/additional observable weakness/);
    return {round:1,observation:"Evidence cites only one seed.",nextCheck:"Run the selected branch on a second seed."};
  });
  assert.equal(trial.status,"no-miss");assert.equal(trial.rule,undefined);
  assert.equal(trial.hypothesis.round,1);
  const page=await fs.readFile(path.join(layout.evaluationDirectory,"researcher-learning/report.html"),"utf8");
  assert.match(page,/Unverified observation/);
});
test("an accepted proposal from a stale parent is not applied to the next version",async t=>{
  const {layout,state,title,config}=await setup(t);
  let replays=0;
  await runResearchTrial(layout,state,async(role)=>role==="evolver"?
    {rounds:[1],diagnosis:"Handoff mismatch.",rule:"Follow preorder."}:review(replays++===0?"wrong":title));
  for(const version of [1,2]) {
    await fs.cp(path.join(layout.configsReadWrite,"v0"),path.join(layout.configsReadWrite,"v"+version),{recursive:true});
    await writeTextFile(path.join(layout.configsReadWrite,"v"+version,"EVOLUTION.md"),"Candidate");
  }
  await applyResearchTrial(layout,state.sessionId,1,2);
  assert.deepEqual((await readSubagentConfigAtVersion(layout,"researcher",2)).promptStatements,config.promptStatements);
  const publication=JSON.parse(await fs.readFile(path.join(layout.evaluationDirectory,"researcher-learning/publication.json")));
  assert.equal(publication.applied,false);assert.match(publication.reason,/Stale/);
});
test("the initial report can surface a tree handoff error before any exploration has run",async t=>{
  const {layout,state,title,config}=await setup(t);
  await fs.rm(path.join(layout.evaluationDirectory,"researcher-learning/round_1.json"));
  await writeJsonFile(layout.explorationDecision,{round:0,selectedDirection:"wrong",exploreMore:true});
  await recordResearchObservation(layout,state,config,0,"Initial paper review.");
  let count=0;
  const result=await runResearchTrial(layout,state,async role=>role==="evolver"?
    {diagnosis:"An unretained branch was selected.",rounds:[0],rule:"Select the first retained branch."}:
    {reviews:[{round:0,selectedDirection:count++===0?"wrong":title}]});
  assert.equal(result.status,"accepted");
  assert.deepEqual(result.before,[{round:0,comparison:null,handoff:0}]);
});
