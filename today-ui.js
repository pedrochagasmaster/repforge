/* Today, the live card above the dock and the mini bar (Plan 088 W21). It reads the workout draft and never writes it. */
(function (root, create) {
  root.TauriferTodayUi = Object.freeze({ create });
})(window, /** @param {TodayHost} host */ function create(host) {
  "use strict";
  const {
    $, $$, t, tp, tOne, esc, fmt, kfmt, fmtLoad, fmtClock, toDisplay, unitLabel, today, localIsoDate, isWork,
    rowMuscles, movedTonnage, liftKey, nextDayAfter, sessionOutcomeGroups, summaryGroupHtml, canTakeFocus,
    programPrescriptionSummary, noRepPrescription, setSuggestion, sessionExercise, recommendation, rxVerdict, rxSetsLine,
    verdictMarkHtml, last, exerciseDisplayName, partialMarkup, dayLabel, days, exercises, hasProgramContent,
    draftHasProgress, restState, formatLongDate, weekdayLetters, weeklySnapshot, mesocycleWeek, mesocycleWeekCopy,
    isProgramDeloadWeek, weekRange, programWeekContext, DraftStore, todayEstimateNotice, findingNeedText,
    enterWorkout, navTo, setStatsSeg, openHistorySession, nudgeRest, startOnboarding, renderTodayCards,
    todayRowContext, openExerciseView, renderFocusDeloadLine, renderTodayProfile, openTodayEstimateInfo, isWorkoutActive,
  } = host;

  /** Sessions saved today, in the order they were logged. */
  function sessionsToday(){const iso=today(),by=new Map();
    for(const r of host.state.log){if(String(r.date)!==iso)continue;
      const k=String(r.session||iso);
      let s=by.get(k);if(!s){s={session:k,day:r.day,rows:[]};by.set(k,s)}
      s.rows.push(r)}
    return [...by.values()]}
  /** What today already holds, or null when nothing is logged yet. Today swaps its
   *  whole session block for this: a finished day is not one to start again. */
  /** @param {TodayWeek | null | undefined} week */
  function todayRecap(week){const sessions=sessionsToday();if(!sessions.length)return null;
    const iso=today(),work=sessions.flatMap(s=>s.rows).filter(isWork);
    const doneDays=[...new Set(sessions.map(s=>s.day).filter(Boolean))];
    // A lift's first appearance sets its bests without beating anything, so only
    // events carrying a delta are records the lifter actually broke today.
    const prLifts=new Set((week?.prs||[])
      .filter(/** @param {any} ev */ ev=>String(ev.date)===iso&&(ev.deltaLoad!=null||ev.deltaReps!=null||ev.deltaE1rm!=null))
      .map(/** @param {any} ev */ ev=>ev.liftKey));
    return{sessions,days:doneDays,lastDay:sessions.at(-1).day||host.day,
      muscles:[...new Set(work.map(r=>String(rowMuscles(r).primary||"").split(",")[0].trim()).filter(Boolean))].slice(0,3),
      sets:work.length,volume:movedTonnage(work),prs:prLifts.size,
      lifts:new Set(work.map(liftKey)).size,rows:sessions.flatMap(s=>s.rows),session:sessions.at(-1).session}}
  /** The program day that follows the last one trained today. */
  function dayAfterTrainedToday(){const done=sessionsToday();
    return nextDayAfter(done.length?done.at(-1).day:host.day)}
  /* Today's finished day (OG-6 `today/done`, Direction D 4.1): the day's name, its totals, the record line and the shipped
     note, then each lift's outcome word and the engine's next target. The words and targets come from the same lift groups the
     session summary reads (`sessionOutcomeGroups`), so Today can never disagree with the screen it sends you to. */
  /** @param {TodayRecap} recap */
  function todayDoneHtml(recap){
    const{liftGroups,showBaseline}=sessionOutcomeGroups(recap.rows),s={showBaseline,session:recap.session};
    // The figure in Sans with its unit once, small, as the finish screen draws it (#621).
    const cell=/** @param {string | number} n @param {string} cap @param {string} [unit] */ (n,cap,unit)=>`<div class="statrow__cell"><div class="statrow__val">${esc(n)}${unit?`<small>${esc(unit)}</small>`:""}</div><div class="statrow__cap">${esc(cap)}</div></div>`;
    return `<div class="today-done">`+
      `<div class="today-session__name today-session__name--day today-done__name"><span class="today-done__check" aria-hidden="true"></span>`+
      `${esc(recap.days.join(" \u00b7 ")||t("today.done_title"))}</div>`+
      `<div class="statrow sum-stats">${cell(fmt(recap.sets),tp(recap.sets,"set"))}${cell(kfmt(toDisplay(recap.volume)),t("stats.cap.moved"),unitLabel())}`+
      `${cell(fmt(recap.lifts),tp(recap.lifts,"lift"))}</div>`+
      (recap.prs?`<p class="today-done__pr">${esc(recap.prs===1?t("today.done_pr_one"):t("today.done_prs",{n:recap.prs}))}</p>`:"")+
      `<p class="today-done__note">${esc(t("today.done_note"))}</p>`+
      (liftGroups.length?`<h3 class="sum-sec today-done__head">${esc(t("summary.outcome_head"))}</h3><div class="sum-grps today-done__lifts">`+
        liftGroups.map(lift=>summaryGroupHtml(lift,s,{compact:true})).join("")+`</div>`:"")+`</div>`}
  /** Whichever action Today is currently leading with — the start CTA, or the
   *  recap's review action once the day's session is saved. */
  function todayPrimaryControl(){
    for(const sel of["#startWorkout","#reviewTodaySession"]){const el=$(sel);if(el&&canTakeFocus(el))return el}
    return $("#todayDash .page-title")}
  /** Today's recap hands off to History, opened on the session it describes. */
  function openTodaySessionInHistory(){const done=sessionsToday();if(!done.length)return;
    const sid=done.at(-1).session;openHistorySession(sid)}
  /* ---- Today prescription (Direction D, spec 4.1) ----
     The table reads recommendation(ex) for every exercise of the selected day.
     Nothing here decides a load or a reps target: the load is recommendation().load,
     the reps come from setSuggestion() or the authored strategy parameters, and the
     verdict glyph only names the status and reason the engine already attached. */
  const TODAY_TALLY_ORDER=["up","hold","down","new","manual"];
  const /** @type {Record<string, string[]>} */ TODAY_TALLY_KEYS={
    up:["today.tally.up.one","today.tally.up.other"],
    hold:["today.tally.hold.one","today.tally.hold.other"],
    down:["today.tally.down.one","today.tally.down.other"],
    new:["today.tally.new.one","today.tally.new.other"],
    manual:["today.tally.manual.one","today.tally.manual.other"]};
  /** @param {any} ex @param {TodayRecommendation} rec */
  function rxTargetText(ex,rec){
    const noRep=noRepPrescription(ex);
    if(noRep)return noRep.summary;
    if(ex?.hasRepTarget===false)return programPrescriptionSummary(ex);
    if(rec.status==="manual")return t("today.target.manual",{sets:ex.sets,min:ex.min,max:ex.max});
    if(rec.status==="configuration_required")return t("today.target.setup",{sets:ex.sets,min:ex.min,max:ex.max});
    const first=setSuggestion(ex,1,rec,{},null);return `${ex.sets} × ${first.reps??ex.min}`}
  /** Pure view model: one row per exercise of the day, built once per render. */
  /** @param {any[]} exs @param {any} [live] */
  function todayRxModel(exs,live=null){
    return exs.map(/** @param {any} ex */ ex=>{
      const shown=sessionExercise(ex),rec=recommendation(shown),glyph=rxVerdict(rec),prev=last(shown);
      const status=live?todayLiveRowStatus(live,ex.id):null,sets=live?.per?.[ex.id];
      // During a session the row says where the exercise stands; one not started yet keeps what it had last time.
      const sub=status==="skipped"||host.activeWorkoutDraft?.exercises?.[ex.id]?.status==="skipped"?t(live?"today.live.skipped":"log.skipped")
        :status==="current"&&!sets?.done?t("today.live.up_next")
        :status&&status!=="todo"?t("today.live.sets",{done:sets.done,total:sets.total})
        :prev.length?t("today.sub.before",{sets:rxSetsLine(prev,false,{marked:true})}):t("today.sub.first");
      return{ex:shown,rec,glyph,sub,status,sets,load:rec.status==="manual"||rec.load==null?null:rec.load,target:rxTargetText(shown,rec)}})}
  /** Where one exercise stands in the open session: done, partial, skipped, current, or todo (not started). */
  /** @param {TodayLive} live @param {string} id */
  function todayLiveRowStatus(live,id){
    const sets=live.per?.[id];if(!sets)return null;
    if(sets.skipped)return"skipped";
    if(id===live.current)return"current";
    if(sets.total&&sets.done>=sets.total)return"done";
    return sets.done>0?"partial":"todo"}
  /** The leading mark of a row in an open session (the prototype's status column): always the lift's progress, never a
   *  verdict (coordinator review, 2026-10-24). It is Focus's marker with the lift's place in the session: solid ink with a
   *  check when done, orange when current, an outline when still to come, inked part way round once started. A skipped
   *  lift is out of the count and has a dashed ring. */
  /** @param {TodayRow} row @param {number} place */
  function todayLiveMarkHtml(row,place){
    const{status,sets}=row;
    if(status==="done")return `<span class="rxstat rxstat--done"><span class="icon-mask icon-mask--check icon-mask--sm"></span></span>`;
    if(status==="partial")return `<span class="rxstat rxstat--partial" style="--rxstat-p:${Math.round(100*sets.done/Math.max(1,sets.total))}%">${place}</span>`;
    if(status==="skipped")return `<span class="rxstat rxstat--skipped"></span>`;
    if(status==="current")return `<span class="rxstat rxstat--current">${place}</span>`;
    if(status==="todo")return `<span class="rxstat rxstat--todo">${place}</span>`;
    return""}
  /** @param {TodayRow[]} model */
  function todayTallyHtml(model){
    const /** @type {Record<string, number>} */ counts={};for(const row of model)counts[row.glyph]=(counts[row.glyph]||0)+1;
    const items=TODAY_TALLY_ORDER.filter(g=>counts[g]).map(g=>
      `<li class="today-tally__i">${verdictMarkHtml(g)}<span>${esc(t(TODAY_TALLY_KEYS[g][counts[g]===1?0:1],{n:counts[g]}))}</span></li>`);
    return items.length?`<ul class="today-tally">${items.join("")}</ul>`:""}
  /** @param {TodayRow} row @param {number} index @param {number} place */
  function todayRxRowHtml(row,index,place){
    const{ex,rec,glyph}=row,verdictId=`rxv${index}`,statusId=`rxs${index}`,hasVerdict=!!rec.label&&glyph!=="manual";
    const isSkipped=row.status==="skipped"||host.activeWorkoutDraft?.exercises?.[ex.id]?.status==="skipped";
    const describedBy=[hasVerdict?verdictId:"",isSkipped||row.status?statusId:""].filter(Boolean).join(" ");
    return `<div class="today-rx__row${isSkipped?" is-skipped":""}${row.status==="current"?" is-current":""}" data-context-row="${esc(ex.id)}" tabindex="-1" role="group" aria-label="${esc(exerciseDisplayName(ex))}" aria-describedby="todayRowActionsHint"><button type="button" class="rxrow${glyph==="manual"?" is-manual":""}" data-exopen="${esc(ex.id)}" data-verdict="${esc(glyph)}"${row.status?` data-lift-status="${row.status}"`:""} aria-label="${esc(t("log.open_exercise_aria",{name:exerciseDisplayName(ex)}))}"${describedBy?` aria-describedby="${describedBy}"`:""}>`+
      (row.status?`<span class="rxrow__mark" aria-hidden="true">${todayLiveMarkHtml(row,place)}</span>`:"")+
      `<span class="rxrow__name">${esc(exerciseDisplayName(ex))}<span class="rxrow__sub" id="${statusId}">${partialMarkup(row.sub)}</span></span>`+
      // The target reads as Focus's does: the load is the figure, with its verdict mark before it and its unit small after
      // it, and the sets and reps stand under it. With no load the sets and reps are the target.
      `<span class="rxrow__side${row.load==null?" rxrow__side--noload":""}">`+
      (row.load!=null?`<span class="rxrow__fig">${row.status?"":`<span class="rxrow__mark">${verdictMarkHtml(glyph)}</span>`}<span class="rxrow__load" data-parity-target="${esc(ex.id)}">${esc(fmtLoad(row.load))}</span><small class="rxrow__unit">${esc(unitLabel())}</small></span>`:"")+
      `<span class="rxrow__target">${esc(row.target).replace(/\u00d7/g,`<span class="rxrow__op">\u00d7</span>`)}</span></span>`+
      (hasVerdict?`<span class="visually-hidden" id="${verdictId}">${esc(rec.label)}</span>`:"")+`</button><button type="button" class="native-row-menu visually-hidden" data-row-menu="${esc(ex.id)}" aria-haspopup="menu"${isSkipped?` aria-describedby="${statusId}"`:""} aria-label="${esc(t("program.editor.more"))}: ${esc(exerciseDisplayName(ex))}"><span class="icon-mask icon-mask--overflow" aria-hidden="true"></span></button></div>`}
  /** @param {any[]} exs @param {TodayLive | null} [live] */
  function todayRxHtml(exs,live=null){
    if(!exs.length)return"";
    const model=todayRxModel(exs,live);
    // During a session the live card leads straight into the status rows (owner-approved mock A): no verdict tally. With no
    // session the day's title line and its verdict tally lead into the rows (the prototype, owner 2026-10-28: no visible
    // heading or meta). Each load carries its unit, so the rows need no column heads (owner request, 2026-12-25). Either
    // way the heading stays for assistive technology, and it names the list.
    const title=`<h3 class="visually-hidden" id="todayRxTitle">${esc(t("today.rx.title"))}</h3>`;
    const head=live?title:todayTallyHtml(model)+title;
    return head+
      `<p class="visually-hidden" id="todayRowActionsHint">${esc(t("today.row_actions_hint"))}</p><div class="today-rx${live?" today-rx--live":""}" id="todayExList" role="group" aria-labelledby="todayRxTitle"><div class="today-rx__grid">`+
      model.map(/** @param {TodayRow} row @param {number} index */ (row,index)=>
        todayRxRowHtml(row,index,model.slice(0,index).filter(/** @param {TodayRow} before */ before=>before.status!=="skipped").length+1)).join("")+`</div></div>`}
  /* The unfinished-session band (OG-6 `today/draft-resume`, Direction D 4.1): a status line above the prescription that
     says a session is open and where the lifter left it. It reads the draft and never writes it. The position uses the
     Focus position format (`focus.head.day_ex`) over the draft's exercise order, skipped lifts left out the way
     `focusList` leaves them out. */
  function draftResumeWhere(){
    let d=host.activeWorkoutDraft;
    if(!d){try{d=JSON.parse(DraftStore.readRaw()||"null")}catch{d=null}}
    if(!d||typeof d!=="object")return dayLabel(host.day);
    if(d.schemaVersion===2&&Array.isArray(d.exerciseOrder)){
      const live=d.exerciseOrder.filter(/** @param {string} id */ id=>d.exercises?.[id]&&d.exercises[id].status!=="skipped");
      const label=dayLabel(d.program?.dayLabel||host.day);
      if(!live.length)return label;
      return t("focus.head.day_ex",{day:label,n:Math.max(0,live.indexOf(d.session?.selectedExerciseId))+1,m:live.length})}
    const named=typeof d.__day==="string"&&days().includes(d.__day)?d.__day:host.day,label=dayLabel(named);
    const skip=new Set(Array.isArray(d.__skipped)?d.__skipped:[]),live=exercises(named).filter(e=>!skip.has(e.id));
    if(!live.length)return label;
    return t("focus.head.day_ex",{day:label,n:Math.max(0,live.findIndex(e=>e.id===d.__selectedExerciseId))+1,m:live.length})}
  /** The open session as Today's live card reads it (owner, 2026-10-23, option A): position, sets, start time.
   *  Read from the draft; never written. Skipped lifts are out of the position and the set count, as Focus leaves them out. */
  /** @returns {any} */
  function todayLiveSession(){
    let d=host.activeWorkoutDraft;
    if(!d){try{d=JSON.parse(DraftStore.readRaw()||"null")}catch{d=null}}
    if(!d||typeof d!=="object")return null;
    const name=dayLabel(d.schemaVersion===2?d.program?.dayLabel||host.day:host.day);
    if(d.schemaVersion!==2||!Array.isArray(d.exerciseOrder))return{name,per:null,started:null};
    const ids=d.exerciseOrder.filter(/** @param {string} id */ id=>d.exercises?.[id]),live=ids.filter(/** @param {string} id */ id=>d.exercises[id].status!=="skipped");
    const /** @type {Record<string, any>} */ per={};let done=0,total=0;
    for(const id of ids){
      const exercise=d.exercises[id],sets=(exercise.setOrder||[]).map(/** @param {any} setId */ setId=>exercise.sets?.[setId]).filter(/** @param {any} set */ set=>set&&set.role!=="warmup");
      const row={done:sets.filter(/** @param {any} set */ set=>set.completion!=="pending").length,total:sets.length,skipped:exercise.status==="skipped"};
      per[id]=row;if(!row.skipped){done+=row.done;total+=row.total}}
    const current=live.includes(d.session?.selectedExerciseId)?d.session.selectedExerciseId:live[0]??null;
    const started=Date.parse(d.session?.startedAt||"");
    return{name,per,current,index:Math.max(0,live.indexOf(current))+1,count:live.length,done,total,started:Number.isFinite(started)?started:null}}
  /** @param {TodayLive | null | undefined} live */
  function todayLiveElapsed(live){
    const minutes=live?.started==null?0:Math.max(0,Math.floor((Date.now()-live.started)/60000));
    return minutes<60?t("today.live.minutes",{n:minutes}):t("today.live.hours",{h:Math.floor(minutes/60),m:minutes%60})}
  /** The card's host stands under the program block and is empty (zero height) while no session is open, so the
   *  first card measures in from nothing (S2: `animateDisclosure`, the R1c vocabulary's `revealIn`). */
  function todayLiveHost(){
    let host=$("#todayLive");if(host)return host;
    const before=$("#todaySessionLabel");if(!before?.parentNode)return null;
    host=document.createElement("div");host.id="todayLive";host.className="today-live-host";
    before.parentNode.insertBefore(host,before);return host}
  let todayLiveTimer=0;
  /** Draw the live card while a session is open and Today is in view; take it away otherwise. A render that finds the
   *  card there keeps it and rewrites only its words, so its dot keeps pulsing; the render that adds it measures it
   *  open, or draws it at once under reduced motion. The elapsed time moves on by itself while the card is up. */
  /** @param {TodayLive | null} live */
  function renderTodayLive(live){
    const host=todayLiveHost();if(!host)return;
    clearInterval(todayLiveTimer);todayLiveTimer=0;
    if(!live){host.innerHTML="";host.removeAttribute("style");host.onclick=null;return}
    const where=live.per?t("today.live.where",{i:live.index,n:live.count,done:live.done,total:live.total}):draftResumeWhere();
    const share=live.per&&live.total?Math.round(100*live.done/live.total):0;
    const words={elapsed:t("today.live.in_progress",{time:todayLiveElapsed(live)}),name:live.name,where};
    const card=host.querySelector(".today-live");
    if(card){
      for(const[key,text]of Object.entries(words)){const el=card.querySelector(`[data-live="${key}"]`);if(el&&el.textContent!==text)el.textContent=text}
      const fill=card.querySelector(".today-live__fill");if(fill)fill.style.width=`${share}%`}
    else{
      const html=`<div class="today-live" role="group" aria-labelledby="todayLiveName">`+
        `<p class="today-live__tag"><span class="today-live__dot" aria-hidden="true"></span><span data-live="elapsed">${esc(words.elapsed)}</span></p>`+
        `<h2 class="today-live__name" id="todayLiveName" data-live="name">${esc(words.name)}</h2>`+
        `<p class="today-live__where" data-live="where">${esc(words.where)}</p>`+
        (live.per?`<div class="today-live__bar" data-progress-dimension="exercise-set" data-progress-scope="open-session-sets" aria-hidden="true"><span class="today-live__fill" style="width:${share}%"></span></div>`:"")+
        `<button type="button" class="btn btn--cta today-live__resume" id="todayLiveResume"><span>${esc(t("today.live.resume"))}</span></button></div>`;
      const draw=()=>{host.innerHTML=html};
      if((/** @type {any} */ (window)).RepForgeMotion?.animateDisclosure)(/** @type {any} */ (window)).RepForgeMotion.animateDisclosure(host,true,draw);
      else draw()}
    // A rest already running reads in the tag from the first frame.
    if(sessionRestPhase())paintSessionRest();
    // The card opens the session as Resume does: the button for keyboard and assistive technology, the card for a tap.
    host.onclick=/** @param {any} event */ event=>{if(event.target.closest?.(".today-live"))enterWorkout({})};
    if(live.started!=null)todayLiveTimer=setInterval(()=>{
      const el=$("#todayLive [data-live=\"elapsed\"]");
      if(!el||!el.isConnected||isWorkoutActive()){clearInterval(todayLiveTimer);todayLiveTimer=0;return}
      // While a rest runs the tag is the rest's (paintSessionRest); the session's time waits for it to end.
      if(sessionRestPhase())return;
      const text=t("today.live.in_progress",{time:todayLiveElapsed(live)});if(el.textContent!==text)el.textContent=text},30000)}
  /* ---- The mini bar (owner addendum, 2026-10-23) ----
     While a session is open, every root tab except Today (which has the live card) shows one frosted bar above the
     dock: a ring of the sets done, the session's name, "Exercise {i} of {n} · {elapsed}" and Resume. While a rest runs
     the same bar is the rest timer: the ring counts the rest down, the title reads "Rest 1:24", the line names the next
     set, and +30s extends the real rest. When the rest ends it says "Rest done" for a moment, then goes back to the
     session. It replaces the floating rest pill on those tabs, and Today's card carries the rest in its tag instead, so
     one thing at most sits above the dock. Like a mini player, it stays on root tabs and gives way to pushed pages,
     Settings, Focus, the program editor and the keyboard; sheets cover it. */
  const MINI_BAR_TABS=["stats","history","program"],REST_DONE_HOLD_SEC=10;
  let miniBarTimer=0;
  function miniBarEl(){
    let bar=$("#miniBar");if(bar)return bar;
    bar=document.createElement("div");bar.id="miniBar";bar.className="minibar hidden";
    bar.setAttribute("role","group");bar.setAttribute("aria-labelledby","miniBarTitle");
    // No ring (owner, iPhone, 2026-10-31, as the rest tab is words only): the state is in the words, and the progress is
    // one thin light along the bar's top edge.
    bar.innerHTML=`<span class="minibar__line" data-progress-dimension="exercise-set" data-progress-scope="open-session-sets" aria-hidden="true"><span class="minibar__fill"></span></span>`+
      `<span class="minibar__text"><span class="minibar__title" id="miniBarTitle"></span><span class="minibar__sub"></span></span>`+
      `<span class="minibar__actions"><button type="button" class="minibar__chip" id="miniBarPlus" hidden></button>`+
      `<button type="button" class="minibar__go" id="miniBarResume"></button></span>`;
    // The bar opens the session as Resume does: Focus lives on Today, so the tab changes first. +30s opens nothing.
    bar.onclick=/** @param {any} event */ event=>{if(event.target.closest?.("#miniBarPlus"))return;navTo("log");enterWorkout({})};
    // The tab's end scrolls clear of the bar as it is drawn now: its words, a font arriving or larger text can make it
    // taller after it was placed (owner, iPhone, 2026-10-31).
    if(typeof ResizeObserver==="function")new ResizeObserver(()=>miniBarReserve(bar)).observe(bar);
    bar.querySelector("#miniBarPlus").onclick=()=>nudgeRest(30);
    document.body.append(bar);return bar}
  /** Root tabs other than Today, with nothing pushed over them and no session on screen. */
  function miniBarWanted(){
    if(isWorkoutActive()||!hasProgramContent())return false;
    const b=document.body.classList;
    if(["is-settings","is-onboarding","is-workout","is-focus-wo","is-exercise","is-library","is-preview"].some(c=>b.contains(c)))return false;
    if(document.documentElement.dataset.keyboard==="up")return false;
    const views=$$(".view.active");if(views.length!==1||!MINI_BAR_TABS.includes(views[0].id))return false;
    const view=views[0];
    if(view.id==="history"&&view.classList.contains("is-session-page"))return false;
    if(view.classList.contains("program-editor-installed"))return false;
    return draftHasProgress()}
  /** What the session's next set is: the current lift and its first working set still to log. */
  /** @param {TodayLive | null} live */
  function sessionNextSet(live){
    const d=host.activeWorkoutDraft||(()=>{try{return JSON.parse(DraftStore.readRaw()||"null")}catch{return null}})();
    const ex=live?.current&&d?.exercises?.[live.current];if(!ex)return null;
    const set=(ex.setOrder||[]).map(/** @param {any} id */ id=>ex.sets?.[id]).find(/** @param {any} item */ item=>item&&item.role!=="warmup"&&item.completion==="pending");
    const program=host.prog.find(live.current);
    const name=program?exerciseDisplayName(program):ex.displayName||"";
    return set&&name?{n:set.ordinal,name}:null}
  /** The rest as the bar and the card read it: running, held, just done (for a moment, with its overrun), or none. */
  /** @returns {any} */
  function sessionRestPhase(){
    const v=restState();if(!v.active)return null;
    const left=v.leftSec;
    if(left>0)return{kind:v.held?"paused":"running",left,share:v.lengthSec?Math.max(0,Math.min(1,left/v.lengthSec)):0};
    return v.overSec<=REST_DONE_HOLD_SEC?{kind:"done",over:v.overSec}:null}
  /** @param {any} bar @param {TodayLive} live */
  function paintMiniBar(bar,live){
    const rest=sessionRestPhase(),next=rest?sessionNextSet(live):null;
    const title=bar.querySelector(".minibar__title"),sub=bar.querySelector(".minibar__sub"),fill=bar.querySelector(".minibar__fill");
    const plus=bar.querySelector("#miniBarPlus"),go=bar.querySelector("#miniBarResume");
    let titleHtml,subText,share;
    // The rest's words, as the tab says them: "Rest 1:27", "Paused 1:27", "Rest done +0:05".
    const restTitle=/** @param {string} key @param {string} time */ (key,time)=>`<span class="minibar__rest">${esc(t(key))} <span class="minibar__clock">${esc(time)}</span></span>`;
    if(rest?.kind==="running"||rest?.kind==="paused"){
      titleHtml=restTitle(rest.kind==="paused"?"rest.tab.paused":"rest.inline.label",fmtClock(rest.left));
      subText=next?t("minibar.next",{n:next.n,exercise:next.name}):"";share=rest.share}
    else if(rest?.kind==="done"){
      titleHtml=restTitle("rest.inline.done",`+${fmtClock(rest.over)}`);
      subText=next?t("minibar.set",{n:next.n,exercise:next.name}):"";share=0}
    else{
      titleHtml=esc(live.name);
      subText=live.per?t("minibar.where",{i:live.index,n:live.count,time:todayLiveElapsed(live)}):todayLiveElapsed(live);
      share=live.per&&live.total?live.done/live.total:0}
    if(title.innerHTML!==titleHtml)title.innerHTML=titleHtml;
    if(sub.textContent!==subText)sub.textContent=subText;
    bar.classList.toggle("is-rest",!!rest);
    bar.classList.toggle("is-paused",rest?.kind==="paused");bar.classList.toggle("is-done",rest?.kind==="done");
    // The light drains towards the middle as the rest runs, as the shelf's edge light draws back into the tab; without a
    // rest it is the share of the session's sets done.
    const scale=`scaleX(${Math.round(share*1000)/1000})`;if(fill.style.transform!==scale)fill.style.transform=scale;
    plus.hidden=rest?.kind!=="running";
    const plusText=t("rest.sheet.plus");if(plus.textContent!==plusText)plus.textContent=plusText;
    plus.setAttribute("aria-label",t("rest.sheet.plus_aria"));
    const goText=t("minibar.resume");if(go.textContent!==goText)go.textContent=goText}
  /** Show, hide and paint the bar from the route as it stands. Called on every route change and every rest repaint. */
  function syncMiniBar(){
    const bar=miniBarEl(),show=miniBarWanted(),live=show?todayLiveSession():null;
    const on=!!live;
    bar.classList.toggle("hidden",!on);
    clearInterval(miniBarTimer);miniBarTimer=0;
    if(!on){document.body.style.removeProperty("--restbar-reserve");return}
    paintMiniBar(bar,live);
    miniBarReserve(bar);
    if(live.started!=null)miniBarTimer=setInterval(()=>{if(!restState().active)syncMiniBar()},30000)}
  /** The end of every tab scrolls clear of the bar, as it did of the rest pill (#440): the room above the dock the bar takes,
   *  its 8 px gap and its height, rounded up. */
  /** @param {HTMLElement} bar */
  function miniBarReserve(bar){
    if(bar.classList.contains("hidden"))return;
    const gap=parseFloat(getComputedStyle(bar).bottom)||0,nav=$("nav"),dockTop=nav?window.innerHeight-nav.getBoundingClientRect().top:0;
    const reserve=`${Math.max(0,Math.ceil(gap-dockTop+bar.getBoundingClientRect().height))}px`;
    if(document.body.style.getPropertyValue("--restbar-reserve")!==reserve)document.body.style.setProperty("--restbar-reserve",reserve)}
  /** A rest repaint reaches the bar on the other tabs and the tag of Today's card. */
  function paintSessionRest(){
    const bar=$("#miniBar");
    if(bar&&!bar.classList.contains("hidden")){const live=todayLiveSession();if(live)paintMiniBar(bar,live)}
    else if(restState().active&&bar)syncMiniBar();
    const tag=$("#todayLive [data-live=\"elapsed\"]");if(!tag)return;
    const rest=sessionRestPhase();
    const text=rest?.kind==="running"||rest?.kind==="paused"?`${t(rest.kind==="paused"?"rest.tab.paused":"rest.inline.label")} ${fmtClock(rest.left)}`
      :rest?.kind==="done"?t("rest.inline.done")
      :t("today.live.in_progress",{time:todayLiveElapsed(todayLiveSession())});
    if(tag.textContent!==text)tag.textContent=text;
    tag.closest(".today-live__tag")?.classList.toggle("is-rest",!!rest)}
  /* Today with nothing behind it. Backing out of onboarding used to land here on
     a bundled program the lifter had never seen, which read as "your training" —
     so the empty device now says it is empty and offers the way back in. Every
     part of the dashboard that describes a program is taken down together: a week
     strip and an Up next built from no program are the same lie in smaller type. */
  function renderTodayNoProgram(){
    for(const sel of["#todayProgram","#todaySessionLabel","#todaySession","#startWorkout","#chooseAnotherDay",
      "#reviewTodaySession","#logAnotherSession","#todayWeekLabel","#todayWeek",
      "#todayUpNextLabel","#todayUpNext","#todayLast"]){
      const el=$(sel);if(el)el.classList.add("hidden")}
    const sess=$("#todaySession");parkDayAction();if(sess)sess.innerHTML="";
    renderTodayLive(null);
    const empty=$("#todayNoProgram");if(empty)empty.classList.remove("hidden");
    // No origin: `startOnboarding` reads first-run against the live state, which
    // is the same reading the gate and Settings' Create program already get.
    const cta=$("#todaySetupProgram");
    if(cta)cta.onclick=()=>startOnboarding(null,{userInitiated:true})}
  /** "Change day" lives in the day's title row while Today draws one; a render that replaces the session parks it
   *  beside Start first, so the control (its handler, its focus) outlives the redraw. */
  function parkDayAction(){const pick=$("#chooseAnotherDay"),start=$("#startWorkout"),sess=$("#todaySession");
    if(pick&&start&&sess?.contains(pick))start.after(pick)}
  function renderToday(){renderTodayProfile();const dateEl=$("#todayDate");if(dateEl)dateEl.textContent=formatLongDate(today());
    // The dashboard describes a program: with none there is nothing to describe,
    // and the empty state stands in for the whole surface.
    const empty=$("#todayNoProgram");
    if(!hasProgramContent()){ $("#todayWeekCard")?.classList.add("hidden");$("#todaySendCard")?.classList.add("hidden");return renderTodayNoProgram()}
    if(empty)empty.classList.add("hidden");
    for(const sel of["#todaySessionLabel","#todaySession","#todayWeekLabel","#todayWeek","#todayUpNextLabel","#todayUpNext","#todayLast"]){
      const el=$(sel);if(el)el.classList.remove("hidden")}
    renderTodayCards();
    const week=weeklySnapshot();
    const mc=mesocycleWeek(),nm=host.state.programMeta?.name,progEl=$("#todayProgram");
    if(progEl){if(nm||mc.current!=null||mc.isComplete||todayEstimateNotice()){progEl.classList.remove("hidden");
      const segs=mc.total||6,cur=mc.current||0,weekCopy=mesocycleWeekCopy(mc);
      // The name is the strip's keyboard stop (the whole strip takes a pointer tap); the estimate's info button stays its
      // own control beside it, never inside another button. The chevron says the strip goes somewhere, from its right edge.
      progEl.innerHTML=`<div class="today-prog__line"><div class="today-prog__name" role="button" tabindex="0"${weekCopy?` aria-describedby="todayProgramWeek"`:""}>${esc(nm||t("untitled_program"))}</div>`+
        (weekCopy?`<div class="today-prog__week" id="todayProgramWeek">${esc(weekCopy)}</div>`:"")+
        (isProgramDeloadWeek(mc)?`<div class="today-prog__deload">${esc(t("today.deload_week"))}</div>`:"")+`</div>`+
        (todayEstimateNotice()?`<button type="button" id="todayEstimateInfo" class="icon-btn icon-btn--ghost" aria-haspopup="dialog" aria-label="${esc(findingNeedText(todayEstimateNotice()))}"><span aria-hidden="true">ⓘ</span></button>`:"")+
        `<span class="chevron today-prog__chev" aria-hidden="true"></span>`+
        `<div class="segbar" data-progress-dimension="block" data-progress-scope="active-program-week">${Array.from({length:segs},(_,i)=>`<span class="segbar__seg${i<Math.min(cur,segs)-1?" is-done":i===Math.min(cur,segs)-1?" is-current":""}"></span>`).join("")}</div>`}
      else{progEl.classList.add("hidden");progEl.innerHTML=""}}
    // A saved session means today is spent: Today recaps it instead of offering the
    // day again. An unsaved draft still outranks it — that session is not over.
    const inProgress=draftHasProgress(),recap=inProgress?null:todayRecap(week);
    // An open session is said once, by the live card (owner, 2026-10-23, option A): no session label, no day heading
    // repeating its name, no floating Continue. Inside the session Today is not in view, so there is no card to draw.
    const live=inProgress&&!isWorkoutActive()?todayLiveSession():null;
    // The eyebrow names the finished day's recap only: a day ahead reads from its own title line (the prototype, owner
    // 2026-10-28), and an open session from its live card.
    const sessLabel=$("#todaySessionLabel");if(sessLabel){const key=recap?"today.done_label":"today.session_label";
      sessLabel.setAttribute("data-i18n",key);sessLabel.textContent=t(key);sessLabel.classList.toggle("hidden",!recap)}
    const sess=$("#todaySession");parkDayAction();
    if(sess&&recap)sess.innerHTML=todayDoneHtml(recap);
    else if(sess){const exs=exercises();
      sess.innerHTML=(live?"":`<div class="today-dayhead"><div class="today-session__name today-session__name--day">${esc(dayLabel(host.day))}</div></div>`)+todayRxHtml(exs,live);
      // "Change day" trails the day's title (the prototype, owner 2026-10-28).
      const head=sess.querySelector(".today-dayhead"),pick=$("#chooseAnotherDay");if(head&&pick)head.append(pick)}
      // A one-day split has no other day to offer, so the picker would open onto
      // the day Today already leads with.
      const canPickDay=!recap&&days().length>1;
      for(const[sel,shown]of[["#startWorkout",!recap&&!live],["#chooseAnotherDay",canPickDay],["#reviewTodaySession",!!recap],["#logAnotherSession",!!recap]]){
        const el=$(sel);if(el)el.classList.toggle("hidden",!shown)}
      // The finished day's way on is the screen's one commitment: View today's session takes the primary control and its
      // arrow, and Log another session sits under it as the quieter choice, as Choose another day does under Start.
      const review=$("#reviewTodaySession");if(review){review.classList.toggle("btn--cta",!!recap);review.classList.toggle("btn--steel",!recap)}
      $$("#todayExList [data-row-menu]").forEach(button=>button.onclick=()=>todayRowContext(button.closest("[data-context-row]"),button));
      $$("#todayExList [data-exopen]").forEach(b=>b.onclick=()=>openExerciseView(b.dataset.exopen,"log"));
    // The card is drawn only while Today is in view: the render that returns from a session is the one that finds it
    // absent, so that is the render it measures in on.
    renderTodayLive(live);
    const weekEl=$("#todayWeek");if(weekEl){const w=week,{start}=weekRange(today()),letters=weekdayLetters();
      const trained=new Set(host.state.log.filter(/** @param {any} r */ r=>String(r.date)>=start&&String(r.date)<=today()).map(/** @param {any} r */ r=>String(r.date)));
      const cells=letters.map((lab,i)=>{const d=new Date(`${start}T12:00:00`);d.setDate(d.getDate()+i);
        const iso=localIsoDate(d);
        const isToday=iso===today(),done=trained.has(iso);
        const mark=done?`<span class="week-letters__dot is-done"><span class="icon-mask icon-mask--check"></span></span>`:`<span class="week-letters__dot${isToday?" is-today":""}"></span>`;
        return `<div><div class="week-letters__d">${esc(lab)}</div><div class="week-letters__m">${mark}</div></div>`}).join("");
      // A finished day says where the week stands in words alone (OG-6 `today/done`); the weekday strip stays for the days still to train.
      weekEl.innerHTML=`<div class="ov-week-line">${esc(t("today.sessions_done",{done:w.completedDays,planned:w.plannedDays}))}</div>`+
        (recap?"":`<div class="week-letters" data-progress-dimension="week" data-progress-scope="current-week-trained-days">${cells}</div>`)}
    const up=$("#todayUpNext");if(up){const next=nextDayAfter(recap?recap.lastDay:host.day);
      if(next){const nextExs=exercises(next),nEx=nextExs.length;
        const previewItems=nextExs.map(ex=>`<li>${esc(exerciseDisplayName(ex))}</li>`).join("");
        up.innerHTML=`<button type="button" class="listrow" id="upNextBtn"><div class="listrow__main"><div class="listrow__title">${esc(dayLabel(next))}</div>`+
          `<div class="listrow__sub">${esc(tOne("today.exercise_count",nEx))}</div></div><span class="chevron" aria-hidden="true"></span></button>`+
          `<button type="button" class="text-link" id="upNextPreviewBtn" aria-expanded="false" aria-controls="upNextPreviewList">${esc(t("today.up_next_preview"))}</button>`+
          `<ul id="upNextPreviewList" class="lede" hidden>${previewItems}</ul>`;
        $("#upNextBtn").onclick=()=>enterWorkout({day:next});
        const prevBtn=$("#upNextPreviewBtn"),prevList=$("#upNextPreviewList");
        if(prevBtn&&prevList)prevBtn.onclick=()=>{
          const open=prevList.hidden;prevList.hidden=!open;
          prevBtn.setAttribute("aria-expanded",open?"true":"false");
          prevBtn.textContent=t(open?"today.up_next_preview_hide":"today.up_next_preview")}}
      else up.innerHTML=`<p class="lede">${esc(t("today.no_up_next"))}</p>`}
    // The recap above already says today was trained; the footer would only echo it.
    const lastEl=$("#todayLast");if(lastEl&&recap)lastEl.innerHTML="";
    else if(lastEl){const dates=host.state.log.map(/** @param {any} r */ r=>String(r.date)).filter(Boolean).sort();
      if(dates.length){const lastD=dates.at(-1),n=Math.max(0,Math.round((/** @type {any} */ (new Date(`${today()}T12:00:00`))-/** @type {any} */ (new Date(`${lastD}T12:00:00`)))/86400000));
        lastEl.innerHTML=`<span class="today-footer__icon icon-mask icon-mask--sm icon-mask--clock" aria-hidden="true"></span>${esc(n===0?t("today.last_trained_today"):n===1?t("today.last_trained_one"):t("today.last_trained",{n}))}`}
      else lastEl.innerHTML=""}
    const lc=$("#logContext");if(lc){const nm2=host.state.programMeta?.name,mc2=mesocycleWeek();
      const hasCtx=!!(nm2||mc2.current!=null||mc2.isComplete);
      lc.textContent=hasCtx?programWeekContext(nm2,mc2):t("log.context.today");
      // Kept as a hidden deep-link hook; Today shows the program strip instead.
      lc.classList.add("hidden")}
    const estimateInfo=$("#todayEstimateInfo");if(estimateInfo)estimateInfo.onclick=/** @param {any} event */ event=>{event.stopPropagation();openTodayEstimateInfo()};
    // Program strip also jumps to Progress → Review (legacy #logContext affordance).
    const progClick=$("#todayProgram");if(progClick&&!progClick.classList.contains("hidden")){
      progClick.style.cursor="pointer";progClick.onclick=()=>{navTo("stats");setStatsSeg("review")};
      const progKey=progClick.querySelector(".today-prog__name");
      if(progKey)progKey.onkeydown=/** @param {any} event */ event=>{
        if(event.key!=="Enter"&&event.key!==" ")return;
        event.preventDefault();progClick.click()}}
    // The workout header names the day until a workout is open; then updateWorkoutHeader owns the title.
    if(!isWorkoutActive()){const woTitle=$("#woDayTitle");if(woTitle){woTitle.removeAttribute("aria-label");woTitle.textContent=dayLabel(host.day)}}
    renderFocusDeloadLine();
  }

  return Object.freeze({
    renderToday, syncMiniBar, paintSessionRest, todayPrimaryControl, openTodaySessionInHistory, dayAfterTrainedToday,
    // Read by the tests only.
    sessionRestPhase, rxTargetText,
  });
});
