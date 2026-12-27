/* The landing (Plan 088 X3): the first-run page with its engine-true numbers, the proof's playing phone and the
   feature tabs, plus the gate that opens and closes it. Moved unchanged from app.js. `create(host)` takes what the
   coordinator provides: commands that act outside the landing (the first-run install card and copy renderers, which
   live with the install helpers, telemetry, a device preference, and the two flags the landing sets: whether the
   first run is active and the install decision it presented), readers for the outside state it looks at, and pure
   helpers. The landing's own state (its cases, demo, features and the controller) lives in this closure. `mount()`
   publishes the test hooks and window.openFirstRun/closeFirstRun once, at the point in app.js where they were set. */
(function (root) {
  "use strict";
  function create(host) {
    const {
      // commands
      reportLandingAction, renderFirstRunHeroCopy, renderFirstRunProgramMode, setFirstRunOffer, renderFirstRunInstall,
      captureEvent, setUiPref,
      // state readers
      firstRunOpen, sharedSetupReady, sharedSetupOpening, sharedSetupInvalid, installPolicyDecision, installMode,
      isIOSSafari, hasProgramContent, landingSavedSetup,
      // pure helpers
      $, $$, t, esc, last, fmtPlain, fmtClock, metricLabel, evidenceSay, restContourPaths, muscleLabel, rawExercise,
      rawMetricDefinitions, shelfFaceHtml, verdictMarkHtml, cueLoadHtml, singleRir, maxSetBarHtml,
      maxSetInviteText, fitMaxSetBar, defaultProgramMeta, exerciseThumb, emptyThumb, liftLineHtml,
      // constants
      I18N, DEFAULTS, EffortCalibration, REST_TAB_SHARE, REST_FILLET, WHEEL_ITEM_H, EXERCISE_LIBRARY,
    } = host;
/* The saved-setup row on the landing. Moved from the entry region with the landing, its only caller; the draft it
   reads stays there behind host.landingSavedSetup. */
function renderLandingSavedSetup(){
  const box=$("#firstRunResume");if(!box)return;
  const saved=landingSavedSetup();
  box.classList.toggle("hidden",!saved);
  const where=$("#firstRunResumeWhere");
  if(where)where.textContent=saved?t("entry.resume.detail",{where:saved.where,when:saved.when||"—"}):"";}
/* ---- Landing page: engine-true numbers, filled copy and the proof ----
   Every number the page shows is produced here at render time and poured into an
   i18n template, never typed into markup or a catalog value. The proof's case goes
   through the real progression engine with the app's default settings. The inputs
   below are authored example sets: what the example lifter logged. */
const LANDING_UNIT="kg";
const LANDING_CASES={
	add:{ex:"1a05c6f170d88058a3a0c07e098a9605",sets:3,repMin:8,repMax:10,logged:[[60,10,2],[60,10,2],[60,10,2]]}};
const LANDING_TEST_SETS=[[60,10,2],[60,10,2],[60,12,0]];
/** The import-review capture: its size per language, the counts its screen shows
 *  (they differ by language: the sample's names classify differently) and the
 *  library movement its first row suggests. Written by tools/capture-landing-proof.mjs
 *  into assets/brand/landing-proof-spots.json, which test/landing-variants.mjs compares. */
const LANDING_PASTE_SHOT={dims:{en:[780,1138],pt:[780,1266]},counts:{en:{linked:2,review:2},pt:{linked:0,review:4}},exercise:"19f5c6f170d8808bb424e98de4472a7e"};
const landingLang=()=>I18N?.getLang?.()==="pt"?"pt":"en";
const landingNum=v=>{const s=fmtPlain(v);return landingLang()==="pt"?s.replace(".",","):s};
const landingKg=v=>`${landingNum(v)} ${LANDING_UNIT}`;
const landingExerciseName=id=>{const e=host.libraryById().get(id);return e?(landingLang()==="pt"&&e.namePt)||e.name:""};
function landingEvaluate(c){
  const engine=typeof RepForgeProgression!=="undefined"?RepForgeProgression:null;
  const exercise=rawExercise(c.ex),definitions=rawMetricDefinitions(c.ex);
  if(!engine?.recommendSets||!exercise||!definitions?.length)return null;
  const loadMetric=definitions.find(definition=>definition.semantic==="loadKg");
  const repsMetric=definitions.find(definition=>definition.semantic==="reps");
  if(!loadMetric||!repsMetric)return null;
  const slotId=`landing:${c.ex}`,equipmentId="landing-demo-barbell";
  const prescription={id:`${slotId}:cycle-1:set-1`,slotId,exerciseId:c.ex,setIndex:1,
    metricType:"source_metrics@1",metricIds:[...exercise.exerciseMetrics],metricDefinitions:definitions,
    targets:{reps:{min:c.repMin,max:c.repMax}},rir:1,status:"ready",loadingModel:{bodyweightCoefficient:0}};
  const sets=c.logged.map(([load,reps,rir],setIndex)=>({exerciseId:c.ex,completed:true,setIndex,rir,equipmentId,
    loadingConvention:"external",metricIds:[...exercise.exerciseMetrics],
    metricValues:definitions.map(definition=>({metricId:definition.id,
      value:definition.semantic==="loadKg"?load:definition.semantic==="reps"?reps:null,unit:definition.unit})),
    loadingContext:{loadingConvention:"external",bodyweightContributionEnabled:false,bodyweightKg:null,
      bodyweightCoefficient:0,externalLoadMultiplier:1}}));
  const increment=Number.isFinite(+DEFAULTS.minJump)&&+DEFAULTS.minJump>0?+DEFAULTS.minJump:2.5;
  const maxLoad=Math.max(...c.logged.map(([load])=>load))+increment*12;
  const availableLoadsKg=Array.from({length:Math.ceil(maxLoad/increment)+1},(_,index)=>index*increment);
  const result=engine.recommendSets([prescription],[{sessionId:`${slotId}:history`,completed:true,sets}],[],
    {bySlotId:{[slotId]:{equipmentId,availableLoadsKg,loadingConvention:"external",
      bodyweightContributionEnabled:false,bodyweightKg:null,externalLoadMultiplier:1}}},
    {expandRepRange:true})[0];
  if(result?.status!=="recommended")return null;
  return{status:result.status,load:result.targets.loadKg,reps:result.targets.reps}}
/** A catalog template as markup: the template is escaped, then each {name} becomes
 *  escaped text or, for an app control's label, the bold interface term. */
function landingRich(key,text,terms={}){
  return esc(t(key)).replace(/\{(\w+)\}/g,(whole,name)=>
    name in terms?`<b class="firstrun-ui">${esc(terms[name])}</b>`:name in text?esc(text[name]):whole)}
/* ---- The landing's stage kit (owner, 2026-10-30 polish brief): one camera, one touch and one rule for the Build
   control, shared by the proof's phone and the feature panels. Every piece is a pure function of the timeline, so a
   stage that uses them stays jumpable and paints transforms and opacities only. ---- */
/** Px kept clear between the Build control's band and a stage it steps aside for. */
const LANDING_DOCK_CLEAR=8;
/** The parts of the proof's screen a camera shot may not cut at its edges. */
const LANDING_SHOT_BLOCKS=".wo-head,.firstrun-demo__progress,.fx-head,.fx-cue__l1,.fx-cue__l2,.fx-cue__evidence,"+
  ".firstrun-demo__card .fcard__ledger>.ledgerline__head,.firstrun-demo__row,.firstrun-demo__card .fcard__ledger>.ledgerline,"+
  ".firstrun-demo__next,.firstrun-demo__shelf .shelf__field,.firstrun-demo__shelf .stepbtn,.firstrun-demo__shelf .saveset";
/** Seconds a camera move takes between two shots. */
const LANDING_CAMERA_MOVE=.6;
/** Where a camera looks at `now`: `shots` are `{at,x,y,w,h}` regions of the screen in its own px, in time order; from
 *  each shot's `at` the camera eases from the region it held over LANDING_CAMERA_MOVE seconds (or the shot's `move`),
 *  and holds. Before the first shot it holds the first. */
function landingCameraAt(shots,now){
  if(!shots.length)return null;
  let i=0;while(i+1<shots.length&&now>=shots[i+1].at)i++;
  const to=shots[i];if(!i||now<to.at)return{x:to.x,y:to.y,w:to.w,h:to.h};
  const from=shots[i-1],u=Math.min(1,Math.max(0,(now-to.at)/(to.move??LANDING_CAMERA_MOVE)));
  const e=u<.5?4*u*u*u:1-Math.pow(-2*u+2,3)/2,mix=(a,b)=>a+(b-a)*e;
  // The size eases by its logarithm, so a zoom in and a zoom out of the same ratio take the same time to read.
  const size=(a,b)=>Math.exp(mix(Math.log(a),Math.log(b)));
  return{x:mix(from.x+from.w/2,to.x+to.w/2)-size(from.w,to.w)/2,y:mix(from.y+from.h/2,to.y+to.h/2)-size(from.h,to.h)/2,w:size(from.w,to.w),h:size(from.h,to.h)}}
/** The scale and offset that frame `region` (screen px) in a view of `view.w` x `view.h`: as large as the region fits,
 *  never smaller than the whole screen fits, centred on the region and clamped so the screen never leaves a gap the
 *  screen could fill. `screen` is the size of what is framed; `pad` keeps that much of the view around the region. */
function landingCameraFrame(region,view,screen,pad=0){
  const fit=Math.min(view.w/screen.w,view.h/screen.h);
  const k=Math.max(fit,Math.min((view.w-2*pad)/region.w,(view.h-2*pad)/region.h));
  const place=(viewLen,screenLen,at,len)=>{
    const centred=viewLen/2-(at+len/2)*k,span=screenLen*k;
    return span<=viewLen?(viewLen-span)/2:Math.min(0,Math.max(viewLen-span,centred))};
  return{k,x:place(view.w,screen.w,region.x,region.w),y:place(view.h,screen.h,region.y,region.h)}}
/** The frame as a transform for an element whose transform-origin is its top left. */
const landingCameraTransform=({k,x,y})=>`translate(${Math.round(x*100)/100}px,${Math.round(y*100)/100}px) scale(${Math.round(k*10000)/10000})`;
/** The touch, drawn as a screen recording draws it: a soft disc that arrives just before the press, presses in, and on
 *  release leaves a ring that widens and fades. The markup goes once into a stage; landingTouchAt paints it. */
const landingTouchHtml=()=>`<span class="landing-touch" aria-hidden="true"><span class="landing-touch__ring"></span><span class="landing-touch__disc"></span></span>`;
/** The touch at `now` for `presses` (`{at,up}`: down and release, in seconds; `up` defaults to a tap's 0.16 s later):
 *  the disc's opacity and scale, the ring's opacity and scale, and which press it is (-1 between presses). */
function landingTouchAt(presses,now){
  const lead=.28,tail=.42;
  for(let i=0;i<presses.length;i++){
    const at=presses[i].at,up=presses[i].up??at+.16;
    if(now<at-lead||now>up+tail)continue;
    const seg=(a,b)=>Math.min(1,Math.max(0,(now-a)/(b-a))),out=x=>1-Math.pow(1-x,3);
    const arrive=out(seg(at-lead,at-.06)),leave=1-seg(up+.12,up+tail);
    const press=now<at?0:now<up?out(seg(at,at+.09)):1-out(seg(up,up+.12));
    const ring=seg(up,up+tail);
    return{i,opacity:arrive*leave,scale:(1.12-.12*arrive)-.1*press,ringOpacity:now<up?0:.55*(1-ring),ringScale:.9+.8*out(ring)}}
  return{i:-1,opacity:0,scale:1,ringOpacity:0,ringScale:.9}}
/** Paints a touch made by landingTouchHtml at `(x,y)` (its centre, in the stage's px) through a stage's style memo. */
function paintLandingTouch(set,node,touch,x,y,f){
  set(node,"opacity",f(touch.opacity));
  set(node,"transform",`translate(${f(x)}px,${f(y)}px)`);
  set(node.lastChild,"transform",`scale(${f(touch.scale)})`);
  set(node.firstChild,"opacity",f(touch.ringOpacity));set(node.firstChild,"transform",`scale(${f(touch.ringScale)})`)}
/* ---- The proof: the workout screen, playing itself (owner, 2026-10-29: the landing-anim prototype's direction A) ----
   One phone plays a set of the "add" case's Smith machine bench press in five chapters: the target arrives, and the finger opens the
   Reps wheel and turns it one rep on (1, five seconds); Log set is tapped, the row checks and the rest tab rises out of
   the shelf with its light (2); the rest runs down, time compressed, to "Rest done" while set 2 waits prefilled (3); the
   last set becomes a test set, with a guess and a result (4); the next session's target rises in a sheet over the session it came from (5). The screen is Focus's own markup, classes
   and strings under `.theme-light` (the app's light tokens, whatever the visitor's appearance), so it changes when
   Focus does; the frame, the finger, the sheets' placement and the light's moving windows are the landing's. Every
   frame is a pure function of the timeline, so a chapter can be jumped to; a frame moves transforms and opacities
   only, and writes text only when the rest clock ticks over a second. `chapters` are the chapters' starts. */
const LANDING_DEMO={loop:24,chapters:[0,6,10,14,20],stills:[5,9.2,13.6,19,22.6],rest:120,tap:6.95,restAt:7.3,fast:10,done:12.6,
  sheet:20.05,wrap:22.9,reset:23.4,pull:23.6,rise:30,zoom:378,next:"1a05c6f170d8806b911acf558c5af4f6"};
/** The chapter `time` (any finite number of seconds; the loop wraps it) falls in. */
const landingChapterAt=time=>{const at=landingLoopTime(time);let i=0;while(i+1<LANDING_DEMO.chapters.length&&at>=LANDING_DEMO.chapters[i+1])i++;return i};
/** `time` folded into one loop, so a negative, huge or non-finite clock still names a frame. */
const landingLoopTime=time=>{const L=LANDING_DEMO.loop;return Number.isFinite(time)?((time%L)+L)%L:0};
/** Every catalog string the proof's screen shows; test/landing-demo-copy.mjs fails when one leaves a catalog or Focus
 *  stops saying it. */
const LANDING_DEMO_KEYS=["focus.exmeta.range","focus.cue.up","focus.cue.reps",
  "focus.evidence.target","focus.evidence.why","log.set","log.reps","focus.col.left","focus.field.left",
  "focus.prev_line","focus.next_row","focus.metric.load_kg","focus.metric.reps","focus.shelf.pad_load","focus.shelf.log_set",
  "rest.inline.label","rest.inline.done","landing.outcomes.next_label","landing.outcomes.target","landing.outcomes.did_same",
  "maxset.invite_title","maxset.invite_body","maxset.not_now","maxset.bar_label","maxset.bar_label_short","maxset.invite_reason_learning","maxset.guess_q","maxset.guess_from","maxset.fail_rule","maxset.safety","maxset.press_line","maxset.start","maxset.cue_head","maxset.cue_sub","maxset.tag","maxset.guessed","maxset.did","maxset.result_more","maxset.result_fewer","maxset.result_same","maxset.status_wait_one","maxset.status_wait",
  "dialog.done","log.note","session.sheet.title","ex.actions.open"];
let landingDemo=null;
/** The proof's screen, from the "add" case and the engine's answer for it (`add`). */
function landingDemoHtml(add,testSet){
  const c=LANDING_CASES.add,[load0,reps0,rir0]=c.logged[0],target=add||{load:load0,reps:reps0},rir=1;
  const kg=landingNum(target.load),reps=landingNum(target.reps),unit=LANDING_UNIT;
  const button=(cls,inner,attrs="")=>`<button type="button" class="${cls}" tabindex="-1"${attrs}>${inner}</button>`;
  const cells=(values,soft)=>`<span class="ledgerline__vals">${["load","reps","rir"].map((lv,i)=>
    `<span class="fx-col${soft?" is-soft":""}" data-lv="${lv}">${esc(values[i])}</span>`).join("")}</span>`;
  const prev=`<small class="ledgerline__prev">${esc(t("focus.prev_line",{load:landingNum(load0),reps:landingNum(reps0),rir:landingNum(rir0)}))}</small>`;
  const line=(index,values,soft,extra="",last=prev)=>`<div class="ledgerline${last?" ledgerline--two":""}${extra}"><span class="ledgerline__idx">${index}</span>${cells(values,soft)}${last}</div>`;
  const check=`<span class="fx-check" aria-hidden="true"></span>`;
  const head=`<div class="ledgerline__head"><span>${esc(t("log.set"))}</span><span class="ledgerline__vals">`+
    `<span class="fx-col">${esc(unit)}</span><span class="fx-col">${esc(t("log.reps"))}</span><span class="fx-col">${esc(t("focus.col.left"))}</span></span></div>`;
  // Set 1 is logged at one rep over the target: the finger turns the Reps wheel to it in chapter 1.
  const turned=landingNum(target.reps+1);
  const set=[kg,reps,landingNum(rir0)],did=[kg,turned,landingNum(rir0)],aim=[kg,reps,landingNum(rir)];
  // The selected field's outline is one element the frame slides between fields, as Focus's travelling outline does.
  const field=(short,label,shown,suffix,extra="",menu=false)=>`<div class="shelf__field is-untouched${extra}"${menu?' data-field="rir"':""}>`+
    button("shelf__fieldbtn",`<span class="firstrun-demo__face">${shelfFaceHtml(short,label,shown,suffix)}</span>`,` aria-pressed="false"`)+
    (menu?`<span class="shelf__menu"><span class="icon-mask icon-mask--chev-down shelf__chev" aria-hidden="true"></span></span>`:"")+`</div>`;
  const load=metricLabel({semantic:"loadKg"}),repsLabel=metricLabel({semantic:"reps"});
  const repsField=field(repsLabel,repsLabel,reps,"",' firstrun-demo__repsfield').replace(`<span class="shelf__val">${esc(reps)}</span>`,
    `<span class="shelf__val firstrun-demo__vals"><span class="firstrun-demo__v0">${esc(reps)}</span><span class="firstrun-demo__v1">${esc(turned)}</span></span>`);
  // Focus's wheel sheet (openWheelSheet) on the reps around the target, its band on the target range. It is not a
  // `.sheet`: the app's sheet queries never meet the phone's.
  const wheelFrom=Math.max(1,target.reps-5),wheelRows=Array.from({length:12},(_,i)=>wheelFrom+i);
  const wheel=`<div class="sheet--wheel firstrun-demo__wheel"><span class="sheet__grab"></span>`+
    `<div class="sheet__head wheel__head"><p class="sheet__title">${esc(repsLabel)}</p><span class="wheel__trail">`+
      button("sheet__act sheet__act--icon wheel__kb",`<span class="icon-mask icon-mask--keyboard" aria-hidden="true"></span>`)+
      button("sheet__act sheet__act--done firstrun-demo__wdone",esc(t("dialog.done")))+`</span></div>`+
    `<div class="sheet__body wheel__body"><div class="wheel__frame"><div class="wheel__band firstrun-demo__band"></div><div class="wheel">`+
      `<div class="wheel__drum">${wheelRows.map(v=>`<div class="wheel__item${v>=c.repMin&&v<=c.repMax?" is-target":""}">${esc(landingNum(v))}</div>`).join("")}</div>`+
    `</div></div></div></div>`;
  const pad=sign=>button("stepbtn shelf__pad",esc(t("focus.shelf.pad_load",{sign,step:landingNum(2.5),unit})));
  const filters=`<svg class="firstrun-demo__defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>`+
    `<filter id="landingLightWide" filterUnits="userSpaceOnUse" x="-80" y="-80" width="550" height="400"><feGaussianBlur stdDeviation="9"/></filter>`+
    `<filter id="landingLightNear" filterUnits="userSpaceOnUse" x="-80" y="-80" width="550" height="400"><feGaussianBlur stdDeviation="3"/></filter></defs></svg>`;
  const lit=side=>`<div class="firstrun-demo__light firstrun-demo__light--${side}"><svg class="firstrun-demo__lit" aria-hidden="true" focusable="false">`+
    `<path class="restlight__bloom restlight__bloom--wide" filter="url(#landingLightWide)"/><path class="restlight__bloom restlight__bloom--near" filter="url(#landingLightNear)"/>`+
    `<path class="restlight__core"/></svg></div>`;
  // The shelf and its tab as Focus draws them: one shape under one shadow (the filter is on the group, so it shadows the
  // union), one hairline, and no box beneath (owner, iPhone, 2026-10-31). The tab is three pieces, its two ends and the
  // run between, so the frame can rise it out of the edge and widen it for "Rest done" by moving them, clipped to above
  // the edge so a tab still inside the shelf shows nothing.
  const tabParts=cls=>`<g class="firstrun-demo__rise"><path class="${cls} firstrun-demo__end"/><path class="${cls} firstrun-demo__run"/><path class="${cls} firstrun-demo__end"/></g>`;
  const contour=`<svg class="firstrun-demo__contour" aria-hidden="true" focusable="false"><defs>`+
    `<filter id="landingContourShadow" filterUnits="userSpaceOnUse"><feDropShadow class="restlight__shadow" dx="0" dy="-4" stdDeviation="8"/></filter>`+
    `<clipPath id="landingAboveEdge"><rect/></clipPath><clipPath id="landingAboveHair"><rect/></clipPath></defs>`+
    `<g filter="url(#landingContourShadow)"><path class="restlight__shape firstrun-demo__base"/><path class="restlight__hair firstrun-demo__base"/>`+
    `<g clip-path="url(#landingAboveEdge)">${tabParts("restlight__shape")}</g><g clip-path="url(#landingAboveHair)">${tabParts("restlight__hair")}</g></g></svg>`;
  const mark=`<span class="fx-cue__mark" aria-hidden="true">${verdictMarkHtml("up")}</span>`;
  const head1=esc(t("focus.cue.up",{load:"\u0000",unit})).replace("\u0000",`<b class="fx-cue__load">${cueLoadHtml(kg)}</b>`);
  const evidence=evidenceSay("focus.evidence.target",{reps:esc(reps),rir:esc(landingNum(rir))})+` <span class="firstrun-demo__why">${esc(t("focus.evidence.why"))}</span>`;
  const meta=`${singleRir(t("focus.exmeta.range",{sets:landingNum(c.sets),min:landingNum(c.repMin),max:landingNum(c.repMax),rmin:landingNum(rir),rmax:landingNum(rir)}))}`;
  const nextRow=esc(t("focus.next_row",{name:"\u0000"})).replace("\u0000",`<b>${esc(landingExerciseName(LANDING_DEMO.next))}</b>`);
  // The session the target came from, as its ledger read: no "last" line under rows that are the last session.
  const lastSession=c.logged.map(([l,r,e])=>line(check,[landingNum(l),landingNum(r),landingNum(e)],false," firstrun-demo__last","")).join("");
  const {before,test,guess,result,diff,status}=testSet;
  const rule=`<p class="maxset__rule">${esc(t("maxset.fail_rule"))}</p><p class="maxset__safety">${esc(t("maxset.safety"))}</p>`+
    `<p class="maxset__safety">${esc(t("maxset.press_line"))}</p>`;
  const testLedger=(finished=false,armed=true)=>`<div class="fcard__ledger">${head}`+
    LANDING_TEST_SETS.slice(0,-1).map(values=>line(check,values.map(landingNum),false,"","")).join("")+
    line(finished?check:LANDING_TEST_SETS.length,[landingNum(test[0]),landingNum(finished?test[1]:armed?guess:before[1]),landingNum(armed?test[2]:before[2])],!finished,"",
      armed?`<small class="ledgerline__tag">${esc(t("maxset.tag",{n:landingNum(guess)}))}</small>`:"")+`</div>`;
  const shelfControls=(last=false)=>`<div class="shelf__fields firstrun-demo__fields">${field(load,`${load}, ${unit}`,last?landingNum(test[0]):kg,unit)}${last?field(repsLabel,repsLabel,landingNum(before[1]),""):repsField}`+
        `${field(t("focus.field.left"),t("focus.field.left"),landingNum(last?before[2]:rir0),"","",true)}<span class="firstrun-demo__sel"></span></div>`+
      `<div class="shelf__pads">${pad("−")}${pad("+")}</div>`+
      button("btn btn--cta btn--noarrow saveset firstrun-demo__log",last?esc(t("focus.shelf.log_set",{n:LANDING_TEST_SETS.length})):`<span class="firstrun-demo__log1">${esc(t("focus.shelf.log_set",{n:1}))}</span>`+
        `<span class="firstrun-demo__log2">${esc(t("focus.shelf.log_set",{n:2}))}</span>`);
  const inviteClock=`<span class="resttab"><span class="resttab__end"><span class="resttab__time">2:00</span></span></span>`;
  const testScenes=`<div class="firstrun-demo__test-backdrop"></div><div class="firstrun-demo__test-tip firstrun-demo__test-scene">${testLedger(false,false)}`+
    `<div class="workshelf focus-shelf firstrun-demo__invite-shelf">${maxSetBarHtml(inviteClock)}${shelfControls(true)}</div></div>`+
    `<div class="firstrun-demo__test-guess firstrun-demo__test-scene"><div class="sheetband"><span class="sheetband__handle"></span>`+
    `<h2 class="sheetband__title">${esc(t("maxset.guess_q",{load:landingKg(test[0])}))}</h2>`+
    `<p class="sheetband__sub">${esc(t("maxset.guess_from",{n:landingNum(LANDING_TEST_SETS.length-1),reps:landingNum(before[1]),left:landingNum(before[2])}))}</p></div>`+
    `<div class="sheetbody sheetbody--maxset"><p class="maxset__explanation">${esc(maxSetInviteText(landingKg(test[0]),"learning"))}</p><div class="maxset__count">${button("stepbtn maxset__pad","−")}<output class="maxset__n">${esc(landingNum(guess))}</output>${button("stepbtn maxset__pad","+")}</div>${rule}</div>`+
    `<div class="sheetfoot sheetfoot--pair">${button("maxset__no",esc(t("maxset.not_now")))}${button("maxset__start",esc(t("maxset.start")))}</div></div>`+
    `<div class="firstrun-demo__test-cue firstrun-demo__test-scene"><div class="fx-cue is-now"><p class="fx-cue__l1">${esc(t("maxset.cue_head",{load:landingNum(test[0]),unit}))}</p>`+
    `<p class="fx-cue__l2">${esc(t("maxset.cue_sub",{n:landingNum(guess)}))}</p></div>${rule}${testLedger()}</div>`+
    `<div class="firstrun-demo__test-result firstrun-demo__test-scene">${testLedger(true)}`+
    `<span class="ledgerline__result"><span class="ledgerline__pair"><span>${esc(t("maxset.guessed"))}<b>${esc(landingNum(result.guess))}</b></span>`+
    `<span class="ledgerline__arrow">→</span><span>${esc(t("maxset.did"))}<b>${esc(landingNum(result.did))}</b></span></span>`+
    `<span class="ledgerline__resline">${esc(diff+" "+status)}</span></span></div>`;
  return `<div class="firstrun-demo">`+filters+
    `<div class="wo-head firstrun-demo__head">`+button("icon-btn icon-btn--ghost firstrun-demo__back",`<span class="icon-mask icon-mask--chev-down" aria-hidden="true"></span>`)+
      `<div class="wo-head__center"><div class="wo-head__title"><span class="wo-head__name">${esc(landingExerciseName(c.ex))}</span></div></div>`+
      `<div class="wo-head__end">${button("icon-btn icon-btn--ghost firstrun-demo__rest",`<span class="icon-mask icon-mask--timer" aria-hidden="true"></span>`)}`+
      `${button("icon-btn firstrun-demo__session",esc(t("session.sheet.title")))}</div></div>`+
    `<div class="segbar segbar--ex firstrun-demo__progress">${[0,1,2,3,4].map(i=>`<span class="segbar__seg${i?"":" is-current"}"></span>`).join("")}</div>`+
    `<div class="firstrun-demo__card">`+
      `<div class="fx-head"><div class="fx-head__row"><p class="focus-ex__meta">${esc(meta)}</p>`+
        `<span class="fx-note-add"><span class="icon-mask icon-mask--note" aria-hidden="true"></span><span class="fx-note-add__label">${esc(t("log.note"))}</span></span>`+
        `<span class="fx-actions"><span class="icon-mask icon-mask--overflow" aria-hidden="true"></span><span class="fx-actions__label">${esc(t("ex.actions.open"))}</span></span></div></div>`+
      `<div class="fx-cue is-now"><p class="fx-cue__l1 firstrun-demo__l1">${mark}${head1}</p>`+
      `<p class="fx-cue__l2 firstrun-demo__l2">${esc(t("focus.cue.reps",{reps}))}</p>`+
      `<p class="fx-cue__evidence firstrun-demo__ev">${evidence}</p></div>`+
      `<div class="fcard__ledger">${head}`+
        `<div class="firstrun-demo__row">${line(1,set,true,"")}<div class="firstrun-demo__over firstrun-demo__done1">${line(check,did,false)}</div>`+
          `<span class="ledgerline__ring firstrun-demo__ring"></span></div>`+
        `<div class="firstrun-demo__row">${line(2,aim,true)}<div class="firstrun-demo__over firstrun-demo__open2">${line(2,set,true)}</div></div>`+
        line(3,aim,true)+`</div>`+
      `<p class="fx-next firstrun-demo__next"><span>${nextRow}</span><span class="icon-mask icon-mask--sm icon-mask--chev-down fx-next__chev" aria-hidden="true"></span></p>`+
    `</div>`+
    // the light along the running tab's contour and along the done tab's (wider: "Rest done +0:05"), then the contour
    lit("l")+lit("r")+lit("l")+lit("r")+contour+
    `<div class="workshelf focus-shelf firstrun-demo__shelf">`+
      `<span class="resttab firstrun-demo__tab"><span class="resttab__label"></span><span class="resttab__end"><span class="resttab__time"></span>`+
      `<span class="resttab__chev icon-mask icon-mask--chev-up" aria-hidden="true"></span></span></span>`+
      shelfControls()+
    `</div>`+
    `<div class="firstrun-demo__scrim"></div>`+wheel+testScenes+
    landingTouchHtml()+
    `<div class="firstrun-demo__sheet"><span class="firstrun-demo__grab"></span>`+
      `<p class="firstrun-demo__eyebrow">${esc(t("landing.outcomes.next_label"))}</p>`+
      `<p class="firstrun-demo__target">${mark}${esc(t("landing.outcomes.target",{load:landingKg(target.load),reps}))}</p>`+
      `<p class="firstrun-demo__did">${esc(t("landing.outcomes.did_same",{reps:landingNum(reps0),load:landingKg(load0),sets:landingNum(c.sets),min:landingNum(c.repMin),max:landingNum(c.repMax)}))}</p>`+
      `<div class="fcard__ledger firstrun-demo__history">${head}${lastSession}</div>`+
    `</div></div>`}
/** Lay the screen's rest contour out from where its tab and shelf fell (once per build, size and font load): the
 *  raised part and the two halves of the light are Focus's own paths (`restContourPaths`). */
function layoutLandingDemo(d){
  const shelf=d.shelf,tab=d.tab;
  if(!shelf.offsetWidth||!tab.offsetWidth)return false;
  fitMaxSetBar(d.root.querySelector(".firstrun-demo__invite-shelf"));
  const W=shelf.offsetWidth,T=LANDING_DEMO.rise,top=shelf.offsetTop-T,CH=T+shelf.offsetHeight,F=REST_FILLET;
  const R=parseFloat(getComputedStyle(shelf).borderTopLeftRadius)||28,RT=parseFloat(getComputedStyle(tab).borderTopLeftRadius)||16;
  // The tab sized to its words in both states it shows: "Rest 2:00" and "Rest done +0:00".
  const words=[d.label.textContent,d.time.textContent],measure=(label,time)=>{d.label.textContent=label;d.time.textContent=time;return{left:tab.offsetLeft,width:tab.offsetWidth}};
  const sizes={run:measure(t("rest.inline.label"),"2:00"),done:measure(t("rest.inline.done"),"+0:00")};
  [d.label.textContent,d.time.textContent]=words;
  const paths={run:restContourPaths({W,T,R,RT,F,tabLeft:sizes.run.left,tabWidth:sizes.run.width}),
    done:restContourPaths({W,T,R,RT,F,tabLeft:sizes.done.left,tabWidth:sizes.done.width})};
  // the contour: the shelf with its hairline, and the tab's ends and run for the running tab
  const svg=d.contour;
  Object.assign(svg.style,{left:"0px",top:`${top}px`,width:`${W}px`,height:`${CH}px`});
  svg.setAttribute("viewBox",`0 0 ${W} ${CH}`);
  const filter=svg.querySelector("filter");
  for(const [k,v] of [["x",-80],["y",-80],["width",W+160],["height",CH+160]])filter.setAttribute(k,v);
  const clips=svg.querySelectorAll("clipPath rect");
  [[clips[0],T+4],[clips[1],T]].forEach(([rect,to])=>{rect.setAttribute("x",-100);rect.setAttribute("y",-100);rect.setAttribute("width",W+200);rect.setAttribute("height",to+100)});
  const edge=`M0,${T+R} A${R},${R} 0 0 1 ${R},${T} H${W-R} A${R},${R} 0 0 1 ${W},${T+R}`;
  const [base,baseHair]=svg.querySelectorAll(".firstrun-demo__base");base.setAttribute("d",`${edge} V${CH} H0 Z`);baseHair.setAttribute("d",edge);
  const p=paths.run,x0=p.x0,x1=p.x1,a=x0+F+RT,b=x1-F-RT;
  const shapes={
    shape:[`M${x0},${T+4} V${T} A${F},${F} 0 0 0 ${x0+F},${T-F} V${RT} A${RT},${RT} 0 0 1 ${a},0 H${a+1} V${T+4} Z`,`M${a},0 H${b} V${T+4} H${a} Z`,
      `M${b-1},0 H${b} A${RT},${RT} 0 0 1 ${x1-F},${RT} V${T-F} A${F},${F} 0 0 0 ${x1},${T} V${T+4} H${b-1} Z`],
    hair:[`M${x0},${T} A${F},${F} 0 0 0 ${x0+F},${T-F} V${RT} A${RT},${RT} 0 0 1 ${a},0`,`M${a},0 H${b}`,
      `M${b},0 A${RT},${RT} 0 0 1 ${x1-F},${RT} V${T-F} A${F},${F} 0 0 0 ${x1},${T}`]};
  const [fillTab,hairTab]=svg.querySelectorAll(".firstrun-demo__rise");
  [[fillTab,shapes.shape],[hairTab,shapes.hair]].forEach(([g,ds])=>[...g.children].forEach((el,i)=>el.setAttribute("d",ds[i])));
  d.rises=[fillTab,hairTab];d.tabParts=[...fillTab.children,...hairTab.children];
  // "Rest done" widens the tab about its centre: its ends move out by half the growth and the run between stretches.
  const grow=(sizes.done.width-sizes.run.width)/2;
  d.widen={grow,cx:p.CX,stretch:(b-a+2*grow)/Math.max(1,b-a)};
  // Each half of the light sits in a window that the clock slides: the left from the left edge to the tab's centre, the
  // right from the centre to the right edge, each drawn in shelf coordinates inside it. The window reaches well above
  // the tab, so the bloom over its top fades out in the open rather than at a window's edge.
  const H=T+R+60,LIFT=48,place=(el,left,width)=>Object.assign(el.style,{left:`${left}px`,top:`${top-LIFT}px`,width:`${width}px`,height:`${H+LIFT}px`});
  d.lights={run:d.lightNodes.slice(0,2),done:d.lightNodes.slice(2,4)};
  for(const state of ["run","done"]){
    const [left,right]=d.lights[state],q=paths[state],cx=q.CX;
    place(left,0,cx+6);place(right,cx-6,W-cx+6);
    for(const [box,path,x] of [[left,q.left,0],[right,q.right,-(cx-6)]]){
      const lit=box.querySelector("svg");lit.setAttribute("viewBox",`0 0 ${W} ${H}`);
      Object.assign(lit.style,{left:`${x}px`,top:`${LIFT}px`,width:`${W}px`,height:`${H}px`});
      lit.querySelectorAll("path").forEach(node=>node.setAttribute("d",path))}}
  d.cx=paths.run.CX;d.x0=paths.run.x0;
  // Where the finger lands, measured with the wheel sheet in place: the Reps field, the wheel's band, Done and Log set.
  const screen=d.root.getBoundingClientRect(),scale=screen.width/d.root.offsetWidth||1;
  const was=d.wheel.style.transform;d.wheel.style.transform="none";
  const at=el=>{const box=el.getBoundingClientRect();return[(box.left-screen.left+box.width/2)/scale,(box.top-screen.top+box.height/2)/scale]};
  d.at={reps:at(d.repsBtn),band:at(d.band),done:at(d.wdone),log:at(d.log)};
  d.wheel.style.transform=was;
  // The selected field's outline: on Load, and one field's pitch away on Reps.
  const loadBtn=d.loadBtn;
  Object.assign(d.sel.style,{left:`${loadBtn.parentElement.offsetLeft}px`,top:`${loadBtn.parentElement.offsetTop}px`,
    width:`${loadBtn.offsetWidth}px`,height:`${loadBtn.offsetHeight}px`,borderRadius:getComputedStyle(loadBtn).borderTopLeftRadius});
  d.selDx=d.repsBtn.parentElement.offsetLeft-loadBtn.parentElement.offsetLeft;
  d.rowH=d.items[0].offsetHeight||WHEEL_ITEM_H;d.wheelAt=Math.max(0,d.items.findIndex(row=>row.textContent===d.v0.textContent));
  d.rowStep=d.rows[1].offsetTop-d.rows[0].offsetTop;
  // The camera's shots, in the rig's px (the phone's edge, then the screen): the whole phone; the cue, its evidence
  // and the ledger from the card's top; the screen's foot, where the shelf, the wheel, the rest tab and the next
  // session's sheet are. A zoomed shot is LANDING_DEMO.zoom px of the screen's width, as tall as the frame's shape;
  // a narrower frame frames less, so the screen's 14px text stays at 13px or more, down to 366px of screen (its
  // gutters' worth: below that a shot would cut the screen's own text at the frame's edges).
  // A cropped stage (--proof-crop on the frame: "next" on a phone, "fields" on the wide page) opens on the screen's own
  // top and ends on a whole part of it (after the Next row, or after the shelf's fields), at the screen's full width:
  // the frame takes the height that crop needs, so it ends on its own rounded edge rather than through a line.
  const crop=getComputedStyle(d.frame).getPropertyValue("--proof-crop").trim();
  let cropShot=null;
  if(crop){
    const sc=d.root.getBoundingClientRect(),k0=sc.width/d.root.offsetWidth||1;
    const rowN=/^row(\d)$/.exec(crop),end=rowN?d.root.querySelectorAll(".firstrun-demo__card .fcard__ledger>:not(.ledgerline__head)")[Number(rowN[1])-1]||d.root.querySelector(".firstrun-demo__next")
      :d.root.querySelector(crop==="fields"?".firstrun-demo__fields":".firstrun-demo__next");
    const css=getComputedStyle(d.frame),inset=parseFloat(css.getPropertyValue("--proof-crop-inset"))||0,pad=parseFloat(css.getPropertyValue("--proof-crop-pad"));
    const top=24,bottom=end?(end.getBoundingClientRect().bottom-sc.top)/k0+(Number.isFinite(pad)?pad:crop==="fields"?6:crop==="row1"?4:16):d.root.offsetHeight;
    // An inset frames the screen without its side gutters, so a phone-width frame shows the screen's text a size larger.
    const w=d.root.offsetWidth-2*inset,k=d.frame.clientWidth/w;
    d.frame.style.height=`${Math.round((bottom-top)*k)}px`;
    cropShot={x:d.glass.offsetLeft+d.rig.clientLeft+inset,y:d.glass.offsetTop+d.rig.clientTop+top,w,h:bottom-top}}
  else d.frame.style.removeProperty("height");
  const view={w:d.frame.clientWidth,h:d.frame.clientHeight},glassX=d.glass.offsetLeft+d.rig.clientLeft,glassY=d.glass.offsetTop+d.rig.clientTop;
  // A frame of 400px or more (the desktop's) shows the phone's whole width, still at reading size.
  const rigBox={w:d.rig.offsetWidth,h:d.rig.offsetHeight};
  const Z=view.w>=400?rigBox.w:Math.min(LANDING_DEMO.zoom,Math.max(366,view.w*14/13)),ZH=Z*view.h/view.w,zx=glassX+(d.root.offsetWidth-Z)/2;
  // A shot's edges never cut a part of the screen (polish review, 2026-10-31): each block (the header, the cue's lines,
  // the ledger's rows, the shelf's fields, pads and Log set, and the two sheets where they rest) is either wholly in
  // the shot or 8px or more outside it; the shot moves to the nearest place where all of them are.
  const SH=d.root.offsetHeight,toScreen=box=>[(box.top-screen.top)/scale,(box.bottom-screen.top)/scale];
  // A shelf control left outside keeps 8px clear of the edge; the ledger's rows touch, so a row may end right at it.
  // The sheets end at the screen's own foot, so they count as in to within a pixel of it.
  const blocks=[...d.root.querySelectorAll(LANDING_SHOT_BLOCKS)].map(el=>[...toScreen(el.getBoundingClientRect()),el.closest(".firstrun-demo__shelf")?8:0,0]);
  const sheets=[d.wheel,d.sheet].map(el=>[SH-el.offsetHeight,SH,0,1]);
  // The nearest place for a shot of the zoomed size; where there is none (a short frame), the nearest for a wider shot,
  // up to the screen's whole width. The cue's shot looks upwards first, so it keeps the prescription line and ends in
  // the space above the shelf.
  const SW=d.root.offsetWidth,clean=(want,also=[],up=false)=>{
    const all=blocks.concat(also);
    const widest=Math.max(ZH,SW*view.h/view.w),heights=[];
    for(let h=ZH;h<widest;h+=2)heights.push(h);heights.push(widest);
    for(const h of heights){
      // The places tried: every whole pixel, and each block's own edges, so a shot can end exactly where a row does.
      const ok=y=>all.every(([a,b,m,tol])=>a>=y-tol&&b<=y+h+tol||b<=y-m||a>=y+h+m);
      const at=want(h),w=h*view.w/view.h,shot=y=>({x:glassX+(SW-w)/2,y:glassY+y,w,h});
      const tries=[];for(let y=Math.ceil(-glassY);y<=SH+glassY-h;y++)tries.push(y);
      all.forEach(([a,b,m])=>tries.push(a,b+m,a-h-m,b-h));
      const fit=tries.filter(y=>y>=-glassY&&y<=SH+glassY-h&&ok(y));
      const above=fit.filter(y=>y<=at).sort((p,q)=>q-p);
      const best=up&&above.length?above[0]:fit.sort((p,q)=>Math.abs(p-at)-Math.abs(q-at))[0];
      if(best!=null)return shot(best)}
    return{x:zx,y:glassY+want(ZH),w:Z,h:ZH}};
  const full={x:0,y:0,w:rigBox.w,h:rigBox.h},cue=clean(()=>Math.round(d.card.offsetTop-12),[],true);
  const foot=clean(h=>Math.round(SH-h),sheets);
  d.view=view;d.rigBox=rigBox;
  // A frame of the phone's own shape (the wide page's hero) shows the whole screen throughout: nothing to move to.
  const whole=view.h/view.w>=rigBox.h/rigBox.w*.95;
  d.shots=cropShot?[{at:0,...cropShot},{at:2.7,...foot},{at:LANDING_DEMO.pull,move:.4,...cropShot}]
    :whole?[{at:0,...full}]:[{at:0,...full},{at:.45,...cue},{at:2.7,...foot},{at:LANDING_DEMO.pull,move:.4,...full}];
  d.last=new WeakMap();d.laid=true;
  return true}
function renderLandingProof(add){
  const root=$("#firstRun"),screen=root?.querySelector("#firstRunDemo");if(!screen)return;
  const c=LANDING_CASES.add,first=c.logged[0];
  const before=LANDING_TEST_SETS.at(-2),test=LANDING_TEST_SETS.at(-1),guess=EffortCalibration.prefillGuess(before[1],before[2]).predictedReps;
  const result=EffortCalibration.result(guess,test[1]),left=EffortCalibration.ESTIMATOR.minChecks-1;
  const diff=result.error<0?t("maxset.result_more",{n:-result.error}):result.error>0?t("maxset.result_fewer",{n:result.error}):t("maxset.result_same");
  const status=t(left===1?"maxset.status_wait_one":"maxset.status_wait",{n:left});
  const summary=root.querySelector('[data-landing-fill="test-result"]');
  if(summary)summary.textContent=`${t("maxset.guessed")} ${landingNum(result.guess)}. ${t("maxset.did")} ${landingNum(result.did)}. ${diff} ${status}`;
  const ch4=root.querySelector('[data-landing-fill="ch4"]');
  if(ch4&&add)ch4.textContent=t("landing.demo.s7.text",{done_reps:landingNum(first[1]),load:landingKg(first[0]),sets:landingNum(c.sets),
    min:landingNum(c.repMin),max:landingNum(c.repMax),next_load:landingKg(add.load),next_reps:landingNum(add.reps)});
  // The inert phone is an illustration, like the landing's captured images. Keep its authored screen scale;
  // the accessible chapter controls and captions outside it follow the visitor's text size.
  screen.style.fontSize="16px";
  const tokens=getComputedStyle(document.documentElement);
  for(const name of tokens)if(name.startsWith("--font-size-")){
    const value=tokens.getPropertyValue(name).trim();
    if(/^\d*\.?\d+rem$/.test(value))screen.style.setProperty(name,`${parseFloat(value)*16}px`)}
  screen.innerHTML=landingDemoHtml(add,{before,test,guess,result,diff,status});
  const q=sel=>screen.querySelector(sel),qa=sel=>[...screen.querySelectorAll(sel)];
  landingDemo={root:q(".firstrun-demo"),ev:q(".firstrun-demo__ev"),
    done1:q(".firstrun-demo__done1"),open2:q(".firstrun-demo__open2"),ring:q(".firstrun-demo__ring"),rows:qa(".firstrun-demo__row"),
    fields:q(".firstrun-demo__fields"),log:q(".firstrun-demo__log"),log1:q(".firstrun-demo__log1"),log2:q(".firstrun-demo__log2"),
    tap:q(".landing-touch"),card:q(".firstrun-demo__card"),shelf:q(".firstrun-demo__shelf"),tab:q(".firstrun-demo__tab"),contour:q(".firstrun-demo__contour"),
    label:q(".resttab__label"),time:q(".resttab__time"),lightNodes:qa(".firstrun-demo__light"),scrim:q(".firstrun-demo__scrim"),
    testBackdrop:q(".firstrun-demo__test-backdrop"),testScenes:qa(".firstrun-demo__test-scene"),sheet:q(".firstrun-demo__sheet"),did:q(".firstrun-demo__did"),history:qa(".firstrun-demo__last"),
    frame:screen.closest(".firstrun-proof__device"),rig:screen.closest(".firstrun-proof__rig"),glass:screen.closest(".firstrun-proof__glass"),
    wheel:q(".firstrun-demo__wheel"),band:q(".firstrun-demo__band"),wdone:q(".firstrun-demo__wdone"),items:qa(".firstrun-demo__wheel .wheel__item"),
    sel:q(".firstrun-demo__sel"),v0:q(".firstrun-demo__v0"),v1:q(".firstrun-demo__v1"),
    loadBtn:q(".firstrun-demo__fields .shelf__fieldbtn"),repsBtn:q(".firstrun-demo__repsfield .shelf__fieldbtn"),
    laid:false,last:new WeakMap(),painted:null,nonFinite:0};
  landingController?.refresh()}
/** One frame of the proof at `now` seconds into its loop (folded into it first, so any clock names a frame). */
function paintLandingDemo(now){
  const d=landingDemo;if(!d)return;
  if(!d.laid&&!layoutLandingDemo(d))return;
  now=landingLoopTime(now);
  // Going back in time (the loop's wrap, a chapter jumped to) repaints every style, so nothing a later frame left stays.
  if(d.painted==null||now<d.painted)d.last=new WeakMap();
  d.painted=now;
  const D=LANDING_DEMO,seg=(a,b)=>Math.min(1,Math.max(0,(now-a)/(b-a))),out=x=>1-Math.pow(1-x,3);
  const inOut=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,back=x=>1+2.2*Math.pow(x-1,3)+1.2*Math.pow(x-1,2);
  // A value that is not a number never reaches a style: it is counted (the harness reads the count) and drawn as 0.
  const f=v=>{if(!Number.isFinite(v)){d.nonFinite++;v=0}return String(Math.round(v*1000)/1000)};
  const set=(el,prop,value)=>{let was=d.last.get(el);if(!was)d.last.set(el,was={});if(was[prop]===value)return;was[prop]=value;el.style[prop]=value};
  // The loop closes in three steps (polish review, 2026-10-31): the next session's sheet slides away, the screen
  // goes back to its opening state while the camera holds, and only then the camera pulls out to the whole phone, so
  // no frame shows two states at once and none is empty.
  const home=seg(D.reset,D.reset+.2),stay=1-home;
  // A value that changes in place goes out, then the new one comes in: never two printed over each other.
  const swap2=(from,to,u)=>{set(from,"opacity",f(u<.5?1-2*u:0));set(to,"opacity",f(u<.5?0:2*u-1))};
  const rise=(el,a,b,by)=>{const v=out(seg(a,b));set(el,"opacity",f(v*stay));set(el,"transform",`translateY(${f((1-v)*by)}px)`)};
  // the camera: the whole phone, the cue, then the screen's foot, and back out for the wrap
  const frame=landingCameraFrame(landingCameraAt(d.shots,now),d.view,d.rigBox);
  set(d.rig,"transform",landingCameraTransform(frame));
  // 1 · the target is already there; as the camera settles on it, its evidence arrives
  set(d.ev,"opacity",f(out(seg(1.3,1.9))*stay));
  // then, at the screen's foot, the finger taps Reps (the outline moves to it) and taps it again: Focus's wheel rises,
  // the finger turns it one rep on, it settles, and Done closes it with the new count in the field.
  const A=d.at,mix=(p,q,x)=>[p[0]+(q[0]-p[0])*x,p[1]+(q[1]-p[1])*x];
  const drag=inOut(seg(4.6,4.85)),turn=now<4.85?.7*drag:.7+.3*back(seg(4.85,5.35));
  const lifted=[A.band[0],A.band[1]-d.rowH*.7];
  const pos=now<4.15?A.reps:now<4.6?mix(A.reps,A.band,inOut(seg(4.15,4.5))):now<4.9?[A.band[0],A.band[1]-d.rowH*.7*drag]:
    now<6?mix(lifted,A.done,inOut(seg(4.9,5.2))):A.log;
  const touch=landingTouchAt([{at:3.55},{at:4},{at:4.6,up:4.85},{at:5.4},{at:D.tap}],now);
  paintLandingTouch(set,d.tap,touch,pos[0],pos[1],f);
  const wheel=out(seg(4.1,4.55))*(1-out(seg(5.55,5.9)));
  set(d.wheel,"transform",`translateY(${f((1-wheel)*101)}%)`);
  d.items.forEach((row,i)=>{
    const off=i-(d.wheelAt+turn),far=Math.abs(off);
    set(row,"transform",`translateY(${f(off*d.rowH)}px) rotateX(${f(-18*off)}deg) scale(${f(1-Math.min(far,3)*.07)})`);
    set(row,"opacity",f(Math.max(.2,1-far*.22)))});
  const repsSel=inOut(seg(3.65,3.95))*(1-inOut(seg(D.tap+.05,D.tap+.3)));
  set(d.sel,"transform",`translateX(${f(d.selDx*repsSel)}px)`);
  if(now<D.tap+.1)swap2(d.v0,d.v1,seg(5.55,5.75));else swap2(d.v1,d.v0,seg(D.tap+.1,D.tap+.24));
  // 2 · the tap lands on Log set: the row checks, the ring moves to set 2, the shelf takes set 2
  set(d.log,"transform",`scale(${f(1-.025*(now>=D.tap&&now<D.tap+.16?Math.sin(seg(D.tap,D.tap+.16)*Math.PI):0))})`);
  // set 1 checks and set 2 opens, and the button's label moves on; at the wrap each goes back the same way
  const pairs=[[d.rows[0].firstElementChild,d.done1],[d.rows[1].firstElementChild,d.open2],[d.log1,d.log2]];
  pairs.forEach(([was,is])=>now<D.reset?swap2(was,is,seg(D.tap,D.tap+.24)):swap2(is,was,home));
  set(d.ring,"transform",`translateY(${f(d.rowStep*inOut(seg(D.tap+.05,D.tap+.45))*(1-inOut(home)))}px)`);
  const swap=seg(D.tap+.02,D.tap+.32);
  set(d.fields,"opacity",f(now<D.tap||swap>=1?1:1-.55*Math.sin(swap*Math.PI)));
  // the rest tab rises out of the shelf, and the light draws out from it along the edge; at the wrap it sinks back
  const up=seg(D.restAt-.3,D.restAt+.45),lift=(1-Math.min(1.06,1-Math.exp(-7*up)*Math.cos(9*up)))*(D.rise+6);
  const sunk=lift+(D.rise+6-lift)*home;
  d.rises.forEach(g=>set(g,"transform",`translateY(${f(sunk)}px)`));set(d.tab,"transform",`translateY(${f(sunk)}px)`);
  // The tab's words sit in the shelf's own layer, so they fade in with the rise rather than hide behind it; the tab's
  // shape fades in with them, so the shelf's edge is whole until the tab breaks it.
  const shown=Math.min(1,up*2)*stay;
  set(d.tab,"opacity",f(shown));d.rises.forEach(g=>set(g,"opacity",f(shown)));
  let reveal=0,glow=0,label=t("rest.inline.label"),time="2:00",done=false;
  if(now>=D.restAt){
    const a=D.fast-D.restAt,el=now<D.fast?now-D.restAt:now<D.done?a+(D.rest-a)*inOut(seg(D.fast,D.done)):D.rest;
    if(now<D.done){
      const drawIn=out(seg(D.restAt+.05,D.restAt+.65)),used=el/D.rest,share=1-REST_TAB_SHARE;
      // used from the corners in: the shelf's edge carries the first 70% of the rest and the tab's outline the last 30%
      reveal=drawIn<1?d.cx*(1-drawIn):used<=share?used/share*d.x0:d.x0+(used-share)/REST_TAB_SHARE*(d.cx-d.x0);
      glow=drawIn;time=fmtClock(Math.ceil(D.rest-el))}
    else{
      // at zero, one soft flick out along the edge from the clock, settling to a faint rim
      const ms=(now-D.done)*1000;
      reveal=d.cx*(1-out(Math.min(1,ms/260)));
      glow=Math.max((ms<140?out(ms/140):Math.pow(Math.max(0,1-(ms-140)/460),2.2))*1.1,ms>300?.2*Math.min(1,(ms-300)/300):0);
      label=t("rest.inline.done");time="+"+fmtClock(Math.floor(now-D.done));done=true}}
  glow*=stay;
  // The light runs along the contour the tab has: the running one, then from the bell the done one (the running light
  // has drawn back into the clock by then, so the switch is never seen).
  for(const state of ["run","done"]){
    const [left,right]=d.lights[state],on=(state==="done")===done;
    set(left,"transform",`translateX(${f(reveal)}px)`);set(left.firstChild,"transform",`translateX(${f(-reveal)}px)`);
    set(right,"transform",`translateX(${f(-reveal)}px)`);set(right.firstChild,"transform",`translateX(${f(reveal)}px)`);
    set(left,"opacity",f(on?glow:0));set(right,"opacity",f(on?glow:0))}
  // the tab's shape follows its words: wider from the bell on
  const g=done?d.widen.grow:0,k=done?d.widen.stretch:1,[fl,fr,fm]=[0,2,1];
  for(const parts of [d.tabParts.slice(0,3),d.tabParts.slice(3)]){
    set(parts[fl],"transform",`translateX(${f(-g)}px)`);set(parts[fr],"transform",`translateX(${f(g)}px)`);
    set(parts[fm],"transform",`translateX(${f(d.widen.cx)}px) scaleX(${f(k)}) translateX(${f(-d.widen.cx)}px)`)}
  if(d.label.textContent!==label)d.label.textContent=label;
  if(d.time.textContent!==time)d.time.textContent=time;
  d.tab.classList.toggle("is-done",done);
  // The last working set: the invitation, the prefilled guess, the failure cue, then the logged result.
  set(d.testBackdrop,"opacity",f(out(seg(14,14.2))*(1-out(seg(19.7,19.9)))));
  const beats=[[14,15.1],[15.1,16.8],[16.8,18.2],[18.2,19.9]];
  d.testScenes.forEach((node,i)=>{
    const [a,b]=beats[i],show=out(seg(a,a+.2))*(1-out(seg(b-.2,b)));
    set(node,"opacity",f(show));set(node,"transform",`translateY(${f((1-show)*12)}px)`)});
  // 5 · the next session rises over the one it came from, and slides away to close the loop
  const sheet=out(seg(D.sheet,D.sheet+.55))*(1-inOut(seg(D.wrap,D.wrap+.4)));
  set(d.scrim,"opacity",f(.55*Math.max(sheet,wheel)));set(d.sheet,"transform",`translateY(${f((1-sheet)*100)}%)`);
  set(d.did,"opacity",f(out(seg(D.sheet+.45,D.sheet+1.05))*stay));
  d.history.forEach((row,i)=>rise(row,D.sheet+.85+i*.22,D.sheet+1.35+i*.22,8))}
function renderLandingWays(){
  const root=$("#firstRun");if(!root)return;
  const fill=(key,html)=>{const node=root.querySelector(`[data-landing-fill="${key}"]`);if(node)node.innerHTML=html};
  fill("ways.written",esc(t("landing.ways.written.body",{weeks:landingNum(defaultProgramMeta().mesocycleLengthWeeks)})));
  fill("ways.where",landingRich("landing.ways.paste.where",{},{track:t("landing.track"),hub:t("entry.hub.title"),
    own:t("entry.hub.b.import.title"),paste:t("entry.import_source.to_freeform")}));
  fill("hero.data",landingRich("landing.hero.data",{},{save:t("summary.backup.save")}));
  fill("ways.today",landingRich("landing.ways.paste.today",{},{use:t("entry.preview.activate_first"),today:t("nav.log")}));
  fill("data.pointer",landingRich("landing.data.pointer",{},{settings:t("nav.settings"),privacy:t("privacy.open")}));
  fill("faq.coach.a1",landingRich("landing.faq.coach.a1",{},{control:t("program.share_setup")}));
  fill("faq.data.a2",landingRich("landing.faq.data.a2",{},{settings:t("nav.settings"),toggle:t("settings.analytics.title")}));
  const calibration=RepForgeEffortCalibration;
  const limits={perWorkout:landingNum(calibration.LIMITS.perWorkout),days:landingNum(calibration.LIMITS.perExerciseDays),
    perWeek:landingNum(calibration.LIMITS.perWeek),minChecks:landingNum(calibration.ESTIMATOR.minChecks),
    up:landingNum(RepForgeProgression.CALIBRATION_STEPS.up),down:landingNum(RepForgeProgression.CALIBRATION_STEPS.down)};
  for(const [guess,did] of [[11,14],[10,9],[10,10]]){
    const result=calibration.result(guess,did),kind=result.error<0?"more":result.error>0?"fewer":"equal";
    // A signed figure leads each line (+3, −1, 0) so the three outcomes scan before they are read.
    const delta=result.did-result.guess,sign=delta>0?"+":delta<0?"\u2212":"";
    fill(`check.${kind}`,`<span class="firstrun-check__delta" aria-hidden="true">${sign}${esc(landingNum(Math.abs(delta)))}</span><span>`+
      esc(t(`landing.check.${kind}`,{guess:landingNum(result.guess),did:landingNum(result.did),difference:landingNum(Math.abs(result.error))}))+`</span>`)}
  // The limits read one sentence to a line.
  fill("check.limits",String(t("landing.check.limits",limits)).split(/(?<=\.)\s+/).map(line=>`<span class="firstrun-check__line">${esc(line).replace(/\d+/g,"<b>$&</b>")}</span>`).join(" "));
  fill("faq.test.a",esc(t("landing.faq.test.a",limits)));
  fill("faq.failure.limits",esc(t("landing.faq.failure.limits",limits)));
  fill("faq.failure.choice",landingRich("landing.faq.failure.choice",{},
    {settings:t("nav.settings"),toggle:t("settings.max_set_prompts")}));
  const lang=landingLang(),shot=LANDING_PASTE_SHOT,img=root.querySelector('[data-shot="paste-review"]');
  if(img){
    const dims=shot.dims[lang];img.setAttribute("width",dims[0]);img.setAttribute("height",dims[1]);
    const typed=String(t("landing.ways.paste.message")).split("\n")[1]?.replace(/\s+\d+x[\d-]+\s*$/,"")||"";
    img.alt=t("landing.ways.paste.alt",{screen:t("import.heading"),linked:landingNum(shot.counts[lang].linked),review:landingNum(shot.counts[lang].review),
      typed,exercise:landingExerciseName(shot.exercise),status:t("import.status.probable")})}}
/* ---- The feature tabs (owner, 2026-10-30: the landing-features prototype, built in) ----
   Five tabs, each a short scene on the app's own screens: Progress drawing a strength trend with a record and the
   week's hard sets (1); an exercise replaced in the program editor (2); a Library search for "press" narrowed by an
   equipment chip (3); a setup link copied, then a pasted program reviewed (4); the app opened from the Home Screen,
   in airplane mode, the rest timer in view while History scrolls, and large text (5). Every screen sits under
   `.theme-light` (the app's light tokens, whatever the visitor's appearance) and is built from the app's own catalog
   strings, library names and illustrations; where an app class reads the same outside its view (the Library's
   header, search, tabs, chips and rows, the import counts, the mini bar) the screen uses it. Every frame is a pure
   function of the scene's own time, so a tab can be jumped to; a frame moves transforms and opacities only, and writes
   text only for typing and the rest clock, both read from that time and never from a platform clock. */
const LANDING_FEATURES={
  /* seconds per scene, the still reduced motion shows, and the screen's height at 390 wide */
  scenes:[{len:6.8,still:6,h:680},{len:6.4,still:6,h:640},{len:6.6,still:5.9,h:660},{len:9.4,still:9,h:640},{len:7.6,still:4.1,h:700}].map((scene,i)=>({...scene,
    /* The camera (landingCameraAt): an establishing look at the whole screen, then the region each beat happens in,
       framed so the app's body text reads at its real size or close to it on a phone. A held shot is short enough that
       the window's width sets the zoom, so the edge snapping (snapLandingFeatureShots) can move its edges. */
    shots:[
      [{at:0,x:0,y:0,w:390,h:680},{at:.35,x:0,y:0,w:390,h:560},{at:3.2,x:0,y:44,w:390,h:510,pin:"top"}],
      [{at:0,x:0,y:0,w:390,h:640},{at:.35,x:0,y:52,w:390,h:400},{at:1.25,x:0,y:240,w:390,h:400},{at:2.05,x:0,y:96,w:390,h:440},{at:4.55,x:0,y:52,w:390,h:400}],
      [{at:0,x:0,y:0,w:390,h:660},{at:.3,x:0,y:0,w:390,h:340},{at:1.35,x:0,y:196,w:390,h:464}],
      [{at:0,x:0,y:0,w:390,h:640},{at:.7,x:0,y:216,w:390,h:424},{at:3.55,x:0,y:0,w:390,h:640},{at:6.3,x:0,y:10,w:390,h:480}],
      [{at:0,x:0,y:0,w:390,h:700},{at:1.35,x:0,y:0,w:390,h:440},{at:2.65,x:0,y:290,w:390,h:410,pin:"bottom"},{at:4.75,x:0,y:40,w:390,h:440}],
    ][i]})),
  ex:{bench:"19f5c6f170d8808bb424e98de4472a7e",dbBench:"1a05c6f170d8803ba48ec1443eab5978",nDb:"1a05c6f170d880a6b539ef74691f8c75",
    pDb:"1a05c6f170d88017acc8c48b6ccdd639",sDb:"1a05c6f170d8803dad22e04308bd0a98",row:"1a15c6f170d880f89beacd8c81156f2d",
    ohp:"1a05c6f170d880c5ad11c99b302b1bf9",push:"1a15c6f170d880479d38c49a76cb6b10",smith:"1a05c6f170d88058a3a0c07e098a9605",
    leg:"1a25c6f170d88079a926dde776766181",seatedDb:"1a05c6f170d88060bbffeeb9acaa3c80",standDb:"1a05c6f170d8802ba26bf25efbec5e68",
    incDb:"1a05c6f170d8806b911acf558c5af4f6",lowDb:"2245c6f170d880238f4ff9500137ec89",rearFly:"2a15c6f170d88066b38fd65f8757716f",
    gluteLeg:"2aa5c6f170d880c08fcbf27e03a0e2dc",incBb:"1a05c6f170d880198e1aceac084f30eb",cgPress:"1a05c6f170d8809da1e7fbc50ae7575b",
    fly:"1a05c6f170d880df946bdd6f42f0901c",barPush:"1a15c6f170d8801d9337dba3dcb34a88",highRow:"2c25c6f170d8802faccbc731f2c08731"},
  /* scene 1: the Summary in week 4 of a six-week block, before and after the bench press's sixth session lands */
  progress:{up:14,lifts:21,records:41,sessions:13,planned:16,week:1,perWeek:4,block:[4,6],
    shown:[["bench",[55,57.5,57.5,60,60,62.5]],["row",[60,60,62.5,62.5,65]]]},
  /* scene 3: what the search and the chip show, with the muscles and equipment the app's rows name */
  browse:[["rearFly",["Rear delts","Lats"],"cable"],["gluteLeg",["Glutes","Quads"],"machine"],["incBb",["Chest","Front delts"],"barbell"],["cgPress",["Triceps","Chest"],"barbell"]],
  press:[["bench",["Chest","Triceps"],"barbell"],["ohp",["Front delts","Triceps"],"barbell"],["dbBench",["Chest","Triceps"],"dumbbell"],["smith",["Chest","Triceps"],"smith"],["leg",["Glutes","Quads"],"machine"]],
  dumbbell:[["dbBench",["Chest","Triceps"],"dumbbell"],["seatedDb",["Front delts","Triceps"],"dumbbell"],["standDb",["Front delts","Triceps"],"dumbbell"],["incDb",["Chest","Front delts"],"dumbbell"],["lowDb",["Chest","Front delts"],"dumbbell"]],
  /* in Portuguese the search is "supino", so both lists are the bench presses its names hold */
  pressPt:[["bench",["Chest","Triceps"],"barbell"],["dbBench",["Chest","Triceps"],"dumbbell"],["smith",["Chest","Triceps"],"smith"],["incBb",["Chest","Front delts"],"barbell"],["nDb",["Chest","Triceps"],"dumbbell"]],
  dumbbellPt:[["dbBench",["Chest","Triceps"],"dumbbell"],["nDb",["Chest","Triceps"],"dumbbell"],["incDb",["Chest","Front delts"],"dumbbell"],["lowDb",["Chest","Front delts"],"dumbbell"],["pDb",["Chest","Triceps"],"dumbbell"]],
  /* scene 5: two weeks of History */
  history:[["2026-10-30","strength_4_d3",["Lats","Chest","Quads"],13,0],["2026-10-28","strength_4_d2",["Hamstrings","Glutes","Triceps"],17,3],
    ["2026-10-26","strength_4_d1",["Glutes","Chest","Lats"],13,2],["2026-10-24","strength_4_d4",["Front delts","Biceps"],12,0],
    ["2026-10-23","strength_4_d3",["Lats","Chest","Quads"],13,1],["2026-10-21","strength_4_d2",["Hamstrings","Glutes","Triceps"],17,0]],
  rest:90,notes:[[0,1.5],[1.6,2.65],[2.7,4.6],[4.75,99]]};
/** Tab 5's Home Screen: twelve grid slots (null is Taurifer's) and the dock, as [label key, glyph, tone]. */
const LANDING_FEATURE_HOME={
  grid:[["calendar","cal","paper-red"],["clock","clock","ink"],["notes","pencil","accent"],["maps","pin","positive"],
    ["reminders","clipboard","paper-accent"],null,["files","sheet","slate"],["stocks","trend","ink-green"],
    ["home","house","accent"],["fitness","target","red"],["settings","gear","grey"]],
  dock:[[null,"fx-phone","positive"],[null,"fx-compass","paper-ink"],[null,"fx-message","accent"],[null,"fx-music","red"]]};
const LANDING_FEATURE_MUSCLES=["Chest","Lats","Front delts","Triceps","Rear delts","Glutes","Quads","Hamstrings","Biceps"];
const LANDING_FEATURE_DAYS=["strength_4_d1","strength_4_d2","strength_4_d3","strength_4_d4"];
/** Every catalog string the feature screens and tabs show; test/landing-features.mjs fails when one leaves a catalog. */
const LANDING_FEATURE_KEYS=["landing.features.title","landing.features.sub",
  ...["progress","program","library","share","gym"].flatMap(k=>[`landing.features.${k}.title`,`landing.features.${k}.text`]),
  "landing.features.gym.note1","landing.features.gym.note2","landing.features.gym.note3","landing.features.gym.note4",
  "landing.features.chat.name","landing.features.chat.online","landing.features.chat.reply","landing.features.chat.forward","landing.features.chat.copy",
  ...["calendar","clock","notes","maps","reminders","files","stocks","home","fitness","settings"].map(k=>`landing.features.home.${k}`),
  "nav.stats","stats.hero.eyebrow","stats.hero.up","stats.hero.records","stats.hero.sessions","stats.hero.this_week","review.week_of",
  "stats.hero.review_last","stats.hero.last_week","stats.overview.strength","stats.overview.see_strength","stats.row.since",
  "nav.program","program.day.strength_4_d2","program.day.count","entry.catalogue.sets_exact","dialog.cancel","program.editor.title",
  "dialog.done","entry.review.sheet.swap","picker.search_placeholder",
  "library.back","library.title","dialog.close","library.step","library.search_placeholder","picker.tab.search","picker.tab.browse",
  "picker.tab.yours","picker.filter_all","picker.group.chest","picker.group.back","picker.group.shoulders","picker.group.arms",
  "picker.equipment.barbell","picker.equipment.dumbbell","picker.equipment.machine","picker.equipment.cable","picker.equipment.smith",
  "program.volume_audit.title","program.effective_sets","program.see_audit","program.export_text","program.export_text.sub",
  "program.share_setup","program.share_setup_sub","program.share_setup_title","program.share_setup_body","program.share_setup_building",
  "program.share_setup_copy","program.share_setup_share","toast.setup_link_copied","history.session.edit",
  "landing.ways.paste.time","landing.ways.paste.message","import.heading","import.count_linked",
  "import.count_review","import.count_custom","import.status.exact","import.status.probable",
  "history.title","history.month_title","history.month_summary","count.sessions","count.sets","history.week",
  "history.sets.one","history.prs","history.prs_many","rest.inline.label","minibar.next","rest.sheet.plus","minibar.resume",
  "nav.log","nav.history","month.9",...[0,1,2,3,4,5,6].map(d=>`weekday.${d}`),
  ...LANDING_FEATURE_MUSCLES.map(m=>`muscle.${m}`),...LANDING_FEATURE_DAYS.map(d=>`program.day.${d}`)];
/** The scene at `time` seconds into the tabs' loop (any number; a non-finite or negative clock still names a frame). */
function landingFeatureAt(time){
  const S=LANDING_FEATURES.scenes,loop=S.reduce((sum,scene)=>sum+scene.len,0);
  let at=Number.isFinite(time)?((time%loop)+loop)%loop:0,i=0;
  // a tab's start lands in its own scene, whatever the float residue of folding it into the loop
  while(i<S.length-1&&at>=S[i].len-1e-9){at=Math.max(0,at-S[i].len);i++}
  return{i,u:at,loop}}
const landingFeatureStart=i=>LANDING_FEATURES.scenes.slice(0,i).reduce((sum,scene)=>sum+scene.len,0);
/** The library's size, floored to the hundred the copy names ("1,300+"). */
const landingFeatureCount=()=>Math.floor(EXERCISE_LIBRARY.length/100)*100;
let landingFeatures=null;
function landingFeatureCopy(root){
  const count=landingNum(landingFeatureCount()).replace(/\B(?=(\d{3})+(?!\d))/g,landingLang()==="pt"?".":",");
  root.querySelectorAll("[data-feature-fill]").forEach(node=>{node.textContent=t(node.dataset.featureFill,{count})})}
/** The five screens. Each returns its markup and, once in the page, the nodes its frames move. */
function landingFeatureScreens(){
  const X=LANDING_FEATURES.ex,ex=id=>host.libraryById().get(X[id]),name=id=>landingExerciseName(X[id]);
  const thumb=(id,size="md")=>{const e=ex(id);return e?exerciseThumb(e,{size}):emptyThumb({size})};
  const lang=landingLang(),locale=lang==="pt"?"pt-BR":"en-US",n=landingNum;
  const list=items=>{try{return new Intl.ListFormat(locale,{style:"long",type:"conjunction"}).format(items)}catch{return items.join(", ")}};
  const date=(iso,opts)=>{try{return new Intl.DateTimeFormat(locale,{timeZone:"UTC",...opts}).format(new Date(`${iso}T12:00:00Z`))}catch{return iso}};
  const tap=landingTouchHtml();
  const lay=(a,b,cls="")=>`<span class="firstrun-fx__lay${cls}"><span class="firstrun-fx__a">${a}</span><span class="firstrun-fx__b">${b}</span></span>`;
  const muscles=keys=>keys.map(key=>muscleLabel(key)).join(" · ");
  /* 1 · Progress: the Summary as it opens, its block card and its strength rows. A session lands on the first lift:
     its line reaches a new point and the block card counts it. */
  const F=LANDING_FEATURES,P=F.progress,kgs=v=>`${n(v)} ${LANDING_UNIT}`,plus=v=>`+${kgs(v)}`;
  const big=(key,a,b,vars={})=>esc(t(key,{...vars,n:"\u0000"})).replace("\u0000",`<b class="phero__n is-up">${lay(esc(n(a)),esc(n(b)))}</b>`);
  const stat=(a,b,of,key)=>`<div class="phero__stat"><b class="phero__val">${a===b?esc(n(a)):lay(esc(n(a)),esc(n(b)))}${of?`<i class="phero__of">/${esc(n(of))}</i>`:""}</b>`+
    `<span class="phero__cap">${esc(t(key))}</span></div>`;
  const liftRow=([id,values],k)=>{
    const first=values[0],last=values.at(-1),grows=!k,was=grows?values.slice(0,-1):values,prev=was.at(-1);
    const since=c=>t("stats.row.since",{load:kgs(first),n:c});
    return `<div class="liftrow"><span class="liftrow__body"><span class="liftrow__l1"><b class="liftrow__name">${esc(name(id))}</b>`+
      `<span class="liftrow__fig"><span class="liftrow__val">${grows?lay(esc(n(prev)),esc(n(last))):esc(n(last))}</span> <span class="liftrow__unit">${esc(LANDING_UNIT)}</span></span></span>`+
      liftLineHtml(values)+
      `<span class="liftrow__l2"><span class="liftrow__since">${grows?lay(esc(since(was.length)),esc(since(values.length))):esc(since(values.length))}</span>`+
      `<span class="liftrow__delta is-up">${grows?lay(esc(plus(prev-first)),esc(plus(last-first))):esc(plus(last-first))}</span></span></span>`+
      `<span class="chevron" aria-hidden="true"></span></div>`};
  const s1=`<div class="firstrun-fx firstrun-fx--progress"><p class="firstrun-fx__ptitle">${esc(t("nav.stats"))}</p>`+
    `<div class="sumcard phero"><p class="phero__eyebrow">${esc(t("stats.hero.eyebrow"))}</p>`+
      `<p class="phero__headline">${big("stats.hero.up",P.up-1,P.up,{total:P.lifts})}</p>`+
      `<div class="phero__stats">${stat(P.records-1,P.records,0,"stats.hero.records")}${stat(P.sessions-1,P.sessions,P.planned,"stats.hero.sessions")}`+
        `${stat(P.week-1,P.week,P.perWeek,"stats.hero.this_week")}</div>`+
      `<div class="phero__week"><span class="phero__weeklabel">${esc(t("review.week_of",{n:P.block[0],total:P.block[1]}))}</span><span class="phero__track" aria-hidden="true">`+
        Array.from({length:P.block[1]},(_,k)=>`<i class="phero__seg${k<P.block[0]-1?" is-done":k===P.block[0]-1?" is-current":""}"></i>`).join("")+`</span></div>`+
      `<div class="phero__review"><span class="phero__reviewtext"><b>${esc(t("stats.hero.review_last"))}</b>`+
        `<span>${esc(t("stats.hero.last_week",{done:P.perWeek,planned:P.perWeek}))}</span></span><span class="chevron" aria-hidden="true"></span></div></div>`+
    `<div class="sumhead"><p class="sumhead__title">${esc(t("stats.overview.strength"))}</p>`+
      `<span class="quiet-pill sumhead__link">${esc(t("stats.overview.see_strength"))}</span></div>`+
    `<div class="sumcard firstrun-fx__lifts">${P.shown.map(liftRow).join("")}</div>${tap}</div>`;
  /* 2 · Replace an exercise */
  const sets=(s,a,b)=>`${n(s)} × ${n(a)}–${n(b)}`;
  const card=(id,sub,cls="")=>`<div class="firstrun-fx__card${cls}">${thumb(id)}<span class="firstrun-fx__cardtext"><b>${esc(name(id))}</b><span>${esc(sub)}</span></span>`+
    `<span class="icon-mask icon-mask--chev-right firstrun-fx__cardchev" aria-hidden="true"></span></div>`;
  const s2=`<div class="firstrun-fx firstrun-fx--editor">`+
    // The editor as it opens from Program (Plan 074): its bar, the day, and an exercise that opens its own sheet, where
    // Swap exercise leads to the picker.
    `<p class="firstrun-fx__ebar"><span>${esc(t("dialog.cancel"))}</span><b>${esc(t("program.editor.title"))}</b><span>${esc(t("dialog.done"))}</span></p>`+
    `<p class="firstrun-fx__title">${esc(t("program.day.strength_4_d2"))}</p>`+
    `<p class="firstrun-fx__meta">${esc(t("program.day.count",{n:n(4),sets:t("entry.catalogue.sets_exact",{n:12})}))}</p>`+
    `<div class="firstrun-fx__swap">${card("bench",sets(3,6,8)," firstrun-fx__swapa")}${card("dbBench",sets(3,6,8)," firstrun-fx__swapb")}<span class="firstrun-fx__flash"></span></div>`+
    `<div class="firstrun-fx__below">${card("row",sets(3,8,10))}${card("ohp",sets(3,6,8))}${card("push",sets(3,12,15))}</div>`+
    `<div class="firstrun-fx__scrim"></div>`+
    `<div class="firstrun-fx__sheet firstrun-fx__acts"><span class="firstrun-fx__grab"></span>`+
      `<p class="firstrun-fx__sheettitle">${lay(esc(name("bench")),esc(name("dbBench")))}</p><span class="firstrun-fx__x" aria-hidden="true"></span>`+
      `<p class="firstrun-fx__navrow firstrun-fx__rep"><span>${esc(t("entry.review.sheet.swap"))}</span><span class="icon-mask icon-mask--chev-right" aria-hidden="true"></span></p></div>`+
    `<div class="firstrun-fx__sheet firstrun-fx__picker"><span class="firstrun-fx__grab"></span>`+
      `<p class="firstrun-fx__sheettitle">${esc(t("entry.review.sheet.swap"))}</p>`+
      `<div class="pick__search firstrun-fx__search"><span class="firstrun-fx__ring"></span><span class="firstrun-fx__ph">${esc(t("picker.search_placeholder"))}</span>`+
        `<span class="firstrun-fx__typed"><span class="firstrun-fx__q"></span><span class="firstrun-fx__caret"></span></span></div>`+
      `<div class="firstrun-fx__results">`+["dbBench","nDb","pDb","sDb"].map(id=>`<div class="firstrun-fx__res">${thumb(id,"sm")}<span class="firstrun-fx__cardtext"><b>${esc(name(id))}</b><span>${esc(muscles(["Chest","Triceps"]))}</span></span><span class="firstrun-fx__hl"></span></div>`).join("")+
    `</div></div>${tap}</div>`;
  /* 3 · Library search */
  const chip=(label,active,cls="")=>`<span class="firstrun-fx__chipw${cls}"><span class="pchip${active?" is-active":""}">${esc(label)}</span>`+
    `<span class="pchip${active?"":" is-active"} firstrun-fx__chipx">${esc(label)}</span></span>`;
  const libRow=([id,mus,eq])=>`<div class="librow"><span class="librow__preview">${thumb(id)}</span><div class="librow__text">`+
    `<p class="librow__name">${esc(name(id))}</p><p class="librow__meta">${esc([muscles(mus),t("picker.equipment."+eq)].join(" · "))}</p></div>`+
    `<span class="librow__check"></span></div>`;
  const s3=`<div class="firstrun-fx firstrun-fx--library">`+
    `<div class="exview-head"><span class="back-link"><span class="chevron"></span>${esc(t("library.back"))}</span><p class="exview-head__title">${esc(t("library.title"))}</p>`+
      `<div class="exview-head__right"><span class="link-accent">${esc(t("dialog.close"))}</span></div></div>`+
    `<div class="libstep"><p class="libstep__lab">${esc(t("library.step",{n:1,total:2}))}</p><span class="libstep__bar"></span><span class="libstep__bar"></span></div>`+
    `<div class="pick__search firstrun-fx__search"><span class="firstrun-fx__ring"></span><span class="firstrun-fx__ph">${esc(t("library.search_placeholder"))}</span>`+
      `<span class="firstrun-fx__typed"><span class="firstrun-fx__q"></span><span class="firstrun-fx__caret"></span></span></div>`+
    `<div class="picktabs firstrun-fx__tabs">${["search","browse","yours"].map(k=>`<span class="picktab">${esc(t("picker.tab."+k))}</span>`).join("")}<span class="firstrun-fx__ul"></span></div>`+
    `<div class="pick__filters pick__filters--row firstrun-fx__chips">${chip(t("picker.filter_all"),true," firstrun-fx__all")}`+
      ["chest","back","shoulders","arms"].map(k=>chip(t("picker.group."+k),false)).join("")+`</div>`+
    `<div class="pick__filters pick__filters--row firstrun-fx__chips">`+
      ["barbell","dumbbell","machine","cable","smith"].map(k=>chip(t("picker.equipment."+k),false,k==="dumbbell"?" firstrun-fx__pick":"")).join("")+`</div>`+
    `<div class="firstrun-fx__lists">`+
      `<div class="firstrun-fx__list firstrun-fx__g0">${F.browse.map(libRow).join("")}</div>`+
      `<div class="firstrun-fx__list firstrun-fx__g1">${(lang==="pt"?F.pressPt:F.press).map(libRow).join("")}</div>`+
      `<div class="firstrun-fx__list firstrun-fx__g2">${(lang==="pt"?F.dumbbellPt:F.dumbbell).map(libRow).join("")}</div></div>${tap}</div>`;
  /* 4 · Share a setup link; paste a program */
  const link="https://taurifer.com/#setup=v4.H4sIAAAAAAAAA9WdXW_bNhSG_4rKfQoW2KxSRGVdv1x9re7LcPsq1YSWRrQ5TE6HAQBaMmUj-mbByRfPq-1FI_iYnw-ifNkVCyLanou5GsxElJ34FaLyKFRWKpMiDerM1i5FVp4V0ZizIjPRKX16liHoU124AqfQvQIPyc6q58zFVJ8JWSQ";
  const message=String(t("landing.ways.paste.message")).split("\n"),typedNames=message.slice(1).map(row=>row.replace(/\s+\d+x[\d-]+\s*$/,""));
  const matches=[["bench",1],["incDb",0],["fly",1],["barPush",1]];
  const s4=`<div class="firstrun-fx firstrun-fx--share">`+
    `<div class="firstrun-fx__pa">`+
      [["push",sets(2,12,15)],["row",sets(2,8,10)],["ohp",sets(2,6,8)]].map(([id,s])=>`<p class="firstrun-fx__prow"><b>${esc(name(id))}</b><span>${esc(s)}</span></p>`).join("")+
      `<p class="firstrun-fx__prow firstrun-fx__prow--head"><b>${esc(t("program.volume_audit.title"))}</b></p>`+
      `<p class="firstrun-fx__prow"><b>${esc(t("program.effective_sets",{n:83}))}</b><span>${esc(t("program.see_audit"))} ›</span></p>`+
      `<p class="firstrun-fx__prow"><b>${esc(t("program.export_text"))}<small>${esc(t("program.export_text.sub"))}</small></b><span>›</span></p>`+
      `<p class="firstrun-fx__prow firstrun-fx__srow"><b>${esc(t("program.share_setup"))}<small>${esc(t("program.share_setup_sub"))}</small></b><span>›</span></p>`+
      `<div class="firstrun-fx__scrim"></div>`+
      `<div class="firstrun-fx__sheet firstrun-fx__share"><span class="firstrun-fx__grab"></span>`+
        `<p class="firstrun-fx__sheettitle">${esc(t("program.share_setup_title"))}</p><p class="firstrun-fx__body">${esc(t("program.share_setup_body"))}</p>`+
        `<p class="firstrun-fx__link">${lay(esc(t("program.share_setup_building")),esc(link))}</p>`+
        `<p class="firstrun-fx__btns"><span class="firstrun-fx__pill firstrun-fx__copy">${esc(t("program.share_setup_copy"))}</span>`+
          `<span class="firstrun-fx__pill firstrun-fx__pill--fill">${esc(t("program.share_setup_share"))}</span></p></div>`+
      `<p class="firstrun-fx__toast">${esc(t("toast.setup_link_copied"))}</p></div>`+
    // A messaging app's conversation, in its familiar light look (no name or mark of any app): the coach's message
    // arrives as an incoming bubble, a long press opens the message menu, Copy takes it into Taurifer's import.
    `<div class="firstrun-fx__chat">`+
      `<div class="firstrun-fx__wahead"><span class="firstrun-fx__waback">‹</span><span class="firstrun-fx__waavatar">${esc((String(t("landing.features.chat.name")).trim().split(/\s+/).pop()||"R").charAt(0))}</span>`+
        `<span class="firstrun-fx__waname"><b>${esc(t("landing.features.chat.name"))}</b><small>${esc(t("landing.features.chat.online"))}</small></span>`+
        `<span class="firstrun-fx__waicon firstrun-fx__waicon--video"></span><span class="firstrun-fx__waicon firstrun-fx__waicon--call"></span></div>`+
      `<span class="firstrun-fx__waday">${esc(t("nav.log"))}</span>`+
      `<div class="firstrun-fx__wacompose"><span class="firstrun-fx__waplus">+</span><span class="firstrun-fx__wafield"></span>`+
        `<span class="firstrun-fx__waicon firstrun-fx__waicon--camera"></span><span class="firstrun-fx__waicon firstrun-fx__waicon--mic"></span></div>`+
      `<div class="firstrun-fx__wadim"></div>`+
      `<div class="firstrun-fx__bubble"><span class="firstrun-fx__btext">${message.map(row=>esc(row)).join("<br>")}</span>`+
        `<span class="firstrun-fx__btime">${esc(t("landing.ways.paste.time"))}</span></div>`+
      `<div class="firstrun-fx__wamenu">${[["reply","reply"],["forward","forward"],["copy","copy"]].map(([key,icon])=>
        `<span class="firstrun-fx__waitem firstrun-fx__waitem--${icon}"><span class="firstrun-fx__wahl"></span>${esc(t("landing.features.chat."+key))}<i class="firstrun-fx__waglyph firstrun-fx__waglyph--${icon}"></i></span>`).join("")}</div>`+
    `</div>`+
    `<div class="firstrun-fx__pb">`+
      `<p class="firstrun-fx__title firstrun-fx__hd">${esc(t("import.heading"))}</p>`+
      `<p class="impcounts firstrun-fx__counts firstrun-fx__fg"><span class="impcount"><b>${n(3)}</b>${esc(t("import.count_linked"))}</span>`+
        `<span class="impcount"><b>${n(1)}</b>${esc(t("import.count_review"))}</span><span class="impcount"><b>${n(0)}</b>${esc(t("import.count_custom"))}</span></p>`+
      typedNames.map((typed,i)=>`<p class="firstrun-fx__pline firstrun-fx__ln" style="top:${220+i*74}px">${esc(typed)}</p>`).join("")+
      matches.map(([id,ok],i)=>`<p class="firstrun-fx__match" style="top:${244+i*74}px"><span class="firstrun-fx__arrow">→</span>`+
        `<span class="firstrun-fx__mark${ok?"":" is-likely"}"></span><span><b>${esc(name(id))}</b><small>${esc(t(ok?"import.status.exact":"import.status.probable"))}</small></span></p>`).join("")+
    `</div>${tap}</div>`;
  /* 5 · The gym floor */
  const nav=[["nav.log","log"],["nav.stats","stats"],["nav.history","history"],["nav.program","program"]];
  const monthName=m=>{const s=t("month."+m);return s?s.charAt(0).toUpperCase()+s.slice(1):s};
  // History's own list (#794): each week's sessions in one inset group, a row saying what the session was and never
  // how much it weighed, its records marked as History marks them.
  const histRow=([iso,day,mus,setCount,prs])=>{const d=new Date(`${iso}T12:00:00Z`);
    return`<div class="firstrun-fx__hrow"><span class="firstrun-fx__hd1"><small>${esc(t("weekday."+d.getUTCDay()))}</small><b>${esc(n(d.getUTCDate()))}</b></span>`+
      `<span class="firstrun-fx__hd2"><b>${esc(t("program.day."+day))}</b><small>${esc(list(mus.map(muscleLabel)))}</small>`+
      `<span class="firstrun-fx__hd3"><span>${esc(setCount===1?t("history.sets.one",{n:1}):t("entry.catalogue.sets_exact",{n:setCount}))}</span>`+
      (prs?`<span class="verdictmark verdictmark--record"><span class="verdictmark__glyph" aria-hidden="true"></span>${esc(prs===1?t("history.prs",{n:1}):t("history.prs_many",{n:prs}))}</span>`:"")+
      `</span></span><span class="chevron firstrun-fx__hchev" aria-hidden="true"></span></div>`};
  const H=F.history,screen5=big=>`<div class="firstrun-fx__hist${big?" firstrun-fx__hist--big":""}">`+
    `<div class="firstrun-fx__hclip"><div class="firstrun-fx__hlist">`+
      `<p class="firstrun-fx__htools"><span class="icon-mask icon-mask--search" aria-hidden="true"></span><span class="icon-mask icon-mask--cal" aria-hidden="true"></span></p>`+
      `<p class="firstrun-fx__htitle">${esc(t("history.title"))}</p>`+
      `<p class="firstrun-fx__hmonth"><b>${esc(t("history.month_title",{month:monthName(9),year:2026}))}</b>`+
        `<span>${esc(t("history.month_summary",{sessions:t("count.sessions",{n:12}),sets:t("count.sets",{n:168})}))}</span></p>`+
      `<p class="firstrun-fx__hweek">${esc(t("history.week",{n:3,done:4,planned:4}))}</p><div class="firstrun-fx__hgroup">${H.slice(0,4).map(histRow).join("")}</div>`+
      `<p class="firstrun-fx__hweek">${esc(t("history.week",{n:2,done:4,planned:4}))}</p><div class="firstrun-fx__hgroup">${H.slice(4).map(histRow).join("")}</div></div></div>`+
    `<span class="firstrun-fx__band"></span>`+
    `<div class="minibar is-rest firstrun-fx__mini"><span class="minibar__line" aria-hidden="true"><span class="minibar__fill firstrun-fx__minifill"></span></span>`+
      `<span class="minibar__text"><span class="minibar__title"><span class="minibar__rest">${esc(t("rest.inline.label"))} <span class="minibar__clock firstrun-fx__clock"></span></span></span>`+
      `<span class="minibar__sub">${esc(t("minibar.next",{n:2,exercise:name("highRow")}))}</span></span>`+
      `<span class="minibar__actions"><span class="minibar__chip">${esc(t("rest.sheet.plus"))}</span><span class="minibar__go">${esc(t("minibar.resume"))}</span></span></div>`+
    `<div class="firstrun-fx__dock">${nav.map(([key,icon],i)=>`<span class="${i===2?"is-on":""}"><span class="nav__icon" data-i="${icon}"></span>${esc(t(key))}</span>`).join("")}</div></div>`;
  // A quiet Home Screen: neutral silhouettes around the real Taurifer icon, centred.
  // An iOS Home Screen at 390 pt: four columns of 60 pt squircles on a 92 pt pitch, labels under them, page dots and a
  // dock. The placeholders are soft fills with the app's own glyphs; Taurifer is its real icon, in the grid.
  const HOME=LANDING_FEATURE_HOME;
  const slot=(c,r)=>({x:27+c*92,y:68+r*98});
  const appIcon=([key,glyph,tone],at,label=true)=>`<span class="firstrun-fx__icon firstrun-fx__icon--${tone}" style="left:${at.x}px;top:${at.y}px">`+
    (glyph.startsWith("fx-")?`<span class="firstrun-fx__glyph firstrun-fx__glyph--${glyph.slice(3)}" aria-hidden="true"></span></span>`
      :`<span class="icon-mask icon-mask--${glyph} firstrun-fx__glyph" aria-hidden="true"></span></span>`)+
    (label?`<span class="firstrun-fx__ilbl" style="left:${at.x-16}px;top:${at.y+66}px">${esc(t("landing.features.home."+key))}</span>`:"");
  const grid=HOME.grid.map((app,k)=>{const at=slot(k%4,Math.floor(k/4));return app?appIcon(app,at):
    `<span class="firstrun-fx__icon firstrun-fx__icon--app" style="left:${at.x}px;top:${at.y}px"><img src="icons/icon-192.png" alt="" width="60" height="60" decoding="async"></span>`+
    `<span class="firstrun-fx__ilbl" style="left:${at.x-16}px;top:${at.y+66}px">Taurifer</span>`}).join("");
  const s5=`<div class="firstrun-fx firstrun-fx--gym">`+
    `<div class="firstrun-fx__home"><div class="firstrun-fx__sbar firstrun-fx__sbar--light"><span class="firstrun-fx__time">9:41</span><span class="firstrun-fx__sig"></span><span class="firstrun-fx__bat"></span></div>${grid}<span class="firstrun-fx__dots"><i class="is-on"></i><i></i><i></i></span>`+
      `<span class="firstrun-fx__hdock">${HOME.dock.map((app,c)=>appIcon(app,{x:15+c*92,y:16},false)).join("")}</span></div>`+
    `<div class="firstrun-fx__app">${screen5(false)}${screen5(true)}</div>`+
    `<div class="firstrun-fx__sbar"><span class="firstrun-fx__time">9:41</span><span class="firstrun-fx__sig"></span><span class="firstrun-fx__air"></span><span class="firstrun-fx__bat"></span></div>`+
    `${tap}</div>`;
  return[s1,s2,s3,s4,s5]}
/** Where a node's centre is in its screen's own 390-wide coordinates. */
function landingFeatureCentre(root,node){
  let x=0,y=0,el=node;
  while(el&&el!==root){x+=el.offsetLeft;y+=el.offsetTop;el=el.offsetParent}
  return{x:x+node.offsetWidth/2,y:y+node.offsetHeight/2}}
function renderLandingFeatures(){
  const root=$("#firstRun"),section=root?.querySelector("[data-landing-section=\"features\"]");if(!section)return;
  landingFeatureCopy(section);
  const hosts=[...section.querySelectorAll("[data-feature-screen]")];if(hosts.length!==5)return;
  const html=landingFeatureScreens();
  hosts.forEach((host,i)=>{host.innerHTML=html[i];host.style.height=`${LANDING_FEATURES.scenes[i].h}px`});
  const q=(i,sel)=>hosts[i].querySelector(sel),qa=(i,sel)=>[...hosts[i].querySelectorAll(sel)];
  const lang=landingLang();
  landingFeatures={hosts,laid:false,last:new WeakMap(),painted:null,views:[],zoom:[],scenes:[
    {root:q(0,".firstrun-fx"),lines:qa(0,".liftline"),pts:qa(0,".liftline").map(line=>[...line.querySelectorAll(".liftline__pt")]),
      lays:qa(0,".firstrun-fx__lay"),tap:q(0,".landing-touch")},
    {root:q(1,".firstrun-fx"),swap:q(1,".firstrun-fx__swap"),a:q(1,".firstrun-fx__swapa"),b:q(1,".firstrun-fx__swapb"),flash:q(1,".firstrun-fx__flash"),
      acts:q(1,".firstrun-fx__acts"),named:q(1,".firstrun-fx__acts .firstrun-fx__lay"),rep:q(1,".firstrun-fx__rep"),below:q(1,".firstrun-fx__below"),scrim:q(1,".firstrun-fx__scrim"),sheet:q(1,".firstrun-fx__picker"),
      ring:q(1,".firstrun-fx__ring"),ph:q(1,".firstrun-fx__ph"),typed:q(1,".firstrun-fx__q"),caret:q(1,".firstrun-fx__caret"),res:qa(1,".firstrun-fx__res"),
      hl:q(1,".firstrun-fx__hl"),tap:q(1,".landing-touch"),query:lang==="pt"?"supino com halt":"dumbbell bench"},
    {root:q(2,".firstrun-fx"),ring:q(2,".firstrun-fx__ring"),ph:q(2,".firstrun-fx__ph"),typed:q(2,".firstrun-fx__q"),caret:q(2,".firstrun-fx__caret"),
      search:q(2,".firstrun-fx__search"),ul:q(2,".firstrun-fx__ul"),all:q(2,".firstrun-fx__all .firstrun-fx__chipx"),allWas:q(2,".firstrun-fx__all > .pchip:first-child"),
      pick:q(2,".firstrun-fx__pick"),pickOn:q(2,".firstrun-fx__pick .firstrun-fx__chipx"),g0:qa(2,".firstrun-fx__g0 .librow"),
      g1:qa(2,".firstrun-fx__g1 .librow"),g2:qa(2,".firstrun-fx__g2 .librow"),tap:q(2,".landing-touch"),query:lang==="pt"?"supino":"press"},
    {root:q(3,".firstrun-fx"),pa:q(3,".firstrun-fx__pa"),pb:q(3,".firstrun-fx__pb"),scrim:q(3,".firstrun-fx__scrim"),sheet:q(3,".firstrun-fx__share"),
      link:qa(3,".firstrun-fx__link .firstrun-fx__lay > span"),copy:q(3,".firstrun-fx__copy"),toast:q(3,".firstrun-fx__toast"),srow:q(3,".firstrun-fx__srow"),
      chat:q(3,".firstrun-fx__chat"),bubble:q(3,".firstrun-fx__bubble"),dim:q(3,".firstrun-fx__wadim"),menu:q(3,".firstrun-fx__wamenu"),
      copyItem:q(3,".firstrun-fx__waitem--copy"),copyHl:q(3,".firstrun-fx__waitem--copy .firstrun-fx__wahl"),
      lines:qa(3,".firstrun-fx__ln"),matches:qa(3,".firstrun-fx__match"),
      hd:qa(3,".firstrun-fx__hd"),fg:qa(3,".firstrun-fx__fg"),tap:q(3,".landing-touch")},
    {root:q(4,".firstrun-fx"),home:q(4,".firstrun-fx__home"),app:q(4,".firstrun-fx__app"),norm:q(4,".firstrun-fx__hist:not(.firstrun-fx__hist--big)"),
      big:q(4,".firstrun-fx__hist--big"),list:q(4,".firstrun-fx__hist:not(.firstrun-fx__hist--big) .firstrun-fx__hlist"),clocks:qa(4,".firstrun-fx__clock"),
      sig:q(4,".firstrun-fx > .firstrun-fx__sbar .firstrun-fx__sig"),backdrop:hosts[4].parentElement.querySelector(".firstrun-feat__backdrop"),air:q(4,".firstrun-fx__air"),sbar:q(4,".firstrun-fx > .firstrun-fx__sbar"),icon:q(4,".firstrun-fx__icon--app"),tap:q(4,".landing-touch")}]};
  landingController?.refreshFeatures?.()}
/** Measure what the frames need from layout: where each finger lands and how far the chips slide. */
function layoutLandingFeatures(f){
  const [s1,s2,s3,s4,s5]=f.scenes;
  if(!s2.root.offsetWidth)return false;
  const c=node=>landingFeatureCentre(s2.root,node);
  const card=c(s2.swap),rep=c(s2.rep),r0=c(s2.res[0]);
  s2.taps=[{t0:.75,x:card.x-40,y:card.y},{t0:1.85,x:rep.x,y:rep.y},{t0:4.2,x:r0.x-60,y:r0.y}];
  // the sheet is measured where it rests, not where the frame has it
  const sheetTop=s2.sheet.offsetTop;s2.taps[2].y=sheetTop+s2.res[0].offsetTop+s2.res[0].offsetHeight/2;
  const field=landingFeatureCentre(s3.root,s3.search),pick=landingFeatureCentre(s3.root,s3.pick);
  s3.scroll=Math.max(0,pick.x+s3.pick.offsetWidth/2-(s3.root.offsetWidth-24));
  s3.taps=[{t0:.5,x:field.x-40,y:field.y},{t0:3.75,x:pick.x-s3.scroll,y:pick.y}];
  const srow=landingFeatureCentre(s4.root,s4.srow),copy=landingFeatureCentre(s4.root,s4.copy);
  // a conversation scrolled to its latest message: the bubble sits over the composer, its date chip above it, and the
  // message menu opens above the bubble, where the screen has room
  const composer=s4.root.querySelector(".firstrun-fx__wacompose"),day=s4.root.querySelector(".firstrun-fx__waday");
  s4.bubble.style.top=`${composer.offsetTop-s4.bubble.offsetHeight-22}px`;
  day.style.top=`${s4.bubble.offsetTop-40}px`;
  s4.menu.style.top=`${s4.bubble.offsetTop-s4.menu.offsetHeight-12}px`;
  const bubble=landingFeatureCentre(s4.root,s4.bubble),copyItem=landingFeatureCentre(s4.root,s4.copyItem);
  s4.taps=[{t0:.55,x:srow.x-40,y:srow.y},{t0:2.15,x:copy.x,y:s4.sheet.offsetTop+s4.copy.offsetTop+s4.copy.offsetHeight/2},
    {t0:4.55,up:5.25,x:bubble.x-30,y:bubble.y},{t0:5.9,x:copyItem.x-40,y:copyItem.y}];
  s4.toastW=s4.toast.offsetWidth;
  const icon=landingFeatureCentre(s5.root,s5.icon);
  s5.icon0={x:icon.x,y:icon.y,size:s5.icon.offsetWidth||62};
  s5.taps=[{t0:.6,x:icon.x,y:icon.y}];
  s1.taps=[];
  f.last=new WeakMap();f.laid=true;
  snapLandingFeatureShots(f);
  return true}
/** Every text line and control box a feature screen shows (opacity above nothing, not covered by a sheet, the mini bar,
 *  the dock or a screen that slid over it), as [top, bottom] in its own px. */
function landingFeatureBoxes(host){
  const was=host.style.transform;host.style.transform="none";
  // A window that is not the current tab is drawn a little scaled (the tab change's cross-fade), so its px are divided
  // back into the screen's own.
  const box=host.getBoundingClientRect(),origin=box.top,scale=box.height/host.offsetHeight||1,boxes=[];
  const shown=el=>{for(let node=el;node&&node!==host;node=node.parentElement)if(+getComputedStyle(node).opacity<.05)return false;return true};
  const covers=[...host.querySelectorAll(".firstrun-fx__sheet,.minibar,.firstrun-fx__dock,.firstrun-fx__chat,.firstrun-fx__pb")].filter(shown)
    .map(el=>({el,r:el.getBoundingClientRect()})).filter(c=>c.r.height>1);
  const add=(el,r)=>{
    if(r.height<=1)return;
    if(covers.some(c=>!c.el.contains(el)&&r.top>=c.r.top-1&&r.bottom<=c.r.bottom+1))return;
    // the screen clips what lies past its own height, and History's list clips what scrolls past its own, so only the
    // part inside both can be cut by a frame edge
    const clip=el.closest(".firstrun-fx__hclip")?.getBoundingClientRect();
    const top=Math.max(0,r.top-origin,clip?clip.top-origin:0)/scale,bottom=Math.min(host.offsetHeight*scale,r.bottom-origin,clip?clip.bottom-origin:Infinity)/scale;
    if(bottom-top>1)boxes.push([top,bottom])};
  const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
    const text=walker.currentNode;if(!text.nodeValue.trim()||!shown(text.parentElement))continue;
    const range=document.createRange();range.selectNodeContents(text);
    for(const r of range.getClientRects())add(text.parentElement,r)}
  for(const el of host.querySelectorAll(".pchip,.picktab,.firstrun-fx__pill,.firstrun-fx__search,.liftline,.librow__check,.firstrun-fx__card,.firstrun-fx__res,.minibar,.firstrun-fx__dock,.phero__track,.librow__preview"))
    if(shown(el))add(el,el.getBoundingClientRect());
  host.style.transform=was;
  return boxes}
/** The camera never cuts a line: every held shot is placed so that each text line and control the scene shows while it
 *  holds ends at least 8 view px before a frame edge or starts 8 px after it (the screen's own top and bottom are not
 *  edges). Two freedoms, the least of each: a shot moves up to 240 px, and the scene's window gives up to 96 px of its
 *  height (once, for all its shots). Measured per window size and language, at layout. */
function snapLandingFeatureShots(f){
  f.shots=[];
  LANDING_FEATURES.scenes.forEach((scene,i)=>{
    const view=f.views?.[i],host=f.hosts[i],screen={w:390,h:scene.h},base=scene.shots.map(shot=>({...shot}));
    f.shots[i]=base;
    if(!view||!host?.offsetWidth)return;
    const held=base.map((shot,k)=>{
      if(!k)return null;
      const rest=shot.at+(shot.move??LANDING_CAMERA_MOVE),end=k+1<base.length?base[k+1].at:scene.len,boxes=[];
      for(const at of [(rest+end)/2,end-.05])if(at>=rest){paintLandingFeature(i,at);boxes.push(...landingFeatureBoxes(host))}
      return boxes});
    const clear=(shot,boxes,v,dy)=>{
      const frame=landingCameraFrame({...shot,y:shot.y+dy},v,screen),top=-frame.y/frame.k,bottom=top+v.h/frame.k,gap=8/frame.k;
      const edges=[top>.5?top:null,bottom<screen.h-.5?bottom:null].filter(edge=>edge!=null);
      return boxes.every(([a,b])=>edges.every(edge=>b<=edge-gap||a>=edge+gap))};
    const place=v=>{
      const out=base.map(shot=>({...shot}));
      for(let k=1;k<out.length;k++){
        // a shot pinned to the top (the Progress summary, from its title) is placed as written
        if(out[k].pin==="top")continue;
        let found=false;
        // a shot that ends at the screen's bottom (the mini bar's beat) stays there: it may only move down
        const pinned=out[k].pin==="bottom";
        for(let d=0;d<=240&&!found;d+=2)for(const dy of d?(pinned?[d]:[d,-d]):[0])if(clear(out[k],held[k],v,dy)){out[k].y+=dy;found=true;break}
        if(!found)return null}
      return out};
    for(let trim=0;trim<=96;trim+=4){
      const v={w:view.w,h:view.h-trim},out=place(v);
      if(!out)continue;
      f.shots[i]=out;
      if(trim){f.views[i]=v;const win=host.parentElement;win.style.height=`${v.h}px`}
      return}})}
/** One frame of scene `i` at `u` seconds into it. */
function paintLandingFeature(i,u){
  const f=landingFeatures;if(!f)return;
  if(!f.laid&&!layoutLandingFeatures(f))return;
  const time=Number.isFinite(u)?Math.max(0,u):0;f.painted=[i,time];
  const seg=(a,b)=>Math.min(1,Math.max(0,(time-a)/(b-a))),out=x=>1-Math.pow(1-x,3);
  const inOut=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,spring=x=>x<=0?0:x>=1?1:1-Math.exp(-7*x)*Math.cos(9*x);
  const r=v=>String(Math.round((Number.isFinite(v)?v:0)*1000)/1000);
  const set=(el,prop,value)=>{if(!el)return;let was=f.last.get(el);if(!was)f.last.set(el,was={});if(was[prop]===value)return;was[prop]=value;el.style[prop]=value};
  const op=(el,v)=>set(el,"opacity",r(Math.min(1,Math.max(0,v))));
  const tf=(el,v)=>set(el,"transform",v);
  const text=(el,v)=>{if(el&&el.textContent!==v)el.textContent=v};
  const press=t0=>time>=t0-.08&&time<t0+.22?Math.sin(seg(t0-.08,t0+.22)*Math.PI):0;
  // The stage kit's touch: a disc that arrives before the press, presses in and leaves a widening ring.
  const finger=s=>{
    if(!s.tap)return;
    const taps=s.taps||[],touch=landingTouchAt(taps.map(p=>({at:p.t0,up:p.up})),time),p=taps[touch.i];
    paintLandingTouch(set,s.tap,touch,p?p.x:0,p?p.y:0,r)};
  const typing=(s,a,step,end)=>{
    const k=Math.round(seg(a,a+step*s.query.length)*s.query.length);
    text(s.typed,s.query.slice(0,k));op(s.ph,k?0:1);
    op(s.caret,time>a-.3&&time<end&&(k<s.query.length||Math.floor(time*2.4)%2===0)?1:0)};
  const s=f.scenes[i];finger(s);
  if(i===0){
    // Each line draws from its first session to its latest, its points arriving as the line reaches them; then the
    // bench press's new session extends its line, and its row and the block card take the new figures.
    const reveal=(line,share)=>{const w=line.offsetWidth-8;set(line,"clipPath",`inset(-8px ${r(Math.max(-8,(1-share)*w-6))}px -8px -8px)`)};
    s.lines.forEach((line,k)=>{
      const pts=s.pts[k],last=k?1:(pts.length-2)/(pts.length-1),draw=inOut(seg(.45+k*.2,1.65+k*.2));
      const extend=k?0:inOut(seg(2.1,2.5)),share=draw*last+extend*(1-last);
      reveal(line,share);
      pts.forEach((pt,j)=>{const at=j/(pts.length-1),v=share>=at-.001?1:0;op(pt,v);
        const from=k||j<pts.length-1?.45+k*.2+1.2*at/last:2.45;tf(pt,`scale(${r(spring(seg(from,from+.3)))})`)})});
    // a changing figure swaps, never overprints: the old value rolls up and out, then the new one rolls in (160 ms)
    // the block card's four figures come first in the screen, the bench press's row's three after them
    s.lays.forEach((node,k)=>{const at=k>=4?2.55+(k-4)*.06:3.75+k*.08,gone=seg(at,at+.08),come=out(seg(at+.08,at+.16));
      op(node.firstChild,1-gone);tf(node.firstChild,`translateY(${r(-6*gone)}px)`);
      op(node.lastChild,come);tf(node.lastChild,`translateY(${r(6*(1-come))}px)`)})}
  else if(i===1){
    // the exercise's sheet rises; Swap exercise raises the picker over it; the swap lands and the sheet goes down
    const open=out(seg(.85,1.25))*(1-inOut(seg(5,5.4)));
    tf(s.acts,`translateY(${r((1-open)*104)}%)`);
    tf(s.swap,`scale(${r(1-.015*press(.75))})`);tf(s.rep,`scale(${r(1-.02*press(1.85))})`);
    const up=out(seg(2.05,2.5))*(1-inOut(seg(4.45,4.85)));
    tf(s.sheet,`translateY(${r((1-up)*104)}%)`);op(s.scrim,Math.max(open,up)*.32);
    const named=seg(4.6,4.68),renamed=out(seg(4.68,4.76));
    op(s.named.firstChild,1-named);op(s.named.lastChild,renamed);
    op(s.ring,seg(2.45,2.6));typing(s,2.65,.055,4.2);
    s.res.forEach((row,k)=>{const v=out(seg(3.45+k*.08,3.8+k*.08));op(row,v);tf(row,`translateY(${r((1-v)*8)}px)`)});
    op(s.hl,seg(4.12,4.2)*(1-seg(4.5,4.7)));
    const sw=out(seg(4.6,4.9));op(s.a,1-sw);op(s.b,sw);
    op(s.flash,time<4.7?0:seg(4.7,4.85)*(1-seg(5.3,5.9)))}
  else if(i===2){
    op(s.ring,seg(.55,.7));
    tf(s.ul,`translateX(${r((1-out(seg(.7,1)))*100)}%)`);
    typing(s,.85,.16,99);
    const gone=seg(.95,1.2);s.g0.forEach(row=>op(row,1-gone));
    const out1=seg(3.9,4.1);
    s.g1.forEach((row,k)=>{const v=out(seg(1.45+k*.1,1.8+k*.1));op(row,v*(1-out1));tf(row,`translateY(${r((1-v)*10)}px)`)});
    tf(s.pick.parentElement,`translateX(${r(-s.scroll*inOut(seg(2.9,3.35)))}px)`);
    const sel=seg(3.75,3.85);op(s.pickOn,sel);op(s.all,sel);op(s.allWas,1-sel);
    tf(s.pick,`scale(${r(1-.05*press(3.75))})`);
    s.g2.forEach((row,k)=>{const v=out(seg(4.1+k*.09,4.45+k*.09));op(row,v);tf(row,`translateY(${r((1-v)*10)}px)`)})}
  else if(i===3){
    const up=out(seg(.75,1.2));tf(s.sheet,`translateY(${r((1-up)*104)}%)`);op(s.scrim,up*.32);
    const lk=out(seg(1.45,1.75));op(s.link[0],1-lk);op(s.link[1],lk);
    tf(s.copy,`scale(${r(1-.04*press(2.15))})`);
    const toast=out(seg(2.3,2.6))*(1-seg(3.25,3.5));
    op(s.toast,toast);tf(s.toast,`translateX(${r(-s.toastW/2)}px) translateY(${r((1-toast)*-14)}px)`);
    // share → the coach's conversation slides in over it, as switching apps does: one screen at a time, never two
    // overprinted, never an empty one
    const slide=inOut(seg(3.5,3.95));op(s.chat,slide>0?1:0);tf(s.chat,`translateX(${r((1-slide)*100)}%)`);op(s.pa,slide<1?1:0);
    // a long press: the bubble gives under the finger, then lifts over a dimmed chat with its menu under it
    const sink=out(seg(4.6,4.85))*(1-seg(4.95,5.15)),lift=out(seg(5,5.2))*(1-out(seg(6.05,6.25)));
    tf(s.bubble,`scale(${r(1-.03*sink+.02*lift)})`);
    op(s.dim,.32*lift);
    const menu=out(seg(5.05,5.3))*(1-seg(6.05,6.2));op(s.menu,menu);tf(s.menu,`scale(${r(.92+.08*menu)})`);
    tf(s.copyItem,`scale(${r(1-.03*press(5.9))})`);op(s.copyHl,seg(5.84,5.92)*(1-seg(6.05,6.15)));
    // Copy → Taurifer's import: the review's head, then each row rising into the place it keeps
    const into=inOut(seg(6.3,6.7));op(s.pb,into>0?1:0);tf(s.pb,`translateX(${r((1-into)*100)}%)`);if(into>=1)op(s.chat,0);
    s.hd.forEach(node=>op(node,1));
    s.fg.forEach(node=>op(node,out(seg(7.05,7.35))));
    const rowIn=k=>out(seg(6.6+k*.09,6.9+k*.09));
    s.lines.forEach((line,k)=>{const v=rowIn(k);op(line,v);tf(line,`translateY(${r((1-v)*8)}px)`)});
    s.matches.forEach((node,k)=>{const v=rowIn(k);op(node,v);tf(node,`translateY(${r((1-v)*8)}px)`)})}
  else{
    const p=out(seg(.72,1.3)),{x,y,size}=s.icon0,W=390,cy=350,k=size/W+(1-size/W)*p;
    tf(s.app,`translate(${r((x-W/2)*(1-p))}px,${r((y-cy)*(1-p))}px) scale(${r(k)})`);op(s.app,seg(.72,.9));
    // the Home Screen wears its own light status bar; the app's dark one arrives with the app
    op(s.sbar,seg(.85,1.1));
    tf(s.home,`scale(${r(1+.08*p)})`);op(s.home,1-seg(.9,1.3));op(s.backdrop,1-seg(.9,1.3));
    const air=seg(1.65,1.9);op(s.sig,1-air);op(s.air,air);
    // the rest counts down from the scene's own time, whole seconds
    const left=Math.max(0,Math.ceil(LANDING_FEATURES.rest-Math.max(0,time-1.2))),clock=fmtClock(left);
    s.clocks.forEach(node=>text(node,clock));
    // History scrolls while the camera moves to the mini bar, so the shot holds on a list at rest
    tf(s.list,`translateY(${r(-200*inOut(seg(2.65,3.25)))}px)`);
    const big=out(seg(4.75,5.15));op(s.norm,1-big);op(s.big,big)}
  // The camera: the region the beat happens in, framed in the scene's window.
  const view=f.views?.[i],scene=LANDING_FEATURES.scenes[i];
  if(view){
    const frame=landingCameraFrame(landingCameraAt(f.shots?.[i]||scene.shots,time),view,{w:390,h:scene.h});
    // whole pixels for the edges of a screen smaller than its window, so it meets the backdrop without a seam; a screen
    // that fills an axis keeps its exact place there, so an edge it shares with the window stays on it
    const whole=(v,span,len)=>span<len?Math.round(v):v;
    f.zoom[i]=frame.k;set(f.hosts[i],"transform",landingCameraTransform({...frame,x:whole(frame.x,390*frame.k,view.w),y:whole(frame.y,scene.h*frame.k,view.h)}))}}
/** Everything on the landing that is a number or is built from one. */
function renderLandingContent(){
  const results={};
  for(const [id,c] of Object.entries(LANDING_CASES)){const got=landingEvaluate(c);if(got)results[id]=got}
  renderLandingProof(results.add||null);
  renderLandingFeatures();
  renderLandingWays()}

/* The landing controller. One object per open landing: it plays the proof's phone
   while it is on screen and the page is visible (stills the chapters switch under
   reduced motion), keeps the persistent Build control in step with the hero action,
   and wires the two in-page controls. Everything it starts is recorded and removed
   by dispose(), which suspendFirstRun runs, so no listener, observer, timer or frame
   outlives the gate. */
let landingController=null;
function createLandingController(root){
  const reg={offs:[],obs:[],frames:new Set(),nodes:[]};
  const on=(target,type,fn,opts)=>{target.addEventListener(type,fn,opts);reg.offs.push(()=>target.removeEventListener(type,fn,opts))};
  const motionQuery=window.matchMedia?.("(prefers-reduced-motion: reduce)")||null;
  const reduced=()=>window.RepForgeMotion?.reducedMotion?.()??!!motionQuery?.matches;
  const ticks=new Set();
  let tickPending=false;
  const requestTick=()=>{
    if(tickPending)return;tickPending=true;
    const id=requestAnimationFrame(()=>{reg.frames.delete(id);tickPending=false;ticks.forEach(fn=>fn())});
    reg.frames.add(id)};
  /* ---- the proof's player ----
     A clock that runs only while the phone is on screen, the page is visible and motion is welcome; the chapters show
     where it is and jump it. Under reduced motion there is no clock: each chapter is a still and the chapters switch it. */
  const glass=root.querySelector(".firstrun-proof__device"),screen=root.querySelector("#firstRunDemo");
  const chapters=[...root.querySelectorAll("[data-landing-chapter]")];
  /* On a phone both selectors are a title line (their row lists are hidden there): the open
     step's name, a "1 of 5" count and previous/next buttons right above the picture; and, under the phone, the open
     caption copied from its row. Every
     control here presses the row's own button, so the player, the panel and the telemetry see one input. */
  [[root.querySelector(".firstrun-chapters"),".firstrun-chapter",".firstrun-chapter__title",".firstrun-chapter__text"],
   [root.querySelector(".firstrun-feat__tabs"),".firstrun-feat__tab",".firstrun-feat__title",null]].forEach(([list,item,titleSel,textSel])=>{
    if(!list||list.previousElementSibling?.classList.contains("firstrun-step-head"))return;
    const items=[...list.querySelectorAll(item)],press=k=>{const el=items[k];(el?.matches("button")?el:el?.querySelector("button"))?.click()};
    const head=document.createElement("div");head.className="firstrun-step-head";
    head.innerHTML=`<b class="firstrun-step-head__title" aria-hidden="true"></b><span class="firstrun-step-head__count" aria-hidden="true"></span>`+
      `<button type="button" class="firstrun-step-head__nav" data-step-nav="-1" aria-label="${esc(t("landing.steps.prev"))}"><span aria-hidden="true">\u2039</span></button>`+
      `<button type="button" class="firstrun-step-head__nav" data-step-nav="1" aria-label="${esc(t("landing.steps.next"))}"><span aria-hidden="true">\u203A</span></button>`;
    list.before(head);
    // The captions sit stacked in one cell, the open one shown, so the block is as tall as the longest and nothing
    // under it moves when the step changes.
    let cap=null;if(textSel){cap=document.createElement("p");cap.className="firstrun-step-cap";
      cap.innerHTML=items.map((el,k)=>`<span class="firstrun-step-cap__t" data-step-cap="${k}">${el.querySelector(textSel)?.innerHTML||""}</span>`).join("");list.after(cap)}
    const current=()=>Math.max(0,items.findIndex(el=>el.classList.contains("is-current")));
    // The manual arrows stop at the ends (the player's own loop still wraps).
    on(head,"click",e=>{const nav=e.target.closest("[data-step-nav]");if(!nav||nav.getAttribute("aria-disabled")==="true")return;
      const to=current()+Number(nav.dataset.stepNav);if(to>=0&&to<items.length)press(to)});
    const sync=()=>{
      const i=current();
      head.firstChild.textContent=items[i]?.querySelector(titleSel)?.textContent||"";
      head.children[1].textContent=t("landing.steps.count",{n:landingNum(i+1),total:landingNum(items.length)});
      head.querySelectorAll("[data-step-nav]").forEach(nav=>{const end=Number(nav.dataset.stepNav)<0?i===0:i===items.length-1;nav.setAttribute("aria-disabled",String(end))});
      if(cap)[...cap.children].forEach((node,k)=>{node.classList.toggle("is-current",k===i);
        if(k===i&&node.innerHTML!==(items[k]?.querySelector(textSel)?.innerHTML||""))node.innerHTML=items[k].querySelector(textSel).innerHTML})};
    const mo=new MutationObserver(sync);mo.observe(list,{subtree:true,attributes:true,attributeFilter:["class"],childList:true,characterData:true});reg.obs.push(mo);sync()});
  /* The clock is the demo's own: seconds summed from the frames' timestamps, each step clamped to 0–50ms and the
     first frame after a (re)start counted as 0, so it never reads another clock and never runs backwards. */
  const play={t:0,raf:0,last:null,seen:false,current:-1,held:false};
  const starts=LANDING_DEMO.chapters,chapterAt=landingChapterAt;
  const chapterEnd=i=>starts[i+1]??LANDING_DEMO.loop;
  function paintChapters(time){
    const at=chapterAt(time),still=reduced();
    const share=still?1:Math.min(1,Math.max(0,(landingLoopTime(time)-starts[at])/(chapterEnd(at)-starts[at])));
    if(at!==play.current){
      play.current=at;
      chapters.forEach((item,i)=>{
        item.classList.toggle("is-current",i===at);item.classList.toggle("is-done",i<at&&!still);
        const go=item.querySelector("[data-chapter]");if(i===at)go.setAttribute("aria-current","step");else go.removeAttribute("aria-current")})}
    chapters.forEach((item,i)=>item.style.setProperty("--chapter-progress",i===at?String(Math.round(share*1000)/1000):i<at&&!still?"1":"0"))}
  function paint(time){
    // The player's time stays inside one loop, so the screen and the chapters always read the same instant.
    play.t=landingLoopTime(time);
    paintLandingDemo(reduced()?LANDING_DEMO.stills[chapterAt(play.t)]:play.t);
    paintChapters(play.t)}
  function frame(stamp){
    reg.frames.delete(play.raf);
    const step=play.last==null||!Number.isFinite(stamp)?0:Math.min(.05,Math.max(0,(stamp-play.last)/1000));
    play.last=Number.isFinite(stamp)?stamp:null;
    paint(play.held?play.t:play.t+step);
    play.raf=requestAnimationFrame(frame);reg.frames.add(play.raf)}
  function syncPlay(){
    const run=play.seen&&!document.hidden&&!reduced();
    if(run&&!play.raf){play.last=null;play.raf=requestAnimationFrame(frame);reg.frames.add(play.raf)}
    if(!run&&play.raf){cancelAnimationFrame(play.raf);reg.frames.delete(play.raf);play.raf=0}}
  // The frame's size sets the camera's shots (layoutLandingDemo); the painter moves the phone inside it.
  function fit(){
    if(!glass||!screen||!glass.clientWidth)return;
    if(landingDemo){landingDemo.laid=false;paint(play.t)}}
  function mountPlayer(){
    if(!glass||!screen||!chapters.length)return;
    // Only a tap reports the chapter (owner, 2026-10-30); the player moving on by itself reports nothing.
    chapters.forEach((item,i)=>on(item.querySelector("[data-chapter]"),"click",()=>{
      play.current=-1;paint(starts[i]+(reduced()?0:.001));
      reportLandingAction("proof_chapter",{chapter:i+1})}));
    if(typeof ResizeObserver!=="undefined"){const ro=new ResizeObserver(fit);reg.obs.push(ro);ro.observe(glass)}
    if(typeof IntersectionObserver!=="undefined"){
      const io=new IntersectionObserver(entries=>{play.seen=entries[entries.length-1].isIntersecting;syncPlay()},{root,threshold:.25});
      reg.obs.push(io);io.observe(glass)}
    on(document,"visibilitychange",syncPlay);
    document.fonts?.ready?.then(()=>{if(landingController&&landingDemo){landingDemo.laid=false;paint(play.t)}});
    fit();paint(0)}
  function layout(){play.current=-1;paint(reduced()?starts[chapterAt(play.t)]:play.t);syncPlay();
    feat.current=-1;paintFeat(reduced()?landingFeatureStart(landingFeatureAt(feat.t).i):feat.t);syncFeat();requestTick()}
  /* ---- the feature tabs' player ----
     The proof's rules: a clock made of frame deltas only, running while the panel is on screen, the page is visible
     and motion is welcome; the tabs show where it is and jump it; under reduced motion each tab is a still. A tab tap
     reports nothing (the event list is frozen). */
  const featPanel=root.querySelector("#firstRunFeatPanel"),featTabs=[...root.querySelectorAll("[data-feature]")];
  const featRow=root.querySelector(".firstrun-feat__tabs"),featWins=[...root.querySelectorAll(".firstrun-feat__win")];
  const featTints=[...root.querySelectorAll(".firstrun-feat__tint")],featCaps=[...root.querySelectorAll(".firstrun-feat__cap")];
  const featNotes=[...root.querySelectorAll(".firstrun-feat__note")];
  const feat={t:0,raf:0,last:0,seen:false,current:-1,held:false};
  function paintFeatTabs(i,share){
    if(i!==feat.current){
      const first=feat.current<0;feat.current=i;
      featTabs.forEach((tab,k)=>{tab.setAttribute("aria-selected",String(k===i));tab.tabIndex=k===i?0:-1;tab.classList.toggle("is-current",k===i)});
      featWins.forEach((win,k)=>win.classList.toggle("is-current",k===i));
      featTints.forEach((tint,k)=>tint.classList.toggle("is-current",k===i));
      featCaps.forEach((cap,k)=>cap.classList.toggle("is-current",k===i));
      if(featTabs[i])featPanel?.setAttribute("aria-labelledby",featTabs[i].id);
      if(i!==4)featNotes.forEach(note=>{note.style.opacity="0"});
      // A narrow row scrolls sideways to keep the playing tab in view; it never scrolls the page.
      const tab=featTabs[i];
      // Read from the boxes, not offsetLeft (the row is not the tabs' offset parent): the tab lands 16px in from the
      // row's left edge, whole, clear of the edge fade.
      if(featRow&&tab&&featRow.scrollWidth>featRow.clientWidth+1){
        const left=featRow.scrollLeft+tab.getBoundingClientRect().left-featRow.getBoundingClientRect().left-16;
        featRow.scrollTo({left:Math.max(0,Math.round(left)),behavior:first||reduced()?"auto":"smooth"})}}
    featTabs.forEach((tab,k)=>tab.style.setProperty("--feature-progress",k===i?String(Math.round(share*1000)/1000):"0"))}
  function paintFeat(time){
    feat.t=Number.isFinite(time)?time:0;
    const {i,u}=landingFeatureAt(feat.t),scene=LANDING_FEATURES.scenes[i],still=reduced(),at=still?scene.still:u;
    paintLandingFeature(i,at);
    if(i===4)featNotes.forEach((note,k)=>{
      const [a,b]=LANDING_FEATURES.notes[k],v=Math.min(1,Math.max(0,(at-a)/.3))*(1-Math.min(1,Math.max(0,(at-(b-.2))/.2)));
      note.style.opacity=String(Math.round(v*1000)/1000);note.style.transform=`translateX(-50%) translateY(${Math.round((1-v)*600)/100}px)`});
    paintFeatTabs(i,still?1:Math.min(1,at/scene.len))}
  function featFrame(now){
    reg.frames.delete(feat.raf);
    // A frame's own delta; a platform that hands no usable timestamp (iOS has given null) gets one 60 Hz frame.
    const dt=Number.isFinite(now)&&Number.isFinite(feat.last)?(now-feat.last)/1000:1/60;
    if(!feat.held)feat.t+=Math.min(.05,Math.max(0,dt));
    if(Number.isFinite(now))feat.last=now;
    paintFeat(feat.t);
    feat.raf=requestAnimationFrame(featFrame);reg.frames.add(feat.raf)}
  function syncFeat(){
    const run=feat.seen&&!document.hidden&&!reduced();
    if(run&&!feat.raf){feat.last=performance.now();feat.raf=requestAnimationFrame(featFrame);reg.frames.add(feat.raf)}
    if(!run&&feat.raf){cancelAnimationFrame(feat.raf);reg.frames.delete(feat.raf);feat.raf=0}}
  /* Each screen is built 390 wide and scaled into its window; the panel's size is the stylesheet's, so nothing moves. */
  function fitFeat(){
    if(!featPanel||!featPanel.clientWidth||!landingFeatures)return;
    const wide=featPanel.clientWidth>=480,pw=featPanel.clientWidth,ph=featPanel.clientHeight;
    // Each window is the camera's view: as wide as the panel lets it be on a phone (so the app's text reads at its
    // own size or close), a device's width from 900px; its height is the panel's. The camera frames the screen in it.
    LANDING_FEATURES.scenes.forEach((scene,i)=>{
      const pad=wide?44:8,padB=i===4?(wide?84:58):pad,win=featWins[i];
      const w=Math.round(Math.min(pw-2*pad,wide?400:pw)),h=Math.round(ph-pad-padB);
      if(!win)return;
      win.style.width=`${w}px`;win.style.height=`${h}px`;win.style.marginTop=`${(pad-padB)/2}px`;
      landingFeatures.views[i]={w,h}});
    landingFeatures.laid=false;feat.current=-1;paintFeat(feat.t)}
  function mountFeatures(){
    if(!featPanel||featTabs.length!==5)return;
    featTabs.forEach((tab,i)=>on(tab,"click",()=>{feat.current=-1;paintFeat(landingFeatureStart(i)+(reduced()?0:.001))}));
    if(featRow)on(featRow,"keydown",event=>{
      const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[event.key];
      const to=event.key==="Home"?0:event.key==="End"?4:step?(Math.max(0,feat.current)+step+5)%5:null;
      if(to==null)return;event.preventDefault();
      feat.current=-1;paintFeat(landingFeatureStart(to)+(reduced()?0:.001));featTabs[to].focus()});
    if(typeof ResizeObserver!=="undefined"){const ro=new ResizeObserver(fitFeat);reg.obs.push(ro);ro.observe(featPanel)}
    if(typeof IntersectionObserver!=="undefined"){
      const io=new IntersectionObserver(entries=>{feat.seen=entries[entries.length-1].isIntersecting;syncFeat()},{root,threshold:.25});
      reg.obs.push(io);io.observe(featPanel)}
    on(document,"visibilitychange",syncFeat);
    // A re-fit starts from the panel's own windows, so a camera trimmed for the fallback face is not trimmed again.
    document.fonts?.ready?.then(()=>{if(landingController&&landingFeatures)fitFeat()});
    // A face a scene first uses (the data font in History's rows) loads after `ready` has settled, so a frame laid out
    // on the fallback face would keep its camera's shots: every face that finishes loading lays the scenes out again.
    if(document.fonts?.addEventListener)on(document.fonts,"loadingdone",()=>{if(landingController&&landingFeatures)fitFeat()});
    fitFeat()}
  /* ---- the persistent Build control ---- */
  function mountDock(){
    const dock=root.querySelector("#firstRunDock"),hero=root.querySelector("#firstRunCreate"),close=root.querySelector("#firstRunCreateClose");
    if(!dock||!hero||!close||sharedSetupReady()||typeof IntersectionObserver==="undefined")return;
    let gone=false,closing=false;
    // A stage (`data-landing-stage`: the proof's phone, the feature panel) is never under the control: one observer
    // whose root box is the band the control takes at the foot of the screen, and any stage in that band sends the
    // control away until it leaves. The band follows the screen's size, so a resize rebuilds it.
    const stages=[...root.querySelectorAll("[data-landing-stage]")],under=new Set();
    // A stage (the proof's phone, the feature panel) is never under the phone's bar; the wide page's top bar stays.
    const atTop=()=>getComputedStyle(dock).getPropertyValue("--firstrun-dock-at").trim()==="top";
    const paint=()=>dock.classList.toggle("is-on",gone&&!closing&&(!under.size||atTop()));
    let band=null;
    const watchBand=()=>{
      band?.disconnect();under.clear();
      if(!stages.length||!root.clientHeight)return;
      const foot=(parseFloat(getComputedStyle(dock).bottom)||0)+dock.offsetHeight+LANDING_DOCK_CLEAR;
      band=new IntersectionObserver(entries=>{entries.forEach(e=>e.isIntersecting?under.add(e.target):under.delete(e.target));paint()},
        {root,rootMargin:`-${Math.max(0,Math.round(root.clientHeight-foot))}px 0px 0px 0px`});
      stages.forEach(node=>band.observe(node))};
    reg.obs.push({disconnect:()=>{band?.disconnect();band=null}});
    on(window,"resize",watchBand);watchBand();
    const watch=(node,fn)=>{const io=new IntersectionObserver(fn,{root});reg.obs.push(io);io.observe(node)};
    watch(hero,entries=>{const e=entries[entries.length-1];gone=!e.isIntersecting&&e.boundingClientRect.bottom<(e.rootBounds?e.rootBounds.top:0)+1;paint()});
    // The control steps aside as soon as the closing band comes into view.
    watch(close.closest("[data-landing-section]")||close,entries=>{const e=entries[entries.length-1];closing=e.isIntersecting||e.boundingClientRect.top<(e.rootBounds?e.rootBounds.top:0);paint()});
    /* the first painted ground beneath the control's resting place decides its ink */
    const ground=(x,y)=>{
      for(const hit of document.elementsFromPoint(x,y)){
        // the bar reads the band, not a picture passing under it
        if(dock.contains(hit)||hit.closest("[data-landing-stage]"))continue;
        for(let node=hit;node&&node!==document.documentElement;node=node.parentElement){
          const fill=getComputedStyle(node).backgroundColor,m=/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(fill);
          if(m&&(m[4]===undefined||+m[4]>.5))return{fill,lum:(.2126*m[1]+.7152*m[2]+.0722*m[3])/255}}}
      return{fill:"",lum:1}};
    // Sampled on every frame the landing plays and on every scroll, so a held (or reduced-motion) page still switches.
    let lastFill="";
    const sampleGround=()=>{
      const box=dock.getBoundingClientRect();
      // The wide page's bar sits at the top: it takes the band just under its own foot.
      const atTop=box.height&&box.top<8;
      const y=atTop?box.bottom+4:box.height?window.innerHeight-parseFloat(getComputedStyle(dock).bottom)-box.height/2:window.innerHeight-60;
      const under=ground(window.innerWidth/2,y);
      // written only when it changes: a write every frame would dirty the page's style on every frame
      const tone=under.lum<.4?"dark":"light";
      if(dock.dataset.ground!==tone)dock.dataset.ground=tone;
      if(under.fill&&under.fill!==lastFill){lastFill=under.fill;dock.style.setProperty("--firstrun-dock-ground",under.fill)}};
    ticks.add(sampleGround);on(root,"scroll",sampleGround);
    /* An answer that opens moves the bands beneath the control without a scroll, so a change in the page's height
       reads the ground again too; otherwise the control keeps the ink of a band that has moved away. */
    const page=root.querySelector(".firstrun__inner");
    if(page&&typeof ResizeObserver!=="undefined"){const ro=new ResizeObserver(requestTick);reg.obs.push(ro);ro.observe(page)}
    reg.nodes.push(()=>{dock.classList.remove("is-on");delete dock.dataset.ground;dock.style.removeProperty("--firstrun-dock-ground");lastFill=""})}
  /* ---- the status-bar band (#449) ----
     One observer whose root box is the top inset strip names the ground of the
     section under it; the CSS paints the band from that name. No scroll work. */
  function mountInsetBand(){
    if(typeof IntersectionObserver==="undefined")return;
    const sections=[...root.querySelectorAll(".firstrun-band")];
    const groundOf=section=>{
      const variant=/\bfirstrun-band--(night|raised|ink|orange)\b/.exec(section.className)?.[1];
      return variant||(section.classList.contains("firstrun-faq")?"faq":"paper")};
    const under=new Set();
    let io=null;
    const watch=()=>{
      if(io){io.disconnect();const k=reg.obs.indexOf(io);if(k>=0)reg.obs.splice(k,1)}
      under.clear();
      const inset=Math.max(1,parseFloat(getComputedStyle(root,"::before").height)||0);
      io=new IntersectionObserver(entries=>{
        for(const e of entries)e.isIntersecting?under.add(e.target):under.delete(e.target);
        const top=sections.find(section=>under.has(section));
        if(top)root.dataset.insetGround=groundOf(top)},
      {root,rootMargin:`0px 0px ${Math.ceil(inset-root.clientHeight)}px 0px`});
      reg.obs.push(io);
      sections.forEach(section=>io.observe(section))};
    watch();
    on(window,"resize",watch);
    reg.nodes.push(()=>{delete root.dataset.insetGround})}
  /* ---- in-page controls ---- */
  function mountControls(){
    const hand=root.querySelector("#firstRunHandBtn"),body=root.querySelector("#firstRunHand");
    if(hand&&body){
      on(hand,"click",()=>{const open=hand.getAttribute("aria-expanded")!=="true";hand.setAttribute("aria-expanded",String(open));body.hidden=!open});
      reg.nodes.push(()=>{hand.setAttribute("aria-expanded","false");body.hidden=true})}
    const link=root.querySelector("#firstRunFooterPrivacy"),data=root.querySelector("#firstRunData");
    if(link&&data)on(link,"click",event=>{
      event.preventDefault();
      data.scrollIntoView({block:"start",behavior:reduced()?"auto":"smooth"});
      try{data.focus({preventScroll:true})}catch{}})}
  /* ---- lifecycle ---- */
  function mount(){
    mountControls();mountDock();mountInsetBand();mountPlayer();mountFeatures();
    on(root,"scroll",requestTick,{passive:true});
    on(window,"resize",layout);
    if(motionQuery?.addEventListener)on(motionQuery,"change",layout);
    layout()}
  function dispose(){
    screen?.closest(".firstrun-proof__rig")?.style.removeProperty("transform");
    landingFeatures?.hosts.forEach(host=>host.style.removeProperty("transform"));
    reg.offs.forEach(off=>off());reg.offs.length=0;
    reg.obs.forEach(io=>io.disconnect());reg.obs.length=0;
    reg.frames.forEach(cancelAnimationFrame);reg.frames.clear();
    reg.nodes.forEach(fn=>fn());reg.nodes.length=0;
    ticks.clear();tickPending=false}
  const live=()=>({listeners:reg.offs.length,observers:reg.obs.length,frames:reg.frames.size,
    playing:!!play.raf&&!play.held,held:play.held,chapter:play.current<0?null:play.current,time:Math.round(play.t*1000)/1000,ticks:ticks.size,
    nonFinite:landingDemo?.nonFinite??0,feature:feat.current<0?null:feat.current,featurePlaying:!!feat.raf&&!feat.held,
    featureTime:Math.round(feat.t*1000)/1000,featureZoom:landingFeatures?.zoom?.[feat.current]??null});
  /** A rebuilt screen (a language change) is laid out and painted where the player is. */
  const refresh=()=>{play.current=-1;paint(play.t)};
  /** Harness seam: put the timeline at `time` and hold it there (`null` lets it run again). */
  const seek=time=>{play.held=time!=null;if(time!=null){play.current=-1;paint(time)}};
  /** A rebuilt feature screen (a language change) is fitted, laid out and painted where its player is. */
  const refreshFeatures=()=>fitFeat();
  /** Harness seam: put the feature tabs at `time` on their loop and hold them there (`null` lets them run again). */
  const seekFeature=time=>{feat.held=time!=null;if(time!=null){feat.current=-1;paintFeat(time)}};
  return{mount,dispose,live,refresh,seek,refreshFeatures,seekFeature}}
function mountLandingController(){
  disposeLandingController();
  const root=$("#firstRun");if(!root)return;
  renderFirstRunHeroCopy();
  landingController=createLandingController(root);
  landingController.mount()}
function disposeLandingController(){
  if(!landingController)return;
  landingController.dispose();landingController=null}
/** Real-app captures that follow the chosen appearance: swap the file on
 *  <html data-theme>, never on prefers-color-scheme, so the page and the app agree. */
function renderLandingDevice(){
  const lang=I18N?.getLang?.()==="pt"?"pt":"en";
  const theme=document.documentElement.dataset.theme==="dark"?"dark":"light";
  $$('#firstRun [data-shot]').forEach(image=>{
    image.src=`assets/brand/${image.dataset.shot}-${lang}-${theme}.webp`;
  });
}
function renderFirstRun(){
  renderFirstRunProgramMode();
  renderLandingSavedSetup();
  renderLandingDevice();
  renderLandingContent();
  const decision=installPolicyDecision(),mode=installMode();
  setFirstRunOffer(decision.eligible||mode==="safari"&&decision.state==="unsupported");
  const label=$("#firstRunContinueLabel");
  if(label)label.textContent=isIOSSafari()?t("setup.continue_safari"):t("setup.continue_browser");
  renderFirstRunInstall();
}
function currentEntryLanding(){
  if(sharedSetupReady()||sharedSetupOpening())return"shared";
  if(sharedSetupInvalid())return"shared-invalid";
  return"generic"}
function openFirstRun(kind=currentEntryLanding()){
  const el=$("#firstRun");if(!el)return false;
  host.setFirstRunActive(true);
  renderFirstRun();
  el.dataset.entryLanding=kind;
  // Telemetry still tells a first view from a return; the page itself is the same.
  const returning=kind==="generic"&&host.uiPrefs().entryLandingSeen===true;
  el.classList.remove("hidden");
  document.body.classList.add("is-firstrun");
  captureEvent("landing_viewed",{landing:kind==="shared-invalid"?"shared_invalid":kind==="shared"?"shared":"generic",visit:returning?"returning":"first"});
  window.scrollTo({top:0});
  el.scrollTop=0;
  // The screen itself takes focus, not its first choice: a ring drawn around
  // Create before the lifter has touched anything reads as a recommendation.
  try{el.focus({preventScroll:true})}catch{}
  mountLandingController();
  // No guide is presented here. This screen's whole job is the proposition,
  // and every cue that could anchor to it explains a control the screen has
  // already named: the two entry actions carry their own labels, the install
  // card carries its own title and body, and Privacy is a standing link in
  // the header. A cue above the headline pushed the product argument off the
  // first paint to restate what was already on it. The guides themselves are
  // untouched — "entry" shows at the chooser it explains, and "install" and
  // "privacy" show in Settings, where they are anchored to controls whose
  // purpose is not self-evident and where replay reaches them.
  if(kind==="generic"&&host.uiPrefs().entryLandingSeen!==true)setUiPref("entryLandingSeen",true);
  return true}
/** The landing's tab stops: the modal set plus the questions' <summary> controls. */
function firstRunFocusables(root){
  const sel='a[href],button:not([disabled]),summary,input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  return [...root.querySelectorAll(sel)].filter(el=>{
    if(el.hasAttribute("hidden")||el.closest("[hidden]"))return false;
    const st=getComputedStyle(el);
    return st.display!=="none"&&st.visibility!=="hidden"&&el.getClientRects().length>0})}
