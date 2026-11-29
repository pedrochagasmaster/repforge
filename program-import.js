(function(root){
  "use strict";

  const IMPORT_EXACT="exact",IMPORT_ALIAS="alias",IMPORT_PROBABLE="probable",IMPORT_UNMATCHED="unmatched";
  const PROGRAM_TEXT_DATA_MARKER="TAURIFER-DATA";

  /* Accepts v3, v2, a bare exercise array, and {program:[…]} — every shape
     Taurifer has ever written. customExercises only exists in v3. */
  function parseProgramImport(parsed){
    const custom=Array.isArray(parsed?.customExercises)?parsed.customExercises:[];
    if(Array.isArray(parsed))return{exercises:parsed,meta:null,customExercises:[]};
    // A backup files the same metadata under programMeta. Importing one as a
    // program is a partial import by design — but a split's name is part of the
    // split, so it travels with the exercises rather than being reinvented.
    const meta=parsed?.meta??parsed?.programMeta??null;
    if(Array.isArray(parsed?.exercises))return{exercises:parsed.exercises,meta,customExercises:custom};
    if(Array.isArray(parsed?.program))return{exercises:parsed.program,meta,customExercises:custom};
    return null}
  function validImportedCustomExercise(entry,MuscleDomain){
    if(!entry||typeof entry!=="object"||Array.isArray(entry))return false;
    for(const key of ["primary","secondary"]){
      if(!Object.prototype.hasOwnProperty.call(entry,key))continue;
      if(!MuscleDomain.normalizeMuscleAttribution(entry[key]).ok)return false;
    }
    return true}

  /* Taurifer's own text export, read back. The grammar is the one programText()
     writes: a title line, then "DAY NAME: muscles", then "1. Exercise: 3× 6 to 10".
     Anything that does not look like that is rejected rather than guessed at —
     this parses one known format, it does not read prose. */
  /* The text export shouts day names ("DAY 1", "TREINO A") for legibility, so a
     round-trip would otherwise bring the shouting back into the program. A label
     with no lowercase at all was uppercased on the way out; anything else is left
     exactly as written. */
  function restoreExportCase(label,locale){
    if(label!==label.toLocaleUpperCase(locale)||!/[a-z]/i.test(label))return label;
    return label.toLocaleLowerCase(locale).replace(/(^|\s)(\p{L})/gu,(m,sp,ch)=>sp+ch.toLocaleUpperCase(locale))}
  function stripProgramTextTitleMeta(label){
    return String(label||"").replace(/\s*(?:\(\s*|,\s*)\d+\s*(?:days?\s*\/\s*week|days?\s+per\s+week|dias?\s*\/\s*semana|dias?\s+por\s+semana)\s*\)?\s*$/iu,"").trim()}
  function parseProgramTextExport(text,locale){
    const lines=String(text||"").split(/\r?\n/);
    const dataIndex=lines.findIndex(line=>line.trim()===PROGRAM_TEXT_DATA_MARKER);
    let data=null;
    if(dataIndex>=0){try{const parsed=JSON.parse(lines[dataIndex+1]||"");if(parsed&&parsed.version===1)data=parsed}catch{}}
    const content=dataIndex<0?lines:lines.filter((_,index)=>index!==dataIndex&&index!==dataIndex+1);
    const days=[];let current=null,title="";
    const exRe=/^\s*(\d+)\.\s*(.+?)(?:\s*[—-]\s*|\s*:\s*)(\d+)\s*[×x]\s*(\d+)(?:\s*(?:[–-]|to|a)\s*(\d+))?\s*$/iu;
    for(const raw of content){
      const line=raw.trim();
      if(!line)continue;
      const ex=line.match(exRe);
      if(ex){
        if(!current){current={day:`Day ${days.length+1}`,rows:[]};days.push(current)}
        const min=+ex[4],max=ex[5]?+ex[5]:min;
        const legacy=ex[2].trim().match(/^(.*)\s+\[(range|manual|rep_goal|anchor_backoff)@(\d+)\]$/iu);
        const row={name:(legacy?.[1]||ex[2]).trim(),sets:+ex[3],min,max};
        // Read the pre-appendix range marker without exposing it in the new
        // export. Its parameters are the already-authored text targets; other
        // strategy markers remain structural and cannot invent executable data.
        if(legacy?.[2].toLowerCase()==="range"&&legacy[3]==="1")row.progression={
          schemaVersion:1,strategy:{id:"range",version:1,params:{workingSets:row.sets,repMin:row.min,repMax:row.max}},modifiers:[]};
        current.rows.push(row);
        continue}
      // A non-exercise line starts a day, except the first which is the title.
      if(!title&&!days.length){title=restoreExportCase(stripProgramTextTitleMeta(line),locale);continue}
      const label=line.split(/\s*[—-]\s+|\s*:\s+/)[0].trim();
      if(!label)continue;
      current={day:restoreExportCase(label,locale),rows:[]};days.push(current)}
    const exercises=[];
    for(const d of days)
      d.rows.forEach((r,i)=>{
        const carried=data?.exercises?.find(ex=>ex?.day===d.day&&ex?.order===i+1);
        exercises.push({day:d.day,order:i+1,name:r.name,sets:r.sets,min:r.min,max:r.max,
          ...(carried?.id?{id:carried.id}:{ }),...(carried?.movementId?{movementId:carried.movementId}:{ }),
          ...(carried?.progression?{progression:carried.progression}:r.progression?{progression:r.progression}:{}),
          ...(carried?.progressionIncompatibility?{progressionIncompatibility:carried.progressionIncompatibility}:{} )});
      });
    if(!exercises.length)return null;
    const metaOut=title?{name:title}:null;
    if(metaOut&&data){if(Array.isArray(data.relations))metaOut.progressionRelations=data.relations;if(Array.isArray(data.modifiers))metaOut.progressionModifiers=data.modifiers;if(Array.isArray(data.incompatibilities))metaOut.progressionIncompatibilities=data.incompatibilities}
    return{exercises,meta:metaOut,customExercises:[]}}

  const IMPORT_MAX_BYTES=1024*1024;
  const IMPORT_MAX_DEPTH=32;
  // A canonical 12-cycle program file has tens of thousands of nodes; this
  // matches the setup-draft bound that program must already fit.
  const IMPORT_MAX_NODES=65536;
  function importUtf8Bytes(value){return new TextEncoder().encode(String(value||"")).byteLength}
  function boundedImportJson(text,{maxBytes=IMPORT_MAX_BYTES,maxNodes=IMPORT_MAX_NODES}={}){
    if(importUtf8Bytes(text)>maxBytes)return null;
    let parsed;
    try{parsed=JSON.parse(String(text||""))}catch{return null}
    let nodes=0;
    const visit=(value,depth)=>{
      if(++nodes>maxNodes||depth>IMPORT_MAX_DEPTH)return false;
      if(value===null||typeof value!=="object")return true;
      if(Array.isArray(value))return value.every(child=>visit(child,depth+1));
      return Object.keys(value).every(key=>visit(value[key],depth+1))};
    return visit(parsed,0)?parsed:null}
  function importedMuscleValues(row,MuscleDomain,{canonical=false}={}){
    for(const key of ["primary","secondary"]){
      if(!Object.prototype.hasOwnProperty.call(row,key))continue;
      const result=MuscleDomain.normalizeMuscleAttribution(row[key]);
      if(!result.ok||canonical&&result.value!==row[key])return false;
    }
    return true}
  function validImportedExerciseRow(row,MuscleDomain){
    if(!row||typeof row!=="object"||Array.isArray(row))return false;
    const text=v=>typeof v==="string"&&v.trim().length>0;
    return text(row.day)&&Number.isInteger(row.order)&&row.order>=1&&row.order<=1000&&
      text(row.name)&&Number.isInteger(row.sets)&&row.sets>=1&&row.sets<=100&&
      Number.isInteger(row.min)&&row.min>=1&&row.min<=1000&&
      Number.isInteger(row.max)&&row.max>=row.min&&row.max<=1000&&
      (row.libraryId===undefined||text(row.libraryId))&&importedMuscleValues(row,MuscleDomain,{canonical:true});}
  function validRawImportedExerciseRow(row,MuscleDomain){
    if(!row||typeof row!=="object"||Array.isArray(row))return false;
    const text=v=>typeof v==="string"&&v.trim().length>0;
    // A legacy alias is accepted only when it is itself well-formed. Do not let
    // a valid repLow/repHigh silently mask a malformed canonical min/max field.
    if(Object.prototype.hasOwnProperty.call(row,"min")&&
      (!Number.isInteger(row.min)||row.min<1||row.min>1000))return false;
    if(Object.prototype.hasOwnProperty.call(row,"max")&&
      (!Number.isInteger(row.max)||row.max<1||row.max>1000))return false;
    if(Object.prototype.hasOwnProperty.call(row,"repLow")&&
      (!Number.isInteger(row.repLow)||row.repLow<1||row.repLow>1000))return false;
    if(Object.prototype.hasOwnProperty.call(row,"repHigh")&&
      (!Number.isInteger(row.repHigh)||row.repHigh<1||row.repHigh>1000))return false;
    const min=Number.isInteger(row.min)?row.min:row.repLow;
    const max=Number.isInteger(row.max)?row.max:row.repHigh;
    return text(row.day)&&text(row.name)&&Number.isInteger(row.sets)&&row.sets>=1&&row.sets<=100&&
      Number.isInteger(min)&&min>=1&&min<=1000&&Number.isInteger(max)&&max>=min&&max<=1000&&
      (row.order===undefined||(Number.isInteger(row.order)&&row.order>=1&&row.order<=1000))&&
      (row.libraryId===undefined||text(row.libraryId))&&importedMuscleValues(row,MuscleDomain);}
  function normalizeImportedRows(rows,MuscleDomain){
    const orders=new Map();
    return rows.map(row=>{
      const out={...row};
      // Older program-only exports carried repLow/repHigh and omitted order.
      // These are lossless aliases: order is the row's position within its day,
      // and bounds are copied only when the source supplied valid integers.
      if(out.order===undefined&&typeof out.day==="string"){
        const next=(orders.get(out.day)||0)+1;orders.set(out.day,next);out.order=next}
      if(out.min===undefined&&Number.isInteger(out.repLow))out.min=out.repLow;
      if(out.max===undefined&&Number.isInteger(out.repHigh))out.max=out.repHigh;
      for(const key of ["primary","secondary"]){
        if(!Object.prototype.hasOwnProperty.call(out,key))continue;
        out[key]=MuscleDomain.normalizeMuscleAttribution(out[key]).value}
      return out})}
  const PROGRAM_FILE_KIND="taurifer-program",PROGRAM_FILE_VERSION=4;
  /* A Taurifer program file is imported as its exact definition: every row is
     already a catalog or carried custom identity, so nothing is matched by name. */
  function parseCanonicalProgramFile(parsed,{MuscleDomain,normalizeCustomExercises,canonicalProgramDefinition,flatProgramFromDefinition}){
    if(parsed.version!==PROGRAM_FILE_VERSION)return null;
    const customs=Array.isArray(parsed.customExercises)?parsed.customExercises:[];
    if(!customs.every(entry=>validImportedCustomExercise(entry,MuscleDomain)))return null;
    const normalizedCustoms=normalizeCustomExercises(customs);
    const definition=canonicalProgramDefinition(parsed.definition,normalizedCustoms);
    if(!definition)return null;
    return{format:"json",legacy:false,exercises:flatProgramFromDefinition(definition,normalizedCustoms,1),
      customExercises:normalizedCustoms,meta:{name:String(parsed.name||"").slice(0,80)},definition}}
  function parseProgramSource(text,fileName="",deps){
    const {MuscleDomain,locale}=deps;
    const trimmed=String(text||"").trim();
    if(trimmed.startsWith("{")||trimmed.startsWith("[")){
      const parsed=boundedImportJson(trimmed);if(parsed===null)return null;
      if(parsed?.kind===PROGRAM_FILE_KIND)return parseCanonicalProgramFile(parsed,deps);
      const imp=parseProgramImport(parsed);
      if(!imp?.exercises?.length||!imp.exercises.every(row=>validRawImportedExerciseRow(row,MuscleDomain))||
        !imp.customExercises.every(entry=>validImportedCustomExercise(entry,MuscleDomain)))return null;
      imp.exercises=normalizeImportedRows(imp.exercises,MuscleDomain);
      if(!imp.exercises.every(row=>validImportedExerciseRow(row,MuscleDomain)))return null;
      return Object.assign({format:"json",legacy:parsed?.version===undefined},imp)}
    if(importUtf8Bytes(trimmed)>IMPORT_MAX_BYTES)return null;
    const text2=parseProgramTextExport(trimmed,locale);
    return text2?Object.assign({format:"text"},text2):null}

  /* Words that survive the length filter but carry no movement signal. The
     Portuguese "com" is the expensive one: it made every barbell movement share a
     token with "Hip thrust com barra", so thirty-six entries tied at 0.50 and
     array order picked the winner. */
  const MATCH_STOPWORDS=new Set([
    "com","sem","para","por","dos","das","nos","nas","que","seu","sua","pes",
    "the","and","for","with","your","from","into"]);
  /* Equipment still informs a match; it must never decide one alone. Scored at a
     fraction of a movement token, then used to break ties, where it is the
     difference between "Hip thrust na maquina" reaching the machine or the bar. */
  const MATCH_EQUIPMENT=new Set([
    "barra","halteres","haltere","maquina","polia","cabo","smith","banco",
    "cadeira","mesa","corda","anilha","barbell","dumbbell","machine","cable",
    "bar","bench","rope","plate"]);
  const MATCH_EQUIPMENT_TOKENS={
    barbell:["barra","barbell"],dumbbell:["halteres","haltere","dumbbell"],
    machine:["maquina","machine"],cable:["cabo","polia","cable"],
    smith:["smith"],bodyweight:["corpo","bodyweight"]};
  const MATCH_EQUIPMENT_WEIGHT=0.25;
  const matchTokens=(s,foldSearch)=>foldSearch(s).split(/[^a-z0-9]+/)
    .filter(w=>w.length>2&&!MATCH_STOPWORDS.has(w));
  const matchWeight=w=>MATCH_EQUIPMENT.has(w)?MATCH_EQUIPMENT_WEIGHT:1;
  const matchWeightSum=list=>list.reduce((sum,w)=>sum+matchWeight(w),0);

  /* How close two movement names are, 0..1, on shared words. Deliberately dumb:
     it only has to be good enough to say "look at this one", never to decide.
     Movement words carry the weight; stopwords carry none and equipment a
     quarter, so "com barra" can no longer outvote "hip thrust". */
  function nameAffinity(a,b,foldSearch){
    const wa=matchTokens(a,foldSearch);
    const wb=new Set(matchTokens(b,foldSearch));
    if(!wa.length||!wb.size)return 0;
    const hits=matchWeightSum(wa.filter(w=>wb.has(w)));
    const denom=Math.max(matchWeightSum(wa),matchWeightSum([...wb]));
    return denom?hits/denom:0}

  /* A library name wholly present inside the lifter's line. "Leg press 45°, pés
     altos e afastados" is the library's "Leg press" plus the lifter's own setup
     notes, and diluting the score by those notes discarded an exact reading. */
  function nameContainment(input,libraryName,foldSearch){
    const wb=matchTokens(libraryName,foldSearch);
    // A name that is only equipment once its stopwords go ("Pés na barra" is "barra") names no movement, so finding it
    // in "Stiff com barra" or "Rosca direta barra W" says nothing (owner sample, 2026-11-10).
    if(!wb.some(w=>!MATCH_EQUIPMENT.has(w)))return false;
    const wa=new Set(matchTokens(input,foldSearch));
    return wb.every(w=>wa.has(w))}

  /* Whether the lifter's line names the equipment this entry uses. */
  function matchEquipmentAgrees(input,entry,foldSearch){
    const list=Array.isArray(entry?.equipment)?entry.equipment:[];
    if(!list.length)return false;
    const wa=new Set(matchTokens(input,foldSearch));
    return list.some(kind=>(MATCH_EQUIPMENT_TOKENS[kind]||[kind]).some(tok=>wa.has(tok)))}

  /* The floor is a display filter and never a trust gate: buildImportDraft gives
     probable and unmatched rows the same decision and the same unreviewed state,
     so lowering it cannot let anything through unseen. Below it a row proposes
     nothing rather than a guess it cannot stand behind. */
  const IMPORT_PROBABLE_MIN=0.35;
  const IMPORT_CANDIDATE_LIMIT=3;

  /* Classifies one imported row against the library plus the definitions that
     travelled with the file. */
  function classifyImportRow(row,candidates,{foldSearch,libraryEntry}){
    const name=String(row.name??"").trim();
    if(row.libraryId){
      const known=candidates.find(e=>e.id===row.libraryId)||libraryEntry(row.libraryId);
      if(known)return{status:IMPORT_EXACT,match:known}}
    const folded=foldSearch(name);
    if(!folded)return{status:IMPORT_UNMATCHED,match:null};
    const exact=candidates.find(e=>foldSearch(e.name)===folded);
    if(exact)return{status:IMPORT_EXACT,match:exact};
    // The same movement written in the other language is a match, but one the
    // lifter should still see, since the name in their file will change.
    const alias=candidates.find(e=>foldSearch(e.namePt||"")===folded);
    if(alias)return{status:IMPORT_ALIAS,match:alias};
    // A curated alias went through the same editorial gate as the entry it points
    // at, so "RDL means Romanian deadlift" is settled rather than guessed, and the
    // row arrives confirmed like any other alias hit. Aliases add ways to reach a
    // movement; they never change which movement an id means.
    const curated=candidates.find(e=>(e.aliases||[]).some(a=>foldSearch(a)===folded));
    if(curated)return{status:IMPORT_ALIAS,match:curated};
    const ranked=rankImportCandidates(name,candidates,foldSearch);
    if(!ranked.length)return{status:IMPORT_UNMATCHED,match:null,candidates:[]};
    return{status:IMPORT_PROBABLE,match:ranked[0].entry,score:ranked[0].score,candidates:ranked}}

  /* The ranked shortlist behind a review row. Scoring moves the right entry into
     this list; it does not reliably move it to the front, because a line like
     "Hack squat" never says whether the barbell or the machine is meant. So the
     row offers the list rather than a verdict.

     Order: a contained library name first, then weighted overlap, then the entry
     whose equipment the lifter actually named, then the more common variant (the
     catalog's search boost: a plain "Rosca martelo" is the dumbbell one, not the
     cable rope one), and last the array position, so a tie never rests on
     position alone. */
  function rankImportCandidates(name,candidates,foldSearch,limit=IMPORT_CANDIDATE_LIMIT){
    const scored=[];
    for(let i=0;i<candidates.length;i++){
      const e=candidates[i];
      const names=[e.name,e.namePt||"",...(e.aliases||[])];
      const score=names.reduce((best,n)=>Math.max(best,nameAffinity(name,n,foldSearch)),0);
      const contained=names.some(n=>nameContainment(name,n,foldSearch));
      if(!contained&&score<IMPORT_PROBABLE_MIN)continue;
      scored.push({entry:e,score,contained,equipment:matchEquipmentAgrees(name,e,foldSearch),
        boost:Number.isFinite(e.searchBoostValue)?e.searchBoostValue:0,order:i})}
    scored.sort((a,b)=>
      (b.contained?1:0)-(a.contained?1:0)||
      b.score-a.score||
      (b.equipment?1:0)-(a.equipment?1:0)||
      b.boost-a.boost||
      a.order-b.order);
    return scored.slice(0,limit)}

  /* Builds the review model. Exact and alias hits arrive decided; a probable one
     arrives undecided and blocks Import until it is looked at. */
  function buildImportDraft(source,fileName,deps){
    const {normalizeCustomExercises,pickableExercises,cloneSnapshot}=deps;
    const candidates=source.customExercises?.length
      ? normalizeCustomExercises(source.customExercises).concat(pickableExercises())
      : pickableExercises();
    const rows=source.exercises.map((raw,i)=>{
      const {status,match,candidates:ranked}=classifyImportRow(raw,candidates,deps);
      return{key:`imp${i}`,raw:cloneSnapshot(raw),status,match,
        shortlist:(ranked||[]).map(c=>c.entry),
        decision:status===IMPORT_EXACT||status===IMPORT_ALIAS?"link":"raw",
        reviewed:status===IMPORT_EXACT||status===IMPORT_ALIAS}});
    return{fileName:String(fileName||""),format:source.format||"json",
      legacy:source.legacy===true,
      meta:source.meta||null,customExercises:source.customExercises||[],rows,
      ...(source.definition?{definition:cloneSnapshot(source.definition)}:{})}}

  const FREEFORM_JSON_CANDIDATES=8;

  /* Candidate JSON values inside a chat reply, so "Here you go:" and a fenced
     block cost nobody an import. Fenced blocks first, then every balanced
     top-level object or array, bounded like any other import. Each candidate is
     whole: a fence body, or a root that never closes, is kept as one candidate
     so its nested pieces can never import on their own. A backslash pasted just
     before a root stays in it, so the illegal escape fails to parse. */
  function freeformJsonCandidates(text){
    const out=[],fences=[];
    const fence=/```(?:json)?\s*([\s\S]*?)(?:```|$)/gi;
    for(let match;out.length<FREEFORM_JSON_CANDIDATES&&(match=fence.exec(text))!==null;){
      fences.push([match.index,fence.lastIndex]);
      const body=match[1].trim();
      if(body)out.push(body)}
    const closers={"{":"}","[":"]"};
    for(let i=0;i<text.length&&out.length<FREEFORM_JSON_CANDIDATES;i++){
      const inFence=fences.find(([start,end])=>i>=start&&i<end);
      if(inFence){i=inFence[1]-1;continue}
      const open=text[i],close=closers[open];
      if(!close)continue;
      const start=text[i-1]==="\\"?i-1:i;
      let depth=0,inString=false,escaped=false,closed=false;
      for(let j=i;j<text.length;j++){
        const ch=text[j];
        if(inString){
          if(escaped)escaped=false;
          else if(ch==="\\")escaped=true;
          else if(ch==='"')inString=false;
          continue}
        if(ch==='"'){inString=true;continue}
        if(ch===open)depth++;
        else if(ch===close&&--depth===0){out.push(text.slice(start,j+1));i=j;closed=true;break}}
      if(!closed){out.push(text.slice(start));break}}
    return out}
  function extractNotImported(obj,{grammar,notImportedKeys}){
    if(!obj||typeof obj!=="object")return[];
    const raw=Array.isArray(obj.notImported)?obj.notImported:[];
    return grammar?.recognizedForDisplay
      ?grammar.recognizedForDisplay(raw,notImportedKeys)
      :[]}

  function parseRepsInput(str){
    if(typeof str!=="string"&&typeof str!=="number")return null;
    const s=String(str).trim();
    const mRange=s.match(/^(\d+)\s*(?:[-–—/]|to)\s*(\d+)$/i);
    if(mRange){
      const min=parseInt(mRange[1],10),max=parseInt(mRange[2],10);
      if(min>=1&&min<=1000&&max>=min&&max<=1000)return{min,max};
      return null}
    const mSingle=s.match(/^(\d+)$/);
    if(mSingle){
      const val=parseInt(mSingle[1],10);
      if(val>=1&&val<=1000)return{min:val,max:val}}
    return null}

  function parseSetsInput(str){
    if(typeof str!=="string"&&typeof str!=="number")return null;
    const s=String(str).trim();
    if(!/^\d+$/.test(s))return null;
    const n=parseInt(s,10);
    return(n>=1&&n<=100)?n:null}

  /* Gaps are keyed by row position, never by (day, order): a reply that numbers
     some rows and omits others collides on that pair, and two rows sharing a key
     means one entered number silently lands on a second exercise. */
  function readFreeformGapEnvelope(candidate,deps){
    let raw=null;
    if(typeof candidate==="string"){
      const trimmed=candidate.trim();
      if(!trimmed.startsWith("{")&&!trimmed.startsWith("["))return null;
      raw=boundedImportJson(trimmed);
    }else if(candidate&&typeof candidate==="object"){
      raw=candidate;
    }
    if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
    const exercises=Array.isArray(raw.exercises)?raw.exercises:(Array.isArray(raw.program)?raw.program:null);
    if(!Array.isArray(exercises)||!exercises.length||exercises.length>IMPORT_MAX_NODES)return null;

    const normalized=[];
    const orders=new Map();
    for(let i=0;i<exercises.length;i++){
      const row=exercises[i];
      if(!row||typeof row!=="object"||Array.isArray(row))return null;
      const day=typeof row.day==="string"?row.day.trim():"";
      const name=typeof row.name==="string"?row.name.trim():"";
      if(!day||!name)return null;

      let order=row.order;
      if(order===undefined||order===null){
        const next=(orders.get(day)||0)+1;
        orders.set(day,next);
        order=next;
      }else if(!Number.isInteger(order)||order<1||order>1000){
        return null;
      }

      let sets=row.sets;
      let setsValid=Number.isInteger(sets)&&sets>=1&&sets<=100;
      if(sets!==undefined&&sets!==null&&!setsValid)return null;

      let min=row.min??row.repLow;
      let max=row.max??row.repHigh;
      let minValid=Number.isInteger(min)&&min>=1&&min<=1000;
      let maxValid=Number.isInteger(max)&&max>=1&&max<=1000&&(!minValid||max>=min);
      let repsValid=minValid&&maxValid;
      if((min!==undefined&&min!==null&&!minValid)||(max!==undefined&&max!==null&&!maxValid))return null;

      normalized.push({
        day,
        name,
        order,
        sets:setsValid?sets:undefined,
        min:repsValid?min:undefined,
        max:repsValid?max:undefined,
        libraryId:typeof row.libraryId==="string"?row.libraryId:undefined,
      });
    }

    const missingSidecar=Array.isArray(raw.missing)?raw.missing:[];
    const gaps=[];
    for(let i=0;i<normalized.length;i++){
      const r=normalized[i];
      const sidecarSets=missingSidecar.some(m=>m&&m.day===r.day&&m.order===r.order&&m.field==="sets");
      const sidecarReps=missingSidecar.some(m=>m&&m.day===r.day&&m.order===r.order&&m.field==="reps");

      if(r.sets===undefined||sidecarSets){
        gaps.push({
          key:`${i}::sets`,
          rowIndex:i,
          day:r.day,
          order:r.order,
          name:r.name,
          field:"sets",
        });
      }
      if(r.min===undefined||r.max===undefined||sidecarReps){
        gaps.push({
          key:`${i}::reps`,
          rowIndex:i,
          day:r.day,
          order:r.order,
          name:r.name,
          field:"reps",
        });
      }
    }

    if(!gaps.length)return null;

    return{
      status:"gaps",
      envelope:raw,
      exercises:normalized,
      gaps,
      notImported:extractNotImported(raw,deps),
    };
  }

  function assembleFreeformProgramDocument(gapResult,gapAnswers,sourceName){
    if(!gapResult||!gapResult.exercises||!gapAnswers)return null;
    const rows=[],orders=new Map();
    for(let i=0;i<gapResult.exercises.length;i++){
      const row=gapResult.exercises[i];
      const copy={...row};
      // Order is the row's position within its day. Deriving it here rather than
      // trusting the reply keeps a partly numbered envelope from producing two
      // rows that claim the same slot.
      const nextOrder=(orders.get(copy.day)||0)+1;
      orders.set(copy.day,nextOrder);
      copy.order=nextOrder;
      if(copy.sets===undefined){
        const val=gapAnswers[`${i}::sets`];
        const parsedSets=parseSetsInput(val);
        if(parsedSets===null)return null;
        copy.sets=parsedSets;
      }
      if(copy.min===undefined||copy.max===undefined){
        const val=gapAnswers[`${i}::reps`];
        const parsedReps=parseRepsInput(val);
        if(parsedReps===null)return null;
        copy.min=parsedReps.min;
        copy.max=parsedReps.max;
      }
      rows.push(copy);
    }
    return JSON.stringify({
      version:3,
      meta:gapResult.envelope?.meta||{name:sourceName},
      exercises:rows,
    });
  }

  /* A reply is read as a program the same way a file is:
     1. Fast path: The JSON the prompt asked for, or plain-text export parser.
     2. Gap path: Structured envelope with missing sidecars or absent numeric fields.
     Nothing incomplete reaches parseProgramSource or the program model. */
  function parseFreeformProgramReply(text,deps){
    const raw=String(text||"");
    if(!raw.trim()||importUtf8Bytes(raw)>IMPORT_MAX_BYTES)return null;
    const candidates=freeformJsonCandidates(raw);

    for(const candidate of candidates){
      const parsed=parseProgramSource(candidate,undefined,deps);
      if(parsed?.exercises?.length){
        let notImported=[];
        try{notImported=extractNotImported(boundedImportJson(candidate.trim()),deps)}catch{}
        return Object.assign(parsed,{status:"complete",notImported});
      }
    }
    const direct=parseProgramSource(raw,undefined,deps);
    if(direct?.exercises?.length){
      let notImported=[];
      try{notImported=extractNotImported(boundedImportJson(raw.trim()),deps)}catch{}
      return Object.assign(direct,{status:"complete",notImported});
    }

    for(const candidate of candidates){
      const gapResult=readFreeformGapEnvelope(candidate,deps);
      if(gapResult)return gapResult;
    }
    const directGap=readFreeformGapEnvelope(raw,deps);
    if(directGap)return directGap;

    // A syntax error is not an invalid exercise. Keep them separate so a pasted
    // Markdown-escaped bracket (e.g. \\[) asks for a clean copy, not invented sets.
    // Diagnosis only: parsing here never accepts anything, and nothing is repaired.
    const syntaxBroken=value=>{try{JSON.parse(value);return false}catch{return true}};
    const reason=candidates.some(syntaxBroken)?"invalid_json"
      :candidates.length?"invalid_rows"
      :/^\s*```/.test(raw)?"invalid_json":"no_json";
    return{status:"unreadable",reason};}

  const api={
    PROGRAM_FILE_KIND,PROGRAM_FILE_VERSION,PROGRAM_TEXT_DATA_MARKER,
    IMPORT_EXACT,IMPORT_ALIAS,IMPORT_PROBABLE,IMPORT_UNMATCHED,
    boundedImportJson,parseProgramSource,classifyImportRow,buildImportDraft,
    parseSetsInput,parseRepsInput,readFreeformGapEnvelope,assembleFreeformProgramDocument,parseFreeformProgramReply,
  };
  root.RepForgeProgramImport=api;
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(typeof globalThis!=="undefined"?globalThis:this);
