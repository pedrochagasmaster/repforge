// Gives every exit of activateEntryPreview a reason. Bench only. Each anchor must match exactly once.
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2];
let src = readFileSync(file, "utf8");
const rep = (from, to) => {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error(`${file}: ${n} matches for ${from.slice(0, 90)}`);
  src = src.replace(from, () => to);
};
const W = "window.__why?.";
const at = src.indexOf("async function activateEntryPreview(");
const end = src.indexOf("function telemetryGeneratedProgram(");
if (at < 0 || end < at) throw new Error("activateEntryPreview not found");
const head = src.slice(0, at), tail = src.slice(end);
src = src.slice(at, end);
rep("if(entryActivationPending)return{cancelled:true};", `if(entryActivationPending){${W}("exit","already-pending");return{cancelled:true}}`);
rep("entryActivationPending=true;\n  try{", `entryActivationPending=true;${W}("enter",{step:entryState?.step,notice:entryUiNotice,adjust:!!entryAdjust,loading:!!entryAdjustLoading,rev:readRevision(state)});\n  try{`);
rep("if(!ProgramEntry||!entryState||entryAnswerRebuildPending())return;", `if(!ProgramEntry||!entryState||entryAnswerRebuildPending()){${W}("exit",{first:true,state:!!entryState,rebuild:!!entryState&&entryAnswerRebuildPending()});return}`);
rep("if(!entryState||entryAnswerRebuildPending()||review&&(entryAdjust!==review||review.identity!==identity))return;",
  `if(!entryState||entryAnswerRebuildPending()||review&&(entryAdjust!==review||review.identity!==identity)){${W}("exit",{second:true,state:!!entryState,rebuild:!!entryState&&entryAnswerRebuildPending(),reviewReplaced:!!review&&entryAdjust!==review,identityChanged:!!review&&review.identity!==identity});return}${W}("idle");`);
rep("const settled=await DurableState.settleCommittedSetupActivation(activationDraftHandle.raw);", `${W}("exit","already-committed");const settled=await DurableState.settleCommittedSetupActivation(activationDraftHandle.raw);`);
rep("if(!readiness.ok){", `if(!readiness.ok){${W}("exit",{readiness:readiness.code});`);
rep("if(optIn&&!optIn.ok)return optIn}", `if(optIn&&!optIn.ok){${W}("exit","opt-in");return optIn}}`);
rep("if(!skipReplaceConfirm&&!(await entryConfirmReplaceIfNeeded()))return{cancelled:true};", `if(!skipReplaceConfirm&&!(await entryConfirmReplaceIfNeeded())){${W}("exit","replace-declined");return{cancelled:true}}`);
rep("if(!checkedDefinition){", `if(!checkedDefinition){${W}("exit","definition-invalid");`);
rep("const result=await finalizeProgramSetup({", `${W}("finalize",{rev:readRevision(state),head:readRevision(DurableState.getPersistHead?.()||{}),draftIsStored:(activationDraftHandle?.raw??null)===readSetupDraftRaw()});const result=await finalizeProgramSetup({`);
rep("reviewChanges:entryReviewChanges()});", `reviewChanges:entryReviewChanges()});\n  ${W}("result",Object.fromEntries(["code","reason","committed","settled","conflict","setupDraftConflict","staleRevision","duplicate","ineligible","cancelled","invalid","journalFailed","localOk","idbOk","revision"].filter(k=>result?.[k]!==undefined).map(k=>[k,result[k]])));`);
rep("}finally{entryActivationPending=false}}", `}catch(error){${W}("threw",String(error?.stack||error).slice(0,600));throw error}finally{entryActivationPending=false;${W}("leave")}}`);
src = head + src + tail;
rep("function renderOnboarding({pageTransition=null}={}){", `function renderOnboarding({pageTransition=null}={}){${W}("render",[entryState?.step,entryUiNotice].join(" "));`);
rep("function syncEntryAdjustFooter(){", `function syncEntryAdjustFooter(){${W}("footer");`);
rep("function mountEntryAdjust(){", `function mountEntryAdjust(){${W}("mount");`);
rep("function swallowNextClick(){", `function swallowNextClick(){${W}("swallow-armed");`);
rep("function persistSetupDraft(next,io=storageIO,{importedRepRanges}={}){", `function persistSetupDraft(next,io=storageIO,{importedRepRanges}={}){${W}("draft-write");`);
writeFileSync(file, src);
console.log(`patched ${file}`);