function trapFirstRunTab(event){
  if(event.key!=="Tab"||!firstRunOpen())return;
  const root=$("#firstRun"),focusable=firstRunFocusables(root);
  if(!focusable.length){event.preventDefault();root?.focus();return}
  const current=focusable.indexOf(document.activeElement);
  if(event.shiftKey&&(current<=0)){
    event.preventDefault();focusable[focusable.length-1].focus()}
  else if(!event.shiftKey&&(current===-1||current===focusable.length-1)){
    event.preventDefault();focusable[0].focus()}}
/** Hide the gate without giving up on it: the import review lives in the app
 *  shell underneath, so it needs the overlay out of the way while it decides. */
function suspendFirstRun(){
  const el=$("#firstRun");if(!el)return;
  disposeLandingController();
  el.classList.add("hidden");document.body.classList.remove("is-firstrun")}
function closeFirstRun(){
  host.setFirstRunActive(false);host.clearInstallPresentedDecision();suspendFirstRun()}
const firstRunPending=()=>!host.getState().programMeta?.onboarded&&!host.getState().log.length;
/** Resolve the landing before ordinary navigation. A valid or invalid shared
 *  handoff always gets its complete fail-closed surface. Otherwise the landing
 *  is the boot surface until the device is onboarded (owner decision on #295,
 *  amending G-47/L-08 and Q633): the same full landing on every visit
 *  (owner, 2026-10-31); the chooser is reached from it. */
