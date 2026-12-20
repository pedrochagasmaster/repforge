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

  const WHEEL_ITEM_H=45;

  const WHEEL_LOAD_MAX_KG=1000;
  const WHEEL_REPS_MAX=30;
  /** The display-unit rail for Load: 0 up to the draft's ceiling (1000kg, floored
   *  to the pad step), with the field's current value included even off the grid. */
  /** @param {FocusWheelHost} host @param {number} step @param {number} current */
  function wheelLoadValues(host,step,current){
    const max=Math.floor((host.toDisplay(WHEEL_LOAD_MAX_KG)+1e-6)/step)*step;
    const count=Math.max(0,Math.round(max/step));
    const out=[];
    for(let i=0;i<=count;i++)out.push(Math.round(i*step*100)/100);
    if(Number.isFinite(current)&&current>=0&&!out.some(v=>Math.abs(v-current)<1e-6)){
      out.push(Math.round(current*100)/100);out.sort((a,b)=>a-b)}
    return out}
  /** A dumbbell ladder's rungs, with the field's current value included when it sits between them. */
  /** @param {FocusWheelHost} host @param {number[]} ladderKg @param {number} current */
  function ladderWheelValues(host,ladderKg,current){
    const out=host.ladderRungs(ladderKg);
    if(Number.isFinite(current)&&current>=0&&!out.some(v=>Math.abs(v-current)<1e-6)){
      out.push(Math.round(current*100)/100);out.sort((a,b)=>a-b)}
    return out}
  /** 1–30, with the field's current value included even outside that range. */
  /** @param {number} current */
  function wheelRepsValues(current){
    const out=[];for(let v=1;v<=WHEEL_REPS_MAX;v++)out.push(v);
    if(Number.isFinite(current)&&(current<1||current>WHEEL_REPS_MAX)&&!out.includes(Math.round(current))){
      out.push(Math.round(current));out.sort((a,b)=>a-b)}
    return out}
  /** @param {FocusWheelHost} host @param {number} v @param {FocusWheelKind} kind */
  const wheelDraftText=(host,v,kind)=>kind==="load"?host.fmt(v):String(v);
  /** @param {FocusWheelHost} host @param {number} v @param {FocusWheelKind} kind @param {string} unit */
  const wheelItemText=(host,v,kind,unit)=>kind==="load"?`${host.fmt(v)}${unit?` ${unit}`:""}`:host.fmt(v);
  /** @param {number[]} values @param {number} v */
  function wheelNearestIndex(values,v){
    let best=0,bestDiff=Infinity;
    values.forEach((val,i)=>{const d=Math.abs(val-v);if(d<bestDiff){bestDiff=d;best=i}});
    return best}
  /* The wheel itself is the motion layer's (`RepForgeMotion.mountWheel`): Pointer Events, projection, notches,
   * rubber band and the drum, all from one position. Here it reports the centred value as it moves (the spinbutton's
   * aria) and commits the value once it is still. Without the layer the rows are placed statically, and the keys and
   * the keyboard button still set the value. */
  /** @param {HTMLElement} col @param {FocusWheelDrumOptions} options @returns {FocusWheelDrum} */
  function wheelStaticDrum(col,{count,index,onRest}){
    const items=/** @type {HTMLElement[]} */ ([...col.querySelectorAll(".wheel__item")]);let at=index,lo=0,hi=-1;
    const paint=()=>{
      for(let i=lo;i<=hi;i++)items[i].style.visibility="";
      lo=Math.max(0,at-2);hi=Math.min(count-1,at+2);
      for(let i=lo;i<=hi;i++){const far=Math.abs(i-at);
        items[i].style.transform=`translateY(${(i-at)*WHEEL_ITEM_H}px) scale(${1-far*0.07})`;
        items[i].style.opacity=String(Math.max(0.2,1-far*0.22));items[i].style.visibility="visible"}};
    paint();
    return{step(to){at=Math.max(0,Math.min(count-1,to));paint();onRest(at)},halt(){},destroy(){},
      state:()=>({pos:at*WHEEL_ITEM_H,index:at,itemH:WHEEL_ITEM_H,count,moving:false,now:performance.now(),release:null,drawn:[]})}}

  /** @param {FocusWheelHost} host @param {HTMLElement} col
   * @param {Pick<FocusWheelPresentation, "kind" | "unit" | "label" | "range"> & {values: number[], index: number}} view */
  function paintWheel(host,col,{kind,unit,label,range,values,index}){
    /** @type {Element} */ (host.$("#wheelSheetTitle")).textContent=label;
    col.innerHTML=`<div class="wheel__drum">${values.map((v,i)=>{
      const inRange=kind==="reps"&&range&&v>=range.min&&v<=range.max;
      // The rows show bare numbers (the unit is in the title, as the prototype draws it); the spinbutton speaks the unit.
      return `<div class="wheel__item${inRange?" is-target":""}${i===index?" is-center":""}" data-wheel-i="${i}" data-wheel-v="${host.esc(String(v))}" aria-hidden="true">${host.esc(host.fmt(v))}</div>`}).join("")}</div>`;
    // The column is a spinbutton only while the wheel is open; closed, it is empty and hidden and names nothing.
    col.setAttribute("role","spinbutton");
    col.setAttribute("aria-label",label);
    col.setAttribute("aria-valuemin",String(values[0]));
    col.setAttribute("aria-valuemax",String(values[values.length-1]));
    col.setAttribute("aria-valuenow",String(values[index]));
    col.setAttribute("aria-valuetext",wheelItemText(host,values[index],kind,unit));}

  /** @param {FocusWheelHost} host @param {FocusWheelUi | null} ui @param {number} index */
  function paintWheelSelection(host,ui,index){
    const col=host.$("#wheelCol");if(!ui||!col)return;
    const v=ui.values[index];
    // A light detent as the band crosses each value, as the rest dial has (where the hardware has one).
    if(ui.index!=null&&ui.index!==index)navigator.vibrate?.(4);
    ui.index=index;
    col.setAttribute("aria-valuenow",String(v));
    col.setAttribute("aria-valuetext",wheelItemText(host,v,ui.kind,ui.unit));
    ui.items??=[...col.querySelectorAll(".wheel__item")];
    ui.centerEl?.classList.remove("is-center");
    ui.centerEl=ui.items[index]||null;
    ui.centerEl?.classList.add("is-center")}

  /** ArrowUp/Down step one item, PageUp/Down ten, Home/End the ends — and each
   *  commits at once, the way Done and the keyboard button do.
   *  Keeps WAI-ARIA role="spinbutton" polarity: ArrowUp increases aria-valuenow
   *  (ui.index + 1) and ArrowDown decreases it (ui.index - 1). */
  /** @param {KeyboardEvent} e @param {FocusWheelUi | null} ui
   * @param {(index: number) => void} wheelSyncAria @param {(index: number) => Promise<void>} wheelCommit
   * @param {(index: number) => void} step */
  function wheelKeydown(e,ui,wheelSyncAria,wheelCommit,step){
    if(!ui)return;
    let next=ui.index;
    if(e.key==="ArrowUp")next=ui.index+1;
    else if(e.key==="ArrowDown")next=ui.index-1;
    else if(e.key==="PageUp")next=ui.index+10;
    else if(e.key==="PageDown")next=ui.index-10;
    else if(e.key==="Home")next=0;
    else if(e.key==="End")next=ui.values.length-1;
    else return;
    e.preventDefault();
    next=Math.max(0,Math.min(ui.values.length-1,next));
    if(next===ui.index)return;
    wheelSyncAria(next);
    wheelCommit(next);
    step(next)}

  /** @param {FocusWheelHost} host */
  function createWheel(host){
    /** @type {FocusWheelUi | null} */
    let wheelUi=null;
    /** @type {FocusWheelDrum | null} */
    let wheelDrum=null;

    function mount(){
      window.__repforgeWheel={state(){
        const s=wheelDrum?.state();
        return s?{...s,values:wheelUi?wheelUi.values.slice():[]}:null}};
    }
    /** @param {number} index */
    const wheelSyncAria=index=>{paintWheelSelection(host,wheelUi,index)};

    /** The value applies through the field's own input, exactly as typing it would:
     *  the same dispatch, the same draft, the same shelf and ledger sync. */
    /** @param {number} index */
    async function wheelCommit(index){
      const ui=wheelUi;if(!ui)return;
      const v=ui.values[index];
      if(ui.lastCommitted===v)return;
      ui.lastCommitted=v;
      await ui.applyText(wheelDraftText(host,v,ui.kind))}
    /** The wheel is still: the value on the band is the value. Placing the wheel on its opening value is not a choice,
     *  so only a move off it writes (Done applies it either way). */
    /** @param {number} index */
    function wheelSettled(index){
      wheelSyncAria(index);
      if(wheelUi&&wheelUi.lastCommitted==null&&index===wheelUi.openedIndex)return;
      wheelCommit(index)}
    /** @param {number} index */
    const stepDrum=index=>{wheelDrum?.step(index)};

    /** @param {HTMLElement} col @param {FocusWheelPresentation} options */
    function render(col,{kind,unit,label,range,typed,current,ladder,step,applyText}){
      const values=kind==="load"?(ladder?ladderWheelValues(host,ladder,current):wheelLoadValues(host,step,current)):wheelRepsValues(current);
      const index=wheelNearestIndex(values,Number.isFinite(current)?current:values[0]);
      // An empty field's suggestion is what the wheel shows, so Done applies it; a typed value is already in the draft.
      wheelUi={kind,unit,values,index,applyText,lastCommitted:Number.isFinite(typed)?values[index]:null,openedIndex:index};
      paintWheel(host,col,{kind,unit,label,range,values,index});
      col.onkeydown=e=>wheelKeydown(e,wheelUi,wheelSyncAria,wheelCommit,stepDrum);}

    /** @param {HTMLElement} col */
    function mountDrum(col){
      const ui=wheelUi;if(!ui)return;
      const {values,openedIndex:index}=ui;
      wheelDrum?.destroy();
      const mount=window.RepForgeMotion?.mountWheel||wheelStaticDrum;
      wheelDrum=mount(col,{count:values.length,index,itemH:WHEEL_ITEM_H,onCentre:wheelSyncAria,onRest:wheelSettled});
      wheelSyncAria(index);}

    /** @param {() => void} handoff */
    function keyboard(handoff){
      const live=wheelUi;if(!live)return;
      // iOS raises the keyboard only for a focus made inside the tap itself (owner, iPhone, 2026-10-23): write the
      // wheel's value, give the page back its focus, and open the field's typed input now, in this handler. The sheet
      // then leaves without taking focus back to the field's button.
      wheelDrum?.halt();
      wheelCommit(live.index??0);
      handoff()}

    function settle(){
      wheelDrum?.destroy();
      const ui=wheelUi;
      const commit=ui?wheelCommit(ui.index??0):Promise.resolve();
      wheelUi=null;wheelDrum=null;
      return commit}

    /** @param {Element | null} col */
    function clearAria(col){
      if(col&&!wheelUi)for(const name of["role","aria-label","aria-valuemin","aria-valuemax","aria-valuenow","aria-valuetext"])col.removeAttribute(name)}

    return {mount,render,mountDrum,keyboard,settle,clearAria};
  }

  window.TauriferFocusMotionUi = Object.freeze({ focusMotion, travelOutline, beatsOn, settleBeats, shelfValueMove, mount, createWheel, WHEEL_ITEM_H });
})(window);
