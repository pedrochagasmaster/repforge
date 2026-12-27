/* Settings panel UI: render, commit, notifications controls & permission reconciliation,
   guide replay list, storage status note, profile settings & clear, and CSV/JSON export (Plan 088 X8b). */
(/** @param {typeof globalThis & {TauriferSettingsUi?: {create: (host: SettingsHost) => SettingsUiApi}}} root */ function(root,create){
  root.TauriferSettingsUi=Object.freeze({create});
})(typeof window!=="undefined"?window:globalThis,/** @param {SettingsHost} host */ function create(host){
  "use strict";
  const {
    // state readers
    getState,getRestClock,getNotify,getTelemetry,getMotion,getRestTimer,
    // commands
    setStateSettings,commitProposedState,reloadDraftAfterEffect,applyRest,syncWakeLock,
    render,toast,captureEvent,updateVoiceBtn,setDisclosure,download,shareFile,
    replayContextualGuide,maybeShowContextualGuides,openRowContextMenu,unlockRestAudio,setTheme,
    // pure helpers
    $,$$,t,esc,fmt,fmtPlain,fmtClock,today,parseDec,cloneSnapshot,
    normalizeNotify,normalizeSettings,normalizeRestSec,normHardRir,
    readDraftRaw,draftRirModeEffect,draftUnitConversionEffect,readRevision,
    isPt,toDisplay,toDisplayUnit,fromDisplayUnit,unitLabel,entryCardioSub,
    currentTheme,effortStage,stageSettings,stageForPick,installPolicyDecision,installMode,
    readLogRow,exerciseLabel,isWork,e1rm,rowMuscles,isMeasuredHardRir,partialCount,exportableState,
    // constants & services
    KEY,DEFAULTS,DRAFT_EFFECT_INVALID,STAGE_PICK,STAGE_LABEL,PER_SIDE_LOAD_SEMANTICS,
    I18N,GuideRegistry,ProgramEntry,DurableState,storageIO,
  }=host;

  /** @param {string} sel */
  const inputEl=sel=>/** @type {HTMLInputElement|null} */($(sel));
  /** @param {string} sel */
  const selectEl=sel=>/** @type {HTMLSelectElement|null} */($(sel));

  /** @type {number} */
  let settingsEditRevision=0;
  /** @type {number} */
  let notifyIntentGen=0;
  /** @type {boolean} */
  let notifyWanted=false;
  /** Saves of the switch still open. Until they end, the switch is what was last asked for. */
  let notifySaves=0;
  /** @type {boolean} */
  let notifyPending=false;
  /** @type {Promise<string>|null} */
  let notifyRequestInFlight=null;

  function notifyPermission(){
    const notify=getNotify();
    return notify?notify.permission():"unsupported"}
  function notifyEffective(){return!!getState().settings.notify?.enabled&&notifyPermission()==="granted"}
  function notifyOn(){return notifySaves?notifyWanted:notifyEffective()}
  function isNotifyPending(){return notifyPending}
  /** @param {boolean} enabled */
  function persistNotifyEnabled(enabled){
    const proposal=cloneSnapshot(getState()),notify=proposal.settings.notify||normalizeNotify();
    const asked={settings:{...proposal.settings,notify:normalizeNotify({...notify,enabled:!enabled})}};
    proposal.settings.notify=normalizeNotify({...notify,enabled:!!enabled});
    return commitProposedState(proposal,storageIO,{asked})}
  function notifyStatusText(){
    const perm=notifyPermission();
    if(notifyPending)return t("settings.notifications.status.pending");
    if(perm==="unsupported")return t("settings.notifications.next.unsupported");
    if(perm==="denied")return t("settings.notifications.next.denied");
    if(perm==="default")return t("settings.notifications.next.prompt");
    if(perm==="granted")return t("settings.notifications.permission",{status:t("settings.notifications.status.granted")});
    return t("settings.notifications.permission",{status:perm})}
  function paintNotifyControls(){
    const n=shownSettings().notify||normalizeNotify();
    const effective=notifyOn();
    const ne=inputEl("#notifyEnabled");if(ne)ne.checked=effective||notifyPending;
    const ntog=$("#notifyToggle");
    if(ntog){
      ntog.classList.toggle("is-on",effective||notifyPending);
      ntog.setAttribute("aria-pressed",effective?"true":"false");
      ntog.setAttribute("aria-busy",notifyPending?"true":"false");
      const name=t("settings.notifications.toggle_aria");
      if(name)ntog.setAttribute("aria-label",name)}
    const nt=inputEl("#notifyTimer");if(nt)nt.checked=n.timer!==false;
    const ns=inputEl("#notifySession");if(ns)ns.checked=n.session!==false;
    const nu=inputEl("#notifyUnfinished");if(nu)nu.checked=n.unfinished!==false;
    const nm=inputEl("#notifyMissed");if(nm)nm.checked=n.missed!==false;
    $$("#notifyTypes input").forEach(el=>{/** @type {HTMLInputElement} */(el).disabled=!effective});
    const ps=$("#notifyPermStatus");if(ps)ps.textContent=notifyStatusText()}
  function reconcileNotifyPermission(){
    const state=getState();
    const perm=notifyPermission();
    if(perm==="granted"){
      if(state.settings.notify?.enabled&&!notifySaves)notifyWanted=true;
      return}
    const wasEnabled=!!state.settings.notify?.enabled;
    if(wasEnabled){
      notifyIntentGen++;
      notifyWanted=false;
      notifyPending=false;
      void persistNotifyEnabled(false);
      return}
    if(notifyPending&&(perm==="denied"||perm==="unsupported")){
      notifyIntentGen++;
      notifyWanted=false;
      notifyPending=false}}
  /** @param {boolean} wanted */
  async function setNotificationsEnabled(wanted){
    wanted=!!wanted;
    notifyWanted=wanted;
    if(!wanted){
      notifyIntentGen++;
      notifyPending=false;
      notifySaves++;paintNotifyControls();
      try{await persistNotifyEnabled(false)}finally{notifySaves--}
      paintNotifyControls();
      return}
    if(notifyPending&&notifyRequestInFlight)return notifyRequestInFlight;
    const gen=notifyIntentGen;
    notifyPending=true;
    paintNotifyControls();
    const request=notifyRequestInFlight||(async()=>{
      let result="unsupported";
      const notify=getNotify();
      try{result=notify?await notify.request():"unsupported"}
      catch{result=notifyPermission()}
      return result})();
    notifyRequestInFlight=request;
    try{
      const result=await request;
      if(gen!==notifyIntentGen||!notifyWanted)return;
      const perm=notifyPermission();
      const granted=result==="granted"&&perm==="granted";
      notifyPending=false;
      if(!granted)notifyWanted=false;
      notifySaves++;paintNotifyControls();
      try{await persistNotifyEnabled(granted)}finally{notifySaves--}
      paintNotifyControls()}
    finally{if(notifyRequestInFlight===request)notifyRequestInFlight=null}}

  function renderGuideReplayList(){
    const list=$("#guideReplayList");
    if(!list||!GuideRegistry?.GUIDE_DEFINITIONS)return;
    list.innerHTML=GuideRegistry.GUIDE_DEFINITIONS.map(guide=>
      `<button type="button" class="btn btn--steel guide-replay__item" data-guide-replay="${esc(guide.id)}">`+
        `<span class="guide-replay__title">${esc(t(`guide.${guide.id}.title`))}</span>`+
        `<span class="guide-replay__body">${esc(t(`guide.${guide.id}.body`))}</span>`+
      `</button>`).join("");
    $$("#guideReplayList [data-guide-replay]").forEach(button=>{
      button.onclick=()=>{const id=button.dataset.guideReplay;if(id)replayContextualGuide(id)}
    })}

  // The browser's own answer, appended to the backup line. A stale answer from an
  // earlier render must not overwrite a newer one, and a browser without the API
  // reads the same as one that will not promise.
  // Each render paints the last answer at once and corrects it if the browser's has changed: painting the line alone
  // first made the note shrink and grow back on every save, which jolted everything below it.
  /** @type {number} */
  let storageNoteGen=0;
  /** @type {boolean|null} */
  let storagePersisted=null;
  /** @param {string} backupLine */
  function paintStorageNote(backupLine){
    const sn=$("#storageNote");if(!sn)return;
    /** @param {boolean|null} kept */
    const line=kept=>kept==null?backupLine:`${backupLine} ${t(kept?"settings.storage.persisted":"settings.storage.not_persisted")}`;
    sn.textContent=line(storagePersisted);
    const gen=++storageNoteGen;
    (async()=>{
      let kept=false;
      try{kept=(await navigator.storage?.persisted?.())===true}
      catch{kept=false}
      storagePersisted=kept;
      if(gen!==storageNoteGen)return;
      const text=line(kept);if(sn.textContent!==text)sn.textContent=text})()}

  /* Activation keeps the Basics on this device as the lifter's profile
     (OD-4): answered fields replace their old values, skipped ones leave them.
     The weight unit becomes the app's unit when no workout draft would need
     converting. Never part of a link, a state proposal's context or telemetry. */
  /** @param {SettingsAppState} proposal
   *  @param {SettingsBasicsInput|null|undefined} basics */
  function applyBasicsToProposal(proposal,basics){
    if(!basics||typeof basics!=="object")return;
    const {weightUnit,...answered}=basics;
    if(Object.keys(answered).length&&ProgramEntry?.normalizeProfile){
      const merged=ProgramEntry.normalizeProfile({...(proposal.profile||{}),...answered});
      if(merged.ok)proposal.profile=merged.value}
    if((weightUnit==="kg"||weightUnit==="lb")&&weightUnit!==proposal.settings?.unit&&!readDraftRaw())
      proposal.settings={...normalizeSettings(proposal.settings),unit:weightUnit}}
  const PROFILE_VALUE_KEYS=/** @type {const} */(["sex","birthDate","heightCm","heightUnit","weightKg","cardioExperience"]);
  /** @param {unknown} profile
   *  @returns {SettingsProfile} */
  function interpretedProfile(profile){
    if(!profile||typeof profile!=="object"||Array.isArray(profile))return{};
    const source=/** @type {Record<string, unknown>} */(profile);
    /** @type {Record<string, unknown>} */
    const interpreted={};
    for(const key of PROFILE_VALUE_KEYS){
      if(!Object.prototype.hasOwnProperty.call(source,key))continue;
      const result=ProgramEntry?.normalizeProfile?.({[key]:source[key]});
      if(result?.ok&&Object.prototype.hasOwnProperty.call(result.value,key))interpreted[key]=result.value[key]}
    return /** @type {SettingsProfile} */(interpreted)}
  /** @param {unknown} profile
   *  @returns {Array<[string, string]>} */
  function profileRows(profile){
    /** @type {Array<[string, string]>} */
    const rows=[];
    const clean=interpretedProfile(profile);
    if(clean.sex)rows.push([t("entry.section_profile.sex"),t(`entry.sex.${clean.sex}`)]);
    if(clean.birthDate){
      const [y,m,d]=clean.birthDate.split("-").map(Number);
      rows.push([t("entry.section_profile.birth_date"),new Date(Date.UTC(y,m-1,d)).toLocaleDateString(isPt()?"pt-BR":"en",{timeZone:"UTC",day:"numeric",month:"long",year:"numeric"})])}
    if(clean.heightCm){
      const total=Math.round(clean.heightCm/2.54);
      rows.push([t("entry.section_profile.height"),clean.heightUnit==="ftin"?`${Math.floor(total/12)}′ ${total%12}″`:`${Math.round(clean.heightCm)} cm`])}
    if(clean.weightKg)rows.push([t("entry.section_profile.weight"),`${fmt(toDisplay(clean.weightKg))} ${unitLabel()}`]);
    if(clean.cardioExperience)rows.push([t("entry.section_profile.cardio"),[t(`entry.cardio.${clean.cardioExperience}`),entryCardioSub(clean.cardioExperience)].filter(Boolean).join(" · ")]);
    return rows}
  function renderProfileSettings(){
    const row=$("#profileRow"),panel=$("#profilePanel"),list=$("#profileList");
    if(!row||!panel||!list)return;
    const state=getState();
    const profile=state.profile||{};
    const rows=profileRows(profile);
    const hasProfileRecord=Object.prototype.hasOwnProperty.call(state,"profile");
    row.hidden=!rows.length&&!hasProfileRecord;
    if(!rows.length)setDisclosure(row,panel,false);
    list.innerHTML=rows.map(([label,value])=>`<div class="settings-profile__row"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("")}
  async function clearProfile(){
    const state=getState();
    if(!Object.prototype.hasOwnProperty.call(state,"profile")||!confirm(t("settings.profile.clear_confirm")))return;
    const proposal=cloneSnapshot(state);delete proposal.profile;
    const result=await commitProposedState(proposal);
    if(result.localOk||result.idbOk){renderProfileSettings();toast(t("settings.profile.cleared"))}}
  /** @param {unknown} minJumpKg
   *  @param {string} unit */
  function displayMinJumpForUnit(minJumpKg,unit){
    const raw=Number(minJumpKg);
    const kg=Number.isFinite(raw)&&raw>0?raw:DEFAULTS.minJump;
    if(unit!=="lb")return kg;
    return Math.max(0.5,Math.round(toDisplayUnit(kg,"lb")*2)/2)}
  /** @param {unknown} rawVal
   *  @param {string} unit */
  function storedMinJumpFromDisplay(rawVal,unit){
    const n=parseDec(rawVal);
    if(!(Number.isFinite(n)&&n>0))return DEFAULTS.minJump;
    if(unit!=="lb")return n;
    return Math.max(0.05,Math.round(fromDisplayUnit(n,"lb")*1000)/1000)}
  /** The number is in the unit it was drawn in: a unit save that ends while a person types elsewhere does not redraw it.
   *  @param {SettingsRecord} shown */
  function minJumpFromField(shown){
    const field=inputEl("#minJump"),unit=field?.dataset.unit||shown.unit;
    return parseDec(field?.value)===displayMinJumpForUnit(shown.minJump,unit)?shown.minJump:storedMinJumpFromDisplay(field?.value,unit)}
  /** @param {string} toggleSel
   *  @param {string} inputSel
   *  @param {boolean} on */
  function paintSettingsToggle(toggleSel,inputSel,on){
    const inp=inputEl(inputSel);if(inp)inp.checked=!!on;
    const tog=$(toggleSel);if(tog){tog.classList.toggle("is-on",!!on);tog.setAttribute("aria-pressed",on?"true":"false")}}
  function renderSettings(){
    renderProfileSettings();
    renderGuideReplayList();
    for(const[key,{by}]of asked)if(!by)asked.delete(key);
    const state={settings:shownSettings()};
    const unitNow=state.settings.unit==="lb"?"lb":"kg";
    const mj=inputEl("#minJump"),rh=inputEl("#rirHigh"),hr=inputEl("#hardRir"),rs=inputEl("#restSec");
    const shownJump=displayMinJumpForUnit(state.settings.minJump,unitNow);
    if(mj){
      mj.value=String(shownJump);mj.dataset.unit=unitNow;
      mj.dataset.stepSize=unitNow==="lb"?"2.5":"0.5";
      mj.dataset.stepMin=unitNow==="lb"?"1":"0.5";
      mj.dataset.stepMax=unitNow==="lb"?"25":"10"}
    const jumpUnit=$("#minJumpUnit");if(jumpUnit)jumpUnit.textContent=unitNow;
    if(rh)rh.value=String(state.settings.rirHigh);if(hr)hr.value=String(state.settings.hardRir);
    if(rs)rs.value=String(state.settings.restSec);
    const langSel=selectEl("#lang");if(langSel){langSel.value=state.settings.lang;[...langSel.options].forEach(o=>{o.textContent=t("settings.lang."+o.value)})}
    const themeSel=selectEl("#theme");if(themeSel){themeSel.value=currentTheme();[...themeSel.options].forEach(o=>{o.textContent=t("settings.appearance."+o.value)})}
    paintUnitAndEffort();
    paintSettingsToggle("#voiceToggle","#voiceInputEnabled",!!state.settings.voiceInputEnabled);
    paintSettingsToggle("#maxSetToggle","#maxSetPrompts",state.settings.maxSetPrompts!==false);
    paintSettingsToggle("#slowRepToggle","#slowRepTaps",state.settings.slowRepTaps!==false);
    paintSettingsToggle("#warmupSuggestionsToggle","#warmupSuggestions",state.settings.warmupSuggestions!==false);
    paintSettingsToggle("#expandRepRangeToggle","#expandRepRange",state.settings.expandRepRange!==false);
    paintSettingsToggle("#restAutoStartToggle","#restAutoStart",state.settings.restAutoStart!==false);
    paintSettingsToggle("#restChimeToggle","#restChime",state.settings.restChime!==false);
    paintSettingsToggle("#keepAwakeToggle","#keepAwake",state.settings.keepAwake!==false);
    const telemetryEnabled=getTelemetry()?.isEnabled?.()!==false;
    const tt=$("#telemetryToggle");if(tt){tt.classList.toggle("is-on",telemetryEnabled);tt.setAttribute("aria-pressed",telemetryEnabled?"true":"false")}
    reconcileNotifyPermission();
    paintNotifyControls();
    updateVoiceBtn();
    // Rule 5: the row is there only when tapping it leads somewhere — Chrome's
    // prompt, the Safari sheet, or the explanation another iOS browser needs.
    const manualInstall=installPolicyDecision("manual-settings");
    const ia=$("#installApp");if(ia)ia.classList.toggle("hidden",!manualInstall.eligible&&installMode()!=="safari");
    const sec=normalizeRestSec(state.settings.restSec),disp=$("#restSecDisplay");
    if(disp)disp.textContent=sec?fmtClock(sec):t("settings.rest_off");
    const jumpDisp=$("#minJumpDisplay");if(jumpDisp)jumpDisp.textContent=fmt(shownJump);
    const rirDisp=$("#rirModeDisplay");if(rirDisp)rirDisp.textContent=t(STAGE_LABEL[effortStage()]);
    // A word or chip stage's explanation stands under its row while that is the stage (it was the panel's lede).
    const effortLede=$("#rirEffortLede");
    if(effortLede){effortLede.hidden=effortStage()==="c";effortLede.textContent=t("settings.effort_lede")}
    const langDisp=$("#langDisplay");if(langDisp)langDisp.textContent=t("settings.lang."+(I18N?.normalizeLang(state.settings.lang)||"en"));
    const le=state.settings.lastExport,ago=le?t("settings.storage.last_backup",{lastBackup:le.slice(0,10)}):t("settings.storage.last_backup_never");
    paintStorageNote(ago);
    // The warning carries its remedy while there is no backup (refinement audit A2, 2026-11-01).
    const backupNow=$("#storageBackupNow");if(backupNow)backupNow.hidden=!!le;
    const motion=getMotion();
    if(motion?.syncNativeControls)motion.syncNativeControls($("#settings"));
    else{
      $$("#settings [data-segment-input]").forEach(group=>{
        const inputId=group.dataset.segmentInput;
        const input=inputId?document.getElementById(inputId):null;
        group.classList.add("hidden");
        if(input){
          input.hidden=false;input.tabIndex=0;
          input.removeAttribute("aria-hidden");
          const labelledBy=group.getAttribute("aria-labelledby");
          if(labelledBy!=null)input.setAttribute("aria-labelledby",labelledBy);
          input.classList.add("select-flat")}
      });
      $$("#settings .native-stepper__buttons").forEach(buttons=>buttons.classList.add("hidden"));
    }
    const deg=$("#storageDegraded");
    if(deg){const on=!!DurableState.getStorageHealth().degraded;deg.textContent=on?t("settings.storage.degraded"):"";deg.classList.toggle("hidden",!on);deg.hidden=!on}
    const sz=$("#storageSize");if(sz){try{const bytes=new Blob([localStorage.getItem(KEY)||""]).size;sz.textContent=bytes>1048576?`${fmt(+(bytes/1048576).toFixed(1))} MB`:`${Math.max(1,Math.round(bytes/1024))} KB`}catch{sz.textContent="—"}}
  }

  /* Which settings a save changed (Plan 071 §5.5): names only, never values. */
  const SETTINGS_TELEMETRY=Object.freeze([["lang","language"],["unit","unit"],["rirMode","rir_mode"],["restSec","rest_timer"],
    ["restAutoStart","rest_timer"],["restChime","rest_timer"],
    ["voiceInputEnabled","voice"],["notify","notifications"],["minJump","progression"],
    ["rirHigh","progression"],["hardRir","progression"],["expandRepRange","progression"]]);
  /** @param {SettingsRecord|null|undefined} before
   *  @param {SettingsRecord|null|undefined} after */
  function reportSettingsChanged(before,after){
    const changed=new Set(SETTINGS_TELEMETRY.filter(([key])=>JSON.stringify(before?.[key])!==JSON.stringify(after?.[key])).map(([,name])=>name));
    for(const setting of changed)captureEvent("settings_changed",{setting})}
  /* While a Settings save is open, memory still holds the values from before it. The controls then show what was last
     asked for, and the next save compares with that: it holds only what it changes itself, so a value put back is saved
     and a refused one is not. A refused value stays here, with no save, for as long as a control may still show it.
     A unit or effort save also rewrites the workout in progress, so no second one starts while one is open: both
     controls and the Save button are disabled until it ends, and then show what is stored. */
  /** @type {Map<string, {value: unknown, by: object|null}>} */
  const asked=new Map();
  /** @returns {SettingsRecord} */
  function shownSettings(){
    const kept=getState().settings,shown={...kept};
    for(const[key,{value}]of asked)shown[key]=value;
    if(asked.has("notify"))shown.notify=normalizeNotify({...shown.notify,enabled:!!kept.notify?.enabled});
    return shown}
  const LOCKED='#unit,#unitSegments button,input[name="rirMode"],#rirModeRow,#saveSettings';
  const rewriteOpen=()=>asked.has("unit")||asked.has("rirMode");
  function paintUnitAndEffort(){
    const{unit,rirMode}=shownSettings(),un=selectEl("#unit"),locked=rewriteOpen();
    if(un)un.value=unit==="lb"?"lb":"kg";
    $$('input[name="rirMode"]').forEach(el=>{const r=/** @type {HTMLInputElement} */(el);r.checked=r.value===(rirMode==="effort"?"effort":"numeric")});
    $$(LOCKED).forEach(el=>{/** @type {HTMLButtonElement} */(el).disabled=locked})}
  /** The end of a unit or effort save. A control that lost focus because it was disabled gets it back.
   *  @param {Element|null} held */
  function endRewrite(held){
    asked.delete("unit");asked.delete("rirMode");
    paintUnitAndEffort();
    const motion=getMotion();motion?.syncNativeControls?.($("#unitSegments"));
    if(held?.matches(LOCKED)&&(!document.activeElement||document.activeElement===document.body))motion?.focusQuietly?.(held)}
  /** @param {boolean} [silent] */
  async function commitSettings(silent){
    const state=getState(),shown=shownSettings();
    const editRevision=settingsEditRevision;const settingsBefore=cloneSnapshot(state.settings);
    /** @param {string} sel
     *  @param {number} def
     *  @param {number} min */
    const num=(sel,def,min)=>{const n=parseDec(inputEl(sel)?.value);return Number.isFinite(n)&&n>=min?n:def};
    const proposal=cloneSnapshot(state);
    const locked=rewriteOpen(),oldUnit=shown.unit,newUnit=locked?oldUnit:selectEl("#unit")?.value==="lb"?"lb":"kg",
      oldLang=state.settings.lang,newLang=I18N?.normalizeLang(selectEl("#lang")?.value)||oldLang;
    const stagePick=stageSettings(stageForPick(inputEl('input[name="rirMode"]:checked')?.value));
    // A unit change commits on its own; the stage holds still under it.
    const newRirMode=locked||oldUnit!==newUnit?shown.rirMode:stagePick.rirMode;
    // No wait for draft writes here: Settings commits synchronously up to its enqueue, like every other setting. A draft
    // write still in flight changes the raw, and the effect's abort-if-changed precondition refuses the commit for a retry.
    const modeEffect=newRirMode===shown.rirMode?null:draftRirModeEffect(readDraftRaw(),newRirMode);
    if(modeEffect?.status===DRAFT_EFFECT_INVALID){
      paintUnitAndEffort();
      toast(t("toast.rir_locked_draft"));
      return{revision:readRevision(state),localOk:false,idbOk:false,cancelled:true}}
    const rsEl=inputEl("#restSec");let restSec;
    const restN=parseDec(rsEl?.value);
    if(Number.isFinite(restN)&&restN>=0&&!Number.isInteger(restN)){
      if(rsEl){rsEl.value=String(shown.restSec);rsEl.setAttribute("aria-invalid","true");rsEl.focus?.()}
      toast(t("validation.rest_frac"));restSec=shown.restSec}
    else{rsEl?.removeAttribute("aria-invalid");restSec=rsEl?num("#restSec",120,0):state.settings.restSec}
    const oldRestSec=state.settings.restSec;
    const originalDraftRaw=oldUnit===newUnit?null:readDraftRaw();
    const unitEffect=draftUnitConversionEffect(originalDraftRaw,oldUnit,newUnit);
    const maxSetEl=inputEl("#maxSetPrompts"),slowRepEl=inputEl("#slowRepTaps"),warmupEl=inputEl("#warmupSuggestions"),
      expandEl=inputEl("#expandRepRange"),restAutoEl=inputEl("#restAutoStart"),
      restChimeEl=inputEl("#restChime"),keepAwakeEl=inputEl("#keepAwake");
    const wanted=normalizeSettings({
      jumpPct:state.settings.jumpPct,minJump:oldUnit!==newUnit?shown.minJump:minJumpFromField(shown),rirHigh:num("#rirHigh",2,0),hardRir:num("#hardRir",4,0),restSec,
      lastExport:state.settings.lastExport,unit:newUnit,lang:newLang,rirMode:newRirMode,
      voiceInputEnabled:!!inputEl("#voiceInputEnabled")?.checked,
      maxSetPrompts:maxSetEl?maxSetEl.checked:state.settings.maxSetPrompts!==false,
      slowRepTaps:slowRepEl?slowRepEl.checked:state.settings.slowRepTaps!==false,
      warmupSuggestions:warmupEl?warmupEl.checked:state.settings.warmupSuggestions!==false,
      expandRepRange:expandEl?expandEl.checked:state.settings.expandRepRange!==false,
      restAutoStart:restAutoEl?restAutoEl.checked:state.settings.restAutoStart!==false,
      restChime:restChimeEl?restChimeEl.checked:state.settings.restChime!==false,
      keepAwake:keepAwakeEl?keepAwakeEl.checked:state.settings.keepAwake!==false,
      notify:normalizeNotify({enabled:!!state.settings.notify?.enabled,timer:!!inputEl("#notifyTimer")?.checked,session:!!inputEl("#notifySession")?.checked,unfinished:!!inputEl("#notifyUnfinished")?.checked,missed:!!inputEl("#notifyMissed")?.checked})});
    // The Save button asks for all the controls show, also where an earlier save is still open or was refused.
    /** @type {Record<string, unknown>} */
    const from={...shown};
    if(!silent)for(const key of asked.keys())if(key==="notify")from.notify={enabled:!!state.settings.notify?.enabled};else delete from[key];
    for(const[key,value]of Object.entries(wanted))
      if(JSON.stringify(value)!==JSON.stringify(from[key]))asked.set(key,{value,by:proposal});
    proposal.settings=DurableState.rebaseStateChange(from,wanted,state.settings);
    const before=DurableState.rebaseStateChange(wanted,from,state.settings);
    const rewrites=oldUnit!==newUnit||newRirMode!==shown.rirMode,held=document.activeElement;
    let result;
    try{
      if(rewrites)paintUnitAndEffort();
      result=await commitProposedState(proposal,storageIO,{effect:unitEffect||modeEffect,asked:{settings:before}})}
    finally{
      if(rewrites)endRewrite(held);
      for(const[key,last]of asked)if(last.by===proposal){if(result?.localOk||result?.idbOk)asked.delete(key);else last.by=null}}
    if(!(result.localOk||result.idbOk)){if(editRevision===settingsEditRevision)renderSettings();return result}
    // Overlapping held steps can retain an earlier completion in live state.
    // Once the latest edit commits, the durable owner supplies the settings to paint.
    if(editRevision===settingsEditRevision)setStateSettings(DurableState.getPersistHead().settings);
    const updated=getState();
    syncWakeLock();
    reportSettingsChanged(settingsBefore,updated.settings);
    if(modeEffect)await reloadDraftAfterEffect();
    // A length picked in the timer sheet holds for the session, but a new default
    // in Settings is the lifter saying it plainly — it wins.
    if(oldRestSec!==updated.settings.restSec||shown.restSec!==wanted.restSec)applyRest(getRestTimer().setLength(getRestClock(),0));
    if(oldUnit!==newUnit){
      const bw=inputEl("#sessionBodyweight");if(bw&&bw.value!==""){const n=parseDec(bw.value);if(Number.isFinite(n))bw.value=fmtPlain(toDisplayUnit(fromDisplayUnit(n,oldUnit),newUnit))}}
    if((oldLang!==updated.settings.lang||shown.lang!==updated.settings.lang)&&I18N)I18N.setLang(updated.settings.lang);
    if(editRevision===settingsEditRevision)render();
    if(!silent)toast(t("toast.settings_saved"));
    return result}
  function bumpEditRevision(){return ++settingsEditRevision}
  function commitChangedSettings(){settingsEditRevision++;return commitSettings(true)}

  /** @param {Array<Record<string, unknown>>} rows
   *  @param {(row: Record<string, unknown>, key: string, index: number) => string} [cellHtml] */
  function table(rows,cellHtml=(row,key)=>esc(row[key])){
    if(!rows.length)return`<div class="empty">${esc(t("stats.table.no_data"))}</div>`;
    const h=Object.keys(rows[0]);
    return`<table><thead><tr>${h.map(x=>`<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${rows.map((r,i)=>`<tr>${h.map(x=>`<td>${cellHtml(r,x,i)}</td>`).join("")}</tr>`).join("")}</tbody></table>`}

  /** @param {unknown} value */
  function csvCell(value){
    if(typeof value==="number"&&Number.isFinite(value))return `"${value}"`;
    const text=String(value??"");
    const safe=/^\s*[=+\-@\t\r]/.test(text)?`'${text}`:text;
    return `"${safe.replaceAll('"','""')}"`}
  function exportCsv(){
    const state=getState();
    const hr=normHardRir(state.settings.hardRir);
    /** @param {SettingsLogRow} row */
    const hasPerSideMetric=row=>(row?.metricDefinitions||[]).some(metric=>
      (metric?.semantic&&PER_SIDE_LOAD_SEMANTICS.has(metric.semantic))||metric?.semantic==="repsPerSide");
    /** @type {Array<[string, (r: SettingsLogRow) => unknown]>} */
    const cols=[
      ["session",r=>r.session],["date",r=>r.date],["day",r=>r.day],
      ["name",r=>exerciseLabel(r)],["performed_name",r=>r.performedName||""],["exercise_id",r=>r.exerciseId||""],
      ["set",r=>r.origin==="suggested-warmup"?`W${r.warmupOrdinal}`:r.set],["load",r=>readLogRow(r).totalLoad??""],["reps",r=>readLogRow(r).totalReps??""],
      ["load_per_side",r=>readLogRow(r).loadPerSide??""],["reps_per_side",r=>readLogRow(r).repsPerSide??""],["rir",r=>r.rir],
      ["e1rm",r=>{if(!isWork(r))return "";const value=readLogRow(r);return value.strengthComparable?+value.e1rm.toFixed(2):hasPerSideMetric(r)?"":+e1rm(+(r.load??0),+(r.reps??0)).toFixed(2)}],
      ["tonnage",r=>{if(!isWork(r))return "";const value=readLogRow(r);return Number.isFinite(value.tonnage)?+value.tonnage.toFixed(2):hasPerSideMetric(r)?"":+((+(r.load??0)||0)*(+(r.reps??0)||0)).toFixed(2)}],
      ["primary",r=>rowMuscles(r).primary],["secondary",r=>rowMuscles(r).secondary],
      ["is_hard_set",r=>(isWork(r)&&+(readLogRow(r).load??0)>0&&+(readLogRow(r).reps??0)>0&&isMeasuredHardRir(r,hr))?1:0],
      ["is_warmup",r=>r.warmup?1:0],
      ["bodyweight",r=>r.bodyweight??""],
      ["notes",r=>r.notes],["exercise_note",r=>r.exNote||""],["created",r=>r.created],["partial_reps",partialCount],
    ];
    const csv=[cols.map(c=>c[0]).join(","),
      ...state.log.map(r=>cols.map(c=>csvCell(c[1](r))).join(","))].join("\n");
    download(csv,`taurifer_log_${today()}.csv`,"text/csv");
  }

  /* Settings → Export backup JSON and the finish screen's backup cue (#817). The file is built and handed to the share
     sheet before anything is awaited, so the share stays inside the tap's user activation (iOS refuses a share that
     comes after the durable commit's lock and IndexedDB round trip). The backup time is committed only afterwards, and
     only when the file left the app: a completed share or a started download. A closed sheet records nothing. */
  /** @type {Promise<unknown>} */
  let backupExportPending=Promise.resolve();
  function exportJson(){
    const at=new Date().toISOString(),snapshot=cloneSnapshot(getState());snapshot.settings.lastExport=at;
    const text=JSON.stringify(exportableState(snapshot)),name=`taurifer_backup_${today()}.json`;
    const run=shareFile(text,name,"application/json","Taurifer backup").then(async outcome=>{
      if(outcome==="cancelled")return{outcome,cancelled:true,localOk:false,idbOk:false};
      const proposal=cloneSnapshot(getState());proposal.settings.lastExport=at;
      const result=await commitProposedState(proposal);
      renderSettings();
      return{...result,outcome}});
    backupExportPending=run.catch(()=>{});
    return run}
  function pendingBackupExport(){return backupExportPending}

  function bindDisclosures(){
    const restRow=$("#restSecRow");if(restRow)restRow.onclick=()=>setDisclosure(restRow,$("#restSecPanel"),!$("#restSecPanel")?.classList.contains("is-open"));
    const jumpRow=$("#minJumpRow");if(jumpRow)jumpRow.onclick=()=>setDisclosure(jumpRow,$("#minJumpPanel"),!$("#minJumpPanel")?.classList.contains("is-open"));
    // Choice rows open a native pull-down anchored to the row (the prototype, owner 2026-10-28): the current option is
    // checked, a choice applies through the row's own input and the settings commit (so its confirm path is unchanged),
    // then the rows are redrawn from what was stored; Esc or a tap outside dismisses it with focus back on the row.
    /** @param {HTMLElement} row
     *  @param {Array<[string, string]>} options
     *  @param {() => string} current
     *  @param {(value: string) => void} apply */
    const pullDown=async(row,options,current,apply)=>{
      const value=await openRowContextMenu({anchor:row,items:options.map(([v,label])=>({label,value:v,checked:v===current()}))});
      if(value!=null&&value!==current())apply(value)};
    const rirRow=$("#rirModeRow");if(rirRow)rirRow.onclick=()=>pullDown(rirRow,
      (/** @type {Array<"a"|"c">} */(["a","c"])).map(stage=>[STAGE_PICK[stage],t(STAGE_LABEL[stage])]),
      ()=>inputEl('input[name="rirMode"]:checked')?.value||"numeric",
      value=>{const radio=inputEl(`input[name="rirMode"][value="${value}"]`);if(radio){radio.checked=true;commitChangedSettings().then(renderSettings)}});
    const langRow=$("#langRow");if(langRow)langRow.onclick=()=>pullDown(langRow,
      [["en",t("settings.lang.en")],["pt",t("settings.lang.pt")]],
      ()=>selectEl("#lang")?.value||"en",
      value=>{const sel=selectEl("#lang");if(sel){sel.value=value;commitChangedSettings().then(renderSettings)}});
    const progRow=$("#progressionRow");if(progRow)progRow.onclick=()=>setDisclosure(progRow,$("#progressionDetails"),!$("#progressionDetails")?.classList.contains("is-open"));
    const notifyCfg=$("#notifyConfigRow");if(notifyCfg)notifyCfg.onclick=()=>setDisclosure(notifyCfg,$("#notifyTypes"),!$("#notifyTypes")?.classList.contains("is-open"));
    const dataBackup=$("#dataBackupRow");
    const toggleBackupPanel=()=>{
      const open=!$("#dataBackupPanel")?.classList.contains("is-open");
      setDisclosure(dataBackup,$("#dataBackupPanel"),open);
      if(open)requestAnimationFrame(()=>maybeShowContextualGuides(["backup"]))};
    if(dataBackup)dataBackup.onclick=toggleBackupPanel;
    // "Back up now" opens the same Backup & export the row does, brings it into view and puts focus on the backup.
    const backupNow=$("#storageBackupNow");if(backupNow)backupNow.onclick=()=>{
      const panel=$("#dataBackupPanel");if(!panel)return;
      if(!panel.classList.contains("is-open")&&dataBackup)toggleBackupPanel();
      requestAnimationFrame(()=>{
        panel.scrollIntoView({block:"center",behavior:getMotion()?.reducedMotion?.()?"auto":"smooth"});
        $("#exportJson")?.focus({preventScroll:true})})};
    const profileRow=$("#profileRow");if(profileRow)profileRow.onclick=()=>setDisclosure(profileRow,$("#profilePanel"),!$("#profilePanel")?.classList.contains("is-open"));
    const profileClear=$("#profileClear");if(profileClear)profileClear.onclick=()=>clearProfile();
    const dataImport=$("#dataImportRow");if(dataImport)dataImport.onclick=()=>setDisclosure(dataImport,$("#dataImportPanel"),!$("#dataImportPanel")?.classList.contains("is-open"));
    [["#restSecRow","#restSecPanel"],["#minJumpRow","#minJumpPanel"],["#progressionRow","#progressionDetails"],["#notifyConfigRow","#notifyTypes"],["#dataBackupRow","#dataBackupPanel"],["#profileRow","#profilePanel"],["#dataImportRow","#dataImportPanel"]].forEach(([b,p])=>setDisclosure($(b),$(p),false));
    setDisclosure($("#guideReplayToggle"),$("#guideReplayPanel"),false)}

  function bindControls(){
    const settingsRoot=$("#settings");
    if(settingsRoot)settingsRoot.addEventListener("input",()=>{settingsEditRevision++});
    const voiceTog=$("#voiceToggle");if(voiceTog)voiceTog.onclick=()=>{const c=inputEl("#voiceInputEnabled");if(c){c.checked=!c.checked;commitChangedSettings()}};
    const maxTog=$("#maxSetToggle");if(maxTog)maxTog.onclick=()=>{const c=inputEl("#maxSetPrompts");if(c){c.checked=!c.checked;commitChangedSettings()}};
    const slowTog=$("#slowRepToggle");if(slowTog)slowTog.onclick=()=>{const c=inputEl("#slowRepTaps");if(c){c.checked=!c.checked;commitChangedSettings()}};
    [["#warmupSuggestionsToggle","#warmupSuggestions"],["#expandRepRangeToggle","#expandRepRange"],
      ["#restAutoStartToggle","#restAutoStart"],["#restChimeToggle","#restChime"],["#keepAwakeToggle","#keepAwake"]].forEach(([togSel,chkSel])=>{
      const tog=$(togSel);if(tog)tog.onclick=()=>{const c=inputEl(chkSel);if(c){c.checked=!c.checked;if(chkSel==="#restChime"&&c.checked)unlockRestAudio();commitChangedSettings()}}});
    const telemetryTog=$("#telemetryToggle");if(telemetryTog)telemetryTog.onclick=()=>{
      const telemetry=getTelemetry();
      telemetry?.setEnabled?.(!(telemetry?.isEnabled?.()!==false));
      renderSettings()};
    const notifyTog=$("#notifyToggle");if(notifyTog)notifyTog.onclick=()=>{
      const on=notifyPending||notifyOn();
      setNotificationsEnabled(!on)};
    const saveBtn=$("#saveSettings");if(saveBtn)saveBtn.onclick=()=>commitSettings(false);
    ["#minJump","#rirHigh","#hardRir","#restSec","#unit","#lang"].forEach(sel=>{const el=$(sel);if(el)el.onchange=commitChangedSettings});
    // Appearance lives in UI prefs, so it never joins a state proposal.
    const themeSel=selectEl("#theme");if(themeSel)themeSel.onchange=()=>setTheme(themeSel.value);
    $$('input[name="rirMode"]').forEach(r=>{r.onchange=commitChangedSettings});
    const vi=inputEl("#voiceInputEnabled");if(vi)vi.onchange=commitChangedSettings;
    const ne=inputEl("#notifyEnabled");if(ne)ne.onchange=()=>setNotificationsEnabled(!!ne.checked);
    ["#notifyTimer","#notifySession","#notifyUnfinished","#notifyMissed"].forEach(sel=>{const el=$(sel);if(el)el.onchange=commitChangedSettings});
    const expCsv=$("#exportCsv");if(expCsv)expCsv.onclick=exportCsv;
    const expJson=$("#exportJson");if(expJson)expJson.onclick=exportJson}

  function bindEvents(){
    bindDisclosures();
    bindControls()}

  return{
    notifyPermission,notifyEffective,isNotifyPending,
    paintNotifyControls,reconcileNotifyPermission,setNotificationsEnabled,
    renderGuideReplayList,paintStorageNote,applyBasicsToProposal,interpretedProfile,
    renderProfileSettings,clearProfile,renderSettings,reportSettingsChanged,
    commitSettings,bumpEditRevision,commitChangedSettings,
    table,csvCell,exportCsv,exportJson,pendingBackupExport,bindEvents,
  };
});
