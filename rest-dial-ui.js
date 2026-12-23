/* The rest clock, its record, ticker and effects, and the rest tab, edge and sheet (Plan 088 W2, W10, W11 and W20). */
(function (root, create) {
  root.TauriferRestDialUi = Object.freeze({ create });
})(window, /** @param {RestDialHost} host */ function create(host) {
  "use strict";
  const {
    $, $$, t, tp, esc, fmt, fmtClock, unitLabel, parseDec, last, focusCard, sessionExercise, focusActiveSet,
    setFieldVals, recommendation, hydrateWorkoutDraft, mesocycleLifecycle, normalizeRestSec, cloneSnapshot, storageIO,
    routeInvokerControl, modalShown, reducedMotion, isWorkoutActive,
    paintSessionRest, offerRestOverrunFinish, syncRestTip, refitFocusSoon, fitMaxSetBar, toast, showUndoToast,
    hideUndoToast, commitProposedState, flushStorage, openModal, closeModal,
  } = host;
  // rest-timer.js loads before app.js. Typed here: declaring it globally changes unrelated app.js diagnostics.
  const RepForgeRestTimer=/** @type {RestTimerApi} */ (/** @type {any} */ (window).RepForgeRestTimer);

// The rest clock is one state value: rest-timer.js decides every transition (idle, running, paused, with overtime and the
// cap read from the deadline). This module reads the wall clock, keeps the one interval the clock asks for, and carries out
// the effects each transition names.
/** @typedef {RestClockState} RestClock */
let restClock=RepForgeRestTimer.createRestClock(0),/** @type {number | null} */ restIntervalId=null;
let /** @type {string | null} */ restStorageKey=null;
// Resolve the storage objects inside each guarded store operation.
const restRecords=RepForgeRestTimer.createRestRecordStore({
  get local(){return{
    getItem:/** @param {string} k */ k=>{if(!restStorageKey&&typeof k==="string")restStorageKey=k;return localStorage.getItem(k)},
    setItem:/** @param {string} k @param {string} v */ (k,v)=>{if(!restStorageKey&&typeof k==="string")restStorageKey=k;return localStorage.setItem(k,v)},
    removeItem:/** @param {string} k */ k=>{if(!restStorageKey&&typeof k==="string")restStorageKey=k;return localStorage.removeItem(k)}}},
  get session(){return sessionStorage},
  now:()=>Date.now()});
let /** @type {string | null | undefined} */ restDraftId=null;
/** The bell's line in the live region. The clock settles the bell once per deadline, so this is said once with it. */
function announceRestDone(){
  const el=$("#restAnnounce");if(!el)return;
  el.textContent="";
  requestAnimationFrame(()=>requestAnimationFrame(()=>{el.textContent=t("rest.complete")}))}

/* ---- Rest presets sheet ---- */
/* The running clock lives inline in the Focus cue slot (see "Inline rest"
   below). The header timer opens this sheet instead: it keeps the lengths a
   lifter can pick, the 30s nudges, Pause or Resume, a restart and an explicit
   end. Every operation of the clock is reachable from here, because the inline
   pad row that also holds them gives way to the field pads once a field is
   tapped, while a set is corrected, and at large text. */
const REST_PRESETS=[60,90,180,300];
const REST_NUDGE=30;
const REST_MIN_SEC=15,REST_MAX_SEC=RepForgeRestTimer.MAX_SEC;
  /** What the sheet's presets show: the exercise's own rest. */
  const restPresetValue=()=>exerciseRestSec(restExercise());

  /** The dial's own range and step (owner, 2026-11-04): turned by hand it sets 0:15 to 10:00 in 15-second detents. */
  const REST_DIAL_MIN=15,REST_DIAL_MAX=10*60,REST_DIAL_STEP=15;
  /* ---- The dial, turned by hand (owner, 2026-11-04) ----
     Like a volume dial: a drag around the ring sets the time left, clockwise adds and counter-clockwise takes away, in
     15-second detents between 0:15 and 10:00. The grab keeps its offset (the time moves by the angle turned, never
     jumps to where the finger landed), and one turn is the rest's full length as the drag began, so a quarter-turn is
     always a quarter of it. Past that length the ring stays full and the length grows with the time. Idle, it sets
     the next rest. It is a slider for the keyboard and assistive technology: the arrows step 15 seconds. */
  const REST_DIAL_DEADZONE=0.22,REST_DIAL_HYSTERESIS=2.5;
  /** @param {number} sec */
  const snapDialSec=sec=>Math.min(REST_DIAL_MAX,Math.max(REST_DIAL_MIN,Math.round(sec/REST_DIAL_STEP)*REST_DIAL_STEP));
  /** @type {{ id: number, last: number | null, turns: number, from: number, scale: number, value: number | null } | null} */
  let restDialDrag=null;
  /** @param {number | null} pointerId */
  function releaseRestDialDrag(pointerId=null){
    const drag=restDialDrag;
    if(!drag||(pointerId!=null&&pointerId!==drag.id))return;
    restDialDrag=null;
    const dial=$("#restDial");
    dial?.classList.remove("is-turning");
    try{if(dial?.hasPointerCapture?.(drag.id))dial.releasePointerCapture(drag.id)}catch{}
  }
  /** Set the time left from the dial. `scale` is the full turn the drag began on. */
  /** @param {number} sec */
  function setRestFromDial(sec,scale=restPlanSec()){
    if(!restState().active){setIdleRestLength(sec);paintRestSheet();return}
    setRestLeftMs(sec*1000,Math.max(scale,sec));
    paintRestSheet()}
  /** Polar coordinates of a point around the dial's centre: 0 at the top, growing clockwise, in turns. */
  /** @param {HTMLElement} dial @param {number} x @param {number} y */
  function restDialPoint(dial,x,y){
    const r=dial.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
    return{angle:Math.atan2(x-cx,cy-y)/(2*Math.PI),dist:Math.hypot(x-cx,y-cy),radius:Math.min(r.width,r.height)/2}}
  /** @param {HTMLElement} dial @param {number} x @param {number} y */
  function restDialAngle(dial,x,y){return restDialPoint(dial,x,y).angle}
  /** @param {number} sec */
  function restDialValueText(sec){
    const total=Math.max(0,Math.round(sec)),m=Math.floor(total/60),s=total%60;
    if(!m)return t("rest.dial.value_s",{s,su:tp(s,"second")});
    if(!s)return t("rest.dial.value_m",{m,mu:tp(m,"minute")});
    return t("rest.dial.value_ms",{m,mu:tp(m,"minute"),s,su:tp(s,"second")})}
  function paintRestDialSlider(){
    const dial=$("#restDial");if(!dial)return;
    const left=restState().active?Math.max(0,restTimeLeftSec()):restPlanSec();
    // The slider's value stays in its range; the words say the time as it is (over the bell, or nudged past 10:00).
    const now=String(Math.min(REST_DIAL_MAX,Math.max(REST_DIAL_MIN,left))),text=restDialValueText(left);
    if(dial.getAttribute("aria-valuenow")!==now)dial.setAttribute("aria-valuenow",now);
    if(dial.getAttribute("aria-valuetext")!==text)dial.setAttribute("aria-valuetext",text)}
  function restDialLeftSec(){return restState().active?Math.max(0,restTimeLeftSec()):restPlanSec()}
  function bindRestDial(){
    const dial=$("#restDial");if(!dial||dial.dataset.bound)return;
    dial.dataset.bound="1";
    dial.addEventListener("pointerdown",event=>{
      if(event.button!==0||restDialDrag)return;
      const pt=restDialPoint(dial,event.clientX,event.clientY);
      const inDeadzone=pt.radius>0&&pt.dist<pt.radius*REST_DIAL_DEADZONE;
      restDialDrag={id:event.pointerId,last:inDeadzone?null:pt.angle,turns:0,from:restDialLeftSec(),scale:restPlanSec(),value:null};
      try{dial.setPointerCapture(event.pointerId)}catch{}
      dial.classList.add("is-turning");
      event.preventDefault()});
    dial.addEventListener("pointermove",event=>{
      const drag=restDialDrag;if(!drag||event.pointerId!==drag.id)return;
      const pt=restDialPoint(dial,event.clientX,event.clientY);
      // Ignore angle samples near the dial center so thumb drift never causes ±180° jumps.
      if(pt.radius>0&&pt.dist<pt.radius*REST_DIAL_DEADZONE)return;
      if(drag.last==null){drag.last=pt.angle;return}
      // The shortest way round from the last sample, so a drag across the top keeps counting instead of wrapping.
      let step=pt.angle-drag.last;if(step>.5)step-=1;else if(step<-.5)step+=1;
      drag.last=pt.angle;
      const scale=drag.scale||REST_DIAL_STEP;
      // Clamp raw accumulation to the dial range so reversing at 0:15 or 10:00 responds with zero dead-wind zone.
      const raw=Math.min(REST_DIAL_MAX,Math.max(REST_DIAL_MIN,drag.from+(drag.turns+step)*scale));
      drag.turns=(raw-drag.from)/scale;
      // Require crossing past the detent midpoint by a small hysteresis band before flipping steps.
      if(drag.value!=null&&Math.abs(raw-drag.value)<REST_DIAL_STEP/2+REST_DIAL_HYSTERESIS)return;
      const value=snapDialSec(raw);
      if(value===drag.value)return;
      const first=drag.value==null;drag.value=value;
      // A light detent where the hardware has one; the time and the arc step with it.
      if(!first)navigator.vibrate?.(4);
      setRestFromDial(value,drag.scale)});
    /** @param {PointerEvent} event */
    const end=event=>releaseRestDialDrag(event.pointerId);
    dial.addEventListener("pointerup",end);
    dial.addEventListener("pointercancel",event=>{
      const drag=restDialDrag;if(!drag||event.pointerId!==drag.id)return;
      const rollback=drag.value!=null?{from:drag.from,scale:drag.scale}:null;
      releaseRestDialDrag(event.pointerId);
      if(rollback)setRestFromDial(rollback.from,rollback.scale)});
    dial.addEventListener("lostpointercapture",end);
    dial.addEventListener("keydown",event=>{
      const steps=(/** @type {Record<string, number | undefined>} */ ({ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1,PageUp:4,PageDown:-4}))[event.key];
      let value=null;
      // From 4:58 an arrow up lands on 5:00 and one down on 4:45: the next detent each way.
      const left=restDialLeftSec();
      if(steps)value=snapDialSec(steps>0?Math.floor(left/REST_DIAL_STEP)*REST_DIAL_STEP+steps*REST_DIAL_STEP
        :Math.ceil(left/REST_DIAL_STEP)*REST_DIAL_STEP+steps*REST_DIAL_STEP);
      else if(event.key==="Home")value=REST_DIAL_MIN;
      else if(event.key==="End")value=REST_DIAL_MAX;
      if(value==null)return;
      event.preventDefault();
      setRestFromDial(value)})}
  function toggleRestHold(){
    if(!restState().active){startRest(restPlanSec());return}
    toggleActiveRestHold()}
  function resetRest(){if(!restState().active)return;startRest(restPlanSec(),undefined,restState().restKind)}
  function endRestFromSheet(){stopRest();closeRestSheet()}


  /** The contour as last laid out: the lit group, the two mask halves and their lengths. */
  /** @type {RestContour | null} */
  let restContour=null;
  /** @type {ResizeObserver | null} */
  let restContourObserver=null;
  const motionWindow=/** @type {Window & { RepForgeMotion?: RestPresentationMotion }} */ (window);
  let restFlickCount=0;
  const restLightSvg=()=>`<svg class="restlight" aria-hidden="true" focusable="false"><defs>`+
    `<filter id="restLightWide"><feGaussianBlur stdDeviation="9"/></filter><filter id="restLightNear"><feGaussianBlur stdDeviation="3"/></filter>`+
    `<filter id="restLightFeather"><feGaussianBlur stdDeviation="7"/></filter>`+
    `<filter id="restContourShadow"><feDropShadow class="restlight__shadow" dx="0" dy="-4" stdDeviation="8"/></filter>`+
    `<mask id="restLightMask" maskUnits="userSpaceOnUse"><g filter="url(#restLightFeather)"><path class="restlight__half" stroke="#fff"/><path class="restlight__half" stroke="#fff"/></g></mask></defs>`+
    `<g class="restlight__light" mask="url(#restLightMask)"><g class="restlight__lit">`+
    `<path class="restlight__bloom restlight__bloom--wide" filter="url(#restLightWide)"/><path class="restlight__bloom restlight__bloom--near" filter="url(#restLightNear)"/>`+
    `<path class="restlight__core"/></g></g><path class="restlight__shape" filter="url(#restContourShadow)"/><path class="restlight__hair"/></svg>`;
  /** Draw the one contour from the shelf and the tab as they lay out: the tab rises out of the shelf's top edge with
   *  rounded top corners and concave shoulder fillets, and the shelf keeps its own corners. */
  function layoutRestContour(){
    const svg=/** @type {SVGSVGElement | null} */ (/** @type {Element | null} */ ($(".restlight"))),tab=$("#restTab");
    restContour=null;
    if(!svg||!tab||!svg.isConnected)return;
    // Measured from the shelf's border box (its top border is there, transparent, while the contour draws the edge).
    const shelf=/** @type {HTMLElement} */ (svg.parentElement),W=shelf.offsetWidth,H=shelf.offsetHeight,edge=shelf.clientTop;
    const docked=(/** @type {HTMLElement} */ (tab.parentElement)).matches('.resttip[data-tip="max-set"]');
    const T=docked?0:Math.max(0,-(tab.offsetTop+edge)),RT=docked?0:parseFloat(getComputedStyle(tab).borderTopLeftRadius)||16;
    // A tab grown wide by large text keeps its whole shape: the shoulder fillets, then the shelf's corners, tighten.
    const room=docked?W/2:Math.max(0,tab.offsetLeft),F=docked?0:Math.min(REST_FILLET,room);
    const R=Math.min(parseFloat(getComputedStyle(shelf).borderTopLeftRadius)||28,room-F);
    const SH=T+H,{top,left,right,tabLength,length}=restContourPaths({W,T,R,RT,F,tabLeft:docked?W/2:tab.offsetLeft,tabWidth:docked?0:tab.offsetWidth});
    svg.setAttribute("viewBox",`0 0 ${W} ${SH}`);
    Object.assign(svg.style,{top:`${-T-edge}px`,left:`${-shelf.clientLeft}px`,width:`${W}px`,height:`${SH}px`});
    for(const el of svg.querySelectorAll("filter,mask")){
      el.setAttribute(el.tagName==="mask"?"maskUnits":"filterUnits","userSpaceOnUse");
      el.setAttribute("x","-80");el.setAttribute("y","-80");el.setAttribute("width",String(W+160));el.setAttribute("height",String(SH+160))}
    (/** @type {SVGPathElement} */ (svg.querySelector(".restlight__shape"))).setAttribute("d",`${top} V${SH} H0 Z`);
    for(const el of svg.querySelectorAll(".restlight__hair,.restlight__core,.restlight__bloom"))el.setAttribute("d",top);
    const halves=/** @type {SVGPathElement[]} */ ([...svg.querySelectorAll(".restlight__half")]);
    halves[0].setAttribute("d",left);halves[1].setAttribute("d",right);
    restContour={svg,lit:/** @type {SVGGElement} */ (svg.querySelector(".restlight__lit")),halves,tabLength,length}}
  /** The contour's paths for a shelf W wide whose tab (tabLeft, tabWidth) rises T above its top edge, with the tab's top
   *  corner radius RT, the shoulder fillet F and the shelf's corner radius R; y is 0 at the tab's top. `top` is the lit
   *  edge, `left` and `right` its halves from the tab's top centre out, `bump` the raised part alone (closed a little below
   *  the shelf's edge), and the lengths are the halves' and the tab's share of one. The landing's proof draws its phone's
   *  rest tab from the same paths. */
  /** @param {RestContourGeometry} geometry */
  function restContourPaths({W,T,R,RT,F,tabLeft,tabWidth}){
    const CX=tabLeft+tabWidth/2,x0=tabLeft-F,x1=tabLeft+tabWidth+F;
    const top=`M0,${T+R} A${R},${R} 0 0 1 ${R},${T} H${x0} A${F},${F} 0 0 0 ${x0+F},${T-F} V${RT} A${RT},${RT} 0 0 1 ${x0+F+RT},0 H${x1-F-RT} A${RT},${RT} 0 0 1 ${x1-F},${RT} V${T-F} A${F},${F} 0 0 0 ${x1},${T} H${W-R} A${R},${R} 0 0 1 ${W},${T+R}`;
    const left=`M${CX},0 H${x0+F+RT} A${RT},${RT} 0 0 0 ${x0+F},${RT} V${T-F} A${F},${F} 0 0 1 ${x0},${T} H${R} A${R},${R} 0 0 0 0,${T+R}`;
    const right=`M${CX},0 H${x1-F-RT} A${RT},${RT} 0 0 1 ${x1-F},${RT} V${T-F} A${F},${F} 0 0 0 ${x1},${T} H${W-R} A${R},${R} 0 0 1 ${W},${T+R}`;
    const bump=`M${x0},${T+4} V${T} A${F},${F} 0 0 0 ${x0+F},${T-F} V${RT} A${RT},${RT} 0 0 1 ${x0+F+RT},0 H${x1-F-RT} A${RT},${RT} 0 0 1 ${x1-F},${RT} V${T-F} A${F},${F} 0 0 0 ${x1},${T} V${T+4} Z`;
    const tabLength=(CX-(x0+F+RT))+Math.PI*RT/2+((T-F)-RT)+Math.PI*F/2;
    return{top,left,right,bump,CX,x0,x1,tabLength,length:tabLength+(x0-R)+Math.PI*R/2}}
  /** How far the light reaches from the clock for the share of the rest left: the shelf's edge carries the first 70% of
   *  the rest and the tab's outline the last 30% (the prototype's reach()). */
  /** @param {number} share @param {RestContour} c */
  function restReach(share,c){
    return share<REST_TAB_SHARE?share/REST_TAB_SHARE*c.tabLength:c.tabLength+(share-REST_TAB_SHARE)/(1-REST_TAB_SHARE)*(c.length-c.tabLength)}
  /** @param {number} length */
  const restLightDash=length=>`0 0 ${Math.max(0,length).toFixed(2)} 99999`;
  function restTabHtml(){
    return `<button type="button" class="resttab" id="restTab" aria-haspopup="dialog" aria-controls="restSheet">`+
      `<span class="resttab__label"></span><span class="resttab__end"><span class="resttab__time"></span>`+
      `<span class="resttab__chev icon-mask icon-mask--chev-up" aria-hidden="true"></span></span></button>`+restLightSvg()}

  /** Put the tab and the edge on the shelf now in Focus, or take them away when there is no rest or no Focus. */
  function syncRestTab(){
    const shelf=isWorkoutActive()?focusCard()?.querySelector(".focus-shelf"):null;
    // The context region leaves a band for the tab's rise (fitFocusLedger measures it): a tab that comes or goes refits it.
    let moved=false;
    const live=restState().active;
    $$("#restTab,.restlight").forEach(el=>{if(!shelf||!shelf.contains(el)||!live){if(el.id==="restTab")moved=true;el.remove()}});
    syncRestTip(shelf);
    if(moved)refitFocusSoon();
    $$(".focus-shelf.has-rest").forEach(el=>{if(el!==shelf||!live)el.classList.remove("has-rest")});
    if(!shelf||!live){restContourObserver?.disconnect();restContourObserver=null;restContour=null;stopRestFrames();return}
    if(!shelf.querySelector("#restTab")){
      shelf.insertAdjacentHTML("afterbegin",restTabHtml());
      (/** @type {HTMLButtonElement} */ (shelf.querySelector("#restTab"))).onclick=()=>openRestSheet();
      refitFocusSoon();
      shelf.classList.add("has-rest");
      layoutRestContour();
      // The contour follows the shelf and the tab: a rotation, a text size, or "Rest" becoming "Rest done +0:05".
      restContourObserver?.disconnect();
      restContourObserver=typeof ResizeObserver==="function"?new ResizeObserver(()=>{fitMaxSetBar(shelf);layoutRestContour();paintRestVisuals()}):null;
      restContourObserver?.observe(shelf);restContourObserver?.observe(/** @type {Element} */ (shelf.querySelector("#restTab")))}
    const dock=shelf.querySelector('.resttip[data-tip="max-set"]'),tab=/** @type {HTMLButtonElement} */ (shelf.querySelector("#restTab"));
    if(dock&&tab.parentElement!==dock){dock.prepend(tab);layoutRestContour();refitFocusSoon()}
    if(dock){restContourObserver?.observe(/** @type {Element} */ (dock.querySelector("[data-maxset-guess]")));restContourObserver?.observe(/** @type {Element} */ (dock.querySelector(".resttip__full")))}
    shelf.classList.add("has-rest");
    paintRestTab();
    paintRestVisuals();
    startRestFrames()}
  /** The tab's words: "Rest" and the time left, or "Rest done" and the overrun. The time rolls when its second changes. */
  function paintRestTab(){
    const tab=$("#restTab");if(!tab)return;
    const v=restState(),left=restTimeLeftSec(),done=v.active&&left<=0,over=restOverSec();
    // The state is in the words: "Rest", "Paused" or "Rest done", and a countdown or a "+" count-up (owner, 2026-10-29).
    const warmRest=v.restKind==="warmup"&&!done&&!v.held;
    const label=t(done?"rest.inline.done":v.held?"rest.tab.paused":warmRest?"prelude.rest":"rest.inline.label");
    const time=done?`+${fmtClock(Math.max(0,over))}`:fmtClock(Math.max(0,left));
    const labelEl=/** @type {HTMLElement} */ (tab.querySelector(".resttab__label")),timeEl=/** @type {HTMLElement} */ (tab.querySelector(".resttab__time"));
    if(labelEl.textContent!==label)labelEl.textContent=label;
    if(timeEl.textContent!==time){const had=timeEl.textContent;timeEl.textContent=time;if(had&&!done)motionWindow.RepForgeMotion?.rollValue?.(timeEl)}
    tab.classList.toggle("is-done",done);
    tab.classList.toggle("is-paused",v.held);
    const aria=v.held?t("focus.rest.paused_aria",{time})
      :done?(over>0?t("focus.rest.over_aria",{time:fmtClock(over)}):t("focus.rest.done_aria"))
      :warmRest?t("prelude.rest.spoken",{time}):t("focus.rest.running_aria",{time});
    if(tab.getAttribute("aria-label")!==aria)tab.setAttribute("aria-label",aria);
    fitMaxSetBar(tab.closest(".focus-shelf"))}
  /** Time left as a share of the length this rest is armed at: 1 at the start, 0 at the bell. */
  function restShare(){return restState().active?Math.max(0,Math.min(1,restLeftMs()/(1000*Math.max(1,restPlanSec())))):1}
  /** The edge and the dial as the clock stands, in one write each. */
  function paintRestVisuals(){
    const v=restState(),share=restShare(),done=v.active&&restLeftMs()<=0;
    /** @param {SVGElement | null} el @param {number} length */
    const arc=(el,length)=>{if(el)el.style.strokeDasharray=`${(share*length).toFixed(2)} ${length}`};
    // The light along the contour reaches from the clock as far as the rest has left; held, it keeps its length and
    // greys. Past the bell it is a faint steady rim the whole way round (the flick, seen live, plays over it).
    const c=restContour;
    if(c?.svg.isConnected){
      const rim=motionWindow.RepForgeMotion?.vocabulary?.restFlick?.rim??.2;
      const length=done?c.length:restReach(share,c);
      for(const half of c.halves)half.style.strokeDasharray=restLightDash(length);
      c.lit.style.opacity=String(done?rim:1);
      c.svg.classList.toggle("is-paused",!done&&v.held)}
    const dial=$("#restDial");
    if(dial){arc(/** @type {SVGElement | null} */ (dial.querySelector(".restdial__arc")),1000);dial.classList.toggle("is-done",done);dial.classList.toggle("is-idle",!v.active);dial.classList.toggle("is-paused",v.held)}}

  /** The sheet reads the same clock as the tab: the dial's time and "of", the next set, the one primary control (Start
   *  with no rest, else Pause or Resume), and the presets on the length this rest is armed at. Restart and End rest wait
   *  for a rest to act on. */
  function paintRestSheet(){
    const sheet=$("#restSheet");if(!sheet||sheet.hidden)return;
    const v=restState();
    sheet.classList.toggle("is-idle",!v.active);
    const left=restTimeLeftSec(),done=v.active&&left<=0,over=restOverSec();
    const time=!v.active?fmtClock(restPlanSec()):done?`+${fmtClock(Math.max(0,over))}`:fmtClock(Math.max(0,left));
    const timeEl=$("#restDialTime");
    if(timeEl&&timeEl.textContent!==time){const had=timeEl.textContent;timeEl.textContent=time;if(had&&v.active&&!done&&!isDragging())motionWindow.RepForgeMotion?.rollValue?.(timeEl)}
    const of=$("#restDialOf"),ofText=done?t("rest.inline.done"):t("rest.inline.of",{t:fmtClock(restPlanSec())});
    if(of&&of.textContent!==ofText)of.textContent=ofText;
    const next=$("#restDialNext"),nextText=restNextLine();
    if(next&&next.textContent!==nextText){next.textContent=nextText;next.hidden=!nextText}
    // The presets show the exercise's rest, not the clock: a nudge or a turn of the dial moves only this rest.
    const input=/** @type {HTMLSelectElement | null} */ ($("#restPresetInput")),own=restPresetValue();
    if(input&&input.value!==String(own)&&[...input.options].some(o=>o.value===String(own))){input.value=String(own);motionWindow.RepForgeMotion?.syncNativeControls?.(input.parentElement)}
    $$("#restPresets [data-restpreset]").forEach(b=>b.classList.toggle("is-active",+/** @type {string} */ (b.dataset.restpreset)===own));
    const hold=$("#restHold");
    if(hold){
      const mode=!v.active?"start":v.held?"resume":"pause";
      hold.dataset.mode=mode;
      hold.setAttribute("aria-label",mode==="start"?t("focus.rest.start_aria"):t(mode==="resume"?"rest.inline.resume":"rest.inline.pause"))}
    const reset=/** @type {HTMLButtonElement | null} */ ($("#restReset"));if(reset)reset.disabled=!v.active;
    const stop=/** @type {HTMLButtonElement | null} */ ($("#restStop"));if(stop)stop.disabled=!v.active;
    paintRestDialSlider();
    paintRestVisuals()}

  /** One soft light flick along the shelf's edge, out from the clock. Once per bell. The sheet's dial carries no light of
   *  its own (owner, 2026-11-04): no bloom at its head and no flick. */
  function playRestFlick(){
    if(reducedMotion())return;
    const c=restContour;if(!c?.svg.isConnected)return;
    restFlickCount++;
    motionWindow.RepForgeMotion?.flickRestLight?.(c.lit,c.halves,c.length)}

/** Rest reads in two places outside the sheet: the tab over the Focus shelf, and the mini bar or the live card's tag on
 *  the other tabs (paintSessionRest). A rest only runs inside a session (a logged set or the workout's rest action
 *  starts it, and every way out of the session stops it), so the floating pill that once stood in for a missing
 *  session is retired (owner, 2026-10-29). */
function paintRest(){
  paintRestSheet();
  syncRestTab();
  paintSessionRest();
  paintRestVisuals()}

/* ---- The rest tab, the shelf's edge and the dial (rest timer redesign, owner-approved mock 2026-10-23) ----
   While a rest runs, a tab rises out of the current Focus shelf's top edge: a ring, "Rest", the time and a chevron;
   the shelf's top edge fills with the rest. At zero the tab says "Rest done" and counts the overrun up, in accent,
   with a check. A tap opens the rest sheet, whose dial reads the same clock. The ring, the edge and the dial deplete
   continuously from the real end time (one rAF loop, only while something is on screen and the page is visible); a
   soft accent glow sits at the ring's and the dial's leading ends and never pulses. The bell, seen live, plays one soft
   light flick on the dial when the sheet is open and along the shelf's edge otherwise; a rest that ran out while the
   page was hidden shows its done state with no flick. Reduced motion paints the same progress per tick, with no roll,
   glow motion or flick.
   The light behind the panel (owner, 2026-10-28, the rest-glow prototype's direction A): the tab and the shelf are one
   contour, drawn as one SVG shape under the shelf's content, and the rest is light along that contour painted behind
   the shape, so only what spills past the edge shows. It comes from the clock: lit from the tab's top centre out along
   both halves, the shelf's edge carrying the first 70% of the rest and the tab's outline the last 30%. */
let restFrameId=0,restFrameLast=0,/** @type {number | null} */ restLastLeft=null,restFlickArmed=false;
const REST_TAB_SHARE=.3,REST_FILLET=10;

function stopRestFrames(){if(restFrameId)cancelAnimationFrame(restFrameId);restFrameId=0}
/** The continuous depletion: a frame while time remains, the clock runs and the page is visible. */
function startRestFrames(){
  if(restFrameId||!restState().active||document.hidden)return;
  // A loop that starts reads the clock as it stands: a bell that passed while nothing was drawing (a hidden page, a
  // closed Focus) is not seen live, so it plays no flick.
  restLastLeft=restLeftMs();
  if(reducedMotion())return;
  restFrameLast=performance.now();
  restFrameId=requestAnimationFrame(restFrame)}
/** @param {number} now */
function restFrame(now){
  restFrameId=0;
  if(!restState().active||document.hidden)return;
  const left=restLeftMs(),gap=now-restFrameLast;
  restFrameLast=now;
  paintRestVisuals();
  // The bell, seen live: the last frame had time left and came less than a second ago. Otherwise (the page was
  // hidden, or the clock was set past zero) the done state just stands.
  if(left<=0){
    // The tab and the dial say Rest done on the bell's own frame, under the flick.
    paintRestTab();paintRestSheet();
    if(restFlickArmed&&restLastLeft!=null&&restLastLeft>0&&gap<1000)playRestFlick();
    restFlickArmed=false}
  restLastLeft=left;
  if(left>0&&!restState().held)restFrameId=requestAnimationFrame(restFrame)}
/* Ending the rest removes its device record. */
function stopRest(){applyRest(RepForgeRestTimer.stop());
  restRecords.remove(restDraftId);
  paintRest();
  syncRestTab()}
/* The workout, its draft or the state they belong to has ended or been replaced on this device: every rest record goes,
   whichever tab wrote it, because there is one draft per device. */
function endWorkoutRest(){stopRest();restRecords.remove(restDraftId)}
/** Past the bell the clock keeps running as a "+m:ss" count-up, so a glance
 *  says how long the set has been waiting. It stops climbing after an hour —
 *  by then the number has stopped meaning anything. */
const REST_OVERTIME_MAX=RepForgeRestTimer.OVERTIME_MAX_SEC;
/** The clock as it stands now (rest-timer.js). */
function restState(){return RepForgeRestTimer.view(restClock,Date.now())}
/** Milliseconds left on the clock: frozen while held, and negative once the
 *  rest has run past the bell. Idle, it reads as the length the next rest
 *  would run for — which is what the sheet shows before anything is armed. */
function restLeftMs(){const v=restState();return v.active?v.leftMs:restPlanSec()*1000}
/** Whole seconds left, as the clock reads them: zero or negative once the bell has gone. */
const restTimeLeftSec=()=>Math.round(restLeftMs()/1000);
let /** @type {AudioContext | null} */ restAudioCtx=null;
/** Initialize or resume a shared Web Audio context inside a user gesture so iOS Safari and Bluetooth headphones play the rest chime. */
function unlockRestAudio(){
  if(host.state?.settings?.restChime===false)return;
  try{
    const Ctor=window.AudioContext||/** @type {Window & { webkitAudioContext?: typeof AudioContext }} */ (window).webkitAudioContext;
    if(!Ctor)return;
    if(!restAudioCtx)restAudioCtx=new Ctor();
    if(restAudioCtx.state==="suspended")restAudioCtx.resume().catch(()=>{});
  }catch{}}
/** Play a gentle two-tone completion chime while the app is open, honoring state.settings.restChime. */
function playRestChime(){
  if(host.state?.settings?.restChime===false)return;
  try{
    const Ctor=window.AudioContext||/** @type {Window & { webkitAudioContext?: typeof AudioContext }} */ (window).webkitAudioContext;
    if(!Ctor)return;
    if(!restAudioCtx)restAudioCtx=new Ctor();
    if(restAudioCtx.state==="suspended")restAudioCtx.resume().catch(()=>{});
    const ctx=restAudioCtx,now=ctx.currentTime;
    /** @param {number} freq @param {number} start @param {number} dur */
    const tone=(freq,start,dur)=>{
      const osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.type="sine";osc.frequency.setValueAtTime(freq,start);
      gain.gain.setValueAtTime(0.0001,start);
      gain.gain.exponentialRampToValueAtTime(0.14,start+0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001,start+dur);
      osc.connect(gain);gain.connect(ctx.destination);
      osc.start(start);osc.stop(start+dur+0.02)};
    tone(660,now,0.16);
    tone(880,now+0.2,0.22);
  }catch{}}
/** The bell: the live-region line, foreground haptic + chime, or the OS notice when the page is hidden. The clock rings it once per deadline. */
function ringRest(){
  announceRestDone();
  if(document.visibilityState==="visible"){
    try{navigator.vibrate?.([200,100,200])}catch{}
    playRestChime();
    return}
  if(!(/** @type {any} */ (window)).RepForgeNotify||!(/** @type {any} */ (window)).RepForgeNotify.enabledFor(host.state.settings,"timer"))return;
  (/** @type {any} */ (window)).RepForgeNotify.fireOS({title:t("notify.title"),body:t("notify.rest.body"),tag:"repforge-rest",url:"./"})}
/** Keep a transition's new state, carry out its effects, then run the one interval the clock asks for. A clock that this
    transition takes to the one-hour cap ends here, whatever carried it there. The finish question is offered only when the
    count-up itself reached the cap (`timed`, a tick or a return to the page): a hand nudge, a resume or a dial turn ends the
    rest and offers nothing. */
/** @param {RestTransition} result @param {{ timed?: boolean }} [options] */
function applyRest(result,{timed=false}={}){
  const before=restClock;
  let next=result.state,effects=result.effects,offerCap=false;
  // A rest belongs to the workout it started in, so its record names that draft for as long as the rest runs.
  if(before.kind==="idle"&&next.kind!=="idle")restDraftId=host.activeWorkoutDraft?.draftId??null;
  if(next.kind!=="idle"&&RepForgeRestTimer.view(next,Date.now()).phase==="capped"){
    next=RepForgeRestTimer.stop().state;effects=[RepForgeRestTimer.EFFECTS.CLEARED];offerCap=timed}
  restClock=next;
  if(next!==before&&(before.kind!=="idle"||next.kind!=="idle"))restRecords.save(restClock,restDraftId);
  for(const effect of effects){
    if(effect===RepForgeRestTimer.EFFECTS.BELL)ringRest();
    else if(effect===RepForgeRestTimer.EFFECTS.REARMED){restFlickArmed=true;clearRestNotices()}
    else if(effect===RepForgeRestTimer.EFFECTS.CLEARED)clearRestNotices()}
  restReconcileTicker();
  if(offerCap)offerRestOverrunFinish()}
/** @param {string | null | undefined} draftId */
function restoreRest(draftId){
  const restored=restRecords.restore(restClock,draftId,restDraftId);
  if(restored.kind==="capped"){offerRestOverrunFinish();return}
  if(restored.kind!=="restored")return;
  restDraftId=draftId;
  applyRest(restored.transition);
  syncRest()}

function clearRestNotices(){
  const ra=$("#restAnnounce");if(ra)ra.textContent="";
  if((/** @type {any} */ (window)).RepForgeNotify)(/** @type {any} */ (window)).RepForgeNotify.closeTag("repforge-rest")}
/** The one interval: on while the clock counts down or runs past the bell, off while it is held, capped or idle. */
function restReconcileTicker(){
  const want=restState().ticking;
  if(want&&!restIntervalId)restIntervalId=setInterval(tickRest,250);
  else if(!want&&restIntervalId){clearInterval(restIntervalId);restIntervalId=null}}
/** An interval tick, or a catch-up on return to the page: settle the bell if its deadline has passed, then repaint. */
function tickRest(){
  applyRest(RepForgeRestTimer.settle(restClock,Date.now()),{timed:true});
  restRecords.retry(restClock,restDraftId);
  paintRest()}
/** Repaint every rest surface from the clock as it stands, without waiting for
 *  the next tick — a held clock has no tick, and a nudged one should read the
 *  new number the moment the button is released. */
function syncRest(){
  paintRest();
  syncRestTab()}
/** @param {number} [sec] @param {string | null} [exerciseId] @param {string} [restKind] */
function startRest(sec,exerciseId,restKind="working"){
  unlockRestAudio();
  const v=restState();
  // The rest belongs to the exercise whose set started it, or, from the sheet, to the one Focus is on.
  const owner=exerciseId??(v.active?v.exerciseId:focusCard()?.dataset.ex)??null;
  // Without a length given, the rest runs for the length armed on the clock, else the owner's own rest.
  const s=sec||(v.lengthSec>0?v.lengthSec:exerciseRestSec(host.prog.find(owner||focusCard()?.dataset.ex)));
  if(s<=0)return;
  restLastLeft=null;
  applyRest(RepForgeRestTimer.start(restClock,{sec:s,exerciseId:owner,now:Date.now(),restKind}));
  syncRestTab();paintRest();
  announceRestStart(s)}
/** The start of a rest is one line in the live region, like its end; the clock
 *  itself is never announced second by second. */
/** @param {number} sec */
function announceRestStart(sec){
  const el=$("#restAnnounce");if(!el)return;
  el.textContent="";
  requestAnimationFrame(()=>requestAnimationFrame(()=>{const v=restState();if(v.active&&!v.rang)el.textContent=t("rest.inline.started",{time:fmtClock(sec)})}))}

let restSheetReturn=null;
/** The exercise whose rest this is: the one whose set started it, else the one Focus is on. */
function restExercise(){
  const v=restState(),id=(v.active&&v.exerciseId)||focusCard()?.dataset.ex;
  return id?host.prog.find(id):null}
/** @param {RestExercise | null | undefined} ex @param {RestRecord} [snapshot]
 *  @returns {RestSlot | null} */
function restSlotOf(ex,snapshot=host.state){
  const slotId=String(ex?.slotId||ex?.id||"");if(!slotId)return null;
  return(snapshot?.programMeta?.programDefinition?.days||[]).flatMap(/** @param {RestRecord} day */ day=>day.slots||[]).find(/** @param {RestSlot} slot */ slot=>slot?.id===slotId)||null}
/** The rest the program stores for an exercise this week, or null where it inherits the Settings default. */
/** @param {RestExercise | null | undefined} ex @param {RestRecord} [snapshot] */
function exerciseStoredRest(ex,snapshot=host.state){
  const slot=restSlotOf(ex,snapshot);if(!slot)return null;
  const week=mesocycleLifecycle(snapshot.programMeta).current||1;
  const cycle=slot.prescriptionsByCycle?.find(/** @param {RestCycle} item */ item=>item.cycleIndex===week)||slot.prescriptionsByCycle?.[0];
  const rest=cycle?.sets?.[0]?.restSeconds;
  return Number.isSafeInteger(rest)&&rest>=0?rest:null}
/** How long an exercise rests: its own rest in the program, else the default from Settings. */
/** @param {RestExercise | null | undefined} ex */
function exerciseRestSec(ex){
  const stored=ex?exerciseStoredRest(ex):null;
  return stored??normalizeRestSec(host.state?.settings?.restSec)}
/** The length this rest was armed at — the ring's full turn. Idle, it is what the next rest would run for: the
 *  exercise's own rest. */
function restPlanSec(){
  const v=restState();if(v.lengthSec>0)return v.lengthSec;
  return exerciseRestSec(restExercise())}
const clampRestSec=/** @param {number} s */ s=>Math.min(REST_MAX_SEC,Math.max(REST_MIN_SEC,Math.round(s)||0));
/** The presets, and the exercise's own rest among them when it is none of them. */
/** @param {RestExercise | null | undefined} ex */
function restPresetSecs(ex){
  const secs=new Set(REST_PRESETS);
  const own=exerciseRestSec(ex);
  if(own>0)secs.add(own);
  return [...secs].sort((a,b)=>a-b)}
/** The presets as the native segmented control (#485): a hidden select is the value, the segments its face. They set
 *  this exercise's rest in the program, not the default (owner, 2026-11-04; the default is edited in Settings). An
 *  exercise with no rest of its own shows the default it inherits as chosen, and a tap on it stores it (option A). */
function renderRestPresets(){
  const host=$("#restPresets"),input=/** @type {HTMLSelectElement | null} */ ($("#restPresetInput")),cap=$("#restPresetsLabel");if(!host||!input)return;
  const ex=restExercise(),owned=!!restSlotOf(ex);
  host.hidden=!owned;if(cap)cap.hidden=!owned;
  if(!owned)return;
  const secs=restPresetSecs(ex);
  input.innerHTML=secs.map(s=>`<option value="${s}">${esc(fmtClock(s))}</option>`).join("");
  host.querySelectorAll('[role="radio"]').forEach(b=>b.remove());
  host.insertAdjacentHTML("beforeend",secs.map(s=>
    `<button type="button" role="radio" data-value="${s}" data-restpreset="${s}" aria-checked="false" tabindex="-1" aria-label="${esc(t("rest.sheet.preset_aria",{time:fmtClock(s)}))}">${esc(fmtClock(s))}</button>`).join(""));
  input.value=String(exerciseRestSec(ex));
  input.onchange=()=>chooseRestPreset(+input.value);
  if(motionWindow.RepForgeMotion?.syncNativeControls)motionWindow.RepForgeMotion.syncNativeControls(host.parentElement);
  else (/** @type {NodeListOf<HTMLButtonElement>} */ (host.querySelectorAll('[role="radio"]'))).forEach(b=>{b.onclick=()=>{input.value=/** @type {string} */ (b.dataset.value);chooseRestPreset(+/** @type {string} */ (b.dataset.value))}})}
/** Store an exercise's rest in the program: every set of the slot that carried the rest shown takes the new one, as
 *  the program editor's rest does. Only the definition changes, so the workout in progress keeps its draft. */
/** @param {RestExercise | null | undefined} ex @param {number | null} sec @param {() => boolean} isCurrent */
async function saveExerciseRest(ex,sec,isCurrent){
  if(!restSlotOf(ex)||exerciseStoredRest(ex)===sec)return false;
  const shown=exerciseStoredRest(ex);
  const proposal=cloneSnapshot(host.state),slot=restSlotOf(ex,proposal);
  if(!slot)return false;
  for(const cycle of slot.prescriptionsByCycle||[])for(const set of cycle.sets||[])
    if((set.restSeconds??null)===shown){if(sec==null)delete set.restSeconds;else set.restSeconds=sec}
  const result=await commitProposedState(proposal,storageIO,{
    preflight:()=>isCurrent()?null:{reject:true,result:{superseded:true}}});
  return!!(result?.localOk||result?.idbOk)}
let restPresetRequest=0;
const restPresetUndoSlot={/** @type {HTMLElement | null} */ el:null,/** @type {number | null} */ timer:null};
/** A preset sets this exercise's rest, and the rest on the clock restarts at it; idle, it is what the next one runs for. */
/** @param {number} sec */
async function chooseRestPreset(sec){
  unlockRestAudio();
  const s=clampRestSec(sec),ex=restExercise(),request=++restPresetRequest;
  const isCurrent=()=>request===restPresetRequest;
  await flushStorage();
  if(!isCurrent())return;
  const prevStored=ex?exerciseStoredRest(ex):null;
  const mutated=!!ex&&prevStored!==s;
  const saved=!mutated||await saveExerciseRest(ex,s,isCurrent);
  if(!isCurrent())return;
  if(!saved){toast(t("toast.program_save_failed"));renderRestPresets();paintRestSheet();return}
  if(restState().active)startRest(s);
  else{applyRest(RepForgeRestTimer.setLength(restClock,0));syncRest()}
  paintRestSheet();
  renderRestPresets();paintRestSheet();
  if(mutated){
    hideUndoToast(restPresetUndoSlot);
    showUndoToast({
      slot:restPresetUndoSlot,
      text:t("toast.rest_preset_saved",{time:fmtClock(s)}),
      undoLabel:t("common.undo"),
      className:"review-toast--rest",
      undoRole:"rest-preset-undo",
      duration:5000,
      onUndo:async()=>{
        hideUndoToast(restPresetUndoSlot);
        const undoReq=++restPresetRequest;
        const ok=await saveExerciseRest(ex,prevStored,()=>undoReq===restPresetRequest);
        if(!ok)return;
        const nextSec=prevStored??normalizeRestSec(host.state.settings.restSec);
        if(restState().active&&nextSec>0)startRest(nextSec);
        else{applyRest(RepForgeRestTimer.setLength(restClock,0));syncRest()}
        renderRestPresets();paintRestSheet();
        toast(t("toast.rest_preset_undone"))}})}}
/** The next set, for the dial: the set the Focus shelf is on, its load and reps. */
function restNextLine(){
  const card=focusCard();if(!card||!host.activeWorkoutDraft)return"";
  const base=host.prog.find(card.dataset.ex);if(!base)return"";
  const ex=sessionExercise(base),n=focusActiveSet(ex);if(!n)return"";
  const vals=setFieldVals(ex,n,recommendation(ex),hydrateWorkoutDraft(),last(ex));
  const kg=parseDec(vals.kgVal),reps=String(vals.repsVal??"").trim();
  if(!Number.isFinite(kg)||!reps)return"";
  return t("rest.sheet.next",{n,load:`${fmt(kg)} ${unitLabel()}`,reps})}
function openRestSheet(){
  const sheet=$("#restSheet"),scrim=$("#restSheetScrim");
  if(!sheet)return;
  restSheetReturn=routeInvokerControl()||document.activeElement;
  document.body.classList.add("is-sheet-open");
  openModal(sheet,{
    initialFocus:$("#restHold"),
    returnFocus:restSheetReturn,
    onEscape:closeRestSheet,
    scrim,
    delayHide:reducedMotion()?0:280
  });
  bindRestDial();
  renderRestPresets();
  paintRestSheet();
  startRestFrames();
  requestAnimationFrame(()=>{sheet.classList.add("is-open");scrim?.classList.add("is-open")})}
function closeRestSheet(){
  const sheet=$("#restSheet");
  if(!modalShown(sheet))return Promise.resolve(false);
  releaseRestDialDrag();
  restSheetReturn=null;
  return closeModal(sheet)}
/** Picking a length restarts the rest at it; idle, it only sets what the next
 *  one will run for. */
/** @param {number} sec */
function setRestLength(sec){
  const s=clampRestSec(sec);
  if(restState().active)startRest(s);
  else{applyRest(RepForgeRestTimer.setLength(restClock,s));syncRest()}
  paintRestSheet()}
/** ±30s moves the clock, not the plan — except when the nudge pushes past the
 *  length it was armed at, which becomes the new full length of the drain bar. */
/** @param {number} delta */
function nudgeRest(delta){
  if(!restState().active){setRestLength(restPlanSec()+delta);return}
  applyRest(RepForgeRestTimer.nudge(restClock,{deltaSec:delta,now:Date.now()}));
  if(restState().leftMs>0)startRestFrames();
  syncRest()}
/** Put `ms` on the running clock, with `length` as the ring's full turn. A time above zero re-arms the bell (the clock
 *  says so through its effects), so the line, the buzz and the OS notice can fire again. */
/** @param {number} ms @param {number} length */
function setRestLeftMs(ms,length){
  applyRest(RepForgeRestTimer.setRemaining(restClock,{ms,lengthSec:length,now:Date.now()}));
  if(restState().leftMs>0)startRestFrames();
  syncRest()}

/** @param {number} sec */
function setIdleRestLength(sec){
  applyRest(RepForgeRestTimer.setLength(restClock,sec));
  syncRest()}
function toggleActiveRestHold(){
  applyRest(RepForgeRestTimer.toggleHold(restClock,Date.now()));
  syncRest()}


/* ---- The rest clock's readings (rest timer redesign, owner-approved mock 2026-10-23) ----
   The rest reads the one clock (rest-timer.js): there is no second clock and nothing stored.
   It no longer takes the cue slot or the shelf's pad row; the rest tab over the shelf and the rest sheet carry it. */
/** The clock's seconds past the bell, capped where the count stops meaning anything. */
const restOverSec=()=>Math.min(REST_OVERTIME_MAX,Math.max(0,-restTimeLeftSec()));

/** @param {string | null | undefined} rawValue */
function reconcileCrossTabRest(rawValue){
  let parsed=null;
  if(typeof rawValue==="string"&&rawValue.trim()){try{parsed=JSON.parse(rawValue)}catch{parsed=null}}
  const now=Date.now();
  let nextClock=null;
  if(typeof (/** @type {any} */ (window)).RepForgeRestTimer?.reconcileRemoteRest==="function"){
    const res=(/** @type {any} */ (window)).RepForgeRestTimer.reconcileRemoteRest(restClock,parsed,now);
    nextClock=res?.state||res||null;
  }else if(!parsed||parsed.ended===true){
    if(restClock.kind!=="idle")nextClock=RepForgeRestTimer.stop().state;
  }else if(parsed.draftId&&host.activeWorkoutDraft?.draftId===parsed.draftId&&parsed.rest){
    const remote=RepForgeRestTimer.fromSnapshot(parsed.rest,now);
    if(remote)nextClock=RepForgeRestTimer.settle(remote,now).state;
  }
  if(nextClock&&nextClock!==restClock){
    restClock=nextClock;
    restReconcileTicker();
    syncRest()}}

  /** The sheet's own controls, bound once when the page wires its listeners. */
  function bindRestSheet(){
  // The sheet's one primary control: Start with no rest, else Pause or Resume.
  const restHold=$("#restHold");if(restHold)restHold.onclick=()=>{if(!restState().active)startRest();else toggleRestHold()};
  const restClose=$("#restSheetClose");if(restClose)restClose.onclick=closeRestSheet;
  const restScrim=$("#restSheetScrim");if(restScrim)restScrim.onclick=closeRestSheet;
  const restMinus=$("#restMinus");if(restMinus)restMinus.onclick=()=>nudgeRest(-REST_NUDGE);
  const restPlus=$("#restPlus");if(restPlus)restPlus.onclick=()=>nudgeRest(REST_NUDGE);
  const restReset=$("#restReset");if(restReset)restReset.onclick=resetRest;
  const restStop=$("#restStop");if(restStop)restStop.onclick=endRestFromSheet;}

  function mount(){
  const root=/** @type {Window & { __repforgeRest?: any }} */ (window);
root.__repforgeRest={
  /** Test seam: how many zero flicks have played (one per bell seen live). */
  flicks:()=>restFlickCount,
  /** Test seam: what the clock is doing. `endMs` is the deadline while it runs; `pausedMs` the held remainder. */
  state(){const v=restState();return{active:v.active,held:v.held,phase:v.phase,rang:v.rang,ticking:v.ticking,lengthSec:v.lengthSec,
    endMs:v.active&&!v.held?restClock.deadlineMs:null,pausedMs:v.held?v.leftMs:null,leftMs:v.active?v.leftMs:null}},
  /** Test seam: put the clock `ms` left, running or held (`held`), with `lengthSec` as its full turn. False when idle. */
  /** @param {number} ms @param {{ held?: boolean, lengthSec?: number }} [options] */
  setLeft(ms,{held=false,lengthSec}={}){
    if(!restState().active)return false;
    applyRest(RepForgeRestTimer.setRemaining(restClock,{ms,held,lengthSec,now:Date.now()}));
    return true},
  /** Test seam: run the clock out, `over` seconds past the bell. */
  /** @param {number} [over] */
  expire(over=0){return root.__repforgeRest.setLeft(-1-Math.max(0,Math.round(+over||0))*1000)}};
  }

  /** The workout's draft is gone on this device: its rest record goes, and a clock still running stops. */
  function dropRestForAbsentDraft(){restRecords.remove(restDraftId);if(restClock.kind!=="idle")stopRest()}
  /** Back on the page: settle a bell that passed while the tick was frozen, else write the record again. */
  function catchUpRest(){
    const v=restState();
    if(v.active&&!v.held&&v.leftMs<=0)tickRest();
    else restRecords.retry(restClock,restDraftId)}
  /** A logged set starts its rest: the armed length is cleared first, so it does not carry into this one. */
  /** @param {number} sec @param {string} exerciseId @param {string} [restKind] */
  function startRestAfterSet(sec,exerciseId,restKind){
    applyRest(RepForgeRestTimer.setLength(restClock,0));startRest(sec,exerciseId,restKind)}
  /** True when a storage event is the rest record's, which another tab changed. */
  /** @param {StorageEvent} event */
  function handleStorageEvent(event){
    if(event.key!==null&&restStorageKey&&event.key===restStorageKey){
      reconcileCrossTabRest(event.newValue);
      return true}
    return false}

  const isDragging = () => restDialDrag !== null;

  return Object.freeze({
    endWorkoutRest, dropRestForAbsentDraft, catchUpRest, startRestAfterSet, exerciseRestSec, restState,
    restClock: () => restClock, applyRest, unlockRestAudio, nudgeRest, openRestSheet, restoreRest, handleStorageEvent,
    syncRestTab, layoutRestContour, restContourPaths, REST_TAB_SHARE, REST_FILLET, bindRestSheet, mount,
    // Read by the tests only.
    startRest, stopRest, syncRest, tickRest, restLeftMs, restPlanSec, closeRestSheet, exerciseStoredRest, restExercise,
    restSlotOf, toggleRestHold, resetRest, playRestFlick,
  });
});
