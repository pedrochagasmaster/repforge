(function historyUiModule(root){
  /* ---- Pure helpers: counts and grouping come from the saved log and the
     block bounds alone. Nothing here reads or writes stored state. ---- */
  const DAY_MS=86400000;
  // Whole days since 1970-01-01 for an ISO date, or null. UTC arithmetic keeps
  // a daylight-saving change from moving a session into the neighbouring week.
  function isoDayNumber(iso){
    const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso??""));
    return m?Math.floor(Date.UTC(+m[1],+m[2]-1,+m[3])/DAY_MS):null}
  const isoFromDayNumber=n=>new Date(n*DAY_MS).toISOString().slice(0,10);
  // 1970-01-01 was a Thursday, so day number 0 is index 3 of a Monday-first week.
  const mondayIndex=n=>(((n+3)%7)+7)%7;

  /** Sessions saved per week of the block and per weekday, for the History counts.
   *  One session counts once; weeks not yet reached carry no count; no intensity,
   *  streak or missed-day field exists. Returns null when no block is running. */
  function historyFrequency({sessions=[],started=null,weeks=0,planned=0,today=null}={}){
    const start=isoDayNumber(started),now0=isoDayNumber(today),total=Math.floor(+weeks);
    if(start==null||now0==null||!(total>0)||!(+planned>0))return null;
    // A block that has not started yet reads as week 1, as the lifecycle does.
    const elapsed=Math.max(1,Math.floor((now0-start)/7)+1),now=Math.min(elapsed,total);
    const perWeek=Array.from({length:total},(_,i)=>({week:i+1,count:0,reached:i+1<=now,current:i+1===now}));
    const perDay=Array.from({length:7},(_,i)=>({index:i,count:0}));
    const seen=new Set();
    let done=0;
    for(const s of sessions||[]){
      const d=isoDayNumber(s?.date);if(d==null)continue;
      if(s.session!=null){const id=String(s.session);if(seen.has(id))continue;seen.add(id)}
      const week=Math.floor((d-start)/7)+1;
      if(week<1||week>now)continue;
      perWeek[week-1].count++;perDay[mondayIndex(d)].count++;done++}
    const planNum=+planned;
    return{weeks:perWeek,weekdays:perDay,done,planned:planNum,plannedTotal:planNum*total,now,total,
      weekScale:Math.max(planNum,1,...perWeek.map(w=>w.count)),
      weekdayScale:Math.max(now,1,...perDay.map(d=>d.count))}}

  /** The list's structure: sessions grouped by block, then by week. `blocks` lists
   *  the current block first, then archived ones, each with an ISO start and an
   *  optional end. A session inside a block lands in that block's numbered week;
   *  anything else falls into calendar weeks (Monday first). `done` counts every
   *  session saved that week, so a search narrows the rows but not the tally. */
  function historyWeekGroups({sessions=[],shown=null,blocks=[]}={}){
    const usable=(blocks||[]).filter(b=>b&&isoDayNumber(b.start)!=null&&+b.planned>0);
    const place=date=>{
      const d=isoDayNumber(date);if(d==null)return{block:null,key:"w:?",week:null,monday:null};
      for(const block of usable){
        const start=isoDayNumber(block.start),end=block.end?isoDayNumber(block.end):null;
        if(d>=start&&(end==null||d<=end)){
          const week=Math.floor((d-start)/7)+1;
          return{block,key:`b:${block.key}:${week}`,week,monday:null}}}
      const monday=isoFromDayNumber(d-mondayIndex(d));
      return{block:null,key:`o:${monday}`,week:null,monday}};
    const done=new Map();
    for(const s of sessions||[]){const p=place(s?.date);done.set(p.key,(done.get(p.key)||0)+1)}
    const groups=[];
    let blockGroup=null,weekGroup=null;
    for(const s of shown||sessions||[]){
      const p=place(s?.date),blockKey=p.block?p.block.key:"open";
      if(!blockGroup||blockGroup.key!==blockKey){
        blockGroup={key:blockKey,kind:p.block?p.block.kind:"open",name:p.block?String(p.block.name||""):"",weeks:[]};
        groups.push(blockGroup);weekGroup=null}
      if(!weekGroup||weekGroup.key!==p.key){
        weekGroup={key:p.key,week:p.week,monday:p.monday,done:done.get(p.key)||0,
          planned:p.block?+p.block.planned:0,sessions:[]};
        blockGroup.weeks.push(weekGroup)}
      weekGroup.sessions.push(s)}
    return groups}

  function createHistoryUi(deps){
    const {
      $, $$, t, esc, cloneSnapshot, currentMovementNames, mergeLogChronology,
      compareLogChronology, isWork, liftKey, buildSessionDelta, detectPRs,
      displayName, currentNameForRow, dayLabel, canTakeFocus, parseCalendarDate,
      parseLoadDisplay, parseRepsValue, parseRirValue, clearFieldInvalid,
      toast, formatLongDate, fmtLoad, sum, kfmt, toDisplay, unitLabel,
      metricLabel: metricLabelDep, metricDisplayValue, metricDisplayUnit,
      performedRepsText, performedRepsHtml, performedRepsMarked, partialMarkup, partialsSpoken, partialCount, validHistoryPartials,
      parseHistoryMetricInput,
      weekdayLetters, table, fmt, today, uid, readRevision, commitProposedState,
      readDurableState, settleHistoryAlreadyCommitted, settlePendingJournal, getState,
      renderApp, captureEvent, draftStorage, onDraftRestored,
    } = deps;
    /* What a row's lift reads as on screen: the host may show a library movement's name in the
       lifter's language. Grouping, sorting and searching keep using displayName (the stored name). */
    const shownName=typeof deps.exerciseDisplayName==="function"?deps.exerciseDisplayName:displayName;
    const historyMetricLabel=metric=>typeof metricLabelDep==="function"?metricLabelDep(metric):String(metric?.sourceName||metric?.semantic||"");
    const historyMetricUnit=metric=>typeof metricDisplayUnit==="function"?metricDisplayUnit(metric)
      :metric?.unit==="kg"?unitLabel():metric?.unit==="metres"?"m":metric?.unit==="seconds"?"s":String(metric?.unit||"");
    const historyMetricText=(value,metric)=>typeof metricDisplayValue==="function"
      ?metricDisplayValue(value,metric):String(value??"");
    /** A metric value as the reader sees it: the editor's plain decimal, with the lifter's decimal separator. */
    const historyMetricReadText=(value,metric)=>{
      const text=historyMetricText(value,metric);
      return/^-?\d+\.\d+$/.test(text)&&String(typeof deps.locTag==="function"?deps.locTag():"").toLowerCase().startsWith("pt")?text.replace(".",","):text};
    const isSourceMetricRow=row=>row?.metricType==="source_metrics@1"||Array.isArray(row?.metricIds)||Array.isArray(row?.metricValues);
    function historyMetricRecords(row){
      if(!isSourceMetricRow(row))return null;
      if(!Array.isArray(row?.metricIds)||!Array.isArray(row?.metricDefinitions)||!Array.isArray(row?.metricValues)||
        row.metricIds.length!==row.metricDefinitions.length||row.metricIds.length!==row.metricValues.length)return[];
      const records=row.metricIds.map((id,index)=>{
        const definition=row.metricDefinitions[index],value=row.metricValues[index];
        if(definition?.id!==id||value?.metricId!==id||typeof value.value!=="number"||!Number.isFinite(value.value))return null;
        return{definition,value:value.value,unit:value.unit};
      });
      return records.every(Boolean)?records:[]}
    function historyHasLoadAndReps(row){
      if(!isSourceMetricRow(row))return true;
      const semantics=new Set((historyMetricRecords(row)||[]).map(metric=>metric.definition.semantic));
      return semantics.has("loadKg")&&semantics.has("reps")}
    function historyHasStrengthMetrics(row){
      if(!isSourceMetricRow(row))return true;
      const semantics=new Set((historyMetricRecords(row)||[]).map(metric=>metric.definition.semantic));
      return["loadKg","assistanceKg","loadPerSideKg","persistentLoadPerSideKg","reps","repsPerSide"].some(semantic=>semantics.has(semantic))}
    function historyHasRir(rows){return(rows||[]).some(row=>Number.isFinite(row?.rir)||row?.rirMeasured===true)}
    function historyMetricProjection(row,metricId,value){
      const metric=historyMetricRecords(row)?.find(item=>item.definition.id===metricId)?.definition;
      if(metric?.semantic==="loadKg")row.load=value;
      if(metric?.semantic==="reps")row.reps=value}
    function historyCanEditPartials(row){
      return validHistoryPartials({...row,partialReps:1})}
    function historyMetricCell(row,record){
      const id=record.definition.id,label=historyMetricLabel(record.definition),unit=historyMetricUnit(record.definition),shown=historyMetricReadText(record.value,record.definition);
      const count=record.definition.semantic==="reps"?partialCount(row):0;
      return`<span class="fx-col history-metric" data-history-metric-id="${esc(id)}" data-metric-value="${esc(record.value)}" data-metric-unit="${esc(record.unit||record.definition.unit||"")}" aria-label="${esc(`${label}: ${count?partialsSpoken(shown,count):shown}${unit?` ${unit}`:""}`)}">`+
        // The unit is in the column's heading, so the cell shows only its figure; its accessible name keeps the unit.
        `<span class="history-metric__value">${performedRepsHtml(shown||"–",count)}</span></span>`}
    function historyMetricHeader(records){
      return(records||[]).map(record=>{
        const unit=historyMetricUnit(record.definition),label=historyMetricLabel(record.definition);
        return`<span class="fx-col">${esc(label)}${unit?` (${esc(unit)})`:""}</span>`}).join("")}
    function historyMetricSummary(row){
      const records=historyMetricRecords(row);
      if(records===null)return"";
      return records.map(record=>{
        const label=historyMetricLabel(record.definition),unit=historyMetricUnit(record.definition),shown=historyMetricReadText(record.value,record.definition);
        return`${label}: ${performedRepsMarked(shown,record.definition.semantic==="reps"?partialCount(row):0)}${unit?` ${unit}`:""}`}).join(" · ")}
    /** The date of a set's session as the group head says it: the long weekday date, with the year when it is not this one. */
    function everySetDate(iso){
      const year=String(iso||"").slice(0,4),label=formatLongDate(String(iso||""));
      return year&&year!==String(new Date().getFullYear())?`${label}, ${year}`:label}
    /** Every logged set under its session's head: the exercise across the column, then its set (or warm-up), the
     *  figures as logged (metric-backed sets by their own labelled metrics) and the RIR. */
    function everySetHtml(rows){
      if(!rows.length)return`<div class="empty">${esc(t("stats.table.no_data"))}</div>`;
      const groups=[];
      for(const x of rows){
        const last=groups[groups.length-1];
        if(last&&last.date===x.date&&last.day===x.day)last.rows.push(x);else groups.push({date:x.date,day:x.day,rows:[x]})}
      return`<div class="everyset">${groups.map(g=>{
        const head=`${everySetDate(g.date)} · ${dayLabel(g.day)}`;
        return`<section class="everyset__group" aria-label="${esc(head)}"><h3 class="everyset__head">${esc(head)}</h3><ul class="everyset__list">${g.rows.map(x=>{
          const set=x.warmup?t("history.everyset.warmup",{n:warmupNumber(x)}):t("focus.set_label",{n:x.set});
          // A figure keeps its label's colon, its unit and (a load) its reps on one line: lines break between metrics.
          const figures=(isSourceMetricRow(x)?historyMetricSummary(x):`${fmtLoad(x.load)} ${unitLabel()} × ${performedRepsMarked(x.reps,partialCount(x))}`)
            .replace(/(\d) (?=(kg|lb|m|s)\b)/g,"$1\u00a0").replace(/ × /g,"\u00a0×\u00a0").replace(/: /g,":\u00a0");
          const rir=x.rir==null?"":`${t("stats.table.rir")} ${fmt(x.rir)}`;
          return`<li class="everyset__row"><span class="everyset__ex">${esc(shownName(x))}</span>`+
            `<span class="everyset__vals"><span class="everyset__set">${esc(set)}</span> · ${partialMarkup(figures)}${rir?`<span class="everyset__rir"> · ${esc(rir)}</span>`:""}</span></li>`}).join("")}</ul></section>`}).join("")}</div>`}
    const historyMetricErrorKey=metric=>["reps","repsPerSide"].includes(metric?.semantic)?"validation.reps"
      :["loadKg","assistanceKg","loadPerSideKg","persistentLoadPerSideKg"].includes(metric?.semantic)?"validation.load":"validation.metric";
    const parseHistoryMetric=typeof parseHistoryMetricInput==="function"
      ?(metric,raw)=>parseHistoryMetricInput(metric,raw)
      :(metric)=>({field:"metric",key:historyMetricErrorKey(metric)});
    const state=new Proxy({}, {get(_target,key){return getState()?.[key]}});
    const render=()=>renderApp();
    const emptyHistorySelection=()=>({mode:"calendar",sessionId:null,originalFingerprint:"",
      desiredFingerprint:null,workingCopy:null,removedRowIndices:[],dirty:false,validation:null,
      baselineRows:null,operation:null,operationId:null});
    let historySelection=emptyHistorySelection();
    let histMonth=null,histQuery="",histCalDay=null;
    let renderedTableRows=null;
    /** @type {string | null} */
    let renderedTableHtml=null;
    let lastHistoryDraftSig=null;
    const historyPendingOperations=new Set();
    const historyOutcome=(action,status)=>{try{if(typeof captureEvent==="function")captureEvent("history_session_outcome",{action,status})}catch{}};
    function historyDraftSig(payload){
      return JSON.stringify([payload.sessionId,payload.fingerprint,payload.workingCopy,
        payload.inputEdits,payload.removedRowIndices,payload.addedRowGroups])}
    function clearHistoryDraft(sid=historySelection.sessionId){
      lastHistoryDraftSig=null;
      if(typeof draftStorage?.clear!=="function")return;
      try{draftStorage.clear(sid!=null?String(sid):undefined)}catch{}}
    function persistHistoryDraft(){
      if(typeof draftStorage?.write!=="function"||historySelection.mode!=="editing"||
        !historySelection.sessionId||!Array.isArray(historySelection.workingCopy))return;
      const payload={
        sessionId:String(historySelection.sessionId),
        fingerprint:String(historySelection.originalFingerprint||""),
        workingCopy:cloneSnapshot(historySelection.workingCopy),
        baselineRows:cloneSnapshot(historySelection.baselineRows||historySelection.workingCopy),
        inputEdits:cloneSnapshot(historySelection.inputEdits||{}),
        removedRowIndices:Array.isArray(historySelection.removedRowIndices)?[...historySelection.removedRowIndices]:[],
        addedRowGroups:cloneSnapshot(historySelection.addedRowGroups||{}),
        savedAt:new Date().toISOString(),
      };
      const sig=historyDraftSig(payload);
      if(sig===lastHistoryDraftSig)return;
      try{draftStorage.write(payload);lastHistoryDraftSig=sig}catch{}}
    function readMatchingHistoryDraft(sid,fingerprint,rows,{clearStale=true}={}){
      if(typeof draftStorage?.read!=="function")return null;
      let saved=null;
      try{saved=draftStorage.read(String(sid))}catch{return null}
      if(!saved||typeof saved!=="object")return null;
      if(String(saved.sessionId??"")!==String(sid))return null;
      if(String(saved.fingerprint??"")!==String(fingerprint)){
        if(clearStale)clearHistoryDraft(sid);
        return null}
      if(!Array.isArray(saved.workingCopy)||!saved.workingCopy.length){
        if(clearStale)clearHistoryDraft(sid);
        return null}
      const workingCopy=cloneSnapshot(saved.workingCopy);
      const baselineRows=Array.isArray(saved.baselineRows)&&saved.baselineRows.length>=rows.length
        ?cloneSnapshot(saved.baselineRows):cloneSnapshot(rows);
      while(baselineRows.length<workingCopy.length)baselineRows.push(cloneSnapshot(workingCopy[baselineRows.length]));
      const inputEdits=saved.inputEdits&&typeof saved.inputEdits==="object"&&!Array.isArray(saved.inputEdits)
        ?cloneSnapshot(saved.inputEdits):{};
      const removedRowIndices=Array.isArray(saved.removedRowIndices)
        ?[...new Set(saved.removedRowIndices.map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<workingCopy.length))].sort((a,b)=>a-b):[];
      const addedRowGroups=saved.addedRowGroups&&typeof saved.addedRowGroups==="object"&&!Array.isArray(saved.addedRowGroups)
        ?cloneSnapshot(saved.addedRowGroups):{};
      const unchanged=historySessionFingerprint(workingCopy)===fingerprint&&!removedRowIndices.length&&
        !Object.keys(inputEdits).length&&workingCopy.length===rows.length;
      if(unchanged){if(clearStale)clearHistoryDraft(sid);return null}
      return{workingCopy,baselineRows,inputEdits,removedRowIndices,addedRowGroups,savedAt:saved.savedAt??null}}
