/* Calibration profile: the gauge, saved-evidence profile, findings and their Today, Progress and lift surfaces
 * (Plan 088 W19). */
(function (root, create) {
  root.TauriferProfileUi = Object.freeze({ create });
})(window, /** @param {ProfileUiHost} host */ function create(host) {
  "use strict";
  const {
    $, $$, t, tp, tOne, esc, fmt, fmtLoad, unitLabel, shortDate, today, days, effortStage, STAGE_LABEL, I18N, capE1rm,
    readLogRow, readLogRows, compareLogChronology, exerciseDisplayName, localizedMovementName, hasProgramContent,
    isPlainStateObject, rawExercise, rawCatalogObject, mesocycleLifecycle, canonicalPrescriptionSlot,
    slotLoadingProjection, slotLoadingContext, materialBodyweightCoefficient, availableLoadsKg, enginePerformedRow,
    progressionHistoryFor, calibrationResetAt, calibrationResetExcludes, liftCalibration, recommendation, targetStanding,
    standingWord, compareProjectedSessionOutcome, sessionPRs, maxSetRowKey, interpretedProfile, loadUiPrefs, GuideRegistry,
    EffortCalibration, CalibrationGauge, focusRoute, routePushBegin, syncRouteHistory, render, openSheet, closeModal,
    openProfileTab, confirmInAppDialog, saveCalibrationReset, toast, returnFromSummaryProfile, updateUiPrefs,
  } = host;

  /* ---- Calibration evidence (Plan 077, OD-20) ----
     The six signals, read off the log: the max sets (T), sets that agree within a workout (A), hitting the
     suggestion (H, the engine replayed on the history before each recent workout), week-to-week consistency (W), the
     "last rep slow?" answers (S) and history (R). Pure arithmetic lives in calibration-gauge.js; this gathers its inputs,
     once per log and day. */
  /** @type {{ key: string, value: any }} */
  let gaugeCache={key:"",value:null};
  /** @param {ProfileRecord | null | undefined} ex */
  const programGaugeKey=ex=>String(ex?.libraryId||ex?.name||"");
  function gaugeHits(){
    const engine=/** @type {any} */ (window).RepForgeProgression,compiler=/** @type {any} */ (window).RepForgeProgramCompiler,/** @type {ProfileDefinition} */ definition=host.state.programMeta?.programDefinition;
    if(!CalibrationGauge||!engine?.recommendSets||!compiler?.prescriptionsForCycle||!Array.isArray(definition?.days))return[];
    try{
      const cycles=Number.isInteger(definition.cycles)&&definition.cycles>0?definition.cycles:1;
      const cycle=Math.min(cycles,Math.max(1,mesocycleLifecycle(host.state.programMeta).current||1));
      const /** @type {ProfilePrescription[]} */ all=compiler.prescriptionsForCycle(definition,cycle),
        /** @type {Record<string, ProfileHitSession[]>} */ sessionsByKey={},/** @type {Record<string, ProfileReplayPlan>} */ plans={},seen=new Set();
      const loadSemantics=["loadKg","assistanceKg","loadPerSideKg","persistentLoadPerSideKg"];
      for(const day of definition.days)for(const slot of day.slots||[]){
        const prescriptions=all.filter(item=>item.slotId===slot.id);if(!prescriptions.length)continue;
        const first=prescriptions[0],key=`${first.exerciseId}|${JSON.stringify(first.metricIds)}`;
        if(seen.has(key))continue;seen.add(key);
        const metrics=slot.metricDefinitions||[];
        const repSemantic=metrics.find(m=>m.semantic==="reps"||m.semantic==="repsPerSide")?.semantic;
        const loadSemantic=metrics.find(m=>loadSemantics.includes(m.semantic))?.semantic;
        if(!repSemantic||!loadSemantic)continue;
        /** @type {ProfileMap<string, ProfileReplaySession>} */
      const grouped=new Map();
        for(const row of host.state.log||[]){
          if(!row||row.warmup)continue;
          const performed=enginePerformedRow(row,first.exerciseId,first.metricIds);if(!performed)continue;
          const sessionId=String(row.session||"");if(!sessionId)continue;
          if(!grouped.has(sessionId))grouped.set(sessionId,{sessionId,date:row.date,created:row.created,engine:[],sets:[]});
          const group=grouped.get(sessionId),read=readLogRow(row);
          group.engine.push(performed);
          group.sets.push({setIndex:row.setIndex,load:read.load,reps:read.reps,rir:performed.rir,q:CalibrationGauge.rowQuality(row)})}
        const sessions=[...grouped.values()].sort(compareLogChronology);if(!sessions.length)continue;
        sessionsByKey[key]=sessions.map(session=>({date:session.date,sets:session.sets,
          engine:{sessionId:session.sessionId,completed:true,date:session.date,sets:session.engine.sort((a,b)=>a.setIndex-b.setIndex)}}));
        plans[key]={prescriptions,repSemantic,loadSemantic,slotId:slot.id,metricDefinitions:slot.metricDefinitions,
          context:{bySlotId:{[slot.id]:slotLoadingContext(slot)}}}}
      const settings={expandRepRange:host.state.settings.expandRepRange!==false};
      return CalibrationGauge.hitsFrom(sessionsByKey,(prior,session,key)=>{
        // The shift the lifter had that day (Plan 077 PR 5): only the test sets before this workout count.
        const plan=plans[key],history=prior.map(item=>item.engine);
        const calibration=liftCalibration(history,plan.context.bySlotId[plan.slotId],plan.metricDefinitions,[],session.date);
        const results=engine.recommendSets(plan.prescriptions,history,[],plan.context,
          {...settings,...(calibration.delta?{calibration:{version:calibration.version,delta:calibration.delta}}:{})});
        return plan.prescriptions.map((prescription,index)=>{
          const result=results[index];if(result?.status!=="recommended")return null;
          const reps=result.targets?.[plan.repSemantic];
          return{setIndex:prescription.setIndex-1,load:result.targets?.[plan.loadSemantic],
            reps:typeof reps==="number"?reps:reps?.min,rir:prescription.rir}})})}
    catch(error){console.warn("calibration replay failed",error);return[]}}
  /** The gauge and its breakdown, or null without a program or any logged workout. */

  /** @returns {ProfileGauge | null} */
  function calibrationGauge(){
    if(!CalibrationGauge||!Array.isArray(host.state.log)||!host.state.log.length||!host.state.program?.length)return null;
    const log=host.state.log,lastRow=log[log.length-1];
    const key=JSON.stringify([log.length,lastRow?.created,lastRow?.session,host.state.programMeta?.id,host.state.programMeta?.blockId,today(),host.state.settings.slowRepTaps!==false,host.state.calibrationPreferences]);
    if(gaugeCache.key===key)return gaugeCache.value;
    const observations=[],checks=[],recent=[];
    for(const row of log){
      if(!row||row.warmup)continue;
      const keyOf=maxSetRowKey(row);
      if(row.effortSource==="failure"&&row.calibration&&!calibrationResetExcludes(calibrationResetAt(keyOf),row.date,row.created)){
        const read=readLogRow(row);
        // As liftCalibration reads it: without reps there is no result, so no test set to count or list.
        if(EffortCalibration&&!EffortCalibration.result(row.calibration.predictedReps,read.reps))continue;
        checks.push({key:keyOf,date:row.date});
        recent.push({date:row.date,name:row.performedName||row.name||"",guess:row.calibration.predictedReps,did:read.reps});
        continue}
      const read=readLogRow(row),rir=typeof row.rir==="number"&&Number.isFinite(row.rir)?row.rir:null;
      observations.push({key:keyOf,session:String(row.session||""),date:row.date,set:Number(row.set)||Number(row.setIndex)+1||0,
        load:read.load,reps:read.reps,rir,q:CalibrationGauge.rowQuality(row),
        ...(typeof row.lastRepSlow==="boolean"?{lastRepSlow:row.lastRepSlow}:{})})}
    const programKeys=[...new Set(host.state.program.map(programGaugeKey).filter(Boolean))];
    const eligibleKeys=EffortCalibration?host.state.program.filter((ex,index,list)=>list.findIndex(other=>programGaugeKey(other)===programGaugeKey(ex))===index)
      .filter(ex=>{const exercise=ex.libraryId?rawExercise(ex.libraryId):null;
        return EffortCalibration.eligibility({exercise,lookup:id=>rawCatalogObject(id),equipmentName:null,customName:exercise?"":String(ex.name||"")}).eligible}).length:0;
    const value=CalibrationGauge.compute({now:today(),checks,observations,hits:gaugeHits(),programKeys,eligibleKeys:Math.max(1,eligibleKeys),
      capacity:(load,reps,rir)=>capE1rm(load,reps,rir),slowTapOn:host.state.settings.slowRepTaps!==false});
    value.recent=recent.sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,3);
    gaugeCache={key,value};
    return value}
  /** The same standing reason and test-set reading used by Why and the logged test-set row. */
  /** @param {ProfileRecord} ex @param {ProfileRecommendation} [rec] */
  function profileLiftHtml(ex,rec=recommendation(ex,{savedHistoryOnly:true})){
    const standing=targetStanding(rec),e=standing?.evidence;
    const vars=e?{sessions:e.sessions,sessionWord:tp(e.sessions,"session"),weeks:Math.floor((e.gapDays||0)/7),checks:e.checks}:{};
    const reason=standing?t(`why.standing.${standing.reasons[0]||"evidence"}`,vars):t("profile.unavailable");
    const cal=rec.calibration,left=cal?Math.max(0,EffortCalibration.ESTIMATOR.minChecks-cal.n):0;
    const status=left?t(left===1?"maxset.status_wait_one":"maxset.status_wait",{n:left})
      :cal?.state==="under"||cal?.state==="over"?t("maxset.status_shifted")
        :cal?.state==="calibrated"?t("maxset.status_calibrated"):t("maxset.status_varies");
    const checks=cal?.n?t(cal.n===1?"profile.tests_one":"profile.tests_other",{n:cal.n})+" · "+status:t("profile.no_tests");
    const history=(host.state.log||[]).filter(row=>maxSetRowKey(row)===programGaugeKey(ex)).sort(compareLogChronology);
    // The opening record and the working load are from the same first session, never a later target.
    const opening=history.find(row=>row.startingLoad),working=opening&&history.find(row=>row.session===opening.session&&!row.warmup&&readLogRow(row).load>0);
    const load=opening&&working?t("profile.opening",{opening:fmtLoad(opening.startingLoad.openingKg),worked:fmtLoad(readLogRow(working).load),unit:unitLabel()}):"";
    return `<li class="profile-lift"><h4 class="profile-lift__name">${esc(exerciseDisplayName(ex))}</h4>`+
      `<p class="profile-lift__standing">${esc(standing?standingWord(standing):t("profile.unavailable"))}</p>`+
      (standing?`<p>${esc(reason)}</p>`:"")+`<p>${esc(checks)}</p>`+
      (load?`<p>${esc(load)}</p>`:"")+`</li>`}
  /** Recent sessions use the same effortSource provenance as the stage tip. Prefilled and unsure are not chosen. */
  function profileEffortCounts(){
    const rows=[...host.state.log||[]].sort(compareLogChronology);
    const sessions=[...new Set(rows.map(row=>row.session))].slice(-10);
    const recent=rows.filter(row=>sessions.includes(row.session)&&!row.warmup&&row.effortSource&&row.effortSource!=="failure");
    return{n:recent.filter(row=>["effort","rir","reps_left","reps_left_3plus","reps_left_5plus"].includes(row.effortSource)).length,m:recent.length}}
  /** Historical profile readings use the engine and the same comparable history
   * as Why. No live draft, future session or stored finding enters the replay.
   * A replay reads the same log as it grows, so each row is read once: rows are
   * bucketed as they arrive and a plan's sessions and standing extend from the
   * last reading. A fact's fields are worked out when asked for, and describe
   * the log of the latest call: read them before the next one. */
  function findingReadings(){
    const compiler=/** @type {any} */ (window).RepForgeProgramCompiler,engine=/** @type {any} */ (window).RepForgeProgression;
    const definition=host.state.programMeta?.programDefinition;
    if(!compiler||!engine||!definition)return()=>[];
    const /** @type {{ key: string, name: string, slot: ProfileSlot, projection: ProfileLoadingContext, loads?: number[] }[]} */ plans=[],
      /** @type {ProfileMap<number, ProfilePrescription[]>} */ cycles=new Map();
    for(const ex of host.state.program){
      const matched=canonicalPrescriptionSlot(ex),key=String(ex.libraryId||ex.movementId||ex.name||"");
      if(!matched)continue;
      const slot=matched.slot;
      plans.push({key,name:exerciseDisplayName(ex),slot,projection:slotLoadingProjection(slot)})}
    const newReplay=()=>({/** @type {ProfileRecord[]} */ rows:[],/** @type {ProfileMap<string, ProfileRecord[]>} */ byMovement:new Map(),
      /** @type {ProfileMap<string, ProfileRecord[]>} */ byKey:new Map(),/** @type {ProfileMap<object, any>} */ plans:new Map(),
      /** @type {ProfileRecord | null} */ measured:null});
    let replay=newReplay();
    const bucket=(/** @type {ProfileMap<string, ProfileRecord[]>} */ map,/** @type {string} */ id,/** @type {ProfileRecord} */ row)=>{
      const rows=map.get(id);if(rows)rows.push(row);else map.set(id,[row])};
    const advance=(/** @type {ProfileRecord[]} */ log)=>{
      if(log.length<replay.rows.length||replay.rows.some((row,i)=>row!==log[i]))replay=newReplay();
      for(let i=replay.rows.length;i<log.length;i++){
        const row=log[i];replay.rows.push(row);
        if(Number(row.loadingContext?.bodyweightKg??row.bodyweight)>0&&(!replay.measured||compareLogChronology(replay.measured,row)<=0))replay.measured=row;
        bucket(replay.byMovement,String(row.performedLibraryId||row.performedMovementId||""),row);
        if(!row.warmup&&row.origin!=="ramp")
          bucket(replay.byKey,String(row.performedLibraryId||row.performedMovementId||row.sourceLibraryId||row.performedName||row.name||""),row)}};
    const newPlanState=(/** @type {string} */ identity)=>({identity,consumed:0,/** @type {any[]} */ history:[],ids:new Set(),
      tested:false,reading:engine.standingReader(),read:0,observed:0,/** @type {any[]} */ observations:[],countable:false});
    return(/** @type {ProfileRecord[]} */ log,/** @type {string} */ asOf,/** @type {ProfileReadingRequest} */ request={recommendation:true,weeks:true,calibration:true})=>{
      const elapsed=host.state.programMeta?.started?Math.floor(RepForgeProgressModel.calendarDayDistance(host.state.programMeta.started,asOf)/7)+1:1;
      const cycle=Math.max(1,Math.min(definition.cycles||1,elapsed));
      if(!cycles.has(cycle))cycles.set(cycle,compiler.prescriptionsForCycle(definition,cycle));
      advance(log);
      /** @type {any} */
      const bodyweight=Number(replay.measured?.loadingContext?.bodyweightKg??replay.measured?.bodyweight)||null;
      return plans.filter(plan=>!request.keys||request.keys.includes(plan.key)).flatMap(plan=>{
      const{slot,key}=plan,context={...plan.projection,equipmentId:null,availableLoadsKg:plan.loads??=availableLoadsKg(slot.exerciseId),
        bodyweightKg:bodyweight,bodyweightContributionEnabled:materialBodyweightCoefficient(slot.loadingModel?.bodyweightCoefficient,plan.projection.loadingConvention)>0&&bodyweight>0};
      const first=cycles.get(cycle).find(item=>item.slotId===slot.id);if(!first)return[];
      const identity=JSON.stringify([first.exerciseId,first.metricIds]);
      let state=replay.plans.get(plan);
      if(state?.identity!==identity)replay.plans.set(plan,state=newPlanState(identity));
      const sessionsOf=/** @returns {any[]} */ (/** @type {ProfileRecord[]} */ rows)=>progressionHistoryFor(first.exerciseId,first.metricIds,plan.projection,slot.metricDefinitions,rows);
      const history=()=>{
        const rows=replay.byMovement.get(String(first.exerciseId))||[];
        if(state.consumed<rows.length){
          let added=sessionsOf(rows.slice(state.consumed));
          // Rows that continue a session, or one dated before what is already read, regroup the whole history.
          if(added.length&&state.history.length&&(added.some(session=>state.ids.has(session.sessionId))||
            compareLogChronology(state.history.at(-1),added[0])>0)){
            replay.plans.set(plan,state=newPlanState(identity));added=sessionsOf(rows)}
          state.consumed=rows.length;
          for(const session of added){
            state.history.push(session);state.ids.add(session.sessionId);
            state.tested||=session.sets.some((/** @type {ProfileRecord} */ set)=>set.effortSource==="failure"&&set.calibration)}}
        return state.history};
      /** @type {any} */
      let calibrated;
      const calibration=()=>{
        if(calibrated)return calibrated;
        const sessions=history();
        // Without a test set the estimator reads nothing; with one, only sessions within its maximum age can count.
        let from=sessions.length;
        if(state.tested){
          const oldest=EffortCalibration.dayNumber(asOf)-EffortCalibration.ESTIMATOR.maxAgeDays;
          while(from&&EffortCalibration.dayNumber(sessions[from-1].date)>=oldest)from--}
        return calibrated=liftCalibration(sessions.slice(from),context,slot.metricDefinitions,[],asOf)};
      /** @type {any} */
      let solved;
      /** @type {any} */
      let standingRead;
      const recommendationOf=()=>solved??=engine.recommendSets([first],history(),[],{bySlotId:{[slot.id]:context}},
        {now:asOf,expandRepRange:host.state.settings.expandRepRange!==false,calibration:calibration()})[0];
      const reading=()=>{
        if(standingRead)return standingRead;
        const sessions=history();
        while(state.read<sessions.length)state.reading.add(sessions[state.read++]);
        return standingRead=state.reading.read(first,{bySlotId:{[slot.id]:context}},{now:asOf,calibration:calibration()})};
      const compatible=()=>replay.byKey.get(key)||[];
      const bySession=()=>{
        /** @type {ProfileMap<unknown, any>} */
        const grouped=new Map();
        for(const row of compatible()){if(!grouped.has(row.session))grouped.set(row.session,[]);grouped.get(row.session).push(row)}
        return[...grouped.values()]};
      // W is the gauge's own first-set capacity rule, including its quality and
      // two-week gap. Equipment/convention stays separate, as it does in Why.
      const weeks=()=>{
        const rows=compatible();
        while(state.observed<rows.length){
          const row=rows[state.observed++];
          if(row.strengthComparable===false||(row.equipmentId??null)!==(context.equipmentId??null)||row.loadingConvention!==context.loadingConvention)continue;
          const observation={key:`${key}|${row.strengthConvention||"load"}`,session:String(row.session),date:row.date,set:row.setIndex??Number(row.set)-1,
            load:row.load,reps:row.reps,rir:row.rir,q:CalibrationGauge.rowQuality(row)};
          state.observations.push(observation);state.countable||=!!CalibrationGauge.countable(observation)}
        return state.countable?CalibrationGauge.weeksFrom(state.observations,capE1rm):[]};
      return[{key,name:plan.name,targetEligible:first.status==="ready",nextSetQuality:CalibrationGauge.rowQuality({effortSource:effortStage()==="a"?"effort":"rir"}),
        get recommendation(){return request.recommendation?recommendationOf():null},
        get anchored(){return!!request.recommendation&&reading().anchored},
        get standing(){return request.recommendation?reading().standing:undefined},
        get calibration(){return calibration()},
        get weeks(){return request.weeks?weeks():[]},
        get records(){
          const past=[];
          for(const session of request.weeks?bySession():[]){
            const record=sessionPRs(session,past)[0];
            if(record)return[{...record,date:session[0].date}];
            past.push(...session)}
          return[]},
        get improved(){
          const sessions=bySession();
          /** @param {ProfileRecord[]} rows */
          const withEffort=rows=>rows.every(row=>typeof row.rir==="number"&&Number.isFinite(row.rir));
          return sessions.length>1&&withEffort(sessions[0])&&withEffort(sessions.at(-1))&&compareProjectedSessionOutcome(sessions.at(-1),sessions[0]).status==="improved"}}]})}}
  /* A live log row is never rewritten: a save replaces the state with fresh copies. So the same row objects in the same
     order are the same log, and comparing them costs a small fraction of serializing it. */
  function logMemo(){
    /** @type {{ rows: ProfileRecord[], key: string, value: any } | null} */
    let held=null;
    return{clear(){held=null},
      /** @param {ProfileRecord[]} log @param {unknown[]} inputs everything else the value reads @param {() => any} make */
      read(log,inputs,make){
        const key=JSON.stringify(inputs);
        if(held&&held.key===key&&held.rows.length===log.length&&held.rows.every((row,i)=>row===log[i]))return held.value;
        const value=make();
        held={rows:log.slice(),key,value};
        return value}}}
  const findingsMemo=logMemo();
  /** @returns {ProfileFindings} */
  function profileFindings(){
    return findingsMemo.read(host.state.log||[],
      [host.state.program,host.state.programMeta,host.state.settings,host.state.calibrationPreferences,today(),I18N.getLang()],
      ()=>RepForgeProgressModel.buildFindings(readLogRows(),host.state.program,host.state.programMeta,today(),findingReadings()))}
  /** @param {ProfileFinding} finding */
  function findingText(finding){
    const vars={...finding};
    if(finding.key)vars.lift=localizedMovementName(finding.lift,finding.key);
    if(finding.loadingConvention==="bodyweight")vars.load=t("finding.bodyweight");
    if(finding.load!=null)vars.load=`${fmtLoad(finding.load)} ${unitLabel()}`;
    if(finding.becauseDate)vars.date=shortDate(finding.becauseDate);
    if(finding.id==="month_one"){vars.sessionWord=tp(finding.sessions,"session");vars.liftWord=tp(finding.improved,"exercise")}
    if(finding.sets!=null)vars.sets=fmt(Math.round(finding.sets*10)/10);
    if(finding.cap1!=null){vars.cap1=`${fmtLoad(finding.cap1)} ${unitLabel()}`;vars.cap2=`${fmtLoad(finding.cap2)} ${unitLabel()}`}
    const key=finding.id==="weights_found"&&finding.n===1?"finding.weights_found_one":finding.id==="effort_read"?`finding.effort_read_${finding.state}`:`finding.${finding.id}`;
    const record=finding.record?t("finding.record",{load:`${fmtLoad(finding.record.load)} ${unitLabel()}`,reps:finding.record.reps}):"";
    return t(key,vars)+(record?" "+record:"")}
  /** @param {ProfileNextFinding} next */
  function findingNeedText(next){
    const vars={...next.need,lift:localizedMovementName(next.need.lift,next.need.key)};
    const suffix=next.id==="month_one"&&vars.d===1?"_one":next.id==="weights_found"&&vars.m===1?"_one":next.id==="effort_read"&&vars.k===1?"_one":next.id==="first_solid"&&vars.reason==="sets"&&vars.m===1?"_one":next.id==="effort_read"&&vars.reason==="agreement"?"_agreement"
      :next.id==="first_solid"&&vars.reason!=="sets"?`_${vars.reason}`:"";
    return t(`finding.need.${next.id}${suffix}`,vars)}
  function profileFindingsHtml(){
    const findings=profileFindings();
    return `<div class="ovsec"><h3 class="ovsec__title">${esc(t("profile.findings"))}</h3></div>`+
      (findings.released.length?`<ul class="profile-findings">${findings.released.map(finding=>
        `<li class="profile-finding" data-finding="${finding.id}"><time datetime="${finding.date}">${esc(shortDate(finding.date))}</time>`+
        `<p>${esc(findingText(finding))}</p></li>`).join("")}</ul>`:`<p class="profile-finding-empty">${esc(t("finding.empty"))}</p>`)+
      (findings.next?.need?`<p class="profile-finding-need" data-finding-next="${findings.next.id}">${esc(t("finding.next",{need:findingNeedText(findings.next)}))}</p>`:"")}

  /* Saved-evidence profile (Plan 084). The projection owns arithmetic; this adapter supplies current
   * canonical capacity descriptors. Neither live drafts nor presentation acknowledgments feed it. */
  const savedProfileMemo=logMemo();
  /** @type {(ProfilePage & { scrollY: number }) | null} */
  let profilePageState=null;
  /** The bodyweight the latest row that recorded one gives, or the profile's. @param {ProfileRecord[]} log */
  function savedProfileBodyweight(log){
    const measured=log.filter(row=>Number(row.loadingContext?.bodyweightKg??row.bodyweight)>0).slice().sort(compareLogChronology).at(-1);
    return Number(measured?.loadingContext?.bodyweightKg??measured?.bodyweight)||interpretedProfile(host.state.profile).weightKg||null}
  /** @param {ProfileSlot} slot @param {any} bodyweight */
  function savedProfileLoadingContext(slot,bodyweight){
    const projection=slotLoadingProjection(slot),coefficient=materialBodyweightCoefficient(slot.loadingModel?.bodyweightCoefficient,projection.loadingConvention);
    return{...projection,equipmentId:null,bodyweightKg:bodyweight,bodyweightContributionEnabled:coefficient>0&&bodyweight>0}}
  /** @param {ProfileRecord[]} [log] @param {string} [asOf] @returns {SavedProfile} */
  function savedProfile(log=host.state.log,asOf=today()){
    return savedProfileMemo.read(log||[],
      [host.state.program,host.state.programMeta,host.state.settings,host.state.profile,host.state.calibrationPreferences,asOf,I18N.getLang()],
      ()=>buildSavedProfileOf(log,asOf))}
  /** @param {ProfileRecord[]} log @param {string} asOf */
  function buildSavedProfileOf(log,asOf){
    const effectiveLog=host.state.calibrationPreferences&&Object.keys(host.state.calibrationPreferences).length
      ?(log||[]).map(row=>{
        if(!row||row.effortSource!=="failure"||!row.calibration)return row;
        const resetAt=calibrationResetAt(row.performedLibraryId||row.sourceLibraryId||row.performedName||row.name);
        if(!calibrationResetExcludes(resetAt,row.date,row.created))return row;
        const copy={...row};delete copy.calibration;return copy})
      :log;
    const compiler=/** @type {any} */ (window).RepForgeProgramCompiler,definition=host.state.programMeta?.programDefinition;
    const /** @type {ProfilePrescription[]} */ prescriptions=definition?compiler.prescriptionsForCycle(definition,1):[];
    const bodyweight=savedProfileBodyweight(effectiveLog||[]);
    const lifts=days().flatMap(day=>host.state.program.filter(ex=>ex.day===day)).map(ex=>{
      const slot=canonicalPrescriptionSlot(ex)?.slot,first=prescriptions.find(item=>item.slotId===slot?.id);
      return{...first,exerciseId:first?.exerciseId||ex.libraryId||ex.id,name:exerciseDisplayName(ex),
        context:slot?savedProfileLoadingContext(slot,bodyweight):null}});
    return RepForgeProgressModel.buildSavedProfile({log:effectiveLog,lifts,now:asOf})}
  /** @param {ProfileScopeRecord} record */
  function validProfileScope(record){
    return isPlainStateObject(record)&&Object.keys(record).length===3&&record.v===1&&
      typeof record.acknowledged==="boolean"&&Array.isArray(record.scope)&&
      record.scope.every(key=>typeof key==="string"&&key.length>0)&&
      JSON.stringify(record.scope)===JSON.stringify([...new Set(record.scope)].sort())}
  /** @param {ProfileScopeRecord} record */
  function saveProfileScope(record){
    return updateUiPrefs(prefs=>({...(GuideRegistry?.migrateLegacyTourDone?.(prefs)||prefs),profileScope:record}))}
  /** @param {SavedProfile} profile @returns {any} */
  function observeProfileScope(profile){
    const record=loadUiPrefs().profileScope;
    if(record===undefined||validProfileScope(record)&&!record.acknowledged&&!record.scope.length){
      const next={v:1,scope:profile.scope,acknowledged:false};
      if(JSON.stringify(next)!==JSON.stringify(record))saveProfileScope(next);
      return null}
    if(!validProfileScope(record)||JSON.stringify(record.scope)===JSON.stringify(profile.scope))return null;
    return{before:record.scope,now:profile.scope,
      added:profile.scope.filter(key=>!record.scope.includes(key)),removed:record.scope.filter(key=>!profile.scope.includes(key))}}
  /** @param {number} fill */
  function profileRingHtml(fill,large=false){
    return `<svg class="profile-ring${large?" profile-ring--large":""}" viewBox="0 0 64 64" aria-hidden="true" data-profile-fill="${fill}">`+
      `<circle cx="32" cy="32" r="27" pathLength="100"/><circle class="profile-ring__fill${fill?"":" is-empty"}" cx="32" cy="32" r="27" pathLength="100" style="stroke-dasharray:${fill*100} 100"/>`+
      `<circle class="profile-ring__plate" cx="32" cy="32" r="22"/><image class="profile-ring__mark" href="assets/brand/mark.png" x="12" y="13" width="40" height="40"/></svg>`}
  /** @param {SavedProfile} profile */
  function profileTotals(profile){return profile.lifts.reduce((sum,lift)=>({observations:sum.observations+lift.depthDates.length,
    stages:sum.stages+lift.transitions.length}),{observations:0,stages:0})}
  /** @param {SavedProfile} profile @param {ProfileRecord[]} [log] */
  function profileReadingHtml(profile,log=host.state.log){
    const sessions=new Set(log.filter(row=>!row.warmup&&row.origin!=="ramp").map(row=>row.session)).size;
    return `<div class="profile-reading">${profileRingHtml(profile.fill,true)}<div><p class="profile-reading__title">${esc(t("profile.ring.built"))}</p>`+
      `<p class="profile-caption">${esc(t("profile.ring.scope",{n:profile.scope.length,sessions,liftWord:tOne("profile.ring.lifts",profile.scope.length),sessionWord:tp(sessions,"session")}))}</p></div></div>`}
  /** @param {string} stage */
  function profileStageName(stage){return t(`profile.stage_name.${stage}`)}
  /** @param {ProfileStanding | null | undefined} standing */
  function profileStandingReason(standing){
    const e=standing?.evidence;if(!e||standing.unavailable)return t("profile.unavailable");
    const vars={sessions:e.sessions,sessionWord:tp(e.sessions,"session"),weeks:Math.floor((e.gapDays||0)/7),checks:e.checks};
    return t(`why.standing.${standing.reasons[0]||"evidence"}`,vars)}
  /** @param {SavedProfile} profile @param {ProfileScopeChange | null} change */
  function profileNextLine(profile,change){
    if(change?.added.length)return t(change.added.length===1?"profile.scope.new_one":"profile.scope.new_other",{n:change.added.length});
    if(change)return t("profile.scope.changed");
    if(!profile.lifts.some(lift=>lift.active&&lift.depthDates.length))return t("profile.ring.first");
    const next=profileFindings().next;
    return next?.need?findingNeedText(next):t("profile.reader.growing")}
  /** @type {ProfileNextFinding | null} */
  let todayEstimateNotice=null;
  function openTodayEstimateInfo(){
    if(!todayEstimateNotice)return;
    const sheet=$("#todayEstimateSheet"),scrim=$("#todayEstimateScrim"),close=$("#todayEstimateClose");
    $("#todayEstimateTitle").textContent=findingNeedText(todayEstimateNotice);
    $("#todayEstimateBody").innerHTML=`<ul class="profile-scope-list">${todayEstimateNotice.need.lifts.map(lift=>
      `<li><b>${esc(localizedMovementName(lift.name,lift.key))}</b><p>${esc(profileStandingReason(lift.standing))}</p></li>`).join("")}</ul>`;
    const dismiss=()=>closeModal(sheet);
    close.onclick=dismiss;scrim.onclick=dismiss;
    openSheet(sheet,{initialFocus:close,returnFocus:$("#todayEstimateInfo"),onEscape:dismiss,scrim})}
  function renderTodayProfile(){
    const button=$("#todayProfile"),need=$("#todayProfileNeed"),hasProgram=hasProgramContent();
    if(!button||!need)return;
    const profile=savedProfile(),change=observeProfileScope(profile);
    button.classList.toggle("hidden",!hasProgram);need.classList.toggle("hidden",!hasProgram);
    todayEstimateNotice=null;
    if(!hasProgram)return;
    const next=profileFindings().next;
    if(!change&&profile.lifts.some(lift=>lift.active&&lift.depthDates.length)&&next?.id==="weights_found"&&next.need?.m>0){
      todayEstimateNotice=next;need.classList.add("hidden")}
    button.innerHTML=profileRingHtml(profile.fill)+`<span>${esc(t("profile.ring.title"))}</span>`;
    button.setAttribute("aria-label",t("profile.ring.open"));button.onclick=openProfileOverview;
    need.innerHTML=change?`<button type="button" class="profile-scope-link">${esc(profileNextLine(profile,change))}</button>`:esc(profileNextLine(profile,null));
    const scope=need.querySelector("button");if(scope)scope.onclick=openProfileOverview}
  function openProfileOverview(){
    openProfileTab();
    if($("#stats")?.classList.contains("active")){
      window.scrollTo({top:0});focusRoute($("#overviewProfileTitle"))}}
  /** @param {ProfileLift} lift */
  function profileLiftName(lift){return lift.active?lift.name:localizedMovementName(lift.name,JSON.parse(lift.key)[0])}
  /** @param {ProfileLift} lift */
  function profileLiftButtonHtml(lift){return `<li class="profile-lift profile-lift--link"><button type="button" data-profile-lift="${esc(lift.key)}">`+
    `<span><h4 class="profile-lift__name">${esc(profileLiftName(lift))}</h4><span class="profile-lift__standing">${esc(profileStageName(lift.stage))}</span></span>`+
    `<span class="profile-lift__depth">${esc(tOne("profile.ring.dates",lift.depthDates.length))}<span class="chevron" aria-hidden="true"></span></span></button></li>`}
  /** @param {ProfilePage} page */
  function openProfilePage(page){
    profilePageState={...page,scrollY:window.scrollY};
    const settle=routePushBegin("in",{pushed:$("#profilePage"),under:$("#stats")});
    $$(".view").forEach(view=>view.classList.toggle("active",view.id==="profilePage"));
    document.body.classList.add("is-profile");renderProfilePage();window.scrollTo({top:0});
    focusRoute($("#profilePageTitle"));syncRouteHistory();settle?.()}
  function closeProfilePage(){
    const page=profilePageState;if(!page)return;
    const settle=routePushBegin("out",{pushed:$("#profilePage"),under:$("#stats")});
    profilePageState=null;document.body.classList.remove("is-profile");
    $$(".view").forEach(view=>view.classList.toggle("active",view.id==="stats"));
    render();window.scrollTo({top:page.scrollY});settle?.();
    focusRoute($(`[data-profile-lift="${CSS.escape(page.key)}"]`));syncRouteHistory()}
  /** @param {ProfileCalibration} calibration */
  function profileCheckReading(calibration){
    if(!calibration.n)return t("profile.reader.not_checked");
    const left=Math.max(0,EffortCalibration.ESTIMATOR.minChecks-calibration.n);
    return left?t(left===1?"maxset.status_wait_one":"maxset.status_wait",{n:left})
      :t(calibration.state==="calibrated"?"maxset.status_calibrated":calibration.state==="under"||calibration.state==="over"?"maxset.status_shifted":"maxset.status_varies")}
  /** @param {ProfileLift} lift */
  function profileStageReaderHtml(lift){
    const stages=["first","learning","solid",lift.checks.length?"checked":"long_record",
      ["calibrated","bias_understood"].includes(lift.stage)?lift.stage:lift.checks.length?"calibrated":"established"];
    const weighted=lift.depthSteps<lift.depthDates.length;
    const nextChecks=Math.max(0,EffortCalibration.ESTIMATOR.minChecks-lift.current.calibration.n);
    const checkNeed=nextChecks?t(nextChecks===1?"profile.reader.check_need_one":"profile.reader.check_need_other",{n:nextChecks})
      :t("profile.reader.check_agreement");
    const checkDetails=lift.checks.map(check=>t("profile.reader.check",{date:shortDate(check.date),guess:check.guess,reps:check.reps})).join(" ");
    const list=stages.map((stage,index)=>{
      const transition=index?lift.transitions[index-1]:null,reached=index===0||!!transition;
      const detail=index===0?t("profile.reader.before"):index===1?t("profile.reader.saved_load")
        :index===2?(transition?t("profile.reader.solid_date",{date:shortDate(transition.date)}):profileStandingReason(lift.current.standing))
        :index===3?(lift.checks.length?checkDetails:!transition&&lift.transitions.length<2?profileStandingReason(lift.current.standing):t(weighted?"profile.reader.history_need_weighted":"profile.reader.history_need",{n:fmt(Math.max(0,RepForgeProgressModel.PROFILE_WEIGHTS.dateCap/2-lift.depthSteps)),stage:profileStageName("long_record")}))
        :transition?(stage==="established"?t("profile.reader.history_reached",{date:shortDate(transition.date)}):t("profile.reader.pattern_reached",{date:shortDate(transition.date)}))
          :lift.transitions.length<2?profileStandingReason(lift.current.standing):lift.checks.length?checkNeed:t(weighted?"profile.reader.history_need_weighted":"profile.reader.history_need",{n:fmt(Math.max(0,RepForgeProgressModel.PROFILE_WEIGHTS.dateCap-lift.depthSteps)),stage:profileStageName("established")});
      return `<li data-attained="${reached}"><span class="profile-stage-mark" aria-hidden="true">${reached?"✓":index+1}</span><div><h3>${esc(profileStageName(stage))}</h3><p>${esc(detail)}</p></div></li>`}).join("");
    return `<h1 id="profilePageTitle">${esc(profileLiftName(lift))}</h1><p class="profile-caption">${esc(t("profile.reader.this_lift"))}</p>`+
      `<div class="profile-lift-status"><h2>${esc(profileStageName(lift.stage))}</h2><p>${esc(t("profile.reader.current",{standing:lift.current.available?standingWord(lift.current.standing):t("profile.unavailable")}))}</p>`+
      (lift.transitions.length>=2&&lift.current.standing?.word!=="solid"?`<p>${esc(profileStandingReason(lift.current.standing))}</p>`:"")+`</div>`+
      `<ol class="profile-stage-list">${list}</ol><section class="profile-depth"><h2>${esc(t("profile.reader.growing"))}</h2>`+
      `<p>${esc(t(weighted?"profile.reader.depth_weighted":lift.depthSteps>=RepForgeProgressModel.PROFILE_WEIGHTS.dateCap?"profile.reader.depth_full":"profile.reader.depth",{n:lift.depthDates.length,dates:lift.depthDates.length,cap:RepForgeProgressModel.PROFILE_WEIGHTS.dateCap}))}</p><p class="profile-caption">${esc(t("profile.reader.optional"))}</p>`+
      `<p>${esc(t("profile.reader.calibration",{reading:""}).trim())}<br>${esc(profileCheckReading(lift.current.calibration))}</p>`+
      (lift.anchor?.opening!=null?`<p>${esc(t("profile.opening",{opening:fmtLoad(lift.anchor.opening),worked:fmtLoad(lift.anchor.load),unit:unitLabel()}))}</p>`:"")+`</section>`+
      (lift.checks.length||lift.current.calibration?.n?`<div class="profile-depth__action"><button type="button" class="text-link" data-calibration-reset="${esc(lift.key)}">${esc(t("profile.calibration.reset"))}</button></div>`:"")}
  /** @param {SavedProfile} profile @param {ProfileScopeChange} change */
  function profileScopeHtml(profile,change){
    const before=profile.lifts.filter(lift=>change.before.includes(lift.key));
    const weights=RepForgeProgressModel.PROFILE_WEIGHTS,budget=weights.date*weights.dateCap+weights.transition*weights.transitions;
    const oldFill=change.before.length?before.reduce((sum,lift)=>sum+lift.units,0)/(budget*change.before.length):0;
    const totals=profileTotals(profile);
    return `<section class="profile-scope-inline" aria-labelledby="profileScopeTitle"><h3 id="profileScopeTitle">${esc(t(change.now.length>change.before.length?"profile.scope.more":"profile.scope.changed"))}</h3>`+
      `<div class="profile-scope-rings"><div>${profileRingHtml(oldFill)}<p>${esc(tOne("profile.scope.before",change.before.length))}</p></div>`+
      `<div>${profileRingHtml(profile.fill,true)}<p>${esc(tOne("profile.scope.now",profile.scope.length))}</p></div></div>`+
      `<h4>${esc(t("profile.scope.retained"))}</h4><p class="profile-caption">${esc(t("profile.scope.facts",totals))}</p>`+
      `<p>${esc(t("profile.scope.includes"))}</p><ul class="profile-scope-list"><li><b>${esc(tOne("profile.scope.continuing",change.now.filter(key=>change.before.includes(key)).length))}</b>`+
      `<p>${esc(t("profile.scope.carry"))}</p></li>`+(change.added.length?`<li><b>${esc(tOne("profile.scope.new_count",change.added.length))}</b><p>${esc(t("profile.scope.start"))}</p></li>`:"")+
      (change.removed.length?`<li><b>${esc(tOne("profile.scope.archived",change.removed.length))}</b><p>${esc(t("profile.scope.archive_detail"))}</p></li>`:"")+`</ul>`+
      `<p class="profile-caption">${esc(t("profile.scope.scale"))}</p><button type="button" class="btn btn--cta" id="profileScopeContinue">${esc(t("profile.scope.continue"))}</button></section>`}
  /** @param {ProfileLift} lift @param {HTMLElement} opener */
  async function resetLiftCalibration(lift,opener){
    let movementId="";
    try{movementId=JSON.parse(lift.key)[0]||""}catch{movementId=String(lift.key||"")}
    if(!movementId)return false;
    const ok=await confirmInAppDialog({
      title:t("profile.calibration.reset_title"),
      body:t("profile.calibration.reset_confirm",{lift:profileLiftName(lift)}),
      confirmLabel:t("profile.calibration.reset_action"),
      cancelLabel:t("dialog.cancel"),
      destructive:true,
      opener});
    if(!ok)return false;
    const result=await saveCalibrationReset(movementId);
    if(!(result.localOk||result.idbOk))return false;
    gaugeCache={key:"",value:null};findingsMemo.clear();savedProfileMemo.clear();
    render();renderProfilePage();
    toast(t("toast.calibration_reset"));
    return true}
  function renderProfilePage(){
    const el=$("#profilePageContent");if(!el||!profilePageState)return;
    const profile=savedProfile(),page=profilePageState,lift=profile.lifts.find(lift=>lift.key===page.key);
    el.innerHTML=lift?profileStageReaderHtml(lift):`<h1 id="profilePageTitle">${esc(t("profile.unavailable"))}</h1>`;
    const resetBtn=el.querySelector("[data-calibration-reset]");
    if(resetBtn&&lift)resetBtn.onclick=()=>resetLiftCalibration(lift,resetBtn);
    $("#profilePageBack").textContent=t("profile.reader.back");$("#profilePageBack").onclick=()=>closeProfilePage();
  }

  /** Progress › Overview reads counts from the six signals. No component or combined percentage is presented. */
  function renderOverviewProfile(){
    /** @type {ProfilePanel} */
    const el=$("#overviewProfile");if(!el)return;
    el.classList.toggle("hidden",!hasProgramContent());if(!hasProgramContent()){el.innerHTML="";return}
    const g=calibrationGauge(),c=g?.counts,effort=profileEffortCounts();
    const signals=[
      ["profile.sig.tests",t(c?.checks===1?"profile.tests_one":"profile.tests_other",{n:c?.checks||0})],
      ["profile.sig.agree",t("profile.pairs",{n:c?.pairs.agree||0,m:c?.pairs.total||0})],
      ["profile.sig.hit",t("profile.sets",{n:c?.hits.agree||0,m:c?.hits.total||0})],
      ["profile.sig.weeks",t("profile.weeks",{n:c?.weeks.agree||0,m:c?.weeks.total||0})],
      ["profile.sig.slow",host.state.settings.slowRepTaps===false?t("profile.off"):t("profile.answers",{n:c?.taps.agree||0,m:c?.taps.total||0})]];
    const recent=g?.recent||[];
    const rows=recent.length?recent.map(item=>{
      const result=EffortCalibration.result(item.guess,item.did);
      const line=result.error<0?t("maxset.result_more",{n:-result.error}):result.error>0?t("maxset.result_fewer",{n:result.error}):t("maxset.result_same");
      return `<li class="calcheck"><span class="calcheck__name">${esc(item.name)}<small>${esc(shortDate(item.date))}</small></span>`+
        `<span><span class="calcheck__gd">${esc(t("maxset.guessed"))} <b>${esc(String(item.guess))}</b> → ${esc(t("maxset.did"))} <b>${esc(String(item.did??"—"))}</b></span>`+
        `<small class="calcheck__result">${esc(line)}</small></span></li>`}).join("")
      :`<li class="calcheck calcheck--empty">${esc(t("calib.empty"))}</li>`;
    const lifts=days().flatMap(day=>host.state.program.filter(ex=>ex.day===day)),profile=savedProfile(),totals=profileTotals(profile),change=observeProfileScope(profile);
    el.innerHTML=(host.sessionSummaryProfileReturn?`<button type="button" class="back-link" id="summaryProfileBack"><span class="chevron" aria-hidden="true"></span>${esc(t("exercise.back"))}</button>`:"")+
      `<h3 class="visually-hidden" id="overviewProfileTitle">${esc(t("profile.ring.title"))}</h3><p class="profile-intro">${esc(t("profile.title"))}</p>`+
      (change?profileScopeHtml(profile,change):"")+profileReadingHtml(profile)+`<div class="profile-detail-counts"><span>${esc(tOne("profile.ring.observations",totals.observations))}</span><span>${esc(tOne("profile.ring.transitions",totals.stages))}</span></div>`+
      `<ul class="profile-lifts">${profile.lifts.filter(lift=>lift.active).map(profileLiftButtonHtml).join("")}</ul>`+
      (profile.lifts.some(lift=>!lift.active)?`<section class="profile-archive"><h4 class="section-label">${esc(t("profile.ring.archived"))}</h4><ul class="profile-lifts">${profile.lifts.filter(lift=>!lift.active).map(profileLiftButtonHtml).join("")}</ul></section>`:"")+profileFindingsHtml()+
      `<p class="profile-stage">${esc(t("profile.stage",{stage:t(STAGE_LABEL[effortStage()])}))}</p>`+
      `<p class="profile-effort">${esc(t("profile.chosen",effort))}</p>`+

      `<div class="ovsec"><h3 class="ovsec__title">${esc(t("profile.signals"))}</h3></div>`+
      `<ul class="profile-signals">${signals.map(([label,value])=>`<li class="profile-signal"><span>${esc(t(label))}</span><span>${esc(value)}</span></li>`).join("")}</ul>`+
      `<p class="profile-history-label">${esc(t("profile.history"))}</p><ul class="profile-signals">${lifts.map(ex=>{
        const n=(host.state.log||[]).filter(row=>!row.warmup&&maxSetRowKey(row)===programGaugeKey(ex)).length;
        return `<li class="profile-signal"><span>${esc(exerciseDisplayName(ex))}</span><span>${esc(t("profile.history_sets",{n}))}</span></li>`}).join("")}</ul>`+
      `<div class="ovsec"><h3 class="ovsec__title">${esc(t("calib.recent"))}</h3></div><ul class="calchecks">${rows}</ul>`;
    el.querySelectorAll("[data-profile-lift]").forEach(button=>button.onclick=()=>openProfilePage({kind:"lift",key:button.dataset.profileLift}));
    const accept=el.querySelector("#profileScopeContinue");if(accept)accept.onclick=()=>{
      if(saveProfileScope({v:1,scope:change.now,acknowledged:true})===false)return;
      render();window.scrollTo({top:0});focusRoute($("#overviewProfileTitle"))};
    const back=$("#summaryProfileBack");if(back)back.onclick=returnFromSummaryProfile}

  return Object.freeze({
    savedProfile, findingNeedText, findingText, findingReadings, profileFindings, validProfileScope, observeProfileScope,
    renderTodayProfile, openTodayEstimateInfo, renderProfilePage, renderOverviewProfile, openProfilePage,
    profileReadingHtml, profileLiftName, profileStageName, profileRingHtml, profileNextLine, profileLiftHtml,
    /** The estimate Today's program strip names, set by the last renderTodayProfile. */
    todayEstimateNotice: () => todayEstimateNotice,
    hasProfilePage: () => !!profilePageState,
    clearProfilePage() { profilePageState = null; },
  });
});
