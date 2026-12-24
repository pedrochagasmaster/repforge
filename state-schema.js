/* Validation and migration for durable snapshots. */
(function attachStateSchema(root) {
  "use strict";

  const STORAGE_REV = "_storageRevision";

  const STORAGE_FOLLOWUP = "_storageFollowUp";

  const STORAGE_DRAFT_TXN = "_storageDraftTransaction";

  const STORAGE_SETUP_TXN = "_storageSetupActivation";

  const PENDING_EFFECT_MAX_RAW = 1000000;

  const DRAFT_EFFECT_VALID = "valid";

  const DRAFT_EFFECT_INVALID = "invalid";

  const DRAFT_EFFECT_NONE = "none";

  const DRAFT_PRECONDITION_MATCH_ONLY = "match-only";

  const DRAFT_PRECONDITION_ABORT_CHANGED = "abort-changed";

  const DRAFT_PRECONDITION_ABORT_SAME_DAY = "abort-same-day";

  // The app preserves a live snapshot's signed zero. Durable revisions start at one.
  function readRevision(snapshot,includeZero=false) {
    return Number.isInteger(snapshot?.[STORAGE_REV]) && (snapshot[STORAGE_REV] > 0 || includeZero && snapshot[STORAGE_REV] === 0)
      ? snapshot[STORAGE_REV]
      : 0;
  }

  function isCoherentV1TransitionIn(tin){
    return isDraftRecord(tin)&&isBoundedTransitionValue(tin)&&
      tin.schemaVersion===1&&tin.status==="committed"&&
      typeof tin.transitionId==="string"&&tin.transitionId.trim()!==""&&
      typeof tin.proposalHash==="string"&&tin.proposalHash.trim()!==""&&
      typeof tin.archiveId==="string"&&tin.archiveId.trim()!==""&&
      typeof tin.confirmedAt==="string"&&tin.confirmedAt.trim()!==""&&
      isDraftRecord(tin.successor)&&isDraftRecord(tin.predecessor)&&
      typeof tin.successor.programId==="string"&&tin.successor.programId.trim()!==""&&
      typeof tin.predecessor.programId==="string"&&tin.predecessor.programId.trim()!==""}

  function isCoherentV1TransitionOut(tout){
    return isDraftRecord(tout)&&isBoundedTransitionValue(tout)&&
      tout.schemaVersion===1&&
      typeof tout.transitionId==="string"&&tout.transitionId.trim()!==""&&
      typeof tout.proposalHash==="string"&&tout.proposalHash.trim()!==""&&
      typeof tout.successorProgramId==="string"&&tout.successorProgramId.trim()!==""}

  function draftEffectOutcome(effect){
    if(effect==null)return{status:DRAFT_EFFECT_NONE,effect:null};
    if(!isDraftRecord(effect))return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"shape"};
    if(effect.required!==undefined&&typeof effect.required!=="boolean")
      return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"required"};
    const precondition=effect.precondition??DRAFT_PRECONDITION_MATCH_ONLY;
    if(precondition!==DRAFT_PRECONDITION_MATCH_ONLY&&precondition!==DRAFT_PRECONDITION_ABORT_CHANGED&&
      precondition!==DRAFT_PRECONDITION_ABORT_SAME_DAY)
      return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"precondition"};
    if(effect.kind==="clear-draft"){
      if(precondition===DRAFT_PRECONDITION_ABORT_SAME_DAY&&effect.expectedRaw!==null)
        return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"same-day-clear"};
      if(effect.expectedRaw!==null&&
        (typeof effect.expectedRaw!=="string"||effect.expectedRaw.length>PENDING_EFFECT_MAX_RAW))
        return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"expected-raw"};
      const receipt={kind:"clear-draft",expectedRaw:effect.expectedRaw,precondition};
      if(effect.required===true)receipt.required=true;
      if(precondition===DRAFT_PRECONDITION_ABORT_SAME_DAY){
        if(typeof effect.conflictDay!=="string"||!effect.conflictDay||effect.conflictDay.length>200)
          return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"conflict-day"};
        receipt.conflictDay=effect.conflictDay}
      return{status:DRAFT_EFFECT_VALID,effect:receipt}}
    if(effect.kind==="replace-draft"&&typeof effect.replacementRaw==="string"&&
      effect.replacementRaw.length<=PENDING_EFFECT_MAX_RAW){
      if(typeof effect.expectedRaw!=="string"||effect.expectedRaw.length>PENDING_EFFECT_MAX_RAW)
        return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"expected-raw"};
      const receipt={kind:"replace-draft",expectedRaw:effect.expectedRaw,replacementRaw:effect.replacementRaw,precondition};
      if(effect.required===true)receipt.required=true;
      if(precondition===DRAFT_PRECONDITION_ABORT_SAME_DAY){
        if(typeof effect.conflictDay!=="string"||!effect.conflictDay||effect.conflictDay.length>200)
          return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"conflict-day"};
        receipt.conflictDay=effect.conflictDay}
      return{status:DRAFT_EFFECT_VALID,effect:receipt}}
    return{status:DRAFT_EFFECT_INVALID,effect:null,reason:"kind"}}

  function normalizeDraftEffectOutcome(value){
    if(isDraftRecord(value)&&
      (value.status===DRAFT_EFFECT_VALID||value.status===DRAFT_EFFECT_INVALID||value.status===DRAFT_EFFECT_NONE)){
      if(value.status===DRAFT_EFFECT_VALID)return draftEffectOutcome(value.effect);
      if(value.status===DRAFT_EFFECT_NONE)return{status:DRAFT_EFFECT_NONE,effect:null};
      return{status:DRAFT_EFFECT_INVALID,effect:null,reason:value.reason||"invalid"}}
    return draftEffectOutcome(value)}

  function draftEffectRequiresCoordination(effect){
    const outcome=normalizeDraftEffectOutcome(effect);
    return outcome.status===DRAFT_EFFECT_VALID&&
      outcome.effect.precondition!==DRAFT_PRECONDITION_MATCH_ONLY}

  function pendingDraftTransaction(snapshot,options){
    const value=snapshot?.[STORAGE_DRAFT_TXN];
    if(!isDraftRecord(value)||value.version!==1||typeof value.id!=="string"||!value.id)return null;
    const effectOutcome=draftEffectOutcome(value.effect),previous=value.previous;
    if(effectOutcome.status!==DRAFT_EFFECT_VALID||!draftEffectRequiresCoordination(effectOutcome)||!isDraftRecord(previous)||
      Object.prototype.hasOwnProperty.call(previous,STORAGE_DRAFT_TXN)||!isValidStateShape(previous,options)||
      readRevision(snapshot)<=readRevision(previous))return null;
    return{id:value.id,effect:effectOutcome.effect,previous:cloneDurableSnapshot(previous)}}

  // Durable receipts retain structured data. App migration uses the JSON clone below.
  function cloneDurableSnapshot(snapshot) {
    if (snapshot == null || typeof snapshot !== "object") return snapshot;
    try {
      if (typeof structuredClone === "function") return structuredClone(snapshot);
    } catch {
      // fallback to JSON clone
    }
    return JSON.parse(JSON.stringify(snapshot));
  }

  // The draft effect and receipt predicates historically accept any non-array record.
  function isDraftRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function programEntry() {
    return root.RepForgeProgramEntry || (typeof require === "function" ? require("./program-entry.js") : null);
  }

  function programCompiler() {
    return root.RepForgeProgramCompiler || (typeof require === "function" ? require("./program-compiler.js") : null);
  }

  function programTransition() {
    return root.RepForgeProgramTransition || (typeof require === "function" ? require("./program-transition.js") : null);
  }

  function progression() {
    return root.RepForgeProgression || (typeof require === "function" ? require("./progression-engine.js") : null);
  }

  function workoutDraft() {
    return root.RepForgeWorkoutDraft || (typeof require === "function" ? require("./workout-draft.js") : null);
  }

  function exerciseMetrics() {
    return root.RepForgeExerciseMetrics || (typeof require === "function" ? require("./exercise-metrics.js") : null);
  }

  function exerciseCatalog() {
    return root.RepForgeExerciseCatalog || (typeof require === "function" ? require("./exercise-catalog.js") : null);
  }

  function catalogSnapshot(options) {
    if (options?.catalogSnapshot !== undefined) return options.catalogSnapshot;
    try { return exerciseCatalog()?.snapshot() || null; }
    catch { return null; }
  }

  function rawExercise(id, options) {
    const key = String(id ?? "");
    try {
      if (options?.catalogSnapshot !== undefined)
        return options.catalogSnapshot?.exercises?.find(record => record.id === key) || null;
      return exerciseCatalog()?.getExercise(key) || null;
    } catch { return null; }
  }

  function rawCatalogObject(id, options) {
    const key = String(id ?? "");
    if (options?.catalogSnapshot !== undefined) {
      const index = options.catalogSnapshot?.uuidIndex;
      return index && Object.hasOwn(index, key) ? index[key] : null;
    }
    try { return exerciseCatalog()?.getObject(key) || null; }
    catch { return null; }
  }

  const libraryIndexes = new WeakMap();

  function exerciseIndex() {
    const source = root.RepForgeExercises || (typeof require === "function" ? require("./exercises.js") : null);
    const entries = source?.library ?? source?.EXERCISE_LIBRARY;
    if (!Array.isArray(entries)) return { library: new Map(), legacyIds: {} };
    if (!libraryIndexes.has(entries)) libraryIndexes.set(entries, new Map(entries.map(entry => [entry.id, entry])));
    return { library: libraryIndexes.get(entries), legacyIds: source.legacyIds ?? source.LEGACY_LIBRARY_IDS ?? {} };
  }

  function normalizationInstant({now}) {
    const instant = now();
    return typeof instant === "string" ? instant : instant.toISOString();
  }

  function setupActivationMaxRaw() {
    const ProgramEntry = programEntry();
    return Number.isSafeInteger(ProgramEntry?.MAX_DRAFT_ENVELOPE_BYTES)
      ? ProgramEntry.MAX_DRAFT_ENVELOPE_BYTES : 70000;
  }

  function cloneSnapshot(s){return s==null?s:JSON.parse(JSON.stringify(s))}

  function isPlainStateObject(value){
    if(!value||typeof value!=="object"||Array.isArray(value))return false;
    const proto=Object.getPrototypeOf(value);
    return proto===Object.prototype||proto===null}

  const PROGRESSION_VALUE_LIMITS=Object.freeze({depth:32,nodes:1000,keys:128,arrayItems:128,stringLength:4000});

  function normalizeMuscleAttribution(value,field="muscle attribution"){
    const MuscleDomain=programEntry();
    const result=MuscleDomain?.normalizeMuscleAttribution?.(value);
    if(!result?.ok)throw new TypeError(`${result?.code||"invalid-muscle-domain"}: ${field}`);
    return result.value}

  function isValidMuscleDomainTree(value,seen=new WeakSet()){
    if(value===null||typeof value!=="object")return true;
    if(seen.has(value))return false;
    seen.add(value);
    if(Array.isArray(value))return value.every(item=>isValidMuscleDomainTree(item,seen));
    if(!isPlainStateObject(value))return false;
    const MuscleDomain=programEntry();
    for(const [key,child] of Object.entries(value)){
      if((key==="primary"||key==="secondary")&&typeof child==="string"){
        if(!MuscleDomain?.isCanonicalMuscleAttribution?.(child))return false;
      }else if((key==="performedPrimary"||key==="performedSecondary")&&typeof child==="string"){
        if(child!==null&&!MuscleDomain?.isCanonicalMuscleAttribution?.(child))return false;
      }
      if(!isValidMuscleDomainTree(child,seen))return false}
    return true}

  function isValidStoredMuscleField(value,nullable=false){
    return nullable&&value===null||typeof value==="string"&&programEntry()?.isCanonicalMuscleAttribution?.(value)}

  function isValidBlockId(value,programId=null){
    return typeof value==="string"&&value.trim().length>0&&value.length<=240&&
      (programId==null||value!==programId)}

  function isBoundedProgressionValue(value,depth=0,state={nodes:0}){
    if(++state.nodes>PROGRESSION_VALUE_LIMITS.nodes||depth>PROGRESSION_VALUE_LIMITS.depth)return false;
    if(typeof value==="string")return value.length<=PROGRESSION_VALUE_LIMITS.stringLength;
    if(value===null||typeof value==="boolean")return true;
    if(typeof value==="number")return Number.isFinite(value);
    if(Array.isArray(value))return value.length<=PROGRESSION_VALUE_LIMITS.arrayItems&&value.every(item=>isBoundedProgressionValue(item,depth+1,state));
    if(!isPlainStateObject(value)||Object.keys(value).length>PROGRESSION_VALUE_LIMITS.keys)return false;
    return Object.keys(value).every(key=>isBoundedProgressionValue(value[key],depth+1,state));
  }

  const PLANNED_VOLUME_HISTORY_KEYS=["schemaVersion","throughWeek","plannedSessions","plannedWorkingSets","muscles"];

  const PLANNED_VOLUME_HISTORY_MUSCLE_KEYS=["direct","secondary"];

  function isValidPlannedVolumeHistory(value){
    const MuscleDomain=programEntry();
    if(!isPlainStateObject(value)||!isBoundedProgressionValue(value)||
      Object.keys(value).length!==PLANNED_VOLUME_HISTORY_KEYS.length||
      !PLANNED_VOLUME_HISTORY_KEYS.every(key=>Object.prototype.hasOwnProperty.call(value,key))||
      value.schemaVersion!==1||!Number.isInteger(value.throughWeek)||value.throughWeek<0||value.throughWeek>52||
      !Number.isFinite(value.plannedSessions)||value.plannedSessions<0||
      !Number.isFinite(value.plannedWorkingSets)||value.plannedWorkingSets<0||
      !isPlainStateObject(value.muscles)||Object.keys(value.muscles).length!==PLANNED_VOLUME_HISTORY_MUSCLE_KEYS.length||
      !PLANNED_VOLUME_HISTORY_MUSCLE_KEYS.every(key=>Object.prototype.hasOwnProperty.call(value.muscles,key)))return false;
    return PLANNED_VOLUME_HISTORY_MUSCLE_KEYS.every(kind=>{
      const map=value.muscles[kind];
      if(!isPlainStateObject(map)||Object.keys(map).length>MuscleDomain.MUSCLE_TOKENS.length)return false;
      return Object.entries(map).every(([name,amount])=>name&&name.length<=PROGRESSION_VALUE_LIMITS.stringLength&&
        MuscleDomain?.isMuscleToken?.(name)&&Number.isFinite(amount)&&amount>=0);
    });
  }

  const TRANSITION_VALUE_LIMITS=Object.freeze({depth:32,nodes:10000,keys:128,arrayItems:256,stringLength:10000});

  function isBoundedTransitionValue(value,depth=0,state={nodes:0}){
    if(++state.nodes>TRANSITION_VALUE_LIMITS.nodes||depth>TRANSITION_VALUE_LIMITS.depth)return false;
    if(typeof value==="string")return value.length<=TRANSITION_VALUE_LIMITS.stringLength;
    if(value===null||typeof value==="boolean")return true;
    if(typeof value==="number")return Number.isFinite(value);
    if(Array.isArray(value))return value.length<=TRANSITION_VALUE_LIMITS.arrayItems&&value.every(item=>isBoundedTransitionValue(item,depth+1,state));
    if(!isPlainStateObject(value)||Object.keys(value).length>TRANSITION_VALUE_LIMITS.keys)return false;
    return Object.keys(value).every(key=>isBoundedTransitionValue(value[key],depth+1,state));
  }

  const RECOVERY_HASH_RE=/^[0-9a-f]{64}$/;

  const RECOVERY_CARRIER_INSTANT_RE=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

  const RECOVERY_CARRIER_KEYS=["schemaVersion","records","quarantine"];

  const RECOVERY_RECORD_KEYS=["schemaVersion","transitionId","kind","createdAt","status","predecessor","diagnosis","derivation","diff","progressionContract","archiveId","confirmedAt","proposalHash"];

  const RECOVERY_OVERLAY_KEYS=["schemaVersion","policyVersion","transitionId","blockId","activePeriod","eligibilityEvidence","baseProgramFingerprint","entries","createdAt","confirmedAt","reassessmentDueAt","reassessmentOutcome"];

  const RECOVERY_DIFF_KEYS=["days","exercises","prescriptions","recoveryWeek"];

  const RECOVERY_QUARANTINE_REASONS=["known-schema-malformed-recovery","duplicate-target-conflict"];

  const RECOVERY_REPLICA_SOURCES=["localStorage","indexedDB","both"];

  function recoveryCodeUnitCompare(left,right){return left<right?-1:left>right?1:0}

  function exactRecoveryKeys(value,keys){
    return isPlainStateObject(value)&&Object.keys(value).length===keys.length&&
      keys.every(key=>Object.prototype.hasOwnProperty.call(value,key))}

  function isRecoveryCarrierQuarantineEntry(value){
    if(!isPlainStateObject(value)||!isBoundedTransitionValue(value))return false;
    const keys=["schemaVersion","digest","raw","sourceReplica","detectedAt","reason"];
    if(Object.keys(value).length!==keys.length||!keys.every(key=>Object.prototype.hasOwnProperty.call(value,key)))return false;
    return value.schemaVersion===1&&RECOVERY_HASH_RE.test(value.digest)&&
      typeof value.raw==="string"&&value.raw.length<=TRANSITION_VALUE_LIMITS.stringLength&&
      RECOVERY_REPLICA_SOURCES.includes(value.sourceReplica)&&
      RECOVERY_CARRIER_INSTANT_RE.test(value.detectedAt)&&
      RECOVERY_QUARANTINE_REASONS.includes(value.reason);
  }

  function isRecoveryCarrierRecord(value){
    if(!isPlainStateObject(value)||!isBoundedTransitionValue(value))return false;
    if(!exactRecoveryKeys(value,RECOVERY_RECORD_KEYS))return false;
    const predecessor=value.predecessor,overlay=value.diff?.recoveryWeek,evidence=overlay?.eligibilityEvidence;
    const overlayKeys=RECOVERY_OVERLAY_KEYS;
    const diffKeys=RECOVERY_DIFF_KEYS;
    if(value.schemaVersion!==1||value.kind!=="recovery_week"||value.status!=="committed"||
      typeof value.transitionId!=="string"||!value.transitionId.trim()||
      !RECOVERY_CARRIER_INSTANT_RE.test(value.createdAt)||!RECOVERY_CARRIER_INSTANT_RE.test(value.confirmedAt)||
      !RECOVERY_HASH_RE.test(value.proposalHash)||value.archiveId!==null||
      !isPlainStateObject(predecessor)||typeof predecessor.programId!=="string"||!predecessor.programId.trim()||
      !isValidBlockId(predecessor.blockId,predecessor.programId)||
      !isPlainStateObject(value.diff)||Object.keys(value.diff).length!==diffKeys.length||!diffKeys.every(key=>Object.prototype.hasOwnProperty.call(value.diff,key))||
      !isPlainStateObject(overlay)||Object.keys(overlay).length!==overlayKeys.length||!overlayKeys.every(key=>Object.prototype.hasOwnProperty.call(overlay,key))||
      overlay.schemaVersion!==1||overlay.policyVersion!==2||overlay.transitionId!==value.transitionId||
      typeof overlay.blockId!=="string"||!overlay.blockId.trim()||overlay.blockId===predecessor.blockId||
      overlay.activePeriod!=="nextBlockWeek1"||!RECOVERY_CARRIER_INSTANT_RE.test(overlay.createdAt)||
      !RECOVERY_CARRIER_INSTANT_RE.test(overlay.reassessmentDueAt)||overlay.confirmedAt!==value.confirmedAt||
      ![null,"Better","About the same","Worse"].includes(overlay.reassessmentOutcome)||
      !isPlainStateObject(evidence)||evidence.sourceBlockId!==predecessor.blockId||
      typeof evidence.sourceBlockId!=="string"||!evidence.sourceBlockId.trim()||
      !Array.isArray(overlay.entries)||overlay.entries.length===0)return false;
    return true;
  }

  function isValidRecoveryTransitions(value){
    if(!isPlainStateObject(value)||!isBoundedTransitionValue(value)||value.schemaVersion!==1)return false;
    const keys=RECOVERY_CARRIER_KEYS;
    if(!exactRecoveryKeys(value,keys))return false;
    return Array.isArray(value.records)&&value.records.length<=TRANSITION_VALUE_LIMITS.arrayItems&&
      value.records.every(isRecoveryCarrierRecord)&&Array.isArray(value.quarantine)&&
      value.quarantine.length<=TRANSITION_VALUE_LIMITS.arrayItems&&value.quarantine.every(isRecoveryCarrierQuarantineEntry);
  }

  /* Carrier classification is deliberately narrower than normalization. The
     supported envelope is closed: an unknown key/version is storage recovery,
     while a known envelope whose semantic record is malformed can fall back to
     the canonical program and leave bounded evidence. */
  function classifyRecoveryRecordEnvelope(value){
    if(!isPlainStateObject(value)||!isBoundedTransitionValue(value)||
      !exactRecoveryKeys(value,RECOVERY_RECORD_KEYS)||value.schemaVersion!==1)return"unknown";
    const diff=value.diff,overlay=diff?.recoveryWeek;
    if(!isPlainStateObject(diff)||!exactRecoveryKeys(diff,RECOVERY_DIFF_KEYS)||
      !isPlainStateObject(overlay)||!exactRecoveryKeys(overlay,RECOVERY_OVERLAY_KEYS)||
      overlay.schemaVersion!==1||overlay.policyVersion!==2)return"unknown";
    return isRecoveryCarrierRecord(value)?"valid":"malformed";
  }

  function classifyRecoveryCarrier(value){
    if(value===undefined)return{kind:"absent",malformed:[],valid:[],needsEvidence:false};
    if(!isPlainStateObject(value)||!isBoundedTransitionValue(value)||
      !exactRecoveryKeys(value,RECOVERY_CARRIER_KEYS)||value.schemaVersion!==1||
      !Array.isArray(value.records)||value.records.length>TRANSITION_VALUE_LIMITS.arrayItems||
      !Array.isArray(value.quarantine)||value.quarantine.length>TRANSITION_VALUE_LIMITS.arrayItems||
      !value.quarantine.every(isRecoveryCarrierQuarantineEntry))return{kind:"unknown"};
    const valid=[],malformed=[];
    for(const record of value.records){
      const status=classifyRecoveryRecordEnvelope(record);
      if(status==="unknown")return{kind:"unknown"};
      if(status==="valid")valid.push(record);
      else malformed.push(record)}
    const targets=new Map();
    for(const record of valid){
      const target=record.diff.recoveryWeek.blockId;
      if(!targets.has(target))targets.set(target,[]);
      targets.get(target).push(record)}
    const conflicts=[...targets].filter(([,records])=>records.length>1)
      .map(([targetBlockId,records])=>({targetBlockId,records}));
    return{kind:"known",valid,malformed,conflicts,
      needsEvidence:malformed.length>0||conflicts.length>0};
  }

  function recoveryCarrierConflictGroups(records){
    const targets=new Map();
    for(const record of records){
      const target=record.diff.recoveryWeek.blockId;
      if(!targets.has(target))targets.set(target,[]);
      targets.get(target).push(record)}
    return[...targets].filter(([,group])=>group.length>1)
      .map(([targetBlockId,group])=>({targetBlockId,records:group}))
  }

  function isValidStateWithoutRecoveryCarrier(value,options){
    if(!isPlainStateObject(value)||!Object.prototype.hasOwnProperty.call(value,"recoveryTransitions"))return false;
    const copy=cloneSnapshot(value);delete copy.recoveryTransitions;
    return isValidStateShape(copy,options)}

  function carrierReadStatus(parsed,raw,options){
    const classification=classifyRecoveryCarrier(parsed?.recoveryTransitions);
    if(classification.kind==="known"&&
      (isValidStateShape(parsed,options)||isValidStateWithoutRecoveryCarrier(parsed,options)))
      return{status:"valid",raw,parsed,recoveryCarrierClassification:classification};
    return null;
  }

  function isSafeProgressionFields(value){
    if(!isPlainStateObject(value))return false;
    if(Object.prototype.hasOwnProperty.call(value,"hasRepTarget")&&typeof value.hasRepTarget!=="boolean")return false;
    if(!isValidMuscleDomainTree(value))return false;
    for(const key of ["primary","secondary"])
      if(Object.prototype.hasOwnProperty.call(value,key)&&!isValidStoredMuscleField(value[key]))return false;
    if(Object.prototype.hasOwnProperty.call(value,"progressionType")&&
      (typeof value.progressionType!=="string"||Array.from(value.progressionType.trim()).length>80))return false;
    for(const key of ["progression","progressionIncompatibility"])
      if(Object.prototype.hasOwnProperty.call(value,key)&&!isBoundedProgressionValue(value[key]))return false;
    return true}

  function isSafeProgressionMeta(value,customDefinitions=[],options){
    if(value==null)return true;
    if(!isPlainStateObject(value))return false;
    if(!isValidMuscleDomainTree(value))return false;
    if(Object.prototype.hasOwnProperty.call(value,"adaptations")&&
      !programTransition()?.validateAdaptations(value.adaptations))return false;
    if(Object.prototype.hasOwnProperty.call(value,"blockId")&&
      !isValidBlockId(value.blockId,value.id))return false;
    if(Object.prototype.hasOwnProperty.call(value,"transitionIn")&&value.transitionIn!=null&&
      !isCoherentV1TransitionIn(value.transitionIn))return false;
    for(const key of ["progressionRelations","progressionModifiers","progressionIncompatibilities"])
      if(Object.prototype.hasOwnProperty.call(value,key)&&
        (!Array.isArray(value[key])||!isBoundedProgressionValue(value[key])))return false;
    if(Object.prototype.hasOwnProperty.call(value,"programStructure")&&value.programStructure!=null&&
      !isBoundedProgressionValue(value.programStructure))return false;
    if(Object.prototype.hasOwnProperty.call(value,"programDefinition")&&value.programDefinition!=null&&
      !canonicalProgramDefinition(value.programDefinition,customDefinitions,options))return false;
    if(Object.prototype.hasOwnProperty.call(value,"plannedVolumeHistory")&&value.plannedVolumeHistory!=null&&
      !isValidPlannedVolumeHistory(value.plannedVolumeHistory))return false;
    return true}

  /* An archived block's custom slots resolve against the install's custom
     definitions (archived, never deleted, while anything points at them) as well
     as any the archive itself carries. */
  function isSafeProgramHistoryEntry(entry,customExercises=[],options){
    if(!isPlainStateObject(entry))return false;
    if(Object.prototype.hasOwnProperty.call(entry,"transitionOut")&&entry.transitionOut!=null&&
      !isCoherentV1TransitionOut(entry.transitionOut))return false;
    const customs=[...(Array.isArray(entry.customExercises)?entry.customExercises:[]),
      ...(Array.isArray(customExercises)?customExercises:[])];
    if(Object.prototype.hasOwnProperty.call(entry,"meta")&&!isSafeProgressionMeta(entry.meta,customs,options))return false;
    if(!Object.prototype.hasOwnProperty.call(entry,"program"))return true;
    return Array.isArray(entry.program)&&entry.program.every(isSafeProgressionFields)}

  function isSafeLogRow(entry,options){
    const WorkoutDraft=workoutDraft();
    if(!isPlainStateObject(entry)||!WorkoutDraft?.validHistoryPartials(entry)||!WorkoutDraft.validSuggestedWarmupRow(entry))return false;
    if(Object.prototype.hasOwnProperty.call(entry,"setIndex")&&
      (!Number.isInteger(entry.setIndex)||entry.setIndex<0))return false;
    if(!isValidMuscleDomainTree(entry))return false;
    for(const key of ["primary","secondary"])
      if(Object.prototype.hasOwnProperty.call(entry,key)&&!isValidStoredMuscleField(entry[key],true))return false;
    for(const key of ["performedPrimary","performedSecondary"])
      if(Object.prototype.hasOwnProperty.call(entry,key)&&!isValidStoredMuscleField(entry[key],true))return false;
    if(Object.prototype.hasOwnProperty.call(entry,"blockId")&&!isValidBlockId(entry.blockId))return false;
    if(Object.prototype.hasOwnProperty.call(entry,"rirMeasured")&&typeof entry.rirMeasured!=="boolean")return false;
    // How the effort was entered (Plan 077, OD-1): the draft's enum, or absent (unknown, never backfilled).
    if(Object.prototype.hasOwnProperty.call(entry,"effortSource")&&!(WorkoutDraft?.EFFORT_SOURCES||[]).includes(entry.effortSource))return false;
    // "Was the last rep slow?" (Plan 077, OD-25): a boolean, or absent.
    if(Object.prototype.hasOwnProperty.call(entry,"lastRepSlow")&&typeof entry.lastRepSlow!=="boolean")return false;
    if(Object.prototype.hasOwnProperty.call(entry,"startingLoad")&&!WorkoutDraft?.validStartingLoad?.(entry.startingLoad))return false;
    // A max set's guess (Plan 077, OD-17): the draft's shape, or absent.
    if(Object.prototype.hasOwnProperty.call(entry,"calibration")&&!WorkoutDraft?.validCalibration?.(entry.calibration))return false;
    for(const key of ["performedName","performedLibraryId","performedMovementId","performedPrimary","performedSecondary"])
      if(Object.prototype.hasOwnProperty.call(entry,key)&&entry[key]!=null&&typeof entry[key]!=="string")
        return false;
    if(Object.prototype.hasOwnProperty.call(entry,"sourceLibraryId")&&entry.sourceLibraryId!==null&&typeof entry.sourceLibraryId!=="string")return false;
    if(Object.prototype.hasOwnProperty.call(entry,"metricOrigin")&&!["source_catalog","user_defined"].includes(entry.metricOrigin))return false;
    const metricFields=["metricType","metricIds","metricDefinitions","metricValues","equipmentId","loadingConvention","loadingContext","restSeconds"];
    const hasMetricFields=metricFields.some(key=>Object.prototype.hasOwnProperty.call(entry,key));
    if(hasMetricFields){
      if(!Number.isInteger(entry.setIndex)||entry.setIndex<0||entry.metricType!=="source_metrics@1"||!Array.isArray(entry.metricIds)||!Array.isArray(entry.metricDefinitions)||
        !Array.isArray(entry.metricValues)||entry.metricIds.length===0||
        !["source_catalog","user_defined"].includes(entry.metricOrigin)||typeof entry.sourceLibraryId!=="string"||!entry.sourceLibraryId||
        !["external","assistance","per_side","bodyweight"].includes(entry.loadingConvention)||
        !(entry.equipmentId===null||typeof entry.equipmentId==="string")||
        (entry.restSeconds!==null&&(!Number.isSafeInteger(entry.restSeconds)||entry.restSeconds<0)))return false;
      if(!catalogSnapshot(options))return false;
      const ExerciseMetrics=exerciseMetrics();
      const definitions=ExerciseMetrics?.validateDefinitions?.(entry.metricIds,entry.metricDefinitions);
      const values=ExerciseMetrics?.validateMetricValues?.(entry.metricIds,entry.metricValues);
      if(!definitions?.ok||!values?.ok||entry.metricValues.some(value=>typeof value?.value!=="number"||!Number.isFinite(value.value)))return false;
      const sourceExercise=rawExercise(entry.sourceLibraryId,options);
      const sourceBinding=ExerciseMetrics?.validateExerciseSourceBinding?.({metricOrigin:entry.metricOrigin,
        metricIds:entry.metricIds,metricDefinitions:entry.metricDefinitions,sourceId:entry.sourceLibraryId,
        sourceExercise,bodyweightCoefficient:entry.loadingModel?.bodyweightCoefficient??null});
      if(!sourceBinding?.ok)return false;
      const loading=WorkoutDraft?.validateLoadingContext?.(entry.loadingContext);
      if(!loading?.ok||!Object.prototype.hasOwnProperty.call(entry.loadingContext,"bodyweightKg")||
        !Object.prototype.hasOwnProperty.call(entry.loadingContext,"bodyweightContributionEnabled")||
        !Object.prototype.hasOwnProperty.call(entry.loadingContext,"externalLoadMultiplier"))return false;
      if(entry.loadingModel!=null&&(!isPlainStateObject(entry.loadingModel)||
        Object.keys(entry.loadingModel).some(key=>!["bodyweightCoefficient","assistanceDirection"].includes(key))||
        (entry.loadingModel.bodyweightCoefficient!=null&&(!Number.isFinite(entry.loadingModel.bodyweightCoefficient)||entry.loadingModel.bodyweightCoefficient<0||entry.loadingModel.bodyweightCoefficient>1))||
        (entry.loadingModel.assistanceDirection!=null&&entry.loadingModel.assistanceDirection!=="subtract")))return false;
      const modelCoefficient=entry.loadingModel?.bodyweightCoefficient??null;
      const contextCoefficient=entry.loadingContext?.bodyweightCoefficient??null;
      if(modelCoefficient!==contextCoefficient)return false;
      const semantics=new Set(entry.metricDefinitions.map(definition=>definition.semantic));
      const expectedConvention=semantics.has("assistanceKg")?"assistance":
        semantics.has("loadPerSideKg")||semantics.has("persistentLoadPerSideKg")?"per_side":
          entry.metricIds.length===1&&(semantics.has("reps")||semantics.has("repsPerSide"))?"bodyweight":"external";
      if(entry.loadingConvention!==expectedConvention)return false;
      if(entry.loadingContext.loadingConvention!==entry.loadingConvention)return false;
      if(entry.loadingConvention==="bodyweight"&&entry.loadingContext.externalLoadMultiplier!==0)return false;
      if(entry.loadingContext.externalLoadMultiplier!=null&&entry.loadingConvention!=="per_side"&&
        entry.loadingConvention!=="bodyweight"&&entry.loadingContext.externalLoadMultiplier!==1)return false;
      if(entry.loadingModel?.bodyweightCoefficient!=null&&entry.loadingContext.bodyweightCoefficient!==entry.loadingModel.bodyweightCoefficient)return false;
      if(entry.loadingContext.bodyweightKg!==(entry.bodyweight??null))return false;
      if(entry.rir!==null&&(!Number.isFinite(entry.rir)||entry.rir<0))return false;
      const load=entry.metricDefinitions.find(definition=>definition.semantic==="loadKg");
      const reps=entry.metricDefinitions.find(definition=>definition.semantic==="reps");
      const loadValue=load?entry.metricValues.find(value=>value.metricId===load.id)?.value:null;
      const repsValue=reps?entry.metricValues.find(value=>value.metricId===reps.id)?.value:null;
      if(entry.load!==loadValue||entry.reps!==repsValue)return false;
      if(entry.equipmentId!=null&&rawCatalogObject(entry.equipmentId,options)?.type!=="equipment")return false;
    }
    return true}

  function isSafeCustomExercise(entry){
    if(!isPlainStateObject(entry))return false;
    if(!isValidMuscleDomainTree(entry))return false;
    for(const key of ["primary","secondary"])
      if(Object.prototype.hasOwnProperty.call(entry,key)&&!isValidStoredMuscleField(entry[key]))return false;
    return typeof entry.id==="string"&&entry.id.startsWith(CUSTOM_ID_PREFIX)&&typeof entry.name==="string"}

  function isValidSetupActivationMarker(marker,maxRaw=setupActivationMaxRaw(),isRecord=isPlainStateObject){
    return isRecord(marker)&&marker.version===1&&
      typeof marker.programId==="string"&&marker.programId.length>0&&marker.programId.length<=128&&
      typeof marker.raw==="string"&&marker.raw.length>0&&marker.raw.length<=maxRaw&&
      (!Object.prototype.hasOwnProperty.call(marker,"revision")||
        (Number.isInteger(marker.revision)&&marker.revision>=1))}

  function setupActivationMarker(raw,programId){
    if(typeof raw!=="string"||!raw||typeof programId!=="string"||!programId)return null;
    const marker={version:1,programId,raw};
    return isValidSetupActivationMarker(marker)?marker:null}

  function setupActivationMatches(marker,raw,programId,maxRaw,isRecord){
    return isValidSetupActivationMarker(marker,maxRaw,isRecord)&&marker.programId===programId&&marker.raw===raw}

  function isValidStateShape(s,options){
    try{
      // Pre-contract snapshots may contain arbitrary legacy attribution. Keep
      // them lossless in the raw replicas and reject them here; boot recovery
      // can surface the original bytes for deliberate repair instead of
      // relabeling or dropping unknown historical muscle identity.
      if(!isPlainStateObject(s)||!Array.isArray(s.program)||!s.program.every(isSafeProgressionFields)||
        !Array.isArray(s.log)||!s.log.every(row=>isSafeLogRow(row,options)))return false;
      const WorkoutDraft=workoutDraft();
      if(Object.prototype.hasOwnProperty.call(s,"sessionEvents")&&!WorkoutDraft.validateSessionEvents(s.sessionEvents))return false;
      if(Object.prototype.hasOwnProperty.call(s,"warmupObservations")&&(!WorkoutDraft.validateWarmupObservations(s.warmupObservations)||
        Object.keys(s.warmupObservations).length>new Set(s.log.map(row=>String(row?.session??""))).size))return false;
      if(Object.prototype.hasOwnProperty.call(s,"warmupPreferences")&&!WorkoutDraft.validateWarmupPreferences(s.warmupPreferences))return false;
      if(Object.prototype.hasOwnProperty.call(s,"calibrationPreferences")&&!isValidCalibrationPreferences(s.calibrationPreferences))return false;
      if(Object.prototype.hasOwnProperty.call(s,"programMeta")&&!isSafeProgressionMeta(s.programMeta,s.customExercises||[],options))return false;
      if(Object.prototype.hasOwnProperty.call(s,"recoveryTransitions")&&!isValidRecoveryTransitions(s.recoveryTransitions))return false;
      if(Object.prototype.hasOwnProperty.call(s,STORAGE_DRAFT_TXN)&&!pendingDraftTransaction(s,options))return false;
      if(Object.prototype.hasOwnProperty.call(s,STORAGE_SETUP_TXN)&&!isValidSetupActivationMarker(s[STORAGE_SETUP_TXN]))return false;
      // Optional: backups written before custom exercises existed stay importable.
      if(Object.prototype.hasOwnProperty.call(s,"customExercises")&&
        !(Array.isArray(s.customExercises)&&s.customExercises.every(isSafeCustomExercise)))return false;
      if(!Object.prototype.hasOwnProperty.call(s,"programHistory"))return true;
      return Array.isArray(s.programHistory)&&s.programHistory.every(entry=>isSafeProgramHistoryEntry(entry,s.customExercises||[],options))}
    catch{return false}}

  const CUSTOM_ID_PREFIX="custom:";

  const isCustomLibraryId=id=>String(id||"").startsWith(CUSTOM_ID_PREFIX);

  /* The compiler owns the custom-definition schema. Device state carries more
     (archive flag, patterns, timestamps), so project exactly its keys; a custom
     movement without a configured composition has an empty one. */
  function compilerCustomDefinitions(list){
    const ExerciseMetrics=exerciseMetrics();
    return(Array.isArray(list)?list:[]).filter(isPlainStateObject).map(entry=>{
      const metrics=ExerciseMetrics?.validateDefinitions?.(entry.metricIds,entry.metricDefinitions,{allowEmpty:true});
      const out={id:String(entry.id||""),name:String(entry.name||"")};
      if(typeof entry.namePt==="string"&&entry.namePt.trim())out.namePt=entry.namePt;
      out.equipment=Array.isArray(entry.equipment)?entry.equipment.filter(item=>typeof item==="string"&&item.trim()):[];
      out.primary=typeof entry.primary==="string"?entry.primary:"";
      out.secondary=typeof entry.secondary==="string"?entry.secondary:"";
      out.notes=typeof entry.notes==="string"?entry.notes:"";
      out.metricIds=metrics?.ok?cloneSnapshot(entry.metricIds):[];
      out.metricDefinitions=metrics?.ok?cloneSnapshot(entry.metricDefinitions):[];
      return out})}

  function canonicalProgramDefinition(value,customDefinitions=[],options){
    const compiler=programCompiler();
    const rawExerciseCatalog=catalogSnapshot(options);
    if(!compiler?.validateProgramDefinition||!rawExerciseCatalog)return null;
    const checked=compiler.validateProgramDefinition(value,rawExerciseCatalog,compilerCustomDefinitions(customDefinitions));
    if(!checked?.ok)return null;
    // Accepts schema v1 (set-level metrics present, equal to the slot's) and v2
    // (absent); this is the one boundary every file/link/backup/transfer passes
    // through, so it always hands back the deduped v2 shape.
    return compiler.canonicalizeProgramDefinition?compiler.canonicalizeProgramDefinition(value):cloneSnapshot(value)}

  const SOURCE_FEATURE_TO_LEGACY_MUSCLE=Object.freeze({
    "chest":"Chest","lats":"Lats","upper back":"Mid/upper back","upper traps":"Traps",
    "front delts":"Front delts","side delts":"Side delts","rear delts":"Rear delts",
    "biceps":"Biceps","triceps":"Triceps","forearms":"Forearms","quads":"Quads",
    "hamstrings":"Hamstrings","glutes":"Glutes","adductors":"Adductors","abductors":"Abductors",
    "calves":"Calves","tibs":"Tibs","hip flexors":"Hip flexors","lower back":"Spinal erectors",
    "neck":"Neck","serratus":"Serratus","abs":"Abs","obliques":"Obliques",
  });

  function sourceFeatureAttribution(ids,options){
    const tokens=[];
    for(const id of Array.isArray(ids)?ids:[]){
      const name=rawCatalogObject(id,options)?.name;
      const token=SOURCE_FEATURE_TO_LEGACY_MUSCLE[String(name||"").trim().toLowerCase()];
      if(token&&!tokens.includes(token))tokens.push(token)}
    return tokens.join(",")}

  function libraryMuscleAttribution(entry,field,options){
    const record=entry?.id?rawExercise(entry.id,options):null;
    if(record){
      const sourceField=field==="primary"?record.primaryFeatureMuscle:record.secondaryFeatureMuscle;
      return sourceFeatureAttribution(sourceField,options)}
    return String(entry?.[field]||"")}

  /* Resolves a library id against a specific custom list plus the built-ins. */
  function snapshotLookup(customList){
    const own=new Map((Array.isArray(customList)?customList:[]).map(e=>[e.id,e]));
    const {library,legacyIds}=exerciseIndex();
    return id=>{
      const key=String(id??"");
      if(isCustomLibraryId(key))return own.get(key)||null;
      return library.get(key)||library.get(legacyIds[key])||null}}

  /* Locale keyboards (pt-BR, de, fr, …) put a comma on the decimal pad. HTML
     type=number rejects it on iOS, and unary + / Number() treat "90,5" as NaN.
     parseDec mirrors normalizeCommandText: digit-comma-digit → period. */
  const parseDec=v=>{
    if(typeof v==="number")return Number.isFinite(v)?v:NaN;
    if(v==null||v==="")return NaN;
    const n=Number(String(v).trim().replace(/(\d),(\d)/g,"$1.$2"));
    return Number.isFinite(n)?n:NaN};

  const posNum=(v,f=0)=>{const n=parseDec(v);return Math.max(0,Number.isFinite(n)?n:f)};

  const movementToken=s=>String(s??"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();

  function isValidCalibrationPreferences(value){
    if(!isPlainStateObject(value))return false;
    const entries=Object.entries(value);
    if(entries.length>200)return false;
    for(const[k,v]of entries){
      if(!k||k.length>128||!isPlainStateObject(v))return false;
      if(v.v!==1||typeof v.resetAt!=="string"||!Number.isFinite(Date.parse(v.resetAt)))return false}
    return true}

  /* jumpPct has no control and nothing on the device reads it. It stays because setup links carry it
     in a fixed position (ADR 0007), so a save must keep the stored value. */
  const DEFAULTS={jumpPct:2.5,minJump:2.5,rirHigh:2,hardRir:4,restSec:120,lastExport:"",unit:"kg",lang:null,rirMode:"effort",voiceInputEnabled:false,maxSetPrompts:true,slowRepTaps:true,expandRepRange:true,warmupSuggestions:true,restAutoStart:true,restChime:true,keepAwake:true,notify:{enabled:false,timer:true,session:true,unfinished:true,missed:true}};

  const normSetting=(v,def,min=0)=>Number.isFinite(+v)&&+v>=min?+v:def;

  /** The hard-set threshold is an RIR a set must be at or under to count as hard: 1 to 10, else the default (Plan 077,
   *  OD-23e). A setup link may still carry 0–100; the device applies it within these bounds. */
  const normHardRir=v=>Number.isFinite(+v)&&+v>=1&&+v<=10?+v:DEFAULTS.hardRir;

  const normalizeRestSec=v=>{const n=+v;if(!Number.isFinite(n)||n<0)return DEFAULTS.restSec;return Math.round(n)};

  const normBool=(v,def)=>typeof v==="boolean"?v:def;

  /* A settings blob written by a newer build carries keys this one has no field
     for. Dropping them here does not merely hide them: boot normalization would
     leave live state without them while the mutation base still has them, so the
     next ordinary write offers them back as deletions. Unknown keys therefore ride
     along untouched, and the known fields always win. */
  function withUnknownKeys(raw,known){
    if(!isPlainStateObject(raw))return known;
    const out={};
    for(const key of Object.keys(raw))
      if(!Object.prototype.hasOwnProperty.call(known,key))out[key]=cloneSnapshot(raw[key]);
    return Object.assign(out,known)}

  function normalizeNotify(n){
    return withUnknownKeys(n,{enabled:!!(n&&n.enabled),timer:n?.timer!==false,session:n?.session!==false,unfinished:n?.unfinished!==false,missed:n?.missed!==false})}

  const normalizeSettings=(s,{i18n: I18N=root.RepForgeI18n,defaultLang}={})=>{const lang=I18N?.normalizeLang(s?.lang)||I18N?.normalizeLang(defaultLang)||"en";const normalized=withUnknownKeys(s,{jumpPct:normSetting(s?.jumpPct,DEFAULTS.jumpPct,0),minJump:normSetting(s?.minJump,DEFAULTS.minJump,0.01),rirHigh:normSetting(s?.rirHigh,DEFAULTS.rirHigh,0),hardRir:normHardRir(s?.hardRir),restSec:normalizeRestSec(s?.restSec),lastExport:typeof s?.lastExport==="string"?s.lastExport:"",unit:s?.unit==="lb"?"lb":"kg",lang,rirMode:s?.rirMode==="numeric"||s?.rirMode==="effort"&&s?.effortScale==="reps"?"numeric":"effort",voiceInputEnabled:normBool(s?.voiceInputEnabled,DEFAULTS.voiceInputEnabled),maxSetPrompts:normBool(s?.maxSetPrompts,DEFAULTS.maxSetPrompts),slowRepTaps:normBool(s?.slowRepTaps,DEFAULTS.slowRepTaps),expandRepRange:normBool(s?.expandRepRange,DEFAULTS.expandRepRange),warmupSuggestions:normBool(s?.warmupSuggestions,DEFAULTS.warmupSuggestions),restAutoStart:normBool(s?.restAutoStart,DEFAULTS.restAutoStart),restChime:normBool(s?.restChime,DEFAULTS.restChime),keepAwake:normBool(s?.keepAwake,DEFAULTS.keepAwake),notify:normalizeNotify(s?.notify)});delete normalized.effortScale;return normalized};

  function progressionIncompatibility(kind,value,checked,source){
    return{version:1,kind,source:source||"state-restore",reason:Array.isArray(checked?.issues)?checked.issues.join("; "):"incompatible",value:cloneSnapshot(value)}
  }

  function normalizeProgressionRelations(value,program=[],options={}){
    if(value!=null&&!Array.isArray(value))throw new TypeError("progressionRelations: expected array");
    if(value!=null&&!isBoundedProgressionValue(value))throw new TypeError("progressionRelations: structure exceeds safety bounds");
    // Empty released compatibility collections carry no executable intent.
    // They remain an empty projection after retiring the old validator instead
    // of being misclassified as an unsupported user-authored relation.
    if(value==null||value.length===0)return[];
    const validator=progression();
    const checked=validator?.validateRelations?.(value,{slots:program});
    if(!checked?.ok&&options.preserveInvalid&&value!=null&&Array.isArray(options.incompatibilities))
      options.incompatibilities.push(progressionIncompatibility("relations",value,checked,options.source));
    return checked?.ok?cloneSnapshot(checked.value):[]}

  function normalizeProgressionModifiers(value,options={}){
    if(value!=null&&!Array.isArray(value))throw new TypeError("progressionModifiers: expected array");
    if(value!=null&&!isBoundedProgressionValue(value))throw new TypeError("progressionModifiers: structure exceeds safety bounds");
    if(value==null||value.length===0)return[];
    const validator=progression();
    const checked=validator?.validateModifiers?.(value);
    if(!checked?.ok&&options.preserveInvalid&&value!=null&&Array.isArray(options.incompatibilities))
      options.incompatibilities.push(progressionIncompatibility("modifiers",value,checked,options.source));
    return checked?.ok?cloneSnapshot(checked.value):[]}

  function migrateLogSnapshot(snapshot,options){let changed=false;const lookup=snapshotLookup(snapshot.customExercises);
    for(const row of snapshot.log){
    const named=snapshot.program.find(e=>e.name===row.name&&e.day===row.day)||snapshot.program.find(e=>e.name===row.name);
    const slotted=snapshot.program.find(e=>e.id===row.exerciseId);
    const ex=named||(!slotted?.libraryId?slotted:null);
    if(!row.exerciseId&&ex){row.exerciseId=ex.id;changed=true}
    if(row.performedName==null&&row.name){row.performedName=String(row.name);changed=true}
    if(row.performedLibraryId==null&&ex?.libraryId){
      const entry=lookup(ex.libraryId),names=new Set([ex.name,entry?.name,entry?.namePt].map(movementToken).filter(Boolean));
      if(names.has(movementToken(row.name))){row.performedLibraryId=ex.libraryId;changed=true}}
    if(row.performedLibraryId==null&&row.performedMovementId==null&&ex?.movementId){
      row.performedMovementId=ex.movementId;changed=true}
    const performed=row.performedLibraryId?lookup(row.performedLibraryId):null;
    if(performed){
      if(row.performedPrimary==null){row.performedPrimary=libraryMuscleAttribution(performed,"primary",options);changed=true}
      if(row.performedSecondary==null){row.performedSecondary=libraryMuscleAttribution(performed,"secondary",options);changed=true}}
    else if(row.performedName===row.name){
      if(row.performedPrimary==null&&row.primary!=null){row.performedPrimary=String(row.primary||"");changed=true}
      if(row.performedSecondary==null&&row.secondary!=null){row.performedSecondary=String(row.secondary||"");changed=true}}
    if(Array.isArray(row.metricValues))continue;
    const ld=posNum(row.load),rp=posNum(row.reps);
    const missingRir=row.rir==null||row.rir==="",parsedRir=parseDec(row.rir);
    const explicitStrategy=ex?.progression?.strategy?.id;
    const preserveMissingRir=explicitStrategy&&explicitStrategy!=="range"&&missingRir;
    // Keep the released progression input exactly as it was. Progress also needs
    // to know that a legacy range row which was coerced to RIR 0 was unmeasured,
    // so retain that provenance separately instead of changing recommendation
    // arithmetic for every existing program.
    const rr=preserveMissingRir?null:posNum(row.rir);
    if((missingRir||!Number.isFinite(parsedRir)||parsedRir<0)&&row.rirMeasured!==false){row.rirMeasured=false;changed=true}
    if(ld!==row.load||rp!==row.reps||rr!==row.rir){row.load=ld;row.reps=rp;row.rir=rr;changed=true}}
    return changed}

  function earliestLogDate(log){if(!log?.length)return null;return log.reduce((min,r)=>!min||String(r.date)<min?r.date:min,null)}

  function defaultProgramMeta(log=[],options={}){const {uid}=options,now=normalizationInstant(options);return{id:uid(),name:"",started:earliestLogDate(log),created:now,updated:now,
    goal:null,experience:null,daysPerWeek:null,splitType:null,equipment:[],priorityMuscles:[],sessionLength:null,
    mesocycleLengthWeeks:6,mesocycleStatus:"active",completedAt:null,onboarded:false,
    progressionRelations:[],progressionModifiers:[],progressionIncompatibilities:[],programStructure:null,entrySource:null}}

  function normalizeProgramEntrySource(value){
    if(!value||typeof value!=="object"||Array.isArray(value))return null;
    const routes=programEntry()?.ROUTES||[];
    const route=routes.includes(value.route)?value.route:null;
    const fingerprint=typeof value.fingerprint==="string"&&value.fingerprint.length<=128&&/^[a-zA-Z0-9._:-]+$/.test(value.fingerprint)
      ?value.fingerprint:null;
    return route&&fingerprint?{route,fingerprint}:null}

  function normalizeProgramMeta(m,log=[],program=[],options={}){const now=normalizationInstant(options),base=defaultProgramMeta(log,options);
    if(!m||typeof m!=="object")return base;
    if(Object.prototype.hasOwnProperty.call(m,"blockId")&&!isValidBlockId(m.blockId,m.id))
      throw new TypeError("blockId: expected bounded opaque identity");
    const started=typeof m.started==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(m.started)?m.started:(m.started===null?null:base.started);
    const goal=typeof m.goal==="string"?m.goal.trim()||null:m.goal===null?null:base.goal;
    const experience=typeof m.experience==="string"?m.experience.trim()||null:m.experience===null?null:base.experience;
    const daysPerWeek=m.daysPerWeek===null?null:Number.isFinite(+m.daysPerWeek)?+m.daysPerWeek:base.daysPerWeek;
    const splitType=typeof m.splitType==="string"?m.splitType.trim()||null:m.splitType===null?null:base.splitType;
    const equipment=Array.isArray(m.equipment)?m.equipment.map(s=>String(s).trim()).filter(Boolean):base.equipment;
    const priorityMuscles=Array.isArray(m.priorityMuscles)?m.priorityMuscles.map(s=>String(s).trim()).filter(Boolean):base.priorityMuscles;
    const sessionLength=typeof m.sessionLength==="string"?m.sessionLength.trim()||null:m.sessionLength===null?null:base.sessionLength;
    const mesocycleLengthWeeks=Number.isFinite(+m.mesocycleLengthWeeks)&&+m.mesocycleLengthWeeks>0?Math.round(+m.mesocycleLengthWeeks):base.mesocycleLengthWeeks;
    const mesocycleStatus=m.mesocycleStatus==="active"||m.mesocycleStatus==="completed"?m.mesocycleStatus:base.mesocycleStatus;
    const completedAt=typeof m.completedAt==="string"?m.completedAt:m.completedAt===null?null:base.completedAt;
    const onboarded=typeof m.onboarded==="boolean"?m.onboarded:base.onboarded;
    const blockPromptDismissedId=typeof m.blockPromptDismissedId==="string"&&m.blockPromptDismissedId?m.blockPromptDismissedId:null;
    if(m.progressionIncompatibilities!=null&&!isBoundedProgressionValue(m.progressionIncompatibilities))
      throw new TypeError("progressionIncompatibilities: structure exceeds safety bounds");
    if(m.progressionIncompatibilities!=null&&!Array.isArray(m.progressionIncompatibilities))
      throw new TypeError("progressionIncompatibilities: expected array");
    const incompatibilities=Array.isArray(m.progressionIncompatibilities)?cloneSnapshot(m.progressionIncompatibilities):[];
    const progressionOptions={preserveInvalid:options.preserveInvalidProgression===true,incompatibilities,source:options.source};
    const progressionRelations=normalizeProgressionRelations(m.progressionRelations,program,progressionOptions);
    const progressionModifiers=normalizeProgressionModifiers(m.progressionModifiers,progressionOptions);
    if(m.programStructure!=null&&!isBoundedProgressionValue(m.programStructure))throw new TypeError("programStructure: structure exceeds safety bounds");
    const programStructure=m.programStructure&&typeof m.programStructure==="object"?cloneSnapshot(m.programStructure):base.programStructure;
    if(m.plannedVolumeHistory!=null&&!isValidPlannedVolumeHistory(m.plannedVolumeHistory))
      throw new TypeError("plannedVolumeHistory: expected bounded aggregate");
    const plannedVolumeHistory=m.plannedVolumeHistory==null?null:cloneSnapshot(m.plannedVolumeHistory);
    const programDefinition=m.programDefinition==null?null:canonicalProgramDefinition(
      m.programDefinition,options.customExercises||[],options);
    if(m.programDefinition!=null&&!programDefinition)throw new TypeError("programDefinition: invalid Plan 067 definition");
    const entrySource=normalizeProgramEntrySource(m.entrySource);
    let compilerContext=null;
    if(m.compilerContext!=null){
      if(!isBoundedProgressionValue(m.compilerContext))throw new TypeError("compilerContext: structure exceeds safety bounds");
      if(typeof m.compilerContext!=="object"||Array.isArray(m.compilerContext))throw new TypeError("compilerContext: expected object");
      const ProgramCompiler=programCompiler();
      const check=typeof ProgramCompiler?.validateContext==="function"
        ?ProgramCompiler.validateContext(m.compilerContext)
        :({ok:typeof m.compilerContext.schemaVersion==="number"&&m.compilerContext.schemaVersion>=1});
      if(check.ok)compilerContext=cloneSnapshot(m.compilerContext);
    }
    let transitionIn=null;
    if(m.transitionIn!=null){
      if(!isBoundedTransitionValue(m.transitionIn))throw new TypeError("transitionIn: structure exceeds safety bounds");
      if(typeof m.transitionIn!=="object"||Array.isArray(m.transitionIn))throw new TypeError("transitionIn: expected object");
      const t=m.transitionIn;
      if(t.schemaVersion===1&&typeof t.transitionId==="string"&&t.transitionId.trim()&&
         typeof t.proposalHash==="string"&&t.proposalHash.trim()&&t.status==="committed"&&
         typeof t.confirmedAt==="string"&&t.confirmedAt.trim()&&typeof t.archiveId==="string"&&t.archiveId.trim()&&
         typeof t.successor==="object"&&t.successor!==null&&typeof t.predecessor==="object"&&t.predecessor!==null){
        transitionIn=cloneSnapshot(t);
      }
    }
    const normalizedId=typeof m.id==="string"&&m.id?m.id:base.id;
    const metaObj={id:normalizedId,name:typeof m.name==="string"?m.name.trim():"",started,
      created:typeof m.created==="string"?m.created:base.created,updated:typeof m.updated==="string"?m.updated:now,
      goal,experience,daysPerWeek,splitType,equipment,priorityMuscles,sessionLength,mesocycleLengthWeeks,mesocycleStatus,completedAt,onboarded,
      progressionRelations,progressionModifiers,progressionIncompatibilities:incompatibilities,blockPromptDismissedId,programStructure,entrySource};
    if(Object.prototype.hasOwnProperty.call(m,"adaptations")){
      if(!programTransition()?.validateAdaptations(m.adaptations))throw new TypeError("adaptations: invalid versioned records");
      metaObj.adaptations=cloneSnapshot(m.adaptations);
    }
    if(plannedVolumeHistory!=null)metaObj.plannedVolumeHistory=plannedVolumeHistory;
    if(programDefinition)metaObj.programDefinition=programDefinition;
    if(Object.prototype.hasOwnProperty.call(m,"blockId"))metaObj.blockId=m.blockId;
    if(compilerContext!=null)metaObj.compilerContext=compilerContext;
    if(transitionIn!=null)metaObj.transitionIn=transitionIn;
    const loadSteps=normalizeLoadingConfiguration(m.loadingConfiguration);
    if(loadSteps)metaObj.loadingConfiguration=loadSteps;
    const trainer=normalizeTrainerAttribution(m.trainer);
    if(trainer)metaObj.trainer=trainer;
    const trainerSend=normalizeTrainerSend(m.trainerSend);
    if(trainerSend)metaObj.trainerSend=trainerSend;
    return metaObj;}

  /* Plan 086 slice 4. `trainer` is the attribution a relay program handoff carried (ADR 0026): text only, kept with the
     program so the app can name who the lifter's sessions go to. `trainerSend` is the lifter's own record of sending:
     the completion time of the newest session sent, the marker before that send, when the last link was created, and
     when "Not now" was last tapped.
     It counts only for the block it names. Backups and the install transfer carry both with the program; a training
     update, a setup link, a relay share, a program file and telemetry never do. */
  // eslint-disable-next-line no-control-regex
  const TRAINER_TEXT_CONTROL_RE=/[\u0000-\u001f\u007f]/u;

  function normalizeTrainerAttribution(value){
    if(!isPlainStateObject(value)||typeof value.displayName!=="string")return null;
    const displayName=value.displayName.trim();
    if(!displayName||displayName.length>80||TRAINER_TEXT_CONTROL_RE.test(displayName))return null;
    const registration=typeof value.registration==="string"?value.registration.trim():"";
    return{displayName,...(registration&&registration.length<=80&&!TRAINER_TEXT_CONTROL_RE.test(registration)?{registration}:{})}}

  function normalizeTrainerSend(value){
    if(!isPlainStateObject(value)||typeof value.blockId!=="string"||!value.blockId||value.blockId.length>200)return null;
    const time=entry=>typeof entry==="string"&&entry.length<=40&&Number.isFinite(Date.parse(entry))?entry:null;
    // prevSentAt is the marker before the last send (null: the block's start), so the last batch can be linked again.
    return{blockId:value.blockId,lastSentAt:time(value.lastSentAt),prevSentAt:time(value.prevSentAt),
      linkCreatedAt:time(value.linkCreatedAt),snoozedAt:time(value.snoozedAt)}}

  /* Per-movement smallest load change in canonical kg; anything else is dropped. */
  function normalizeLoadingConfiguration(value){
    const source=isPlainStateObject(value)&&isPlainStateObject(value.byExerciseId)?value.byExerciseId:null;
    if(!source)return null;
    const byExerciseId={};
    for(const [exerciseId,entry] of Object.entries(source).slice(0,2048)){
      const step=entry?.loadStepKg;
      if(exerciseId&&exerciseId.length<=256&&Number.isFinite(step)&&step>0&&step<=100)byExerciseId[exerciseId]={loadStepKg:step}}
    return Object.keys(byExerciseId).length?{byExerciseId}:null}

  /* A backup from before the canonical program model carries flat rows with no
     ProgramDefinition. Restoring it would install a program the engine cannot
     read, so it is refused; its program can still come in through import review,
     which re-links each name to a catalog movement. */
  function isLegacyBackup(s,options){
    const rows=Array.isArray(s?.program)?s.program:[];
    if(!rows.length)return false;
    const definition=s?.programMeta?.programDefinition;
    if(!definition)return true;
    const customs=normalizeCustomExercises(s.customExercises||[],options);
    return !canonicalProgramDefinition(definition,compilerCustomDefinitions(customs),options)}

  /* A custom exercise is a library entry the lifter authored, so it is normalised
     into the same shape the built-ins have — the pickers and the copy-into-template
     path then cannot tell the two apart. */
  function normalizeCustomExercises(list,options){
    const ExerciseMetrics=exerciseMetrics();
    const out=[],seen=new Set();
    for(const entry of Array.isArray(list)?list:[]){
      if(!isPlainStateObject(entry))continue;
      const id=String(entry.id||"");
      if(!id.startsWith(CUSTOM_ID_PREFIX)||seen.has(id))continue;
      const name=String(entry.name??"").trim();
      if(!name)continue;
      seen.add(id);
      const equipment=(Array.isArray(entry.equipment)?entry.equipment:[])
        .map(x=>String(x).trim().toLowerCase()).filter(Boolean);
      const archived=entry.archived===true;
      const primary=normalizeMuscleAttribution(entry.primary??"",`${id}.primary`);
      const secondary=normalizeMuscleAttribution(entry.secondary??"",`${id}.secondary`);
      out.push({id,name,namePt:String(entry.namePt??name).trim()||name,archived,
        equipment:equipment.length?equipment:["machine"],
        primary,secondary,
        notes:String(entry.notes??"").trim(),
        patterns:[],beginnerFriendly:true,custom:true,
        created:typeof entry.created==="string"?entry.created:normalizationInstant(options),
        // A custom movement's configured metric composition is its identity for
        // logging; keep it whenever it is a valid ordered definition list.
        ...(()=>{const checked=ExerciseMetrics?.validateDefinitions?.(entry.metricIds,entry.metricDefinitions,{allowEmpty:true});
          return checked?.ok&&Array.isArray(entry.metricIds)
            ?{metricIds:cloneSnapshot(entry.metricIds),metricDefinitions:cloneSnapshot(entry.metricDefinitions)}:{}})()})}
    return out}

  /* #515: a saved session's wall-clock time, from the draft's start to the
     explicit finish, kept beside its rows under the session id. Only a whole,
     consistent record is kept: anything else, like a session saved before this
     existed, is unknown rather than a guess. */
  function sessionTimingRecord(startedAt,completedAt){
    const start=Date.parse(startedAt),end=Date.parse(completedAt);
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return null;
    const iso=value=>new Date(value).toISOString();
    if(iso(start)!==startedAt||iso(end)!==completedAt)return null;
    return{startedAt,completedAt,durationSeconds:Math.round((end-start)/1000)}}

  function normalizeSessionTiming(value,log){
    if(!value||typeof value!=="object"||Array.isArray(value))return null;
    const sessions=new Set((log||[]).map(row=>String(row?.session??"")));
    const out={};
    for(const [sid,entry] of Object.entries(value)){
      if(!sessions.has(sid)||!entry||typeof entry!=="object")continue;
      const record=sessionTimingRecord(entry.startedAt,entry.completedAt);
      if(record&&record.durationSeconds===entry.durationSeconds)out[sid]=record}
    return Object.keys(out).length?out:null}

  function normalizeSessionEvents(value,log){
    if(!workoutDraft().validateSessionEvents(value))return null;
    const sessions=new Set((log||[]).map(row=>String(row?.session??"")));
    const entries=Object.entries(value).filter(([sid])=>sessions.has(sid));
    return entries.length?cloneSnapshot(Object.fromEntries(entries)):null}

  function structureDayLabels(meta){
    // A canonical program orders its days as authored, not alphabetically.
    const canonical=meta?.programDefinition?.days;
    if(Array.isArray(canonical)){
      const labels=canonical.filter(day=>day?.kind==="training").map(day=>String(day.name||"").trim()).filter(Boolean);
      if(labels.length)return labels}
    const days=meta?.programStructure?.days;
    if(!Array.isArray(days)||!days.length)return null;
    const labels=days.map(d=>String(d.label||d.dayId||"").trim()).filter(Boolean);
    return labels.length?labels:null}

  function programStructureForDefinition(structure,definition){
    if(!isPlainStateObject(structure)||!Array.isArray(structure.days)||!Array.isArray(definition?.days))return structure;
    const names=definition.days.filter(day=>day?.kind==="training").map(day=>({id:day.id,name:String(day.name||"")}));
    const labelOf=entry=>String(entry?.label||entry?.dayId||"");
    if(structure.days.length===names.length&&structure.days.every((entry,i)=>labelOf(entry)===names[i].name))return structure;
    const byLabel=new Map(structure.days.map(entry=>[labelOf(entry),entry]));
    return{...structure,days:names.map(({id,name},i)=>byLabel.has(name)
      ?{...cloneSnapshot(byLabel.get(name)),order:i+1}:{dayId:id,label:name,order:i+1})}}

  function normalizeProgramHistory(history,lookup,{normalizeProgramRows,withExplicitProgramStructure}){
    return(Array.isArray(history)?history:[]).map(entry=>{
      const normalized=cloneSnapshot(entry);
      if(Object.prototype.hasOwnProperty.call(normalized,"program")){
        // An archived program is a historical snapshot. Keep its linked
        // movement identity and captured attribution; resolving it through the
        // current custom library would rewrite history after a definition edit.
        normalized.program=normalizeProgramRows(normalized.program,lookup,{preserveLinkedSnapshot:true});
        const structured=withExplicitProgramStructure(normalized.program,normalized.meta||normalized.programMeta||{},
          {freezeHistory:true});
        normalized.program=structured.program;
        if(normalized.meta)normalized.meta=structured.meta;
        else normalized.programMeta=structured.meta}
      if(entry.transitionOut!=null){
        if(!isBoundedTransitionValue(entry.transitionOut))throw new TypeError("transitionOut: structure exceeds safety bounds");
        if(typeof entry.transitionOut==="object"&&!Array.isArray(entry.transitionOut)){
          const t=entry.transitionOut;
          if(t.schemaVersion===1&&typeof t.transitionId==="string"&&t.transitionId.trim()&&
             typeof t.proposalHash==="string"&&t.proposalHash.trim()&&
             typeof t.successorProgramId==="string"&&t.successorProgramId.trim()){
            normalized.transitionOut=cloneSnapshot(t);
          }
        }
      }
      if(typeof entry.archiveId==="string"&&entry.archiveId.trim()){
        normalized.archiveId=entry.archiveId.trim();
      }
      return normalized})}

  function normalizeLoaded(s,options={}){
    if(s==null)return{settings:{...DEFAULTS},programMeta:defaultProgramMeta([],options),program:[],log:[],programHistory:[],customExercises:[],[STORAGE_REV]:0};
    if(!isValidStateShape(s,options))throw new TypeError("Invalid Taurifer state");
    const {normalizeProgramRows,withExplicitProgramStructure}=options;
    const customs=normalizeCustomExercises(s.customExercises,options),lookup=snapshotLookup(customs);
    // A legacy installed snapshot or backup can predate the explicit mode. Its
    // old implicit numeric choice must survive the new fresh-device default.
    const hasTraining=!!(s.program?.length||s.log?.length||s.programHistory?.length||s.programMeta?.onboarded||structureDayLabels(s.programMeta));
    const settings=hasTraining&&!["numeric","effort"].includes(s.settings?.rirMode)?{...s.settings,rirMode:"numeric"}:s.settings;
    const out={settings:normalizeSettings(settings,options),programMeta:null,
      program:[],log:cloneSnapshot(s.log).map(row=>{if(row.partialReps===0)delete row.partialReps;return row}),
      programHistory:normalizeProgramHistory(Object.prototype.hasOwnProperty.call(s,"programHistory")?s.programHistory:[],lookup,options),
      customExercises:customs};
    // Resolved against this snapshot's own custom definitions: during an import
    // or a boot they are not in live state yet.
    out.program=normalizeProgramRows(s.program,lookup);
    out.programMeta=normalizeProgramMeta(s.programMeta,s.log,out.program,{...options,customExercises:customs});
    const structured=withExplicitProgramStructure(out.program,out.programMeta);
    out.program=structured.program;out.programMeta=structured.meta;
    // An older Review successor kept its predecessor's day list (#388).
    if(out.programMeta?.programStructure)out.programMeta.programStructure=
      programStructureForDefinition(out.programMeta.programStructure,out.programMeta.programDefinition);
    out[STORAGE_REV]=readRevision(s,true);
    if(Object.prototype.hasOwnProperty.call(s,"recoveryTransitions"))
      out.recoveryTransitions=cloneSnapshot(s.recoveryTransitions);
    if(Object.prototype.hasOwnProperty.call(s,STORAGE_FOLLOWUP))out[STORAGE_FOLLOWUP]=s[STORAGE_FOLLOWUP];
    if(Object.prototype.hasOwnProperty.call(s,STORAGE_SETUP_TXN))out[STORAGE_SETUP_TXN]=cloneSnapshot(s[STORAGE_SETUP_TXN]);
    if(Object.prototype.hasOwnProperty.call(s,"profile")){
      // The Basics a lifter gave in setup (Plan 072). Keep raw records this
      // release cannot interpret so a later version can recover them.
      const normalized=programEntry()?.normalizeProfile?.(s.profile);
      out.profile=normalized?.ok&&Object.keys(normalized.value).length
        ?normalized.value:cloneSnapshot(s.profile)}
    if(Object.prototype.hasOwnProperty.call(s,"sessionEvents")){
      const events=normalizeSessionEvents(s.sessionEvents,out.log);
      if(events)out.sessionEvents=events}
    if(Object.prototype.hasOwnProperty.call(s,"sessionTiming")){
      const timing=normalizeSessionTiming(s.sessionTiming,out.log);
      if(timing)out.sessionTiming=timing}
    // Warm-up learning (Plan 085): a reference to a row that is gone is dropped here, and an empty map is omitted.
    if(Object.prototype.hasOwnProperty.call(s,"warmupObservations")){
      const observations=workoutDraft().pruneWarmupObservations(s.warmupObservations,out.log);
      if(observations)out.warmupObservations=cloneSnapshot(observations)}
    if(s.warmupPreferences&&typeof s.warmupPreferences==="object"&&Object.keys(s.warmupPreferences).length)
      out.warmupPreferences=cloneSnapshot(s.warmupPreferences);
    if(s.calibrationPreferences&&typeof s.calibrationPreferences==="object"&&Object.keys(s.calibrationPreferences).length)
      out.calibrationPreferences=cloneSnapshot(s.calibrationPreferences);
    if(Object.prototype.hasOwnProperty.call(s,"programmingContext")){
      const Entry=programEntry();
      if(Entry){
        const normalized=Entry.normalizeProgrammingContext(s.programmingContext);
        if(normalized.ok)out.programmingContext=normalized.value}
      else if(s.programmingContext&&typeof s.programmingContext==="object")out.programmingContext=cloneSnapshot(s.programmingContext)}
    return out}

  const api = {
    STORAGE_REV,
    STORAGE_FOLLOWUP,
    STORAGE_DRAFT_TXN,
    STORAGE_SETUP_TXN,
    PENDING_EFFECT_MAX_RAW,
    DRAFT_EFFECT_VALID,
    DRAFT_EFFECT_INVALID,
    DRAFT_EFFECT_NONE,
    DRAFT_PRECONDITION_MATCH_ONLY,
    DRAFT_PRECONDITION_ABORT_CHANGED,
    DRAFT_PRECONDITION_ABORT_SAME_DAY,
    readRevision,
    isCoherentV1TransitionIn,
    isCoherentV1TransitionOut,
    draftEffectOutcome,
    normalizeDraftEffectOutcome,
    draftEffectRequiresCoordination,
    pendingDraftTransaction,
    cloneSnapshot,
    isPlainStateObject,
    normalizeMuscleAttribution,
    isValidMuscleDomainTree,
    isValidBlockId,
    isBoundedProgressionValue,
    isValidPlannedVolumeHistory,
    TRANSITION_VALUE_LIMITS,
    isBoundedTransitionValue,
    RECOVERY_CARRIER_INSTANT_RE,
    recoveryCodeUnitCompare,
    isValidRecoveryTransitions,
    classifyRecoveryCarrier,
    recoveryCarrierConflictGroups,
    carrierReadStatus,
    isSafeProgressionMeta,
    isSafeLogRow,
    isSafeCustomExercise,
    isValidSetupActivationMarker,
    setupActivationMarker,
    setupActivationMatches,
    isValidStateShape,
    DEFAULTS,
    normSetting,
    normHardRir,
    normalizeRestSec,
    normalizeNotify,
    normalizeSettings,
    parseDec,
    movementToken,
    SOURCE_FEATURE_TO_LEGACY_MUSCLE,
    sourceFeatureAttribution,
    libraryMuscleAttribution,
    compilerCustomDefinitions,
    canonicalProgramDefinition,
    progressionIncompatibility,
    normalizeProgressionRelations,
    normalizeProgressionModifiers,
    CUSTOM_ID_PREFIX,
    isCustomLibraryId,
    migrateLogSnapshot,
    defaultProgramMeta,
    normalizeProgramEntrySource,
    normalizeProgramMeta,
    normalizeTrainerAttribution,
    normalizeTrainerSend,
    normalizeLoadingConfiguration,
    isLegacyBackup,
    snapshotLookup,
    normalizeCustomExercises,
    sessionTimingRecord,
    normalizeSessionTiming,
    normalizeSessionEvents,
    normalizeLoaded,
    structureDayLabels,
    programStructureForDefinition,
    cloneDurableSnapshot,
    isDraftRecord,
  };

  root.RepForgeStateSchema = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