const historyDiagnostics={enabled:false,builds:0,sourceRowVisits:0,last:null,onBuilt:null,
  reset(){this.enabled=true;this.builds=0;this.sourceRowVisits=0;this.last=null;this.onBuilt=null},
  disable(){this.enabled=false;this.last=null;this.onBuilt=null}};
const historyIndexCache=new WeakMap();
function buildHistoryIndex(log){
  const source=log||[];
  // Read the program's current movement names once per build; this is the only
  // thing in the index that depends on the program, and it is why historyIndexFor
  // still invalidates its cache when the program identity changes.
  const currentNames=currentMovementNames();
  const rows=[];
  const n=source.length;
  for(let i=0;i<n;i++){const raw=source[i];rows.push(raw&&typeof raw==="object"?raw:{})}
  const sessionMap=new Map();
  for(const row of rows){
    const sid=row&&row.session!=null?String(row.session):"";
    if(!sessionMap.has(sid))sessionMap.set(sid,{session:row.session,date:row.date,day:row.day,created:row.created,rows:[]});
    const session=mergeLogChronology(sessionMap.get(sid),row);
    session.rows.push(row)}
  for(const sess of sessionMap.values()){
    sess.rows.sort((a,b)=>String(displayName(a)).localeCompare(String(displayName(b)))||bySetThenOrdinal(a,b))}
  const sessions=[...sessionMap.values()].sort((a,b)=>compareLogChronology(b,a));
  const liftChrono=new Map();
  for(const row of rows){
    const reading=typeof deps.readLogRow==="function"?deps.readLogRow(row):row;
    if(!isWork(row)||!(+reading.load>0)||!(+reading.reps>0)||reading.strengthComparable===false)continue;
    const k=liftKey(row);
    if(!liftChrono.has(k))liftChrono.set(k,new Map());
    const sm=liftChrono.get(k);
    if(!sm.has(row.session))sm.set(row.session,{session:row.session,date:row.date,created:row.created,rows:[]});
    const session=mergeLogChronology(sm.get(row.session),row);
    session.rows.push(row)}
  const liftPred=new Map();
  for(const[k,sm]of liftChrono){
    const ordered=[...sm.values()].sort(compareLogChronology);
    for(let i=0;i<ordered.length;i++){
      const cur=ordered[i],pred=i>0?ordered[i-1].rows:[];
      liftPred.set(`${cur.session}|${k}`,pred)}}
  for(const sess of sessions){
    const byLift=new Map();
    for(const r of sess.rows){
      const reading=typeof deps.readLogRow==="function"?deps.readLogRow(r):r;
      if(!isWork(r)||!(+reading.load>0)||!(+reading.reps>0)||reading.strengthComparable===false)continue;
      const k=liftKey(r);if(!byLift.has(k))byLift.set(k,[]);byLift.get(k).push(r)}
    const counts={improved:0,flat:0,regressed:0,new:0};
    for(const[k,liftRows]of byLift){
      const pred=liftPred.get(`${sess.session}|${k}`)||[];
      if(!pred.length){counts.new++;continue}
    const previous=pred.map(row=>typeof deps.readLogRow==="function"?deps.readLogRow(row):row);
    const current=liftRows.map(row=>typeof deps.readLogRow==="function"?deps.readLogRow(row):row);
    const convention=reading=>reading.strengthConvention??"load";
    const comparable=[...previous,...current].every(row=>row.strengthComparable!==false&&convention(row)===convention(current[0]||previous[0]));
    if(!comparable)continue;
    const d=buildSessionDelta(previous,current);if(d.status in counts)counts[d.status]++}
    sess.delta=counts;
    const names=new Set(sess.rows.map(r=>String(displayName(r)||"")));
    // Aliases are additive: the performed label always stays searchable, and
    // the current program name only widens what finds the session.
    const aliases=new Set();
    for(const r of sess.rows){const alias=currentNameForRow(r,currentNames);if(alias&&!names.has(alias))aliases.add(alias)}
    sess.searchText=`${String(sess.day||"")} ${dayLabel(sess.day)} ${[...names,...aliases].join(" ")}`.toLowerCase()}
  const prEvents=detectPRs(rows);
  const prDates=new Set(prEvents.map(ev=>String(ev.date)));
  const months=new Map();
  for(const row of rows){
    const date=String(row.date||""),ym=date.slice(0,7);
    if(!/^\d{4}-\d{2}$/.test(ym))continue;
    if(!months.has(ym))months.set(ym,{sessions:new Set(),sets:0,byDay:new Map()});
    const bucket=months.get(ym);bucket.sessions.add(row.session);if(row.origin!=="suggested-warmup")bucket.sets++;
    const dayNum=+date.slice(8,10);
    if(!bucket.byDay.has(dayNum))bucket.byDay.set(dayNum,{sets:0,pr:false,sessions:[]});
    if(row.origin!=="suggested-warmup")bucket.byDay.get(dayNum).sets++;
    if(prDates.has(date))bucket.byDay.get(dayNum).pr=true}
  for(const sess of sessions){
    const date=String(sess.date||""),ym=date.slice(0,7);
    if(!/^\d{4}-\d{2}$/.test(ym))continue;
    const dayNum=+date.slice(8,10),entry=months.get(ym)?.byDay?.get(dayNum);
    if(entry)entry.sessions.push(sess)}
  const tableRows=[...rows].sort((a,b)=>compareLogChronology(b,a)||displayName(a).localeCompare(displayName(b))||bySetThenOrdinal(a,b));
  const index={rows,sessions,months,prEvents,tableRows,liftPred};
  if(historyDiagnostics.enabled){
    historyDiagnostics.builds++;historyDiagnostics.sourceRowVisits+=rows.length;historyDiagnostics.last=index;
    if(typeof historyDiagnostics.onBuilt==="function")historyDiagnostics.onBuilt(index)}
  return index}
function historyIndexFor(log){
  const source=log||[];
  if(source&&typeof source==="object"){
    const cached=historyIndexCache.get(source);
    if(cached?.program===state.program)return cached.index;
    const index=buildHistoryIndex(source);
    historyIndexCache.set(source,{program:state.program,index});
    return index}
  return buildHistoryIndex(source)}
function searchHistoryIndex(index,query){
  const q=String(query||"").trim().toLowerCase(),sessions=index?.sessions||[];
  if(!q)return sessions.slice();
  // The stored name stays searchable; the name the lifter reads on screen widens it (RF-10).
  return sessions.filter(s=>String(s.searchText||"").includes(q)||
    (s.rows||[]).some(r=>String(shownName(r)||"").toLowerCase().includes(q)))}
function renderHistoryWithSource(source){renderHistory(source)}
function isHistorySearchOpen(){return!$("#historySearchWrap")?.classList.contains("hidden")}
function setHistorySearchOpen(open){
  if(!open&&histQuery.trim())return;
  $("#historySearchWrap")?.classList.toggle("hidden",!open);
  $("#historySearchBtn")?.setAttribute("aria-expanded",open?"true":"false");
  if(open)$("#historySearch")?.focus()}
function clearHistorySearch(){
  histQuery="";
  const inp=$("#historySearch");if(inp)inp.value="";
  renderHistory(state.log,{searchChanged:true});
  setHistorySearchOpen(false)}
function syncHistorySearchChrome(){
  const open=isHistorySearchOpen()||!!histQuery.trim();
  if(histQuery.trim())$("#historySearchWrap")?.classList.remove("hidden");
  $("#historySearchBtn")?.setAttribute("aria-expanded",open?"true":"false");
  const inp=$("#historySearch");if(inp&&inp.value!==histQuery)inp.value=histQuery}
function historySessionRows(source,sid){
  return(source||[]).filter(row=>String(row?.session??"")===String(sid))
    .sort((a,b)=>String(displayName(a)).localeCompare(String(displayName(b)))||bySetThenOrdinal(a,b))}
function historySessionFingerprint(rows){
  // Canonicalize each complete row before sorting the encoded rows. Sorting the
  // row strings, rather than de-duplicating objects, keeps duplicate sets in
  // the identity and makes the fingerprint independent of display order.
  return JSON.stringify((Array.isArray(rows)?rows:[])
    .map(row=>JSON.stringify(canonicalize(row))).sort())}
function historySelectionFor(sid,mode="reading",source=state.log){
  const rows=historySessionRows(source,sid);if(!rows.length)return null;
  return{mode,sessionId:String(sid),originalFingerprint:historySessionFingerprint(rows),
    desiredFingerprint:null,workingCopy:mode==="editing"?cloneSnapshot(rows):null,
    baselineRows:mode==="editing"?cloneSnapshot(rows):null,
    removedRowIndices:[],dirty:false,validation:null,operation:null,operationId:null}}
function historyInputEdit(selection,input){
  const key=String(input?.dataset?.ek||""),edits=selection?.inputEdits;
  return edits&&Object.hasOwn(edits,key)?edits[key]:null}
function historySelectedRecord(source=state.log){
  const sid=historySelection.sessionId;if(!sid)return null;
  return historyIndexFor(source).sessions.find(item=>String(item.session)===String(sid))||null}
function historySetSelection(next){historySelection=next||emptyHistorySelection()}
function historyOperationCurrent(operationId,sid,operation){
  return typeof operationId==="string"&&operationId.length>0&&historySelection.operationId===operationId&&
    String(historySelection.sessionId)===String(sid)&&historySelection.operation===operation}
function historyFocus(node){
  if(!node||!canTakeFocus(node))return false;
  try{node.focus({preventScroll:true})}catch{try{node.focus()}catch{return false}}
  return true}
function historyEditAction(sid){
  return $$("#history [data-history-edit]").find(button=>String(button.dataset.historyEdit)===String(sid))||null}
function historyCalendarAction(sid){
  return $$("#sessions .session__open").find(button=>String(button.closest("[data-sess]")?.dataset.sess)===String(sid))||null}
function historyFocusRead(sid){
  const edit=historyEditAction(sid);
  if(historyFocus(edit))return true;
  const calendar=historyCalendarAction(sid);
  if(historyFocus(calendar))return true;
  return historyFocus($("#historyRecentLabel"))}
function historyFocusFailure(mode){
  return historyFocus($('[data-history-operation="'+CSS.escape(mode)+'"] h3'))}
function historyFocusEditing(){
  return historyFocus($("[data-history-editing-heading]"))}
