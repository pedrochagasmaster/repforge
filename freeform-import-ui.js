/* Free-form import UI (Plan 088 X4a). */
(/** @param {typeof globalThis & {TauriferFreeformImportUi?: {create: (host: FreeformImportHost) => object}}} root */ function(root,create){
  root.TauriferFreeformImportUi=Object.freeze({create});
})(typeof window!=="undefined"?window:globalThis,/** @param {FreeformImportHost} host */ function create(host){
  "use strict";
    const {t,$,$$,esc,renderOnboarding,captureEvent,toast,locTag,tp,programImportParseDeps,copyToClipboard,refreshFreeformControls,isPt,setUiPref,buildImportDraft,openImportReview,parseProgramSource,entryHeading,entryGroupLab,hasActiveProgram,entrySelectRoute,FREEFORM_SESSION_KEY,IMPORT_SOURCE_KEY,ProgramImport,parseSetsInput,parseRepsInput}=host;
/* ---- Free-form program import ----
 * A program a lifter already owns often exists only as a coach's message, a
 * spreadsheet dump or a note to self. Retyping it into the editor is where
 * setup gets abandoned, and Taurifer has no model of its own to read it with.
 * So the conversion is handed to an assistant the lifter already has on their
 * phone, deliberately and by hand: Taurifer writes the prompt around what was
 * pasted, the lifter taps ChatGPT or Claude, and the reply comes back through
 * the same import review a file goes through.
 *
 * This is not an integration. There is no key, no account and no request from
 * this app: the only thing that leaves the device is the text the lifter chose
 * to send, in a link they tapped. The pasted text and the reply live in memory
 * for the length of the flow; only which of the two doors was last used is
 * remembered, as a device-only UI pref. Neither is persisted, exported or
 * logged. See docs/adr/0014-free-form-program-import-handoff.md.
 */
const FREEFORM_MAX_CHARS=12000;
/* Past this the prefilled link stops being dependable across the two apps and
   their mobile shells, so the prompt travels on the clipboard instead. */
const FREEFORM_URL_MAX=6000;
const freeformCountLabel=()=>t("entry.freeform.count",{
  n:entryFreeformInput.length.toLocaleString(locTag()),
  max:FREEFORM_MAX_CHARS.toLocaleString(locTag())});
/** @type {Record<string, {base:string, param:string, label:string, copyLabel:string, copiedLabel:string}|undefined>} */
const FREEFORM_APPS={
  chatgpt:{base:"https://chatgpt.com/",param:"q",label:"entry.freeform.open_chatgpt",copyLabel:"entry.freeform.copy_chatgpt",copiedLabel:"entry.freeform.open_chatgpt_copied"},
  claude:{base:"https://claude.ai/new",param:"q",label:"entry.freeform.open_claude",copyLabel:"entry.freeform.copy_claude",copiedLabel:"entry.freeform.open_claude_copied"},
};
/** @type {Record<string,string|undefined>} */
const FREEFORM_NOT_IMPORTED_KEYS = {
  rest_times: "entry.freeform.not_imported.rest_times",
  rir_rpe: "entry.freeform.not_imported.rir_rpe",
  tempo: "entry.freeform.not_imported.tempo",
  supersets: "entry.freeform.not_imported.supersets",
  warmups: "entry.freeform.not_imported.warmups",
  cardio: "entry.freeform.not_imported.cardio",
  progression_rules: "entry.freeform.not_imported.progression_rules",
  deload: "entry.freeform.not_imported.deload",
  other_notes: "entry.freeform.not_imported.other_notes",
};
/** @type {"file"|"freeform"|null} */
let entryImportMode=null;
let entryFreeformInput="",entryFreeformReply="";
let entryFreeformStage=1;
/** @type {string|null} */
let entryFreeformLastProvider=null;
/** @type {FreeformGapResult|null} */
let entryFreeformGapResult=null;
/** @type {Record<string,string|undefined>} */
let entryFreeformGapAnswers={};
/** @type {Set<string>} */
let entryFreeformGapErrors=new Set();
/** @type {string|null} */
let entryFreeformStatus=null;
let entryFreeformReplyInvalidated=false;
/** @type {string|null} */
let entryFreeformFailReason=null;
/* The clipboard read is the only asynchronous step in this flow, so its result
   can arrive after the lifter has moved on. The epoch changes whenever the
   free-form session stops being the one the read was started for; the sequence
   number retires an older read when a newer one starts. */
let entryFreeformEpoch=0,entryFreeformClipboardSeq=0;
let entryFreeformClipboardBusy=false;
/** @type {string|null} */
let entryFreeformClipboardNote=null;
/** @type {Set<string>} */
const entryFreeformCopiedApps=new Set();
/* Managed import is an optional transport, not an alternate parser or program model.
 * A server-side Worker owns the API key, Turnstile and request limits. This
 * client only sends source after explicit tap, then uses startFreeformReview. */
const MANAGED_IMPORT_CONFIG_URL="/api/program-import/config";
let managedImportState="idle";
/** @type {{sitekey:string}|null} */
let managedImportConfig=null;
/** @type {string|null} */
let managedImportToken=null;
/** @type {string|null} */
let managedImportWidgetId=null;
/** @type {HTMLElement|null} */
let managedImportWidgetHost=null;
/** @type {Promise<void>|null} */
let managedImportScript=null;
let managedImportBusy=false;
/** @type {string|null} */
let managedImportError=null;
/** @type {AbortController|null} */
let managedImportController=null;
/** @type {number|null} */
let managedImportRetryAfterSec=null;
let managedImportRawReplyAvailable=false;
/** @type {Record<string,string|undefined>} */
const MANAGED_IMPORT_ERROR_KEYS={
  limit_reached:"entry.freeform.managed_rate_limited",
  challenge_failed:"entry.freeform.managed_challenge_failed",
  provider_unavailable:"entry.freeform.managed_provider_failed",
  unreadable_reply:"entry.freeform.managed_unreadable",
  invalid_program:"entry.freeform.managed_invalid",
  unavailable:"entry.freeform.managed_unavailable",
  quota_unavailable:"entry.freeform.managed_unavailable",
  origin_not_allowed:"entry.freeform.managed_unavailable"
};
/** @param {string|null} headerVal */
function parseRetryAfterSeconds(headerVal){
  if(!headerVal)return null;
  const trimmed=String(headerVal).trim();
  if(/^\d+$/.test(trimmed)){const n=Number(trimmed);return n>0?n:null}
  const parsed=Date.parse(trimmed);
  if(Number.isFinite(parsed)){const delta=Math.ceil((parsed-Date.now())/1000);return delta>0?delta:null}
  return null}
/** @param {number} seconds */
function formatRetryWait(seconds){
  if(!(Number.isFinite(seconds)&&seconds>0))return"";
  if(seconds<60)return t("entry.freeform.retry_seconds",{n:seconds,unit:tp(seconds,"second")});
  const mins=Math.ceil(seconds/60);
  return t("entry.freeform.retry_minutes",{n:mins,unit:tp(mins,"minute")})}
function clearManagedImportWidget(){
  managedImportToken=null;
  if(managedImportWidgetId!==null&&window.turnstile?.remove)
    try{window.turnstile.remove(managedImportWidgetId)}catch{}
  managedImportWidgetId=null;
  managedImportWidgetHost=null;
}
function abortManagedImport(){
  if(managedImportController){
    try{managedImportController.abort()}catch{}
    managedImportController=null;
  }
  managedImportBusy=false;
  managedImportError=null;
  managedImportRetryAfterSec=null;
  managedImportRawReplyAvailable=false;
  clearManagedImportWidget();
}
function updateManagedImportUI(){
  const panel=$("#entryManagedPanel");
  if(!panel)return;
  const ready=managedImportState==="ready";
  panel.hidden=!ready;
  // One honest note: the tab-only note no longer holds once text can be sent.
  const tabOnly=$("#entryFreeformPrivacy");
  if(tabOnly)tabOnly.hidden=ready;
  const lede=$("#entryManagedLede");
  if(lede&&entryFreeformStage===1)
    lede.textContent=t(ready?"entry.freeform.managed_lede":"entry.freeform.lede");
  const legacy=$("#entryFreeformContinue");
  if(legacy){
    legacy.textContent=t(ready?"entry.freeform.managed_external":"entry.freeform.continue");
    legacy.classList.toggle("btn--cta",!ready);
    legacy.classList.toggle("btn--ghost",ready);
  }
  const button=$("#entryManagedConvert");
  if(button){
    button.disabled=!ready||!freeformProgram()||!managedImportToken||managedImportBusy;
    button.setAttribute("aria-busy",managedImportBusy?"true":"false");
    button.textContent=t(managedImportBusy?"entry.freeform.managed_working":"entry.freeform.managed_submit");
  }
  const status=$("#entryManagedStatus");
  if(status){
    let text="";
    if(managedImportBusy)text=t("entry.freeform.managed_working");
    else if(managedImportError==="limit_reached"&&managedImportRetryAfterSec!==null&&managedImportRetryAfterSec>0)
      text=t("entry.freeform.managed_rate_limited_wait",{wait:formatRetryWait(managedImportRetryAfterSec)});
    else if(managedImportError)
      text=t(MANAGED_IMPORT_ERROR_KEYS[managedImportError]||"entry.freeform.managed_failed");
    status.textContent=text;
    status.hidden=!text;
    status.setAttribute("role",managedImportError?"alert":"status");
  }
  const repairBtn=$("#entryManagedRepair");
  if(repairBtn){
    const canRepair=!managedImportBusy&&managedImportRawReplyAvailable&&!!entryFreeformReply.trim();
    repairBtn.hidden=!canRepair;
    repairBtn.classList.toggle("hidden",!canRepair);
    repairBtn.onclick=()=>{
      if(!entryFreeformReply.trim())return;
      entryFreeformStage=3;
      entryFreeformStatus="unreadable";
      entryFreeformFailReason="invalid_json";
      entryFreeformLastProvider="taurifer";
      managedImportError=null;
      managedImportRawReplyAvailable=false;
      saveFreeformSession();
      renderOnboarding()};
  }
}
/* A config read that never reached the service (offline, timed out) may be tried again once the device is back
   online; a service that answered "unavailable" stays so until reload. */
let managedImportRetryable=false;
function loadManagedImportConfig(){
  if(managedImportState!=="idle")return;
  if(navigator.onLine===false){
    managedImportState="unavailable";managedImportRetryable=true;
    updateManagedImportUI();return;
  }
  managedImportState="loading";managedImportRetryable=false;
  // AbortSignal.timeout is missing from older Safari; a controller and a timer do the same everywhere.
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
  let answered=false;
  fetch(MANAGED_IMPORT_CONFIG_URL,{cache:"no-store",headers:{Accept:"application/json"},
    signal:controller.signal})
    .then(async res=>{
      answered=true;
      if(!res.ok)throw Error("unavailable");
      const info=await res.json();
      if(info?.enabled!==true||typeof info.sitekey!=="string"||
          info.sitekey.length<12)throw Error("unavailable");
      managedImportConfig={sitekey:info.sitekey};
      managedImportState="ready";
    })
    .catch(()=>{managedImportState="unavailable";managedImportRetryable=!answered})
    .finally(()=>{
      clearTimeout(timer);
      updateManagedImportUI();
      if(managedImportState==="ready")mountManagedImportWidget();
    });
}
function retryManagedImportConfig(){
  if(managedImportState!=="unavailable"||!managedImportRetryable||navigator.onLine===false)return false;
  managedImportState="idle";managedImportRetryable=false;return true}
function mount(){
window.addEventListener("online",()=>{
  if(retryManagedImportConfig()&&$("#entryManagedPanel"))loadManagedImportConfig()})}
function ensureManagedTurnstile(){
  if(typeof window.turnstile?.render==="function")return Promise.resolve();
  if(managedImportScript)return managedImportScript;
  managedImportScript=new Promise(/** @type {ConstructorParameters<typeof Promise<void>>[0]} */ ((resolve,reject)=>{
    const script=document.createElement("script");
    script.async=true;
    script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.onload=()=>typeof window.turnstile?.render==="function"?resolve():reject(Error("turnstile"));
    script.onerror=()=>reject(Error("turnstile"));
    document.head.appendChild(script);
  })).catch(err=>{managedImportScript=null;throw err});
  return managedImportScript;
}
async function mountManagedImportWidget(){
  const host=$("#entryManagedWidget");
  if(!host||managedImportState!=="ready"||entryFreeformStage!==1)return;
  if(managedImportWidgetHost===host&&managedImportWidgetId!==null)return;
  clearManagedImportWidget();
  managedImportWidgetHost=host;
  try{
    await ensureManagedTurnstile();
    if(managedImportWidgetHost!==host||!host.isConnected||
       entryFreeformStage!==1)return;
    // The awaited loader resolves only after Turnstile's render function exists.
    // Config is assigned before the ready state and is never cleared.
    managedImportWidgetId=(/** @type {NonNullable<Window['turnstile']>} */ (window.turnstile)).render(host,{
      sitekey:(/** @type {{sitekey:string}} */ (managedImportConfig)).sitekey,action:"program_import",
      theme:document.documentElement.dataset.theme==="dark"?"dark":"light",
      size:"flexible",
      callback:token=>{
        if(managedImportWidgetHost!==host)return;
        managedImportToken=token;
        // A fresh token answers a failed challenge, not a failed import: the
        // reset after a failed request must not hide that request's error.
        if(managedImportError==="challenge_failed")managedImportError=null;
        updateManagedImportUI();
      },
      "expired-callback":()=>{
        managedImportToken=null;
        updateManagedImportUI();
      },
      "error-callback":()=>{
        managedImportToken=null;
        managedImportError="challenge_failed";
        updateManagedImportUI();
      }
    });
  }catch{
    if(host.isConnected){
      managedImportError="challenge_failed";
      updateManagedImportUI();
    }
  }
}
/** @param {number} epoch @param {string} source */
function managedImportCurrent(epoch,source){
  return epoch===entryFreeformEpoch&&
    source===entryFreeformInput&&entryFreeformStage===1&&
    importSourceMode()==="freeform"&&!host.importDraft();
}
async function submitManagedImport(){
  if(managedImportBusy||managedImportState!=="ready"||
     !managedImportToken||!freeformProgram())return;
  const source=entryFreeformInput,epoch=entryFreeformEpoch;
  const token=managedImportToken;
  managedImportBusy=true;
  managedImportError=null;
  managedImportRetryAfterSec=null;
  managedImportRawReplyAvailable=false;
  managedImportToken=null;
  const controller=new AbortController();
  managedImportController=controller;
  const timeout=setTimeout(()=>controller.abort(),45000);
  updateManagedImportUI();
  try{
    const res=await fetch("/api/program-import",{
      method:"POST",headers:{"Content-Type":"application/json"},
      cache:"no-store",credentials:"same-origin",signal:controller.signal,
      body:JSON.stringify({source:source.trim(),locale:isPt()?"pt":"en",token})
    });
    const retryAfter=res.status===429?parseRetryAfterSeconds(res.headers?.get?.("Retry-After")):null;
    let result=null;
    try{result=await res.json()}catch{}
    if(!res.ok){
      if(retryAfter)managedImportRetryAfterSec=retryAfter;
      throw Error(res.status===429?"limit_reached":typeof result?.code==="string"?result.code:"provider_unavailable");
    }
    if(typeof result?.reply!=="string"||!result.reply.trim())
      throw Error("provider_unavailable");
    if(!managedImportCurrent(epoch,source))return;
    // Preserve unreadable replies so the lifter can edit or repair manually in Stage 3 without losing a rate-limit slot.
    const parsed=parseFreeformProgramReply(result.reply);
    if(!parsed||parsed.status==="unreadable"||(parsed.status!=="gaps"&&!parsed.exercises?.length)){
      captureEvent("program_import_parsed",{source:"freeform",outcome:"unreadable",gap_count:0});
      entryFreeformReply=result.reply;
      entryFreeformLastProvider="taurifer";
      managedImportRawReplyAvailable=true;
      saveFreeformSession();
      throw Error("unreadable_reply");
    }
    entryFreeformReply=result.reply;
    entryFreeformStatus=null;
    entryFreeformFailReason=null;
    entryFreeformStage=3;
    entryFreeformLastProvider="taurifer";
    saveFreeformSession();
    startFreeformReview();
  }catch(error){
    if(managedImportCurrent(epoch,source)){
      const message=error instanceof Error?error.message:(error&&typeof error==="object"&&"message" in error&&typeof error.message==="string"?error.message:null);
      managedImportError=controller.signal.aborted?"provider_unavailable":message;
    }
  }finally{
    clearTimeout(timeout);
    if(managedImportController===controller)managedImportController=null;
    managedImportBusy=false;
    managedImportToken=null;
    if(managedImportWidgetId!==null&&window.turnstile?.reset)
      try{window.turnstile.reset(managedImportWidgetId)}catch{}
    updateManagedImportUI();
  }
}


const FREEFORM_SESSION_TTL_MS=24*60*60*1000;
/** @param {Storage} store */
function readFreeformStore(store){
  try{
    const raw=store.getItem(FREEFORM_SESSION_KEY);
    if(!raw)return null;
    const data=JSON.parse(raw);
    if(Number.isFinite(data?.savedAt)&&Date.now()-data.savedAt>FREEFORM_SESSION_TTL_MS){
      try{store.removeItem(FREEFORM_SESSION_KEY)}catch{}
      return null}
    return data;
  }catch{return null}}
function loadFreeformSession(){
  const data=readFreeformStore(sessionStorage)||readFreeformStore(localStorage);
  if(!data)return false;
  if(typeof data.source==="string")entryFreeformInput=data.source;
  if(typeof data.reply==="string")entryFreeformReply=data.reply;
  if(Number.isInteger(data.stage)&&data.stage>=1&&data.stage<=3)entryFreeformStage=data.stage;
  if(typeof data.lastProvider==="string")entryFreeformLastProvider=data.lastProvider;
  entryFreeformCopiedApps.clear();
  if(Array.isArray(data.copiedApps))
    for(const app of data.copiedApps)if(FREEFORM_APPS[app])entryFreeformCopiedApps.add(app);
  return true;
}

function saveFreeformSession(){
  try{
    if(!entryFreeformInput&&!entryFreeformReply&&entryFreeformStage===1){
      try{sessionStorage.removeItem(FREEFORM_SESSION_KEY)}catch{}
      try{localStorage.removeItem(FREEFORM_SESSION_KEY)}catch{}
      return;
    }
    const data={
      source:entryFreeformInput||"",
      reply:entryFreeformReply||"",
      stage:entryFreeformStage||1,
      lastProvider:entryFreeformLastProvider||null,
      copiedApps:[...entryFreeformCopiedApps],
      savedAt:Date.now(),
    };
    const serialized=JSON.stringify(data);
    try{sessionStorage.setItem(FREEFORM_SESSION_KEY,serialized)}catch{}
    try{localStorage.setItem(FREEFORM_SESSION_KEY,serialized)}catch{}
  }catch{}
}

function clearFreeformSession(){
  try{sessionStorage.removeItem(FREEFORM_SESSION_KEY)}catch{}
  try{localStorage.removeItem(FREEFORM_SESSION_KEY)}catch{}
}
/* Which door a staged import came through, kept alive from the review commit to
   the activation that happens a screen later. It cannot ride importDraft, which
   closeImportReview nulls during the commit, nor the entry result, whose import
   route allows only "selected". Tab-scoped like the freeform session, carries no
   program content, and survives a reload between review and activation. */
/** @param {string} sourceType */
function setStagedImportSource(sourceType){
  try{sessionStorage.setItem(IMPORT_SOURCE_KEY,sourceType==="freeform"?"freeform":"file")}catch{}
}
function stagedImportSource(){
  try{return sessionStorage.getItem(IMPORT_SOURCE_KEY)==="freeform"?"freeform":"file"}catch{return"file"}
}
function clearStagedImportSource(){
  try{sessionStorage.removeItem(IMPORT_SOURCE_KEY)}catch{}
}

function resetFreeformImport(){
  abortManagedImport();
  entryFreeformEpoch++;
  entryFreeformClipboardNote=null;
  entryFreeformInput="";
  entryFreeformReply="";
  entryFreeformStage=1;
  entryFreeformLastProvider=null;
  entryFreeformGapResult=null;
  entryFreeformGapAnswers={};
  entryFreeformGapErrors.clear();
  entryFreeformStatus=null;
  entryFreeformFailReason=null;
  entryFreeformReplyInvalidated=false;
  entryFreeformCopiedApps.clear();
  clearFreeformSession();
}
/** Which import door this device used last. A preference about this screen, so
 *  it lives with the other device-only UI prefs and never touches state. */
function importSourceMode(){
  if(!entryImportMode)entryImportMode=host.uiPrefs().importSourceMode==="file"?"file":"freeform";
  return entryImportMode}
/** @param {string} mode @param {{render?: boolean}} [options] */
function setImportSourceMode(mode,{render=true}={}){
  const prev=importSourceMode();
  if(mode==="file"&&prev==="freeform"&&(entryFreeformInput.trim().length>10||entryFreeformReply.trim().length>10)){
    if(!confirm(t("entry.freeform.confirm_discard")))return;
  }
  entryImportMode=mode==="freeform"?"freeform":"file";
  // A file read picked on the other door belongs to that door's flow: a switch,
  // even one back before it lands, must not let it open a review here.
  if(entryImportMode!==prev)host.setProgramFileRead(null);
  setUiPref("importSourceMode",entryImportMode);
  // Clearing only the stored copy left the text in memory, so a lifter who
  // confirmed the discard got it back by switching doors again.
  if(entryImportMode==="file")resetFreeformImport();
  else loadFreeformSession();
  if(render)renderOnboarding()}
const freeformProgram=()=>String(entryFreeformInput||"").trim();
/** The prompt is one localized string: the lifter reads what they are sending
 *  before they send it, and the translation is reviewed like any other copy. */
function freeformPrompt(program=freeformProgram()){
  return t("entry.freeform.prompt",{program})}
/** The prefilled link, or null when the prompt is too long to travel in a URL. */
/** @param {string} app @param {string} prompt */
function freeformAppUrl(app,prompt){
  const spec=FREEFORM_APPS[app];
  if(!spec||!prompt)return null;
  const url=`${spec.base}?${spec.param}=${encodeURIComponent(prompt)}`;
  return url.length<=FREEFORM_URL_MAX?url:null}

/** @param {unknown} sidecar */
function captureUnsupportedWorkoutConcepts(sidecar){
  const grammar=window.RepForgeUnsupportedWorkoutGrammar;
  if(!grammar?.normalize)return;
  for(const category of grammar.normalize(sidecar))
    captureEvent("program_import_unsupported_concept",{category})}

/** @param {unknown} candidate */
function readFreeformGapEnvelope(candidate){return ProgramImport.readFreeformGapEnvelope(candidate,programImportParseDeps())}
/** @param {FreeformGapResult} gapResult @param {Record<string,string|undefined>} gapAnswers */
function assembleFreeformProgramDocument(gapResult,gapAnswers){return ProgramImport.assembleFreeformProgramDocument(gapResult,gapAnswers,gapResult?.envelope?.meta?undefined:freeformSourceName())}
/** @param {string} text */
function parseFreeformProgramReply(text){return ProgramImport.parseFreeformProgramReply(text,programImportParseDeps())}

/* A repair prompt that names what actually broke. Missing numbers are no longer
   a failure — they go to the gap step — so what is left is structural, and the
   lifter should be able to paste back something more useful than "try again". */
/** @type {Record<string,string|undefined>} */
const FREEFORM_REPAIR_KEYS={
  no_json:"entry.freeform.repair_no_json",
  invalid_json:"entry.freeform.repair_invalid_json",
  invalid_rows:"entry.freeform.repair_invalid_rows",
  assemble_failed:"entry.freeform.repair_assemble_failed",
};
function freeformRepairPrompt(){
  return t(FREEFORM_REPAIR_KEYS[entryFreeformFailReason||""]||FREEFORM_REPAIR_KEYS.no_json)}
/* Everything that has to still be true for a finished clipboard read to belong
   to this interaction. Compared by value, so a reply typed while the read was in
   flight, an edited source, a new stage, the other import door or an import
   review opened by any other route all retire the result. */
function freeformClipboardToken(){
  return{seq:entryFreeformClipboardSeq,epoch:entryFreeformEpoch,mode:importSourceMode(),
    stage:entryFreeformStage,source:entryFreeformInput,reply:entryFreeformReply}}
/** @param {ReturnType<typeof freeformClipboardToken>} token */
function freeformClipboardCurrent(token){
  return token.seq===entryFreeformClipboardSeq&&token.epoch===entryFreeformEpoch&&
    token.mode===importSourceMode()&&token.stage===entryFreeformStage&&
    token.source===entryFreeformInput&&token.reply===entryFreeformReply&&!host.importDraft()}

/* The note lives in the markup so a failed read never costs the caret: it is
   written in place rather than through a re-render, which would drop focus off
   the button the lifter just pressed and away from the manual field. */
/** @type {Record<string,string|undefined>} */
const FREEFORM_CLIPBOARD_NOTE_KEYS={
  empty:"entry.freeform.clipboard_empty",
  failed:"entry.freeform.clipboard_failed",
  unavailable:"entry.freeform.clipboard_unavailable",
};
/** @param {string|null} kind */
const freeformClipboardNoteText=kind=>
  kind&&FREEFORM_CLIPBOARD_NOTE_KEYS[kind]?t(FREEFORM_CLIPBOARD_NOTE_KEYS[kind]):"";
/** @param {string|null} kind */
function setFreeformClipboardNote(kind){
  entryFreeformClipboardNote=kind||null;
  const el=$("#entryFreeformClipNote");
  if(!el)return;
  el.textContent=freeformClipboardNoteText(kind);
  el.hidden=!kind;
  el.setAttribute("role",kind==="empty"?"status":"alert")}
/** @param {boolean} busy */
function setFreeformClipboardBusy(busy){
  const btn=$("#entryFreeformClipboard");
  if(!btn)return;
  btn.disabled=!!busy;
  btn.setAttribute("aria-busy",busy?"true":"false");
  btn.textContent=busy?t("entry.freeform.clipboard_busy"):t("entry.freeform.clipboard_import")}

/* The fast way back from the assistant. Clipboard is transport and nothing
   more: it fills the same reply the textarea fills and presses the same review
   action, so every reply — complete, gapped, prose-wrapped or unreadable — is
   read by exactly the code a typed reply goes through. */
async function importFreeformFromClipboard(){
  if(entryFreeformClipboardBusy)return false;
  const read=navigator.clipboard?.readText;
  if(typeof read!=="function"){setFreeformClipboardNote("unavailable");return false}
  // Started before any bookkeeping so the user-gesture chain that iOS Safari
  // requires for a clipboard read is not spent on our own work first.
  let pending;
  try{pending=navigator.clipboard.readText()}
  catch{setFreeformClipboardNote("failed");return false}
  entryFreeformClipboardSeq++;
  const token=freeformClipboardToken();
  entryFreeformClipboardBusy=true;
  setFreeformClipboardNote(null);
  setFreeformClipboardBusy(true);
  let text=null,failed=false;
  try{text=await pending}catch{failed=true}
  entryFreeformClipboardBusy=false;
  const current=freeformClipboardCurrent(token);
  setFreeformClipboardBusy(false);
  if(!current)return false;
  if(failed){setFreeformClipboardNote("failed");return false}
  if(!String(text||"").trim()){setFreeformClipboardNote("empty");return false}
  // From here it is an ordinary reply. No parsing, no recovery, no telemetry.
  entryFreeformReply=String(text);
  entryFreeformStatus=null;
  entryFreeformFailReason=null;
  setFreeformClipboardNote(null);
  saveFreeformSession();
  startFreeformReview();
  return true}

async function copyFreeformPrompt(){
  const program=freeformProgram();
  if(!program){toast(t("entry.freeform.needs_input"));return false}
  return copyToClipboard(freeformPrompt(program),
    "toast.freeform_prompt_copied","toast.freeform_copy_failed")}
/* The link itself does the navigating — a real anchor survives a standalone
   install where window.open does not. Long prompts are copied in advance via
   the two-tap flow, so navigation never races clipboard writes. */
/** @param {string} app @param {Event} [event] */
function openFreeformApp(app,event){
  const program=freeformProgram();
  if(!FREEFORM_APPS[app]||!program){
    event?.preventDefault?.();
    toast(t("entry.freeform.needs_input"));
    return false}
  const prompt=freeformPrompt(program);
  const isLong=freeformAppUrl(app,prompt)===null;
  captureEvent("program_import_handoff",{method:app,outcome:"opened",long_prompt:isLong});
  entryFreeformStage=3;
  entryFreeformLastProvider=app;
  saveFreeformSession();
  setTimeout(renderOnboarding,0);
  return true}
/** @param {Parameters<typeof buildImportDraft>[0]} source */
function loadFreeformProgram(source){
  host.setPendingImportIo(null);
  captureUnsupportedWorkoutConcepts(source.notImported);
  const draft=buildImportDraft(source,freeformSourceName());
  draft.sourceType="freeform";
  draft.notImported=source.notImported||[];
  draft.originalText=entryFreeformInput;
  draft.fromFirstRun=host.firstRunOpen();
  draft.onboarding=draft.fromFirstRun||!!$("#onboarding")?.classList.contains("active");
  resetFreeformImport();
  openImportReview(draft);
  return draft}

/** The reply becomes an ordinary import draft: same review, same activation. */
/** Where the program came from, as the review names it: Taurifer's own conversion, or text
 *  the lifter pasted back from their assistant. */
function freeformSourceName(){
  return t(entryFreeformLastProvider==="taurifer"?"entry.freeform.source_name_managed":"entry.freeform.source_name")}

function startFreeformReview(){
  const reply=String(entryFreeformReply||"").trim();
  if(!reply){toast(t("toast.freeform_empty"));return null}
  const source=parseFreeformProgramReply(reply);
  if(!source||source.status==="unreadable"){
    entryFreeformStatus="unreadable";
    entryFreeformFailReason=source?.reason||"no_json";
    captureEvent("program_import_parsed",{source:"freeform",outcome:"unreadable",gap_count:0});
    renderOnboarding();
    toast(t("toast.freeform_unreadable"));
    return null;
  }
  if(source.status==="gaps"){
    entryFreeformGapResult=source;
    entryFreeformGapAnswers={};
    entryFreeformGapErrors.clear();
    captureEvent("program_import_parsed",{source:"freeform",outcome:"gaps",gap_count:source.gaps.length});
    renderOnboarding();
    return null;
  }
  if(!source.exercises?.length){
    entryFreeformStatus="unreadable";
    entryFreeformFailReason="invalid_rows";
    captureEvent("program_import_parsed",{source:"freeform",outcome:"unreadable",gap_count:0});
    toast(t("toast.freeform_unreadable"));
    return null;
  }
  captureEvent("program_import_parsed",{source:"freeform",outcome:"complete",gap_count:0});
  return loadFreeformProgram(source);
}

function submitFreeformGaps(){
  if(!entryFreeformGapResult)return;
  entryFreeformGapErrors.clear();
  const gaps=entryFreeformGapResult.gaps||[];
  for(const gap of gaps){
    const val=entryFreeformGapAnswers[gap.key];
    if(gap.field==="sets"){
      if(parseSetsInput(val)===null)entryFreeformGapErrors.add(gap.key);
    }else if(gap.field==="reps"){
      if(parseRepsInput(val)===null)entryFreeformGapErrors.add(gap.key);
    }
  }
  if(entryFreeformGapErrors.size>0){
    renderOnboarding();
    const firstInvalid=$(".entry__field-input.is-invalid");
    if(firstInvalid)try{firstInvalid.focus()}catch{}
    return;
  }
  const assembledDoc=assembleFreeformProgramDocument(entryFreeformGapResult,entryFreeformGapAnswers);
  const parsed=parseProgramSource(assembledDoc);
  if(!parsed||!parsed.exercises||!parsed.exercises.length){
    entryFreeformStatus="unreadable";
    entryFreeformFailReason="assemble_failed";
    entryFreeformGapResult=null;
    renderOnboarding();
    toast(t("toast.freeform_unreadable"));
    return;
  }
  parsed.notImported=entryFreeformGapResult.notImported||[];
  entryFreeformGapResult=null;
  entryFreeformGapAnswers={};
  loadFreeformProgram(parsed);
}

/* One route, two doors. A Taurifer file is one shape of "I already have a
   program"; a coach's message pasted as text is the other, and the lifter
   arriving with the second should not have to recognise the first. */
function renderImportSourceStep(){
  return importSourceMode()==="freeform"?renderFreeformSourceStep():renderImportFileStep()}
function renderImportFileStep(){
  return entryHeading(t("entry.import_source.title"))+`<p class="onb__explain">${esc(t("entry.import_source.lede"))}</p>`+
    (hasActiveProgram()?`<p class="entry__active" role="status">${esc(t("entry.active_notice"))}</p>`:"")+
    `<div class="onb__opts entry__import-doors">`+
      entryImportDoor("entryImportPick","download","entry.import_source.pick","entry.import_source.pick_cap")+
      entryImportDoor("entryFreeformSwitch","clipboard","entry.import_source.to_freeform","entry.import_source.to_freeform_cap")+`</div>`+
    `<div class="entry__switch entry__switch--doors">`+entryWriteOwnLink()+`</div>`}
/* Plan 072 §7's two choices. Each one acts on tap, as the doors always have:
   a navigation button, not a selection that waits for Continue. */
/** @param {string} id @param {string} icon @param {string} key @param {string} capKey */
function entryImportDoor(id,icon,key,capKey){
  return `<button type="button" class="radio-card entry__import-door" id="${id}">`+
    `<span class="radio-card__icon icon-mask icon-mask--${icon}" aria-hidden="true"></span>`+
    `<span class="radio-card__body"><span class="radio-card__title">${esc(t(key))}</span>`+
    `<span class="radio-card__cap">${esc(t(capKey))}</span></span></button>`}
/* The quiet way out of the import route. A lifter who has a program in their
   head rather than in a file or a message can write it themselves in Build.
   It is a route change, not a request: nothing is sent and nothing is read. */
function entryWriteOwnLink(){
  return `<button type="button" class="btn btn--ghost entry__write-own" id="entryWriteOwn">${esc(t("entry.import_source.write_own"))}</button>`}
/* The import route's own controls (Plan 064 R4c). wireEntryDom makes one call
   to this, so the shared handler list stays R4a's and R4b's. */
/** @param {string} app */
function freeformAppLink(app){
  const program=freeformProgram();
  const spec=FREEFORM_APPS[app];
  if(!spec)return"";
  if(!program){
    return `<a class="btn btn--steel entry__freeform-app is-disabled" data-freeform-app="${esc(app)}"`+
      ` href="${esc(spec.base)}" target="_blank" rel="noopener noreferrer"`+
      ` aria-disabled="true" aria-describedby="entryFreeformNeeds"`+
      `>${esc(t(spec.label))}</a>`}
  const prompt=freeformPrompt(program);
  const directUrl=freeformAppUrl(app,prompt);
  if(directUrl){
    return `<a class="btn btn--steel entry__freeform-app" data-freeform-app="${esc(app)}"`+
      ` href="${esc(directUrl)}" target="_blank" rel="noopener noreferrer"`+
      `>${esc(t(spec.label))}</a>`}
  if(entryFreeformCopiedApps.has(app)){
    return `<a class="btn btn--steel entry__freeform-app" data-freeform-app="${esc(app)}" data-freeform-copied="true"`+
      ` href="${esc(spec.base)}" target="_blank" rel="noopener noreferrer"`+
      `>${esc(t(spec.copiedLabel))}</a>`}
  return `<button type="button" class="btn btn--steel entry__freeform-app" data-freeform-app="${esc(app)}" data-freeform-long="true"`+
    `>${esc(t(spec.copyLabel))}</button>`}
function renderFreeformSourceStep(){
  if(entryFreeformGapResult)return renderFreeformGapsStep();
  const program=freeformProgram();
  const lineCount=entryFreeformInput?entryFreeformInput.split(/\r?\n/).filter(Boolean).length:0;

  const summaryHtml=entryFreeformStage>1
    ?`<div class="entry__freeform-summary"><span>${esc(t("entry.freeform.source_summary",{lines:lineCount}))}</span><button type="button" class="btn btn--steel btn--sm" id="entryFreeformEditSource">${esc(t("entry.freeform.edit_source"))}</button></div>`
    :"";

  let bodyHtml="";
  if(entryFreeformStage===1){
    bodyHtml=
      `<label class="entry__field entry__field--area"><span>${esc(t("entry.freeform.input_label"))}</span>`+
      `<textarea id="entryFreeformIn" rows="7" maxlength="${FREEFORM_MAX_CHARS}" spellcheck="false" autocapitalize="off" placeholder="${esc(t("entry.freeform.input_placeholder"))}">${esc(entryFreeformInput)}</textarea></label>`+
      `<p class="entry__hint" id="entryFreeformCount">${esc(freeformCountLabel())}</p>`+
      `<p class="entry__hint" id="entryFreeformNeeds"${program?" hidden":""}>${esc(t("entry.freeform.needs_input"))}</p>`+
      `<p class="entry__explain" id="entryFreeformPrivacy" role="note"${managedImportState==="ready"?" hidden":""}>${esc(t("entry.freeform.privacy"))}</p>`+
      `<div class="entry__managed" id="entryManagedPanel" hidden>`+
        `<p class="entry__explain entry__managed-disclosure" role="note">${esc(t("entry.freeform.managed_privacy"))}</p>`+
        `<div class="entry__managed-widget" id="entryManagedWidget" aria-label="${esc(t("entry.freeform.managed_verify"))}"></div>`+
        `<button type="button" class="btn btn--cta" id="entryManagedConvert" disabled>${esc(t("entry.freeform.managed_submit"))}</button>`+
        `<p class="entry__notice entry__notice--warn" id="entryManagedStatus" role="status" hidden></p>`+
        `<button type="button" class="btn btn--steel hidden" id="entryManagedRepair" hidden>${esc(t("entry.freeform.managed_repair"))}</button>`+
      `</div>`+
      `<button type="button" class="btn btn--cta entry__managed-fallback" id="entryFreeformContinue"${program?"":" disabled"}>${esc(t("entry.freeform.continue"))}</button>`;
  }else if(entryFreeformStage===2){
    bodyHtml=
      entryGroupLab(t("entry.freeform.stage2_title"),"wand")+
      `<p class="entry__hint">${esc(t("entry.freeform.stage2_hint"))}</p>`+
      `<div class="entry__freeform-apps">${freeformAppLink("chatgpt")}${freeformAppLink("claude")}</div>`+
      `<details class="entry__freeform-preview"><summary>${esc(t("entry.freeform.preview_prompt"))}</summary><pre class="entry__freeform-prompt-preview">${esc(freeformPrompt(program))}</pre></details>`+
      `<p class="entry__switch"><button type="button" class="btn btn--ghost" id="entryFreeformCopy">${esc(t("entry.freeform.copy"))}</button></p>`;
  }else if(entryFreeformStage===3){
    let unreadableNotice="";
    if(entryFreeformStatus==="unreadable"){
      unreadableNotice=
        `<div class="entry__notice entry__notice--warn" role="alert"><strong>${esc(t("entry.freeform.unreadable_title"))}</strong>`+
        `<p>${esc(t(entryFreeformFailReason==="invalid_json"
          ?"entry.freeform.unreadable_invalid_json_body":"entry.freeform.unreadable_body"))}</p>`+
        `<div class="btnrow"><button type="button" class="btn btn--steel" id="entryFreeformCopyRepair">${esc(t("entry.freeform.copy_repair_prompt"))}</button>`+
        `<button type="button" class="btn btn--ghost" id="entryFreeformTryAnother">${esc(t("entry.freeform.try_another"))}</button></div></div>`;
    }
    const invalidatedNotice=entryFreeformReplyInvalidated
      ?`<p class="entry__notice entry__notice--info" role="status">${esc(t("entry.freeform.edit_source_warning"))}</p>`
      :"";
    bodyHtml=
      invalidatedNotice+
      unreadableNotice+
      entryGroupLab(t("entry.freeform.stage3_title"),"clipboard")+
      `<p class="entry__hint">${esc(t("entry.freeform.stage3_hint"))}</p>`+
      // The fastest way back from the assistant, and the first thing under the
      // heading. Manual paste stays exactly where it was, one divider below.
      `<button type="button" class="btn btn--cta" id="entryFreeformClipboard">${esc(t("entry.freeform.clipboard_import"))}</button>`+
      `<p class="entry__notice entry__notice--warn" id="entryFreeformClipNote" role="alert"${entryFreeformClipboardNote?"":" hidden"}>`+
        `${esc(freeformClipboardNoteText(entryFreeformClipboardNote))}</p>`+
      `<p class="entry__divider">${esc(t("entry.freeform.clipboard_or"))}</p>`+
      `<label class="entry__field entry__field--area"><span class="visually-hidden">${esc(t("entry.freeform.stage3_title"))}</span>`+
      `<textarea id="entryFreeformOut" rows="7" spellcheck="false" autocapitalize="off" placeholder="${esc(t("entry.freeform.output_placeholder"))}">${esc(entryFreeformReply)}</textarea></label>`+
      `<button type="button" class="btn btn--cta" id="entryFreeformReview">${esc(t("entry.freeform.review"))}</button>`+
      `<div class="btnrow"><button type="button" class="btn btn--steel" id="entryFreeformTryAnother">${esc(t("entry.freeform.try_another"))}</button>`+
      `<button type="button" class="btn btn--ghost btn--destructive" id="entryFreeformStartOver">${esc(t("entry.freeform.start_over"))}</button></div>`;
  }

  return entryHeading(t("entry.freeform.title"))+`<p class="onb__explain">${esc(t("entry.freeform.paste_intro"))}</p>`+
    `<details class="entry-disclosure"><summary>${esc(t("entry.freeform.how"))}</summary><p>${esc(t("entry.freeform.lede"))}</p></details>`+`<p class="onb__explain" id="entryManagedLede" hidden>${esc(t(entryFreeformStage===1&&managedImportState==="ready"?"entry.freeform.managed_lede":"entry.freeform.lede"))}</p>`+
    (hasActiveProgram()?`<p class="entry__active" role="status">${esc(t("entry.active_notice"))}</p>`:"")+
    summaryHtml+
    `<div class="entry__freeform ph-no-capture">${bodyHtml}</div>`+
    `<div class="entry__switch entry__switch--doors"><button type="button" class="btn btn--ghost" id="entryFreeformFile">${esc(t("entry.freeform.to_file"))}</button>`+
    entryWriteOwnLink()+`</div>`}

function renderFreeformGapsStep(){
  // The sole caller checks that the gap result exists before rendering this step.
  const gaps=(/** @type {FreeformGapResult} */ (entryFreeformGapResult)).gaps||[];
  const notImported=(/** @type {FreeformGapResult} */ (entryFreeformGapResult)).notImported||[];
  let notImportedHtml="";
  if(notImported.length){
    const items=notImported.map(cat=>t(FREEFORM_NOT_IMPORTED_KEYS[cat]||"entry.freeform.not_imported.other_notes")).join(", ");
    notImportedHtml=`<p class="entry__notice entry__notice--info" role="status">${esc(t("entry.freeform.not_imported_notice",{items}))}</p>`;
  }
  /** @param {FreeformGap} gap */
  const gapField=gap=>{
    const isSets=gap.field==="sets";
    const val=entryFreeformGapAnswers[gap.key]||"";
    const hasError=entryFreeformGapErrors.has(gap.key);
    const label=isSets
      ?t("entry.freeform.gap_sets_label",{exercise:gap.name})
      :t("entry.freeform.gap_reps_label",{exercise:gap.name});
    const placeholder=isSets?t("entry.freeform.gap_sets_placeholder"):t("entry.freeform.gap_reps_placeholder");
    return `<label class="entry__field"><span>${esc(label)}</span>`+
      `<input type="text" class="entry__field-input${hasError?" is-invalid":""}"${hasError?' aria-invalid="true"':""} data-gap-key="${esc(gap.key)}" value="${esc(val)}" placeholder="${esc(placeholder)}"></label>`;
  };
  // One heading per training day: a coach's day label ("TREINO A – Peito/Ombro/Tríceps (segunda)")
  // repeated on every field crowded out the exercise each field asks about.
  /** @type {Array<{day:string, gaps:FreeformGap[]}>} */
  const days=[];
  for(const gap of gaps){
    let group=days.find(d=>d.day===gap.day);
    if(!group)days.push(group={day:gap.day,gaps:[]});
    group.gaps.push(gap)}
  const gapRows=days.map(group=>
    `<fieldset class="entry__gap-day"><legend class="entry__gap-day-title">${esc(group.day)}</legend>`+
      group.gaps.map(gapField).join("")+
    `</fieldset>`).join("");

  return entryHeading(t("entry.freeform.gaps_title"))+
    `<p class="onb__explain">${esc(t(entryFreeformLastProvider==="taurifer"?"entry.freeform.gaps_lede_managed":"entry.freeform.gaps_lede"))}</p>`+
    notImportedHtml+
    (entryFreeformGapErrors.size?`<p class="entry__notice entry__notice--warn" role="alert">${esc(t("entry.freeform.gap_error"))}</p>`:"")+
    `<div class="entry__gaps-list">${gapRows}</div>`+
    `<div class="btnrow btnrow--primary-first"><button type="button" class="btn btn--cta" id="entryFreeformSubmitGaps">${esc(t("entry.freeform.gaps_submit"))}</button>`+
    `<button type="button" class="btn btn--steel" id="entryFreeformBackToReply">${esc(t("entry.freeform.back_to_reply"))}</button></div>`;
}

/** @param {HTMLElement|null} root */
function wireEntryImportControls(root){
  const writeOwn=/** @type {HTMLElement|null|undefined} */ (root?.querySelector("#entryWriteOwn"));
  if(writeOwn)writeOwn.onclick=()=>{
    /* A sixth exit from the paste door, after the five in ADR 0014. The pasted
       program belongs to this flow, so it is dropped before Build opens. */
    /* Owner decision (#295, 2026-10-01): ask first when text was pasted, as
       the switch to the file door does. */
    /* ADR 0014: ask whenever text was pasted. There is no length exception
       (SPEC-02): a short coach note such as "3x10 curls" is still the lifter's. */
    if((entryFreeformInput.trim().length>0||entryFreeformReply.trim().length>0)&&!confirm(t("entry.freeform.confirm_write_own")))return;
    resetFreeformImport();
    entrySelectRoute("build")}}
function wireFreeformAppControls(){
  $$("[data-freeform-app]").forEach(/** @param {HTMLElement & {dataset: DOMStringMap & {freeformApp:string}}} el */ el=>{
    if(el.tagName==="BUTTON"){
      el.onclick=async(/** @type {MouseEvent} */ event)=>{
        event?.preventDefault?.();
        const app=el.dataset.freeformApp;
        const ok=await copyFreeformPrompt();
        captureEvent("program_import_handoff",{method:app,outcome:ok?"copied":"copy_failed",long_prompt:true});
        if(ok){
          entryFreeformCopiedApps.add(app);
          refreshFreeformControls();
        }
      };
    }else{
      el.onclick=(/** @type {MouseEvent} */ event)=>openFreeformApp(el.dataset.freeformApp,event);
    }
  });}
function wireFreeformSourceControls(){
  /* B's hub enters Import on the file door; the paste door is one switch
     away, and choosing it starts a free-form import as the hub card did. */
  const freeformSwitch=$("#entryFreeformSwitch");
  if(freeformSwitch)freeformSwitch.onclick=()=>{
    captureEvent("program_import_started",{source:"freeform"});
    setImportSourceMode("freeform")};
  const freeformFile=$("#entryFreeformFile");
  if(freeformFile)freeformFile.onclick=()=>setImportSourceMode("file");
  const freeformIn=$("#entryFreeformIn");
  if(freeformIn)freeformIn.oninput=()=>{
    entryFreeformInput=freeformIn.value.slice(0,FREEFORM_MAX_CHARS);
    entryFreeformCopiedApps.clear();
    refreshFreeformControls()};
  const managedConvert=$("#entryManagedConvert");
  if(managedConvert)managedConvert.onclick=submitManagedImport;
  if($("#entryManagedPanel")){
    retryManagedImportConfig();
    if(managedImportState==="idle")loadManagedImportConfig();
    updateManagedImportUI();
    if(managedImportState==="ready")mountManagedImportWidget();
  }
}
function wireFreeformHandoffControls(){
  const freeformContinue=$("#entryFreeformContinue");
  if(freeformContinue)freeformContinue.onclick=()=>{
    if(!freeformProgram())return;
    abortManagedImport();
    entryFreeformStage=2;
    saveFreeformSession();
    renderOnboarding();
  };
  const freeformEditSource=$("#entryFreeformEditSource");
  if(freeformEditSource)freeformEditSource.onclick=()=>{
    if(entryFreeformReply.trim().length>0){
      entryFreeformReply="";
      entryFreeformReplyInvalidated=true;
      toast(t("entry.freeform.edit_source_warning"));
    }
    entryFreeformStage=1;
    saveFreeformSession();
    renderOnboarding();
  };
  const freeformOut=$("#entryFreeformOut");
  if(freeformOut)freeformOut.oninput=()=>{
    entryFreeformReply=freeformOut.value;
    entryFreeformStatus=null;
    entryFreeformFailReason=null;
    if(entryFreeformClipboardNote)setFreeformClipboardNote(null);
    saveFreeformSession();
  };
  wireFreeformAppControls();
  const freeformCopy=$("#entryFreeformCopy");
  if(freeformCopy)freeformCopy.onclick=async()=>{
    const ok=await copyFreeformPrompt();
    const prompt=freeformPrompt();
    const isLong=Object.keys(FREEFORM_APPS).some(app=>freeformAppUrl(app,prompt)===null);
    captureEvent("program_import_handoff",{method:"copy",outcome:ok?"copied":"copy_failed",long_prompt:isLong});
    if(ok){
      for(const app of Object.keys(FREEFORM_APPS)){
        entryFreeformCopiedApps.add(app);
      }
      entryFreeformStage=3;
      entryFreeformLastProvider="copy";
      saveFreeformSession();
      renderOnboarding();
    }
  };
}
function wireFreeformReviewControls(){
  const freeformTryAnother=$("#entryFreeformTryAnother");
  if(freeformTryAnother)freeformTryAnother.onclick=()=>{
    entryFreeformStage=2;
    entryFreeformStatus=null;
    saveFreeformSession();
    renderOnboarding();
  };
  const freeformStartOver=$("#entryFreeformStartOver");
  if(freeformStartOver)freeformStartOver.onclick=()=>{
    if((entryFreeformInput.trim().length>10||entryFreeformReply.trim().length>10)&&!confirm(t("entry.freeform.confirm_start_over")))return;
    resetFreeformImport();
    renderOnboarding();
  };
  const freeformCopyRepair=$("#entryFreeformCopyRepair");
  if(freeformCopyRepair)freeformCopyRepair.onclick=async()=>{
    await copyToClipboard(freeformRepairPrompt(),
      "entry.freeform.toast_repair_copied","toast.freeform_copy_failed");
  };
  const freeformClipboard=$("#entryFreeformClipboard");
  if(freeformClipboard)freeformClipboard.onclick=()=>importFreeformFromClipboard();
  const freeformReview=$("#entryFreeformReview");if(freeformReview)freeformReview.onclick=()=>startFreeformReview();
  const submitGaps=$("#entryFreeformSubmitGaps");if(submitGaps)submitGaps.onclick=()=>submitFreeformGaps();
  const backToReply=$("#entryFreeformBackToReply");if(backToReply)backToReply.onclick=()=>{entryFreeformGapResult=null;entryFreeformGapErrors.clear();renderOnboarding();};
  $$("[data-gap-key]").forEach(/** @param {HTMLInputElement & {dataset: DOMStringMap & {gapKey:string}}} input */ input=>{
    input.oninput=()=>{
      entryFreeformGapAnswers[input.dataset.gapKey]=input.value;
      entryFreeformGapErrors.delete(input.dataset.gapKey);
    };
  });
}
    return {openFreeformApp,freeformProgram,setImportSourceMode,freeformPrompt,freeformCountLabel,parseFreeformProgramReply,readFreeformGapEnvelope,assembleFreeformProgramDocument,setStagedImportSource,resetFreeformImport,importSourceMode,freeformAppUrl,renderImportSourceStep,freeformAppLink,wireFreeformAppControls,updateManagedImportUI,saveFreeformSession,wireEntryImportControls,wireFreeformSourceControls,wireFreeformHandoffControls,wireFreeformReviewControls,stagedImportSource,clearFreeformSession,clearStagedImportSource,mount,entryFreeformStage:()=>entryFreeformStage,FREEFORM_NOT_IMPORTED_KEYS:()=>FREEFORM_NOT_IMPORTED_KEYS,FREEFORM_APPS:()=>FREEFORM_APPS};
});
