/* Completed-session report and Today lift markup (Plan 088 W3), and the finish model behind them (W22). */
(function (root, create) {
  root.TauriferSessionSummaryUi = Object.freeze({ create });
})(window, /** @param {SessionSummaryHost} host */ function create(host) {
  "use strict";
  const {
    $, t, tp, esc, fmt, fmtLoad, unitLabel, liftDisplayName, verdictMarkHtml, rxSetsLine,
    toDisplay, formatLongDate, kfmt, outcomeKey, tOne, dayLabel, profileReadingHtml,
    profileLiftName, profileStageName, performedRepsHtml, partialCount, backupCueDue,
    fillSavedProfile, motionReduced, findingsSeen, summaryCardsHtml, openSummaryProfile,
    openProfilePage, paintSummaryCards, closeSessionSummary, openShareSheet, startReadingHistory,
    exportJson, lastBackupDate, dismissBackupCue,
    sessionPRs, sameLoad, savedPartialWin, performedWorkingRows, liftKey, displayName, isHardWorkingRow, normHardRir,
    muscles, rowMuscles, addVol, strengthEvidenceRecords, currentExerciseForLiftKey, recommendation, compareLogChronology,
    rxVerdict, mesocycleWeek, weeklySnapshot, readLogRows, days, exercises, sum, isWork, movedTonnage, today,
    historySessionOutcome, setsTargetLine, findingReadings, findingText, findingNeedText, savedProfile,
  } = host;

  /* ---- Session summary (Direction D, spec 4.4) ----
     One group per lift: its outcome word, the sets it performed, a record line when it set one, and the
     engine's next target as the strongest line. The word is the canonical session outcome (the
     compareExerciseSession rule in CONTEXT.md, read through the evidence record); the target is recommendation(). */
  /** One PR line: a record mark and how far past the best it went. The sentence names the kind. */
  /** @param {SessionSummaryRecord} p */
  function sessionPRHtml(p){
    const unit=unitLabel(),over=p.kind==="load"?t("summary.pr.over_load",{n:fmtLoad(p.delta),unit})
      :p.kind==="reps"?t("summary.pr.over_reps",{n:fmt(p.delta),reps:tp(p.delta,"rep")})
      :t("summary.pr.over_e1rm",{n:fmtLoad(p.delta),unit});
    return `<span class="sum-pr"><span class="verdictmark verdictmark--record"><span class="verdictmark__glyph" aria-hidden="true"></span></span>`+
      `<span class="sum-pr__over">${esc(over)}</span></span>`}
  /** The lift's outcome word. Only a canonical outcome carries the .sum-outcome role. */
  /** @param {SessionSummaryLift} lift @param {string | null} session */
  function summaryWordHtml(lift,session){
    const st=lift.state,parity=lift.exerciseId?` data-parity-outcome="${esc(lift.exerciseId)}" data-parity-session="${esc(session)}"`:"";
    if(st.kind==="outcome"){
      // An outcome is a word: the arrows and "=" belong to the next target alone (owner decision, 2026-11-01).
      return `<span class="sum-outcome" data-exercise-id="${esc(lift.liftKey)}" data-outcome="${esc(st.outcome)}"${parity}>${esc(t(outcomeKey(st.outcome)))}</span>`}
    if(st.kind==="baseline")return `<span class="sum-word">${esc(t("stats.outcome_short.single_observation"))}</span>`;
    if(st.reason==="missing-effort")return `<span class="sum-word">${esc(t("stats.outcome_short.missing_effort"))}</span>`;
    const key=st.reason==="changed-load"?"delta.changed_load.label":"delta.not_comparable.label";
    return `<span class="sum-word"${parity}>${esc(t(key))}</span>`}
  /** One lift as a small ledger whose every line names its question: how it went against the last comparable session,
   *  the record it set, and what next time asks. The three signals have different referents, so none of them stands
   *  alone as the lift's status (refinement A3). `compact` is Today's finished day: the name, how it went and the next
   *  target, without the sets or the record line. */
  /** @param {SessionSummaryLift} lift @param {SessionSummaryRecap} s */
  function summaryGroupHtml(lift,s,{compact=false}={}){
    const session=compact?lift.session??s.session:s.session;
    /** @param {string} key @param {string} value */
    const row=(key,value,attrs="")=>`<div class="sum-ledger__row"><dt class="sum-ledger__k">${esc(t(key))}</dt><dd class="sum-ledger__v"${attrs}>${value}</dd></div>`;
    const rows=(s.showBaseline?"":row("summary.ledger.outcome",summaryWordHtml(lift,session)))+
      (lift.pr&&!compact?row("summary.ledger.record",sessionPRHtml(lift.pr)):"")+
      (lift.next?row("summary.ledger.next",`<span class="sum-grp__next"${lift.exerciseId?` data-parity-target="${esc(lift.exerciseId)}"`:""}>`+
        `${verdictMarkHtml(lift.next.glyph)}<span>${esc(lift.next.line)}</span></span>`):"");
    return `<div class="sum-grp"><div class="sum-grp__h"><span class="sum-grp__n">${esc(liftDisplayName(lift.name,lift.liftKey))}</span></div>`+
      (compact?"":`<p class="sum-grp__sets">${rxSetsLine(lift.sets,true,{markup:true})}</p>`)+
      (rows?`<dl class="sum-ledger">${rows}</dl>`:"")+`</div>`}

  /** A record's margin in the short form the finish screen and its cards use ("PR +2.5 kg"). */
  /** @param {SessionSummaryRecord} p */
  function sessionPRShort(p){
    const unit=unitLabel();
    return p.kind==="load"?t("summary.pr.short_load",{n:fmtLoad(p.delta),unit})
      :p.kind==="reps"?t("summary.pr.short_reps",{n:fmt(p.delta),reps:tp(p.delta,"rep")})
      :t("summary.pr.short_e1rm",{n:fmtLoad(p.delta),unit})}
  const recordMarkHtml=()=>`<span class="verdictmark verdictmark--record"><span class="verdictmark__glyph" aria-hidden="true"></span></span>`;
  /** Each tile's label, figure and unit; the figure ramps unless it is a signed margin. */
  /** @param {SessionSummaryPresentation} s */
  function summaryTileValues(s){
    const unit=unitLabel();
    const strength=/** @type {NonNullable<SessionSummaryPresentation["strength"]>} */ (s.strength);
    return s.tiles.map(id=>id==="strength"?{id,label:t("summary.tile.strength"),text:`+${fmtLoad(strength.delta)}`,unit,accent:true,
        sub:liftDisplayName(strength.name,strength.liftKey)}
      :id==="records"?{id,label:t("summary.tile.records"),text:fmt(s.prs.length),ramp:s.prs.length,accent:s.prs.length>0}
      :id==="volume"?{id,label:t("summary.tile.moved"),text:kfmt(toDisplay(s.volume)),ramp:toDisplay(s.volume),kfmt:true,unit}
      :id==="sets"?{id,label:t("summary.tile.sets"),text:fmt(s.sets),ramp:s.sets}
      :{id,label:t("summary.tile.reps"),text:fmt(s.reps),ramp:s.reps})}
  /** @param {SessionSummaryPresentation} s */
  function summarySubLine(s){
    const date=s.meso.current!=null?t("summary.saved_week",{date:formatLongDate(s.date),n:s.meso.current}):formatLongDate(s.date);
    return s.minutes!=null?`${date} · ${t("summary.minutes",{n:s.minutes})}`:date}
  /** One lift on the finish screen: its name and outcome word, its sets and record, and the engine's next target. */
  /** @param {SessionSummaryLift} lift @param {SessionSummaryPresentation} s */
  function summaryLiftHtml(lift,s){
    return `<div class="sum-grp sum-lift"><div class="sum-grp__h"><span class="sum-grp__n">${esc(liftDisplayName(lift.name,lift.liftKey))}</span>`+
      (s.showBaseline?"":summaryWordHtml(lift,s.session))+`</div>`+
      `<div class="sum-lift__r"><p class="sum-grp__sets">${rxSetsLine(lift.sets,true,{markup:true})}</p>`+
      (lift.pr?`<p class="sum-lift__pr">${recordMarkHtml()}<span>${esc(sessionPRShort(lift.pr))}</span></p>`:"")+`</div>`+
      (lift.next?`<p class="sum-lift__next"><span class="sum-lift__k">${esc(t("summary.ledger.next"))}</span>`+
        `<span class="sum-grp__next"${lift.exerciseId?` data-parity-target="${esc(lift.exerciseId)}"`:""}>`+
        `${verdictMarkHtml(lift.next.glyph)}<span>${esc(lift.next.line)}</span></span></p>`:"")+`</div>`}
  /** @param {SessionSummaryPresentation} s */
  function summaryProfileHtml(s){
    const change=s.profileChange;if(!change?.after.scope.length)return "";
    const featured=change.changes.find(item=>item.stages.length)||change.changes.find(item=>item.dates>0);
    const lift=featured?.lift,stage=featured?.stages.at(-1)?.stage,check=lift?.checks.at(-1);
    const reason=stage==="solid"?t("profile.finish.solid")
      :stage==="checked"&&check?t("profile.finish.checked",{guess:check.guess,did:check.reps})
      :stage==="calibrated"&&check?t("profile.finish.agreeing",{n:lift?.checks.length,guess:check.guess,did:check.reps}):"";
    return `<section class="sum-profile" id="sumProfile" aria-labelledby="sumProfileTitle">`+
      `<h3 class="profile-heading" id="sumProfileTitle">${esc(t("profile.ring.title"))}</h3>`+
      `<p class="profile-intro sum-profile__meaning">${esc(t("profile.title"))}</p>`+
      `<button type="button" id="sumProfileOpen" class="sum-profile__open">${profileReadingHtml(change.after,change.log)}`+
      `<span class="profile-caption">${esc(t("profile.finish.open"))}</span></button>`+
      (lift?`<h4 class="sum-profile__lift">${esc(profileLiftName(lift))} · ${esc(profileStageName(lift.stage))}</h4>`:"")+
      (reason?`<p class="profile-intro">${esc(reason)}</p>`:"")+
      (change.after.units>change.before.units?`<p class="profile-caption">${esc(change.dates?tOne("profile.finish.dates",change.dates):"")}`+
      `${change.stages?`${change.dates?" ":""}${esc(tOne("profile.finish.stages",change.stages))}`:!change.dates?esc(t("profile.finish.depth")):""}</p>`:"")+
      (lift?`<button type="button" id="sumProfileLift" class="sum-profile__reader" data-lift="${esc(lift.key)}">${esc(t("profile.finish.reader"))}</button>`:"")+
      `</section>`}
  /** @type {{ cancel(): void } | null} */
  let summaryProfileFill=null;
  const summaryProfilePlayed=new WeakSet();
  function stopSummaryProfileFill(){summaryProfileFill?.cancel();summaryProfileFill=null}
  /** @param {SessionSummaryPresentation} s */
  function playSummaryProfileFill(s){
    stopSummaryProfileFill();
    if(!s.animateProfile||summaryProfilePlayed.has(s))return;
    summaryProfilePlayed.add(s);
    const change=s.profileChange;
    if(!change||JSON.stringify(change.before.scope)!==JSON.stringify(change.after.scope)||change.after.fill<=change.before.fill)return;
    summaryProfileFill=fillSavedProfile($("#sumProfile .profile-ring__fill"),change.before.fill,change.after.fill)||null}

  /** @param {SessionSummaryPresentation} s */
  function summaryUnseenFinding(s){
    const seen=findingsSeen();
    return s.finding&&!(Array.isArray(seen)&&seen.includes(s.finding.id))?s.finding:null}
  /** @param {SessionSummaryPresentation} s */
  function summaryFindingHtml(s){
    const finding=summaryUnseenFinding(s),line=finding?.text||s.findingNeed;
    if(!line)return "";
    return `<button type="button" class="sum-finding" id="sumFinding"${finding?` data-finding="${esc(finding.id)}"`:""}>`+
      (finding?`<span class="sum-finding__label">${esc(t("summary.new_today"))}</span>`:"")+`${esc(line)}</button>`}

  /** @param {SessionSummaryPresentation} s */
  function sessionSummaryHtml(s){
    const out=[];
    out.push(`<p class="sum-eyebrow">${esc(t("summary.eyebrow"))}</p>`);
    out.push(`<h2 class="sum-hero" id="sumTitle" tabindex="-1">${esc(dayLabel(s.day))}</h2>`);
    out.push(`<p class="sum-sub">${esc(summarySubLine(s))}</p>`);
    out.push(summaryCardsHtml(s));
    out.push(summaryProfileHtml(s));
    out.push(summaryFindingHtml(s));
    // The session figures. The counts ramp (motion amendment M2); a signed margin does not.
    out.push(`<div class="sum-stats sum-tiles">${summaryTileValues(s).map(tile=>`<div class="sum-tile" data-tile="${tile.id}">`+
      `<p class="sum-tile__lab">${esc(tile.label)}</p><p class="sum-tile__val${tile.accent?" is-accent":""}">`+
      (tile.ramp!=null?`<span data-ramp="${esc(tile.ramp)}"${tile.kfmt?' data-kfmt="1"':""}>${esc(tile.text)}</span>`:`<span>${esc(tile.text)}</span>`)+
      (tile.unit?`<small>${esc(tile.unit)}</small>`:"")+`</p>`+(tile.sub?`<p class="sum-tile__sub">${esc(tile.sub)}</p>`:"")+`</div>`).join("")}</div>`);
    // A session whose lifts have no past says so, instead of grading itself against nothing.
    if(s.showBaseline===true)out.push(`<p class="sum-baseline">${esc(t("summary.baseline"))}</p>`);
    if(s.prs.length)
      out.push(`<h3 class="sum-sec">${esc(t("summary.records_head"))}</h3><div class="sum-rtiles">${s.prs.map(p=>
        `<div class="sum-rtile"><p class="sum-rtile__n">${esc(liftDisplayName(p.name,p.liftKey))}</p>`+
        `<p class="sum-rtile__v">${esc(`${fmtLoad(p.load)} ${unitLabel()} × `)}${performedRepsHtml(p.reps,partialCount(p))}</p>`+
        `<p class="sum-rtile__d">${recordMarkHtml()}<span>${esc(sessionPRShort(p))}</span></p></div>`).join("")}</div>`);
    if(s.liftGroups.length)
      out.push(`<h3 class="sum-sec">${esc(t("summary.lifts_head"))}</h3><div class="sum-grps">${s.liftGroups.map(lift=>summaryLiftHtml(lift,s)).join("")}</div>`);
    // Where the session leaves the week, and what comes next.
    if(s.week.planned||s.next){
      const segs=Math.max(s.week.planned,s.week.done,1),done=Math.min(s.week.done,segs);
      out.push(`<div class="sum-split">`+
        (s.week.planned?`<div class="sum-split__cell"><p class="sum-split__k">${esc(t("summary.week.title"))}</p>`+
          `<p class="sum-week">${esc(t("today.sessions_done",{done:s.week.done,planned:s.week.planned}))}</p>`+
          `<div class="segbar sum-segbar" data-progress-dimension="week" data-progress-scope="completed-session-week" aria-hidden="true">`+
          Array.from({length:segs},(_,i)=>`<span class="segbar__seg${i<done?" is-done":""}"></span>`).join("")+`</div></div>`:"")+
        (s.next?`<div class="sum-next sum-split__cell"><p class="sum-split__k sum-next__lab">${esc(t("summary.next"))}</p>`+
          `<p class="sum-next__day">${esc(dayLabel(s.next.day))}</p>`+
          `<p class="sum-next__meta">${esc(tOne("today.exercise_count",s.next.exercises))}</p></div>`:"")+`</div>`)}
    // The session in History, after the report it summarises.
    out.push(`<p class="sum-see"><button type="button" id="sumSee">${esc(t("summary.see_session"))}</button></p>`);
    // A backup the lifter does not have to remember (Packet E): one quiet cue, only when a copy is due.
    if(backupCueDue())out.push(`<div class="sum-backup" id="sumBackup">`+
      `<p class="sum-backup__text" id="sumBackupText">${esc(t("summary.backup.body"))}</p>`+
      `<div class="sum-backup__actions"><button type="button" class="text-link sum-backup__save" id="sumBackupSave" aria-describedby="sumBackupText">${esc(t("summary.backup.save"))}</button>`+
      `<button type="button" class="text-link sum-backup__dismiss" id="sumBackupDismiss">${esc(t("summary.backup.dismiss"))}</button></div></div>`);
    // Share is the strong action (owner decisions, 2026-11-05) and sends the card in view; Done ends the session.
    out.push(`<div class="sum-actions"><button type="button" class="btn btn--cta btn--noarrow" id="sumShare">${esc(t("summary.share"))}</button>`+
      `<button type="button" class="btn btn--steel" id="sumDone">${esc(t("summary.done"))}</button></div>`);
    return out.join("")}

  /** The summary's totals count up to their figures over 600 ms (motion amendment M2, owner decision on #295).
   *  They have a separate bounded run from Plan 084's saved-profile arc: no row stagger, overshoot or odometer.
   *  The ramp always lands on exactly the
   *  figure the markup already rendered, so a reader who never sees the motion reads the same page. The
   *  motion layer owns the reduced-motion decision: under it, or in a tab with no screen to animate onto,
   *  the finished figures the markup carries stay put and nothing is repainted. */
  const SUMMARY_RAMP_MS=600;
  /** @type {{ raf: number, land: number } | null} */
  let summaryRamp=null;
  function stopSummaryRamp(){
    if(!summaryRamp)return;
    cancelAnimationFrame(summaryRamp.raf);clearTimeout(summaryRamp.land);summaryRamp=null}
  /** @param {Element | null} root */
  function rampSessionStats(root){
    stopSummaryRamp();
    const cells=/** @type {HTMLElement[]} */ ([...(root?.querySelectorAll("[data-ramp]")||[])]);
    if(!cells.length)return;
    const reduced=motionReduced()??!!window.matchMedia?.("(prefers-reduced-motion:reduce)").matches;
    if(reduced||document.hidden)return;
    const targets=cells.map(el=>({el,to:+/** @type {string} */ (el.dataset.ramp)||0,k:el.dataset.kfmt==="1"}));
    /** @param {number} e */
    const paint=e=>{for(const{el,to,k}of targets)el.textContent=k?kfmt(to*e):fmt(Math.round(to*e))};
    const run={raf:0,land:0};summaryRamp=run;
    const finish=()=>{if(summaryRamp!==run)return;cancelAnimationFrame(run.raf);clearTimeout(run.land);summaryRamp=null;paint(1)};
    paint(0);
    // rAF stops in a backgrounded tab. This timer is what guarantees the figures are never left short of
    // their final value for a lifter who looks back at the screen.
    run.land=setTimeout(finish,SUMMARY_RAMP_MS+400);
    const start=performance.now();
    /** @param {number} now */
    const step=now=>{
      if(summaryRamp!==run)return;
      // A frame timestamp can predate the moment the ramp started; clamp so a figure never dips below zero.
      const p=Math.min(1,Math.max(0,(now-start)/SUMMARY_RAMP_MS));
      if(p>=1)return finish();
      paint(1-Math.pow(1-p,3));
      run.raf=requestAnimationFrame(step)};
    run.raf=requestAnimationFrame(step)}
  /** @param {SessionSummaryPresentation} s */
  function renderSessionSummary(s){
    const body=$("#sessionSummaryBody");if(!body)return;
    stopSummaryRamp();stopSummaryProfileFill();
    body.innerHTML=sessionSummaryHtml(s);
    const finding=$("#sumFinding");if(finding)finding.onclick=()=>openSummaryProfile(s);
    const profile=$("#sumProfileOpen");if(profile)profile.onclick=()=>openSummaryProfile(s);
    const reader=$("#sumProfileLift");if(reader)reader.onclick=async()=>{
      await openSummaryProfile(s);openProfilePage({key:reader.dataset.lift})};
    paintSummaryCards(s);
    const done=$("#sumDone");if(done)done.onclick=()=>closeSessionSummary();
    const share=$("#sumShare");if(share)share.onclick=()=>openShareSheet(share);
    const see=$("#sumSee");if(see)see.onclick=()=>{
      startReadingHistory(s.session);
      closeSessionSummary({nav:"history"})};
    wireSummaryBackupCue()}

  function wireSummaryBackupCue(){
    const cue=$("#sumBackup");if(!cue)return;
    const save=/** @type {HTMLButtonElement} */ ($("#sumBackupSave"));
    const dismiss=/** @type {HTMLButtonElement} */ ($("#sumBackupDismiss"));
    save.onclick=async()=>{
      if(save.disabled)return;save.disabled=true;
      let result;try{result=await exportJson()}catch{result=null}
      if(!result||!(result.localOk||result.idbOk)){save.disabled=false;return}
      const done=document.createElement("p");
      done.className="sum-backup__done";done.setAttribute("role","status");done.tabIndex=-1;
      done.textContent=t("settings.storage.last_backup",{lastBackup:lastBackupDate()});
      cue.replaceWith(done);done.focus({preventScroll:true})};
    dismiss.onclick=()=>{
      dismissBackupCue();
      cue.remove();$("#sumDone")?.focus({preventScroll:true})}}

  /* ---- The finish model: what a saved session says about itself (Plan 088 W22) ---- */
  /** Hard sets this session put into each muscle — the volume audit's counting
   *  rule (direct 1, partial ½, RIR within the ceiling), scoped to one session. */
  function sessionMuscleWork(/** @type {any} */ rows){
    const hr=normHardRir(host.state.settings.hardRir),m=new Map();
    for(const x of rows){
      if(!isHardWorkingRow(x,hr))continue;
      const mus=rowMuscles(x);
      for(const p of muscles(mus.primary))addVol(m,p,1,0);
      for(const s of muscles(mus.secondary))addVol(m,s,0,.5)}
    // Equal shares break toward the muscle that took the direct work: two sets
    // trained head-on outrank two halves picked up as an assister.
    return[...m].map(([name,v])=>({name,sets:v.d+v.p,direct:v.d})).filter(x=>x.sets>0)
      .sort((a,b)=>b.sets-a.sets||b.direct-a.direct||a.name.localeCompare(b.name))}

  /** What a set of saved rows says about each lift it touched: the canonical outcome state (read from the evidence
   *  projection, never derived here), the sets performed, the record it set when `prs` carries one, and the engine's
   *  next target. The session summary and Today's finished day both read their lift groups from here. */
  function summaryReadbackSets(/** @type {any} */ rows){
    const perSet=/** @param {any} row */ row=>({load:+row.load,reps:+row.reps,...(partialCount(row)?{partialReps:row.partialReps}:{})});
    const sets=[...rows].sort((a,b)=>(+a.set||0)-(+b.set||0));
    const top=sets.reduce((a,b)=>+b.load>+a.load||
      sameLoad(+a.load,+b.load)&&(+b.reps>+a.reps||+b.reps===+a.reps&&savedPartialWin(a,b,{sameSession:true}))?b:a);
    return{sets:sets.map(perSet),...(sets.some(partialCount)?{bestSet:perSet(top)}:{})}}

  function sessionOutcomeGroups(/** @type {any} */ rows,/** @type {any} */ prs=[]){
    const work=performedWorkingRows(rows);
    // The session is already durable when this runs. Read the single canonical
    // evidence projection and keep only the lifts this completion actually
    // touched; summary presentation never derives a second outcome heuristic.
    const completedLiftIds=new Set(work.map(liftKey));
    const namesByLift=new Map(work.map(/** @param {any} row */ row=>[liftKey(row),displayName(row)]));
    const evidence=strengthEvidenceRecords("current-block")
      .filter(/** @param {any} record */ record=>completedLiftIds.has(record.exerciseId))
      .map(/** @param {any} record */ record=>{
        const sufficient=record.evidenceState==="sufficient"&&host.EVIDENCE_OUTCOME_KEYS[record.outcome];
        const baseline=!sufficient&&record.evidenceState==="insufficient"&&
          record.evidenceCount===1&&record.reason==="single-observation";
        return{exerciseId:record.exerciseId,
          name:namesByLift.get(record.exerciseId)||currentExerciseForLiftKey(record.exerciseId)?.name||record.exerciseId,
          kind:sufficient?"outcome":baseline?"baseline":"insufficient",
          evidenceState:record.evidenceState,evidenceCount:record.evidenceCount,
          reason:record.reason??null,...(sufficient?{outcome:record.outcome}:{})}});
    // The first-session sentence is valid only when every lift in this completion
    // is genuinely a first observation. A prior-but-insufficient record must not
    // disappear into the old \"no outcome\" fallback.
    const showBaseline=evidence.length>0&&evidence.every(/** @param {any} item */ item=>item.kind==="baseline");
    // One group per lift: its outcome state, the sets it performed, the record it set and the engine's
    // next target. The state reads the canonical evidence above; the target is recommendation() on the log
    // that now holds this session. Nothing is derived here.
    const byLift=new Map();
    for(const row of work){const key=liftKey(row);if(!byLift.has(key))byLift.set(key,{liftKey:key,name:displayName(row),rows:[]});byLift.get(key).rows.push(row)}
    const liftGroups=[...byLift.values()].map(group=>{
      const item=evidence.find(/** @param {any} entry */ entry=>entry.exerciseId===group.liftKey),slot=currentExerciseForLiftKey(group.liftKey);
      const rec=slot?recommendation(slot):null,line=slot&&rec&&rec.status!=="manual"?setsTargetLine(slot,rec):"";
      // The session the lift was last logged in: the one its outcome word describes when a day holds two.
      const latest=group.rows.reduce((/** @type {any} */ a,/** @type {any} */ b)=>compareLogChronology(a,b)<=0?b:a);
      return{liftKey:group.liftKey,exerciseId:slot?.id??null,name:group.name,session:latest.session??null,
        ...summaryReadbackSets(group.rows),
        state:item?.kind==="outcome"?{kind:"outcome",outcome:item.outcome}:item?.kind==="baseline"?{kind:"baseline"}:{kind:"insufficient",reason:item?.reason??null},
        pr:prs.find(/** @param {any} entry */ entry=>entry.liftKey===group.liftKey)||null,
        next:line?{glyph:rxVerdict(rec),line}:null}});
    return{evidence,showBaseline,liftGroups}}

  /* ---- The finish screen's numbers ----
     Strength gained this block, records and load moved. Unsupported figures give
     their place to the working-set and total-rep counts. */
  const SUMMARY_TILES=["strength","records","volume"],SUMMARY_TILE_FALLBACKS=["sets","reps"];
  const strengthKey=/** @param {any} row */ row=>`${liftKey(row)}\u0000${row.strengthConvention||"load"}`;
  /** The day's first lift that can set a record, and how much heavier its top working set is than in the block's first
   *  session with that lift, in the same convention. Null outside a block, in week 1, or when it is not heavier. */
  function strengthGainedThisBlock(/** @type {any} */ rows,/** @type {any} */ prevLog){
    const started=host.state.programMeta?.started,week=mesocycleWeek().current;
    if(!started||!(week>=2))return null;
    const mine=performedWorkingRows(rows).filter(/** @param {any} row */ row=>row.strengthComparable);
    if(!mine.length)return null;
    const key=strengthKey(mine[0]);
    const past=performedWorkingRows(prevLog).filter(/** @param {any} row */ row=>row.strengthComparable&&strengthKey(row)===key&&String(row.date)>=started);
    if(!past.length)return null;
    const first=past.reduce((/** @type {any} */ a,/** @type {any} */ b)=>compareLogChronology(a,b)<=0?a:b).session;
    const then=Math.max(...past.filter(/** @param {any} row */ row=>row.session===first).map(/** @param {any} row */ row=>+row.load));
    const now=Math.max(...mine.filter(/** @param {any} row */ row=>strengthKey(row)===key).map(/** @param {any} row */ row=>+row.load));
    return now>then&&!sameLoad(now,then)?{name:displayName(mine[0]),liftKey:liftKey(mine[0]),delta:now-then}:null}
  /** The tiles in order: each default the session can back, else the next fallback. */
  function summaryTiles(/** @type {any} */ facts){
    // Only show a gain or record when the session supports it.
    const /** @type {Record<string, boolean>} */ backed={strength:!!facts.strength,records:facts.records>0,volume:true,sets:true,reps:true};
    const fallbacks=SUMMARY_TILE_FALLBACKS.filter(id=>backed[id]);
    return SUMMARY_TILES.map(id=>backed[id]?id:fallbacks.shift()).filter(Boolean)}
  /** The selected record (first by default), else the first improved lift; none otherwise. */
  function summaryLeadCard(/** @type {any} */ prs,/** @type {any} */ liftGroups,leadIndex=0){
    const pr=prs[leadIndex]||prs[0];
    if(pr)return{kind:"record",name:pr.name,liftKey:pr.liftKey,load:pr.load,reps:pr.reps,...(partialCount(pr)?{partialReps:pr.partialReps}:{}),pr};
    const lift=liftGroups.find(/** @param {any} group */ group=>group.state.kind==="outcome"&&group.state.outcome==="improved");
    if(!lift)return null;
    const top=lift.bestSet||lift.sets.reduce((/** @type {any} */ a,/** @type {any} */ b)=>b.load>a.load||(sameLoad(b.load,a.load)&&b.reps>a.reps)?b:a);
    return{kind:"improved",name:lift.name,liftKey:lift.liftKey,load:top.load,reps:top.reps,...(partialCount(top)?{partialReps:top.partialReps}:{}),pr:null}}

  function sessionFinding(/** @type {any} */ rows,/** @type {any} */ prevLog,/** @type {any} */ date){
    const readings=findingReadings();
    const derive=(/** @type {any} */ log,asOf=date)=>RepForgeProgressModel.buildFindings(readLogRows(log),host.state.program,host.state.programMeta,asOf,readings);
    const previous=prevLog||[];
    // A calendar finding can become available between sessions, without a set on its release date.
    const previousDate=previous.reduce((/** @type {any} */ last,/** @type {any} */ row)=>row.date<=date&&row.date>last?row.date:last,"")||date;
    const before=new Set(derive(previous,previousDate).released.map(/** @param {any} finding */ finding=>finding.id));
    const after=derive([...(prevLog||[]),...rows]);
    const finding=after.released.find(/** @param {any} finding */ finding=>!before.has(finding.id));
    const need=after.next?.need?t("finding.next",{need:findingNeedText(after.next)}):"";
    return{finding:finding?{id:finding.id,text:[findingText(finding),need].filter(Boolean).join(" ")}:null,findingNeed:need}}

  /** Everything the finished session earns the right to say about itself. */
  function buildSessionSummary(/** @type {any} */ {rows,prevLog,session,date,day:sessDay,startedAt}){
    // Test-only fault seam for the post-commit boundary. The completion owner
    // has already returned a settled durable result before this derivation runs.
    if(window.__repforgeSummaryFault==="canonical"){
      delete window.__repforgeSummaryFault;
      throw new Error("summary canonical derivation fault")}
    const meso=mesocycleWeek(),week=weeklySnapshot(date);
    const ds=days(),idx=Math.max(0,ds.indexOf(sessDay)),next=ds.length>1?ds[(idx+1)%ds.length]:null;
    const prs=sessionPRs(rows,prevLog);
    const{evidence,showBaseline,liftGroups}=sessionOutcomeGroups(rows,prs);
    const outcomes=evidence.filter(/** @param {any} item */ item=>item.kind==="outcome")
      .map((/** @type {any} */ {exerciseId,outcome,name})=>({exerciseId,outcome,name}));
    // A clock only earns a slot when it plausibly measured this session: a draft
    // resumed the next morning would otherwise report a nine-hour workout.
    const mins=startedAt?Math.round((Date.now()-startedAt)/60000):0;
    const strength=strengthGainedThisBlock(rows,prevLog);
    return{session,date,day:sessDay,
      ...sessionFinding(rows,prevLog,date),
      profileChange:sessionProfileChange(rows,prevLog),
      strength,
      reps:sum(performedWorkingRows(rows).map(/** @param {any} row */ row=>+row.reps)),
      tiles:summaryTiles({strength,records:prs.length}),
      leadIndex:0,
      lead:summaryLeadCard(prs,liftGroups),
      sets:rows.filter(isWork).length,
      volume:movedTonnage(rows),
      lifts:new Set(performedWorkingRows(rows).map(liftKey)).size,
      minutes:mins>=1&&mins<=480?mins:null,
      prs,
      liftGroups,
      outcomes,
      evidence,
      showBaseline,
      muscles:sessionMuscleWork(rows),
      week:{done:week.completedDays,planned:week.plannedDays},
      meso:{current:meso.current,total:meso.total,isComplete:meso.isComplete},
      next:next?{day:next,exercises:exercises(next).length}:null}}
  /** The same performed identities and projection on both sides of this acknowledged save. */
  function sessionProfileChange(/** @type {any} */ rows,/** @type {any} */ prevLog){
    const log=[...prevLog,...rows],asOf=today(),before=savedProfile(prevLog,asOf),after=savedProfile(log,asOf);
    const changes=after.lifts.filter(/** @param {any} lift */ lift=>lift.active).map(/** @param {any} lift */ lift=>{
      const previous=before.lifts.find(/** @param {any} item */ item=>item.key===lift.key);
      return{lift,stages:lift.transitions.slice(previous?.transitions.length||0),
        dates:lift.depthDates.length-(previous?.depthDates.length||0)}});
    return{before,after,log,changes,stages:sum(changes.map(/** @param {any} item */ item=>item.stages.length)),dates:sum(changes.map(/** @param {any} item */ item=>item.dates))}}
  /** A past session as the cards draw it (finish-share PR 4): the same numbers the finish screen gave it, read from the
   *  log as it stood when the session was saved. Records compare with what came before it; outcome words are History's
   *  own per-session outcomes, not the current block's; the week is the block week History shows. Null for a session
   *  with no working sets. */
  function historyShareSummary(/** @type {any} */ sid,/** @type {{ week?: any }} */ {week=null}={}){
    const id=String(sid),rows=host.state.log.filter(/** @param {any} row */ row=>String(row?.session??"")===id),work=performedWorkingRows(rows);
    if(!work.length)return null;
    const first=rows.reduce((/** @type {any} */ a,/** @type {any} */ b)=>compareLogChronology(a,b)<=0?a:b);
    const prevLog=host.state.log.filter(/** @param {any} row */ row=>String(row?.session??"")!==id&&compareLogChronology(row,first)<0);
    const prs=sessionPRs(rows,prevLog),byLift=new Map();
    for(const row of work){const key=liftKey(row);if(!byLift.has(key))byLift.set(key,{liftKey:key,name:displayName(row),rows:[]});byLift.get(key).rows.push(row)}
    const raw=new Map();for(const row of rows.filter(isWork)){const key=liftKey(row);if(!raw.has(key))raw.set(key,[]);raw.get(key).push(row)}
    const liftGroups=[...byLift.values()].map(group=>{
      const outcome=historySessionOutcome(raw.get(group.liftKey)||[])?.status;
      return{liftKey:group.liftKey,name:group.name,session:id,
        ...summaryReadbackSets(group.rows),
        state:outcome==="improved"?{kind:"outcome",outcome:"improved"}:{kind:"insufficient",reason:null},
        pr:prs.find(/** @param {any} entry */ entry=>entry.liftKey===group.liftKey)||null,next:null}});
    const date=first.date,strength=week>=2?strengthGainedThisBlock(rows,prevLog):null;
    const seconds=host.state.sessionTiming?.[id]?.durationSeconds,/** @type {any} */ mins=Number.isFinite(seconds)?Math.round(seconds/60):null;
    return{session:id,date,day:first.day,strength,
      reps:sum(work.map(/** @param {any} row */ row=>+row.reps)),
      tiles:summaryTiles({strength,records:prs.length}),
      leadIndex:0,
      lead:summaryLeadCard(prs,liftGroups),
      sets:rows.filter(isWork).length,volume:movedTonnage(rows),prs,liftGroups,
      minutes:mins>=1&&mins<=480?mins:null,
      meso:{current:week??null}}}

  return Object.freeze({
    summaryGroupHtml, renderSessionSummary, summaryUnseenFinding, stopSummaryRamp, rampSessionStats,
    stopSummaryProfileFill, playSummaryProfileFill, buildSessionSummary, sessionOutcomeGroups, summaryLeadCard,
    historyShareSummary,
    // Read by the tests only.
    summaryReadbackSets,
  });
});
