/* Warm-up model (Plan 088 W22): what Prelude suggests, what Focus draws for it, why, and what a finished session teaches
   (Plan 085). The policy (warmup-suggestions.js) is pure; the commands that write the draft stay in app.js. */
(function (root, create) {
  root.TauriferWarmupUi = Object.freeze({ create });
})(window, /** @param {WarmupHost} host */ function create(host) {
  "use strict";
  const {
    $, t, esc, fmt, fmtLoad, unitLabel, shortDate, exerciseDisplayName, muscleListLabel, executionModeForLogRow,
    hydrateWorkoutDraft, loadDraft, last, fromDisplay, parseDec, isLb, setFieldVals, recommendation, dumbbellLadderKg,
    rawExercise, rawCatalogObject, focusActiveSet, focusRamp, availableLoadsKg, draftSetTouched, hasPendingField,
    cloneSnapshot, focusCard, sessionExercise, warmupExerciseById, WorkoutDraft, WarmupPolicy,
    resetWarmupLearning, renderWorkout, openSheet, closeWhySheet,
  } = host;
  /* Browser suites that are not about warm-ups start every context with Prelude off (test/browser.mjs, `warmups: "live"` opts in),
     the way they start with the guides read: a lift with history would otherwise open on its warm-up instead of its first set. */
  const warmupOn=()=>!!WarmupPolicy&&typeof window.RepForgeStartingLoads?.equipmentIndex==="function"&&window.__repforgePreludeOff!==true;
  const WARMUP_LOAD_SEMANTICS=["loadKg","assistanceKg","loadPerSideKg","persistentLoadPerSideKg"];
  const WARMUP_MAX_STEPS=6;
  /** The share of the body above which an external-load lift counts as bodyweight-dominant (weighted pull-ups, dips, back
   *  extensions): no automatic suggestion, the lifter's own Add one stays. A squat (0.759) or hack squat (0.537) is below it. */
  const WARMUP_BODYWEIGHT_COEFFICIENT=0.85;
  const warmupMaterialBodyweight=(/** @type {any} */ convention,/** @type {any} */ coefficient)=>convention==="bodyweight"||convention==="assistance"||
    (Number.isFinite(coefficient)&&coefficient>=WARMUP_BODYWEIGHT_COEFFICIENT);
  /** The movement a logged step was done as: steps follow the movement they were logged under, not the slot. */
  const warmupStepMovement=/** @param {any} step */ step=>{const performed=step.completion?.performed;return String(performed?.libraryId||performed?.movementId||"")};
  /** The record's steps that belong to the movement now performed: its pending ones and what was logged as it. A swap
   *  freezes the other movement's steps; they stay in History and in Exercise actions but never in this exercise's cue. */
  const warmupStepsFor=(/** @type {any} */ record,/** @type {any} */ lift)=>record?record.steps.filter(/** @param {any} step */ step=>warmupPending(step)||(!!lift&&warmupStepMovement(step)===lift.id)):[];
  const warmupPending=/** @param {any} step */ step=>step.completion==="pending";
  function warmupMuscleKey(/** @type {any} */ primary){
    const first=String(primary||"").split(",")[0].trim();
    return first&&host.ProgramEntry?.isCanonicalMuscleAttribution?.(first)?first.toLowerCase():null}
  /** The performed lift a draft exercise stands for now: its movement, metric composition and comparable identity. */
  function warmupLift(/** @type {any} */ de){
    if(!de||!Array.isArray(de.setOrder))return null;
    const first=de.setOrder.map(/** @param {any} id */ id=>de.sets[id]).find(/** @param {any} set */ set=>set.role==="working"&&!set.origin);
    if(!first||!Array.isArray(first.programmed?.metrics))return null;
    const performed=de.substitution?.replacement||{libraryId:de.libraryId,movementId:de.programmed?.movementId,
      displayName:de.displayName,primary:de.programmed?.primary};
    const id=String(performed.libraryId||performed.movementId||"");
    if(!id)return null;
    const programmed={...de.programmed,...first.programmed};
    const mode=executionModeForLogRow({performedLibraryId:id,loadingContext:programmed.loadingContext||{}});
    return{id,performed,first,programmed,semantics:first.programmed.metrics.map(/** @param {any} metric */ metric=>metric.semantic),
      key:JSON.stringify(["w1",id,programmed.equipmentId??null,programmed.metricIds||[],programmed.loadingConvention??null,mode??null]),
      muscle:warmupMuscleKey(performed.primary)}}
  /** A completed working set's lift, for the already-warm context. */
  function warmupCompletedLifts(){
    const out=[];
    for(const exId of host.activeWorkoutDraft?.exerciseOrder||[]){
      const de=host.activeWorkoutDraft.exercises[exId];
      if(!de||de.status==="skipped")continue;
      const lift=warmupLift(de);if(!lift)continue;
      for(const setId of de.setOrder){
        const set=de.sets[setId];
        if(set.role!=="working"||set.origin||set.completion==="pending")continue;
        const completedAt=Date.parse(set.completion.completedAt);
        if(Number.isFinite(completedAt))out.push({liftKey:lift.key,movementId:lift.id,primaryMuscle:lift.muscle,
          sessionId:host.activeWorkoutDraft.draftId,completedAt})}}
    return out}
  let /** @type {any} */ warmupObservationMemo={log:null,map:null,value:[]};
  /** The saved observations the policy may read, resolved against the live rows (memoized on the two references). */
  function warmupSavedObservations(){
    if(warmupObservationMemo.log!==host.state.log||warmupObservationMemo.map!==host.state.warmupObservations)
      warmupObservationMemo={log:host.state.log,map:host.state.warmupObservations,
        value:WorkoutDraft.resolveWarmupObservations(host.state.warmupObservations,host.state.log)};
    return warmupObservationMemo.value}
  const warmupResetGeneration=/** @param {any} liftKey */ liftKey=>host.state.warmupPreferences?.[liftKey]?.resetGeneration??null;
  /** The first working set's offered load, in kg. A load the lifter typed is not an offer: with none offered there is no suggestion. */
  function warmupWorkLoadKg(/** @type {any} */ ex,/** @type {any} */ lift){
    const draft=hydrateWorkoutDraft(),previous=last(ex);
    // What the first set's shelf offers: the engine's suggestion, else the previous session's set (setFieldVals' own order).
    const shown=fromDisplay(parseDec(setFieldVals(ex,1,recommendation(ex),draft,previous).kgVal));
    if(shown>0)return shown;
    // A per-side row keeps its load in its metric values, not in the flat field the shelf reads.
    const old=previous.find(/** @param {any} item */ item=>item.set===1)||previous.at(-1),facts=old?WorkoutDraft.warmupRowFacts(old):null;
    return facts?.loadKg>0?facts.loadKg:null}
  /** How many more steps a record can take: the step cap less what is logged, and the ordinals that remain. */
  function warmupRoom(/** @type {any} */ record){
    const used=record?record.steps.filter(/** @param {any} step */ step=>!warmupPending(step)).length:0;
    return Math.max(0,Math.min(WARMUP_MAX_STEPS-used,WARMUP_MAX_STEPS+1-(record?.nextOrdinal??1)))}
  /** A dumbbell lift's rungs, resolved from the performed lift (the substitute's, once swapped), or null. */
  function warmupLadder(/** @type {any} */ de){
    const lift=warmupLift(de);
    return lift?dumbbellLadderKg(lift.performed.libraryId||lift.id,lift.programmed.equipmentId):null}
  /** What the equipment is, in the policy's words, and the one bar this app knows (the 20 kg barbell, in kilograms). */
  function warmupEquipment(/** @type {any} */ lift){
    const exercise=rawExercise(lift.id),chosen=lift.programmed.equipmentId?rawCatalogObject(lift.programmed.equipmentId):null;
    const names=(chosen?[chosen]:(exercise?.resistanceEquipmentGroupIds||[]).map(/** @param {any} id */ id=>rawCatalogObject(id)))
      .map(/** @param {any} entry */ entry=>entry?.name).filter(Boolean);
    const index=window.RepForgeStartingLoads.equipmentIndex({exercise,lookup:rawCatalogObject,equipmentName:chosen?.name||null});
    const equipmentKind=index===0||index===1?"barbell":index===2?"dumbbell":index===3?"machine":null;
    const standardBar=index===0&&names.length>0&&names.every(/** @param {any} name */ name=>/^Barbell( and weight plates)?$/.test(String(name)));
    return{equipmentKind,barKg:standardBar&&!isLb()&&lift.programmed.loadingConvention==="external"?20:null}}
  /** Whether manual preparation or Find your weight already owns this exercise: Prelude gives way to it. */
  function warmupPreempted(/** @type {any} */ ex,/** @type {any} */ de){
    if(de.setOrder.some(/** @param {any} id */ id=>de.sets[id].role==="warmup"||de.sets[id].origin==="ramp"||de.sets[id].calibration))return true;
    const n=focusActiveSet(ex);
    return n>0&&!!focusRamp(ex,n,recommendation(ex))}
  /** The policy's answer for this exercise now, or null when Prelude does not apply. */
  function warmupSuggest(/** @type {any} */ ex){
    const de=host.activeWorkoutDraft?.exercises?.[ex.id];
    const lift=de?warmupLift(de):null;if(!lift)return null;
    const workLoadKg=warmupWorkLoadKg(ex,lift),{equipmentKind,barKg}=warmupEquipment(lift);
    const input={liftKey:lift.key,movementId:lift.id,primaryMuscle:lift.muscle,sessionId:host.activeWorkoutDraft.draftId,now:Date.now(),
      workLoadKg,availableLoadsKg:availableLoadsKg(lift.performed.libraryId||lift.id,lift.programmed.equipmentId),equipmentKind,barKg,
      loadingConvention:lift.programmed.loadingConvention,metricSemantics:lift.semantics,
      hasMaterialBodyweight:warmupMaterialBodyweight(lift.programmed.loadingConvention,lift.programmed.loadingContext?.bodyweightCoefficient),
      completedWorkingLifts:warmupCompletedLifts(),observations:warmupSavedObservations(),resetGeneration:warmupResetGeneration(lift.key)};
    let result=WarmupPolicy.suggestWarmups(input);
    // What a swap froze counts against the step cap and the ordinals, so what is offered can always be stored.
    const room=warmupRoom(de.warmupPrelude);
    if(result.suggestions.length>room)result={...result,suggestions:result.suggestions.slice(0,room)};
    return{lift,input,result,equipmentKind,workLoadKg}}
  function warmupFirstSetTouched(/** @type {any} */ de){
    const first=de.setOrder.map(/** @param {any} id */ id=>de.sets[id]).find(/** @param {any} set */ set=>set.role==="working"&&!set.origin);
    return !!first&&(draftSetTouched(first)||hasPendingField(`${de.exerciseInstanceId}_${first.ordinal}_effort`))}
  /** The captured plan a draft command stores: the policy's answer and the context it answered. */
  function warmupPlanOf(/** @type {any} */ {result,equipmentKind,workLoadKg}){
    return{reason:result.reason,suggestions:result.suggestions.map((/** @type {any} */ {loadKg,reps,platesPerSideKg})=>({loadKg,reps,platesPerSideKg:platesPerSideKg??null})),
      manualAllowed:result.manualAllowed,equipmentKind,workLoadKg:workLoadKg>0?workLoadKg:null,capturedAt:new Date().toISOString(),
      evidence:cloneSnapshot(result.evidence)}}
  const warmupKg=/** @param {any} value */ value=>{const n=Number(value);return Number.isFinite(n)?n:NaN};
  function warmupMetricOf(/** @type {any} */ composition,/** @type {any} */ kind){
    const metrics=composition?.metrics||[];
    return kind==="load"?metrics.find(/** @param {any} metric */ metric=>WARMUP_LOAD_SEMANTICS.includes(metric.semantic))||null
      :metrics.find(/** @param {any} metric */ metric=>metric.semantic==="reps"||metric.semantic==="repsPerSide")||null}
  /** One step as the card reads it: the canonical load (kg) and reps from its stored values, with its place in the rail. */
  function warmupStepFacts(/** @type {any} */ step,/** @type {any} */ composition){
    const comp=warmupPending(step)?composition:step.completion.composition;
    const load=warmupMetricOf(comp,"load"),reps=warmupMetricOf(comp,"reps");
    return{step,composition:comp,loadMetric:load,repsMetric:reps,
      loadKg:load?warmupKg(step.values[load.id]):NaN,reps:reps?warmupKg(step.values[reps.id]):NaN}}
  /** Everything Focus draws for an exercise's preparation. `stage`: "warm" (the cue is the warm-up), "summary" (logged, one
   *  quiet W row), "suppressed" (the quiet row with Add one), or null (nothing to show). A peek copy reads the same way and
   *  never writes. */
  /* One render asks for the same exercise's view several times (cue, ledger, shelf, and each neighbour): it is computed once for
     the draft, the saved host.state and the minute it was asked in, and recomputed when any of them changes. */
  let /** @type {any} */ preludeMemo={key:null,views:new Map()};
  function preludeView(/** @type {any} */ ex){
    if(!warmupOn()||!host.activeWorkoutDraft)return null;
    const key=[host.activeWorkoutDraft,host.state,host.state.log,host.state.warmupObservations,host.state.warmupPreferences,host.state.settings,Math.floor(Date.now()/60000),!!host.focusEdit];
    if(!preludeMemo.key||preludeMemo.key.some((/** @type {any} */ part,/** @type {any} */ index)=>part!==key[index]))preludeMemo={key,views:new Map()};
    if(!preludeMemo.views.has(ex.id))preludeMemo.views.set(ex.id,computePreludeView(ex));
    return preludeMemo.views.get(ex.id)}
  function computePreludeView(/** @type {any} */ ex){
    if(!warmupOn()||!host.activeWorkoutDraft)return null;
    const de=host.activeWorkoutDraft.exercises?.[ex.id];
    if(!de||de.status!=="active")return null;
    const record=de.warmupPrelude||null;
    const liftNow=warmupLift(de),mine=warmupStepsFor(record,liftNow);
    const logged=mine.filter(/** @param {any} step */ step=>!warmupPending(step));
    // Work has started once a working set is logged, or the lifter has begun entering the first one: its shelf is theirs then.
    const workStarted=de.setOrder.some(/** @param {any} id */ id=>de.sets[id].role==="working"&&!de.sets[id].origin&&
      (de.sets[id].completion!=="pending"||de.sets[id].performed))||
      (!record?.steps.some(/** @param {any} step */ step=>!warmupPending(step))&&warmupFirstSetTouched(de));
    const /** @type {any} */ view={ex,de,record,logged,workStarted,stage:null,steps:[],current:-1,plan:null,suggestion:null,composition:record?.composition||null};
    // A swap retired the old plan (it kept only what was logged): the replacement gets a fresh one if it is eligible.
    const autoWarmupsOn=host.state?.settings?.warmupSuggestions!==false;
    const live=autoWarmupsOn&&(!record||record.plan===null)&&!workStarted&&!warmupPreempted(ex,de)?warmupSuggest(ex):null;
    view.suggestion=live;
    if(record?.plan){
      view.plan=record.plan;
      view.steps=mine.map(/** @param {any} step */ step=>({...warmupStepFacts(step,record.composition),stepId:step.stepId,done:!warmupPending(step),pendingStep:warmupPending(step),
        index:warmupSuggestedIndex(record,mine,step)}));
    }else if(live&&live.result.suggestions.length){
      view.plan=warmupPlanOf(live);
      view.composition=warmupCompositionFor(live.lift);
      const loadMetric=warmupMetricOf(view.composition,"load"),repsMetric=warmupMetricOf(view.composition,"reps");
      const kept=logged.map(/** @param {any} step */ step=>({...warmupStepFacts(step,null),stepId:step.stepId,done:true}));
      view.steps=[...kept,...live.result.suggestions.map((/** @type {any} */ item,/** @type {any} */ index)=>({stepId:null,done:false,pendingStep:true,
        loadMetric,repsMetric,loadKg:item.loadKg,reps:item.reps,suggested:item,index,composition:view.composition}))]}
    else if(live){view.plan=warmupPlanOf(live)}
    else if(record)view.plan=record.plan;
    view.current=view.steps.findIndex(/** @param {any} step */ step=>!step.done);
    const skipped=!!record?.skipped;
    if(view.current>=0&&!workStarted&&!skipped)view.stage="warm";
    else if(logged.length)view.stage="summary";
    else if(view.plan?.reason==="suppressed"&&!workStarted&&!skipped&&!(record&&mine.length))view.stage="suppressed";
    return view}
  /** Where a step sits among this plan's suggested steps, for its plate hint: the current movement's own, and not what was logged
   *  under an earlier plan (a frozen step of the other movement, or one logged before this plan was captured). */
  function warmupSuggestedIndex(/** @type {any} */ record,/** @type {any} */ mine,/** @type {any} */ step){
    if(step.source!=="suggested"||!record.plan)return-1;
    const capturedAt=Date.parse(record.plan.capturedAt);
    const ofPlan=/** @param {any} item */ item=>item.source==="suggested"&&(warmupPending(item)||!(Date.parse(item.completion.completedAt)<capturedAt));
    return mine.filter(ofPlan).indexOf(step)}
  /** The metric composition a fresh Prelude would store, so the pre-init view can read its own fields. */
  function warmupCompositionFor(/** @type {any} */ lift){
    const programmed={...lift.programmed};
    return{metrics:lift.first.programmed.metrics,metricIds:programmed.metricIds,metricType:programmed.metricType,
      metricOrigin:programmed.metricOrigin,sourceLibraryId:programmed.sourceLibraryId,loadingConvention:programmed.loadingConvention}}
  const warmupLoadText=/** @param {any} kg */ kg=>Number.isFinite(kg)?fmtLoad(kg):"—";
  /** The bar a Focus lift is loaded on, plates per side: the 20 kg barbell in kilograms, or null for anything else
   *  (another bar, dumbbells, machines, a per-side load, or pounds, whose plates the policy does not know). */
  function focusPlateBarKg(/** @type {any} */ ex){
    if(isLb())return null;
    const lift=warmupLift(host.activeWorkoutDraft?.exercises?.[ex.id]);
    if(!lift)return null;
    try{return warmupEquipment(lift).barKg}catch{return null}}
  /** A working load as plates per side, only when it decomposes exactly on that bar. */
  function focusPlateText(/** @type {any} */ barKg,/** @type {any} */ value){
    const kg=parseDec(value);
    if(barKg==null||!(kg>0))return"";
    const plates=window.RepForgeWarmupSuggestions?.platesFor?.(kg,barKg);
    if(!Array.isArray(plates))return"";
    if(!plates.length)return t("prelude.plate_empty");
    return t("prelude.plate_side",{plates:plates.map(p=>fmtLoad(p)).join(" + ")})}
  /** Keep the live card's plate line reading the load the shelf now holds. */
  function syncFocusPlates(value=null){
    const card=focusCard(),line=card?.querySelector(".fx-cue .focus-ex__plates");if(!line)return;
    const base=host.prog.find(card.dataset.ex),ex=base?sessionExercise(base):null,n=ex?focusActiveSet(ex):0;
    const bar=n?focusPlateBarKg(ex):null;if(bar==null)return;
    const load=value??setFieldVals(ex,n,recommendation(ex),loadDraft(),last(ex)).kgVal;
    const text=focusPlateText(bar,load);
    line.textContent=text;line.hidden=!text}
  /** The earlier lift of an already-warm plan, named from the exercise in this workout that was performed as it. */
  function warmupEarlierLiftInfo(/** @type {any} */ view){
    const lift=view.plan?.evidence?.earlierLift;
    const draft=host.activeWorkoutDraft;let name="",primary="";
    for(const id of draft?.exerciseOrder||[]){
      const de=draft.exercises[id],performed=de.substitution?.replacement||de;
      if(String(performed.libraryId||performed.movementId||de.programmed?.movementId||"")===lift?.movementId){
        name=exerciseDisplayName(performed);primary=performed.primary||de.programmed?.primary||"";break}}
    return{name:name||exerciseDisplayName(view.ex),muscle:muscleListLabel(String(primary).split(",")[0]||lift?.primaryMuscle||"")}}
  /** The "once more" notice for a warm-up that was changed, only when the policy can classify the complete change. */
  function warmupEditToast(/** @type {any} */ record,/** @type {any} */ stepId,/** @type {any} */ suggestionIndex,/** @type {any} */ before){
    if(!warmupOn()||!record.plan||record.plan.evidence.liftKey==null)return"";
    const index=warmupStepsFor(record,warmupLift(host.activeWorkoutDraft.exercises[before.ex.id])).findIndex(/** @param {any} item */ item=>item.stepId===stepId);if(index<0)return"";
    const ex=before.ex,lift=warmupLift(host.activeWorkoutDraft.exercises[ex.id]);if(!lift)return"";
    const steps=[],liftNow=warmupLift(host.activeWorkoutDraft.exercises[before.ex.id]),mine=warmupStepsFor(record,liftNow);
    for(const item of mine){
      const facts=warmupStepFacts(item,record.composition);
      if(!(facts.reps>0)||(facts.loadMetric&&!(facts.loadKg>0)))return"";
      steps.push({...(warmupPending(item)?{}:{setId:item.stepId}),loadKg:facts.loadKg,reps:facts.reps})}
    if(steps.some(item=>!(item.loadKg>0)))return"";
    const preview=WarmupPolicy.previewWarmupEdit({suggestion:{reason:record.plan.reason,suggestions:record.plan.suggestions,
      manualAllowed:record.plan.manualAllowed,evidence:record.plan.evidence},steps,loggedStepIndex:index,sessionId:host.activeWorkoutDraft.draftId,
      now:Date.now(),resetGeneration:warmupResetGeneration(lift.key),observations:warmupSavedObservations(),
      availableLoadsKg:availableLoadsKg(lift.performed.libraryId||lift.id,lift.programmed.equipmentId)});
    if(!preview.onceMore)return"";
    return preview.kind==="step"
      ?t("prelude.toast.edit_step",{load:fmtLoad(preview.step.loadKg),reps:fmt(preview.step.reps)}):t("prelude.toast.edit_sequence")}
  /* ---- Why this warm-up ---- */
  function warmupSequenceText(/** @type {any} */ view){
    const unit=unitLabel(),steps=view.steps.length?view.steps:(view.plan?.suggestions||[]).map(/** @param {any} item */ item=>({loadKg:item.loadKg,reps:item.reps}));
    const sets=steps.map(/** @param {any} step */ step=>("loadMetric" in step&&!step.loadMetric)?`${fmt(step.reps)}`:`${warmupLoadText(step.loadKg)} × ${fmt(step.reps)}`).join(", ");
    // With no work load to aim at there is no "then …": the sequence is just the steps.
    if(!(view.plan.workLoadKg>0))return steps.length?sets:"";
    const load=warmupLoadText(view.plan.workLoadKg);
    return steps.length?t("prelude.why.sequence",{sets,load,unit}):t("prelude.why.sequence_none",{load,unit})}
  function warmupWhyModel(/** @type {any} */ view){
    const reason=view.plan.reason,evidence=view.plan.evidence||{},blocks=[];
    const lift=exerciseDisplayName(view.ex),unit=unitLabel(),loads=(view.plan.suggestions||[]).map(/** @param {any} item */ item=>fmtLoad(item.loadKg));
    const sets=(view.plan.suggestions||[]).map(/** @param {any} item */ item=>`${fmtLoad(item.loadKg)} × ${fmt(item.reps)}`).join(", ");
    let source,decision;
    if(reason==="learned"){decision=t("prelude.why.decision.learned");source=t("prelude.why.source.learned",{sets:`${sets} ${unit}`})}
    else if(reason==="already-warm"){
      const earlier=warmupEarlierLiftInfo(view),minutes=Math.max(1,Math.round((evidence.earlierLift?.elapsedMs||0)/60000));
      decision=t("prelude.why.decision.warm");source=t("prelude.why.source.warm",{muscle:earlier.muscle,minutes,lift:earlier.name})}
    else if(reason==="suppressed"){decision=t("prelude.why.decision.skips");source=t("prelude.why.source.suppressed")}
    else{decision=t("prelude.why.decision.first");source=t("prelude.why.source.baseline")}
    blocks.push({lead:t("prelude.why.source_head"),text:source});
    blocks.push({reset:true});
    // "How it learns. Log the same change twice…": the sentence's first clause is its bold lead.
    for(const key of ["prelude.why.learning","prelude.why.exclusions"]){
      const line=t(key),cut=line.indexOf(". ");
      blocks.push(cut>0?{lead:line.slice(0,cut),text:line.slice(cut+2)}:{lead:"",text:line})}
    const sessions=(evidence.sessions||[]).length,dates=(evidence.sessions||[]).map(/** @param {any} item */ item=>item.savedAt).filter(Number.isFinite).sort((/** @type {any} */ a,/** @type {any} */ b)=>a-b);
    let footer="";
    if(sessions&&reason==="already-warm")footer=t("prelude.why.evidence_with",{n:sessions,lift:warmupEarlierLiftInfo(view).name});
    else if(sessions)footer=t("prelude.why.evidence",{n:sessions,dates:dates.length>1?`${shortDate(new Date(dates[0]).toISOString().slice(0,10))} – ${shortDate(new Date(dates.at(-1)).toISOString().slice(0,10))}`:shortDate(new Date(dates[0]).toISOString().slice(0,10))});
    return{target:warmupSequenceText(view),decision,blocks,footer,lift}}
  function openWarmupWhySheet(/** @type {any} */ exId,/** @type {any} */ opener){
    const ex=warmupExerciseById(exId);if(!ex)return;
    const view=preludeView(ex);if(!view?.plan)return;
    const sheet=$("#whySheet"),scrim=$("#whyScrim");if(!sheet)return;
    const model=warmupWhyModel(view);
    $("#whyTitle").textContent=t("prelude.why.title");
    const target=$("#whyTarget");if(target){target.innerHTML=`<span>${esc(model.target)}</span>`;target.classList.toggle("hidden",!model.target)}
    $("#whyDecision").textContent=model.decision;
    const body=$("#whyBody");
    if(body){
      // The reset follows the source so it is in view at the medium detent; the rest of the explanation scrolls below it.
      body.innerHTML=model.blocks.map(block=>block.reset
        ?`<button type="button" class="whysheet__disc" data-wu-reset="${esc(exId)}"><span>${esc(t("prelude.why.reset",{lift:model.lift}))}</span></button>`
        :`<div class="whysheet__block">${block.lead?`<b class="whysheet__lead">${esc(block.lead)}</b>`:""}<p class="whysheet__text">${esc(block.text)}</p></div>`).join("");
      body.querySelector("[data-wu-reset]").onclick=async()=>{
        const done=await resetWarmupLearning(exId);
        if(done){await closeWhySheet();renderWorkout()}}}
    const evidence=$("#whyEvidence");if(evidence){evidence.textContent=model.footer;evidence.classList.toggle("hidden",!model.footer)}
    openSheet(sheet,{initialFocus:$("#whyClose"),returnFocus:opener,onEscape:closeWhySheet,scrim})}
  /* ---- Saving: what one finished session teaches ---- */
  /** The observations a finished workout adds, one per comparable lift: the first eligible occurrence with completed work. */
  function warmupObservationsForSave(/** @type {any} */ draft,/** @type {any} */ rows,/** @type {any} */ finishedAt){
    const /** @type {any} */ out={},seen=new Set(),savedAt=Date.parse(finishedAt);
    if(!warmupOn()||!Number.isFinite(savedAt))return null;
    const saved=warmupSavedObservations();
    for(const exId of draft.exerciseOrder){
      const de=draft.exercises[exId],record=de?.warmupPrelude;
      if(!record?.plan||de.status==="skipped")continue;
      const liftKey=record.plan.evidence.liftKey;
      if(!liftKey||seen.has(liftKey))continue;
      const work=rows.filter(/** @param {any} row */ row=>row.exerciseId===exId&&!row.warmup&&row.origin!=="ramp").sort((/** @type {any} */ a,/** @type {any} */ b)=>a.set-b.set)[0];
      if(!work)continue;
      seen.add(liftKey);
      if(record.steps.some(warmupPending))continue;
      // Only what was logged as the movement now performed teaches: a swap's frozen steps belong to the other movement.
      const logged=warmupStepsFor(record,warmupLift(de)).filter(/** @param {any} step */ step=>!warmupPending(step));
      const skipped=record.skipped&&!logged.length;
      if(record.skipped&&logged.length)continue;
      if(!skipped&&!logged.length)continue;
      const steps=logged.map(/** @param {any} step */ step=>{const facts=warmupStepFacts(step,null);
        return{setId:JSON.stringify(["u",exId,step.completion.ordinal]),loadKg:facts.loadKg,reps:facts.reps}});
      const lift=warmupLift(draft.exercises[exId]);
      const resetGeneration=lift?warmupResetGeneration(lift.key):null;
      const classified=WarmupPolicy.classifyWarmupFinish({suggestion:{reason:record.plan.reason,suggestions:record.plan.suggestions,
        manualAllowed:record.plan.manualAllowed,evidence:record.plan.evidence},steps,skipped,sessionId:draft.draftId,
        workingSetId:JSON.stringify(["w",exId,work.set]),savedAt,resetGeneration,observations:saved,
        availableLoadsKg:lift?availableLoadsKg(lift.performed.libraryId||lift.id,lift.programmed.equipmentId):[]});
      const observation=classified.observation;if(!observation)continue;
      const performedKey=String(work.performedLibraryId||work.performedMovementId||"");
      if(!performedKey)continue;
      const entry={v:1,liftKey:observation.liftKey,exerciseId:exId,performedKey,workingOrdinal:work.set,
        warmupOrdinals:logged.map(/** @param {any} step */ step=>step.completion.ordinal),savedAt:observation.savedAt,resetGeneration:observation.resetGeneration,
        decision:observation.decision,workLoadKg:observation.workLoadKg,barKg:observation.barKg,earlierLift:observation.earlierLift,
        stepGrid:observation.stepGrid};
      if(!WorkoutDraft.validateWarmupObservations({[draft.draftId]:{v:1,observations:[entry]}},rows))continue;
      (out[draft.draftId]??={v:1,observations:[]}).observations.push(entry)}
    return Object.keys(out).length?out:null}

  return Object.freeze({
    warmupOn, warmupLift, warmupPending, warmupStepFacts, warmupSuggest, warmupPlanOf, warmupMetricOf,
    warmupCompositionFor, preludeView, warmupLadder, warmupLoadText, focusPlateBarKg, focusPlateText, syncFocusPlates,
    warmupEarlierLiftInfo, warmupEditToast, openWarmupWhySheet, warmupObservationsForSave,
    // Read by the tests only.
    warmupMaterialBodyweight, WARMUP_BODYWEIGHT_COEFFICIENT, warmupRoom, warmupSuggestedIndex, warmupStepsFor,
    warmupEquipment, warmupWorkLoadKg,
  });
});
