/* Why this weight (Plan 043, Direction D spec 4.3): the sheet that explains a recommendation, and the engine-fact
   readers it shares with Focus, the exercise page and the end of a session. Moved unchanged from app.js (Plan 088 X2).
   `create(host)` takes what the coordinator provides: commands that act outside the sheet, readers for the outside state
   it looks at (the app state, the program and the completed-set mirror), and pure helpers. The sheet writes no outside
   state and keeps none of its own. */
(function (root) {
  "use strict";
  function create(host) {
    const {
      // commands
      openSheet, closeModal, captureEvent, sizeFocusCard,
      // state readers
      loadDraft,
      // pure helpers
      $, t, tp, esc, fmt, fmtLoad, unitLabel, shortDate, last, sameLoad, whyRow, targetStanding, partialMarkup, partialCount,
      setSuggestion, performedRepsMarked, rxVerdict, sessionExercise, isWordMode, effortLabel, effortForRir, focusCue,
      sessionSetCount, engineAnchorSet, standingWord, effortOrRirLabel, recommendation, currentPartialEvidence,
      verdictMarkHtml, setDisclosure, focusCard, modalShown,
      // constants
      I18N, METRIC_FIELD_SEMANTICS, PER_SIDE_LOAD_SEMANTICS,
    } = host;
/* ---- "Why this weight?" sheet ----
   Plan 043: the recommendation is the product's differentiator, so it must not
   read as a magic number. Everything here is built at tap time from fields the
   engine attached to its own result — no arithmetic is re-derived, and the Log
   tab's render path pays nothing but one static button per card. */
// Log list and focus cards render every slot through sessionExercise, so resolving
// by id here matches what they drew. The exercise page does NOT: it renders the raw
// slot whenever the workout is not active (openExerciseView), so a slot substituted
// earlier in the session would have the page showing one movement's recommendation
// and the sheet showing another's arithmetic. That caller passes its own resolved
// movement to openWhySheetFor instead.
function openWhySheet(exId,opener){
  const slot=host.prog().find(exId);if(!slot)return;
  const ex=sessionExercise(slot);if(!ex)return;
  openWhySheetFor(ex,opener)}
/* ---- Why this weight (Direction D, spec 4.3) ----
   Sentences first, each under a bold lead, then the working behind "See the working"
   and the evidence footer. Every sentence is a row of engineWhyRows(), the rows
   explainRecommendation() returns, and every figure is a fact the engine attached; this model only
   orders them, gives each its lead, and lays out the working. */
const whyList=items=>{const a=items.map(String);
  try{return new Intl.ListFormat(I18N?.getLang?.()==="pt"?"pt-BR":"en-GB",{style:"long",type:"conjunction"}).format(a)}
  catch{return a.join(", ")}};
/** A Why string's .one or .other form: one only for a count of exactly 1. */
const whyCount=(key,n)=>`${key}.${Number(n)===1?"one":"other"}`;
/** The first sentence of the first block: what was performed, and the RIR (or effort) it used. */
function whyPerformedText(prev,u){
  const rows=prev.filter(x=>+x.load>0&&+x.reps>0);if(!rows.length)return"";
  // One sentence per run of sets at the same load, so a backoff set never borrows the first set's load.
  const runs=[];
  for(const x of rows){const run=runs.at(-1);if(run&&sameLoad(+run.load,+x.load))run.sets.push(x);else runs.push({load:x.load,sets:[x]})}
  const effort=isWordMode();
  return runs.map(run=>{
    const reps=whyList(run.sets.map(x=>performedRepsMarked(x.reps,partialCount(x)))),load=fmtLoad(run.load);
    // A run of several sets lists several counts, so only a lone single rep reads in the singular.
    const n=run.sets.length===1&&!partialCount(run.sets[0])?+run.sets[0].reps:0;
    if(effort)return t(whyCount("why.performed_effort",n),{reps,load,unit:u,efforts:whyList(run.sets.map(x=>effortLabel(effortForRir(x.rir))))});
    return t(whyCount("why.performed",n),{reps,load,unit:u,
      rirs:whyList(run.sets.map(x=>x.rir==null||x.rir===""?t("why.effort.missing"):fmt(x.rir)))})}).join(" ")}
/** "102.5 kg × 8" / "137.5 kg × 5 + 117.5 kg × 8, 8": the sets the engine asks for, grouped by load. */
function setsTargetLine(ex,rec){
  const u=unitLabel();let sets=rec.engineSets;
  if(!sets?.length){
    if(rec.load==null)return"";
    const first=setSuggestion(ex,1,rec,{},last(ex).find(x=>+x.set===1));
    sets=[{load:rec.load,reps:first.reps??ex.min}]}
  const groups=[];
  for(const s of sets){const g=groups.at(-1);if(g&&sameLoad(+g.load,+s.load))g.reps.push(s.reps);else groups.push({load:s.load,reps:[s.reps]})}
  return groups.map(g=>`${fmtLoad(g.load)} ${u} × ${g.reps.join(", ")}`).join(" + ")}
/** The headline of the sheet: the cue Focus shows. From the Focus card it is the cue of the set the shelf is on, from the
 *  same draft and `setSuggestion`, so a session that moved the target moves the headline with it (RT-05). The exercise
 *  page, and a card with no set left, show the base recommendation's own cue, as they always did. `inSession` says the
 *  target is no longer the one the previous session produced. */
function whyHeadline(ex,rec,surface){
  const u=unitLabel(),verdict=rxVerdict(rec);
  const n=surface==="exercise"?0:whyCueSet(ex);
  if(n){
    const draft=loadDraft(),prev=last(ex),cue=focusCue(ex,n,rec,draft,prev,false);
    const sg=cue.kind==="now"?setSuggestion(ex,n,rec,draft,prev.find(x=>x.set===n)):null;
    // Until the session moves the target, the base recommendation's cue (every set of a strategy) is the headline.
    if(sg&&sg.src!=="base")
      return{target:`${t(`focus.cue.${cue.move}`,{load:cue.loadText,unit:u})}, ${t(cue.zeroRir?"focus.cue.reps_zero":"focus.cue.reps",{reps:cue.reps})}`,
        glyph:cue.move,inSession:true,set:{n,load:sg.load,reps:cue.reps}}}
  const cueReps=rec.engineSets?.length?rec.engineSets.map(x=>x.reps).join(", ")
    :rec.load!=null?setSuggestion(ex,1,rec,{},last(ex).find(x=>+x.set===1)).reps??ex.min:null;
  const allZero=rec.targetSets?.length>0&&rec.targetSets.every(/** @param {any} item */(item)=>item.prescription?.rir===0);
  return{target:rec.load!=null?`${recCueLoad(rec)}, ${t(allZero?"focus.cue.reps_zero":"focus.cue.reps",{reps:cueReps})}`:"",
    glyph:verdict,inSession:false}}
/** The recommendation's load said with the Focus cue's verb for its move (#278). */
function recCueLoad(rec){
  const verdict=rxVerdict(rec),move=verdict==="up"||verdict==="down"?verdict:"hold";
  return t(`focus.cue.${move}`,{load:fmtLoad(rec.load),unit:unitLabel()})}
/** The set the Focus cue speaks for: the first one not logged. The draft reopens a set while it is corrected, so that set
 *  is the one the headline and the "Set n target" in the same sheet both name. */
function whyCueSet(ex){
  for(let n=1;n<=sessionSetCount(ex);n++)if(!host.committed().has(`${ex.id}_${n}`))return n;
  return 0}
/* The Why sheet for an adaptive recommendation says only what the engine
   reported: the set it is anchored on and the strength that set shows, the
   effort and reps the target aims at, and the assumptions it loaded with (the
   load steps and any bodyweight it counted). Nothing is recomputed here. */
/** The engine's answer for set n, read once: the Why sheet and the Focus evidence line both say these facts, so the
 *  two always name the same anchor, fatigue and target. */
function engineSetFacts(rec,n=1){
  const item=rec.targetSets?.find(entry=>entry.prescription?.setIndex===n)||rec.targetSets?.[0];
  const result=item?.result;if(!result||item.status!=="recommended")return null;
  const definitions=rec.metricDefinitions||[];
  const loadMetric=definitions.find(metric=>METRIC_FIELD_SEMANTICS.load.includes(metric.semantic));
  const repsMetric=definitions.find(metric=>METRIC_FIELD_SEMANTICS.reps.includes(metric.semantic));
  const anchor=result.historyAnchor||{},projected=result.fatigue?.projectedCapacityKg;
  const fatigued=n>1&&Number.isFinite(projected)&&Number.isFinite(anchor.capacityKg)&&Math.abs(projected-anchor.capacityKg)>0.25;
  const load=loadMetric?result.targets?.[loadMetric.semantic]:null,rawReps=repsMetric?result.targets?.[repsMetric.semantic]:null;
  return{item,result,loadMetric,repsMetric,anchor,projected,fatigued,load,
    reps:typeof rawReps==="number"?rawReps:rawReps?.min,rir:item.prescription?.rir}}
function engineWhyRows(ex,rec,n=1){
  const u=unitLabel(),rows=[],facts=engineSetFacts(rec,n);if(!facts)return rows;
  const{result,loadMetric,anchor,projected,load,reps,rir}=facts,assumptions=result.loadingAssumptions||{};
  const cap=Number.isFinite(anchor.capacityKg)?fmtLoad(Math.round(anchor.capacityKg*2)/2):null;
  if(anchor.source==="current_session")rows.push(whyRow("anchor",{text:t("why.engine.anchor_session",
    {set:(anchor.setIndex??0)+1,load:fmtLoad(anchor.displayLoadKg),cap,unit:u})}));
  else if(cap){const sessions=(anchor.sessionIds||[]).length||1;
    const perSide=PER_SIDE_LOAD_SEMANTICS.has(loadMetric?.semantic);
    rows.push(whyRow("anchor",{text:t(sessions===1
      ?perSide?"why.engine.anchor_history_per_side.one":"why.engine.anchor_history.one"
      :perSide?"why.engine.anchor_history_per_side.other":"why.engine.anchor_history.other",
      {n:sessions,load:fmtLoad(anchor.displayLoadKg),cap,unit:u})}))}
  if(facts.fatigued)
    rows.push(whyRow("fatigue",{text:t("why.engine.fatigue",{cap:fmtLoad(Math.round(projected*2)/2),unit:u})}));
  if(load!=null&&reps!=null){
    rows.push(whyRow("target",{text:t(rir!=null?(reps===1?"why.engine.target.one":"why.engine.target.other"):(reps===1?"why.engine.target_norir.one":"why.engine.target_norir.other"),
      {rir:fmt(rir),reps,load:fmtLoad(load),unit:u})}));
    if(Number.isFinite(anchor.displayLoadKg)){
      const diff=load-anchor.displayLoadKg;
      if(diff>1e-9)rows.push(whyRow("delta",{text:t("why.engine.delta_up",{delta:fmtLoad(diff),from:fmtLoad(anchor.displayLoadKg),to:fmtLoad(load),unit:u})}));
      else if(diff<-1e-9)rows.push(whyRow("delta",{text:t("why.engine.delta_down",{delta:fmtLoad(-diff),from:fmtLoad(anchor.displayLoadKg),to:fmtLoad(load),unit:u})}));
      else rows.push(whyRow("delta",{text:t("why.engine.delta_hold",{load:fmtLoad(load),unit:u})}))}}
  const codes=Array.isArray(result.reasonCodes)?result.reasonCodes:[];
  if(codes.includes("rep_range_expanded")&&result.repRange)
    rows.push(whyRow("reason_expanded",{text:t("why.engine.reason_expanded",{min:result.repRange.min,max:result.repRange.max})}));
  if(codes.includes("anchor_jump_clamped")||codes.includes("jump_clamped"))
    rows.push(whyRow("reason_clamped",{text:t("why.engine.reason_clamped")}));
  const anchorSet=engineAnchorSet(rec,facts);
  const rirCap=window.RepForgeProgression?.RIR_CREDIT_CAP??5;
  if(codes.includes("rir_credit_capped")||(anchorSet&&Number.isFinite(anchorSet.rir)&&anchorSet.rir>rirCap))
    rows.push(whyRow("reason_rir_cap",{text:t("why.engine.reason_rir_cap",{cap:fmt(rirCap)})}));
  const loads=(assumptions.availableLoadsKg||[]).slice().sort((a,b)=>a-b);
  const steps=loads.slice(1).map((value,index)=>Math.round((value-loads[index])*1000)/1000).filter(step=>step>0);
  // A ladder (the dumbbell rack) has two step sizes: say both and where the larger one starts.
  const sizes=[...new Set(steps)],change=steps.findIndex(step=>step!==steps[0]);
  const ladder=sizes.length===2&&change>0&&steps.slice(change).every(step=>step===steps[change]);
  if(ladder)rows.push(whyRow("step",{text:t("why.engine.step_ladder",{small:fmtLoad(steps[0]),at:fmtLoad(loads[change]),large:fmtLoad(steps[change]),unit:u})}));
  else if(steps.length)rows.push(whyRow("step",{text:t("why.engine.step",{step:fmtLoad(Math.min(...steps)),unit:u})}));
  if(assumptions.bodyweightContributionEnabled&&assumptions.bodyweightContributionKg>0){
    if(loadMetric&&["loadPerSideKg","persistentLoadPerSideKg"].includes(loadMetric.semantic))
      rows.push(whyRow("per_side_bodyweight",{text:t("why.engine.per_side_bodyweight",{
        load:fmtLoad(result.targets?.[loadMetric.semantic]),unit:u,
        multiplier:assumptions.externalLoadMultiplier,bw:fmtLoad(assumptions.bodyweightContributionKg)})}));
    else rows.push(whyRow("bodyweight",{text:t("why.engine.bodyweight",{bw:fmtLoad(assumptions.bodyweightContributionKg),unit:u})}))}
  // A per-side lift that counts no bodyweight still says how its total is reached (owner, 2026-11-05).
  else if(loadMetric&&["loadPerSideKg","persistentLoadPerSideKg"].includes(loadMetric.semantic)&&assumptions.externalLoadMultiplier>1)
    rows.push(whyRow("per_side",{text:t("why.engine.per_side",{
      load:fmtLoad(result.targets?.[loadMetric.semantic]),unit:u,multiplier:assumptions.externalLoadMultiplier})}));
  return rows}
function addStandingBlock(model,standing){
  if(!standing)return;
  const e=standing.evidence;
  const vars={sessions:e.sessions,sessionWord:tp(e.sessions,"session"),
    weeks:Math.floor((e.gapDays||0)/7),checks:e.checks};
  const lines=standing.reasons.map(reason=>({reason,text:t(`why.standing.${reason}`,vars)}));
  if(standing.word==="solid")lines.push({text:t("why.standing.evidence",vars)});
  model.blocks.push({leadKey:"engine-standing",lead:t("why.lead.standing"),text:standingWord(standing),lines})}
function engineWhyModel(ex,rec,model,head,partial){
  const n=head.inSession&&head.set?head.set.n:1,rows=engineWhyRows(ex,rec,n),take=kind=>rows.find(row=>row.kind===kind);
  const prev=last(ex).filter(x=>+x.load>0),u=unitLabel(),performed=whyPerformedText(prev,u);
  const block=(leadKey,lead,text)=>{if(text)model.blocks.push({leadKey,lead,text})};
  block("engine-anchor",t("why.lead.engine_anchor"),[performed,partial||take("anchor")?.text,take("fatigue")?.text].filter(Boolean).join(" "));
  if(partial)block("partials-rule",t("partials.rule_title"),t("partials.rule"));
  block("engine-target",t(n>1?"why.lead.set2":"why.lead.engine_target",{n}),[take("delta")?.text,take("target")?.text].filter(Boolean).join(" "));
  block("engine-assumptions",t("why.lead.engine_assumptions"),
    [take("step")?.text,take("per_side")?.text,take("per_side_bodyweight")?.text,take("bodyweight")?.text,
      take("reason_expanded")?.text,take("reason_clamped")?.text,take("reason_rir_cap")?.text].filter(Boolean).join(" "));
  addStandingBlock(model,targetStanding(rec,n));
  // What the lift's test sets say (Plan 077, OD-22), in words and only once there is one: a tendency only when it moved
  // this suggestion, together with the numeric shift applied.
  const cal=rec.calibration;
  if(cal?.n>0){
    const key=cal.state==="under"?(cal.moved?"why.calibration.under":null):cal.state==="over"?(cal.moved?"why.calibration.over":null)
      :cal.state==="calibrated"?"why.calibration.calibrated":"why.calibration.uncalibrated";
    if(key){
      const shift=(cal.moved&&Number.isFinite(cal.delta)&&Math.abs(cal.delta)>0)
        ?t("why.calibration.shift",{shift:`${cal.delta>0?"+":"-"}${fmt(Math.round(Math.abs(cal.delta)*10)/10)}`})
        :"";
      block("engine-calibration",t("why.lead.calibration"),[t(key),shift].filter(Boolean).join(" "))}}
  if(prev.length){model.calc.push({group:t("why.calc.last",{date:shortDate(prev[0].date)})});
    prev.forEach((x,i)=>model.calc.push({k:t("why.calc.set",{n:i+1}),v:`${fmtLoad(x.load)} × ${performedRepsMarked(x.reps,partialCount(x))}`,rir:effortOrRirLabel(x.rir)}));
    model.evidence=t("why.evidence",{n:1,date:shortDate(prev[0].date)})}
  return model}
function whySheetModel(ex,surface="focus"){
  const rec=recommendation(ex),u=unitLabel();
  const head=whyHeadline(ex,rec,surface),glyph=head.glyph;
  // The headline already names its move. The decision line speaks only once the session has moved the target, and then
  // it is said as the previous session's decision, never as today's verdict.
  const model={target:head.target,
    decision:head.inSession&&rec.label?t("why.decision_before",{label:rec.label}):"",glyph,blocks:[],calc:[],evidence:""};
  const n=head.inSession&&head.set?head.set.n:1;
  const partial=surface==="focus"?currentPartialEvidence(ex,n,rec,{marked:true}):null;
  if(partial){
    if(rec.status==="manual"){
      model.blocks.push({leadKey:"partials",lead:t("why.lead.engine_anchor"),text:partial});
      model.blocks.push({leadKey:"partials-rule",lead:t("partials.rule_title"),text:t("partials.rule")})}
    const facts=engineSetFacts(rec,n);
    if(facts?.reps!=null&&facts.load!=null)model.target=t("partials.target",{reps:facts.reps,load:fmtLoad(facts.load),unit:u})}
  const block=(leadKey,lead,text,label)=>model.blocks.push({leadKey,lead,text,...(label?{label}:{})});
  if(rec.status==="manual"){block("manual","",t("why.manual"));addStandingBlock(model,targetStanding(rec));return model}
  if(rec.status==="configuration_required"&&rec.reasonCodes?.includes("execution_context_required")){
    block("setup","",t("why.setup.execution_mode"));
    addStandingBlock(model,targetStanding(rec));return model}
  if(rec.status==="configuration_required"&&rec.reasonCodes?.includes("per_side_convention_required")){
    const slotId=String(ex?.slotId||ex?.id||"");
    const slot=(host.getState().programMeta?.programDefinition?.days||[]).flatMap(day=>day.slots||[]).find(item=>item?.id===slotId);
    const mode=slot?.executionMode;
    if(mode==="bilateral"||mode==="unilateral")
      block("setup","",t("why.setup.per_side",{mode:t(`why.setup.mode.${mode}`)}));
    addStandingBlock(model,targetStanding(rec));return model}
  return engineWhyModel(ex,rec,model,head,partial)}
function whyCalcHtml(calc){
  return calc.map(c=>c.group?`<p class="whycalc__group">${esc(c.group)}</p>`
    :c.text?`<p class="whycalc__text">${c.k?`<span class="whycalc__k">${esc(c.k)}</span> `:""}${partialMarkup(c.v)}</p>`
    :`<div class="whycalc__row${c.sum?" whycalc__row--sum":""}"><span class="whycalc__k">${esc(c.k)}</span>`+
      `<span class="whycalc__v">${partialMarkup(c.v)}${c.rir?`<em>${esc(c.rir)}</em>`:""}</span>`+
      `${c.sub?`<small class="whycalc__sub">${esc(c.sub)}</small>`:""}</div>`).join("")}
function renderWhySheet(model){
  const target=$("#whyTarget");if(target){target.innerHTML=model.target?`${verdictMarkHtml(model.glyph)}<span>${esc(model.target)}</span>`:"";target.classList.toggle("hidden",!model.target)}
  const decision=$("#whyDecision");if(decision){decision.textContent=model.decision;decision.classList.toggle("hidden",!model.decision)}
  const body=$("#whyBody");
  if(body){
    body.innerHTML=model.blocks.map(b=>
      `<div class="whysheet__block" data-lead="${esc(b.leadKey)}">${b.label?`<p class="whysheet__lab">${esc(b.label)}</p>`:""}`+
      `${b.lead?`<b class="whysheet__lead">${esc(b.lead)}</b>`:""}<p class="whysheet__text">${partialMarkup(b.text)}</p>`+
      (b.lines||[]).map(line=>`<p class="whysheet__text"${line.reason?` data-standing-reason="${esc(line.reason)}"`:""}>${partialMarkup(line.text)}</p>`).join("")+`</div>`).join("")+
      (model.calc.length
        ?`<button type="button" class="whysheet__disc" data-why-calc aria-expanded="false" aria-controls="whyCalc"><span>${esc(t("why.calc"))}</span><span class="chevron is-down" aria-hidden="true"></span></button>`+
         `<div class="whycalc" id="whyCalc" aria-hidden="true">${whyCalcHtml(model.calc)}</div>`:"");
    const disc=body.querySelector("[data-why-calc]"),panel=body.querySelector("#whyCalc");
    if(disc&&panel)disc.onclick=()=>{
      const open=disc.getAttribute("aria-expanded")!=="true";
      setDisclosure(disc,panel,open);
      disc.querySelector("span").textContent=t(open?"why.calc_hide":"why.calc");
      const chev=disc.querySelector(".chevron");if(chev)chev.classList.toggle("is-down",!open)}}
  const evidence=$("#whyEvidence");if(evidence){evidence.textContent=model.evidence;evidence.classList.toggle("hidden",!model.evidence)}}

function openWhySheetFor(ex,opener,{surface=opener?.closest?.("#exDetail")?"exercise":"focus",measure=true}={}){
  const sheet=$("#whySheet"),scrim=$("#whyScrim");
  if(!sheet||!ex)return;
  // A browser-revealed Why target can leave the underlying window between text blocks.
  if(surface==="focus")sizeFocusCard(focusCard());
  // Focus is the only workout-logging surface; the exercise page is the other opener.
  if(measure)captureEvent("recommendation_explained",{surface});
  renderWhySheet(whySheetModel(ex,surface));
  const whyTitle=$("#whyTitle");if(whyTitle)whyTitle.textContent=t("why.title");
  openSheet(sheet,{initialFocus:$("#whyClose"),returnFocus:opener,onEscape:closeWhySheet,scrim})}
function closeWhySheet(){
  const sheet=$("#whySheet");
  if(!modalShown(sheet))return Promise.resolve(false);
  return closeModal(sheet)}
    return { openWhySheet, openWhySheetFor, closeWhySheet, whySheetModel, whyList, engineWhyRows, engineSetFacts,
      setsTargetLine, recCueLoad };
  }

  root.TauriferWhySheet = Object.freeze({ create });
})(typeof window !== "undefined" ? window : globalThis);