// ---- The discard question (Plan 064 R3j2) ----
// Leaving an edit with unsaved changes asks in a sheet, not the native confirm:
// "Keep editing" is the first and default choice, and Escape, the scrim and a
// downward swipe all mean it. The page behind the sheet is inert while it is open.
let historyDiscardAsk=null;
function historyDiscardParts(){
  let sheet=$("#historyDiscardSheet"),scrim=$("#historyDiscardScrim");
  if(sheet&&scrim)return{sheet,scrim};
  scrim=document.createElement("div");scrim.id="historyDiscardScrim";scrim.className="sheet-scrim hidden";
  sheet=document.createElement("div");sheet.id="historyDiscardSheet";sheet.className="sheet sheet--discard hidden";
  sheet.setAttribute("role","dialog");sheet.setAttribute("aria-modal","true");sheet.setAttribute("aria-labelledby","historyDiscardTitle");sheet.hidden=true;
  sheet.innerHTML='<div class="sheetband"><span class="sheetband__handle" aria-hidden="true"></span><h2 class="sheetband__title" id="historyDiscardTitle"></h2></div>'+
    '<div class="sheetfoot"><button type="button" id="historyDiscardKeep"></button><button type="button" id="historyDiscardDrop"></button></div>';
  document.body.append(scrim,sheet);
  return{sheet,scrim}}
/** Resolves true to discard, false to keep editing. One question at a time. */
function historyConfirmDiscard(){
  if(historyDiscardAsk)return historyDiscardAsk;
  if(typeof deps.openModal!=="function"||typeof deps.closeModal!=="function")return Promise.resolve(false);
  const {sheet,scrim}=historyDiscardParts();
  $("#historyDiscardTitle").textContent=t("history.confirm.discard_changes");
  const keep=$("#historyDiscardKeep"),drop=$("#historyDiscardDrop");
  keep.textContent=t("history.edit.keep_editing");drop.textContent=t("history.edit.discard_changes");
  historyDiscardAsk=new Promise(resolve=>{
    let settled=false;
    const finish=async discard=>{
      if(settled)return;settled=true;
      await deps.closeModal(sheet);
      historyDiscardAsk=null;resolve(discard)};
    keep.onclick=()=>finish(false);drop.onclick=()=>finish(true);scrim.onclick=()=>finish(false);
    const reduced=typeof deps.reducedMotion==="function"&&deps.reducedMotion();
    document.body.classList.add("is-sheet-open");
    const opened=deps.openModal(sheet,{onEscape:()=>finish(false),scrim,returnFocus:document.activeElement,initialFocus:keep,delayHide:reduced?0:280});
    if(opened===false){document.body.classList.remove("is-sheet-open");settled=true;historyDiscardAsk=null;resolve(false);return}
    requestAnimationFrame(()=>{sheet.classList.add("is-open");scrim.classList.add("is-open")})});
  return historyDiscardAsk}
/** True when the lifter agreed to drop the unsaved changes of this session. */
async function historyDiscardAgreed(sid){
  const agreed=await historyConfirmDiscard();
  return agreed&&String(historySelection.sessionId)===String(sid)}
async function historyBackToCalendar(){
  const sid=historySelection.sessionId;
  const wasEditing=historySelection.mode==="editing";
  if(historySelection.dirty&&!await historyDiscardAgreed(sid))return false;
  if(wasEditing)clearHistoryDraft(sid);
  historySetSelection(emptyHistorySelection());
  renderHistory();
  historyFocus(historyCalendarAction(sid)||$("#historyRecentLabel"));historyOutcome("cancel","success");
  return true}
function historyStartReading(sid){
  const next=historySelectionFor(sid);if(!next)return false;
  histQuery="";historySetSelection(next);renderHistory();
  historyFocus($("[data-history-selection-heading]"));historyOutcome("read","success");return true}
function historyStartEditing(){
  const sid=historySelection.sessionId,rows=historySessionRows(state.log,sid);if(!rows.length)return false;
  const fingerprint=historySelection.originalFingerprint||historySessionFingerprint(rows);
  const restored=readMatchingHistoryDraft(String(sid),fingerprint,rows);
  const nextSelection=restored
    ?{mode:"editing",sessionId:String(sid),originalFingerprint:fingerprint,
      desiredFingerprint:null,workingCopy:restored.workingCopy,baselineRows:restored.baselineRows,
      inputEdits:restored.inputEdits,removedRowIndices:restored.removedRowIndices,
      addedRowGroups:restored.addedRowGroups,dirty:true,draftRestored:true,validation:null,
      operation:null,operationId:null}
    :{mode:"editing",sessionId:String(sid),originalFingerprint:fingerprint,
      desiredFingerprint:null,workingCopy:cloneSnapshot(rows),baselineRows:cloneSnapshot(rows),
      inputEdits:{},removedRowIndices:[],dirty:false,validation:null,
      operation:null,operationId:null};
  historySetSelection(nextSelection);
  if(restored){
    lastHistoryDraftSig=historyDraftSig({sessionId:String(sid),fingerprint,
      workingCopy:restored.workingCopy,inputEdits:restored.inputEdits,
      removedRowIndices:restored.removedRowIndices,addedRowGroups:restored.addedRowGroups});
    try{if(typeof onDraftRestored==="function")onDraftRestored({sessionId:String(sid),fingerprint,savedAt:restored.savedAt})}catch{}}
  else lastHistoryDraftSig=null;
  renderHistory();
  // The editor is a new page: it opens at its top, whatever the read page was scrolled to, so the heading focus lands in view (R7 J-06).
  try{root.scrollTo?.(0,0)}catch{}
  historyFocusEditing();return true}
function historySessionFromWorkingCopy(card){
  const selection=historySelection,source=selection.workingCopy||historySessionRows(state.log,selection.sessionId),out=[];
  const dateEl=card?.querySelector('[data-ed="date"]'),dateP=parseCalendarDate(dateEl?.value);
  if(dateP.field)return{error:{field:dateEl,key:dateP.key},dateP};
  const removed=new Set((selection.removedRowIndices||[]).map(Number));
  for(const rowEl of card.querySelectorAll(".edrow[data-edidx]")){
    const i=Number(rowEl.dataset.edidx);if(removed.has(i))continue;
    const src=source[i],baseline=selection.baselineRows?.[i]||src;if(!src||!baseline)continue;
    const next=cloneSnapshot(baseline),rirEl=rowEl.querySelector('[data-ek^="rir|"]');
    if(isSourceMetricRow(baseline)){
      const records=historyMetricRecords(baseline)||[],inputs=[...rowEl.querySelectorAll('[data-ek^="metric|"]')];
      if(!records.length)return{error:{field:rowEl,key:"validation.metric"},dateP};
      if(inputs.length!==records.length)return{error:{field:inputs[0]||rowEl,key:"validation.metric"},dateP};
      for(let metricIndex=0;metricIndex<records.length;metricIndex++){
        const record=records[metricIndex],input=inputs[metricIndex],parts=String(input.dataset.ek||"").split("|");
        if(parts[0]!=="metric"||parts[2]!==record.definition.id)return{error:{field:input,key:"validation.metric"},dateP};
        const edit=historyInputEdit(selection,input);
        if(!edit)continue;
        if(edit.valid!==true||typeof edit.value!=="number"||!Number.isFinite(edit.value))return{error:{field:input,key:edit.key||historyMetricErrorKey(record.definition)},dateP};
        const valueRecord=next.metricValues?.[metricIndex];
        if(!valueRecord||valueRecord.metricId!==record.definition.id)return{error:{field:input,key:"validation.metric"},dateP};
        valueRecord.value=edit.value;historyMetricProjection(next,record.definition.id,edit.value)}
      if(rirEl){
        const edit=historyInputEdit(selection,rirEl);
        if(edit){
          if(edit.valid!==true)return{error:{field:rirEl,key:edit.key||"validation.rir"},dateP};
          next.rir=edit.value;
          // A corrected RIR is the lifter's own number (Plan 077, OD-1); a cleared one is unknown again.
          if(edit.value==null){delete next.rirMeasured;delete next.effortSource}else{next.rirMeasured=true;next.effortSource="rir"}}}
    }else{
      const loadEl=rowEl.querySelector('[data-ek^="load|"]'),repsEl=rowEl.querySelector('[data-ek^="reps|"]');
      const loadEdit=historyInputEdit(selection,loadEl),repsEdit=historyInputEdit(selection,repsEl),rirEdit=historyInputEdit(selection,rirEl);
      if(loadEdit){if(loadEdit.valid!==true)return{error:{field:loadEl,key:loadEdit.key||"validation.load"},dateP};next.load=loadEdit.value}
      if(repsEdit){if(repsEdit.valid!==true)return{error:{field:repsEl,key:repsEdit.key||"validation.reps"},dateP};next.reps=repsEdit.value}
      if(rirEdit){if(rirEdit.valid!==true)return{error:{field:rirEl,key:rirEdit.key||"validation.rir"},dateP};next.rir=rirEdit.value;next.rirMeasured=true;next.effortSource="rir"}}
    // A max set's guess holds while the set stays a 0-RIR set at its load; a new load or other reps left make it a
    // normal set (Plan 077, OD-17). A corrected rep count keeps it: the lifter is fixing what they did.
    if(next.calibration&&(next.load!==baseline.load||next.rir!==0))delete next.calibration;
    const partialEl=rowEl.querySelector('[data-ek^="partialReps|"]'),partialEdit=historyInputEdit(selection,partialEl);
    if(partialEdit&&!partialEl.closest("[hidden]")){
      if(partialEdit.valid!==true)return{error:{field:partialEl,key:partialEdit.key||"validation.partials"},dateP};
      if(partialEdit.value>0){
        // A count entered here is the lifter's own statement that the set ended at 0 reps left.
        if(next.rir===0){next.rirMeasured=true;next.effortSource="rir"}
        if(!validHistoryPartials({...next,partialReps:partialEdit.value}))return{error:{field:partialEl,key:"validation.partials_unavailable"},dateP};
        next.partialReps=partialEdit.value}
      else delete next.partialReps}
    if(!validHistoryPartials(next))delete next.partialReps;
    // A suggested warm-up carries no effort: whatever the row says, it saves as it was projected (Plan 085).
    if(next.origin==="suggested-warmup"){next.rir=null;delete next.rirMeasured;delete next.effortSource;delete next.partialReps}
    next.date=dateP.value;out.push(next)}
  return{rows:out,dateP}
}
// An invalid value keeps its reason on the page (Plan 064 R3j2): the field takes the
// error boundary and the reason sits under its row until the value is fixed or the row
// is removed. It is announced once as an alert; a toast would fade before it was read.
const HISTORY_ERROR_ID="histedit-error";
function historyClearErrors(card){
  clearFieldInvalid(card);
  card.querySelectorAll("[data-histedit-error]").forEach(note=>note.remove());
  card.querySelectorAll('[aria-describedby="'+HISTORY_ERROR_ID+'"]').forEach(el=>el.removeAttribute("aria-describedby"))}
function historyMarkValidation(card,error){
  historyClearErrors(card);
  const field=error?.field;
  if(field){
    field.setAttribute("aria-invalid","true");
    if(error.key){
      const host=field.closest(".edrow")||field.closest(".histedit__date")||field,
        note=document.createElement("p");
      note.className="histedit__error";note.id=HISTORY_ERROR_ID;note.setAttribute("role","alert");
      note.setAttribute("data-histedit-error","");note.textContent=t(error.key);
      host.after(note);field.setAttribute("aria-describedby",HISTORY_ERROR_ID)}
    try{field.focus()}catch{}}
  return false}
function historyApplyWorkingInput(event){
  const target=event.target,card=target.closest(".session--edit");if(!card||historySelection.mode!=="editing")return;
  // The reason under a field goes when that field holds a usable value again.
  const fixed=()=>{if(target.getAttribute("aria-invalid")==="true")historyClearErrors(card)};
  const row=target.closest(".edrow[data-edidx]");if(row){const i=Number(row.dataset.edidx),key=String(target.dataset.ek||"").split("|")[0];
    const parts=String(target.dataset.ek||"").split("|"),src=historySelection.workingCopy?.[i];
    const metric=key==="metric"?historyMetricRecords(src)?.find(record=>record.definition.id===parts[2]):null;
    const parsed=key==="load"?parseLoadDisplay(target.value):key==="reps"?parseRepsValue(target.value)
      :key==="rir"?(isSourceMetricRow(src)&&String(target.value??"").trim()===""?{value:null}:parseRirValue(target.value))
      :key==="partialReps"?/^[0-5]?$/.test(target.value.trim())?{value:Number(target.value.trim())}:{field:target,key:"validation.partials"}
      :metric?parseHistoryMetric(metric.definition,target.value):null;
    if(key&&parsed){
      const editKey=String(target.dataset.ek||"");
      historySelection.inputEdits||={};
      const baselineLoad=historySelection.baselineRows?.[i]?.load;
      const origLoadParsed=key==="load"&&baselineLoad!=null?parseLoadDisplay(fmtLoadPlain(baselineLoad)):null;
      if(key==="load"&&origLoadParsed&&!parsed.field&&!origLoadParsed.field&&parsed.value===origLoadParsed.value){
        delete historySelection.inputEdits[editKey];
        if(historySelection.workingCopy?.[i])historySelection.workingCopy[i].load=baselineLoad;
        fixed();
      }else{
        historySelection.inputEdits[editKey]=parsed.field
          ?{valid:false,key:parsed.key,raw:String(target.value)}
          :{valid:true,value:parsed.value,raw:String(target.value)};
      }
    }
    if(parsed&&!parsed.field)fixed();
    if(historySelection.workingCopy?.[i]&&key&&parsed&&!parsed.field){
      if(key==="load"&&!Object.hasOwn(historySelection.inputEdits||{},String(target.dataset.ek||""))){
        // Restored to the untouched canonical load above; do not overwrite with rounded display kg.
      }else if(key==="metric"&&metric){
        const valueRecord=historySelection.workingCopy[i].metricValues?.find(value=>value.metricId===parts[2]);
        if(valueRecord&&typeof parsed.value==="number"&&Number.isFinite(parsed.value)){
          valueRecord.value=parsed.value;historyMetricProjection(historySelection.workingCopy[i],parts[2],parsed.value)}}
      else if(key==="rir"){
        historySelection.workingCopy[i].rir=parsed.value;
        if(parsed.value==null){delete historySelection.workingCopy[i].rirMeasured;delete historySelection.workingCopy[i].effortSource}
        else{historySelection.workingCopy[i].rirMeasured=true;historySelection.workingCopy[i].effortSource="rir"}
        const partials=row.querySelector(".history-partials-edit");
        if(partials){
          partials.hidden=parsed.value!==0;
          // A hidden field drops its error but keeps its pending entry in step with the visible box: Save ignores
          // it while hidden and validates it again once reps left returns to 0.
          const partialInput=partials.querySelector("input");
          if(partials.hidden&&partialInput?.getAttribute("aria-invalid")==="true")historyClearErrors(card)}}
      else historySelection.workingCopy[i][key]=parsed.value;
      // A valid RIR entry is the user's explicit correction, so it is measured evidence.
    }}
  if(target.matches('[data-ed="date"]')){
    const parsed=parseCalendarDate(target.value);
    if(!parsed.field){fixed();for(const row of historySelection.workingCopy||[])row.date=parsed.value}}
  historySelection.dirty=true;
  persistHistoryDraft()}
