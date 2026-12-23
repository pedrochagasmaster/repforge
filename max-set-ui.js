/* ---- Max set (Plan 077 PR 3) ----
 * Before an exercise's last working set, while the rest runs, Taurifer can offer a max set: the lifter guesses how many
 * reps they can do at the set's load, then takes the set to failure. The set is a normal set at 0 reps left; the guess
 * is stored beside it, and its row compares the two. It is offered on everything except the big barbell lifts, at
 * most once a workout, once a lift in 14 days and twice a week, never in a lighter week or right after a 0-RIR set
 * (owner, 2026-11-05). Nothing in the engine reads it yet. */
(function (root, create) {
  root.TauriferMaxSetUi = Object.freeze({ create });
})(window, /** @param {MaxSetUiHost} host */ function create(host) {
  "use strict";
  const {
    $, t, esc, fmt, unitLabel, today, localIsoDate, parseDec, parseCalendarDate, rawExercise, rawCatalogObject,
    draftSetAt, draftSetReps, draftSetRir, sessionExercise, sessionTimingRecord, isProgramDeloadWeek, recommendation,
    last, focusActiveSet, focusCard, reducedMotion, modalShown, liftCalibration, WorkoutDraft, EffortCalibration,
    renderWorkout, dispatchWorkout, hydrateWorkoutDraft, setFieldVals, quietFocus, openModal, closeModal,
    sizeFocusCard, syncRestTab,
  } = host;

  /* "Not now" closes the prompt for that exercise in this workout. */
  const maxSetDeclined=new Set();
  /** @type {MaxSetSheetState | null} */
  let maxSetUi=null;
  /* One lift, one key: the catalog movement it was performed as, else its name. A History row and a draft set agree. */
  /** @param {MaxSetRow | null | undefined} row */
  const maxSetRowKey=row=>String(row?.sourceLibraryId||row?.performedLibraryId||row?.performedName||row?.name||"");
  /** @param {MaxSetDraftExercise} de @param {MaxSetSet} set */
  function maxSetDraftKey(de,set){
    return String(set?.programmed?.sourceLibraryId||de?.substitution?.replacement?.libraryId||de?.libraryId||de?.displayName||"")}
  /** @param {MaxSetDraftExercise} de @param {MaxSetSet} set */
  function maxSetEligibility(de,set){
    const libraryId=set?.programmed?.sourceLibraryId||de?.substitution?.replacement?.libraryId||de?.libraryId||null;
    const exercise=libraryId?rawExercise(libraryId):null;
    const equipmentId=set?.programmed?.equipmentId??null;
    const equipmentName=equipmentId?rawCatalogObject(equipmentId)?.name??null:null;
    return EffortCalibration.eligibility({exercise,lookup:id=>rawCatalogObject(id),equipmentName,
      customName:exercise?"":String(de?.substitution?.replacement?.displayName||de?.displayName||"")})}
  /** Live and saved observations protect the performed movement for its whole calendar day. */
  /** @param {MaxSetDraft} draft @param {unknown} movementId @param {string} date */
  function maxSetPainAllows(draft,movementId,date){
    try{
      if(Object.values(draft.exercises).some(item=>(item.discomfort||[]).some(observation=>
        observation.exerciseId===movementId&&["pain","discomfort"].includes(observation.kind))))return false;
      if(!Object.prototype.hasOwnProperty.call(host.state,"sessionEvents"))return true;
      if(!WorkoutDraft.validateSessionEvents(host.state.sessionEvents)||!Array.isArray(host.state.log))return false;
      /** @param {unknown} value */
      const completionDay=value=>{
        if(typeof value!=="string"&&typeof value!=="number")return null;
        const at=new Date(value);
        if(!Number.isFinite(at.getTime())||typeof value==="string"&&at.toISOString()!==value)return null;
        return localIsoDate(at)};
      const records=new Map(Object.entries(host.state.sessionEvents)
        .filter(([,record])=>record.pain.some(observation=>observation.exerciseId===movementId))
        .map(([session])=>[session,{workout:new Set(),completed:new Set()}]));
      for(const row of host.state.log){
        const record=records.get(String(row.session));if(!record)continue;
        record.workout.add(row.date);
        const completed=completionDay(row.created);if(completed)record.completed.add(completed)}
      for(const [session,record] of records){
        const timing=host.state.sessionTiming?.[session];
        const verified=timing&&sessionTimingRecord(timing.startedAt,timing.completedAt);
        if(verified&&verified.durationSeconds===timing.durationSeconds){
          const completed=completionDay(verified.completedAt);if(completed)record.completed.add(completed)}
        const [workout]=record.workout;
        const workoutDay=record.workout.size===1?parseCalendarDate(workout).value:null;
        if(workoutDay===date||record.completed.has(date))return false;
        if(record.workout.size>1||record.completed.size>1||!workoutDay&&!record.completed.size)return false;
      }
      return true;
    }catch{return false}}
  /** @param {MaxSetSet} set */
  const takesRepGuess=set=>!set.programmed?.metrics||
    set.programmed.metrics.some((/** @type {{semantic:string}} */ metric)=>metric.semantic==="reps"||metric.semantic==="repsPerSide");
  /** The max set Taurifer may offer on this exercise's set n now, or null. */
  /** @param {MaxSetExercise} ex @param {number} n */
  function maxSetCandidate(ex,n){
    /** @type {MaxSetDraft} */
    const draft=host.activeWorkoutDraft;
    if(!EffortCalibration||host.state.settings.maxSetPrompts===false||!draft||!n||draft.session.status!=="active")return null;
    const de=draft.exercises?.[ex.id];if(!de||de.status!=="active")return null;
    const working=de.setOrder.map(id=>de.sets[id]).filter(set=>set.role==="working");
    if(working.length<EffortCalibration.LIMITS.minWorkingSets)return null;
    const set=working.at(-1),before=working.at(-2);
    if(set.ordinal!==n||set.completion!=="pending"||set.calibration||before.completion==="pending")return null;
    // A guess counts reps: a set swapped to a metric movement without them takes none.
    if(!takesRepGuess(set))return null;
    if(maxSetDeclined.has(`${draft.draftId}:${ex.id}`)||isProgramDeloadWeek())return null;
    const top=Number(ex.max);
    if(ex.hasRepTarget!==false&&Number.isFinite(top)&&top>EffortCalibration.LIMITS.maxRepTarget)return null;
    const reps=draftSetReps(before),rir=draftSetRir(before);
    if(rir===0||reps==null)return null;
    const fit=maxSetEligibility(de,set);if(!fit.eligible)return null;
    const inWorkout=Object.values(draft.exercises).reduce((count,item)=>count+Object.values(item.sets).filter(other=>other.calibration).length,0);
    const history=(host.state.log||[]).filter(row=>row?.calibration&&row.effortSource==="failure").map(row=>({exerciseKey:maxSetRowKey(row),date:row.date}));
    const date=draft.program.scheduleDate||today(),key=maxSetDraftKey(de,set);
    if(!EffortCalibration.frequencyAllows({history,today:date,exerciseKey:key,inWorkout}).ok)return null;
    const movement=de.substitution?.replacement||de;
    const movementId=movement.libraryId||movement.movementId||movement.programmed?.movementId||movement.sourceExerciseId;
    // Plan 082 owns both live observations and their saved session projection.
    if(!maxSetPainAllows(draft,movementId,today()))return null;
    const rec=recommendation(ex);
    const now=Date.parse(`${date}T00:00:00Z`);
    const dates=history.filter(row=>row.exerciseKey===key).map(row=>Date.parse(`${row.date}T00:00:00Z`))
      .filter(at=>Number.isFinite(at)&&at<=now);
    const lastCheckDays=dates.length?(now-Math.max(...dates))/86400000:null;
    const request=EffortCalibration.shouldOffer({standing:rec.standing,calibration:rec.calibration,lastCheckDays});
    if(!request.ok)return null;
    const guess=EffortCalibration.prefillGuess(reps,rir);if(!guess)return null;
    const kg=parseDec(setFieldVals(ex,before.ordinal,rec,hydrateWorkoutDraft(),last(ex)).kgVal);
    return{set,before,guess,reps,rir,reason:request.reason,weightedSets:rec.standing?.evidence?.sets??0,press:fit.press,load:Number.isFinite(kg)&&kg>0?`${fmt(kg)} ${unitLabel()}`:""}}
  /** Of the currently safe opportunities, request the lift with the least evidence. Draft order breaks ties. */
  /** @param {MaxSetExercise} ex @param {number} n */
  function maxSetOffer(ex,n){
    const offer=maxSetCandidate(ex,n);if(!offer)return null;
    /** @type {MaxSetDraft} */
    const draft=host.activeWorkoutDraft;
    for(const id of draft.exerciseOrder){
      if(id===ex.id)continue;
      const base=host.prog.find(id);if(!base)continue;
      const de=draft.exercises[id],lastWorking=de?.setOrder.map(key=>de.sets[key]).filter(set=>set.role==="working").at(-1);
      const other=lastWorking?maxSetCandidate(sessionExercise(base),lastWorking.ordinal):null;
      if(other&&(other.weightedSets<offer.weightedSets||other.weightedSets===offer.weightedSets&&
        draft.exerciseOrder.indexOf(id)<draft.exerciseOrder.indexOf(ex.id)))return null;
    }
    return offer}
  /** Use the full invitation only when its rendered width fits beside the clock and dismissal. */
  /** @param {MaxSetNode | null | undefined} shelf */
  function fitMaxSetBar(shelf){
    const button=shelf?.querySelector('[data-tip="max-set"] [data-maxset-guess]');if(!button)return;
    const full=button.querySelector(".resttip__full"),label=button.querySelector(".resttip__label"),style=getComputedStyle(button);
    const available=button.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
    const text=full.offsetWidth<=available?full.textContent:t("maxset.bar_label_short");
    if(label.textContent!==text)label.textContent=text}
  /** The prompt above the shelf while the rest runs (CSS hides it once the rest ends). */
  /** @param {MaxSetExercise} ex @param {number} n @param {boolean} peek */
  function maxSetTipHtml(ex,n,peek){
    if(peek)return"";
    const offer=maxSetOffer(ex,n);if(!offer)return"";
    return maxSetBarHtml()}
  /** The same invitation controls in Focus and the landing's inert phone. */
  function maxSetBarHtml(clock=""){
    const title=t("maxset.bar_label");
    return `<section class="resttip" data-tip="max-set" aria-label="${esc(title)}">${clock}`+
      `<div class="resttip__acts"><button type="button" class="resttip__yes" data-maxset-guess aria-haspopup="dialog" aria-controls="maxSetSheet"><span class="resttip__label">${esc(t("maxset.bar_label_short"))}</span><span class="resttip__full" aria-hidden="true">${esc(title)}</span></button>`+
      `<button type="button" class="resttip__no" data-maxset-no>${esc(t("maxset.not_now"))}</button></div></section>`}

  /** @param {string} exId */
  function declineMaxSet(exId){
    if(host.activeWorkoutDraft)maxSetDeclined.add(`${host.activeWorkoutDraft.draftId}:${exId}`);
    syncRestTab()}
  /** @param {MaxSetNode} tip @param {MaxSetNode} shelf @param {MaxSetExercise} ex */
  function bindMaxSetTip(tip,shelf,ex){
    tip.querySelectorAll("[data-maxset-no]").forEach(b=>b.onclick=()=>{declineMaxSet(ex.id);quietFocus(shelf.querySelector(".saveset"))});
    tip.querySelector("[data-maxset-guess]")?.addEventListener("click",()=>openMaxSetSheet(ex.id))}
  function paintMaxSetGuess(){
    const n=$("#maxSetCount");if(n&&maxSetUi)n.textContent=String(maxSetUi.guess);
    const less=$("#maxSetLess"),more=$("#maxSetMore");
    if(less)less.disabled=!maxSetUi||maxSetUi.guess<=EffortCalibration.LIMITS.minGuess;
    if(more)more.disabled=!maxSetUi||maxSetUi.guess>=EffortCalibration.LIMITS.maxGuess}
  /** @param {string} load @param {string | undefined} reason */
  function maxSetInviteText(load,reason){
    return t("maxset.invite_title")+" "+t(load?"maxset.invite_body":"maxset.invite_body_noload",
      {load,reason:t(reason==="learning"?"maxset.invite_reason_learning":"maxset.invite_reason_recheck")})}
  /** @param {string} exId */
  function openMaxSetSheet(exId){
    const base=host.prog.find(exId),ex=base?sessionExercise(base):null;if(!ex)return;
    const offer=maxSetOffer(ex,focusActiveSet(ex));if(!offer)return;
    const sheet=$("#maxSetSheet"),scrim=$("#maxSetScrim");if(!sheet)return;
    maxSetUi={exId,setId:offer.set.setId,guess:offer.guess.predictedReps,prefill:offer.guess.predictedReps,basis:offer.guess.prefillBasis,phase:"guessing"};
    $("#maxSetTitle").textContent=t(offer.load?"maxset.guess_q":"maxset.guess_q_noload",{load:offer.load});
    $("#maxSetInvite").textContent=maxSetInviteText(offer.load,offer.reason);
    $("#maxSetFrom").textContent=offer.guess.prefillBasis==="reps_rir"
      ?t("maxset.guess_from",{n:offer.before.ordinal,reps:fmt(offer.reps),left:fmt(offer.rir)})
      :t("maxset.guess_from_reps",{n:offer.before.ordinal,reps:fmt(offer.reps)});
    $("#maxSetPress").hidden=!offer.press;
    paintMaxSetGuess();
    sizeFocusCard(focusCard());
    document.body.classList.add("is-sheet-open");
    openModal(sheet,{initialFocus:$("#maxSetStart"),returnFocus:document.activeElement,onEscape:closeMaxSetSheet,scrim,
      delayHide:reducedMotion()?0:280});
    requestAnimationFrame(()=>{sheet.classList.add("is-open");scrim?.classList.add("is-open")})}
  function closeMaxSetSheet({force=false}={}){
    if(!force&&maxSetUi?.phase==="starting")return Promise.resolve(false);
    const sheet=$("#maxSetSheet");maxSetUi=null;
    if(!modalShown(sheet))return Promise.resolve(false);
    return closeModal(sheet)}
  /** @param {number} dir */
  function stepMaxSetGuess(dir){
    if(!maxSetUi||maxSetUi.phase!=="guessing")return;
    const L=EffortCalibration.LIMITS;maxSetUi.guess=Math.min(L.maxGuess,Math.max(L.minGuess,maxSetUi.guess+dir));
    paintMaxSetGuess();
    const n=$("#maxSetCount");if(n)/** @type {any} */ (window).RepForgeMotion?.rollValue?.(n)}
  /** "Use as my last set": the set takes the load of the set before (the guess was made at it) and holds the guess. */
  async function startMaxSetFromSheet(){
    const ui=maxSetUi;if(!ui||ui.phase!=="guessing"||!host.activeWorkoutDraft)return;
    /** @type {MaxSetDraftExercise} */
    const de=host.activeWorkoutDraft.exercises[ui.exId],set=de?.sets?.[ui.setId];
    const before=set?de.setOrder.map(id=>de.sets[id]).find(other=>other.ordinal===set.ordinal-1):null;
    if(!before)return closeMaxSetSheet();
    const at={exerciseInstanceId:ui.exId,setId:ui.setId};
    ui.phase="starting";
    try{
      const result=await dispatchWorkout("startMaxSet",{...at,copyLoadFromSetId:before.setId,calibration:{v:1,predictedReps:ui.guess,
        predictionEdited:ui.guess!==ui.prefill,prefillBasis:ui.basis}});
      if(result.status!=="applied")return;
      // The shelf changes under the sheet, so it reads as a max set the moment the sheet lets go.
      renderWorkout();
    }finally{if(maxSetUi===ui)await closeMaxSetSheet({force:true})}}
  /** @param {string} exId @param {number} n */
  async function cancelMaxSet(exId,n){
    const set=draftSetAt(exId,n);if(!set?.calibration)return;
    const result=await dispatchWorkout("cancelMaxSet",{exerciseInstanceId:exId,setId:set.setId});
    if(result.status==="applied"){maxSetDeclined.add(`${host.activeWorkoutDraft.draftId}:${exId}`);renderWorkout()}}
  /** Under a logged max set: the guess beside what was done, and what the lift's checks now mean for its suggestions
   *  (Plan 077, OD-22): how many more before they count, or that they count now. */
  /** @param {MaxSetRecord} set @param {MaxSetRecommendation} [r] */
  function maxSetResultHtml(set,r){
    const res=set?.completion!=="pending"&&set?.completion?.effortSource==="failure"&&set.calibration
      ?EffortCalibration?.result(set.calibration.predictedReps,draftSetReps(set)):null;
    if(!res)return"";
    const diff=res.error<0?t("maxset.result_more",{n:-res.error}):res.error>0?t("maxset.result_fewer",{n:res.error}):t("maxset.result_same");
    const inputs=r?.progressionInputs,context={equipmentId:set.programmed?.equipmentId??null,loadingConvention:set.programmed?.loadingConvention};
    const est=liftCalibration(inputs?.history||[],context,set.programmed?.metrics,
      [{date:host.activeWorkoutDraft?.program?.scheduleDate||today(),sets:inputs?.currentSession||[]}]);
    const left=EffortCalibration.ESTIMATOR.minChecks-est.n;
    const status=left>0?t(left===1?"maxset.status_wait_one":"maxset.status_wait",{n:left})
      :est.state==="under"||est.state==="over"?t("maxset.status_shifted")
        :est.state==="calibrated"?t("maxset.status_calibrated"):t("maxset.status_varies");
    return `<span class="ledgerline__result"><span class="ledgerline__pair">`+
      `<span>${esc(t("maxset.guessed"))}<b>${esc(fmt(res.guess))}</b></span><span class="ledgerline__arrow" aria-hidden="true">→</span>`+
      `<span>${esc(t("maxset.did"))}<b>${esc(fmt(res.did))}</b></span></span>`+
      `<span class="ledgerline__resline">${esc(`${diff} ${status}`)}</span></span>`}

  /** The guess sheet's own controls, bound once at init. */
  function bindMaxSetSheet(){
    const maxScrim=$("#maxSetScrim");if(maxScrim)maxScrim.onclick=()=>closeMaxSetSheet();
    const maxNo=$("#maxSetNo");if(maxNo)maxNo.onclick=()=>{if(maxSetUi?.phase==="starting")return;const exId=maxSetUi?.exId;closeMaxSetSheet();if(exId)declineMaxSet(exId)};
    const maxStart=$("#maxSetStart");if(maxStart)maxStart.onclick=startMaxSetFromSheet;
    const maxLess=$("#maxSetLess");if(maxLess)maxLess.onclick=()=>stepMaxSetGuess(-1);
    const maxMore=$("#maxSetMore");if(maxMore)maxMore.onclick=()=>stepMaxSetGuess(1);
  }

  return Object.freeze({
    maxSetRowKey, maxSetOffer, maxSetTipHtml, bindMaxSetTip, maxSetBarHtml, maxSetInviteText, fitMaxSetBar,
    maxSetResultHtml, cancelMaxSet, declineMaxSet, maxSetDraftKey, maxSetEligibility, bindMaxSetSheet,
  });
});
