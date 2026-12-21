/* Rest hand-dial and sheet controls (Plan 088 W2, W10 and W11). */
(function (root, create) {
  root.TauriferRestDialUi = Object.freeze({ create });
})(window, /** @param {RestDialHost} host */ function create(host) {
  "use strict";
  const {
    $, t, tp, restPlanSec, restState, restTimeLeftSec, setIdleRestLength,
    setRestLeftMs, startRest, toggleActiveRestHold, stopRest, closeRestSheet,
    $$, isWorkoutActive, focusCard, syncRestTip, refitFocusSoon, fitMaxSetBar, openRestSheet,
    stopRestFrames, startRestFrames, fmtClock, restOverSec, restLeftMs, reducedMotion, REST_TAB_SHARE, REST_FILLET,
    restNextLine, restPresetValue,
  } = host;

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

  const isDragging = () => restDialDrag !== null;

  return Object.freeze({
    paintRestSheet, paintRestDialSlider, bindRestDial, releaseRestDialDrag, toggleRestHold, resetRest, endRestFromSheet,
    layoutRestContour, restContourPaths, syncRestTab, paintRestTab, paintRestVisuals, playRestFlick,
    flicks: () => restFlickCount,
    isDragging,
  });
});
