/* Device UI preferences (repair/stamp/sync), appearance/theme, and install policy/banner/prompt/first-run-install helpers (Plan 088 X8c). */
(/** @param {typeof globalThis & {TauriferDevicePrefsUi?: {create: (host: DevicePrefsHost) => DevicePrefsUiApi}}} root */ function(root,create){
  root.TauriferDevicePrefsUi=Object.freeze({create});
})(typeof window!=="undefined"?window:globalThis,/** @param {DevicePrefsHost} host */ function create(host){
  "use strict";
  const {
    // state readers
    getState,isFirstRunActive,
    // storage boundary
    readUiPrefsRaw,writeUiPrefsRaw,withStorageLock,storageIO,
    // commands
    renderLandingDevice,redrawChart,renderSettings,openIosInstallSheet,
    maybeShowContextualGuides,setFirstRunOffer,installTransferConfirmDivergence,
    openModal,closeModal,toast,captureEvent,
    // pure helpers
    $,t,esc,isWork,installTransferMutationFrozen,installTransferStateMeaningful,
    installTransferOutboundMarker,
    // services
    InstallPolicy,GuideRegistry,
  }=host;

  // ---- Device UI prefs (ordinary backups exclude them; install transfer carries the logical value) ----
  const UI_PREF_STAMPS="__repforgePrefWrites";
  /** @param {unknown} value
   *  @returns {value is Record<string, unknown>} */
  const uiPrefObject=value=>!!value&&typeof value==="object"&&!Array.isArray(value);
  /** @param {unknown} a
   *  @param {unknown} b */
  const uiPrefEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  /** @param {string} raw
   *  @returns {{ok: true, value: unknown} | {ok: false, error: unknown}} */
  function parseJsonSafely(raw){
    try{return{ok:true,value:JSON.parse(raw)}}
    catch(error){return{ok:false,error}}}
  /** @returns {{ok: true, raw: string | null} | {ok: false, error: unknown}} */
  function tryReadUiPrefsRaw(){
    try{return{ok:true,raw:readUiPrefsRaw()}}
    catch(error){return{ok:false,error}}}
  /** @param {unknown} value
   *  @returns {value is Record<string, DevicePrefsStamp>} */
  function validUiPrefStamps(value){
    return uiPrefObject(value)&&Object.entries(value).every(([path,stamp])=>{
      const parsed=parseJsonSafely(path);
      if(!parsed.ok)return false;
      const parts=parsed.value;
      return Array.isArray(parts)&&parts.length>=1&&parts.length<=2&&
        parts.every(part=>typeof part==="string")&&parts[0]!==UI_PREF_STAMPS&&
        Array.isArray(stamp)&&stamp.length===2&&Number.isSafeInteger(stamp[0])&&stamp[0]>0&&
        typeof stamp[1]==="string"&&/^[a-f0-9]{32}$/.test(stamp[1])})}
  /** @returns {DeviceUiPrefs} */
  function loadUiPrefs(){
    const read=tryReadUiPrefsRaw();
    if(!read.ok||read.raw===null)return{};
    const parsed=parseJsonSafely(read.raw);
    return parsed.ok&&uiPrefObject(parsed.value)?/** @type {DeviceUiPrefs} */(parsed.value):{}}
  /** @param {DeviceUiPrefs} before
   *  @param {DeviceUiPrefs} after
   *  @returns {DevicePrefsChange[]} */
  function uiPrefChanges(before,after){
    /** @type {DevicePrefsChange[]} */
    const changes=[];
    for(const key of new Set([...Object.keys(before),...Object.keys(after)])){
      if(key===UI_PREF_STAMPS||uiPrefEqual(before[key],after[key]))continue;
      const prevVal=before[key],nextVal=after[key];
      if(["findingsSeen","collapsedProgramDays"].includes(key)&&
        (prevVal===undefined||Array.isArray(prevVal))&&Array.isArray(nextVal)&&
        [...(prevVal||[]),...nextVal].every(value=>typeof value==="string")){
        const prevList=/** @type {string[]} */(prevVal||[]);
        const nextList=/** @type {string[]} */(nextVal);
        for(const member of new Set([...prevList,...nextList])){
          const value=nextList.includes(member);
          if(value!==prevList.includes(member))changes.push({path:[key,member],kind:"member",value});
        }
      }else if(["guideState","stageTip"].includes(key)&&uiPrefObject(nextVal)){
        const previous=uiPrefObject(prevVal)?prevVal:{};
        for(const member of new Set([...Object.keys(previous),...Object.keys(nextVal)]))
          if(!uiPrefEqual(previous[member],nextVal[member]))changes.push({path:[key,member],
            kind:Object.hasOwn(nextVal,member)?"set":"remove",value:nextVal[member]});
      }else changes.push({path:[key],kind:Object.hasOwn(after,key)?"set":"remove",value:nextVal});
    }
    return changes}
  /** @param {DevicePrefsStamp} a
   *  @param {DevicePrefsStamp | undefined} b */
  const compareUiPrefStamp=(a,b)=>!b?1:a[0]-b[0]||(a[1]<b[1]?-1:a[1]>b[1]?1:0);
  /** @param {DeviceUiPrefs} prefs
   *  @param {DevicePrefsStampedChange[]} changes
   *  @returns {DeviceUiPrefs} */
  function applyUiPrefChanges(prefs,changes){
    /** @type {DeviceUiPrefs} */
    const next={...prefs};
    /** @type {Record<string, DevicePrefsStamp>} */
    const stamps={...(prefs[UI_PREF_STAMPS]||{})};
    for(const change of changes){
      const path=JSON.stringify(change.path);
      if(compareUiPrefStamp(change.stamp,stamps[path])<=0)continue;
      const[key,member]=change.path;
      if(change.kind==="member"){
        const cur=next[key];
        const values=new Set(Array.isArray(cur)?cur:[]);
        if(change.value)values.add(/** @type {string} */(member));
        else values.delete(/** @type {string} */(member));
        next[key]=[...values];
      }else{
        const cur=next[key];
        const target=member===undefined?next:uiPrefObject(cur)?{...cur}:{};
        const field=member===undefined?key:member;
        if(change.kind==="remove")delete target[field];else target[field]=change.value;
        if(member!==undefined)next[key]=target;
      }
      stamps[path]=change.stamp;
    }
    if(changes.length)next[UI_PREF_STAMPS]=stamps;
    return next}
  /** @type {DeviceUiPrefs} */
  let uiPrefs=loadUiPrefs();
  /** @type {number} */
  let uiPrefClock=0;
  /** @type {string | null} */
  let uiPrefWriter=null;
  /** @type {Map<string, DevicePrefsStampedChange>} */
  const uiPrefUnconfirmed=new Map();
  /** @type {Map<string, DevicePrefsStampedChange>} */
  const uiPrefOwned=new Map();
  /** @type {Promise<void> | null} */
  let uiPrefRepair=null;
  /** @type {number} */
  let uiPrefRepairGeneration=0;
  function getUiPrefs(){return uiPrefs}
  function reloadUiPrefs(){uiPrefs=loadUiPrefs();return uiPrefs}
  /** @param {DeviceUiPrefs} prefs */
  function replaceUiPrefs(prefs){
    writeUiPrefsRaw(JSON.stringify(prefs));
    uiPrefs=loadUiPrefs();
    return uiPrefs}
  function resetUiPrefRepairs(){uiPrefUnconfirmed.clear();uiPrefOwned.clear();uiPrefRepairGeneration++}
  /** @param {DeviceUiPrefs} prefs */
  function observeUiPrefClock(prefs){
    for(const stamp of Object.values(prefs[UI_PREF_STAMPS]||{}))
      if(Array.isArray(stamp)&&Number.isSafeInteger(stamp[0]))uiPrefClock=Math.max(uiPrefClock,stamp[0]);
  }
  function stageUiPrefRepairs(){
    if(!uiPrefOwned.size)return;
    const read=tryReadUiPrefsRaw();
    if(!read.ok)return;
    if(read.raw===null){resetUiPrefRepairs();return}
    const live=loadUiPrefs();observeUiPrefClock(live);
    // A metadata-free record is a legacy replacement, not a stamped race.
    if(!Object.hasOwn(live,UI_PREF_STAMPS)){resetUiPrefRepairs();uiPrefs=live;return}
    if(Object.hasOwn(live,UI_PREF_STAMPS)&&!validUiPrefStamps(live[UI_PREF_STAMPS]))return;
    for(const[path,change]of uiPrefOwned){
      const order=compareUiPrefStamp(change.stamp,live[UI_PREF_STAMPS]?.[path]);
      if(order>0)uiPrefUnconfirmed.set(path,change);
      else if(order<0){uiPrefOwned.delete(path);uiPrefUnconfirmed.delete(path)}
    }
  }
  /** @param {DevicePrefsStampedChange[]} changes */
  function publishUiPrefChanges(changes){
    const live=loadUiPrefs();
    if(Object.hasOwn(live,UI_PREF_STAMPS)&&!validUiPrefStamps(live[UI_PREF_STAMPS]))throw new Error("invalid UI preference stamps");
    const next=applyUiPrefChanges(live,changes);
    if(!uiPrefEqual(live,next))writeUiPrefsRaw(JSON.stringify(next));
    uiPrefs=next;observeUiPrefClock(next);return next}
  function repairUiPrefs(){
    stageUiPrefRepairs();
    if(uiPrefRepair||!uiPrefUnconfirmed.size||installTransferMutationFrozen()||!navigator.locks?.request)return;
    const generation=uiPrefRepairGeneration;let completed=false;
    uiPrefRepair=withStorageLock(storageIO,()=>{
      if(generation!==uiPrefRepairGeneration||installTransferMutationFrozen())return;
      stageUiPrefRepairs();
      const changes=[...uiPrefUnconfirmed.values()];
      const next=publishUiPrefChanges(changes);
      for(const change of changes){
        const path=JSON.stringify(change.path),current=uiPrefUnconfirmed.get(path),stamped=next[UI_PREF_STAMPS]?.[path];
        if(current===change&&stamped&&compareUiPrefStamp(stamped,change.stamp)>=0)uiPrefUnconfirmed.delete(path);
      }
      completed=true;
    }).catch(error=>{console.warn("ui prefs repair failed",error)}).finally(()=>{uiPrefRepair=null;if(completed||generation!==uiPrefRepairGeneration)repairUiPrefs()});
  }
  async function flushUiPrefs(){
    repairUiPrefs();
    while(uiPrefRepair){const repair=uiPrefRepair;await repair;if(uiPrefRepair===repair)break}
  }
  /** @param {(prefs: DeviceUiPrefs) => DeviceUiPrefs} update */
  function updateUiPrefs(update){
    if(installTransferMutationFrozen())return false;
    try{
      stageUiPrefRepairs();
      const live=loadUiPrefs(),rawChanges=uiPrefChanges(live,update(live));
      if(rawChanges.length){
        if(uiPrefWriter===null)uiPrefWriter=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,"0")).join("");
        const writer=uiPrefWriter;
        uiPrefClock=Math.max(Date.now(),uiPrefClock+1,...Object.values(live[UI_PREF_STAMPS]||{}).filter(Array.isArray).map(stamp=>stamp[0]+1));
        /** @type {DevicePrefsStampedChange[]} */
        const changes=rawChanges.map(change=>({...change,stamp:[uiPrefClock,writer]}));
        // Publication is synchronous. The lock only confirms or repairs it later.
        publishUiPrefChanges(changes);
        for(const change of changes){
          const path=JSON.stringify(change.path);uiPrefOwned.set(path,change);uiPrefUnconfirmed.set(path,change);
        }
      }else uiPrefs=live;
      repairUiPrefs();return true;
    }catch(error){console.warn("ui prefs save failed",error);return false}}
  /** @param {StorageEvent} event */
  function handleStorageEvent(event){
    if(event.key===null||event.newValue===null||installTransferMutationFrozen())resetUiPrefRepairs();
    stageUiPrefRepairs();
    if(uiPrefUnconfirmed.size&&!installTransferMutationFrozen()){
      try{publishUiPrefChanges([...uiPrefUnconfirmed.values()])}catch(error){console.warn("ui prefs repair failed",error)}
      repairUiPrefs();
    }else uiPrefs=loadUiPrefs();
    observeUiPrefClock(uiPrefs);
    repaintForTheme();
    if(document.body.classList.contains("is-settings"))renderSettings();
  }
  /** @param {string} k
   *  @param {unknown} v */
  function setUiPref(k,v){return updateUiPrefs(prefs=>({...prefs,[k]:v}))}
  const INSTALL_PREF_DEFAULTS=Object.freeze({installLastOfferedMilestone:null,installLastOfferedAt:null,
    installDismissedMilestone:null,installDismissedAt:null});
  function ensureInstallPolicyPrefs(){
    return updateUiPrefs(prefs=>({...INSTALL_PREF_DEFAULTS,...prefs}))}
  /** @param {{persist?: boolean}} [opts] */
  function ensureGuidePrefs({persist=true}={}){
    if(!GuideRegistry?.migrateLegacyTourDone)return;
    const migrate=GuideRegistry.migrateLegacyTourDone;
    if(persist)return updateUiPrefs(prefs=>({...migrate(prefs)}));
    else uiPrefs={...migrate(loadUiPrefs())}}

  /* ---- Appearance ----
     A UI pref, not a setting: which paper this device prefers says nothing about
     the training in a backup, and a setup link that repainted the recipient's app
     would be reading far past its remit. So it stays out of state.settings, out
     of export/import, and out of the shared-setup allowlist.

     "system" is a live answer rather than a stored light/dark, so a phone on a
     sunrise schedule follows it without the app being reopened, but only once
     the lifter has explicitly chosen it: with nothing stored yet, the default
     is light rather than a read of the device. Everything else below resolves
     the pick to the concrete value <html data-theme> carries, which is the
     only thing styles.css ever looks at. */
  /** @type {readonly DevicePrefsTheme[]} */
  const THEMES=["system","light","dark"];
  /* Browser chrome cannot read a CSS variable, so --bg is spelled out again here
     and in the pre-paint snippet in index.html. Three copies of two hexes; move
     all three together. */
  /** @type {Record<DevicePrefsResolvedTheme, string>} */
  const THEME_COLOR={light:"#F4F2EF",dark:"#141310"};
  const darkQuery=()=>window.matchMedia?.("(prefers-color-scheme: dark)")||null;
  /** @param {unknown} v
   *  @returns {DevicePrefsTheme} */
  const normalizeTheme=v=>typeof v==="string"&&THEMES.includes(/** @type {DevicePrefsTheme} */(v))?/** @type {DevicePrefsTheme} */(v):"light";
  const currentTheme=()=>normalizeTheme(uiPrefs.theme);
  /** @returns {DevicePrefsResolvedTheme} */
  const resolvedTheme=()=>{const pick=currentTheme();return pick==="system"?(darkQuery()?.matches?"dark":"light"):pick};
  function applyTheme(){
    const resolved=resolvedTheme();
    document.documentElement.dataset.theme=resolved;
    renderLandingDevice();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content",THEME_COLOR[resolved]);
    return resolved}
  /* The chart is painted into a canvas, so it is the one surface a token swap
     cannot reach on its own — it has already sampled the old palette. */
  function repaintForTheme(){applyTheme();redrawChart()}
  /** @param {unknown} v */
  function setTheme(v){const next=normalizeTheme(v),changed=next!==currentTheme(),saved=setUiPref("theme",next);
    repaintForTheme();
    if(saved&&changed)captureEvent("settings_changed",{setting:"theme"});return saved}
  function watchSystemTheme(){
    const q=darkQuery();
    if(!q?.addEventListener)return;
    q.addEventListener("change",()=>{if(currentTheme()==="system")repaintForTheme()})}

  // ---- Install / PWA helpers ----
  /** @type {DevicePrefsBeforeInstallPromptEvent | null} */
  let installPrompt=null;
  /** @type {DevicePrefsInstallDecision | null} */
  let installPresentedDecision=null;
  /** @param {DevicePrefsBeforeInstallPromptEvent} e */
  function setInstallPrompt(e){installPrompt=e}
  function clearInstallPrompt(){installPrompt=null}
  function getInstallPresentedDecision(){return installPresentedDecision}
  function clearInstallPresentedDecision(){installPresentedDecision=null}
  const isStandalone=()=>window.matchMedia?.("(display-mode: standalone)")?.matches===true||
    /** @type {Navigator & {standalone?: boolean}} */(window.navigator).standalone===true;
  const isIOS=()=>{const ua=navigator.userAgent||"";return /iphone|ipad|ipod/i.test(ua)||(navigator.platform==="MacIntel"&&(navigator.maxTouchPoints||0)>1)};
  /* iOS ships one installer — Safari's Share sheet — and every other iOS browser
     is that same engine without it. Those browsers name themselves in the UA, and
     so do the in-app webviews; nothing else on iOS can be told apart. */
  const IOS_NON_SAFARI=/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|OPR\/|YaBrowser|DuckDuckGo|Brave|FBAN|FBAV|FBIOS|Instagram|Line\/|Twitter|MicroMessenger|GSA\//i;
  const isIOSSafari=()=>isIOS()&&!IOS_NON_SAFARI.test(navigator.userAgent||"");
  const isChromium=()=>!/iphone|ipad|ipod/i.test(navigator.userAgent||"")&&
    /Chrome|Chromium|CriOS|EdgA|EdgiOS|OPR\//i.test(navigator.userAgent||"");
  /** The single decision about which install interface a browser gets. It reads
   *  capabilities and display mode — never screen size — in this order:
   *    "none"   already installed, or nothing worth offering
   *    "native" a deferred beforeinstallprompt is in hand (Chromium anywhere)
   *    "ios"    iOS/iPadOS Safari, which installs by hand from the Share sheet
   *    "safari" another browser on iOS/iPadOS, which cannot install at all
   *  Chrome's own install prompt is never drawn by Taurifer: "native" only means
   *  we hold the event that asks Chrome to show it.
   *  @returns {DevicePrefsInstallMode} */
  function installMode(){
    if(isStandalone())return "none";
    if(installPrompt)return "native";
    if(isIOS())return isIOSSafari()?"ios":"safari";
    return "none";
  }
  const IOS_SHARE_SVG='<svg class="ios-share" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v13"/><path d="M8 7l4-4 4 4"/><path d="M6 12H4v8h16v-8h-2"/></svg>';
  const INSTALL_TRAY_SVG='<svg class="installcard__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
    '<path d="M12 3v11"/><path d="M7.5 9.5 12 14l4.5-4.5"/><path d="M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg>';
  const INSTALL_SHARE_SVG='<svg class="installcard__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
    '<path d="M12 3v12"/><path d="M7.5 7.5 12 3l4.5 4.5"/><path d="M6 11H4v9h16v-9h-2"/></svg>';
  function installPolicySavedWorkouts(){
    return new Set((getState()?.log||[]).filter(isWork).map(row=>row.session)).size}
  function installPolicyTransferAvailable(){
    return typeof window.RepForgeInstallTransferContract?.validateEnvelopeIntegrity==="function"&&
      typeof window.RepForgeInstallTransfer?.captureLogicalSnapshot==="function"&&
      typeof navigator.locks?.request==="function"&&!!window.crypto?.subtle}
  /** @param {string} [source]
   *  @returns {DevicePrefsInstallDecision} */
  function installPolicyDecision(source="automatic"){
    if(!InstallPolicy?.evaluateInstallPolicy)return{state:"unsupported",eligible:false,milestone:null,reason:"policy-unavailable"};
    return InstallPolicy.evaluateInstallPolicy({
      platform:isIOS()?"ios":isChromium()?"chromium":"other",
      isIOSSafari:isIOSSafari(),hasInstallCapability:!!installPrompt,standalone:isStandalone(),
      hasMeaningfulData:installTransferStateMeaningful(getState()),savedWorkoutsCount:installPolicySavedWorkouts(),
      uiPrefs,nowMs:Date.now(),source,transferAvailable:installPolicyTransferAvailable()})}
  /** @param {DevicePrefsInstallDecision | null | undefined} decision */
  function recordInstallPolicyOffer(decision){
    const milestone=decision?.milestone;
    if(!Number.isInteger(milestone)||!InstallPolicy?.recordInstallOffer)return;
    const record=InstallPolicy.recordInstallOffer;
    updateUiPrefs(prefs=>({...record(prefs,{milestone:/** @type {number} */(milestone),nowMs:Date.now()})}))}
  /** @param {DevicePrefsInstallDecision | null | undefined} decision */
  function recordInstallPolicyDismissal(decision){
    const milestone=decision?.milestone;
    if(!Number.isInteger(milestone)||!InstallPolicy?.recordInstallDismissal)return;
    const record=InstallPolicy.recordInstallDismissal;
    updateUiPrefs(prefs=>({...record(prefs,{milestone:/** @type {number} */(milestone),nowMs:Date.now()})}))}
  function installInstructions(){
    if(isIOS())return t("install.ios_instructions",{icon:IOS_SHARE_SVG});
    if(installPrompt)return t("install.prompt_instructions");
    return t("install.browser_instructions");
  }
  /** Every surface that offers an install, refreshed from one reading of what the
   *  browser can do. Called whenever that reading can have changed. */
  function renderInstallSurfaces(){
    const mode=installMode(),automatic=installPolicyDecision(),manual=installPolicyDecision("manual-settings");
    $("#installBtn")?.classList.toggle("hidden",mode!=="native"||!automatic.eligible);
    $("#installApp")?.classList.toggle("hidden",!manual.eligible&&mode!=="safari");
    renderFirstRunInstall();
  }
  /* Which install offer was acted on (Plan 071 §5.1). Buttons bind
     triggerInstall directly, so the click names the surface. */
  /** @param {DevicePrefsInstallSource} source */
  function installSurface(source){
    if(source==="manual-settings")return"settings";
    const ev=source&&typeof source==="object"?/** @type {DevicePrefsEventLike} */(/** @type {unknown} */(source)):null;
    const id=ev?.currentTarget?.id||ev?.target?.closest?.("button")?.id||"";
    if(id==="installBtn")return"header";
    if(id==="installBannerAction")return"banner";
    if(id.startsWith("firstRunInstall"))return"landing";
    return isFirstRunActive()?"landing":"banner"}
  /** @param {string} surface
   *  @param {string} mode
   *  @param {string} outcome */
  function reportInstall(surface,mode,outcome){captureEvent("install_prompt_outcome",{surface,mode,outcome})}
  /** @param {string} action
   *  @param {Record<string, unknown>} [detail] */
  function reportLandingAction(action,detail={}){captureEvent("landing_action",{action,...detail})}
  /** @param {DevicePrefsInstallSource} [source] */
  async function triggerInstall(source="automatic"){
    const surface=installSurface(source);
    const requestSource=source==="manual-settings"?"manual-settings":"automatic";
    const decision=requestSource==="manual-settings"
      ?installPolicyDecision("manual-settings")
      :installPresentedDecision||installPolicyDecision();
    const mode=installMode();
    if(mode==="native"){
      // The event is single-use. Clearing it before the await is what makes a
      // second tap a no-op rather than a second prompt() on a spent event, and it
      // is also step 3 of the flow: consume it whatever the lifter chooses.
      const evt=installPrompt;installPrompt=null;
      let outcome="";
      if(evt){
        try{evt.prompt();reportInstall(surface,"native","prompted");const choice=await evt.userChoice;outcome=choice?.outcome||""}
        catch{outcome=""}
      }
      if(outcome==="accepted"||outcome==="dismissed")reportInstall(surface,"native",outcome);
      // Nothing is claimed that Chrome has not confirmed: only "accepted" reports
      // an install, and a dismissal simply leaves the section gone until Chrome
      // offers the event again.
      if(outcome==="accepted"){hideInstallBanner(false);closeFirstRunInstall();toast(t("toast.installing"))}
      else{
        if(outcome==="dismissed"&&requestSource==="automatic")recordInstallPolicyDismissal(decision);
        hideInstallBanner(false);closeFirstRunInstall()}
      renderSettings();renderInstallSurfaces();return}
    if(mode==="ios"){
      const marker=installTransferOutboundMarker();
      const recoveryState=marker?.phase==="awaiting-claim"?"ready"
        :marker?.phase==="creating"?"creating"
        :marker?.phase==="confirmed"?"success"
        :marker?.phase==="unknown-outcome"?(marker.outcomeCode==="claimed-expired"?"claimed-expired":"unknown")
        :null;
      if(!recoveryState&&!decision.eligible)return;
      const transfer=decision.reason==="ios-transfer";
      openIosInstallSheet(recoveryState||(transfer?"eligible":"manual"));
      reportInstall(surface,"ios","instructions_shown");return}
    if(mode==="safari"){showInstallBanner(true);reportInstall(surface,"manual","instructions_shown");return}
  }
  function installBannerEligible(){
    const decision=installPolicyDecision();
    if(!decision.eligible||!["eligible-milestone","ios-transfer"].includes(decision.state))return false;
    if(isFirstRunActive()||$("#onboarding")?.classList.contains("active"))return false;
    return true;
  }
  /** @param {boolean} [force] */
  function showInstallBanner(force){
    const b=$("#installBanner");if(!b)return;
    const outboundMarker=installTransferOutboundMarker();
    if(outboundMarker&&outboundMarker.phase!=="resumedDiverged"){
      const title=$(".installbanner__title");
      const body=$("#installBannerBody");
      const act=$("#installBannerAction");
      if(outboundMarker.phase==="confirmed"){
        if(title)title.textContent=t("install.transfer.confirmed_title")||"Workout Data Transferred";
        const isStale=outboundMarker.recoverySnapshot?.mutatedAfterCreation===true;
        if(body)body.textContent=isStale
          ?(t("install.transfer.stale_body")||"Your workout data was transferred to the installed app, but was modified here afterward. The installed app may not have recent changes.")
          :(t("install.transfer.confirmed_body")||"Your workout data was transferred to the installed app.");
      }else if(outboundMarker.phase==="awaiting-claim"||outboundMarker.phase==="creating"){
        if(title)title.textContent=t("install.transfer.pending_title")||"Transfer in Progress";
        if(body)body.textContent=t("install.transfer.pending_body")||"Open Taurifer from your Home Screen to complete the transfer.";
      }else{
        const claimedExpired=outboundMarker.outcomeCode==="claimed-expired";
        if(title)title.textContent=t(claimedExpired?"install.transfer.claimed_expired_title":"install.transfer.unknown_title");
        if(body)body.textContent=t(claimedExpired?"install.transfer.claimed_expired_body":"install.transfer.unknown_body");
      }
      if(act){
        act.classList.remove("hidden");
        const pending=["awaiting-claim","creating"].includes(outboundMarker.phase||"");
        act.textContent=t(pending?"install.card.ios_action":"install.transfer.resume_action")||"Resume in browser";
        act.onclick=installMode()==="ios"?triggerInstall:()=>showInstallTransferDivergenceDialog(installTransferConfirmDivergence);
      }
      b.classList.remove("hidden");
      return;
    }
    const mode=installMode();
    if(mode==="none")return;
    if(!force&&!installBannerEligible())return;
    const decision=force?installPolicyDecision("manual-settings"):installPolicyDecision();
    const bannerBody=$("#installBannerBody");
    if(bannerBody)bannerBody.innerHTML=mode==="safari"?esc(t("install.card.safari_only_body")):installInstructions();
    const act=$("#installBannerAction");
    if(act){
      if(mode==="native"){act.classList.remove("hidden");act.textContent=t("install.action");act.onclick=triggerInstall;}
      else if(mode==="ios"){act.classList.remove("hidden");act.textContent=t("install.card.ios_action");act.onclick=triggerInstall;}
      else act.classList.add("hidden");
    }
    installPresentedDecision=decision;
    if(!force)recordInstallPolicyOffer(decision);
    b.classList.remove("hidden");
    queueMicrotask(()=>maybeShowContextualGuides(["install"]));
  }
  /** @param {(() => unknown)} [onConfirm] */
  function showInstallTransferDivergenceDialog(onConfirm){
    let dialog=$("#installTransferDivergenceModal");
    if(!dialog){
      dialog=document.createElement("div");
      dialog.id="installTransferDivergenceModal";
      dialog.className="sheet sheet--divergence";
      dialog.setAttribute("role","dialog");
      dialog.setAttribute("aria-modal","true");
      dialog.setAttribute("aria-labelledby","divergenceTitle");
      dialog.innerHTML=`
      <div class="sheetband">
        <span class="sheetband__handle" aria-hidden="true"></span>
        <h2 class="sheetband__title" id="divergenceTitle">${esc(t("install.transfer.divergence_title")||"Permanent Divergence Warning")}</h2>
      </div>
      <div class="sheetbody">
        <p id="divergenceBody">${esc(t("install.transfer.divergence_body")||"If you resume in browser, future changes here and in the installed app will not merge and will develop separate workout histories.")}</p>
      </div>
      <div class="sheetfoot sheetfoot--pair">
        <button type="button" class="btn btn--steel" id="divergenceDismiss">${esc(t("dialog.cancel")||"Dismiss")}</button>
        <button type="button" class="btn btn--cta" id="divergenceConfirm">${esc(t("install.transfer.confirm_resume")||"Confirm and Resume")}</button>
      </div>
    `;
      dialog.setAttribute("aria-describedby","divergenceBody");
      document.body.appendChild(dialog);
    }
    const modal=dialog;
    const scrim=$("#iosInstallScrim");
    openModal(modal,{
      scrim,
      initialFocus:$("#divergenceDismiss"),
      onEscape:()=>closeModal(modal)
    });
    requestAnimationFrame(()=>{modal.classList.add("is-open");scrim?.classList.add("is-open")});
    const dismissBtn=$("#divergenceDismiss");
    if(dismissBtn)dismissBtn.onclick=()=>{closeModal(modal)};
    const confirmBtn=$("#divergenceConfirm");
    if(confirmBtn)confirmBtn.onclick=async()=>{
      closeModal(modal);
      if(onConfirm)await onConfirm();
    };
  }
  /** @param {boolean} [remember] */
  function hideInstallBanner(remember){
    $("#installBanner")?.classList.add("hidden");
    if(remember)recordInstallPolicyDismissal(installPresentedDecision);
    installPresentedDecision=null}
  function maybeShowInstallBanner(){if(installBannerEligible())showInstallBanner(false)}

  /** Write the install section from the current reading, or take it away. Rule 5:
   *  a browser with no mechanism gets no section at all, never a dead button. */
  function renderFirstRunInstall(){
    const sec=$("#firstRunInstall"),card=$("#firstRunInstallCard"),link=$("#firstRunInstallLink");
    if(!sec||!card)return;
    const mode=installMode(),decision=installPolicyDecision();
    const explanatory=mode==="safari"&&decision.state==="unsupported";
    const shown=decision.eligible||explanatory;
    link?.classList.toggle("hidden",!shown);
    if(!shown){sec.classList.add("hidden");card.innerHTML="";return}
    const body=mode==="native"?t("install.card.browser_body")
      :mode==="ios"?t("install.card.ios_body"):t("install.card.safari_only_body");
    const action=mode==="native"?t("install.card.browser_action"):mode==="ios"?t("install.card.ios_action"):"";
    card.innerHTML=(mode==="native"?INSTALL_TRAY_SVG:INSTALL_SHARE_SVG)+
      `<div class="installcard__text"><p class="installcard__title">${esc(t("install.card.title"))}</p>`+
      `<p class="installcard__body">${esc(body)}</p></div>`+
      (action?`<button type="button" class="btn btn--cta installcard__action" id="firstRunInstallAction">${esc(action)}</button>`:"");
    const act=$("#firstRunInstallAction");if(act)act.onclick=event=>{reportLandingAction("install");return triggerInstall(event)};
    installPresentedDecision=decision;
    sec.classList.remove("hidden");
  }
  /** Chrome accepted the install, or the app reports itself installed. Either way
   *  there is nothing left to install: the section goes, the choices stay. */
  function closeFirstRunInstall(){
    const sec=$("#firstRunInstall");if(sec)sec.classList.add("hidden");
    const card=$("#firstRunInstallCard");if(card)card.innerHTML="";
    installPresentedDecision=null;
    setFirstRunOffer(false);
  }

  return{
    UI_PREF_STAMPS,uiPrefObject,validUiPrefStamps,loadUiPrefs,
    getUiPrefs,reloadUiPrefs,replaceUiPrefs,resetUiPrefRepairs,
    flushUiPrefs,updateUiPrefs,handleStorageEvent,setUiPref,
    ensureInstallPolicyPrefs,ensureGuidePrefs,
    normalizeTheme,currentTheme,resolvedTheme,applyTheme,repaintForTheme,setTheme,watchSystemTheme,
    isStandalone,isIOS,isIOSSafari,installMode,installPolicyTransferAvailable,installPolicyDecision,
    recordInstallPolicyDismissal,renderInstallSurfaces,reportLandingAction,triggerInstall,
    showInstallBanner,showInstallTransferDivergenceDialog,hideInstallBanner,maybeShowInstallBanner,
    renderFirstRunInstall,closeFirstRunInstall,
    setInstallPrompt,clearInstallPrompt,getInstallPresentedDecision,clearInstallPresentedDecision,
  };
});
