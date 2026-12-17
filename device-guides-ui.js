/* iOS install sheet, Privacy sheet, contextual guides, build release row, and SW update banner (Plan 088 X8a). */
(/** @param {typeof globalThis & {TauriferDeviceGuidesUi?: {create: (host: DeviceGuidesHost) => DeviceGuidesUiApi}}} root */ function(root,create){
  root.TauriferDeviceGuidesUi=Object.freeze({create});
})(typeof window!=="undefined"?window:globalThis,/** @param {DeviceGuidesHost} host */ function create(host){
  "use strict";
  const {
    // state readers
    getActiveModal,getUiPrefs,getState,isWorkoutActive,
    // commands
    openModal,closeModal,setActiveModalOnEscape,updateUiPrefs,
    installTransferCreateFromSafari,showInstallBanner,
    showInstallTransferDivergenceDialog,installTransferConfirmDivergence,
    captureEvent,showUndoToast,hideUndoToast,
    // pure helpers
    $,t,isStandalone,reducedMotion,canTakeFocus,installTransferOutboundMarker,
    installTransferMeaningful,modalShown,isWordMode,firstRunOpen,
    cloneSnapshot,workoutFocusKey,
    // constants
    GuideRegistry,I18N,INSTALL_OUTBOUND_KEY,
  }=host;

/* ---- iOS install instructions ----
   Safari exposes no install event, so this sheet is the whole mechanism: it
   points at Safari's own control. The bar it draws is an illustration of
   Safari, and the only third-party UI Taurifer ever draws — Chrome's install
   prompt is Chrome's to render, and we only ever ask for it. */
/** @type {string} */
let installTransferVisibleState="manual";
/** @type {boolean} */
let privacyReturnsToTransfer=false;
/** @type {DeviceGuidesReturnFocus} */
let privacyTransferOpener=null;
/** Where focus starts in each install-sheet state: the explanation's primary
 *  action, or the heading of every other state (the instructions' only control
 *  is now the band's × — Plan 075 phase 2 dropped the redundant Done).
 *  @param {string} stateName */
function installSheetInitialControl(stateName){
  return stateName==="eligible"?$("#installTransferStart"):$("#iosInstallTitle")}
/** A state change hides the control that held focus (Start becomes a transfer in
 *  progress, "Install without transferring" becomes the instructions). Focus does
 *  not follow a hidden control, it drops to the page behind the dialog, so the
 *  sheet hands it to the new state's own starting point.
 *  @param {HTMLElement} sheet
 *  @param {string} stateName */
function installSheetKeepFocus(sheet,stateName){
  if(getActiveModal()?.el!==sheet)return;
  const held=document.activeElement;
  if(held&&sheet.contains(held)&&canTakeFocus(held))return;
  const target=installSheetInitialControl(stateName);
  try{target?.focus({preventScroll:true})}catch{}}
/** @param {string|number|Date|null|undefined} expiresAt */
function installTransferTime(expiresAt){
  const date=new Date(/** @type {string|number|Date} */(expiresAt));
  if(Number.isNaN(date.valueOf()))return"";
  try{return new Intl.DateTimeFormat(I18N?.getLang?.()==="pt"?"pt-BR":"en",{
    dateStyle:"medium",timeStyle:"short"}).format(date)}catch{return date.toLocaleString()}}
function installTransferContinueWithoutTransfer(){
  const marker=installTransferOutboundMarker();
  if(marker?.phase==="creating"&&!marker.sealedCredentials){
    try{localStorage.removeItem(INSTALL_OUTBOUND_KEY)}catch{}
  }
  installTransferRenderState("manual")}
/** @param {string} stateName
 *  @param {DeviceGuidesRenderStateDetail} [detail] */
function installTransferRenderState(stateName,detail={}){
  const sheet=$("#iosInstallSheet");if(!sheet)return false;
  /** @type {Record<string, [string, string, string]>} */
  const definitions={
    manual:["install.ios.title","install.ios.sub",""],
    eligible:["install.transfer.eligible_title","install.transfer.eligible_sub","install.transfer.eligible_body"],
    creating:["install.transfer.creating_title","install.transfer.creating_sub","install.transfer.creating_status"],
    ready:["install.transfer.ready_title","install.transfer.ready_sub","install.transfer.ready_status"],
    retryable:["install.transfer.retryable_title","install.transfer.retryable_sub","install.transfer.retryable_status"],
    claiming:["install.transfer.claiming_title","install.transfer.claiming_sub","install.transfer.claiming_status"],
    importing:["install.transfer.importing_title","install.transfer.importing_sub","install.transfer.importing_status"],
    success:["install.transfer.success_title","install.transfer.success_sub","install.transfer.success_status"],
    cleanup:["install.transfer.cleanup_title","install.transfer.cleanup_sub","install.transfer.cleanup_status"],
    terminal:["install.transfer.terminal_title","install.transfer.terminal_sub","install.transfer.terminal_status"],
    destination:["install.transfer.destination_title","install.transfer.terminal_sub","install.transfer.destination_status"],
    interrupted:["install.transfer.interrupted_title","install.transfer.terminal_sub","install.transfer.interrupted_status"],
    unknown:["install.transfer.unknown_title","install.transfer.terminal_sub","install.transfer.unknown_body"],
    "claimed-expired":["install.transfer.claimed_expired_title","install.transfer.terminal_sub","install.transfer.claimed_expired_body"],
  };
  const def=definitions[stateName]||definitions.interrupted;
  installTransferVisibleState=stateName;
  sheet.dataset.transferState=stateName;
  const title=$("#iosInstallTitle"),sub=sheet.querySelector(".sheetband__sub"),body=$("#installTransferBody"),status=$("#installTransferStatus");
  if(title){title.textContent=t(def[0]);title.tabIndex=-1}
  if(sub)sub.textContent=t(def[1]);
  if(body)body.textContent=stateName==="eligible"&&def[2]?t(def[2]):"";
  if(status)status.textContent=!['manual','eligible'].includes(stateName)&&def[2]?t(def[2]):"";
  $("#installTransferIntro")?.classList.toggle("hidden",!["eligible","retryable"].includes(stateName));
  $("#iosInstallInstructions")?.classList.toggle("hidden",!["manual","ready"].includes(stateName));
  const expiry=$("#installTransferExpiry"),formatted=installTransferTime(detail.expiresAt);
  if(expiry){expiry.textContent=formatted?t("install.transfer.expires",{time:formatted}):"";expiry.classList.toggle("hidden",!formatted)}
  const actions=$("#installTransferActions"),start=$("#installTransferStart"),retry=$("#installTransferRetry"),cont=$("#installTransferContinue"),close=$("#iosInstallClose");
  actions?.classList.toggle("hidden",!["eligible","retryable","success","cleanup","terminal","destination","interrupted","unknown","claimed-expired"].includes(stateName));
  start?.classList.toggle("hidden",stateName!=="eligible");
  retry?.classList.toggle("hidden",!["retryable","cleanup","interrupted"].includes(stateName));
  const canContinue=["eligible","retryable","success","cleanup","terminal","destination","unknown","claimed-expired"].includes(stateName);
  cont?.classList.toggle("hidden",!canContinue);
  if(cont)cont.textContent=t(["eligible","retryable"].includes(stateName)?"install.transfer.without"
    :["unknown","claimed-expired"].includes(stateName)?"install.transfer.resume_action":"install.transfer.continue");
  // The instructions states (manual/ready) now have only × to leave by — Done
  // was always redundant with it (F-8); the Escape/× gate below is unchanged.
  const busy=["creating","claiming","importing"].includes(stateName);
  sheet.setAttribute("aria-busy",busy?"true":"false");
  close?.classList.toggle("hidden",busy||["interrupted","unknown","claimed-expired"].includes(stateName));
  setActiveModalOnEscape(sheet,busy||["interrupted","unknown","claimed-expired"].includes(stateName)?undefined:closeIosInstallSheet);
  if(retry)retry.onclick=()=>isStandalone()?location.reload():installTransferCreateFromSafari();
  if(cont)cont.onclick=()=>["eligible","retryable"].includes(stateName)?installTransferContinueWithoutTransfer()
    :["unknown","claimed-expired"].includes(stateName)?installTransferRequestDivergence()
    :closeIosInstallSheet();
  installSheetKeepFocus(sheet,stateName);
  if(["ready","retryable","success","cleanup","terminal","destination","interrupted","unknown","claimed-expired"].includes(stateName))
    queueMicrotask(()=>{try{title?.focus({preventScroll:true})}catch{}});
  return true}
/** @param {string} [stateName]
 *  @param {DeviceGuidesOpenIosOptions} [opts] */
function openIosInstallSheet(stateName,{returnFocus}={}){
  const sheet=$("#iosInstallSheet"),scrim=$("#iosInstallScrim");
  if(!sheet)return;
  const selected=stateName||((!isStandalone()&&installTransferMeaningful(getState()))?"eligible":"manual");
  installTransferRenderState(selected);
  const hostEl=$("#iosInstallHost");
  if(hostEl)hostEl.textContent=location.hostname||"";
  document.body.classList.add("is-sheet-open");
  const initial=installSheetInitialControl(selected);
  const dismissable=!["creating","claiming","importing","interrupted","unknown","claimed-expired"].includes(selected);
  openModal(sheet,{initialFocus:initial,onEscape:dismissable?closeIosInstallSheet:undefined,scrim,returnFocus,
    delayHide:reducedMotion()?0:280});
  requestAnimationFrame(()=>{sheet.classList.add("is-open");scrim?.classList.add("is-open")})}
function closeIosInstallSheet(){
  const sheet=$("#iosInstallSheet");
  if(!modalShown(sheet))return Promise.resolve(false);
  return closeModal(sheet)}
/** @param {DeviceGuidesOpenPrivacyOptions} [opts] */
function openPrivacySheet({fromTransfer=false}={}){
  const sheet=$("#privacySheet"),scrim=$("#privacyScrim");if(!sheet)return;
  privacyReturnsToTransfer=fromTransfer;
  // The transfer sheet is hidden while Privacy is up; whoever opened it is still
  // owed focus when it closes, and Privacy's own opener is only a hop in between.
  const modal=getActiveModal();
  privacyTransferOpener=fromTransfer&&modal?.el===$("#iosInstallSheet")?modal.returnFocus??null:null;
  openModal(sheet,{scrim,handoff:fromTransfer,initialFocus:$("#privacyClose"),onEscape:closePrivacySheet,
    returnFocus:fromTransfer?$("#installTransferPrivacy"):document.activeElement,delayHide:reducedMotion()?0:280});
  requestAnimationFrame(()=>{sheet.classList.add("is-open");scrim?.classList.add("is-open")})}
async function closePrivacySheet(){
  const returns=privacyReturnsToTransfer,opener=privacyTransferOpener;
  privacyReturnsToTransfer=false;privacyTransferOpener=null;
  await closeModal($("#privacySheet"));
  if(returns){
    openIosInstallSheet(installTransferVisibleState,{returnFocus:opener});
    queueMicrotask(()=>$("#installTransferPrivacy")?.focus({preventScroll:true}));
  }}
async function installTransferRequestDivergence(){
  await closeIosInstallSheet();
  showInstallBanner(true);
  showInstallTransferDivergenceDialog(installTransferConfirmDivergence)}

// ---- Contextual guides ----
/* A guide is a note about one control, shown once per version. It is the entry dialogs' native <dialog>, centred over
   the whole scrim (chosen over a cut-out around the control by the 2026-10-21 comparison,
   docs/design/guide-presentation-comparison.md): the title, the body and one "Got it", with focus on the title and kept
   inside, the page inert behind it, and focus back on the control it explains when it closes. "Got it", Escape and the platform's cancel all record `dismissed`; Replay in
   Settings resets the record. It is built at body level on first use because `openModal` makes every other body child
   inert. When another modal is up a guide waits for its next moment rather than taking that modal's place. */
/** @type {string|null} */
let activeGuideId=null;
/** @type {(() => unknown)|null} */
let activeGuideAfter=null;
/* The first-set guide does not stand between the lifter and the set they came to log: arriving in Focus only arms
   it, and the first tap on a shelf field or pad opens it before that tap does anything. "Got it" then applies the
   tap. Logging the set without touching the shelf completes it, as using its anchor always has. */
/** @type {boolean} */
let firstSetGuideArmed=false;
/* One guide per Focus visit: once one has been dismissed in Focus, the next waits for the next arrival rather than
   opening after the set the lifter has just logged. */
/** @type {boolean} */
let focusGuideHeld=false;
/** @param {string} id */
function guideDefinition(id){return GuideRegistry?.GUIDE_DEFINITIONS?.find(guide=>guide.id===id)||null}
/** @param {DeviceGuidesGuideDefinition|null} guide */
function guideAnchor(guide){
  if(!guide?.anchorSelector)return null;
  return /** @type {HTMLElement|null} */([...document.querySelectorAll(guide.anchorSelector)].find(el=>{
    if(!(el instanceof HTMLElement)||el.hidden||el.classList.contains("hidden"))return false;
    const style=getComputedStyle(el),rect=el.getBoundingClientRect();
    return style.display!=="none"&&style.visibility!=="hidden"&&rect.width>0&&rect.height>0})||null)}
/** @param {string} id */
function guideStored(id){return getUiPrefs().guideState?.[id]||null}
/** @param {string} id
 *  @param {string} status */
function saveGuideTransition(id,status){
  const guide=guideDefinition(id);if(!guide||!GuideRegistry?.recordGuideTransition)return false;
  const recordGuideTransition=GuideRegistry.recordGuideTransition;
  return updateUiPrefs(prefs=>({...recordGuideTransition(
    prefs,id,status,{version:guide.version,nowMs:Date.now()})}))}
function guideDialogElement(){
  let el=/** @type {HTMLDialogElement|null} */($("#guideDialog"));
  if(el)return el;
  el=document.createElement("dialog");
  el.id="guideDialog";el.className="entry-dialog guide-dialog";el.setAttribute("aria-modal","true");
  el.setAttribute("aria-labelledby","guideDialogTitle");el.setAttribute("aria-describedby","guideDialogBody");
  el.innerHTML=`<h2 class="entry-dialog__title" id="guideDialogTitle" tabindex="-1"></h2><p class="entry-dialog__body" id="guideDialogBody"></p>`+
    `<div class="entry-dialog__actions"><button type="button" id="guideDialogOk" class="btn btn--cta btn--noarrow"></button></div>`;
  document.body.append(el);
  // Some engines close a modal <dialog> on Escape before a capture listener runs; cancel routes that to the same dismissal.
  el.addEventListener("cancel",event=>{event.preventDefault();dismissContextualGuide()});
  const okBtn=/** @type {HTMLButtonElement|null} */(el.querySelector("#guideDialogOk"));
  if(okBtn)okBtn.onclick=()=>dismissContextualGuide();
  return el}
function guideOpen(){return !!activeGuideId&&!!(/** @type {HTMLDialogElement|null} */($("#guideDialog"))?.open)}
function removeContextualGuide(){
  const el=/** @type {HTMLDialogElement|null} */($("#guideDialog"));
  activeGuideId=null;activeGuideAfter=null;
  if(!el?.open)return;
  closeModal(el);
  if(el.open)try{el.close()}catch{}}
function dismissContextualGuide(){
  if(!activeGuideId)return false;
  const after=activeGuideAfter;
  if(saveGuideTransition(activeGuideId,"dismissed")===false)return false;
  if(document.body.classList.contains("is-workout"))focusGuideHeld=true;
  // Closing restores focus first, so the tap the guide held lands where the lifter aimed it.
  removeContextualGuide();
  after?.();
  return true}
/** @param {string} id
 *  @param {DeviceGuidesShowGuideOptions} [opts] */
function showContextualGuide(id,{returnFocus=null,persistDeferred=false,after=null}={}){
  const guide=guideDefinition(id);if(!guide?.wired||!GuideRegistry)return false;
  const anchor=guideAnchor(guide);
  const decision=GuideRegistry.evaluateGuide(guide,{
    anchorPresent:!!anchor,anchorVisible:!!anchor,uiPrefs:getUiPrefs()});
  if(!decision.eligible){
    if(persistDeferred&&decision.decision==="deferred"&&guideStored(id)?.status!=="deferred")saveGuideTransition(id,"deferred");
    return false}
  const dialog=guideDialogElement();
  const modal=getActiveModal();
  if(modal&&modal.el!==dialog)return false;
  removeContextualGuide();
  dialog.dataset.guide=id;
  const titleEl=dialog.querySelector(".entry-dialog__title");
  if(titleEl)titleEl.textContent=t(`guide.${id}.title`);
  // On the reps-left stage the first set is where the lifter first meets the number, so its guide says what it means.
  const bodyEl=dialog.querySelector(".entry-dialog__body");
  if(bodyEl)bodyEl.textContent=t(id==="first-set"&&!isWordMode()?"guide.first-set.body_reps_left":`guide.${id}.body`);
  const okEl=dialog.querySelector("#guideDialogOk");
  if(okEl)okEl.textContent=t("why.ok");
  const invoker=returnFocus instanceof HTMLElement||typeof returnFocus==="function"?returnFocus:null;
  // The anchor may be rebuilt while the guide is up (a running rest timer redraws the shelf), so it is found again on close.
  const back=()=>(typeof invoker==="function"?invoker():invoker?.isConnected?invoker:null)||guideAnchor(guide);
  if(!openModal(dialog,{initialFocus:titleEl,returnFocus:back,onEscape:()=>dismissContextualGuide()}))return false;
  if(id==="first-set")firstSetGuideArmed=false;
  activeGuideId=id;activeGuideAfter=typeof after==="function"?after:null;
  const stored=guideStored(id);
  if(stored?.version!==guide.version||stored?.status!=="shown")saveGuideTransition(id,"shown");
  return true}
function firstSetGuideEligible(){
  const guide=guideDefinition("first-set");
  return !!guide?.wired&&!!GuideRegistry&&GuideRegistry.evaluateGuide(guide,{anchorPresent:true,anchorVisible:!!guideAnchor(guide),uiPrefs:getUiPrefs()}).eligible}
/** @param {readonly string[]} [ids] */
function maybeShowContextualGuides(ids=GuideRegistry?.PLAN_054_GUIDE_IDS||[]){
  // Never while the entry landing is up. It is a full-screen threshold whose
  // one job is the proposition, and every guide that can anchor to it explains
  // a control it has already named — the entry actions carry their labels,
  // the install card carries its title and body, Privacy is a standing link.
  // The app's ordinary render loop runs behind this gate, so the rule belongs
  // here rather than at a call site: otherwise any future render path
  // re-opens the same hole. The guides keep their state and their real
  // moments — "entry" at the chooser, "install" and "privacy" in Settings.
  if(firstRunOpen())return false;
  if(guideOpen())return true;
  if(firstSetGuideArmed&&!firstSetGuideEligible())firstSetGuideArmed=false;
  if(firstSetGuideArmed)return true;
  if(!document.body.classList.contains("is-workout"))focusGuideHeld=false;
  else if(focusGuideHeld)return false;
  for(const id of ids){
    if(id==="first-set"){if(firstSetGuideEligible()){firstSetGuideArmed=true;return true}continue}
    if(showContextualGuide(id))return true}
  return false}
/** @param {string} id */
function replayContextualGuide(id){
  const guide=guideDefinition(id);if(!guide||!GuideRegistry?.replayGuideState)return false;
  const replayGuideState=GuideRegistry.replayGuideState;
  if(activeGuideId===id)removeContextualGuide();
  if(updateUiPrefs(prefs=>({...replayGuideState(prefs,id,{version:guide.version,nowMs:Date.now()})}))===false)return false;
  captureEvent("guide_replay",{guideId:id});
  const returnFocus=document.activeElement;
  queueMicrotask(()=>showContextualGuide(id,{returnFocus,persistDeferred:true}));return true}
function contextualGuideState(){return cloneSnapshot(getUiPrefs().guideState||{})}
/** @param {Event} event */
function onContextualGuideAction(event){
  if(!firstSetGuideArmed)return;
  const target=event.target instanceof Element?event.target:null;
  if(target?.closest(".focus-shelf .saveset")&&firstSetGuideEligible()){
    firstSetGuideArmed=false;saveGuideTransition("first-set","completed");return}
  const control=/** @type {HTMLButtonElement|null} */(target?.closest(".focus-shelf .shelf__fieldbtn[data-shelf-field],.focus-shelf .shelf__pad[data-dir]"));
  if(!control||control.disabled)return;
  const key=workoutFocusKey(control);
  if(!key)return;
  const tapped=()=>$(key.sel);
  if(!showContextualGuide("first-set",{returnFocus:tapped,after:()=>tapped()?.click()}))return;
  event.preventDefault();event.stopImmediatePropagation()}

/* The running build's release in Settings' Version row, so an update can be confirmed on the phone: the worker
   that controls the page answers with its CACHE revision, the one it installs and serves under. Without a
   controlling worker the row stays "Version 1.0". */
function renderBuildRelease(){
  const el=$("#settingsRelease"),sw=navigator.serviceWorker;if(!el||!sw)return;
  /** @param {ServiceWorker|null} worker */
  const ask=worker=>{
    if(!worker)return;
    const channel=new MessageChannel();
    channel.port1.onmessage=event=>{const release=String(event.data?.release||"");if(/^\d+$/.test(release))el.textContent=` (${release})`};
    worker.postMessage({type:"taurifer:release"},[channel.port2])};
  ask(sw.controller);
  sw.addEventListener("controllerchange",()=>ask(sw.controller))}
/** @type {ServiceWorker|null} */
let pendingSwUpdate=null;
/** @type {boolean} */
let swReloadPending=false;
/** @type {DeviceGuidesUndoToastSlot} */
const swUpdateToastSlot={el:null,timer:null};
function maybeShowSwUpdateBanner(){
  if(!pendingSwUpdate||isWorkoutActive()||swUpdateToastSlot.el)return;
  showUndoToast({
    slot:swUpdateToastSlot,
    text:t("sw.update_ready"),
    undoLabel:t("sw.update_reload"),
    className:"review-toast--sw",
    undoRole:"sw-update-reload",
    duration:15000,
    onUndo:()=>{
      hideUndoToast(swUpdateToastSlot);
      if(!pendingSwUpdate)return;
      swReloadPending=true;
      try{pendingSwUpdate.postMessage({type:"taurifer:skip-waiting"})}catch{window.location.reload()}}})}
/** @param {ServiceWorkerRegistration|null|undefined} reg */
function watchSwRegistration(reg){
  if(!reg)return;
  /** @param {ServiceWorker|null} worker */
  const offer=worker=>{
    if(!worker)return;
    pendingSwUpdate=worker;
    maybeShowSwUpdateBanner()};
  if(reg.waiting)offer(reg.waiting);
  reg.addEventListener("updatefound",()=>{
    const installing=reg.installing;if(!installing)return;
    installing.addEventListener("statechange",()=>{
      if(installing.state==="installed"&&navigator.serviceWorker?.controller)offer(reg.waiting||installing)})});
  navigator.serviceWorker?.addEventListener("controllerchange",()=>{
    if(swReloadPending){swReloadPending=false;window.location.reload()}})}

  return{
    installTransferRenderState,openIosInstallSheet,closeIosInstallSheet,
    openPrivacySheet,closePrivacySheet,showContextualGuide,
    maybeShowContextualGuides,replayContextualGuide,contextualGuideState,
    onContextualGuideAction,renderBuildRelease,maybeShowSwUpdateBanner,
    watchSwRegistration,
  };
});