function historyResultMessage(result,successKey,operation,operationId){
  const action=operation==="edit"?"edit_save":"delete";
  if(result?.committed===true&&result?.settled===true){historyOutcome(action,"success");return"committed"}
  if(result?.conflict||result?.stale||result?.staleRevision||result?.duplicate){historySelection={...historySelection,mode:"conflict",operation,operationId};historyOutcome(action,"conflict");return"conflict"}
  historySelection={...historySelection,mode:"failure",operation,operationId};historyOutcome(action,"failure");return"failure"}
function adoptHistoryDurableHead(head){if(head)deps.adoptHistoryDurableHead(head)}
async function historyReloadLatest(){
  const sid=historySelection.sessionId,startedMode=historySelection.mode,
    startedOperation=historySelection.operation,startedOperationId=historySelection.operationId,
    refreshed=await readDurableState();
  if(String(historySelection.sessionId)!==String(sid)||historySelection.mode!==startedMode||
    historySelection.operation!==startedOperation||historySelection.operationId!==startedOperationId)return null;
  // The durable owner returns its last trusted head when replicas disagree or
  // a recovery journal is still pending. That head is not a reload result: do
  // not let a UI refresh turn an unresolved storage state into a silent stale
  // selection.
  if(refreshed?.ok!==true||refreshed.pendingJournal===true)return null;
  if(refreshed?.head)adoptHistoryDurableHead(refreshed.head);
  clearHistoryDraft(sid);
  const next=historySelectionFor(sid);
  if(next)historySetSelection(next);else historySetSelection(emptyHistorySelection());
  render();
  if(next)historyFocusRead(sid);else historyFocus($("#historyRecentLabel"));
  return next}
async function historyFinishResult(result,successKey,operation,operationId,proposed=null){
  const sid=historySelection.sessionId;
  if(!historyOperationCurrent(operationId,sid,operation))return false;
  let settledResult=result;
  if(result?.alreadyCommitted){
    const desired=historySelection.desiredFingerprint;
    const settled=await settleHistoryAlreadyCommitted({
      pendingJournalId:result.pendingJournalId,
      verify:head=>{
        const rows=historySessionRows(head?.log,sid);
        const ok=operation==="delete"
          ? rows.length===0
          : typeof desired==="string"&&historySessionFingerprint(rows)===desired;
        return{ok,code:"history_settlement_mismatch"}}
    });
    settledResult=settled;
    if(!historyOperationCurrent(operationId,sid,operation))return false;
    if(settled?.committed===true&&settled?.settled===true&&settled.head)
      adoptHistoryDurableHead(settled.head);
  }
  const status=historyResultMessage(settledResult,successKey,operation,operationId);
  if(status==="committed"){
    clearHistoryDraft(sid);
    const next=historySelectionFor(sid);
    historySetSelection(next||emptyHistorySelection());
    render();historyFocusRead(sid);toast(t(successKey));return true}
  if(proposed)historySelection.workingCopy=cloneSnapshot(proposed);
  render();historyFocusFailure(status);return false}
// A write can wait behind another tab's storage lock. Cancel or Back during
// that wait retires its operation, so the lock-held preflight refuses it.
function historyCancelledCommit(head){
  return{reject:true,result:{ok:false,committed:false,settled:true,cancelled:true,code:"history_cancelled",
    revision:readRevision(head),localOk:false,idbOk:false}}}
/** A corrected session keeps the warm-up learning its rows still support; one whose selectors no longer resolve goes in the
 *  same commit as the correction (Plan 085). */
function pruneSessionWarmups(snapshot,sid){
  const map=snapshot.warmupObservations,key=String(sid);
  if(!map||!Object.prototype.hasOwnProperty.call(map,key))return;
  const kept=deps.pruneWarmupObservations({[key]:map[key]},snapshot.log);
  const rest={...map};delete rest[key];
  if(kept)rest[key]=kept[key];
  if(Object.keys(rest).length)snapshot.warmupObservations=rest;else delete snapshot.warmupObservations}
function historyEditCommit(sid,proposed,original,operationId){
  const desired=historySessionFingerprint(proposed),proposal=cloneSnapshot(deps.getState());
  proposal.log=proposal.log.filter(row=>String(row?.session??"")!==String(sid)).concat(cloneSnapshot(proposed));
  pruneSessionWarmups(proposal,sid);
  const preflight=({head})=>{
    if(!historyOperationCurrent(operationId,sid,"edit"))return historyCancelledCommit(head);
    const current=historySessionRows(head.log,sid),fingerprint=historySessionFingerprint(current);
    if(fingerprint===desired)return{reject:true,result:{ok:true,committed:true,alreadyCommitted:true,
      revision:readRevision(head),localOk:true,idbOk:true,kind:"committed"}};
    if(!current.length || fingerprint!==original)return{reject:true,result:{ok:false,committed:false,conflict:true,stale:true,
      code:"history_stale",revision:readRevision(head),localOk:false,idbOk:false}};
    const next=cloneSnapshot(head);
    next.log=next.log.filter(row=>String(row?.session??"")!==String(sid)).concat(cloneSnapshot(proposed));
    pruneSessionWarmups(next,sid);
    return{proposal:next}};
  return commitProposedState(proposal,{preflight})}
async function historyRetryEdit(){
  const sid=historySelection.sessionId,original=historySelection.originalFingerprint;
  const proposed=cloneSnapshot(historySelection.workingCopy||[]);
  const desired=historySelection.desiredFingerprint||historySessionFingerprint(proposed);
  if(!sid||!original||!proposed.length){historyOutcome("edit_save","failure");return false};
  const operationId=uid();
  historySelection={...historySelection,mode:"failure",operation:"edit",operationId,
    desiredFingerprint:desired,workingCopy:proposed,dirty:true};
  const refreshed=await readDurableState();
  if(!historyOperationCurrent(operationId,sid,"edit"))return false;
  if(refreshed?.ok!==true){
    historySelection={...historySelection,mode:"conflict",operation:"edit",operationId};
    render();historyFocusFailure("conflict");return false}
  if(refreshed?.head)adoptHistoryDurableHead(refreshed.head);
  const current=historySessionRows(state.log,sid),fingerprint=historySessionFingerprint(current);
  if(!current.length || (fingerprint!==original && fingerprint!==desired)){
    historySelection={...historySelection,mode:"conflict",desiredFingerprint:desired,
      workingCopy:proposed,dirty:true,operation:"edit",operationId};
    render();historyFocusFailure("conflict");return false}
  if(refreshed?.pendingJournal){
    const settled=await settlePendingJournal();
    if(!historyOperationCurrent(operationId,sid,"edit"))return false;
    if(!(settled?.committed===true&&settled?.settled===true)){
      return await historyFinishResult(settled,"toast.session_updated","edit",operationId)}
    const refreshedAfterSettlement=await readDurableState();
    if(!historyOperationCurrent(operationId,sid,"edit"))return false;
    if(refreshedAfterSettlement?.ok!==true){
      historySelection={...historySelection,mode:"conflict",operation:"edit",operationId};
      render();historyFocusFailure("conflict");return false}
    if(refreshedAfterSettlement?.head)adoptHistoryDurableHead(refreshedAfterSettlement.head);
    const settledRows=historySessionRows(state.log,sid);
    if(historySessionFingerprint(settledRows)===desired){
      return await historyFinishResult(settled,"toast.session_updated","edit",operationId)}
  }
  // Retry remains a durable-owner operation even when the visible replica
  // already contains the desired rows. The normalized owner result is the
  // only authority for whether the preserved WAL has actually settled.
  const result=await historyEditCommit(sid,proposed,original,operationId);
  await historyFinishResult(result,"toast.session_updated","edit",operationId);
  return result?.committed===true&&result?.settled===true}
async function historyBeginDelete(sid){
  const rows=historySessionRows(state.log,sid);if(!rows.length)return false;
  if(historySelection.mode==="editing"){
    const editing=historySelection.sessionId;
    if(historySelection.dirty&&!await historyDiscardAgreed(editing))return false;
    clearHistoryDraft(editing)}
  const selected=String(historySelection.sessionId)===String(sid)&&typeof historySelection.originalFingerprint==="string"&&historySelection.originalFingerprint;
  historySetSelection({mode:"deleting",sessionId:String(sid),originalFingerprint:selected||historySessionFingerprint(rows),
    desiredFingerprint:null,workingCopy:null,removedRowIndices:[],dirty:false,validation:null,
    operation:"delete",operationId:uid()});
  renderHistory();
  try{root.scrollTo?.(0,0)}catch{}
  historyFocus($("[data-history-delete-status]"));return true}
/** Session-owned facts and duration leave with the deleted session. */
function withoutSessionTiming(snapshot,sid){
  for(const key of ["sessionTiming","sessionEvents","warmupObservations"]){
    if(!snapshot[key]||!Object.prototype.hasOwnProperty.call(snapshot[key],String(sid)))continue;
    const{[String(sid)]:_removed,...rest}=snapshot[key];
    if(Object.keys(rest).length)snapshot[key]=rest;else delete snapshot[key]}}
async function deleteSession(sid,{originalFingerprint=null,operationId=null}={}){
  const original=typeof originalFingerprint==="string"?originalFingerprint:"";
  const ownOperation=operationId||historySelection.operationId;
  return withHistoryBusyButton(ownOperation,"[data-history-delete-confirm]",async()=>{
    if(!original){
      const result={ok:false,committed:false,settled:true,failed:true,code:"history_missing_fingerprint",revision:readRevision(state),localOk:false,idbOk:false};
      await historyFinishResult(result,"toast.session_deleted","delete",ownOperation);
      return result}
    const proposal=cloneSnapshot(getState());
    proposal.log=proposal.log.filter(row=>String(row?.session??"")!==String(sid));
    withoutSessionTiming(proposal,sid);
    const preflight=({head})=>{
      if(!historyOperationCurrent(ownOperation,sid,"delete"))return historyCancelledCommit(head);
      const current=historySessionRows(head.log,sid),fingerprint=historySessionFingerprint(current);
      if(!current.length)return{reject:true,result:{ok:true,committed:true,alreadyCommitted:true,
        revision:readRevision(head),localOk:true,idbOk:true,kind:"committed"}};
      if(fingerprint!==original)return{reject:true,result:{ok:false,committed:false,conflict:true,stale:true,
        code:"history_stale",revision:readRevision(head),localOk:false,idbOk:false}};
      const next=cloneSnapshot(head);
      next.log=next.log.filter(row=>String(row?.session??"")!==String(sid));
      withoutSessionTiming(next,sid);
      return{proposal:next};
    };
    const result=await commitProposedState(proposal,{preflight});
    await historyFinishResult(result,"toast.session_deleted","delete",ownOperation);
    return result})}
// ---- The session as a page (Plan 064 R3j) ----
// Read mode: totals, then one group per lift with its outcome, the previous
// exposure and the numbered sets. Outcomes come from the same comparison the
// summary and Progress read; nothing here derives a second one.
function historyWeekOf(date){
  const d=isoDayNumber(date);if(d==null)return null;
  for(const block of historyBlocks(historyContext())){
    const start=isoDayNumber(block.start),end=block.end?isoDayNumber(block.end):null;
    if(d>=start&&(end==null||d<=end))return Math.floor((d-start)/7)+1}
  return null}
/** The number a warm-up row is named by: a suggested warm-up by its own ordinal (W1 to W6), any other by its set. */
function warmupNumber(row){return row?.origin==="suggested-warmup"?row.warmupOrdinal:row?.set}
/** Orders rows by set, and a run of suggested warm-ups (all set 0) by their ordinals (Plan 085). */
const bySetThenOrdinal=(a,b)=>Number(a?.set||0)-Number(b?.set||0)||Number(a?.warmupOrdinal||0)-Number(b?.warmupOrdinal||0);
/** "100 × 8, 8, 8" when one load, otherwise one "load × reps" per set. */
function historySetsLine(rows){
  const work=rows.filter(r=>isSourceMetricRow(r)?isWork(r):isWork(r)&&+r.load>0&&+r.reps>0)
    .sort((a,b)=>Number(a.set)-Number(b.set));
  if(!work.length)return"";
  if(work.some(row=>isSourceMetricRow(row)&&!historyHasLoadAndReps(row)))
    return work.map(row=>`${row.set}: ${isSourceMetricRow(row)?historyMetricSummary(row):`${fmtLoad(row.load)} × ${performedRepsMarked(row.reps,partialCount(row))}`}`).join("; ");
  const same=work.every(r=>+r.load===+work[0].load);
  return same?`${fmtLoad(work[0].load)} × ${work.map(r=>performedRepsMarked(r.reps,partialCount(r))).join(", ")}`
    :work.map(r=>`${fmtLoad(r.load)} × ${performedRepsMarked(r.reps,partialCount(r))}`).join(", ")}
