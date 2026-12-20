/* Focus outlines and CSS motion beats (Plan 088 W4). */
(function (/** @type {FocusMotionWindow} */ window) {
  "use strict";

  /* ---- Focus motion (Plan 064 rule 11: owner picks T1, L2, L4 and M1) ----
     Everything animated here goes through `RepForgeMotion`: the travelling
     outlines through `animateIndicator`, the short beats through the classes in
     `motion-polish.css`. Nothing waits on any of it. The shelf action stays
     enabled and takes a tap on the first frame, a set logged during a travel
     commits at once, and under reduced motion (or without the runtime) the end
     state is drawn on the first frame with the same information. */
  /** The layer when it can animate, else null: the travelling outlines need the runtime. */
  function focusMotion(){
    const m=window.RepForgeMotion;
    return m&&m.available()&&!m.reducedMotion()?m:null}
  /** One outline travelling to the element that now wears it (T1 the shelf field,
   *  L2 the ledger open row). The destination keeps its own outline for the rest
   *  state; while this one is in flight the destination's is set aside, so there
   *  is one outline on screen, not two. `fromRect` is where the outline was drawn
   *  before the render moved it. */
  /** @param {Element | null | undefined} host @param {FocusMotionRect | null | undefined} fromRect @param {string} kind */
  function travelOutline(host,fromRect,kind){
    const m=focusMotion();
    if(!m||!host||!fromRect)return false;
    const ring=document.createElement("span");
    ring.className=`${kind}__ring`;ring.setAttribute("aria-hidden","true");
    host.classList.add("is-ring-travel");host.append(ring);
    const done=()=>{ring.remove();host.classList.remove("is-ring-travel")};
    m.animateIndicator(ring,fromRect).then(done,done);
    return true}
  const BEAT_CLASSES=["motion-rise","motion-value-up","motion-value-down","motion-value-fade"];
  /** The CSS beats are stylesheet-only, so they play without the runtime; the
   *  layer's single reduced-motion decision keeps them off when it is on. */
  const beatsOn=()=>!window.RepForgeMotion?.reducedMotion?.();
  /** Run one CSS beat once and leave the element at rest. A beat holds its end
   *  keyframe while it is on, which would pin the element's transform, so the
   *  class comes off the moment it finishes. */
  /** @param {Element | null | undefined} el @param {string} cls */
  function playBeat(el,cls){
    if(!el||!beatsOn())return;
    el.classList.remove(...BEAT_CLASSES);void (/** @type {HTMLElement} */ (el)).offsetWidth;
    el.classList.add(cls);
    const end=()=>el.classList.remove(cls);
    el.addEventListener("animationend",end,{once:true});
    el.addEventListener("animationcancel",end,{once:true})}
  /** A beat written into a render's markup: take it off when it ends. */
  /** @param {ParentNode} root */
  function settleBeats(root){
    root.querySelectorAll(".motion-rise").forEach(el=>{
      const end=()=>el.classList.remove("motion-rise");
      el.addEventListener("animationend",end,{once:true});
      el.addEventListener("animationcancel",end,{once:true})})}
  /** M1, the shelf value on a pad tap, is conditional on a physical phone check
   *  at logging frequency (motion-rule-11-amendment.md section 5). This is the one
   *  switch: "directional" is the owner's pick (6px, 120ms, the way the value
   *  moved), "fade" is the 80ms crossfade it falls back to, "off" plays nothing. */
  /** @type {FocusShelfValueBeat} */
  let shelfValueBeat="directional";

  /** @param {Element | null | undefined} val @param {number} dir */
  function shelfValueMove(val,dir){
    if(!val||!dir||shelfValueBeat==="off")return;
    playBeat(val,shelfValueBeat==="fade"?"motion-value-fade":dir>0?"motion-value-up":"motion-value-down")}

  function mount(){
    window.__repforgeShelfValueBeat=mode=>{if(mode==="directional"||mode==="fade"||mode==="off")shelfValueBeat=mode;return shelfValueBeat};
  }

  window.TauriferFocusMotionUi = Object.freeze({ focusMotion, travelOutline, beatsOn, settleBeats, shelfValueMove, mount });
})(window);