function maybeShowFirstRun(){
  if(host.sharedSetupDraft().status==="existing")return false;
  if(!firstRunPending())return false;
  const kind=currentEntryLanding();
  // A restored or migrated program with the flag unset is real content
  // (hasProgramContent, as Today and Program read it): the generic landing never
  // covers it. A shared link's own gate still decides for itself.
  if(kind==="generic"&&hasProgramContent())return false;
  return openFirstRun(kind)}

function mountLanding(){
/** Test hook: what the open landing's controller is holding (nothing once closed). */
/** Test hook: hold the open landing's proof at a moment of its timeline (frames and fidelity captures). */
window.__repforgeLandingSeek=time=>landingController?.seek(time);
/** Test hook: hold the feature tabs at a moment of their loop (scene `i` at `u` seconds is landingFeatureStart(i)+u). */
window.__repforgeLandingFeatureSeek=(i,u)=>landingController?.seekFeature(i==null?null:landingFeatureStart(i)+(+u||0));
window.__repforgeLandingProof=()=>landingController?{open:true,...landingController.live()}:{open:false,listeners:0,observers:0,frames:0,playing:false,chapter:null,time:0,ticks:0};
window.closeFirstRun=closeFirstRun;window.openFirstRun=openFirstRun}
    return { openFirstRun, closeFirstRun, suspendFirstRun, firstRunPending, currentEntryLanding, renderFirstRun,
      renderLandingDevice, trapFirstRunTab, maybeShowFirstRun, mount: mountLanding };
  }

  root.TauriferLandingUi = Object.freeze({ create });
})(typeof window !== "undefined" ? window : globalThis);