function historyOutcomeMark(group,sid){
  const cmp=typeof deps.sessionOutcome==="function"?deps.sessionOutcome(group.rows):null;
  if(!cmp)return"";
  // An outcome is a word; the arrows and "=" belong to the next target alone (owner decision, 2026-11-01).
  const kind={improved:"",flat:" verdictmark--maintained",regressed:""}[cmp.status];
  const exerciseId=group.rows[0]?.exerciseId;
  const parity=exerciseId?` data-parity-outcome="${esc(exerciseId)}" data-parity-session="${esc(sid)}"`:"";
  return`<span class="verdictmark${kind??" is-insufficient"}"${parity}>${esc(cmp.label)}</span>`}
function historyReadingView(s,rows){
  const sid=String(s.session),index=historyIndexFor(state.log);
  const prLifts=historyPrLifts(index).get(sid)||new Set();
  const groups=[],byLift=new Map();
  for(const row of rows){
    const key=liftKey(row);
    if(!byLift.has(key)){const g={key,rows:[]};byLift.set(key,g);groups.push(g)}
    byLift.get(key).rows.push(row)}
  const setCount=rows.filter(isWork).length;
  const lifts=groups.map(g=>{
    const exerciseId=g.rows[0].performedLibraryId||g.rows[0].performedMovementId||g.rows[0].exerciseId||g.key;
    const pred=index.liftPred.get(`${sid}|${g.key}`)||[];
    const before=pred.length?t("history.before",{date:historyShortDate(pred[0].date),sets:historySetsLine(pred)}):"";
    const record=prLifts.has(g.key)
      ?`<span class="verdictmark verdictmark--record"><span class="verdictmark__glyph" aria-hidden="true"></span>${esc(t("history.pr"))}</span>`:"";
    const metricRows=isSourceMetricRow(g.rows[0]),records=metricRows?historyMetricRecords(g.rows[0])||[]:[];
    const showRir=metricRows?(historyHasStrengthMetrics(g.rows[0])||historyHasRir(g.rows)):true;
    const count=metricRows?records.length+(showRir?1:0):3;
    const headers=metricRows?historyMetricHeader(records)+(showRir?`<span class="fx-col">${esc(t("stats.table.rir"))}</span>`:""):
      `<span class="fx-col">${esc(`${t("focus.metric.load_kg")} (${unitLabel()})`)}</span><span class="fx-col">${esc(t("log.reps"))}</span><span class="fx-col">${esc(t("stats.table.rir"))}</span>`;
    const firstWorking=g.rows.find(row=>!row.warmup),ramps=firstWorking?.startingLoad?.ramps||0;
    const setRows=g.rows.map(row=>{
      const cells=metricRows?(historyMetricRecords(row)||[]).map(record=>historyMetricCell(row,record)).join("")+
        (showRir?`<span class="fx-col">${row.rir==null||row.rir===""?"–":esc(fmt(row.rir))}</span>`:""):
        `<span class="fx-col">${esc(fmtLoad(row.load))}</span><span class="fx-col">${performedRepsHtml(row.reps==null||row.reps===""?"–":row.reps,partialCount(row))}</span>`+
        `<span class="fx-col">${esc(row.rir==null||row.rir===""?"–":fmt(row.rir))}</span>`;
      const rampLabel=row.warmup&&row.origin!=="suggested-warmup"&&ramps>0&&row.set<firstWorking.set&&row.set>=firstWorking.set-ramps
        ?` role="group" aria-label="${esc(t("history.row.ramp",{n:row.set}))}"`:"";
      return`<div class="ledgerline"${rampLabel}><span class="ledgerline__idx">${row.warmup?`<span aria-hidden="true">${esc(t("ledger.set.warmup")+warmupNumber(row))}</span><span class="visually-hidden">${esc(t("history.everyset.warmup",{n:warmupNumber(row)}))}</span>`:esc(row.set)}</span>`+
        `<span class="ledgerline__vals history-metric-grid" style="--history-metric-count:${count}">${cells}</span></div>`}).join("");
    const groupHeader=`<div class="ledgerline__head histpage__cols"><span>${esc(t("log.set"))}</span>`+
      `<span class="ledgerline__vals history-metric-grid" style="--history-metric-count:${count}">${headers}</span></div>`;
    return`<section class="histlift" data-lift="${esc(g.key)}" data-history-exercise-id="${esc(exerciseId)}"><div class="histlift__head"><h3 class="histlift__name">${esc(shownName(g.rows[0]))}</h3>`+
      `<span class="histlift__tags">${record}${historyOutcomeMark(g,sid)}</span></div>`+
      `<div class="histlift__ledger-frame"><span class="histlift__overflow" aria-hidden="true">↔</span><div class="histlift__ledger" style="--history-metric-count:${count}" tabindex="0" role="region" aria-label="${esc(shownName(g.rows[0]))}">`+
      groupHeader+`<div class="histlift__sets">${setRows}</div></div></div>`+
      (before?`<p class="histlift__before">${partialMarkup(before)}</p>`:"")+`</section>`}).join("");
  // What the session was, never how much it weighed: exercises, sets and, when there are any, records.
  const total=(n,label,cls="")=>`<div${cls}><b>${esc(historyInt(n))}</b><span>${esc(label)}</span></div>`;
  const totals=total(groups.filter(g=>g.rows.some(isWork)).length,groups.filter(g=>g.rows.some(isWork)).length===1?t("plural.exercise.one"):t("plural.exercise.other"))+
    total(setCount,setCount===1?t("plural.set.one"):t("plural.set.other"))+
    (prLifts.size?total(prLifts.size,prLifts.size===1?t("stats.hero.records_one"):t("stats.hero.records"),' class="histpage__total--record"'):"");
  return`<article class="session session--read histpage" data-reading="${esc(sid)}" data-sess="${esc(sid)}">`+
    `<div class="histpage__totals">${totals}</div>`+
    lifts+
    `<div class="histpage__actions">`+
    `<button type="button" class="session__del" data-del="${esc(sid)}">${esc(t("history.session.delete"))}</button></div></article>`}
/** #515: the session's recorded wall-clock minutes, inside the summary's own
 *  window. Unknown reads as nothing. */
function historyDurationMinutes(sid){
  const seconds=state.sessionTiming?.[String(sid)]?.durationSeconds;
  const minutes=Number.isFinite(seconds)?Math.round(seconds/60):null;
  return minutes>=1&&minutes<=480?minutes:null}
/** The second line under the date: the block week and the duration, either of which may be unknown. */
function historySessionMeta(week,sid){
  const minutes=historyDurationMinutes(sid);
  if(week==null&&minutes==null)return"";
  const parts=[week!=null?esc(t("today.week_short",{n:week})):null,
    // Non-breaking inside "42 min", so a wrapping line moves it as one piece.
    minutes!=null?`<span aria-hidden="true">${esc(t("today.live.minutes",{n:minutes}).replace(/ /g,"\u00a0"))}</span><span class="visually-hidden">${esc(`${minutes} ${minutes===1?t("plural.minute.one"):t("plural.minute.other")}`)}</span>`:null].filter(Boolean);
  return`<p class="histpage__lede histpage__meta">${parts.join(`<span aria-hidden="true"> · </span>`)}</p>`}
/** Back, the day's name as the page title, the date, then its block week and duration. */
function historySameDaySwitcher(record){
  const date=String(record?.date||"");if(!date)return"";
  const sameDay=(historyIndexFor(state.log).sessions||[]).filter(item=>String(item.date||"")===date);
  if(sameDay.length<2)return"";
  const labelCounts=new Map();
  for(const item of sameDay){const lbl=dayLabel(item.day);labelCounts.set(lbl,(labelCounts.get(lbl)||0)+1)}
  const seen=new Map();
  const chips=sameDay.map(item=>{
    const lbl=dayLabel(item.day),n=(seen.get(lbl)||0)+1;seen.set(lbl,n);
    const text=labelCounts.get(lbl)>1?`${lbl} #${n}`:lbl;
    const active=String(item.session)===String(record.session);
    return`<button type="button" class="review-chipbtn" data-history-switch-session="${esc(item.session)}"${active?' aria-current="page" disabled':""}>${esc(text)}</button>`}).join("");
  return`<div class="review-sheet__chips" data-history-sameday role="navigation" aria-label="${esc(formatLongDate(date))}">${chips}</div>`}
function historySessionHead(record){
  const longDate=formatLongDate(String(record.date||"")),week=historyWeekOf(record.date);
  const sid=record.session;
  return`<div class="histpage__head"><div class="histpage__toolbar"><button type="button" class="back-link" data-history-back><span class="chevron" aria-hidden="true"></span>${esc(t("history.title"))}</button>`+
    `<div class="histpage__tools">${typeof deps.canShareSession==="function"&&deps.canShareSession(sid)?
      `<button type="button" class="icon-btn" data-history-share="${esc(sid)}" aria-label="${esc(t("history.session.share"))}"><span class="icon-mask icon-mask--share" aria-hidden="true"></span></button>`:""}`+
    `<button type="button" class="quiet-pill" data-history-edit="${esc(sid)}">${esc(t("history.session.edit"))}</button></div></div>`+
    `<h2 class="page-title histpage__title" data-history-selection-heading tabindex="-1">${esc(dayLabel(record.day))}</h2>`+
    `<p class="histpage__lede">${esc(longDate)}</p>${historySessionMeta(week,record.session)}${historySameDaySwitcher(record)}</div>`}
function historyDeleteView(s){
  return '<article class="session session--delete" data-deleting="'+esc(s.session)+'" role="alert">'+
    '<div class="history-delete__icon" aria-hidden="true">!</div><h3 data-history-delete-status tabindex="-1">'+esc(t("history.delete_title"))+'</h3>'+
    '<p>'+esc(t("confirm.delete_session"))+'</p><div class="edbtns">'+
    '<button type="button" class="btn btn--steel" data-history-delete-cancel>'+esc(t("history.edit.cancel"))+'</button>'+
    '<button type="button" class="btn btn--danger" data-history-delete-confirm="'+esc(s.session)+'">'+esc(t("history.session.delete"))+'</button></div></article>'}
function historyConflictView(s,mode,operation){
  const failure=mode==="failure",copy=failure?t("history.operation_failed"):t("history.operation_conflict");
  return`<article class="session history-operation" data-history-operation="${esc(mode)}" role="alert">`+
    `<h3 tabindex="-1">${esc(failure?t("history.failure_title"):t("history.conflict_title"))}</h3><p>${esc(copy)}</p>`+
    `<div class="edbtns"><button type="button" class="btn btn--steel" data-history-cancel>${esc(t("history.edit.cancel"))}</button>`+
    `<button type="button" class="btn btn--steel" data-history-reload>${esc(t("history.reload"))}</button>`+
    (operation==="edit"?`<button type="button" class="btn btn--cta" data-history-retry>${esc(t("history.retry"))}</button>`:"")+`</div></article>`}
function bindHistoryRemoveRow(b){
  b.onclick=e=>{e.stopPropagation();
    const row=b.closest(".edrow"),card=b.closest(".session--edit");if(!row||!card)return;
    const index=Number(row.dataset.edidx),removed=new Set((historySelection.removedRowIndices||[]).map(Number));
    const removing=!row.classList.contains("is-removed");
    if(removing){
      const left=[...card.querySelectorAll(".edrow[data-edidx]:not(.is-removed)")];
      if(left.length<=1){toast(t("history.edit.keep_one"));return}
      removed.add(index);historySelection.removedRowIndices=[...removed].sort((a,c)=>a-c);
      row.classList.add("is-removed");setEdrowRmState(b,true);
      // A removed row is not saved, so a reason about its values goes with them.
      if(row.querySelector('.edrow__in[aria-invalid="true"]'))historyClearErrors(card);
      row.querySelectorAll(".edrow__in").forEach(inp=>{inp.disabled=true;inp.removeAttribute("aria-invalid")});
      historySelection.dirty=true;persistHistoryDraft()}
    else{removed.delete(index);historySelection.removedRowIndices=[...removed].sort((a,c)=>a-c);
      row.classList.remove("is-removed");setEdrowRmState(b,false);
      row.querySelectorAll(".edrow__in").forEach(inp=>inp.disabled=false);historySelection.dirty=true;persistHistoryDraft()}}
}
function historyAddSet(button){
  if(historySelection.mode!=="editing"||historyPendingOperations.has(historySelection.operationId))return;
  const {workingCopy,baselineRows,removedRowIndices}=historySelection,groupIndex=Number(button.dataset.edAddSet);
  const group=historyEditGroups(workingCopy)[groupIndex];
  if(!group)return;
  const removed=new Set(removedRowIndices);
  const template=(group.rows.findLast(({i})=>!removed.has(i))??group.rows.at(-1)).r;
  let lastSet=0,lastIndex=-1;
  for(const row of workingCopy){
    const sameSlot=template.exerciseId!=null?row.exerciseId===template.exerciseId:liftKey(row)===group.key;
    if(!sameSlot)continue;
    const ordinal=Number(row.set)||0;
    lastSet=Math.max(lastSet,ordinal);
    if(row.origin!=="suggested-warmup"&&row.origin!=="ramp")
      lastIndex=Math.max(lastIndex,Number.isInteger(row.setIndex)?row.setIndex:ordinal-1);
  }
  const r={...cloneSnapshot(template),set:lastSet+1,setIndex:lastIndex+1};
  for(const key of ["warmup","warmupOrdinal","work","origin","startingLoad","calibration","lastRepSlow","partialReps",
    "rirMeasured","effortSource"])delete r[key];

  const i=workingCopy.length;
  workingCopy.push(r);
  baselineRows.push(cloneSnapshot(r));
  (historySelection.addedRowGroups||={})[i]=groupIndex;
  historySelection.dirty=true;
  persistHistoryDraft();
  button.insertAdjacentHTML("beforebegin",sessionEditRow({r,i},historyEditGroupLayout(group)));
  const row=$(`.edrow[data-edidx="${i}"]`),remove=row?.querySelector("[data-edrm]");
  if(remove)bindHistoryRemoveRow(remove);
  historyFocus(row?.querySelector(".edrow__in"));
}
function bindHistoryEditRows(){
  $$("[data-edrm]").forEach(bindHistoryRemoveRow);
  $$("[data-ed-add-set]").forEach(button=>button.onclick=()=>historyAddSet(button));
  $(".session--edit")?.addEventListener("input",historyApplyWorkingInput);
}
async function historyCancelOperation(){
  const sid=historySelection.sessionId;
  if(historySelection.dirty&&!await historyDiscardAgreed(sid))return false;
  clearHistoryDraft(sid);
  const next=historySelectionFor(historySelection.sessionId);
  historySetSelection(next||emptyHistorySelection());
  renderHistory();
  if(next)historyFocusRead(sid);else historyFocus($("#historyRecentLabel"));historyOutcome("cancel","success");
  return true}
