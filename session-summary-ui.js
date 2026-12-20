/* Completed-session report and Today lift markup (Plan 088 W3). */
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

  return Object.freeze({
    summaryGroupHtml, renderSessionSummary, summaryUnseenFinding, stopSummaryRamp, rampSessionStats,
    stopSummaryProfileFill, playSummaryProfileFill,
  });
});
