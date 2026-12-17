/* Exercise picker, custom exercise editor, full exercise library, and exercise preview UI (Plan 088 X5). */
(/** @param {typeof globalThis & {TauriferExerciseLibraryUi?: {create: (host: ExerciseLibraryHost) => ExerciseLibraryUiApi}}} root */ function(root,create){
  root.TauriferExerciseLibraryUi=Object.freeze({create});
})(typeof window!=="undefined"?window:globalThis,/** @param {ExerciseLibraryHost} host */ function create(host){
  "use strict";
  const {
    // state readers
    getState,getDay,isSetupEditorOpen,getRawExerciseCatalog,
    getPendingSubstitutionEvent,getOnboardingProgramEditor,
    // commands
    markCustomCreatedToast,openSheet,openModal,closeModal,toast,
    settleSubstitutionEvent,focusEntryEditorStatus,saveCustomExercise,
    deleteCustomExercise,saveTabScroll,restoreTabScroll,routePushBegin,
    showOnboardingView,renderOnboarding,returnToTab,focusRoute,
    setDayCollapsed,commitProgramEditorProposal,commitProposedState,
    updateOnboardingEditorActions,render,
    // pure helpers & domain
    $,$$,t,tOr,tOne,esc,uid,countText,cloneSnapshot,canTakeFocus,
    resolveReturnFocus,routeHeading,routeInvokerControl,routeViewEl,
    currentViewId,modalShown,reducedMotion,dayLabel,muscleLabel,muscles,
    libraryName,libraryEntry,libraryMuscleAttribution,pickableExercises,
    customExercises,isCustomLibraryId,customExerciseInUse,
    customExerciseUpsert,customExerciseRemoveOrArchive,
    customExerciseStateEqual,normalizeCustomExercises,rawExercise,
    rawCatalogObject,compareLogChronology,makeProgram,mesocycleLifecycle,
    syncEditorCanonicalIntent,programEditorProgram,programEditorSnapshot,
    // artwork helpers
    exerciseMedia,exerciseAnimation,exerciseFigure,exerciseShownNote,
    playExerciseAnimations,emptyThumb,exerciseThumb,
    // constants & services
    CUSTOM_ID_PREFIX,EXERCISE_LIBRARY,Exercise,DurableState,storageIO,
  }=host;

/* ============================================================
   Exercise picker
   One sheet, three callers: the program editor's add and change
   paths, and the log-tab substitution.
   Callers hand it a mode and a callback and get library entries
   back — they never touch the library themselves, so a movement
   arrives in a program slot the same way from every surface.
   ============================================================ */

/* Search is accent- and case-blind, and reads both languages at once: a
   Portuguese lifter still types "bench press" for a machine whose plate says
   so, and an English one still finds "supino". */
/* Folding is memoized: a keystroke re-reads 1,300 names and the whole log, and the same strings fold the same way. */
/** @type {Map<string,string>} */
const foldSearchMemo=new Map();
/** @param {unknown} s */
const foldSearch=s=>{
  const key=String(s??"");let folded=foldSearchMemo.get(key);
  if(folded===undefined){folded=key.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
    if(foldSearchMemo.size>=12000)foldSearchMemo.clear();
    foldSearchMemo.set(key,folded)}
  return folded};
const programEntryApi=/** @type {{RepForgeProgramEntry?: {MUSCLE_TOKENS?: string[], KNOWN_EQUIPMENT?: string[]}}} */(/** @type {unknown} */(window)).RepForgeProgramEntry;
const MUSCLE_TOKENS=programEntryApi?.MUSCLE_TOKENS||[];
const PICKER_EQUIPMENT=programEntryApi?.KNOWN_EQUIPMENT||[];
/* Muscle filters lifters actually think in, each covering the tokens under it. */
/** @type {readonly (readonly [string, readonly string[]])[]} */
const PICKER_MUSCLE_GROUPS=Object.freeze([
  ["chest",["Chest"]],
  ["back",["Lats","Mid/upper back","Traps"]],
  ["shoulders",["Front delts","Side delts","Rear delts"]],
  ["arms",["Biceps","Triceps","Forearms"]],
  ["legs",["Quads","Hamstrings","Glutes","Adductors","Abductors","Calves"]],
  ["core",["Abs","Obliques","Spinal erectors"]],
]);

/** @type {ExerciseLibraryPickerState|null} */
let pickerState=null;
/** @type {Element|null} */
let pickerReturn=null;
/** @type {ExerciseLibraryCustomState|null} */
let customState=null;
/** @type {Element|null} */
let customReturn=null;

/** @param {ExerciseLibraryEntry|null|undefined} e */
const exerciseSearchText=e=>{
  if(!e)return"";
  const aliases=Array.isArray(e.aliases)?e.aliases.join(" "):"";
  const eqList=pickerEquipment(e);
  const equipText=eqList.length?eqList.map(item=>`${item} ${tOr("picker.equipment."+item,"")}`).join(" "):typeof e.equipment==="string"?e.equipment:"";
  return foldSearch(`${e.name||""} ${e.namePt||""} ${aliases} ${e.primary||""} ${e.secondary||""} ${equipText}`)};
/* The bundled library carries names and art only; muscles and equipment live in
   the raw catalog. A built-in movement's equipment is read from its resistance
   groups (each one a way to load it) and folded into the picker's seven
   words: the first group is the one shown, any group counts for a filter. A
   custom entry keeps the equipment its owner gave it. */
/** @type {readonly (readonly [string, RegExp])[]} */
const PICKER_EQUIPMENT_RULES=Object.freeze([
  ["smith",/smith machine(?! functional)/i],
  ["cable",/cable|pulley|functional trainer|pulldown|crossover/i],
  ["barbell",/barbell|ez bar|trap bar|axle|safety squat|straight bar/i],
  ["dumbbell",/dumbbell/i],
  ["band",/band\b|bands\b/i],
  ["bodyweight",/bodyweight/i],
  ["machine",/machine|press|leg |extension|curl|row|assisted|multi|hack/i]]);
/** @type {Map<string,string[]>} */
const pickerEquipmentCache=new Map();
/** @param {ExerciseLibraryEntry|null|undefined} e @returns {string[]} */
function pickerEquipment(e){
  if(!e)return[];
  if(Array.isArray(e.equipment)&&e.equipment.length)return e.equipment;
  const id=String(e.id||"");
  const cached=pickerEquipmentCache.get(id);
  if(cached)return cached;
  /** @type {string[]} */
  const out=[];
  for(const groupId of rawExercise(id)?.resistanceEquipmentGroupIds||[]){
    const group=rawCatalogObject(groupId);
    const names=(group?.type==="equipment"?[group]:(group?.equipment||[]).map(rawCatalogObject))
      .filter(Boolean).map(item=>item?.name||"").concat(group?.name||"").join(" | ");
    const hit=PICKER_EQUIPMENT_RULES.find(([,re])=>re.test(names));
    if(hit&&!out.includes(hit[0]))out.push(hit[0])}
  if(getRawExerciseCatalog())pickerEquipmentCache.set(id,out);
  return out}
/** @param {ExerciseLibraryEntry|null|undefined} e */
const pickerMuscles=e=>[libraryMuscleAttribution(e,"primary"),libraryMuscleAttribution(e,"secondary")]
  .filter(Boolean).join(",").split(",").filter(Boolean);
/* Staples first: the catalog's search boost says how common a movement is, so
   "row" answers with Barbell row before its four barbell variants. */
/** @param {ExerciseLibraryEntry} a @param {ExerciseLibraryEntry} b */
const pickerOrder=(a,b)=>(b.searchBoostValue??0)-(a.searchBoostValue??0)||libraryName(a).localeCompare(libraryName(b));

/**
 * @param {ExerciseLibraryEntry} e
 * @param {string} query
 * @param {string|null} muscleGroup
 * @param {string|null} equipment
 */
function exerciseMatches(e,query,muscleGroup,equipment){
  if(equipment&&!pickerEquipment(e).includes(equipment))return false;
  if(muscleGroup){
    const group=PICKER_MUSCLE_GROUPS.find(g=>g[0]===muscleGroup);
    const tokens=pickerMuscles(e);
    if(group&&!tokens.some(x=>group[1].includes(x)))return false}
  if(!query)return true;
  const hay=exerciseSearchText(e);
  return foldSearch(query).split(/\s+/).filter(Boolean).every(w=>hay.includes(w))}

/* Library ids already in the program, and names already logged. Both float to
   the top of the list: the movement somebody wants next is usually one they
   have met before. */
function programLibraryIds(){
  /** @type {Set<string>} */
  const ids=new Set();
  for(const e of getState().program||[])if(e.libraryId)ids.add(String(e.libraryId));
  return ids}
/* What the lifter has actually trained, for promoting familiar movements in the
   picker. Library ids are the reliable half — names only match when the log was
   written in the language the picker is being read in. */
/* Committed snapshots replace the log and program arrays, so the refs for one pair are read once. */
/** @type {WeakMap<ExerciseLibraryLogRow[], {program: ExerciseLibraryProgramItem[], length: number, refs: {ids: Set<string>, names: Set<string>}}>} */
const loggedExerciseRefsMemo=new WeakMap();
function loggedExerciseRefs(){
  const state=getState();
  const log=state.log||[],program=state.program||[],held=loggedExerciseRefsMemo.get(log);
  if(held&&held.program===program&&held.length===log.length)return held.refs;
  const refs=readLoggedExerciseRefs();
  loggedExerciseRefsMemo.set(log,{program,length:log.length,refs});
  return refs}
function readLoggedExerciseRefs(){
  const state=getState();
  /** @type {Set<string>} */
  const ids=new Set();
  /** @type {Set<string>} */
  const names=new Set();
  for(const r of state.log||[]){
    if(r?.performedLibraryId)ids.add(String(r.performedLibraryId));
    if(r?.performedName)names.add(foldSearch(r.performedName));
    if(r?.name)names.add(foldSearch(r.name))}
  for(const e of state.program||[])if(e.libraryId)ids.add(String(e.libraryId));
  return{ids,names}}

/** @param {ExerciseLibraryEntry} e @param {{selected?: boolean, checkbox?: boolean}} [opts] */
function pickerRow(e,{selected=false,checkbox=false}={}){
  // Under a muscle filter the muscle that put the row there is named first.
  const focus=PICKER_MUSCLE_GROUPS.find(g=>g[0]===pickerState?.muscle)?.[1]||[];
  const rowMuscles=pickerMuscles(e);
  const shown=rowMuscles.filter(m=>focus.includes(m)).concat(rowMuscles.filter(m=>!focus.includes(m))).slice(0,2).map(muscleLabel);
  const eq=pickerEquipment(e)[0]||null;
  return `<button type="button" class="pickrow${selected?" is-selected":""}" data-pick="${esc(e.id)}"`+
    (checkbox?` role="checkbox" aria-checked="${selected?"true":"false"}"`:"")+`>`+
    exerciseThumb(e,{size:"sm"})+
    `<span class="pickrow__main">`+
      // A hyphenated word ("T-bar", "Pin-loaded") never breaks at its hyphen.
      `<span class="pickrow__name">${esc(libraryName(e)).replace(/(\S+-\S+)/g,'<span class="pickrow__nb">$1</span>')}</span>`+
      ((shown.length||eq)?`<span class="pickrow__meta">`+
        (eq?`<span class="pickrow__eq">${esc(t("picker.equipment."+eq))}</span>`:"")+
        esc((eq&&shown.length?" · ":"")+shown.join(" · "))+`</span>`:"")+
    `</span>`+
    `<span class="pickrow__tick" aria-hidden="true"></span>`+
  `</button>`}

/* The swap sheet's optional reason (Plan 071 §10), asked after the pick (refinement audit A4, owner 2026-11-01): the
   pick swaps at once, then the same sheet asks why in one tap, or Skip. None is chosen by default, and leaving the
   sheet any other way is a skip. Before, the reasons stood between the filter and the list as more of the same pills. */
const SUBSTITUTION_REASONS=Object.freeze(["equipment","preference","pain","crowded","other"]);
/** @type {Readonly<Record<string,string>>} */
const SUBSTITUTION_REASON_LABELS=Object.freeze({equipment:"picker.reason.equipment",preference:"picker.reason.preference",
  pain:"picker.reason.pain",crowded:"picker.reason.crowded",other:"picker.reason.other"});
/** @param {ExerciseLibraryEntry} entry */
function showPickerReasonStep(entry){
  const sheet=$("#exPickSheet"),list=$("#exPickList");if(!sheet||!list||!pickerState)return;
  ++pickerRenderToken;
  list.onclick=null;
  list.setAttribute("aria-busy","false");
  sheet.classList.add("is-reason-step");
  list.innerHTML=`<div class="pick__followup">`+
    `<p class="pick__followup-done">${esc(t("picker.reason_swapped",{name:libraryName(entry)}))}</p>`+
    `<div class="pick__reasons" role="group" aria-labelledby="exPickReasonsLabel">`+
      `<p class="pick__reasons-label" id="exPickReasonsLabel">${esc(t("picker.reason_label"))}</p><div class="pick__reasons-chips">`+
      (pickerState.reasons||[]).map(reason=>`<button type="button" class="pchip" data-pick-reason="${reason}">${esc(t(SUBSTITUTION_REASON_LABELS[reason]))}</button>`).join("")+
    `</div></div>`+
    `<button type="button" class="text-link pick__skip" id="exPickReasonSkip">${esc(t("picker.reason_skip"))}</button></div>`;
  list.querySelectorAll("[data-pick-reason]").forEach(node=>{
    const button=/** @type {HTMLButtonElement} */(node);
    button.onclick=async()=>{
      if(!pickerState||pickerState.reasonSaving)return;
      const active=pickerState;active.reasonSaving=true;
      list.querySelectorAll("[data-pick-reason],#exPickReasonSkip").forEach(control=>/** @type {HTMLButtonElement} */(control).disabled=true);
      const result=await settleSubstitutionEvent(button.dataset.pickReason||null);
      active.reasonSaving=false;
      if(pickerState!==active||sheet.hidden)return;
      if(result.status==="applied")closeExercisePicker();
      else{
        list.querySelectorAll("[data-pick-reason],#exPickReasonSkip").forEach(control=>/** @type {HTMLButtonElement} */(control).disabled=false);
        const message=t("entry.review.save_failed");
        const doneEl=list.querySelector(".pick__followup-done");
        if(doneEl)doneEl.textContent=message;
        toast(message,{assertive:true})}}});
  const skip=$("#exPickReasonSkip");if(skip)skip.onclick=()=>{settleSubstitutionEvent(null);closeExercisePicker()};
  const firstReason=/** @type {HTMLElement|null} */(list.querySelector("[data-pick-reason]"));
  firstReason?.focus({preventScroll:true})}
function renderPickerFilters(){
  const el=$("#exPickFilters");if(!el||!pickerState)return;
  const focused=el.contains(document.activeElement)?/** @type {HTMLElement|null} */(document.activeElement):null;
  const focusKey=focused?.matches?.(".pchip")?{filter:focused.dataset.filter,val:focused.dataset.val}:null;
  /** @param {string} kind @param {string} val @param {string} label @param {boolean} active */
  const chip=(kind,val,label,active)=>
    `<button type="button" class="pchip${active?" is-active":""}" data-filter="${kind}" data-val="${esc(val)}" aria-pressed="${active?"true":"false"}">${esc(label)}</button>`;
  const parts=[chip("clear","",t("picker.filter_all"),!pickerState.muscle&&!pickerState.equipment)];
  for(const [key] of PICKER_MUSCLE_GROUPS)
    parts.push(chip("muscle",key,t("picker.group."+key),pickerState.muscle===key));
  for(const eq of PICKER_EQUIPMENT)
    parts.push(chip("equipment",eq,t("picker.equipment."+eq),pickerState.equipment===eq));
  el.innerHTML=parts.join("");
  $$("#exPickFilters .pchip").forEach(b=>b.onclick=()=>{
    if(!pickerState)return;
    const kind=b.dataset.filter,val=b.dataset.val||null;
    if(kind==="clear"){pickerState.muscle=null;pickerState.equipment=null}
    else if(kind==="muscle")pickerState.muscle=pickerState.muscle===val?null:val;
    else pickerState.equipment=pickerState.equipment===val?null:val;
    renderPickerFilters();renderPickerList()});
  if(focusKey){
    const next=/** @type {HTMLElement|null} */(el.querySelector(`.pchip[data-filter="${CSS.escape(focusKey.filter||"")}"][data-val="${CSS.escape(focusKey.val||"")}"]`));
    next?.focus({preventScroll:true})}}

const pickerCandidates=()=>(pickerState?.extras||[]).concat(pickableExercises());
/** @param {string} id */
const pickerEntry=id=>pickerCandidates().find(e=>e.id===id)||libraryEntry(id);
const PICKER_FIRST_ROWS=40,PICKER_CHUNK_ROWS=80;
let pickerRenderToken=0;

function renderPickerList(){
  const el=$("#exPickList");if(!el||!pickerState)return;
  const {query,muscle,equipment,mode,selected,exclude}=pickerState;
  const multi=mode==="multi";
  // A quick-add tab narrows the source; typing in it searches everything,
  // because a lifter who types a name wants that name, not the tab.
  const source=pickerState.quick&&!query?libTabList(String(pickerState.tab||"")):pickerCandidates();
  /** @param {ExerciseLibraryEntry|null|undefined} e @returns {e is ExerciseLibraryEntry} */
  const matches=e=>!!e&&!exclude.has(e.id)&&exerciseMatches(e,query,muscle,equipment);
  // A caller's leading group (the swapped slot's alternates) keeps its own
  // order and is not repeated in the groups below it.
  const leading=pickerState.quick?[]:pickerState.leading.ids.map(pickerEntry).filter(matches);
  const leadingIds=new Set(leading.map(e=>e.id));
  const all=source.filter(e=>!leadingIds.has(e.id)&&matches(e));
  const inProgram=programLibraryIds(),logged=loggedExerciseRefs();
  /** @type {ExerciseLibraryEntry[]} */ const custom=[],known=[],rest=[];
  const familiar=/** @param {ExerciseLibraryEntry} e */ e=>inProgram.has(e.id)||logged.ids.has(e.id)||
    logged.names.has(foldSearch(e.name))||logged.names.has(foldSearch(e.namePt||""));
  for(const e of all){
    if(isCustomLibraryId(e.id)||e.nameOnly)custom.push(e);
    else if(familiar(e))known.push(e);
    else rest.push(e)}
  // Rank before name. Alphabetical alone answers "row" with four barbell
  // variants before plain Barbell row, and opens the library on an assisted
  // kneeling dip — the staple for a movement should lead its own results.
  // A muscle filter leads with movements that train it first-hand; ones that
  // only touch it follow.
  const focus=PICKER_MUSCLE_GROUPS.find(g=>g[0]===muscle)?.[1]||null;
  const direct=/** @param {ExerciseLibraryEntry} e */ e=>focus&&libraryMuscleAttribution(e,"primary").split(",").some(m=>focus.includes(m))?0:1;
  rest.sort((a,b)=>direct(a)-direct(b)||pickerOrder(a,b));
  const filterHead=[muscle&&t("picker.group."+muscle),equipment&&t("picker.equipment."+equipment)].filter(Boolean).join(" · ");
  /** @type {Array<{head?: string, entry?: ExerciseLibraryEntry}>} */ const items=[];
  const pushSection=/** @param {() => string} titleFn @param {ExerciseLibraryEntry[]} list */ (titleFn,list)=>{
    if(!list.length)return;
    items.push({head:`<p class="pick__section">${esc(titleFn())}</p>`});
    for(const e of list)items.push({entry:e})};
  const activePicker=pickerState;
  if(activePicker.quick&&!query){
    pushSection(()=>t("picker.tab_head."+activePicker.tab),all);
  }else{
    pushSection(()=>t(activePicker.leading.title),leading);
    pushSection(()=>t("picker.section_custom"),custom);
    pushSection(()=>t("picker.section_known"),known);
    pushSection(()=>query.trim()?t("picker.section_results",{q:query.trim()}):filterHead||t("picker.section_all"),rest);
  }
  // Render the first screenfuls synchronously and stream remaining rows per frame so typing never dumps 1,300+ nodes at once.
  const renderToken=++pickerRenderToken;
  const renderSlice=/** @param {number} start @param {number} limit */ (start,limit)=>{
    let out="",rows=0,i=start;
    while(i<items.length&&rows<limit){
      const item=items[i++];
      if(item.head){out+=item.head;continue}
      if(!item.entry)continue;
      out+=pickerRow(item.entry,{selected:selected.has(item.entry.id),checkbox:multi});
      rows++}
    return{html:out,next:i}};
  if(!items.length){
    el.innerHTML=`<p class="pick__empty">${esc(t("picker.empty",{q:query}))}</p>`;
    el.setAttribute("aria-busy","false");
  }else{
    const first=renderSlice(0,PICKER_FIRST_ROWS);
    el.innerHTML=first.html;
    let next=first.next;
    el.setAttribute("aria-busy",String(next<items.length));
    const appendChunk=()=>{
      if(!pickerState||renderToken!==pickerRenderToken||!el.isConnected||next>=items.length)return;
      const part=renderSlice(next,PICKER_CHUNK_ROWS);
      el.insertAdjacentHTML("beforeend",part.html);
      next=part.next;
      if(next>=items.length)el.setAttribute("aria-busy","false");
      else requestAnimationFrame(appendChunk)};
    if(next<items.length)requestAnimationFrame(appendChunk)}
  const clear=$("#exPickClear");if(clear)clear.hidden=!query;
  el.onclick=event=>{
    const row=event.target instanceof Element?/** @type {HTMLElement|null} */(event.target.closest?.(".pickrow[data-pick]")):null;
    if(row?.dataset.pick)choosePicked(row.dataset.pick)};
  syncPickerDone()}
function syncPickerDone(){
  const done=$("#exPickDone");if(!done||!pickerState)return;
  const n=pickerState.selected.size;
  done.textContent=pickerState.mode==="multi"&&n?t("picker.done_count",{n}):t("dialog.done")}

/** @param {string} id */
async function choosePicked(id){
  if(!pickerState||pickerState.choosing)return;
  const entry=pickerEntry(id);
  if(!entry)return;
  if(pickerState.mode==="multi"){
    const on=!pickerState.selected.has(id);
    if(on)pickerState.selected.add(id);
    else pickerState.selected.delete(id);
    // A toggle changes one row and the Done count; rebuilding the list would also drop the focus and the scroll
    // the lifter's tap left there.
    const row=$(`#exPickList .pickrow[data-pick="${CSS.escape(id)}"]`);
    if(!row)return renderPickerList();
    row.classList.toggle("is-selected",on);row.setAttribute("aria-checked",on?"true":"false");
    syncPickerDone();return}
  const active=pickerState,handler=active.onPick;
  active.choosing=true;
  active.completed=true;
  const sheet=$("#exPickSheet");if(sheet)sheet.setAttribute("aria-busy","true");
  try{
    if(handler)await handler(entry);
    // A swap that went in, with its reason to ask: the sheet stays for that one question.
    if(active.reasons&&getPendingSubstitutionEvent()&&pickerState===active){showPickerReasonStep(entry);return}
    await closeExercisePicker();focusEntryEditorStatus()}
  finally{if(pickerState===active)active.choosing=false;if(sheet)sheet.removeAttribute("aria-busy")}}

/* mode "single" fires onPick with one entry and closes; "multi" collects and
   fires once on Done with the entries in selection order. */
/** @param {ExerciseLibraryPickerOptions} [opts] */
function openExercisePicker({title=null,subtitle="",mode="single",selected=[],exclude=[],extras=[],onPick=null,
  onCancel=null,stageOnly=false,repairSeed=null,quick=false,day:dayName=null,query="",muscle=null,equipment=null,tab=null,
  leading=null,catalogOnly=false,reasons=null,returnFocus=null}={}){
  const sheet=$("#exPickSheet"),scrim=$("#exPickScrim"),search=/** @type {HTMLInputElement|null} */($("#exPickSearch"));
  if(!sheet)return;
  pickerState={query:String(query||""),muscle,equipment,mode,onPick,onCancel,stageOnly,repairSeed,completed:false,
    selected:new Set(selected.filter(Boolean).map(String)),
    exclude:new Set(exclude.filter(Boolean).map(String)),
    extras:/** @type {ExerciseLibraryEntry[]} */(extras.filter(Boolean)),
    leading:{title:leading?.title||"",ids:(leading?.ids||[]).filter(Boolean).map(String)},
    quick,day:dayName,tab:quick&&(tab&&LIB_TABS.includes(tab)?tab:"suggested"),
    reasons:Array.isArray(reasons)?reasons:null,
    // Kept so the custom-exercise detour can put this exact picker back, with
    // whatever was typed and filtered still in place.
    reopen:{title,subtitle,mode,exclude:[...exclude],extras:[...extras],onPick,onCancel,stageOnly,repairSeed,quick,day:dayName,leading,catalogOnly,reasons,returnFocus}};
  pickerReturn=returnFocus||routeInvokerControl()||document.activeElement;
  sheet.classList.remove("is-reason-step");
  const titleEl=$("#exPickTitle");if(titleEl)titleEl.textContent=title||t("picker.title");
  const sub=$("#exPickFor");if(sub)sub.textContent=subtitle||"";
  if(search)search.value=pickerState.query;
  const done=$("#exPickDone");
  if(done)done.classList.toggle("hidden",mode!=="multi");
  const tabs=$("#exPickTabs");if(tabs)tabs.classList.toggle("hidden",!quick);
  const full=$("#exPickFull");if(full)full.classList.toggle("hidden",!quick);
  const custom=$("#exPickCustom");if(custom)custom.classList.toggle("hidden",isSetupEditorOpen()||catalogOnly);
  if(quick)renderQuickTabs();
  renderPickerFilters();renderPickerList();
  // The sheet takes focus, not the search box: focusing an input raises the
  // software keyboard, which covers half the phone before the lifter has asked
  // to type — and browsing the list is the common move, typing the rarer one.
  // The dialog element carries tabindex="-1" so it can hold focus without
  // joining the tab order, and Tab from it lands on the sheet's first control.
  openSheet(sheet,{initialFocus:sheet,returnFocus:pickerReturn,onEscape:closeExercisePicker,scrim})}

function closeExercisePicker(){
  const sheet=$("#exPickSheet");
  if(!modalShown(sheet))return Promise.resolve(false);
  ++pickerRenderToken;
  const active=pickerState,notifyCancel=!!active&&!active.choosing&&!active.completed&&typeof active.onCancel==="function";
  // Closing on the reason question by any other way than a reason is a skip.
  settleSubstitutionEvent(null);
  pickerReturn=null;
  return closeModal(sheet).then(result=>{if(notifyCancel&&active.onCancel)active.onCancel();return result})}

async function confirmPickerSelection(){
  if(!pickerState||pickerState.mode!=="multi"||pickerState.choosing)return;
  const active=pickerState,handler=active.onPick;
  const picked=[...active.selected].map(pickerEntry).filter(Boolean);
  active.choosing=true;
  active.completed=true;
  try{if(handler)await handler(picked);await closeExercisePicker()}
  finally{if(pickerState===active)active.choosing=false}}

function pickerResumeOptions(){
  if(!pickerState)return null;
  return Object.assign({},pickerState.reopen,{query:pickerState.query,muscle:pickerState.muscle,
    equipment:pickerState.equipment,tab:pickerState.tab||null,selected:[...pickerState.selected]})}

/* ---- custom exercise editor ---- */

/* Reachable editing, which the definition needs to be manageable at all: the
   sheet always supported an existing entry, but nothing ever passed one. */
/** @param {string} id */
function editCustomExercise(id){
  const entry=customExercises().find(e=>e.id===id);
  if(!entry)return;
  const reopen=libraryResumeOptions();
  openCustomExerciseSheet({entry,handoff:!!libFlow,
    onCancel:()=>{if(reopen)openLibrary(reopen)},
    onSave:()=>{if(reopen)openLibrary(reopen);else if(pickerState)renderPickerList()}})}

function renderCustomChips(){
  if(!customState)return;
  const groups=["#exCustomEquip","#exCustomPrimary","#exCustomSecondary"];
  const activeEl=document.activeElement instanceof HTMLElement?document.activeElement:null;
  const focusedGroup=groups.find(sel=>$(sel)?.contains(activeEl));
  const focusedVal=focusedGroup&&activeEl?.matches?.(".pchip")?activeEl.dataset.val:null;
  /** @param {string} val @param {string} label @param {boolean} active */
  const chip=(val,label,active)=>
    `<button type="button" class="pchip${active?" is-active":""}" data-val="${esc(val)}" aria-pressed="${active?"true":"false"}">${esc(label)}</button>`;
  const eq=$("#exCustomEquip");
  if(eq){
    eq.innerHTML=PICKER_EQUIPMENT.map(x=>chip(x,t("picker.equipment."+x),!!customState?.equipment.has(x))).join("");
    $$("#exCustomEquip .pchip").forEach(b=>b.onclick=()=>{
      if(!customState)return;
      const v=b.dataset.val||"";
      customState.equipment.has(v)?customState.equipment.delete(v):customState.equipment.add(v);
      renderCustomChips()})}
  /** @type {Array<[string, "primary"|"secondary"]>} */
  const muscleGroups=[["#exCustomPrimary","primary"],["#exCustomSecondary","secondary"]];
  for(const [sel,key] of muscleGroups){
    const box=$(sel);if(!box)continue;
    // A muscle already on the other side reads as taken; tapping it still moves it here.
    const otherKey=key==="primary"?"secondary":"primary";
    const other=customState[otherKey];
    box.innerHTML=MUSCLE_TOKENS.map(m=>chip(m,muscleLabel(m),!!customState?.[key].has(m))
      .replace('class="pchip"',other.has(m)?'class="pchip is-taken"':'class="pchip"')).join("");
    $$(`${sel} .pchip`).forEach(b=>b.onclick=()=>{
      if(!customState)return;
      const v=b.dataset.val||"";
      if(customState[key].has(v))customState[key].delete(v);
      else{customState[key].add(v);
        // A muscle cannot be both; picking a side moves it.
        customState[otherKey].delete(v)}
      renderCustomChips()})}
  // A group flagged on save is cleared as soon as it holds a choice.
  if(customState.equipment.size)eq?.removeAttribute("aria-invalid");
  if(customState.primary.size)$("#exCustomPrimary")?.removeAttribute("aria-invalid");
  if(focusedGroup&&focusedVal!=null){
    const next=$(`${focusedGroup} .pchip[data-val="${CSS.escape(focusedVal)}"]`);
    next?.focus({preventScroll:true})}}

/** A required chip group left empty on save is marked where it is: invalid, brought into view, its first chip focused.
 * @param {string} sel */
function flagCustomChipGroup(sel){
  const box=$(sel);if(!box)return;
  box.setAttribute("aria-invalid","true");
  box.scrollIntoView?.({block:"nearest"});
  const firstChip=/** @type {HTMLElement|null} */(box.querySelector(".pchip"));
  firstChip?.focus({preventScroll:true})}

/** @param {ExerciseLibraryCustomState} active @param {string} phase */
function setCustomExercisePhase(active,phase){
  if(customState!==active)return false;
  const wasBusy=["saving","deleting","archiving","recovering","canceling"].includes(active.phase);
  const busy=["saving","deleting","archiving","recovering","canceling"].includes(phase);
  const sheet=$("#exCustomSheet");
  if(!wasBusy&&busy&&sheet?.contains(document.activeElement))active.busyFocus=document.activeElement;
  active.phase=phase;
  if(sheet)sheet.dataset.phase=phase;
  if(busy)sheet?.setAttribute("aria-busy","true");
  else sheet?.removeAttribute("aria-busy");
  const form=$("#exCustomSheet .custom__form");if(form)form.inert=busy;
  const save=$("#exCustomSave");
  if(save){const key=phase==="saving"?"custom.saving":phase==="canceling"?"custom.closing":
    phase==="recovering"?active.mutationOperation==="archive"?"custom.finishing_archive":
      active.mutationOperation==="delete"?"custom.finishing_delete":"custom.finishing_save":"dialog.save";
    save.dataset.i18n=key;save.textContent=t(key)}
  for(const selector of ["#exCustomSave","#exCustomCancel","#exCustomDelete"]){
    const button=/** @type {HTMLButtonElement|null} */($(selector));if(button)button.disabled=busy}
  const del=$("#exCustomDelete");
  if(del&&active.deleteAction){
    const pending=phase==="deleting"||phase==="archiving"||phase==="recovering";
    const key=pending&&active.mutationOperation==="archive"?"custom.archiving":
      pending&&active.mutationOperation==="delete"?"custom.deleting":active.deleteAction;
    del.dataset.i18n=key;del.textContent=t(key)}
  const recovery=$("#exCustomRecovery"),status=$("#exCustomRecoveryStatus");
  const recovering=phase==="recovering";
  if(recovery)recovery.hidden=!recovering;
  if(status){status.textContent=recovering?t(active.recoveryStatusKey||"custom.finishing_save"):"";
    status.setAttribute("aria-live","polite")}
  const retry=/** @type {HTMLButtonElement|null} */($("#exCustomRecoveryRetry"));
  if(retry){retry.hidden=!recovering||!active.recoveryNeedsAction;
    retry.disabled=!active.recoveryNeedsAction||active.recoveryAttempt}
  const reload=$("#exCustomRecoveryReload");if(reload)reload.hidden=!recovering||!active.recoveryNeedsAction;
  if(!busy&&phase==="editing"&&wasBusy&&active.busyFocus instanceof HTMLElement&&active.busyFocus.isConnected){
    try{active.busyFocus.focus({preventScroll:true})}catch{try{active.busyFocus.focus()}catch{}}
    active.busyFocus=null}
  return true}

/* stageOnly builds a definition without writing it. Import review consumes the
   raw entry; Share repair consumes the explicit provenance handoff below, but
   neither flow writes durable state before its final commit. */
/** @param {ExerciseLibraryCustomSheetOptions} [opts] */
function openCustomExerciseSheet({entry=null,onSave=null,onCancel=null,handoff=false,stageOnly=false,repairHandoff=false}={}){
  const sheet=$("#exCustomSheet"),scrim=$("#exCustomScrim"),name=/** @type {HTMLInputElement|null} */($("#exCustomName"));
  if(!sheet)return;
  const entryId=entry?.id||null;
  const inUse=entryId?customExerciseInUse(entryId):false;
  const sourceEntry=entryId&&entry?cloneSnapshot(/** @type {ExerciseLibraryEntry} */(entry)):null;
  customState={id:entryId,sourceEntry,onSave,stageOnly,repairHandoff,
    phase:"editing",duplicateAcknowledgedId:null,mutationId:null,mutationOperation:null,
    pendingMutation:null,recoveryAttempt:false,recoveryNeedsAction:false,recoveryStatusKey:null,busyFocus:null,
    deleteAction:entryId?(inUse?"custom.archive":"custom.delete"):null,
    deleteOperation:entryId?(inUse?"archive":"delete"):null,
    // Empty for a new definition: defaulting every custom exercise to Machine
    // quietly mislabels dumbbell and cable work the wizard then filters on.
    equipment:new Set(Array.isArray(entry?.equipment)?entry.equipment:[]),
    primary:new Set(String(entry?.primary||"").split(",").filter(Boolean)),
    secondary:new Set(String(entry?.secondary||"").split(",").filter(Boolean))};
  setCustomExercisePhase(customState,"editing");
  customReturn=routeInvokerControl()||document.activeElement;
  if(name)name.value=entry?.name||"";
  setCustomNameError(null);
  for(const sel of ["#exCustomEquip","#exCustomPrimary"])$(sel)?.removeAttribute("aria-invalid");
  const notes=/** @type {HTMLTextAreaElement|null} */($("#exCustomNotes"));if(notes)notes.value=entry?.notes||"";
  const del=$("#exCustomDelete");
  if(del){const action=inUse?"custom.archive":"custom.delete";
    del.classList.toggle("hidden",!entryId);del.dataset.i18n=action;del.textContent=t(action)}
  const used=$("#exCustomInUse");
  if(used)used.classList.toggle("hidden",!(entryId&&inUse));
  customState.onCancel=onCancel;
  renderCustomChips();
  document.body.classList.add("is-sheet-open");
  // handoff lets this open over the picker: openModal stands the picker down
  // rather than refusing a second modal.
  openModal(sheet,{initialFocus:name,returnFocus:customReturn,onEscape:cancelCustomExerciseSheet,scrim,
    handoff,delayHide:reducedMotion()?0:280});
  requestAnimationFrame(()=>{sheet.classList.add("is-open");scrim?.classList.add("is-open")})}

function closeCustomExerciseSheet(){
  const sheet=$("#exCustomSheet");
  if(!modalShown(sheet))return Promise.resolve(false);
  customReturn=null;
  return closeModal(sheet)}
/* Backing out of the custom form returns to the picker it came from, with the
   search and any multi-selection intact. Dropping the lifter back to the
   program instead would throw away a browse they never finished. */
async function cancelCustomExerciseSheet(){
  const active=customState;
  if(!active||active.phase!=="editing")return;
  const back=active.onCancel;
  setCustomExercisePhase(active,"canceling");
  await closeCustomExerciseSheet();
  if(customState!==active)return;
  setCustomExercisePhase(active,"finished");
  if(back)await back()}

/** @param {ExerciseLibraryMutationResult|null|undefined} result */
function customExerciseMutationSucceeded(result){
  return result?.committed===true&&result?.settled===true}
/** @param {ExerciseLibraryMutationResult|null|undefined} result */
function customExerciseMutationNeedsRecovery(result){
  return result?.status==="partial"||result?.status==="deferred"||
    result?.recoveryPending===true||result?.finalizationPending===true||
    result?.pendingJournalCleanup===true}
/** @param {ExerciseLibraryState} snapshot @param {ExerciseLibraryCustomMutation} mutation */
function customExerciseMutationMatches(snapshot,mutation){
  const current=customExercises(snapshot).find(value=>value.id===mutation.id)||null;
  if(mutation.operation==="delete")return current===null&&!customExerciseInUse(mutation.id,snapshot);
  if(!current)return false;
  if(mutation.operation==="archive"){
    if(current.archived!==true)return false;
    const expected=cloneSnapshot(mutation.entry),actual=cloneSnapshot(current);
    if(expected)delete expected.archived;
    delete actual.archived;
    return customExerciseStateEqual(actual,expected)}
  return customExerciseStateEqual(current,mutation.entry)}
/** @param {{head: ExerciseLibraryState, journal?: {customMutationIntent?: {version?: number, operation?: string, id?: string, entry?: ExerciseLibraryEntry}} | null}} ctx */
function resolveCustomMutationIntent({head,journal}){
  const intent=journal?.customMutationIntent;
  if(intent?.version!==1||intent.operation!=="delete"||!isCustomLibraryId(intent.id)||
    !intent.id||intent.entry?.id!==intent.id)return{ok:false,code:"custom_mutation_intent_invalid"};
  const id=intent.id,source=normalizeCustomExercises([intent.entry])[0];
  if(!source||source.id!==id)return{ok:false,code:"custom_mutation_intent_invalid"};
  const current=customExercises(head).find(value=>value.id===id)||null;
  const referenced=customExerciseInUse(id,head);
  let snapshot=cloneSnapshot(head),mode="delete";
  if(referenced){
    mode="preserve-used";
    if(!current)snapshot=customExerciseUpsert(snapshot,source);
  }else if(current&&!customExerciseStateEqual(current,source)){
    // A concurrent edit owns the newer definition. The older Delete intent
    // must not erase it, even when the ID has not gained a reference.
    mode="preserve-changed";
  }else if(current){
    snapshot=customExerciseRemoveOrArchive(snapshot,id,"delete");
  }
  const expected=current&&!referenced&&!customExerciseStateEqual(current,source)
    ?cloneSnapshot(current):null;
  return{ok:true,snapshot,
    code:mode==="preserve-used"?"custom_delete_became_used":
      mode==="preserve-changed"?"custom_delete_changed_elsewhere":null,
    verify:/** @param {ExerciseLibraryState} value */ value=>{
      const actual=customExercises(value).find(entry=>entry.id===id)||null;
      if(mode==="preserve-used")return actual
        ?{ok:true}:{ok:false,code:"custom_delete_definition_missing"};
      if(mode==="preserve-changed")return customExerciseStateEqual(actual,expected)
        ?{ok:true}:{ok:false,code:"custom_delete_newer_definition_changed"};
      return!actual&&!customExerciseInUse(id,value)
        ?{ok:true}:{ok:false,code:"custom_delete_not_safe"};
    }}
}
/** @param {{snapshot: ExerciseLibraryState, journal?: {customMutationRecovery?: {version?: number, operation?: string, id?: string}} | null, mutation: ExerciseLibraryCustomMutation, stage?: string}} ctx */
function customExerciseDeleteRecovery({snapshot,journal,mutation,stage}){
  if(mutation.operation!=="delete")return null;
  const marker=journal?.customMutationRecovery;
  if(stage==="journal")
    return marker?.operation==="delete"&&marker.id===mutation.id?{owned:true}:null;
  const referenced=customExerciseInUse(mutation.id,snapshot);
  const current=customExercises(snapshot).find(value=>value.id===mutation.id)||null;
  if(!referenced&&!current&&marker?.id!==mutation.id)return null;
  const entry=current||(mutation.entry?normalizeCustomExercises([mutation.entry])[0]:null);
  if(!entry||entry.id!==mutation.id)return null;
  const candidate=current?snapshot:customExerciseUpsert(snapshot,entry);
  return{
    snapshot:candidate,
    code:referenced?"custom_delete_became_used":"custom_delete_changed_elsewhere",
    journalMarker:{version:1,operation:"delete",id:mutation.id},
    verify:/** @param {ExerciseLibraryState} value */ value=>({ok:customExercises(value).some(item=>item.id===mutation.id)})
  }}
/**
 * @param {ExerciseLibraryCustomState} active
 * @param {ExerciseLibraryCustomMutation} mutation
 * @param {ExerciseLibraryState|undefined} snapshot
 * @param {string|null|undefined} code
 */
function returnCustomDeleteToEditing(active,mutation,snapshot,code){
  if(!snapshot)return false;
  const entry=customExercises(snapshot).find(value=>value.id===mutation.id);
  if(!entry)return false;
  const inUse=customExerciseInUse(mutation.id,snapshot);
  active.sourceEntry=cloneSnapshot(entry);
  active.equipment=new Set(Array.isArray(entry.equipment)?entry.equipment:[]);
  active.primary=new Set(String(entry.primary||"").split(",").filter(Boolean));
  active.secondary=new Set(String(entry.secondary||"").split(",").filter(Boolean));
  active.deleteAction=inUse?"custom.archive":"custom.delete";
  active.deleteOperation=inUse?"archive":"delete";
  active.mutationOperation=null;
  active.mutationId=null;
  active.pendingMutation=null;
  active.recoveryAttempt=false;
  active.recoveryNeedsAction=false;
  active.recoveryStatusKey=null;
  const name=/** @type {HTMLInputElement|null} */($("#exCustomName"));if(name)name.value=entry.name||"";
  const notes=/** @type {HTMLTextAreaElement|null} */($("#exCustomNotes"));if(notes)notes.value=entry.notes||"";
  renderCustomChips();
  $("#exCustomInUse")?.classList.toggle("hidden",!inUse);
  setCustomExercisePhase(active,"editing");
  if(inUse)toast(t("toast.custom_became_used"));
  else if(code==="custom_delete_changed_elsewhere")toast(t("toast.custom_changed"));
  return true}
/** @param {ExerciseLibraryCustomState} active @param {ExerciseLibraryCustomMutation} mutation */
async function recoverCustomExerciseMutation(active,mutation){
  if(customState!==active)return false;
  active.pendingMutation=mutation;
  active.recoveryAttempt=true;active.recoveryNeedsAction=false;
  active.recoveryStatusKey=mutation.operation==="archive"?"custom.finishing_archive":
    mutation.operation==="delete"?"custom.finishing_delete":"custom.finishing_save";
  setCustomExercisePhase(active,"recovering");
  /** @type {ExerciseLibraryMutationResult|null} */
  let receipt=null;
  try{receipt=await DurableState.settleCustomExerciseMutation({
    pendingJournalId:mutation.pendingJournalId,
    verify:({snapshot})=>customExerciseMutationMatches(snapshot,mutation)
      ?{ok:true}
      :{ok:false,code:mutation.operation==="delete"&&customExerciseInUse(mutation.id,snapshot)
        ?"custom_delete_became_used":"custom_settlement_mismatch"},
    recover:context=>customExerciseDeleteRecovery({...context,mutation})
  })}catch{}
  if(customState!==active)return false;
  if(typeof receipt?.pendingJournalId==="string")mutation.pendingJournalId=receipt.pendingJournalId;
  if(customExerciseMutationSucceeded(receipt))return true;
  if(receipt?.semanticRecovery===true&&
    (receipt.code==="custom_delete_became_used"||receipt.code==="custom_delete_changed_elsewhere")&&
    returnCustomDeleteToEditing(active,mutation,receipt.head,receipt.code))return false;
  active.recoveryAttempt=false;active.recoveryNeedsAction=true;
  active.recoveryStatusKey="custom.recovery.unresolved";
  setCustomExercisePhase(active,"recovering");
  $("#exCustomRecoveryRetry")?.focus();
  return false}
async function retryCustomExerciseRecovery(){
  const active=customState;
  if(!active||active.phase!=="recovering"||active.recoveryAttempt||!active.pendingMutation)return;
  const mutation=active.pendingMutation;
  const settled=await recoverCustomExerciseMutation(active,mutation);
  if(settled)await finishCustomExerciseMutation(active,{operation:mutation.operation,entry:mutation.entry})}
/** @param {ExerciseLibraryCustomState} active @param {{operation: "create"|"edit"|"delete"|"archive", entry: ExerciseLibraryEntry|null}} outcome */
async function finishCustomExerciseMutation(active,{operation,entry}){
  await closeCustomExerciseSheet();
  if(customState!==active)return;
  setCustomExercisePhase(active,"finished");
  const message=operation==="create"?"toast.custom_created":
    operation==="edit"?"toast.custom_saved":
    operation==="archive"?"toast.custom_archived":"toast.custom_deleted";
  toast(t(message));
  if(operation==="create")markCustomCreatedToast();
  if(operation==="delete"||operation==="archive"){
    if(libFlow)renderLibrary();else if(pickerState)renderPickerList();
    return}
  if(active.onSave&&entry)await active.onSave(entry);
  else if(pickerState)renderPickerList()}

/** The name field carries its own error (R7 J-21): focus, aria-invalid and a note linked by aria-describedby, not a toast alone. */
const CUSTOM_NAME_ERROR_ID="exCustomNameError";
/** @param {string|null} message */
function setCustomNameError(message){
  const input=$("#exCustomName");if(!input)return;
  let note=document.getElementById(CUSTOM_NAME_ERROR_ID);
  if(!message){
    input.removeAttribute("aria-invalid");
    if(input.getAttribute("aria-describedby")===CUSTOM_NAME_ERROR_ID)input.removeAttribute("aria-describedby");
    note?.remove();return}
  if(!note){
    note=document.createElement("p");note.id=CUSTOM_NAME_ERROR_ID;note.className="custom__error";note.setAttribute("role","alert");
    (input.closest("label")||input).after(note)}
  note.textContent=message;
  input.setAttribute("aria-invalid","true");input.setAttribute("aria-describedby",CUSTOM_NAME_ERROR_ID);
  try{input.focus()}catch{}}
async function saveCustomExerciseSheet(){
  const active=customState;
  if(!active||active.phase!=="editing")return;
  const nameInput=/** @type {HTMLInputElement|null} */($("#exCustomName"));
  const notesInput=/** @type {HTMLTextAreaElement|null} */($("#exCustomNotes"));
  const name=String(nameInput?.value||"").trim();
  if(!name){setCustomNameError(t("toast.custom_needs_name"));return}
  if(!active.id){
    const twin=pickableExercises().find(e=>foldSearch(libraryName(e))===foldSearch(name)||foldSearch(e.name)===foldSearch(name));
    if(twin&&twin.id!==active.duplicateAcknowledgedId){
      // Offer what already exists before minting a near-identical second copy.
      if(confirm(t("confirm.custom_duplicate",{name:libraryName(twin)}))){
        const handler=active.onSave;
        setCustomExercisePhase(active,"saving");
        await closeCustomExerciseSheet();
        if(customState!==active)return;
        if(handler)await handler(active.repairHandoff
          ? {entry:twin,stagedCustomDefinition:null}
          : twin);
        setCustomExercisePhase(active,"finished");
        return}
      active.duplicateAcknowledgedId=twin.id}}
  // Equipment and a primary muscle are what make the definition usable: the
  // wizard filters on one and the volume audit groups by the other. Exact
  // duplicates above reuse their trusted definition instead of requiring the
  // custom form to restate those facts.
  if(!active.equipment.size){flagCustomChipGroup("#exCustomEquip");toast(t("toast.custom_needs_equipment"));return}
  if(!active.primary.size){flagCustomChipGroup("#exCustomPrimary");toast(t("toast.custom_needs_primary"));return}
  const editing=!!active.id;
  const operation=editing?"edit":"create";
  const handler=active.onSave;
  if(!active.mutationId)active.mutationId=active.id||`${CUSTOM_ID_PREFIX}${uid()}`;
  active.mutationOperation=operation;
  setCustomExercisePhase(active,"saving");
  if(active.stageOnly){
    const staged=normalizeCustomExercises([{id:active.id||`${CUSTOM_ID_PREFIX}${uid()}`,name,
      equipment:[...active.equipment],
      primary:[...active.primary].join(","),
      secondary:[...active.secondary].join(","),
      notes:String(notesInput?.value||"").trim()}])[0];
    await closeCustomExerciseSheet();
    if(customState!==active)return;
    if(handler&&staged){
      const choice=active.repairHandoff
        ? {entry:active.id?active.sourceEntry||staged:staged,
          stagedCustomDefinition:active.id?null:staged}
        : staged;
      await handler(choice);
    }
    setCustomExercisePhase(active,"finished");
    return}
  let saved;
  try{saved=await saveCustomExercise({id:active.mutationId,name,
    equipment:[...active.equipment],
    primary:[...active.primary].join(","),
    secondary:[...active.secondary].join(","),
    notes:String(notesInput?.value||"").trim()},storageIO,
    {expectedEntry:editing?active.sourceEntry:null})}
  catch{setCustomExercisePhase(active,"editing");toast(t("toast.custom_save_failed"));return}
  if(customState!==active)return;
  const {result,entry}=saved;
  if(customExerciseMutationSucceeded(result)){
    await finishCustomExerciseMutation(active,{operation,entry});return}
  if(customExerciseMutationNeedsRecovery(result)){
    const settled=await recoverCustomExerciseMutation(active,{operation,id:active.mutationId,entry,
      pendingJournalId:result?.pendingJournalId||null});
    if(settled)await finishCustomExerciseMutation(active,{operation,entry});
    return}
  setCustomExercisePhase(active,"editing");
  toast(t(result?.code==="custom-exercise-changed"?"toast.custom_changed":"toast.custom_save_failed"))}

async function deleteCustomExerciseSheet(){
  const active=customState;
  if(!active?.id||active.phase!=="editing")return;
  const operation=active.deleteOperation||"delete";
  active.mutationOperation=operation;
  setCustomExercisePhase(active,operation==="archive"?"archiving":"deleting");
  let result;
  try{result=await deleteCustomExercise(active.id,storageIO,
    {action:operation,expectedEntry:active.sourceEntry})}
  catch{setCustomExercisePhase(active,"editing");toast(t("toast.custom_save_failed"));return}
  if(customState!==active)return;
  if(!result){setCustomExercisePhase(active,"editing");toast(t("toast.custom_in_use"));return}
  if(customExerciseMutationSucceeded(result)){
    await finishCustomExerciseMutation(active,{operation,entry:active.sourceEntry});
    return}
  if(customExerciseMutationNeedsRecovery(result)){
    const settled=await recoverCustomExerciseMutation(active,{operation,id:active.id,
      entry:active.sourceEntry,pendingJournalId:result.pendingJournalId||null});
    if(settled)await finishCustomExerciseMutation(active,{operation,entry:active.sourceEntry});
    return}
  setCustomExercisePhase(active,"editing");
  if(result.code==="custom-exercise-became-used"){
    active.deleteOperation="archive";active.deleteAction="custom.archive";
    active.mutationOperation=null;
    const deleteButton=$("#exCustomDelete");
    if(deleteButton){deleteButton.dataset.i18n=active.deleteAction;deleteButton.textContent=t(active.deleteAction)}
    $("#exCustomInUse")?.classList.remove("hidden");
    toast(t("toast.custom_became_used"));return}
  toast(t(result?.code==="custom-exercise-changed"?"toast.custom_changed":"toast.custom_save_failed"))}

/* ============================================================
   The library flow
   One controller behind three surfaces: the quick-add sheet on a
   training day, the full browse page it opens into, and the
   configuration step that follows a multi-selection. The picker
   sheet keeps serving the single-pick jobs (change, substitute)
   — this is the "add to my program" path, where
   choosing several at once and setting their sets afterwards is
   what a lifter actually does.
   ============================================================ */

const LIB_TABS=["suggested","recent","yours"];
const LIB_PAGE_TABS=["search","browse","yours"];
/** @type {ExerciseLibraryFlow|null} */
let libFlow=null;
/** @type {Element|null} */
let libReturn=null;
/** @type {ExerciseLibraryPreviewState|null} */
let previewState=null;

/* What this day is short of. A day that already has two chest presses does not
   need a third suggested; one with no back work does. Ranked so the staple for
   an uncovered pattern leads. */
/** @param {string} dayName @param {number} [limit] */
function suggestedForDay(dayName,limit=6){
  const onDay=programEditorProgram().forDay(dayName);
  const have=new Set(onDay.map(e=>e.libraryId).filter(Boolean));
  /** @type {Set<string>} */
  const covered=new Set();
  for(const e of onDay)for(const m of muscles(e.primary))covered.add(m);
  /** @type {Array<{e: ExerciseLibraryEntry, score: number}>} */
  const scored=[];
  for(const e of EXERCISE_LIBRARY){
    if(have.has(e.id))continue;
    const prim=muscles(e.primary);
    const fresh=prim.some(m=>!covered.has(m));
    scored.push({e,score:(fresh?0:1)*100+(e.rank??50)})}
  scored.sort((a,b)=>a.score-b.score||libraryName(a.e).localeCompare(libraryName(b.e)));
  return scored.slice(0,limit).map(x=>x.e)}

/* Most recently trained first, so the movements a lifter keeps coming back to
   are the ones they see. Reads library ids, which survive a language change. */
/** @param {number} [limit] */
function recentExercises(limit=8){
  const state=getState();
  /** @type {ExerciseLibraryEntry[]} */
  const seen=[];
  /** @type {Set<string>} */
  const ids=new Set();
  const log=[...(state.log||[])].sort((a,b)=>compareLogChronology(b,a));
  /** @param {string|undefined} id */
  const add=id=>{if(!id||ids.has(id))return;const entry=libraryEntry(id);if(!entry)return;ids.add(id);seen.push(entry)};
  for(const r of log){
    if(seen.length>=limit)break;
    if(r.performedLibraryId)add(r.performedLibraryId)}
  for(const e of state.program||[]){if(seen.length>=limit)break;add(e.libraryId)}
  return seen.slice(0,limit)}

const yourExercises=()=>customExercises().filter(e=>!e.archived);

/** @param {string} tab @param {{page?: boolean}} [opts] */
function libTabList(tab,{page=false}={}){
  void page;
  if(tab==="yours")return yourExercises();
  if(tab==="recent")return recentExercises();
  if(tab==="suggested")return suggestedForDay(libFlow?.day||getDay());
  return pickableExercises()}

/* ---- quick add ---- */

function renderQuickTabs(){
  const el=$("#exPickTabs");if(!el||!pickerState?.quick)return;
  el.classList.remove("hidden");
  el.innerHTML=LIB_TABS.map(tab=>
    `<button type="button" role="tab" class="picktab${pickerState?.tab===tab?" is-active":""}" `+
    `aria-selected="${pickerState?.tab===tab?"true":"false"}" data-tab="${tab}">${esc(t("picker.tab."+tab))}</button>`).join("");
  $$("#exPickTabs .picktab").forEach(b=>b.onclick=()=>{if(!pickerState)return;pickerState.tab=b.dataset.tab||"suggested";renderQuickTabs();renderPickerList()})}

/* ---- full library page ---- */

/** @param {Array<string|[string, ExerciseLibraryConfig|null]>|undefined} selected */
function librarySelectionMap(selected){
  /** @type {Map<string, ExerciseLibraryConfig|null>} */
  const out=new Map();
  for(const item of Array.isArray(selected)?selected:[]){
    /** @type {[string, ExerciseLibraryConfig|null]} */
    const pair=Array.isArray(item)?item:[item,null];
    const id=String(pair[0]||"");if(!id)continue;
    out.set(id,pair[1]?cloneSnapshot(pair[1]):null)}
  return out}
function libraryResumeOptions(){
  if(!libFlow)return null;
  return{day:libFlow.day,tab:libFlow.tab,query:libFlow.query,muscle:libFlow.muscle,
    equipment:libFlow.equipment,step:libFlow.step,editorScope:libFlow.editorScope,
    selected:[...libFlow.selected.entries()].map(cloneSnapshot)}}
/** @param {ExerciseLibraryOpenOptions} [opts] */
function openLibrary({day:dayName=getDay(),selected=[],step="browse",tab="browse",query="",muscle=null,equipment=null,editorScope=false,returnTo=null}={}){
  const fromView=currentViewId();
  if(fromView&&fromView!=="library")saveTabScroll(fromView);
  libFlow={day:dayName,tab:LIB_PAGE_TABS.includes(tab)?tab:"browse",query:String(query||""),muscle,equipment,step,
    editorScope:!!editorScope,selected:librarySelectionMap(selected)};
  // Reached through the picker, the control that was pressed is the picker's own and it is gone by now: the caller
  // names the control that opened the picker instead (R7 J-19).
  libReturn=returnTo||document.activeElement;
  const settle=routePushBegin("in",{pushed:$("#library"),under:routeViewEl(fromView)});
  document.body.classList.add("is-library");
  document.body.classList.remove("is-preview");
  $$(".view").forEach(v=>v.classList.toggle("active",v.id==="library"));
  window.scrollTo({top:0});
  const search=/** @type {HTMLInputElement|null} */($("#libSearch"));if(search)search.value=libFlow.query;
  renderLibrary();
  search?.focus({preventScroll:true});
  settle?.()}

/** @param {{toProgram?: boolean}} [opts] */
function closeLibrary({toProgram=true}={}){
  const returnToOnboarding=!!libFlow?.editorScope&&isSetupEditorOpen();
  libFlow=null;
  const settle=toProgram?routePushBegin("out",{pushed:$("#library"),under:routeViewEl(returnToOnboarding?"onboarding":"program")}):null;
  document.body.classList.remove("is-library","is-preview");
  let back=resolveReturnFocus(libReturn);
  // The editor may have redrawn its Add control since: ask for its equivalent by day.
  if(!back&&libReturn instanceof HTMLElement&&libReturn.dataset?.role==="add-exercise")
    back=resolveReturnFocus($$(`[data-role="add-exercise"][data-day="${CSS.escape(libReturn.dataset.day||"")}"]`).find(canTakeFocus)||null);
  if(back===document.body||back===document.documentElement)back=null;
  libReturn=null;
  if(toProgram){
    if(returnToOnboarding){showOnboardingView();renderOnboarding()}
    else returnToTab("program")}
  // Starting the push out first ends any push in still running, which keeps
  // the page beneath inert; a Back pressed mid-arrival would otherwise find
  // nothing it could focus and leave focus on the hidden library.
  settle?.();
  // Back lands on the control that opened the library, or else on the heading of the page it returns to.
  if(!(back&&focusRoute(back)))focusRoute(routeHeading(returnToOnboarding?"onboarding":"program"))}

/** @param {{through?: string|null}} [opts] */
function renderLibrary({through=null}={}){
  if(!libFlow)return;
  const configuring=libFlow.step==="configure";
  $("#libBrowse")?.classList.toggle("hidden",configuring);
  $("#libConfigure")?.classList.toggle("hidden",!configuring);
  const title=$("#libTitle");
  if(title)title.textContent=configuring?t("library.configure_title",{day:dayLabel(libFlow.day)}):t("library.title");
  const step=$("#libStep");
  if(step){step.classList.remove("hidden");
    step.innerHTML=`<p class="libstep__lab">${esc(t("library.step",{n:configuring?2:1,total:2}))}</p>`+
      `<span class="libstep__bar ${configuring?"is-done":"is-current"}" aria-hidden="true"></span>`+
      `<span class="libstep__bar${configuring?" is-current":""}" aria-hidden="true"></span>`}
  if(configuring)renderLibraryConfigure();else renderLibraryBrowse({through});
  $("#libCustom")?.classList.toggle("hidden",!!libFlow.editorScope);
  renderLibraryBar()}

function renderLibraryTabs(){
  const el=$("#libTabs");if(!el||!libFlow)return;
  el.innerHTML=LIB_PAGE_TABS.map(tab=>
    `<button type="button" role="tab" class="picktab${libFlow?.tab===tab?" is-active":""}" `+
    `aria-selected="${libFlow?.tab===tab?"true":"false"}" data-tab="${tab}">${esc(t("picker.tab."+tab))}</button>`).join("");
  $$("#libTabs .picktab").forEach(b=>b.onclick=()=>{if(!libFlow)return;libFlow.tab=b.dataset.tab||"browse";renderLibrary();
    // Search is the field's own mode: the tab hands focus to it.
    if(b.dataset.tab==="search"){
      const s=$("#libSearch");
      if(s){s.focus({preventScroll:true});requestAnimationFrame(()=>s.focus({preventScroll:true}))}}})}

function renderLibraryFilters(){
  const el=$("#libFilters");if(!el||!libFlow)return;
  if(libFlow.tab==="search"&&!libFlow.muscle&&!libFlow.equipment){el.innerHTML="";el.hidden=true;return}
  el.hidden=false;
  // Muscle and equipment are separate ideas, so they get separate rails here
  // rather than one undifferentiated row of chips.
  /** @param {string} kind @param {string} val @param {string} label @param {boolean} active */
  const chip=(kind,val,label,active)=>
    `<button type="button" class="pchip${active?" is-active":""}" data-lf="${kind}" data-val="${esc(val)}" aria-pressed="${active?"true":"false"}">${esc(label)}</button>`;
  const muscleRow=[chip("clear","",t("picker.filter_all"),!libFlow.muscle&&!libFlow.equipment)]
    .concat(PICKER_MUSCLE_GROUPS.map(([key])=>chip("muscle",key,t("picker.group."+key),libFlow?.muscle===key)));
  const equipRow=PICKER_EQUIPMENT.map(eq=>chip("equipment",eq,t("picker.equipment."+eq),libFlow?.equipment===eq));
  /** @param {string} id @param {string[]} items */
  const scroller=(id,items)=>`<div id="${id}" class="pick__filters pick__filters--row" `+
    `data-allow-horizontal-scroll="x" data-horizontal-scroll-cue="partial-last-chip" tabindex="0">${items.join("")}</div>`;
  el.innerHTML=scroller("libMuscleFilters",muscleRow)+scroller("libEquipmentFilters",equipRow);
  $$("#libFilters [data-allow-horizontal-scroll]").forEach(row=>row.onkeydown=(event)=>{
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;
    const left=event.key==="Home"?-row.scrollWidth:event.key==="End"?row.scrollWidth:event.key==="ArrowLeft"?-80:80;
    row.scrollBy({left,behavior:"auto"});event.preventDefault();
  });
  $$("#libFilters .pchip").forEach(b=>b.onclick=()=>{
    if(!libFlow)return;
    const kind=b.dataset.lf,val=b.dataset.val||null;
    if(kind==="clear"){libFlow.muscle=null;libFlow.equipment=null}
    else if(kind==="muscle")libFlow.muscle=libFlow.muscle===val?null:val;
    else libFlow.equipment=libFlow.equipment===val?null:val;
    renderLibrary()})}

/** @param {{through?: string|null}} [opts] */
function renderLibraryBrowse({through=null}={}){
  renderLibraryTabs();renderLibraryFilters();
  const list=$("#libList");if(!list||!libFlow)return;
  const activeFlow=libFlow;
  const source=activeFlow.tab==="yours"?yourExercises():pickableExercises();
  const focus=PICKER_MUSCLE_GROUPS.find(g=>g[0]===activeFlow.muscle)?.[1]||null;
  /** @param {ExerciseLibraryEntry} e */
  const direct=e=>focus&&libraryMuscleAttribution(e,"primary").split(",").some(m=>focus.includes(m))?0:1;
  const rows=source.filter(e=>exerciseMatches(e,activeFlow.query,activeFlow.muscle,activeFlow.equipment))
    .sort((a,b)=>direct(a)-direct(b)||pickerOrder(a,b));
  const query=activeFlow.query.trim();
  const filterHead=[activeFlow.muscle&&t("picker.group."+activeFlow.muscle),activeFlow.equipment&&t("picker.equipment."+activeFlow.equipment)].filter(Boolean).join(" · ");
  const head=rows.length&&(query||filterHead)?`<p class="pick__section libhead">${esc(query?t("picker.section_results",{q:query}):filterHead)}</p>`:"";
  const clear=$("#libClear");if(clear)clear.hidden=!activeFlow.query;
  // The full catalog is over a thousand rows. The first screenfuls render now
  // and the rest follow a chunk per frame; a newer render abandons the old one.
  const renderToken=++libraryRenderToken;
  // A row that focus must return to renders in the first pass.
  const needed=through?rows.findIndex(e=>e.id===through)+1:0;
  const first=Math.max(LIBRARY_FIRST_ROWS,needed);
  list.innerHTML=rows.length
    ?head+rows.slice(0,first).map(e=>libraryRowHtml(e)).join("")
    :`<p class="pick__empty">${esc(t("picker.empty",{q:activeFlow.query}))}</p>`;
  let next=first;
  list.setAttribute("aria-busy",String(next<rows.length));
  const appendChunk=()=>{
    if(!libFlow||renderToken!==libraryRenderToken||!list.isConnected||next>=rows.length)return;
    list.insertAdjacentHTML("beforeend",rows.slice(next,next+LIBRARY_CHUNK_ROWS).map(e=>libraryRowHtml(e)).join(""));
    next+=LIBRARY_CHUNK_ROWS;
    if(next>=rows.length)list.setAttribute("aria-busy","false");
    else requestAnimationFrame(appendChunk)};
  // The rest waits until the view's push has settled, so it never competes
  // with the transition for frames.
  if(next<rows.length)setTimeout(()=>requestAnimationFrame(appendChunk),LIBRARY_DEFER_MS);
  // One delegated handler serves every row, however many chunks arrive.
  list.onclick=event=>{
    const target=event.target instanceof Element?event.target:null;
    const toggle=/** @type {HTMLElement|null} */(target?.closest?.("[data-lib-toggle]")||null);
    if(toggle?.dataset.libToggle)return toggleLibrarySelection(toggle.dataset.libToggle);
    const preview=/** @type {HTMLElement|null} */(target?.closest?.("[data-lib-preview]")||null);
    if(preview?.dataset.libPreview)return openExercisePreview(preview.dataset.libPreview);
    const edit=/** @type {HTMLElement|null} */(target?.closest?.("[data-lib-edit]")||null);
    if(edit?.dataset.libEdit)return editCustomExercise(edit.dataset.libEdit)}}
const LIBRARY_FIRST_ROWS=40,LIBRARY_CHUNK_ROWS=80,LIBRARY_DEFER_MS=450;
let libraryRenderToken=0;

/** @param {ExerciseLibraryEntry} e */
function libraryRowHtml(e){
  const on=!!libFlow?.selected.has(e.id);
  // Same line as the picker: equipment first, then the muscles, the filtered muscle leading.
  const focus=PICKER_MUSCLE_GROUPS.find(g=>g[0]===libFlow?.muscle)?.[1]||[];
  const rowMuscles=pickerMuscles(e);
  const mus=rowMuscles.filter(m=>focus.includes(m)).concat(rowMuscles.filter(m=>!focus.includes(m))).slice(0,2).map(muscleLabel);
  const eq=pickerEquipment(e)[0]||null;
  // The separator stays with the word before it, so a wrapped line starts on a word.
  const meta=(eq?`<span class="librow__eq">${esc(t("picker.equipment."+eq))}</span>`:"")+esc((eq&&mus.length?"\u00a0· ":"")+mus.join("\u00a0· "));
  return `<div class="librow${on?" is-selected":""}" data-lib-row="${esc(e.id)}">`+
    `<button type="button" class="librow__preview" data-lib-preview="${esc(e.id)}" aria-label="${esc(t("library.preview_aria",{name:libraryName(e)}))}">`+
      exerciseThumb(e,{size:"md"})+
    `</button>`+
    `<div class="librow__text">`+
      `<p class="librow__name">${esc(libraryName(e)).replace(/(\S+-\S+)/g,'<span class="librow__nb">$1</span>')}</p>`+
      (meta?`<p class="librow__meta">${meta}</p>`:"")+
      (isCustomLibraryId(e.id)&&!libFlow?.editorScope
        ?`<button type="button" class="librow__edit" data-lib-edit="${esc(e.id)}">${esc(t("library.edit"))}</button>`:"")+
    `</div>`+
    `<button type="button" class="librow__check${on?" is-on":""}" role="checkbox" aria-checked="${on?"true":"false"}" `+
      `data-lib-toggle="${esc(e.id)}" aria-label="${esc(t(on?"library.remove_aria":"library.add_aria",{name:libraryName(e)}))}"></button>`+
  `</div>`}

/** @param {string} id */
function toggleLibrarySelection(id){
  if(!libFlow)return;
  if(libFlow.selected.has(id))libFlow.selected.delete(id);
  else libFlow.selected.set(id,null);
  // A toggle changes one row and the bar; rebuilding the whole catalog would
  // also drop the focus the lifter's tap just put on the checkbox.
  const row=$(`#libList [data-lib-row="${CSS.escape(id)}"]`);
  if(!row||libFlow.step==="configure")return renderLibrary();
  const entry=libraryEntry(id),on=libFlow.selected.has(id),check=row.querySelector("[data-lib-toggle]");
  row.classList.toggle("is-selected",on);
  if(check){check.classList.toggle("is-on",on);check.setAttribute("aria-checked",on?"true":"false");
    check.setAttribute("aria-label",t(on?"library.remove_aria":"library.add_aria",{name:libraryName(entry)}))}
  renderLibraryBar()}

function renderLibraryBar(){
  const bar=$("#libBar"),count=$("#libBarCount"),primary=/** @type {HTMLButtonElement|null} */($("#libPrimary"));
  if(!bar||!primary||!libFlow)return;
  const n=libFlow.selected.size;
  bar.classList.toggle("is-hidden",n===0);
  if(count)count.textContent=n?tOne("library.selected",n):"";
  primary.textContent=libFlow.step==="configure"
    ?t("library.save_day",{day:dayLabel(libFlow.day)})
    :t("library.add_n",{n,day:dayLabel(libFlow.day)});
  primary.disabled=n===0;
  syncLibraryBarClearance()}
function syncLibraryBarClearance(){
  // Measuring the bar forces layout: only the open library has a bar to clear.
  if(!document.body.classList.contains("is-library"))return;
  const bar=$("#libBar"),wrap=$("#library .libwrap");if(!bar||!wrap)return;
  if(bar.classList.contains("is-hidden")){wrap.style.removeProperty("--libbar-clearance");return}
  wrap.style.setProperty("--libbar-clearance",`${Math.ceil(bar.getBoundingClientRect().height+16)}px`)}
/* A resize burst (rotation, the keyboard) measures once per frame. */
let libraryBarClearanceFrame=0;

/* ---- configure step ---- */

function libraryConfigureRows(){
  if(!libFlow)return[];
  /** @type {Array<{id: string, entry: ExerciseLibraryEntry, cfg: ExerciseLibraryConfig}>} */
  const out=[];
  for(const [id,cfg] of libFlow.selected.entries()){
    const entry=libraryEntry(id);
    if(entry)out.push({id,entry,cfg:cfg||{sets:3,min:6,max:10}})}
  return out}

function renderLibraryConfigure(){
  const el=$("#libConfigureRows");if(!el)return;
  const rows=libraryConfigureRows();
  const count=$("#libConfigureCount");
  if(count)count.textContent=t("library.configure_count",
    {exercises:countText("exercises",rows.length),sets:countText("sets",rows.reduce((a,r)=>a+r.cfg.sets,0))});
  el.innerHTML=rows.map(r=>
    `<div class="libcfg" data-cfg="${esc(r.id)}">`+
      exerciseThumb(r.entry,{size:"md"})+
      `<div class="libcfg__body">`+
        `<p class="libcfg__name">${esc(libraryName(r.entry))}</p>`+
        `<div class="libcfg__fields">`+
          `<label class="libcfg__field"><span>${esc(t("program.exercise.sets"))}</span>`+
            `<input type="number" inputmode="numeric" min="1" step="1" data-cfg-id="${esc(r.id)}" data-cfg-field="sets" value="${r.cfg.sets}"></label>`+
          `<label class="libcfg__field"><span>${esc(t("program.exercise.min_reps"))}</span>`+
            `<input type="number" inputmode="numeric" min="1" step="1" data-cfg-id="${esc(r.id)}" data-cfg-field="min" value="${r.cfg.min}"></label>`+
          `<label class="libcfg__field"><span>${esc(t("program.exercise.max_reps"))}</span>`+
            `<input type="number" inputmode="numeric" min="1" step="1" data-cfg-id="${esc(r.id)}" data-cfg-field="max" value="${r.cfg.max}"></label>`+
        `</div>`+
      `</div>`+
      `<button type="button" class="libcfg__drop" data-cfg-drop="${esc(r.id)}" aria-label="${esc(t("library.remove_aria",{name:libraryName(r.entry)}))}">`+
        `<span class="icon-mask icon-mask--sm icon-mask--close" aria-hidden="true"></span></button>`+
    `</div>`).join("");
  $$("#libConfigureRows [data-cfg-field]").forEach(node=>{
    const inp=/** @type {HTMLInputElement} */(node);
    inp.onfocus=()=>inp.select();
    inp.oninput=()=>{
      if(!libFlow)return;
      const id=inp.dataset.cfgId||"",field=/** @type {"sets"|"min"|"max"} */(inp.dataset.cfgField);
      const cur=libFlow.selected.get(id)||{sets:3,min:6,max:10};
      const next=Object.assign({},cur,{[field]:Exercise.posInt(inp.value,cur[field])});
      if(next.max<next.min)next.max=next.min;
      libFlow.selected.set(id,next)}});
  $$("#libConfigureRows [data-cfg-drop]").forEach(b=>b.onclick=()=>{
    if(!libFlow)return;
    libFlow.selected.delete(b.dataset.cfgDrop||"");
    if(!libFlow.selected.size){libFlow.step="browse"}
    renderLibrary()})}

/* A second tap while the first commit is still writing must not add the same exercises twice. */
let libCommitting=false;
async function commitLibrarySelection(){
  if(libCommitting||!libFlow||!libFlow.selected.size)return null;
  if(libFlow.step!=="configure"){libFlow.step="configure";renderLibrary();window.scrollTo({top:0});return null}
  const primary=/** @type {HTMLButtonElement|null} */($("#libPrimary"));
  libCommitting=true;
  if(primary){primary.disabled=true;primary.setAttribute("aria-busy","true")}
  try{return await commitLibrarySelectionNow()}
  finally{
    libCommitting=false;
    if(primary){primary.removeAttribute("aria-busy");primary.disabled=!libFlow?.selected?.size}}}
async function commitLibrarySelectionNow(){
  if(!libFlow)return null;
  const rows=libraryConfigureRows();
  const editorScope=!!libFlow.editorScope;
  const proposal=libFlow.editorScope?programEditorSnapshot():cloneSnapshot(getState());
  const nextProgram=makeProgram(proposal.program,null,proposal.programMeta);
  const baseline=cloneSnapshot(proposal);
  /** @type {string[]} */
  const addedIds=[];
  for(const r of rows){
    const added=nextProgram.addExercise(libFlow.day,r.entry);
    added.sets=r.cfg.sets;added.min=r.cfg.min;added.max=Math.max(r.cfg.min,r.cfg.max);addedIds.push(added.id)}
  proposal.program=nextProgram.toJSON();
  // The canonical definition is the program; each added row becomes a slot
  // through the same intent the editor's own Add uses.
  for(const id of addedIds){
    const cycleIndex=mesocycleLifecycle(proposal.programMeta).current||1;
    if(!syncEditorCanonicalIntent(proposal,baseline,{kind:"exercise_add",targetId:id,targetDay:libFlow.day},{cycleIndex})){
      toast(t("toast.program_save_failed"));return{ok:false,invalid:true,code:"invalid_canonical_editor_intent"}}}
  const result=libFlow.editorScope
    ?await commitProgramEditorProposal(proposal)
    :await commitProposedState(proposal);
  const setupDraftAccepted=editorScope&&isSetupEditorOpen()&&result?.setupDraft===true&&
    result?.localOk===true&&result?.idbOk===true;
  if(!(result?.committed===true&&result?.settled===true)&&!setupDraftAccepted){
    toast(t("toast.program_save_failed"));return result}
  const n=rows.length,target=libFlow.day;
  setDayCollapsed(target,false);
  closeLibrary({toProgram:true});
  if(editorScope&&isSetupEditorOpen()){
    // The full-library detour commits through the shared program-editor
    // transaction, while the setup editor still owns its private document. Pull
    // the committed candidate back into that editor before the next action.
    // Every edit made before the detour was already staged in this same setup
    // draft, so discard here is a synchronization operation, not user-facing
    // data loss. A normal refresh would correctly report an external change as
    // a conflict because the editor's baseline is still the pre-detour copy.
    getOnboardingProgramEditor()?.discard?.();
    updateOnboardingEditorActions();
  }else render();
  toast(tOne("toast.exercises_added",n));
  return result}

/* ---- exercise preview ---- */

/** @param {string} id */
function openExercisePreview(id){
  const entry=libraryEntry(id);if(!entry)return;
  const fromView=currentViewId();
  if(fromView&&fromView!=="exercisePreview")saveTabScroll(fromView);
  previewState={id,from:libFlow?"library":"picker",returnId:id};
  const settle=routePushBegin("in",{pushed:$("#exercisePreview"),under:routeViewEl(fromView)});
  document.body.classList.add("is-preview");
  $$(".view").forEach(v=>v.classList.toggle("active",v.id==="exercisePreview"));
  window.scrollTo({top:0});
  renderExercisePreview();
  $("#previewBack")?.focus({preventScroll:true});
  settle?.()}

function closeExercisePreview(){
  const back=previewState?.from,returnId=previewState?.returnId;
  previewState=null;
  const settle=routePushBegin("out",{pushed:$("#exercisePreview"),under:routeViewEl(back==="library"&&libFlow?"library":"program")});
  document.body.classList.remove("is-preview");
  if(back==="library"&&libFlow){$$(".view").forEach(v=>v.classList.toggle("active",v.id==="library"));renderLibrary({through:returnId});
    restoreTabScroll("library");
    requestAnimationFrame(()=>{const target=$(`[data-lib-preview="${CSS.escape(returnId||"")}"]`);if(target)target.focus({preventScroll:true})})}
  else{document.body.classList.remove("is-library");returnToTab("program")}
  settle?.()}

function renderExercisePreview(){
  const el=$("#previewBody");if(!el||!previewState)return;
  const e=libraryEntry(previewState.id);if(!e)return;
  const prim=muscles(libraryMuscleAttribution(e,"primary")).map(muscleLabel).join(" · ");
  const sec=muscles(libraryMuscleAttribution(e,"secondary")).map(muscleLabel).join(" · ");
  const eq=(Array.isArray(e.equipment)?e.equipment:[]).map(x=>t("picker.equipment."+x)).join(" · ");
  const inLibrary=!!libFlow;
  const selected=inLibrary&&!!libFlow?.selected.has(e.id);
  el.innerHTML=
    `<p class="preview__eyebrow">${esc(prim)}</p>`+
    `<h2 class="preview__title">${esc(libraryName(e))}</h2>`+
    `<p class="preview__sub">${esc(eq)}</p>`+
    // A large illustration carries instructional content, so it is described
    // rather than hidden; the empty tile has nothing to describe.
    (exerciseMedia(e)
      ?exerciseFigure(e,{cls:"exthumb exthumb--lg",alt:t(exerciseAnimation(e)?"preview.animation_alt":"preview.art_alt",{name:libraryName(e)})})+exerciseShownNote(e)
      :emptyThumb({size:"lg"}))+
    `<h3 class="preview__head">${esc(t("preview.muscles"))}</h3>`+
    `<dl class="preview__rows">`+
      `<div class="preview__row"><dt>${esc(t("program.exercise.primary"))}</dt><dd>${esc(prim||"—")}</dd></div>`+
      `<div class="preview__row"><dt>${esc(t("program.exercise.secondary"))}</dt><dd>${esc(sec||"—")}</dd></div>`+
    `</dl>`+
    (e.notes?`<h3 class="preview__head">${esc(t("program.exercise.setup_notes"))}</h3><p class="preview__notes">${esc(e.notes)}</p>`:"")+
    (inLibrary&&libFlow
      ?`<button type="button" class="btn btn--cta" id="previewAdd">${esc(t(selected?"preview.remove":"preview.add",{day:dayLabel(libFlow.day)}))}</button>`
      :"");
  playExerciseAnimations(el);
  const add=$("#previewAdd");
  if(add)add.onclick=()=>{toggleLibrarySelection(e.id);closeExercisePreview()}}

function libraryFlowSnapshot(){
  return libFlow&&{day:libFlow.day,tab:libFlow.tab,step:libFlow.step,
    query:libFlow.query,muscle:libFlow.muscle,equipment:libFlow.equipment,
    selected:[...libFlow.selected.keys()],selection:[...libFlow.selected.entries()].map(cloneSnapshot)}}

function mountPickerControls(){
  const pkCancel=$("#exPickCancel");if(pkCancel)pkCancel.onclick=closeExercisePicker;
  const pkScrim=$("#exPickScrim");if(pkScrim)pkScrim.onclick=closeExercisePicker;
  const pkDone=$("#exPickDone");if(pkDone)pkDone.onclick=confirmPickerSelection;
  const pkSearch=/** @type {HTMLInputElement|null} */($("#exPickSearch"));
  if(pkSearch)pkSearch.oninput=()=>{if(pickerState){pickerState.query=pkSearch.value;renderPickerList()}};
  const pkClear=$("#exPickClear");
  if(pkClear)pkClear.onclick=()=>{if(!pickerState||!pkSearch)return;
    pkSearch.value="";pickerState.query="";renderPickerList();pkSearch.focus({preventScroll:true})};
  // Creating a custom exercise is the tail of a search that found nothing, so
  // the typed text becomes the new movement's name and the picker is handed
  // over rather than stacked under a second sheet.
  const pkCustom=$("#exPickCustom");
  if(pkCustom)pkCustom.onclick=()=>{
    const reopen=pickerResumeOptions();
    const selectedNow=reopen?.selected||[];
    const multi=pickerState?.mode==="multi";
    const stageOnly=pickerState?.stageOnly===true;
    const repairSeed=stageOnly&&pickerState?.repairSeed?pickerState.repairSeed:null;
    const onPick=pickerState?.onPick;
    const typed=String(pkSearch?.value||"").trim();
    /** @param {string|null} extraId */
    const backToPicker=extraId=>{
      if(!reopen)return;
      openExercisePicker(Object.assign({},reopen,
        {selected:extraId?selectedNow.concat(extraId):selectedNow}))};
    const cancelRepair=stageOnly&&repairSeed?async()=>{
      const activePicker=pickerState;
      await closeCustomExerciseSheet();
      if(pickerState!==activePicker||!activePicker)return;
      activePicker.completed=true;
      if(typeof activePicker.onCancel==="function")activePicker.onCancel();
    }:null;
    const seed=repairSeed?{name:repairSeed.name||typed,equipment:repairSeed.equipment||[],primary:repairSeed.primary||"",secondary:repairSeed.secondary||""}:typed?{name:typed}:null;
    openCustomExerciseSheet({entry:seed,handoff:true,stageOnly,repairHandoff:stageOnly,
      onCancel:cancelRepair||(()=>backToPicker(null)),
      onSave:choice=>{
        // A multi-pick is still being assembled, so the picker comes back with
        // the new movement already ticked; a single pick is finished by it.
        const wrapped=/** @type {{entry?: ExerciseLibraryEntry}|ExerciseLibraryEntry} */(choice);
        const entry="entry" in wrapped&&wrapped.entry?wrapped.entry:/** @type {ExerciseLibraryEntry} */(wrapped);
        if(multi){backToPicker(entry.id);return}
        if(!onPick)return;
        return Promise.resolve(onPick(stageOnly?choice:entry)).then(result=>{
          // A swap to the new movement asks its reason as a library pick does: the picker comes back on that question.
          if(getPendingSubstitutionEvent()&&reopen?.reasons){
            openExercisePicker(reopen);
            if(pickerState){pickerState.completed=true;showPickerReasonStep(entry)}}
          return result})}})};
  const pkFull=$("#exPickFull");
  if(pkFull)pkFull.onclick=()=>{
    const resume=pickerResumeOptions(),target=pickerState?.day||getDay(),opener=pickerReturn;
    closeExercisePicker().then(()=>openLibrary({day:target,query:resume?.query||"",muscle:resume?.muscle||null,
      equipment:resume?.equipment||null,editorScope:isSetupEditorOpen(),returnTo:opener}))};
}
function mountCustomControls(){
  const cuCancel=$("#exCustomCancel");if(cuCancel)cuCancel.onclick=cancelCustomExerciseSheet;
  const cuScrim=$("#exCustomScrim");if(cuScrim)cuScrim.onclick=cancelCustomExerciseSheet;
  const cuSave=$("#exCustomSave");if(cuSave)cuSave.onclick=saveCustomExerciseSheet;
  const cuName=$("#exCustomName");if(cuName)cuName.addEventListener("input",()=>{if(cuName.getAttribute("aria-invalid")==="true")setCustomNameError(null)});
  const cuDelete=$("#exCustomDelete");if(cuDelete)cuDelete.onclick=deleteCustomExerciseSheet;
  const cuRecoveryRetry=$("#exCustomRecoveryRetry");if(cuRecoveryRetry)cuRecoveryRetry.onclick=retryCustomExerciseRecovery;
  const cuRecoveryReload=$("#exCustomRecoveryReload");if(cuRecoveryReload)cuRecoveryReload.onclick=()=>location.reload();
}
function mountLibraryControls(){
  window.addEventListener("resize",()=>{
    if(libraryBarClearanceFrame||!document.body.classList.contains("is-library"))return;
    libraryBarClearanceFrame=requestAnimationFrame(()=>{libraryBarClearanceFrame=0;syncLibraryBarClearance()})},{passive:true});
  const libBack=$("#libBack");
  if(libBack)libBack.onclick=()=>{
    if(libFlow?.step==="configure"){libFlow.step="browse";renderLibrary();return}
    closeLibrary()};
  const libClose=$("#libClose");if(libClose)libClose.onclick=()=>closeLibrary();
  const libPrimary=$("#libPrimary");if(libPrimary)libPrimary.onclick=()=>commitLibrarySelection();
  const libSearch=/** @type {HTMLInputElement|null} */($("#libSearch"));
  // Typing is searching, so the tabs follow the field (Yours keeps its own list).
  if(libSearch)libSearch.oninput=()=>{if(libFlow){libFlow.query=libSearch.value;
    if(libFlow.tab!=="yours")libFlow.tab=libFlow.query.trim()?"search":"browse";renderLibrary()}};
  const libClear=$("#libClear");
  if(libClear)libClear.onclick=()=>{if(!libFlow||!libSearch)return;
    libSearch.value="";libFlow.query="";if(libFlow.tab==="search")libFlow.tab="browse";renderLibrary();libSearch.focus({preventScroll:true})};
  const libCustom=$("#libCustom");
  if(libCustom)libCustom.onclick=()=>{
    const reopen=libraryResumeOptions();
    const typed=String(libSearch?.value||"").trim();
    openCustomExerciseSheet({entry:typed?{name:typed}:null,
      onCancel:()=>{if(reopen)openLibrary(reopen)},
      onSave:rawEntry=>{
        const entry=/** @type {ExerciseLibraryEntry} */(rawEntry);
        if(!reopen)return;
        // The definition the lifter just described is the one they were looking
        // for, so it comes back selected.
        const selected=librarySelectionMap(reopen.selected);selected.set(entry.id,null);
        openLibrary(Object.assign({},reopen,{selected:[...selected.entries()]}))}})};
  const previewBack=$("#previewBack");if(previewBack)previewBack.onclick=closeExercisePreview;
}
function mount(){
  mountPickerControls();
  mountCustomControls();
  mountLibraryControls();
}

  return{
    foldSearch,SUBSTITUTION_REASONS,openExercisePicker,closeExercisePicker,
    editCustomExercise,openCustomExerciseSheet,resolveCustomMutationIntent,
    openLibrary,closeLibrary,libraryFlowSnapshot,mount,
  };
});