function setHistoryButtonBusy(button,busy){
  if(!button)return;
  button.disabled=busy;
  if(busy)button.setAttribute("aria-busy","true");
  else button.removeAttribute("aria-busy")}
async function withHistoryBusyButton(operationId,selector,run){
  if(historyPendingOperations.has(operationId))return;
  const button=$(selector);
  historyPendingOperations.add(operationId);
  try{
    setHistoryButtonBusy(button,true);
    return await run();
  }finally{
    historyPendingOperations.delete(operationId);
    setHistoryButtonBusy(button,false);
    if(historySelection.operationId===operationId)setHistoryButtonBusy($(selector),false);
  }}
function bindHistorySelection(){
  $("[data-history-back]")?.addEventListener("click",historyBackToCalendar);
  $("[data-history-edit]")?.addEventListener("click",historyStartEditing);
  $$("[data-history-switch-session]").forEach(b=>b.addEventListener("click",()=>{
    if(!b.disabled&&b.dataset.historySwitchSession)historyStartReading(b.dataset.historySwitchSession)}));
  $("[data-history-share]")?.addEventListener("click",event=>{
    const button=event.currentTarget,sid=button.dataset.historyShare,record=historySessionRows(state.log,sid)[0];
    deps.shareSession?.(sid,{week:record?historyWeekOf(record.date):null,opener:button})});
  $("[data-history-delete-cancel]")?.addEventListener("click",historyCancelOperation);
  const busy=historyPendingOperations.has(historySelection.operationId);
  const confirmDelete=$("[data-history-delete-confirm]");
  if(busy)setHistoryButtonBusy(confirmDelete,true);
  confirmDelete?.addEventListener("click",()=>deleteSession(confirmDelete.dataset.historyDeleteConfirm,{originalFingerprint:historySelection.originalFingerprint,operationId:historySelection.operationId}));
  $$("[data-del]").forEach(b=>b.addEventListener("click",async e=>{
    e.stopPropagation();historyBeginDelete(b.dataset.del)}));
  $$("[data-edcancel]").forEach(b=>b.addEventListener("click",historyCancelOperation));
  $$("[data-edsave]").forEach(b=>{
    if(busy)setHistoryButtonBusy(b,true);
    b.addEventListener("click",()=>saveSessionEdit(b.dataset.edsave))});
  $$("[data-history-reload]").forEach(b=>b.onclick=()=>historyReloadLatest());
  $$("[data-history-cancel]").forEach(b=>b.addEventListener("click",historyCancelOperation));
  $$("[data-history-retry]").forEach(b=>b.addEventListener("click",historyRetryEdit));
  bindHistoryEditRows()}

// ---- The list: blocks, weeks and sessions (Plan 064 R3j) ----
// Everything shown here derives from the saved log and the block bounds. The
// counts, the week tallies and the PR marks are read, never stored.
const historyPrCache=new WeakMap();
/** Session id -> the lifts that broke a record in it. Only an event that beat an
 *  earlier best carries a delta, so a lift's first appearance is not a record. */
function historyPrLifts(index){
  let found=historyPrCache.get(index);if(found)return found;
  found=new Map();
  for(const ev of index.prEvents||[]){
    if(ev.deltaLoad==null&&ev.deltaReps==null&&ev.deltaE1rm==null)continue;
    const sid=String(ev.session);if(!found.has(sid))found.set(sid,new Set());
    found.get(sid).add(ev.liftKey)}
  historyPrCache.set(index,found);return found}
const historyContext=()=>(typeof deps.blockContext==="function"?deps.blockContext():null)||{};
/** The current block first, then archived ones, newest first. */
function historyBlocks(ctx){
  const out=[];
  if(ctx.started&&+ctx.planned>0)out.push({key:"current",kind:"current",name:ctx.name||"",start:ctx.started,end:null,planned:+ctx.planned});
  const archived=(ctx.archived||[]).filter(b=>b&&b.start&&+b.planned>0)
    .sort((a,b)=>String(b.start).localeCompare(String(a.start)));
  archived.forEach((b,i)=>out.push({key:`archive:${i}`,kind:"archived",name:b.name||"",start:b.start,end:b.end||null,planned:+b.planned}));
  return out}
const historyLocale=()=>typeof deps.locTag==="function"?deps.locTag():"en-US";
function historyInt(value){
  const n=Math.round(Number(value)||0);
  try{return n.toLocaleString(historyLocale())}catch{return String(n)}}
function historyShortDate(iso){
  const d=new Date(`${iso}T12:00:00`);
  return Number.isNaN(+d)?String(iso||""):`${d.getDate()} ${t("month_short."+d.getMonth())}`}
function historyMonthName(m){const s=t("month."+m);return s?s.charAt(0).toUpperCase()+s.slice(1):s}
/** Names as a spoken list. The separators are decoration, so they stay out of
 *  the accessibility tree and every name keeps its own element. */
function historyNameList(items){
  if(!items.length)return"";
  let parts=null;
  try{parts=new Intl.ListFormat(historyLocale(),{style:"long",type:"conjunction"}).formatToParts(items)}catch{}
  if(!parts)parts=items.flatMap((value,i)=>i?[{type:"literal",value:" · "},{type:"element",value}]:[{type:"element",value}]);
  return parts.map(p=>p.type==="element"?`<span>${esc(p.value)}</span>`:`<span aria-hidden="true">${esc(p.value)}</span>`).join("")}
const historySetsText=n=>n===1?t("history.sets.one",{n}):t("entry.catalogue.sets_exact",{n});
/** "1 session" / "2 sessions": the count catalog keeps a `_one` form for exactly 1 (R7 V-14). */
const historyCountText=(kind,n)=>t(n===1?`count.${kind}_one`:`count.${kind}`,{n});
const historyPrText=n=>n===1?t("history.prs",{n}):t("history.prs_many",{n});

function historyMonthHeading(index,date){
  const ym=String(date||"").slice(0,7),bucket=index.months?.get(ym);
  if(!bucket)return"";
  const d=new Date(`${date}T12:00:00`);
  return`<h3 class="hist-month"><b>${esc(t("history.month_title",{month:historyMonthName(d.getMonth()),year:d.getFullYear()}))}</b>`+
    `<span>${esc(t("history.month_summary",{sessions:historyCountText("sessions",bucket.sessions.size),sets:historyCountText("sets",bucket.sets)}))}</span></h3>`}

function historyRowHtml(s,prLifts){
  const work=s.rows.filter(isWork);
  const d=new Date(`${s.date}T12:00:00`),valid=!Number.isNaN(+d);
  const muscles=[...new Set(work.map(r=>String(r.primary||"").split(",")[0].trim()).filter(Boolean))].slice(0,3).map(muscleLabel);
  const prs=prLifts.get(String(s.session))?.size||0,minutes=historyDurationMinutes(s.session);
  const meta=[historySetsText(s.rows.length),minutes!=null?t("today.live.minutes",{n:minutes}):null].filter(Boolean).join(" · ");
  // The card is the way in: one control per row, and it opens the session. What it was, never how much it weighed.
  return`<article class="hist-row session" data-sess="${esc(s.session)}">`+
    `<button type="button" class="session__open" data-edit="${esc(s.session)}" aria-label="${esc(t("history.session_open_aria",{day:dayLabel(s.day)}))}">`+
    `<span class="hist-sess__d">${valid?`<small>${esc(t("weekday."+d.getDay()))}</small><b>${d.getDate()}</b>`:""}</span>`+
    `<span class="hist-sess__m"><b>${esc(dayLabel(s.day))}</b>${muscles.length?`<small>${historyNameList(muscles)}</small>`:""}`+
    `<span class="hist-sess__meta"><span>${esc(meta)}</span>`+
    (prs?`<span class="hist-sess__pr verdictmark verdictmark--record"><span class="verdictmark__glyph" aria-hidden="true"></span>${esc(historyPrText(prs))}</span>`:"")+
    `</span></span><span class="chevron hist-sess__chev" aria-hidden="true"></span></button></article>`}

/** Month, then each week's sessions as one grouped list under the week's label. */
function historyListHtml(index,shown){
  const groups=historyWeekGroups({sessions:index.sessions,shown,blocks:historyBlocks(historyContext())});
  const prLifts=historyPrLifts(index);
  let out="",lastMonth="";
  for(const group of groups){
    if(group.kind==="archived"){out+=`<h3 class="hist-block">${esc(group.name||t("untitled_program"))}</h3>`;lastMonth=""}
    for(const week of group.weeks){
      const key=String(week.sessions[0]?.date||"").slice(0,7);
      if(key&&key!==lastMonth){lastMonth=key;out+=historyMonthHeading(index,week.sessions[0].date)}
      out+=`<section class="hist-weekgroup"><h3 class="hist-week">${esc(week.week!=null
        ?t("history.week",{n:week.week,done:week.done,planned:week.planned})
        :t("history.week_of",{date:historyShortDate(week.monday)}))}</h3><div class="hist-group">`+
        week.sessions.map(s=>historyRowHtml(s,prLifts)).join("")+`</div></section>`}}
  return out}

// ---- Frequency counts: two small tallies above the list ----
function historyFreqBar({count,share,label,now=false,show=true}){
  return`<span class="freqcount__bar${now?" freqcount__bar--now":""}"><span class="freqcount__n">${show&&count!=null?count:""}</span>`+
    `<span class="freqcount__track"><span class="freqcount__fill" style="--freq-share:${share}"></span></span>`+
    `<span class="freqcount__label">${esc(label)}</span></span>`}
function renderHistoryFrequency(index){
  const el=$("#historyFreq");if(!el)return;
  const ctx=historyContext();
  const freq=historyFrequency({sessions:index.sessions,started:ctx.started,weeks:ctx.weeks,planned:ctx.planned,today:ctx.today});
  if(!freq||!index.sessions?.length){el.classList.add("hidden");el.innerHTML="";return}
  el.classList.remove("hidden");
  // Many weeks leave no room for every label, so a long block names every fourth.
  const thin=freq.total>16;
  const weekBars=freq.weeks.map(w=>historyFreqBar({
    count:w.reached?w.count:null,share:w.reached?Math.min(1,w.count/freq.weekScale):0,now:w.current,
    label:!thin||w.week%4===1?t("history.freq.wk",{n:w.week}):" "})).join("");
  const letters=weekdayLetters();
  const dayBars=freq.weekdays.map(d=>historyFreqBar({
    count:d.count||null,share:Math.min(1,d.count/freq.weekdayScale),label:letters[d.index]})).join("");
  const plan=Math.min(1,freq.planned/freq.weekScale);
  el.innerHTML=`<h3 class="histfreq__title" id="historyFreqTitle">${esc(t("history.freq.title"))}</h3>`+
    `<div class="histfreq__plots${freq.total>6?" histfreq__plots--stack":""}" role="img" `+
    `aria-label="${esc(t("history.freq.total",{done:freq.done,planned:freq.plannedTotal,n:freq.now,total:freq.total}))}">`+
    `<div class="histfreq__col" aria-hidden="true"><p class="histfreq__cap">${esc(t("history.freq.per_week"))}</p>`+
    `<div class="freqcount freqcount--planned" style="--freq-plan:${plan}">${weekBars}</div></div>`+
    `<div class="histfreq__col" aria-hidden="true"><p class="histfreq__cap">${esc(t("history.freq.per_weekday"))}</p>`+
    `<div class="freqcount">${dayBars}</div></div></div>`+
    `<p class="histfreq__plan" aria-hidden="true"><span class="histfreq__plan-mark"></span>${esc(t("history.freq.planned",{n:freq.planned}))}</p>`}

// ---- The calendar sheet ----
function historyCalendarOpen(){const sheet=$("#historyCalSheet");return!!sheet&&!sheet.hidden}
function openHistoryCalendar(){
  const sheet=$("#historyCalSheet"),scrim=$("#historyCalScrim");
  if(!sheet||historyCalendarOpen()||typeof deps.openModal!=="function")return false;
  if(!histMonth){const n=new Date();histMonth={y:n.getFullYear(),m:n.getMonth()}}
  renderHistoryCalendar(historyIndexFor(state.log));
  document.body.classList.add("is-sheet-open");
  const reduced=typeof deps.reducedMotion==="function"&&deps.reducedMotion();
  deps.openModal(sheet,{onEscape:closeHistoryCalendar,scrim,returnFocus:$("#historyCalBtn"),delayHide:reduced?0:280});
  requestAnimationFrame(()=>{sheet.classList.add("is-open");scrim?.classList.add("is-open")});
  $("#historyCalBtn")?.setAttribute("aria-expanded","true");
  return true}
