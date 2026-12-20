/* Rest hand-dial and sheet controls (Plan 088 W2). */
(function (root, create) {
  root.TauriferRestDialUi = Object.freeze({ create });
})(window, /** @param {RestDialHost} host */ function create(host) {
  "use strict";
  const {
    $, t, tp, restPlanSec, restState, restTimeLeftSec, setIdleRestLength,
    setRestLeftMs, paintRestSheet, startRest, toggleActiveRestHold, stopRest, closeRestSheet,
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

  return Object.freeze({
    paintRestDialSlider, bindRestDial, releaseRestDialDrag, toggleRestHold, resetRest, endRestFromSheet,
    isDragging: () => restDialDrag !== null,
  });
});