function closeHistoryCalendar(){
  histCalDay=null;
  const sheet=$("#historyCalSheet");
  $("#historyCalBtn")?.setAttribute("aria-expanded","false");
  if(!sheet||sheet.hidden||typeof deps.closeModal!=="function")return Promise.resolve(false);
  return deps.closeModal(sheet)}
/** The chrome that outlives a render: the calendar button, the sheet's close and
 *  scrim, and a tap on a trained day. Assigned as properties, so repeats are harmless. */
function bindHistoryChrome(){
  const open=$("#historyCalBtn");if(open)open.onclick=openHistoryCalendar;
  const close=$("#historyCalClose");if(close)close.onclick=closeHistoryCalendar;
  const scrim=$("#historyCalScrim");if(scrim)scrim.onclick=closeHistoryCalendar;
  const cal=$("#historyCalendar");
  if(cal)cal.onclick=event=>{
    const pick=event.target instanceof Element?event.target.closest("[data-cal-pick-session]"):null;
    if(pick){
      histCalDay=null;
      const sid=pick.dataset.calPickSession;
      closeHistoryCalendar().then(()=>historyStartReading(sid));
      return}
    const day=event.target instanceof Element?event.target.closest("[data-cal-session]"):null;
    if(!day)return;
    const count=Number(day.dataset.calSessionCount)||1;
    if(count>1&&day.dataset.calDate){
      histCalDay=histCalDay===day.dataset.calDate?null:day.dataset.calDate;
      renderHistoryCalendar(historyIndexFor(state.log));
      if(histCalDay)historyFocus($("[data-cal-pick-session]"));
      return}
    histCalDay=null;
    const sid=day.dataset.calSession;
    // Wait for the sheet to hand the page back, or the heading cannot take focus.
    closeHistoryCalendar().then(()=>historyStartReading(sid))}}

const calendarDateKey=(year,month,day)=>`${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
function renderHistoryCalendar(index){const el=$("#historyCalendar");if(!el)return;
  if(!histMonth){const n=new Date();histMonth={y:n.getFullYear(),m:n.getMonth()}}
  const {y,m}=histMonth,first=new Date(y,m,1),startDow=(first.getDay()+6)%7;
  const daysInMonth=new Date(y,m+1,0).getDate(),prevDays=new Date(y,m,0).getDate();
  const ym=`${y}-${String(m+1).padStart(2,"0")}`;
  const month=index?.months?.get(ym)||{sessions:new Set(),sets:0,byDay:new Map()};
  const sessCount=month.sessions.size,setCount=month.sets;
  const sessionsByDay=new Map();
  for(const s of index?.sessions||[]){
    if(String(s.date||"").slice(0,7)!==ym)continue;
    const dayNum=+String(s.date).slice(8,10);
    if(!sessionsByDay.has(dayNum))sessionsByDay.set(dayNum,[]);
    sessionsByDay.get(dayNum).push(s)}
  const letters=weekdayLetters();
  // Monday-start letters already match weekdayLetters
  let cells=letters.map(l=>`<div class="cal-grid__dow">${esc(l)}</div>`).join("");
  let pickedSessions=null;
  for(let i=0;i<42;i++){let dayNum,out=false,iso;
    if(i<startDow){dayNum=prevDays-startDow+i+1;out=true;const pm=m===0?11:m-1,py=m===0?y-1:y;iso=calendarDateKey(py,pm,dayNum)}
    else if(i-startDow>=daysInMonth){dayNum=i-startDow-daysInMonth+1;out=true;const nm=m===11?0:m+1,ny=m===11?y+1:y;iso=calendarDateKey(ny,nm,dayNum)}
    else{dayNum=i-startDow+1;iso=calendarDateKey(y,m,dayNum)}
    const dayMeta=!out?month.byDay?.get(dayNum):null;
    const daySessions=!out?(Array.isArray(dayMeta?.sessions)&&dayMeta.sessions.length?dayMeta.sessions:sessionsByDay.get(dayNum)||[]):[];
    const trained=daySessions[0]||null,isToday=iso===today();
    const hasPr=!out&&!!dayMeta?.pr;
    const multi=daySessions.length>1;
    const expanded=multi&&histCalDay===iso;
    if(expanded)pickedSessions=daySessions;
    const cls=`cal-grid__day${out?" is-out":""}${trained?" is-on":""}${isToday&&!out?" is-today":""}${hasPr?" is-pr":""}${multi?" is-multi":""}`;
    const baseAria=trained?(multi?`${formatLongDate(iso)}, ${historyCountText("sessions",daySessions.length)}`:t("history.session_open_aria",{day:dayLabel(trained.day)})):"";
    const fullAria=hasPr&&baseAria?`${baseAria}, ${t("history.pr")}`:baseAria;
    const prDot=hasPr?`<span class="cal-grid__pr" aria-hidden="true" style="position:absolute;bottom:4px;left:50%;transform:translateX(-50%);width:5px;height:5px;border-radius:999px;background:var(--color-improved)"></span>`:"";
    cells+=trained
      ?`<button type="button" class="${cls}" data-cal-session="${esc(trained.session)}" data-cal-date="${esc(iso)}" data-cal-session-count="${daySessions.length}"${hasPr?' data-pr="true" style="position:relative"':""}${multi?` aria-expanded="${expanded?"true":"false"}"`:""} aria-label="${esc(fullAria)}">${dayNum}${prDot}</button>`
      :`<div class="${cls}">${dayNum}</div>`;
    if(i===41)break;if(i>=startDow+daysInMonth-1&&(i+1)%7===0)break}
  if(histCalDay&&!pickedSessions)histCalDay=null;
  let dayPickerHtml="";
  if(histCalDay&&pickedSessions?.length>1){
    const prLifts=historyPrLifts(index);
    dayPickerHtml=`<div class="exactions__section" data-cal-day-picker="${esc(histCalDay)}" role="region" aria-label="${esc(formatLongDate(histCalDay))}">`+
      `<p class="histcal__hint">${esc(formatLongDate(histCalDay))} · ${esc(historyCountText("sessions",pickedSessions.length))}</p>`+
      `<div class="exactions__rows">${pickedSessions.map(s=>{
        const prs=prLifts.get(String(s.session))?.size||0,minutes=historyDurationMinutes(s.session);
        const meta=[historySetsText(s.rows.length),minutes!=null?t("today.live.minutes",{n:minutes}):null,prs?historyPrText(prs):null].filter(Boolean).join(" · ");
        return`<button type="button" class="exactions__act" data-cal-pick-session="${esc(s.session)}">`+
          `<span class="exactions__act-text"><span>${esc(dayLabel(s.day))}</span><small>${esc(meta)}</small></span>`+
          `<span class="chevron" aria-hidden="true" style="margin-left:auto"></span></button>`}).join("")}</div></div>`}
  const title=$("#historyCalTitle"),sub=$("#historyCalSub");
  if(title)title.textContent=t("history.month_title",{month:historyMonthName(m),year:y});
  if(sub)sub.textContent=t("history.month_summary",{sessions:historyCountText("sessions",sessCount),sets:historyCountText("sets",setCount)});
  el.innerHTML=`<div class="cal-head"><button type="button" class="icon-btn icon-btn--ghost" id="calPrev" aria-label="${esc(t("history.calendar_prev_aria"))}"><span class="chevron cal-head__prev" aria-hidden="true"></span></button>`+
    `<button type="button" class="icon-btn icon-btn--ghost" id="calNext" aria-label="${esc(t("history.calendar_next_aria"))}"><span class="chevron" aria-hidden="true"></span></button></div>`+
    `<div class="cal-grid">${cells}</div>${dayPickerHtml}`;
  $("#calPrev").onclick=()=>{histCalDay=null;if(histMonth.m===0){histMonth={y:histMonth.y-1,m:11}}else histMonth={y:histMonth.y,m:histMonth.m-1};renderHistoryCalendar(index)};
  $("#calNext").onclick=()=>{histCalDay=null;if(histMonth.m===11){histMonth={y:histMonth.y+1,m:0}}else histMonth={y:histMonth.y,m:histMonth.m+1};renderHistoryCalendar(index)}}

let historyLedgerObserver=null;
function bindHistoryLedgers(){
  const fit=ledgers=>{
    const visible=[...ledgers].filter(ledger=>ledger?.isConnected&&ledger.clientWidth);
    const overflows=ledger=>ledger.scrollWidth>ledger.clientWidth+1;
    const headingTooTall=ledger=>[...ledger.querySelectorAll(".histpage__cols .fx-col")].some(cell=>{
      const line=parseFloat(getComputedStyle(cell).lineHeight);
      return Number.isFinite(line)&&line>0&&cell.getBoundingClientRect().height>line*2+1});
    // Measure every card at each layout before applying that stage's classes.
    visible.forEach(ledger=>ledger.parentElement.classList.remove("is-compact-ledger","is-value-fit"));
    visible.filter(overflows).forEach(ledger=>ledger.parentElement.classList.add("is-compact-ledger"));
    visible.filter(overflows).forEach(ledger=>ledger.parentElement.classList.add("is-value-fit"));
    // If a heading needs more than two lines, allow scrolling with whole-word headings.
    visible.filter(ledger=>overflows(ledger)||headingTooTall(ledger))
      .forEach(ledger=>ledger.parentElement.classList.remove("is-value-fit"));
    const scrolls=visible.map(overflows);
    visible.forEach((ledger,i)=>ledger.parentElement.classList.toggle("is-overflowing",scrolls[i]));
  };
  const ledgers=$$(".histlift__ledger");
  if(!ledgers.length)return;
  fit(ledgers);
  if(typeof ResizeObserver==="function"){
    historyLedgerObserver=new ResizeObserver(entries=>{
      const changed=new Set(entries.map(({target})=>target.closest(".histlift__ledger")));
      fit(changed);
    });
    for(const ledger of ledgers){
      historyLedgerObserver.observe(ledger);
      historyLedgerObserver.observe(ledger.querySelector(".histpage__cols"));
      historyLedgerObserver.observe(ledger.querySelector(".histlift__sets"));
    }
  }
}

function renderHistory(source=state.log,{searchChanged=false}={}){
  historyLedgerObserver?.disconnect();
  const selected=historySelection.mode!=="calendar";
  const selectionEl=$("#historySelection"),freqEl=$("#historyFreq"),recent=$("#historyRecentLabel");
  const historyTable=$("#historyTable"),tableDetails=historyTable?.closest("details");
  const listControls=[$("#historySearchBtn"),$("#historyCalBtn"),$("#historyExportBtn")];
  bindHistoryChrome();
  if(selected){
    const record=historySelectedRecord(source);
    if(!record){clearHistoryDraft(historySelection.sessionId);historySetSelection(emptyHistorySelection());return renderHistory(source)}
    // A session page never sits under the calendar sheet.
    closeHistoryCalendar();
    freqEl?.classList.add("hidden");recent?.classList.add("hidden");tableDetails?.classList.add("hidden");
    $("#historySearchWrap")?.classList.add("hidden");listControls.forEach(b=>b?.classList.add("hidden"));
    selectionEl?.classList.remove("hidden");
    const mode=historySelection.mode,copy=historySelection.workingCopy||record.rows;
    const longDate=formatLongDate(String(record.date||""));
    let body="";
    if(mode==="reading")body=historyReadingView(record,record.rows);
    else if(mode==="editing")body=sessionEditor(record,copy);
    else if(mode==="deleting")body=historyDeleteView(record);
    else body=historyConflictView(record,mode,historySelection.operation);
    // One session at a time owns the whole top of the view, in every mode: the way back already says History.
    $("#history")?.classList.toggle("is-session-page",mode==="reading");
    $("#history")?.classList.toggle("is-session-edit",mode==="editing");
    $("#history")?.classList.toggle("is-session-task",mode!=="reading"&&mode!=="editing");
    selectionEl.innerHTML=mode==="reading"?historySessionHead(record):mode==="editing"?historyEditHead()
      :`<div class="history-selection__head"><button type="button" class="back-link" data-history-back><span class="chevron" aria-hidden="true"></span>${esc(t("history.title"))}</button>`+
      `<div class="history-selection__date"><h3 data-history-selection-heading tabindex="-1">${esc(longDate)}</h3></div></div>`;
    $("#sessions").innerHTML=body;historyTable.innerHTML="";renderedTableRows=renderedTableHtml=null;
    bindHistorySelection();bindHistoryLedgers();return}
  $("#history")?.classList.remove("is-session-page","is-session-edit","is-session-task");
  recent?.classList.remove("hidden");tableDetails?.classList.remove("hidden");
  listControls.forEach(b=>b?.classList.remove("hidden"));selectionEl?.classList.add("hidden");selectionEl&&(selectionEl.innerHTML="");
  if(!histMonth){const n=new Date();histMonth={y:n.getFullYear(),m:n.getMonth()}}
  const focusedToggle=document.activeElement?.matches?.("#sessions .session__open")?document.activeElement:null;
  const focusedSession=focusedToggle?.closest("[data-sess]")?.dataset.sess||null;
  const index=historyIndexFor(source);
  renderHistoryFrequency(index);
  renderHistoryCalendar(index);
  const q=histQuery.trim();
  const sessions=searchHistoryIndex(index,q);
  syncHistorySearchChrome();
  $("#sessions").innerHTML=sessions.length?historyListHtml(index,sessions)
    :!q?`<div class="hist-empty" data-hist-empty="none"><span class="icon-mask icon-mask--history hist-empty__icon" aria-hidden="true"></span>`+
      `<h3 class="hist-empty__title">${esc(t("history.empty.title"))}</h3><p class="hist-empty__body">${esc(t("history.empty.body"))}</p></div>`
    :`<div class="table"><div class="empty" data-hist-empty="nomatch">${esc(t("history.empty.no_match"))}</div></div>`;
  // With nothing saved there is nothing to search, page through, list set by set or export.
  const none=!index.sessions.length;
  [$("#historySearchBtn"),$("#historyCalBtn"),$("#historyExportBtn")].forEach(b=>b?.classList.toggle("hidden",none));
  tableDetails?.classList.toggle("hidden",none);
  if(focusedSession){
    const next=$$("#sessions .session__open").find(btn=>btn.closest("[data-sess]")?.dataset.sess===focusedSession);
    if(next&&canTakeFocus(next)){try{next.focus({preventScroll:true})}catch{try{next.focus()}catch{}}}}
  $$("#sessions [data-edit]").forEach(b=>b.onclick=e=>{e.stopPropagation();historyStartReading(b.dataset.edit)});
  // Search changes the session list. The closed set table still has the same rows.
  if(!searchChanged||tableDetails?.open||renderedTableRows!==index.tableRows){
    // One row per set ever logged, so the page is only re-parsed when its markup changed.
    const html=everySetHtml(index.tableRows);
    if(html!==renderedTableHtml){historyTable.innerHTML=html;renderedTableHtml=html}
    renderedTableRows=index.tableRows}
}


const EDROW_RM_GLYPH={remove:"×",undo:"↺"};
// The per-row remove control is icon-only, so its state lives in the glyph plus
// the accessible name rather than visible copy.
function setEdrowRmState(btn,removed){
  const label=t(removed?"history.edit.undo_remove":"history.edit.remove_set");
  btn.setAttribute("aria-label",label);btn.title=label;btn.classList.toggle("is-undo",removed);
  const glyph=btn.querySelector(".edrow__rm-glyph")||btn;
  glyph.textContent=removed?EDROW_RM_GLYPH.undo:EDROW_RM_GLYPH.remove}

// The editor is the session page turned into a form (Plan 064 R3j2): the lift's name once
// per group, one ledger row per set with load, reps and RIR inputs and a quiet remove, the
// date as a field, and Cancel and Save pinned on a shelf with the dock hidden. A removed
// row stays on the page, struck through, until Undo or Save.
function historyEditHead(){
  return`<div class="histpage__head"><button type="button" class="back-link" data-history-back><span class="chevron" aria-hidden="true"></span>${esc(t("history.title"))}</button></div>`}
function sessionEditRow({r,i},{metricRows,showRir,count},isRemoved=false){
  const disabled=isRemoved?" disabled":"",label=t(isRemoved?"history.edit.undo_remove":"history.edit.remove_set"),
    mark=r.warmup?t("ledger.set.warmup")+warmupNumber(r):r.set,
    spoken=r.warmup?t("history.everyset.warmup",{n:warmupNumber(r)}):`${t("log.set").toLowerCase()} ${r.set}`,
    // A suggested warm-up has no effort to correct: its cell is a dash, never an input (Plan 085).
    noEffort=r.origin==="suggested-warmup",aria=`${esc(shownName(r))} ${esc(spoken)}`;
  const editVal=(key,fallback)=>{const entry=historySelection.inputEdits?.[key];return entry&&typeof entry.raw==="string"?entry.raw:fallback};
  let fields="";
  if(metricRows){
    fields=(historyMetricRecords(r)||[]).map(record=>{
      const metric=record.definition,metricLabel=historyMetricLabel(metric),unit=historyMetricUnit(metric),numeric=metric.semantic==="reps"||metric.semantic==="repsPerSide",
        ek=`metric|${i}|${metric.id}`,value=editVal(ek,historyMetricText(record.value,metric)),fieldLabel=`${aria} ${esc(metricLabel)}${unit?` (${esc(unit)})`:""}`;
      return`<input class="edrow__in" data-ek="${esc(ek)}" type="text" inputmode="${numeric?"numeric":"decimal"}" enterkeyhint="next" value="${esc(value)}" aria-label="${fieldLabel}"${disabled}>`}).join("")+
      (showRir?(noEffort?`<span class="fx-col" aria-hidden="true">–</span>`:`<input class="edrow__in" data-ek="rir|${i}" type="text" inputmode="decimal" enterkeyhint="done" value="${esc(editVal(`rir|${i}`,r.rir==null?"":fmt(r.rir)))}" aria-label="${aria} ${esc(t("stats.table.rir"))}"${disabled}>`):"")
  }else fields=`<input class="edrow__in" data-ek="load|${i}" type="text" inputmode="decimal" enterkeyhint="next" value="${esc(editVal(`load|${i}`,fmtLoadPlain(r.load)))}" aria-label="${aria} ${unitLabel()}"${disabled}>`+
    `<input class="edrow__in" data-ek="reps|${i}" type="text" inputmode="numeric" enterkeyhint="next" value="${esc(editVal(`reps|${i}`,r.reps))}" aria-label="${aria} ${esc(t("log.reps"))}"${disabled}>`+
    (noEffort?`<span class="fx-col" aria-hidden="true">–</span>`:`<input class="edrow__in" data-ek="rir|${i}" type="text" inputmode="decimal" enterkeyhint="done" value="${esc(editVal(`rir|${i}`,fmt(r.rir)))}" aria-label="${aria} ${esc(t("stats.table.rir"))}"${disabled}>`);
  // A row that could hold partials once its reps left is 0 carries the field, shown while that is the entered value.
  const partialField=historyCanEditPartials({...r,rir:0,effortSource:"rir"})?`<label class="history-partials-edit"${r.rir===0&&!["effort","failure"].includes(r.effortSource)?"":" hidden"}><span class="history-partials-edit__lab">${esc(t("partials.group"))}</span>
    <input class="edrow__in" type="text" inputmode="numeric" data-ek="partialReps|${i}" value="${esc(editVal(`partialReps|${i}`,partialCount(r)))}"${disabled}></label>`:"";
  return`<div class="ledgerline edrow${isRemoved?" is-removed":""}" data-edidx="${i}"><span class="ledgerline__idx">${esc(mark)}</span>`+
    `<span class="ledgerline__vals edrow__vals${metricRows?" history-metric-grid":""}"${metricRows?` style="--history-metric-count:${count}"`:""}>${fields}</span>`+
    `<button type="button" class="edrow__rm${isRemoved?" is-undo":""}" data-edrm="${i}" aria-label="${esc(label)}" title="${esc(label)}"><span class="edrow__rm-glyph" aria-hidden="true">${isRemoved?EDROW_RM_GLYPH.undo:EDROW_RM_GLYPH.remove}</span></button>${partialField}</div>`}
function historyEditGroups(sets){
  const groups=[],added=historySelection.addedRowGroups||{};
  // Keep the existing groups and row indices stable as edits are added.
  sets.forEach((r,i)=>{
    const key=liftKey(r),group=added[i],last=groups.at(-1);
    if(group!==undefined)groups[group].rows.push({r,i});
    else if(last?.key===key)last.rows.push({r,i});
    else groups.push({key,rows:[{r,i}]})});
  return groups}
function historyEditGroupLayout({rows}){
  const first=rows[0].r,metricRows=isSourceMetricRow(first),records=metricRows?historyMetricRecords(first)||[]:[],
    showRir=metricRows?(historyHasStrengthMetrics(first)||historyHasRir(rows.map(item=>item.r))):true;
  return{metricRows,records,showRir,count:metricRows?records.length+(showRir?1:0):3}}
function sessionEditor(s,sets){
  const removed=new Set((historySelection.removedRowIndices||[]).map(Number));
  const addKey="history.edit.add_set",labels=root.RepForgeI18n?.STRINGS;
  const translated=labels&&!labels.en?.[addKey]?null:t(addKey);
  const addLabel=translated&&translated!==addKey?translated:"Add set";
  const lifts=historyEditGroups(sets).map((g,group)=>{
    const first=g.rows[0].r,name=shownName(first),layout=historyEditGroupLayout(g),
      {metricRows,records,showRir,count}=layout,
      exerciseId=first.performedLibraryId||first.performedMovementId||first.exerciseId||g.key,
      headerValues=metricRows?historyMetricHeader(records)+(showRir?`<span class="fx-col">${esc(t("stats.table.rir"))}</span>`:""):
        `<span class="fx-col">${esc(unitLabel())}</span><span class="fx-col">${esc(t("log.reps"))}</span><span class="fx-col">${esc(t("stats.table.rir"))}</span>`,
      header=`<div class="ledgerline__head histedit__cols"><span>${esc(t("log.set"))}</span>`+
        `<span class="ledgerline__vals edrow__vals${metricRows?" history-metric-grid":""}"${metricRows?` style="--history-metric-count:${count}"`:""}>${headerValues}</span><span></span></div>`;
    const rows=g.rows.map(row=>sessionEditRow(row,layout,removed.has(row.i))).join("");
    return`<section class="histlift histedit__lift" data-lift="${esc(g.key)}" data-history-exercise-id="${esc(exerciseId)}"><div class="histlift__head"><h3 class="histlift__name edgroup__name">${esc(name)}</h3></div>${header}${rows}<button type="button" class="text-link ed-add-set" data-ed-add-set="${group}">+ ${esc(addLabel)}</button></section>`}).join("");
  return`<div class="session session--edit histedit" data-editing="${esc(s.session)}" data-history-state="editing">`+
    `<p class="histedit__eyebrow" data-history-editing-heading tabindex="-1">${esc(t("history.editing_title"))}</p>`+
    `<h2 class="page-title histpage__title">${esc(dayLabel(s.day))}</h2>`+
    `<p class="histpage__lede" data-history-editing-status role="status" aria-live="polite">${esc(t("history.editing_status"))}</p>`+
    `<div class="histedit__date"><label class="sheetfield"><span class="sheetfield__cap">${esc(t("stats.table.date"))}</span>`+
    `<input class="sheetfield__input" data-ed="date" type="date" value="${esc(sets[0]?.date||s.date)}"></label></div>`+
    lifts+
    `<div class="edrisk"><button type="button" class="session__del" data-del="${esc(s.session)}">${esc(t("history.session.delete"))}</button></div>`+
    `<div class="histedit__bar workshelf"><button type="button" class="btn btn--steel" data-edcancel="1">${esc(t("history.edit.cancel"))}</button>`+
    `<button type="button" class="btn btn--cta btn--noarrow" data-edsave="${esc(s.session)}">${esc(t("history.edit.save"))}</button></div></div>`;
}

// The editor is a volatile projection. Its commit path validates the exact
// session fingerprint again while holding the durable-state lock, so an edit
// can never merge over a changed or deleted session.
async function saveSessionEdit(sid){
  if(historyPendingOperations.has(historySelection.operationId))return;
  const card=$(".session--edit[data-editing=\""+String(sid).replaceAll("\"","\\\"")+"\"]");if(!card)return;
  const parsed=historySessionFromWorkingCopy(card);
  if(parsed.error){historyMarkValidation(card,parsed.error);historyOutcome("edit_save","failure");return}
  if(!parsed.rows.length){toast(t("history.edit.keep_one"));historyOutcome("edit_save","failure");return}
  const proposed=parsed.rows,original=String(historySelection.sessionId)===String(sid)?historySelection.originalFingerprint:"";
  const desired=historySessionFingerprint(proposed);
  const operationId=uid();
  historySelection.desiredFingerprint=desired;
  historySelection.dirty=true;historySelection.operation="edit";historySelection.operationId=operationId;
  return withHistoryBusyButton(operationId,"[data-edsave]",async()=>{
    const result=original?await historyEditCommit(sid,proposed,original,operationId)
      :{ok:false,committed:false,settled:true,failed:true,code:"history_missing_fingerprint",revision:readRevision(state),localOk:false,idbOk:false};
    await historyFinishResult(result,"toast.session_updated","edit",operationId,proposed);
    return result})}

    return {
      buildIndex:buildHistoryIndex,
      indexFor:historyIndexFor,
      searchIndex:searchHistoryIndex,
      fingerprint:historySessionFingerprint,
      selection:()=>cloneSnapshot(historySelection),
      // The delete confirmation changes the page styling but keeps the session route.
      hasPushedPage:()=>historySelection.mode==="reading"||historySelection.mode==="deleting",
      renderWithSource:renderHistory,
      diagnostics:historyDiagnostics,
      render:renderHistory,
      startReading:historyStartReading,
      focusRead:historyFocusRead,
      startEditing:historyStartEditing,
      beginDelete:historyBeginDelete,
      cancelOperation:historyCancelOperation,
      reloadLatest:historyReloadLatest,
      retryEdit:historyRetryEdit,
      saveSessionEdit,
      deleteSession,
      isSearchOpen:isHistorySearchOpen,
      setSearchOpen:setHistorySearchOpen,
      clearSearch:clearHistorySearch,
      setQuery(value){histQuery=String(value??"");renderHistory(state.log,{searchChanged:true})},
      query:()=>histQuery,
      hasEditDraft(sid){
        const rows=historySessionRows(state.log,sid);
        return rows.length?!!readMatchingHistoryDraft(String(sid),historySessionFingerprint(rows),rows,{clearStale:false}):false},
      clearEditDraft:sid=>clearHistoryDraft(sid),
    };
  }
  root.RepForgeHistoryUi={create:createHistoryUi,frequency:historyFrequency,weekGroups:historyWeekGroups};
})(typeof globalThis!=="undefined"?globalThis:this);
