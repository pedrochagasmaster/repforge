/* Focus workout shelf and card presentation (Plan 088). */
(function (root, create) {
  root.TauriferFocusShelfUi = Object.freeze({ create });
})(window, /** @param {FocusShelfHost} host */ function create(host) {
  "use strict";
  const {esc, t, dead, fmt, draftSetAt, metricLabel, partialOptionLabel, unitLabel, effortLabel,
    partialCount, pendingFieldValue, metricTextValue, shelfText, metricTargetText, metricDisplayUnit,
    shelfTouched, focusMetricDefinitions, setLoadExerciseId, shelfLoadStep, focusList, tp,
    hasPendingField, metricWheelKind, performedRepsHtml, effortPopHtml, stageTokens, setLoadLadderKg,
    ladderPad, partialPage, focusActiveSet, preludeView, focusDoneSets, focusIsFresh,
    normalFinishIssues, focusCanAddSet, shelfFor, setFieldVals, lastSetCarry, liveSetTargets, partialsSpoken,
    partialSuffixHtml, parseDec, beatsOn, METRIC_FIELD_SEMANTICS,
    exerciseDisplayName, sessionExercise, draftSkippedExerciseIds, exercises, lastExerciseNote,
    focusCue, focusPlateBarKg, focusPlateText, focusSlotHtml, warmupStepFacts, warmupLoadText,
    focusExMeta, noRepPrescription, exerciseActionIcon, draftCommittedSetKeys, sessionSetCount,
    fmtLoad, warmupEarlierLiftInfo, warmupFieldText, warmupLadder, warmupLoadExerciseId,
    recommendation, last, $, $$, focusCard, fmtPlain, ladderNeighbour, editWarmupField,
    effortStage, effortForRir, repsLeftChip, readLogRow, PER_SIDE_LOAD_SEMANTICS,
    focusLoggedCount, focusLedgerExpanded, focusLedgerFoldCount, term, isEffortMode, focusTargetEffort,
    ledgerSetIsWarmup, maxSetResultHtml, restState}=host;

  /** The disclosure's words: the count and the word sit in their own spans, so each reads as the figure and the catalog
   *  plural it is.
   * @param {number} count
   */
  function focusLedgerMoreLabel(count){
    return `<span>${esc(t("focus.ex_done_sets",{n:"\u0000",sets:"\u0001"})).replace("\u0000",`<span>${count}</span>`).replace("\u0001",`<span>${esc(tp(count,"earlier set"))}</span>`)}</span>`+
      `<span class="icon-mask icon-mask--sm icon-mask--chev-down ledger__chev" aria-hidden="true"></span>`}
  /** Drawn whenever there are logged rows to fold, and hidden while none are: the measurement shows it without a render.
   * @param {FocusShelfExercise} ex
   * @param {{peek?: boolean}} [options]
   */
  function focusLedgerToggleHtml(ex,{peek=false}={}){
    if(!focusLoggedCount(ex)||focusActiveSet(ex)===0)return"";
    const open=focusLedgerExpanded(ex,peek),count=open?focusLedgerFoldedCount(ex.id):focusLedgerFoldCount(ex,peek);
    return `<button type="button" class="ledger__more"${peek?dead():` data-ledgermore`}${count?"":" hidden"} aria-expanded="${open?"true":"false"}" aria-controls="ledger_${esc(ex.id)}">`+
      `${focusLedgerMoreLabel(count)}</button>`}
  /** What a metric fills in the ledger: the load or the reps by its semantic, a time or a distance by its unit, which
   *  covers the per-side kinds too.
   * @param {{semantic?: string, unit?: string} | null | undefined} metric
   */
  const ledgerKind=metric=>METRIC_FIELD_SEMANTICS.load.includes(metric?.semantic??"")?"load"
    :METRIC_FIELD_SEMANTICS.reps.includes(metric?.semantic??"")?"reps"
      :metric?.unit==="seconds"?"time":metric?.unit==="metres"?"distance":null;
  /** @type {FocusLedgerColumns} */
  const REP_COLUMNS=Object.freeze(["load","reps"]);
  /** The two value columns a set's metrics ask for, before effort. Anything with reps, with no metrics, or with neither
   *  time nor distance is the load and reps table. An empty column holds its place.
   * @param {readonly ({semantic?: string, unit?: string} | null)[] | null | undefined} definitions
   * @returns {FocusLedgerColumns}
   */
  function ledgerColumns(definitions){
    const kinds=new Set((definitions||[]).map(ledgerKind));
    const time=kinds.has("time"),distance=kinds.has("distance");
    if(kinds.has("reps")||!(time||distance))return REP_COLUMNS;
    if(time&&distance)return["time","distance"];
    return[kinds.has("load")?"load":null,time?"time":"distance"]}
  /** The columns of the exercise being done now: the first set still to do, else the last of the live movement, else
   *  the first set.
   * @param {FocusShelfExercise} ex
   */
  function ledgerTableColumns(ex){
    let live=null;
    for(let n=1;n<=sessionSetCount(ex);n++){
      const set=draftSetAt(ex.id,n,true);
      if(!set)continue;
      live=set;
      if(set.completion==="pending")break}
    return ledgerColumns((live||draftSetAt(ex.id,1))?.programmed?.metrics)}
  /** A set's time or distance as the entry field and the ledger both show it: what was typed, else the value logged or
   *  carried from above, else the target. `display` is the typed or stored value, without the target.
   * @param {FocusShelfExercise} ex @param {number} n @param {FocusShelfMetric} metric @param {FocusShelfSet} set
   * @param {FocusShelfCarry | null} carry
   */
  function shelfMetricValue(ex,n,metric,set,carry){
    // Pending overlay/recovery values are already display text; carry and draft values are canonical metric values.
    const raw=carry?.metrics?.[metric.id]?.value??set.edited.metrics?.[metric.id]??"";
    const display=pendingFieldValue(`${ex.id}_${n}_metric_${metric.id}`)??metricTextValue(raw,metric);
    const target=metricTargetText(liveSetTargets(ex.id,set)?.[metric.semantic]);
    return{display,target,shown:display!==""?shelfText(display):target}}
  /** A time or distance figure with its unit, which the ledger's header can lose when the card is compact.
   * @param {FocusShelfMetric} metric @param {string} text
   */
  const ledgerAmountText=(metric,text)=>text?`${text}\u00a0${metricDisplayUnit(metric)}`:"—";
  /** The value cells of one ledger row. A row of another kind of movement than the table's (logged before a swap) says
   *  its own words in one cell across both columns.
   * @param {FocusShelfExercise} ex @param {number} n @param {FocusLedgerRowValues} vals
   * @param {FocusLedgerCellOptions} options
   */
  function ledgerValueCells(ex,n,vals,{columns,own,carry,soft,unlogged}){
    const set=draftSetAt(ex.id,n),definitions=focusMetricDefinitions(ex.id,n);
    const reps=performedRepsHtml(vals.reps,partialCount(set));
    /** @param {FocusLedgerColumn} kind */
    const metricFor=kind=>definitions.find(item=>ledgerKind(item)===kind);
    /** @param {FocusShelfMetric} metric @param {string} kind */
    const amount=(metric,kind)=>`<span class="visually-hidden">${esc(metricLabel(metric))}: </span>`+
      `<span data-lv="${kind}">${esc(ledgerAmountText(metric,set?shelfMetricValue(ex,n,metric,set,carry).shown:""))}</span>`;
    if(own.join()!==columns.join()){
      const loaded=!definitions.length||!!metricFor("load");
      const load=loaded?`<span data-lv="load">${esc(vals.load||"—")}</span> ${esc(unitLabel())}`:"";
      /** @param {FocusLedgerColumn} kind */
      const part=kind=>{
        if(kind==="load")return load;
        if(kind==="reps"){
          const count=`<span data-lv="reps">${reps}</span>`;
          return load?count:esc(t(String(vals.reps)==="1"?"prelude.reps.one":"prelude.reps.many",{n:"\u0000"})).replace("\u0000",count)}
        const metric=kind&&metricFor(kind);
        return metric?amount(metric,/** @type {string} */ (kind)):""};
      const text=own.map(part).filter(Boolean).join(own[0]==="time"?" · ":" × ");
      return `<span class="fx-col fx-col--own${unlogged?" is-soft":""}">${text}</span>`}
    return columns.map(kind=>{
      if(!kind)return `<span class="fx-col" aria-hidden="true"></span>`;
      if(kind==="load")return `<span class="fx-col${soft("load")}" data-lv="load">${esc(vals.load||"—")}</span>`;
      if(kind==="reps")return `<span class="fx-col${soft("reps")}" data-lv="reps">${reps}</span>`;
      const metric=metricFor(kind);
      return `<span class="fx-col${metric?soft("metrics",metric.id):""}">${metric?amount(metric,kind):"—"}</span>`}).join("")}
  /** The ledger: one row per set. Logged sets read back and reopen on a tap, the
   *  set being worked on (or corrected) wears the open ring, and the sets still
   *  to do show their targets in soft ink. The second line of every row is the
   *  previous session's matching set. Collapsed (layout D), only the open set and
   *  the next one to do are drawn. */
  /** The ledger's effort column is named for the app's stage; each row still reads in the vocabulary it was logged in.
   * @param {boolean} peek
   */
  function effortColumnHead(peek){
    const stage=effortStage();
    return stage==="a"?(peek?esc(t("log.effort")):term("Effort")):esc(t("focus.col.left"))}
  /** @type {FocusLedgerHtml} */
  function focusLedgerHtml(ex,r,draft,prev,{peek=false}){
    const columns=ledgerTableColumns(ex);
    const titles={load:unitLabel(),reps:t("log.reps"),time:t("focus.metric.duration_seconds"),distance:t("focus.metric.distance_short_meters")};
    const head=`<div class="ledgerline__head"><span>${esc(t("log.set"))}</span><span class="ledgerline__vals${columns===REP_COLUMNS?"":" ledgerline__vals--metrics"}">`+
      columns.map(kind=>kind?`<span class="fx-col">${esc(titles[kind])}</span>`:`<span class="fx-col" aria-hidden="true"></span>`).join("")+
      `<span class="fx-col">${effortColumnHead(peek)}</span></span></div>`;
    return head+focusLedgerToggleHtml(ex,{peek})+
      `<div class="ledger__rows" id="ledger_${esc(ex.id)}">${focusLedgerRowsHtml(ex,r,draft,prev,{peek})}</div>`}
  /** @type {FocusLedgerHtml} */
  function focusLedgerRowsHtml(ex,r,draft,prev,{peek=false}){
    const prelude=preludeView(ex),preludeWarm=prelude?.stage==="warm"&&!(host.focusEdit&&host.focusEdit.exId===ex.id);
    const active=focusActiveSet(ex);
    const editN=host.focusEdit&&host.focusEdit.exId===ex.id?host.focusEdit.n:0;
    const freshN=focusIsFresh(ex,peek)?host.focusLoggedOrdinal:0;
    const expanded=focusLedgerExpanded(ex,peek),columns=ledgerTableColumns(ex);
    let folded=focusLedgerFoldCount(ex,peek);
    const rows=[],committedSets=draftCommittedSetKeys();
    for(let n=1;n<=sessionSetCount(ex);n++){
      const key=`${ex.id}_${n}`;
      const done=committedSets.has(key)&&n!==editN;
      // Every set still to come is listed (owner, 2026-11-22): showing only the next one left an unexplained gap above
      // Next whenever a later set was hidden. Logged sets still fold behind the disclosure; what passes the window scrolls.
      const fold=!expanded&&done&&folded-->0;
      const open=n===active&&!preludeWarm;
      const vals=focusRowVals(ex,n,r,draft,prev);
      const set=draftSetAt(ex.id,n),own=set?ledgerColumns(set.programmed.metrics):columns,mixed=own.join()!==columns.join();
      // A set of another kind of movement names itself: the previous session's line belongs to the exercise done now.
      const performed=set?.correction?.performed||set?.performed;
      // A movement's name is too long for the place beside the values, so it reads under them like a long line.
      const prevLine=mixed?(performed?`<span class="ledgerline__prevset ledgerline__prevset--long">${esc(exerciseDisplayName(performed))}</span>`:"")
        :focusPrevLine(prev.find(x=>x.set===n));
      const touched=open||done?shelfTouched(ex.id,n):{};
      /** @param {"load" | "reps" | "rir"} field */
      const soft=field=>!done&&!(field==="rir"?touched.effort:touched[field])?" is-soft":"";
      // An unlogged row reads its target effort, unless it carries the set logged above it (#569): then its RIR is carried
      // with its load and reps, so every unlogged set shows the same values (owner report, 2026-11-03).
      const carry=!open&&!done?lastSetCarry(ex.id,n,r):null;
      const rirText=!done&&!peek&&draftSetAt(ex.id,n)?.calibration?(isEffortMode()?effortLabel("max"):"0")
        :open||done||carry?.fields?.rir||carry?.fields?.effort?vals.eff:focusTargetEffort(ex);
      const idx=done?`<span class="fx-check" aria-hidden="true"></span>`
        :!peek&&ledgerSetIsWarmup(ex.id,n)?`<span aria-hidden="true">${esc(t("ledger.set.warmup"))}</span><span class="visually-hidden">${esc(t("ex.actions.role_warmup"))}</span>`:n;
      const cells=`<span class="ledgerline__idx"${open?" data-state-mark":""}>${idx}</span>`+
        `<span class="ledgerline__vals${mixed||columns!==REP_COLUMNS?" ledgerline__vals--metrics":""}">`+
        ledgerValueCells(ex,n,vals,{columns,own,carry:done?null:lastSetCarry(ex.id,n,r),unlogged:!open&&!done,
          soft:(field,id)=>open||done?(!done&&!(id?touched.metrics?.[id]:touched[field])?" is-soft":""):" is-soft"})+
        `<span class="fx-col${open||done?soft("rir"):" is-soft"}" data-lv="rir">${esc(rirText)}</span></span>`+
        (prevLine?`<small class="ledgerline__prev">${prevLine}</small>`:"");
      // A max set reads as one while it is pending, and its logged row compares the guess with the reps (Plan 077).
      const maxSet=peek?null:draftSetAt(ex.id,n);
      const extra=!maxSet?.calibration?"":done?maxSetResultHtml(maxSet,r)
        :`<small class="ledgerline__tag">${esc(t("maxset.tag",{n:maxSet.calibration.predictedReps}))}</small>`;
      const cls=`ledgerline${prevLine||extra?" ledgerline--two":""}${open?" ledgerline--open":""}${n===freshN?" is-fresh":""}`;
      if(done)rows.push(`<button type="button" class="${cls}" data-ldone${fold?" hidden":""}${peek?dead()
        :` data-editex="${esc(ex.id)}" data-editn="${n}" aria-label="${esc(t("focus.edit_set_aria",{n}))}"`}>${cells}${extra}</button>`+
        (fold?"":lastRepSlowHtml(ex,n,peek)));
      else rows.push(`<div class="${cls}"${n===editN?' aria-current="true"':""} data-lrow="${n}">${cells}${extra}</div>`)}
    if(prelude?.stage==="summary")rows.unshift(preludeSummaryRowHtml(prelude,{peek}));
    return rows.join("")}
  /** "Was the last rep slow?" (Plan 077, OD-25; owner: on the last set of each exercise only). A quiet line under that
   *  set's row while its rest runs, never on the shelf, so it can't slow logging; one tap answers, and the answer stays
   *  as a word that a second tap takes back. A max set is never asked: it went to failure.
   * @param {FocusShelfExercise} ex
   * @param {number} n
   * @param {boolean} peek
   */
  function lastRepSlowHtml(ex,n,peek){
    if(peek||host.slowRepTaps===false||!host.activeWorkoutDraft)return"";
    const de=host.activeWorkoutDraft.exercises?.[ex.id];if(!de||de.status!=="active")return"";
    const set=de.setOrder.map(id=>de.sets[id]).filter(item=>item.role==="working").at(-1);
    if(!set||set.ordinal!==n||set.completion==="pending"||set.calibration)return"";
    // A plank or a carry has no last rep to ask about.
    const metrics=set.programmed?.metrics;
    if(metrics?.length&&!metrics.some(metric=>ledgerKind(metric)==="reps"))return"";
    const key=`${ex.id}_${n}`,answer=set.completion.lastRepSlow,q=t("focus.slow.q");
    if(typeof answer==="boolean"){
      const word=t(answer?"focus.slow.yes":"focus.slow.no");
      return `<div class="ledgerslow"><span class="ledgerslow__q" aria-hidden="true">${esc(q)}</span>`+
        `<button type="button" class="ledgerslow__pill" data-slowclear="${esc(key)}" aria-pressed="true" aria-label="${esc(t("focus.slow.clear_aria",{answer:word}))}">${esc(word)}</button></div>`}
    const rv=restState();if(!(rv.active&&rv.exerciseId===ex.id))return"";
    return `<div class="ledgerslow" role="group" aria-label="${esc(q)}"><span class="ledgerslow__q" aria-hidden="true">${esc(q)}</span>`+
      `<button type="button" class="ledgerslow__pill" data-slow="${esc(key)}" data-v="1">${esc(t("focus.slow.yes"))}</button>`+
      `<button type="button" class="ledgerslow__pill" data-slow="${esc(key)}" data-v="0">${esc(t("focus.slow.no"))}</button></div>`}

  /** How a logged set reads back in the ledger.
   * @param {FocusShelfExercise} ex
   * @param {number} n
   * @param {unknown} r
   * @param {unknown} draft
   * @param {unknown} prev
   */
  function focusRowVals(ex,n,r,draft,prev){
    const{kgVal,repsVal,numericEffort,effortVal,stage,unsure}=setFieldVals(ex,n,r,draft,prev);
    const load=(()=>{const v=parseDec(kgVal);return Number.isFinite(v)?fmt(v):kgVal})();
    // A set reads back in the vocabulary it was logged in — a word as that word, never as the RIR it maps to.
    const eff=unsure?effortLabel("unsure"):stage==="a"?effortLabel(effortVal):numericEffort.text||"—";
    return{load,reps:String(repsVal),eff}}

  /** The previous session's matching set, as the second line of a ledger row.
   * @param {FocusLedgerHistoryRow | null | undefined} x
   */
  function focusPrevLine(x){
    if(!x)return"";
    // The last session's effort in the stage's own words: a word, reps left, or RIR.
    const stage=effortStage(),count=partialCount(x),ending=x.rir==null||x.rir===""?"norir":stage==="a"?"effort":count?"left":"rir";
    const left=x.rir==null||x.rir===""?"":effortLabel(repsLeftChip(x.rir));
    // The set and its effort are two short lines beside the values: the catalog's own separator divides them, and stays in
    // the text. A set that names its side, or reads two figures, is too long for that place and reads as one line under them.
    /** @param {string} html @param {boolean} long */
    const split=(html,long)=>{const at=html.lastIndexOf(" · ");
      return at<0?html:`<span class="ledgerline__prevset${long?" ledgerline__prevset--long":""}">${html.slice(0,at)}</span><span class="ledgerline__prevsep"> · </span>${html.slice(at+3)}`};
    const projection=readLogRow(x),definitions=Array.isArray(x.metricDefinitions)?x.metricDefinitions:[];
    const columns=ledgerColumns(definitions);
    if(columns!==REP_COLUMNS){
      /** @param {FocusLedgerColumn} kind */
      const figure=kind=>{
        const metric=/** @type {FocusShelfMetric} */ (definitions.find(item=>ledgerKind(item)===kind));
        const raw=x.metricValues?.find(item=>item.metricId===metric.id)?.value??"";
        const text=shelfText(metricTextValue(raw,metric));
        const value=text===""?"—":kind==="load"?`${fmtLoad(Number(raw))} ${unitLabel()}`:ledgerAmountText(metric,text);
        return value+(/PerSide/.test(metric.semantic)?` ${t("focus.per_side")}`:"")};
      const figures=columns.filter(Boolean),values=figures.map(figure).join(columns[0]==="load"?" × ":" · ");
      const long=figures.length>1||definitions.some(metric=>/PerSide/.test(metric?.semantic??""));
      // Partials need reps, so a set without them has no "left" ending.
      return split(esc(ending==="norir"?t("focus.prev_line.metrics.norir",{values})
        :ending==="effort"?t("focus.prev_line.metrics.effort",{values,effort:effortLabel(effortForRir(x.rir))})
          :t("focus.prev_line.metrics.rir",{values,rir:fmt(x.rir)})),long)}
    const hasSideLoad=definitions.some(metric=>PER_SIDE_LOAD_SEMANTICS.has(metric?.semantic));
    const hasSideReps=definitions.some(metric=>metric?.semantic==="repsPerSide");
    const hasTotalLoad=definitions.some(metric=>metric?.semantic==="loadKg");
    const family=hasSideLoad&&hasSideReps?"both_per_side":hasSideLoad?"per_side_load"
      :hasSideReps&&hasTotalLoad?"total_load_reps_per_side"
        :hasSideReps?"bodyweight_reps_per_side":null;
    const full=projection.reps??x.reps,reps=count?"\u0000":full;
    /** @param {string} key @param {Record<string, unknown>} vars */
    const format=(key,vars)=>{
      const text=t(key,{...vars,reps});
      return split(esc(text).replace("\u0000",performedRepsHtml(full,count)),!!family)};
    if(family){
      return format(`focus.prev_line.${family}.${ending}`,{
        load:fmtLoad(projection.load),unit:unitLabel(),
        rir:fmt(x.rir),effort:effortLabel(effortForRir(x.rir)),left})}
    const load=fmtLoad(projection.load??x.load);
    if(ending==="norir")return format("focus.prev_line_norir",{load});
    return ending==="effort"?format("focus.prev_line_effort",{load,effort:effortLabel(effortForRir(x.rir))})
      :ending==="left"?format("focus.prev_line_left",{load,left}):format("focus.prev_line",{load,rir:fmt(x.rir)})}

  // @ci-domain workout,session
  /** @param {HTMLElement} button */
  function stepWarmupPad(button){
    const[exId,metricId]=String(button?.dataset?.wuStep||"").split(":"),kind=button?.dataset?.wuKind,dir=Number(button?.dataset?.dir)||0;
    const input=/** @type {HTMLInputElement | null} */ ($(`input[data-wk="${CSS.escape(exId)}:${CSS.escape(metricId)}"]`));if(!input)return false;
    const before=input.value,current=parseDec(before)||0;
    let next;
    if(kind==="reps")next=fmtPlain(Math.max(1,current+dir));
    else{
      const de=host.activeWorkoutDraft?.exercises?.[exId],ladder=de?warmupLadder(de):null;
      const step=parseDec(shelfLoadStep(warmupLoadExerciseId(de)))||1;
      next=fmtPlain(ladder?ladderNeighbour(ladder,current,dir):Math.max(0,Math.round((current+step*dir)*100)/100))}
    if(next===before)return false;
    input.value=next;
    const el=input.closest(".shelf__field")?.querySelector(".shelf__val");
    if(el)el.textContent=shelfText(input.value);
    editWarmupField(input);
    return true}

  /** A dumbbell lift's pads follow its load field as it changes, as the working shelf's do. */
  /** @param {HTMLInputElement} input */
  function syncWarmupLadderPads(input){
    const[exId,metricId]=String(input?.dataset?.wk||"").split(":"),de=host.activeWorkoutDraft?.exercises?.[exId],ladder=de?warmupLadder(de):null;
    if(!ladder||input.dataset.wuKind!=="load")return;
    const value=parseDec(input.value);
    $$(`.stepbtn[data-wu-step="${CSS.escape(`${exId}:${metricId}`)}"]`).forEach(button=>{
      const view=ladderPad(ladder,value,Number(button.dataset.dir),unitLabel());
      button.textContent=view.text;/** @type {HTMLButtonElement} */ (button).disabled=view.off})}

  /** The step's plate hint, only while its load is the suggested one and the policy has an exact decomposition. */
  /** @param {FocusWarmupView} view @param {FocusWarmupStep} step */
  function warmupPlateText(view,step){
    const item=step.suggested||(view.plan?.suggestions||[])[step.index??-1];
    const plates=item?.platesPerSideKg;
    if(!item||!Array.isArray(plates)||!Number.isFinite(step.loadKg)||Math.abs(item.loadKg-step.loadKg)>1e-6)return"";
    if(!plates.length)return t("prelude.plate_empty");
    return t("prelude.plate_side",{plates:plates.map(kg=>fmtLoad(kg)).join(" + ")})}

  /** @param {FocusWarmupView} view */
  function preludeEvidenceHtml(view){
    const ex=view.ex,hasWork=(view.plan.workLoadKg??0)>0,load=fmtLoad(view.plan.workLoadKg||0),unit=unitLabel(),reason=view.plan.reason;
    const lift=exerciseDisplayName(ex);
    // A step the lifter added, or a lift with no work load to aim at, gets the plain instruction without a target.
    if(view.steps[view.current]?.step?.source==="manual"||!hasWork)return esc(t(hasWork?"prelude.cue.baseline":"prelude.cue.plain",{load,unit}));
    if(reason==="learned")return esc(t("prelude.cue.learned",{lift,load,unit}));
    if(reason==="already-warm"){
      const earlier=warmupEarlierLiftInfo(view);
      return esc(t("prelude.cue.warm",{muscle:earlier.muscle,lift:earlier.name}))}
    if(reason==="suppressed")return esc(t("prelude.cue.suppressed"));
    return esc(t("prelude.cue.baseline",{load,unit}))}

  /** @param {FocusWarmupView} view */
  function preludeRailHtml(view){
    // A reps-only lift has no load to climb: there is no rail.
    if(!view.steps[view.current]?.loadMetric)return"";
    const work=view.plan.workLoadKg??0;
    if(!(work>0))return"";
    const unit=unitLabel();
    const items=view.steps.map((step,index)=>{
      const cls=step.done?" is-done":index===view.current?" is-now":"";
      const load=warmupLoadText(step.loadKg);
      const key=step.done?"prelude.rail.done":index===view.current?"prelude.rail.now":"prelude.rail.upcoming";
      return `<li class="fx-rail__step${cls}"${index===view.current?' aria-current="step"':""}><span class="fx-rail__dot" aria-hidden="true"></span>`+
        `<span class="fx-rail__v" aria-hidden="true">${esc(load)}</span><span class="visually-hidden">${esc(t(key,{load,unit}))}</span></li>`}).join("");
    const target=warmupLoadText(work);
    return `<ol class="fx-rail" aria-label="${esc(t("prelude.rail.name"))}">${items}<li class="fx-rail__step fx-rail__step--work">`+
      `<span class="fx-rail__dot" aria-hidden="true"></span><span class="fx-rail__v" aria-hidden="true">${esc(target)}</span>`+
      `<span class="visually-hidden">${esc(t("prelude.rail.work",{load:target,unit}))}</span></li></ol>`}
  /** A cue sentence with its figure (the catalog's `\u0000` slot) set apart: the words before it are a small lead, then
   *  the figure and its unit on their own line. The text and its order are the catalog's, for copy and assistive
   *  technology.
   * @param {string} sentence
   * @param {string} figureHtml
   */
  function cueFigureHtml(sentence,figureHtml){
    const [lead,tail]=sentence.split("\u0000");
    return `${esc(lead)}<span class="fx-cue__figure">${figureHtml}${esc(tail)}</span>`}
  /** The cue while the warm-up is the next thing to do: the hero, the rail, where the lifter stands, and the way to skip. */
  /** @param {FocusWarmupView} view @param {{peek: boolean}} options */
  function preludeCueHtml(view,{peek}){
    const step=view.steps[view.current],unit=unitLabel(),load=warmupLoadText(step.loadKg);
    const reps=Number.isFinite(step.reps)?t(step.reps===1?"prelude.reps.one":"prelude.reps.many",{n:fmt(step.reps)}):"";
    // A reps-only step is told by its reps; a loaded one by its load, with the reps and plates under it.
    const sentence=step.loadMetric?cueFigureHtml(t("prelude.cue",{load:"\u0000",unit}),`<b class="fx-cue__load">${esc(load)}</b>`)
      :esc(t("prelude.cue_reps",{reps:"\u0000"})).replace("\u0000",`<b class="fx-cue__load">${esc(reps)}</b>`);
    const plates=step.loadMetric?warmupPlateText(view,step):"",line=!step.loadMetric?"":plates?t("prelude.rep_line",{reps,plates}):reps;
    const total=view.steps.length,at=view.current+1;
    const work=view.plan.workLoadKg??0;
    const standing=work>0&&step.loadMetric?t("prelude.standing",{step:at,total,load:warmupLoadText(work),unit})
      :t("prelude.standing_plain",{step:at,total});
    /** @param {string} id */
    const attrs=id=>peek?dead():` data-wu-${id}="${esc(view.ex.id)}"`;
    return `<div class="fx-cue is-now fx-cue--warm"><p class="fx-cue__l1">${sentence}</p>`+
      (line?`<p class="fx-cue__l2">${esc(line)}</p>`:"")+preludeRailHtml(view)+
      `<div class="fx-cue__standrow"><p class="fx-cue__standing">${esc(standing)}</p>`+
      `<button type="button" class="text-link fx-cue__skip"${attrs("skip")}>${esc(t("prelude.skip"))}</button></div>`+
      `<p class="fx-cue__evidence">${preludeEvidenceHtml(view)} <button type="button" class="text-link focus-ex__why fx-cue__why"${attrs("why")} aria-label="${esc(t("prelude.why.open_aria"))}">${esc(t("focus.evidence.why"))}</button></p></div>`}

  /** @param {FocusWarmupView} view */
  function warmupSelectedField(view){
    /** @param {string} kind */
    const has=kind=>!!(kind==="load"?view.steps[view.current]?.loadMetric:view.steps[view.current]?.repsMetric);
    const asked=host.warmupUi.exId===view.ex.id?host.warmupUi.field:"load";
    return has(asked)?asked:has("load")?"load":"reps"}
  /** @param {FocusWarmupView} view @param {FocusWarmupField} kind @param {{peek: boolean}} options */
  function preludeFieldHtml(view,kind,{peek}){
    const step=view.steps[view.current],metric=kind==="load"?step.loadMetric:step.repsMetric;
    if(!metric)return"";
    const unit=kind==="load"?metricDisplayUnit(metric):"",label=`${metricLabel(metric)}${unit?`, ${unit}`:""}`;
    const short=metricLabel(metric),shown=shelfText(warmupFieldText(step,kind));
    const selected=warmupSelectedField(view)===kind,live=selected&&host.warmupUi.editing&&!peek;
    const cls=`shelf__field${selected?" is-sel":""}${live?" is-editing":""}`;
    const face=shelfFaceHtml(short,label,shown,unit);
    if(peek)return `<div class="${cls}"><span class="shelf__fieldbtn">${face}</span></div>`;
    const hint=selected?` aria-label="${esc(`${label} ${shown||"—"}, ${t("focus.field.picker_hint")}`)}"`:"";
    return `<div class="${cls}" data-field="${kind}" data-wu-fieldwrap="${kind}"><button type="button" class="shelf__fieldbtn" data-wu-field="${kind}" data-wu-ex="${esc(view.ex.id)}" aria-pressed="${selected?"true":"false"}"${hint}>${face}</button>`+
      `<input class="shelf__input" data-wk="${esc(view.ex.id)}:${esc(metric.id)}" data-wu-kind="${kind}" type="text" inputmode="${kind==="reps"?"numeric":"decimal"}" enterkeyhint="next" aria-label="${esc(label)}" autocomplete="off" value="${esc(warmupFieldText(step,kind))}"${live?"":' tabindex="-1" aria-hidden="true"'}>`+
      `${live?`<span class="shelf__lab shelf__lab--edit" aria-hidden="true">${esc(short)}</span>`:""}</div>`}
  /** @param {FocusWarmupView} view @param {{peek: boolean}} options */
  function preludePadsHtml(view,{peek}){
    const step=view.steps[view.current],kind=warmupSelectedField(view),metric=kind==="load"?step.loadMetric:step.repsMetric;
    const ladder=kind==="load"?warmupLadder(view.de):null;
    const exerciseId=warmupLoadExerciseId(view.de)||view.ex?.libraryId||null;
    /** @param {number} dir */
    const pad=dir=>{
      // A dumbbell lift's pads say how far the next rung is, as the working shelf's do.
      const view_=ladder?ladderPad(ladder,parseDec(warmupFieldText(step,"load")),dir,unitLabel()):null;
      const text=kind==="reps"?t("focus.shelf.pad_reps",{sign:dir>0?"+":"−"})
        :view_?view_.text:t("focus.shelf.pad_load",{sign:dir>0?"+":"−",step:shelfLoadStep(exerciseId),unit:unitLabel()});
      return `<button type="button" class="stepbtn shelf__pad"${peek?dead():` data-wu-step="${esc(view.ex.id)}:${esc(/** @type {FocusShelfMetric} */ (metric).id)}" data-wu-kind="${kind}" data-dir="${dir}"${view_?.off?" disabled":""}`}>${esc(text)}</button>`};
    return `<div class="shelf__pads">${pad(-1)}${pad(1)}</div>`}
  /** @param {FocusWarmupView} view */
  function preludeCtaText(view){
    const next=view.steps.slice(view.current+1).find(step=>!step.done);
    if(!next)return t("prelude.cta.work");
    return next.loadMetric?t("prelude.cta.next",{load:warmupLoadText(next.loadKg),unit:unitLabel()}):t("prelude.cta.next_reps",{reps:fmt(next.reps)})}
  /** @param {FocusWarmupView} view @param {{peek: boolean}} options */
  function preludeShelfHtml(view,{peek}){
    const label=preludeCtaText(view);
    const step=view.steps[view.current],stepToken=step?.stepId||`idx:${view.current}`;
    return `<div class="focus-shelf workshelf is-prelude" role="region" aria-label="${esc(label)}"><div class="shelf__fields ${step.loadMetric?"shelf__fields--two":"shelf__fields--one"}">`+
      `${preludeFieldHtml(view,"load",{peek})}${preludeFieldHtml(view,"reps",{peek})}</div>${preludePadsHtml(view,{peek})}`+
      `<button type="button" class="btn btn--cta btn--noarrow saveset"${peek?dead():` data-wu-log="${esc(view.ex.id)}" data-wu-step="${esc(stepToken)}"`}>${esc(label)}</button></div>`}

  // @ci-domain workout,session
  /** The one quiet W row above the work: the logged loads in order, and that they do not count. */
  /** @param {{logged: readonly unknown[]}} view @param {{peek: boolean}} options */
  function preludeSummaryRowHtml(view,options){
    const facts=view.logged.map(step=>warmupStepFacts(step,null)),unit=unitLabel();
    // A reps-only warm-up is listed by its reps.
    const loaded=facts.every(item=>item.loadMetric),list=facts.map(item=>loaded?warmupLoadText(item.loadKg):fmt(item.reps));
    const vals=loaded?t("prelude.row.vals",{loads:list.join(" · "),unit}):t("prelude.row.vals_reps",{reps:list.join(" · ")});
    const spoken=loaded?t("prelude.row.spoken",{loads:list.join(", "),unit}):t("prelude.row.spoken_reps",{reps:list.join(", ")});
    return `<div class="ledgerline ledgerline--warmup"><span class="ledgerline__idx" aria-hidden="true"><span class="ledger__w">${esc(t("ledger.set.warmup"))}</span></span>`+
      `<span class="ledgerline__vals ledgerline__vals--wide" aria-hidden="true">${esc(vals)}</span>`+
      `<span class="visually-hidden">${esc(spoken)}</span></div>`}
  /** "No warm-ups suggested" with Why? and Add one, when three skips have paused the suggestion. */
  /** @param {{ex: FocusShelfExercise}} view @param {{peek: boolean}} options */
  function preludeQuietRowHtml(view,{peek}){
    const attrs=/** @param {string} id */ id=>peek?dead():` data-wu-${id}="${esc(view.ex.id)}"`;
    return `<div class="fx-prelude-none"><span class="fx-prelude-none__label">${esc(t("prelude.none"))}</span><span class="fx-prelude-none__acts">`+
      `<button type="button" class="text-link"${attrs("why")} aria-label="${esc(t("prelude.why.open_aria"))}">${esc(t("focus.evidence.why"))}</button>`+
      `<button type="button" class="text-link"${attrs("add")}>${esc(t("prelude.none.add"))}</button></span></div>`}

  // @ci-domain workout,session
  /** @param {FocusShelfExercise} ex @param {number} n @param {FocusShelfMetric} metric @param {FocusShelfSet} set @param {FocusShelfFieldOptions & {carry: FocusShelfCarry | null, grouped?: boolean}} options */
  function shelfMetricFieldHtml(ex,n,metric,set,{ui,touched,peek,carry,grouped=false}){
    const key=`${ex.id}_${n}`,fieldId=`metric_${metric.id}`,inputKey=`${key}_${fieldId}`,selected=ui.field===fieldId;
    const live=selected&&ui.editing&&!peek;
    // A value carried from the set logged above fills the field (and the input the pads step from) while it stays untouched.
    const{display,target,shown}=shelfMetricValue(ex,n,metric,set,carry);
    // The name says it all ("Load per side, kg"); the tile shows the short label, the unit beside the value, and a
    // per-side pair says "Per side" once above its group (Plan 075 phase 5 addendum).
    const unit=metricDisplayUnit(metric);
    const label=`${metricLabel(metric)}${unit?`, ${unit}`:""}`;
    const name=`${label}, ${t("focus.set_label",{n})}`;
    const soft=!touched.metrics?.[metric.id]&&!hasPendingField(inputKey);
    const cls=`shelf__field${selected?" is-sel":""}${soft?" is-untouched":""}${live?" is-editing":""}`;
    const short=grouped?shelfShortLabel(metric):metricLabel(metric);
    const face=shelfFaceHtml(short,label,shown,unit);
    if(peek)return `<div class="${cls}" data-field="metric" data-metric="${esc(metric.id)}"><span class="shelf__fieldbtn">${face}</span></div>`;
    // A selected Load or Reps field's name gains the picker hint: a second tap opens the wheel (ADR 0023 choice 8).
    const pickerHint=selected&&metricWheelKind(metric)?` aria-label="${esc(`${label} ${shown||"—"}, ${t("focus.field.picker_hint")}`)}"`:"";
    const button=`<button type="button" class="shelf__fieldbtn" data-shelf-field="${esc(fieldId)}" data-set="${esc(key)}" aria-pressed="${selected?"true":"false"}"${pickerHint}>${face}</button>`;
    const input=`<input class="shelf__input" data-k="${esc(inputKey)}" data-metric-id="${esc(metric.id)}" type="text" inputmode="${metric.semantic==="reps"||metric.semantic==="repsPerSide"?"numeric":"decimal"}" `+
      `enterkeyhint="next" aria-label="${esc(name)}" autocomplete="off" value="${esc(display)}" placeholder="${esc(target)}"`+
      `${live?"":' tabindex="-1" aria-hidden="true"'}>`;
    const caption=live?`<span class="shelf__lab shelf__lab--edit" aria-hidden="true">${esc(short)}</span>`:"";
    return `<div class="${cls}" data-field="metric" data-metric="${esc(metric.id)}" data-set="${esc(key)}"><span data-lv="${esc(fieldId)}"></span>${button}${input}${caption}</div>`}
  /** The per-side metrics the shelf groups under one "Per side" caption, with the short label each tile shows. */
  /** @type {Record<string, string>} */
  const SHELF_PER_SIDE_SHORT={loadPerSideKg:"focus.metric.load_kg",repsPerSide:"focus.metric.reps",
    durationPerSideSeconds:"focus.metric.duration_seconds",distanceShortPerSideMeters:"focus.metric.distance_short_meters"};
  /** @param {FocusShelfMetric} metric */
  const shelfShortLabel=metric=>SHELF_PER_SIDE_SHORT[metric.semantic]?t(SHELF_PER_SIDE_SHORT[metric.semantic]):metricLabel(metric);
  /** A field's face: its short label over the value, with the unit beside the value ("22.5 kg"). The field's name stays
   *  whole ("Load per side, kg 22.5"): the rest of the label is read but not shown, and the shown unit is not read twice. */
  /** @type {FocusShelfFaceHtml} */
  const shelfFaceHtml=(short,label,shown,unit,count=0,{effort=false}={})=>{
    const rest=label.startsWith(short)?label.slice(short.length):"";
    const lab=rest||label===short?`${esc(short)}${rest?`<span class="visually-hidden">${esc(rest)}</span>`:""}`:esc(label);
    return `<span class="shelf__lab">${lab}</span><span class="shelf__valrow"><span class="shelf__val">${effort&&count?`${esc(shown)}<span class="partial-reps" aria-hidden="true">+${esc(fmt(count))}</span><span class="visually-hidden">, ${esc(partialOptionLabel(count))}</span>`:performedRepsHtml(shown||"—",count)}</span>`+
      `${unit?`<span class="shelf__unit" aria-hidden="true">${esc(unit)}</span>`:""}</span>`};

  /** @param {FocusShelfExercise} ex @param {number} n @param {string} id @param {FocusShelfValues} vals @param {FocusShelfFieldOptions} options */
  function shelfFieldHtml(ex,n,id,vals,{ui,touched,peek}){
    const key=`${ex.id}_${n}`,sel=ui.field===id;
    // A max set's effort is failure: the field says so and offers nothing to change (Plan 077 PR 3).
    if(id==="rir"&&draftSetAt(ex.id,n)?.calibration){
      const cls=`shelf__field shelf__field--failure${sel?" is-sel":""}`,face=shelfFaceHtml(t("log.effort"),t("log.effort"),t("maxset.failure"),"");
      return peek?`<div class="${cls}"><span class="shelf__fieldbtn">${face}</span></div>`
        :`<div class="${cls}" data-field="rir" data-set="${esc(key)}"><button type="button" class="shelf__fieldbtn" data-shelf-field="rir" data-set="${esc(key)}" aria-pressed="${sel?"true":"false"}">${face}</button></div>`}
    const stage=vals.stage,effortField=id==="rir";
    const live=sel&&ui.editing&&!effortField&&!peek;
    const label=id==="load"?t("focus.shelf.field_load",{unit:unitLabel()}):id==="reps"?t("stats.table.reps")
      :stage==="a"?t("log.effort"):t("focus.field.left");
    const short=id==="load"?t("focus.metric.load_kg"):label;
    const name=`${label}, ${t("focus.set_label",{n})}`;
    const raw=id==="load"?vals.kgVal:id==="reps"?vals.repsVal:vals.unsure?"":vals.rirVal;
    const shown=id==="rir"&&vals.unsure?effortLabel("unsure"):effortField?(stage==="a"?effortLabel(vals.effortVal):vals.numericEffort.text)
      :id==="reps"?String(vals.repsVal??""):shelfText(raw);
    const soft=!(id==="load"?touched.load:id==="reps"?touched.reps:touched.effort);
    const word=effortField&&stage==="a"||id==="rir"&&vals.unsure;
    const cls=`shelf__field${sel?" is-sel":""}${soft?" is-untouched":""}${live?" is-editing":""}${word?" is-word":""}`;
    const count=effortField?partialCount(draftSetAt(ex.id,n)):0;
    const face=shelfFaceHtml(short,label,shown,id==="load"?unitLabel():"",count,{effort:effortField});
    const chev=`<span class="icon-mask icon-mask--chev-down shelf__chev" aria-hidden="true"></span>`;
    if(peek)return `<div class="${cls}"><span class="shelf__fieldbtn">${face}</span>${id==="rir"?`<span class="shelf__menu">${chev}</span>`:""}</div>`;
    // Words explain themselves on a second tap; numeric chips already name the count.
    const explain=effortField&&stage==="a";
    const hooks=effortField?` data-effspin="${esc(key)}" data-e="${esc(stage==="a"?vals.effortVal:vals.numericEffort.chip||"")}" data-stage="${stage}"${explain?` aria-describedby="effpop_${esc(key)}"`:""}`:"";
    // A selected Load or Reps field's name gains the picker hint: a second tap opens the wheel (ADR 0023 choice 8).
    const pickerHint=count?` aria-label="${esc(`${label} ${shown}, ${partialOptionLabel(count)}`)}"`
      :sel&&(id==="load"||id==="reps")?` aria-label="${esc(`${label} ${shown||"—"}, ${t("focus.field.picker_hint")}`)}"`:"";
    const button=`<button type="button" class="shelf__fieldbtn" data-shelf-field="${id}" data-set="${esc(key)}" aria-pressed="${sel?"true":"false"}"${hooks}${pickerHint}>${face}</button>`;
    // The input is always in the document, so the draft handlers and validation
    // have one element to read and flag; it only takes the field's place on a
    // second tap, and stays out of the tab order and the accessibility tree until then.
    const input=effortField&&stage==="a"?"":`<input class="shelf__input" data-k="${esc(key)}_${id}" type="text" inputmode="${id==="reps"?"numeric":"decimal"}" `+
      `enterkeyhint="${id==="rir"?"done":"next"}" aria-label="${esc(name)}" autocomplete="off" value="${esc(String(raw??""))}"`+
      `${live?"":' tabindex="-1" aria-hidden="true"'}>`;
    const caption=live?`<span class="shelf__lab shelf__lab--edit" aria-hidden="true">${esc(short)}</span>`:"";
    // The effort field's arrow, in its top corner: how effort is logged, and "Not sure" for this set (Plan 077, OD-2
    // and OD-4). It is its own 44px target; the rest of the field still selects it.
    const menu=id==="rir"&&!live?`<button type="button" class="shelf__menu" data-effmenu="${esc(key)}" aria-haspopup="menu" `+
      `aria-label="${esc(t("focus.effort_menu.button",{field:label}))}">${chev}</button>`:"";
    return `<div class="${cls}" data-field="${id}" data-set="${esc(key)}">${button}${input}${caption}${menu}${explain?effortPopHtml(key,vals.effortVal):""}</div>`}

  /** @param {FocusShelfExercise} ex @param {number} n @param {FocusShelfSelection} ui @param {FocusShelfValues} vals @param {{peek: boolean}} options */
  function shelfPadsHtml(ex,n,ui,vals,{peek}){
    const key=`${ex.id}_${n}`,id=ui.field;
    /** @param {number} dir @param {string} text */
    const pad=(dir,text,{attrs="",off=false}={})=>`<button type="button" class="stepbtn shelf__pad"${peek?dead()
      :`${attrs} data-dir="${dir}"${off?" disabled":""}`}>${esc(text)}</button>`;
    /** @param {number} dir */
    const sign=dir=>dir>0?"+":"−";
    if(id==="rir"&&draftSetAt(ex.id,n)?.calibration)
      return `<button type="button" class="stepbtn shelf__pad shelf__pad--wide"${peek?dead():` data-maxset-cancel="${esc(key)}"`}>${esc(t("maxset.cancel"))}</button>`;
    const tokens=id==="rir"?stageTokens(vals.stage):null;
    if(tokens){
      // Both stages set their value with one tap. The offered value is marked but not pressed until the
      // lifter confirms it.
      const confirmed=!!shelfTouched(ex.id,n).effort&&!vals.unsure;
      return tokens.map(e=>{const on=e===(vals.stage==="a"?vals.effortVal:vals.numericEffort.chip||"")&&!vals.unsure;
        return `<button type="button" class="shelf__pad shelf__chip${vals.stage==="c"?" shelf__chip--num":""}${on&&!confirmed?" is-offered":""}"`+
          `${peek?dead():` data-effchip="${esc(key)}" data-e="${e}" aria-pressed="${on&&confirmed?"true":"false"}"`}>${esc(effortLabel(e))}</button>`}).join("")}
    const metricId=id.startsWith("metric_")?id.slice(7):null;
    const metric=metricId?focusMetricDefinitions(ex.id,n).find(item=>item.id===metricId):null;
    if(metric){
      const reps=metric.semantic==="reps"||metric.semantic==="repsPerSide";
      const load=["loadKg","assistanceKg","loadPerSideKg","persistentLoadPerSideKg"].includes(metric.semantic);
      const inputKey=`${key}_metric_${metric.id}`;
      const exerciseId=setLoadExerciseId(inputKey)||ex.libraryId||null;
      const unit=metricDisplayUnit(metric),step=load?shelfLoadStep(exerciseId):"1";
      const attrs=' data-step="'+inputKey+'"';
      // A dumbbell lift's pads say how far each rung is from the load in the field; at an end of the ladder that pad rests.
      const ladder=load?setLoadLadderKg(key):null;
      const set=ladder?draftSetAt(ex.id,n):null;
      const shown=ladder?parseDec(pendingFieldValue(inputKey)??((/** @type {HTMLInputElement | null} */ (document.querySelector(`[data-k="${CSS.escape(inputKey)}"]`)))?.value
        ||metricTextValue(set?.edited?.metrics?.[metric.id]??"",metric))):NaN;
      return [-1,1].map(dir=>{
        if(ladder){const view=ladderPad(ladder,shown,dir,unit);return pad(dir,view.text,{attrs,off:view.off})}
        const text=reps?t("focus.shelf.pad_reps",{sign:dir>0?"+":"−"})
          :load?t("focus.shelf.pad_load",{sign:dir>0?"+":"−",step,unit})
            :(dir>0?"+":"−")+"1"+(unit?" "+unit:"");
        return pad(dir,text,{attrs})}).join("")}
    const attrs=` data-step="${esc(key)}_${id}"`;
    const loadStep=id==="load"?shelfLoadStep(setLoadExerciseId(`${key}_${id}`)||ex.libraryId||null):null;
    return [-1,1].map(dir=>pad(dir,id==="load"?t("focus.shelf.pad_load",{sign:sign(dir),step:loadStep,unit:unitLabel()})
      :id==="reps"?t("focus.shelf.pad_reps",{sign:sign(dir)}):t("focus.shelf.pad_rir",{sign:sign(dir)}),{attrs})).join("")}

  /** The pad row: the pads for the selected field. Rest controls live in the rest sheet behind the tab. */
  /** @param {FocusShelfExercise} ex @param {number} n @param {FocusShelfSelection} ui @param {FocusShelfValues} vals @param {{peek: boolean}} options */
  function focusPadsHtml(ex,n,ui,vals,{peek}){
    const chips=ui.field==="rir";
    const set=draftSetAt(ex.id,n),partials=!peek&&partialPage(ui,set);
    const label=partials?"partials.group":vals.stage==="c"?"focus.field.left":"log.effort";
    const pads=partials?Array.from({length:6},(_,count)=>`<button type="button" class="shelf__pad shelf__chip shelf__chip--num`+
      `${count?" shelf__chip--partial":""}${peek?'"'+dead():`" data-partial-chip="${count}" data-set="${esc(vals.key)}" `+
      `aria-label="${esc(partialOptionLabel(count))}" aria-pressed="${partialCount(set)===count}"`}>${count?"+":""}${esc(fmt(count))}</button>`).join("")
      :shelfPadsHtml(ex,n,ui,vals,{peek});
    return `<div class="shelf__pads${chips?" shelf__pads--chips":""}${chips&&vals.stage==="c"?" shelf__pads--numbers":""}`+
      `${partials&&ui.partialEntrance&&!peek?" shelf__pads--past-zero":""}"${chips&&!peek?` role="group" aria-label="${esc(t(label))}"`:""}>`+
      pads+`</div>`}

  /** The shelf: the fields of the active set, the pads for the selected one and
   *  the single action that commits it — or, once the exercise is complete, the
   *  step the lifter takes next. */
  /** @type {FocusShelfHtml} */
  function focusShelfHtml(ex,r,draft,prev,{allDone,hasNext,peek=false}){
    const n=focusActiveSet(ex);
    const prelude=n&&!(host.focusEdit&&host.focusEdit.exId===ex.id)?preludeView(ex):null;
    if(prelude?.stage==="warm")return preludeShelfHtml(prelude,{peek});
    if(!n){
      const done=focusDoneSets(ex).length;
      const title=allDone?t("focus.wo_done_title"):t("focus.ex_done_title");
      const sub=allDone
        ?t("focus.wo_done_sub",{n:focusList().length,lifts:tp(focusList().length,"lift")})
        :t("focus.ex_done_sets",{n:done,sets:tp(done,"logged set")});
      // L4: the render that completes the exercise lets its actions rise in.
      // The class is on for that render alone; the button is live throughout.
      const rise=focusIsFresh(ex,peek)&&beatsOn()?" motion-rise":"";
      // The shelf offers only the finish the gate will take: the same normalFinishIssues decides both. With sets left on
      // a shown lift it offers the early finish, whose confirmation names them.
      const left=!!host.activeWorkoutDraft&&normalFinishIssues(host.activeWorkoutDraft).length>0;
      const cta=(allDone||!hasNext)&&!left
        ?`<button type="button" class="btn btn--cta btn--noarrow${rise}"${peek?dead():" data-ffinish"}>${esc(t("log.finish"))}</button>`
        :allDone||!hasNext
          ?`<button type="button" class="btn btn--cta btn--noarrow${rise}"${peek?dead():" data-fearly"}>${esc(t("session.sheet.early_finish"))}</button>`
          :`<button type="button" class="btn btn--cta${rise}"${peek?dead():" data-fnext"}>${esc(t("focus.next_ex"))}</button>`;
      // One more set on the lift just finished, without opening its actions: the quieter choice under the way on.
      const addSet=focusCanAddSet(ex.id)
        ?`<button type="button" class="btn btn--steel btn--noarrow focus-done__add${rise}"${peek?dead():` data-faddset="${esc(ex.id)}"`}>${esc(t("exactions.add_set"))}</button>`:"";
      return `<div class="focus-shelf workshelf is-done" role="region" aria-label="${esc(title)}">`+
        `<div class="focus-done${rise}"><p class="focus-done__title">${esc(title)}</p><p class="focus-done__sub">${esc(sub)}</p></div>`+cta+addSet+`</div>`}
    const key=`${ex.id}_${n}`,metricDefinitions=focusMetricDefinitions(ex.id,n),ui=shelfFor(key,metricDefinitions[0]?"metric_"+metricDefinitions[0].id:"reps");
    const editing=!!(host.focusEdit&&host.focusEdit.exId===ex.id);
    const vals=setFieldVals(ex,n,r,draft,prev);
    const touched=shelfTouched(ex.id,n);
    const label=editing?t("log.save_set_aria",{n}):t("focus.shelf.log_set",{n});
    const setId=host.activeWorkoutDraft?.exercises?.[ex.id]?.setOrder?.find(id=>
      /** @type {FocusShelfDraft} */ (host.activeWorkoutDraft).exercises[ex.id].sets[id].ordinal===n);
    const set=/** @type {FocusShelfSet} */ (host.activeWorkoutDraft?.exercises?.[ex.id]?.sets?.[/** @type {string} */ (setId)]);
    // The fields read in the order of the set table's columns: load, then reps, then effort.
    /** @param {FocusShelfMetric} metric */
    const column=metric=>METRIC_FIELD_SEMANTICS.load.includes(metric.semantic)?0:METRIC_FIELD_SEMANTICS.reps.includes(metric.semantic)?1:2;
    const sorted=[...metricDefinitions].sort((a,b)=>column(a)-column(b));
    const carry=lastSetCarry(ex.id,n,r);
    /** @param {FocusShelfMetric} metric @param {boolean} grouped */
    const metricHtml=(metric,grouped)=>shelfMetricFieldHtml(ex,n,metric,set,{ui,touched,peek,carry,grouped});
    // The per-side fields that lead the row share one tile under a single "Per side" caption; the rest stand alone.
    let lead=0;while(lead<sorted.length&&SHELF_PER_SIDE_SHORT[sorted[lead].semantic])lead++;
    const side=sorted.slice(0,lead);
    const group=side.length?`<p class="shelf__cap" aria-hidden="true"><span class="icon-mask icon-mask--dumbbell"></span>${esc(t("focus.per_side"))}</p>`+
      `<div class="shelf__group" style="--shelf-group-n:${side.length}">${side.map(metric=>metricHtml(metric,true)).join("")}</div>`:"";
    const fields=metricDefinitions.length
      ?group+sorted.slice(lead).map(metric=>metricHtml(metric,false)).join("")+shelfFieldHtml(ex,n,"rir",vals,{ui,touched,peek})
      :["load","reps","rir"].map(id=>shelfFieldHtml(ex,n,id,vals,{ui,touched,peek})).join("");
    const count=partialCount(set);
    const cta=count&&!editing?t("partials.cta",{n:fmt(n),full:vals.repsVal,partial:fmt(count)}):label,
      ctaSpoken=count&&!editing?t("partials.cta_spoken",{n:fmt(n),spoken:partialsSpoken(vals.repsVal,count)}):label;
    const ctaHtml=count&&!editing?esc(t("partials.cta",{n:fmt(n),full:vals.repsVal,partial:"\u0000"}))
      .replace("+\u0000",partialSuffixHtml(count)):esc(cta);
    return `<div class="focus-shelf workshelf${editing?" is-editing":""}" role="region" aria-label="${esc(label)}">`+
      `<div class="shelf__fields">${fields}</div>`+
      focusPadsHtml(ex,n,ui,vals,{peek})+
      `<button type="button" class="btn btn--cta btn--noarrow saveset"${peek?dead():` data-save="${esc(key)}"`}`+
      `${count&&!editing?` aria-label="${esc(ctaSpoken)}"`:""}>${count&&!editing?`<span>${ctaHtml}</span>`:ctaHtml}</button></div>`}


  /** A whole focus card. `peek` renders the inert copy that rides in from the
   *  side during a swipe: the same card, down to every control and the space it
   *  takes, so nothing pops in or reflows when the copy becomes the live one.
   *  What a peek does not carry is behaviour — its controls hold no hooks and no
   *  tab stop — and no `data-k` field, which would duplicate the draft keys the
   *  live card owns. */
  const SKIPBAR_TRIMMED_KEYS=["log.skipbar.trimmed.one","log.skipbar.trimmed.other"];
  const SKIPBAR_MIXED_KEYS=["log.skipbar.mixed.one","log.skipbar.mixed.other"];
  /** @param {boolean} peek */
  function focusSkipbarHtml(peek){
    const skippedIds=draftSkippedExerciseIds(),hidden=exercises().filter(e=>skippedIds.has(e.id)),hiddenCount=hidden.length;
    // The lifts Trim set aside say so, apart from the ones hidden by hand (owner, 2026-11-04).
    const trimmedCount=hidden.filter(e=>host.activeWorkoutDraft?.exercises?.[e.id]?.skipReason==="trim").length;
    const label=!trimmedCount?t("log.skipbar",{n:hiddenCount})
      :trimmedCount===hiddenCount?t(SKIPBAR_TRIMMED_KEYS[hiddenCount===1?0:1],{n:hiddenCount})
        :t(SKIPBAR_MIXED_KEYS[trimmedCount===1?0:1],{n:hiddenCount,m:trimmedCount});
    return hiddenCount?`<div class="skipbar">${esc(label)} <button type="button" class="skipbar__show"${peek?dead():""}>${esc(t("log.skipbar.show_all"))}</button></div>`:""}
  /** @param {FocusShelfExercise} ex @param {FocusCardRecommendation} r @param {FocusCardDraft} draft @param {FocusLedgerPrevious} prev @param {FocusCardOptions} opts */
  function focusCardHtml(ex,r,draft,prev,opts){
    const{peek=false,hasNext=true,allDone=false,nextName=""}=opts;
    const n=focusActiveSet(ex);
    const name=exerciseDisplayName(ex);
    // The exercise note (owner, 2026-11-05): with none, a quiet note icon at the end of the prescription line invites one;
    // with one (the lifter's, or carried from the last session), the note itself as one quiet line under it, the whole
    // line the way to edit it. Both sit above the hero, so they scroll away first and never push the open set down.
    const noteVal=String(draft.__exnotes?.[ex.id]??lastExerciseNote(ex)).trim();
    const noteAct=peek?dead():` data-fnote="${esc(ex.id)}"`;
    const noteAdd=noteVal?"":`<button type="button" class="fx-note-add"${noteAct} aria-label="${esc(t("focus.note.add_aria"))}">`+
      `<span class="icon-mask icon-mask--note" aria-hidden="true"></span><span class="fx-note-add__label" aria-hidden="true">${esc(t("log.note"))}</span></button>`;
    const note=noteVal?`<button type="button" class="fx-note"${noteAct} aria-label="${esc(t("focus.note.open_aria",{note:noteVal}))}">`+
      `<span class="icon-mask icon-mask--sm icon-mask--note" aria-hidden="true"></span><span class="fx-note__text">${esc(noteVal)}</span></button>`:"";
    const editing=!!(host.focusEdit&&host.focusEdit.exId===ex.id&&n);
    // Suggested warm-ups (Plan 085): until they are done the cue is the warm-up, and the table shows only the work.
    const prelude=preludeView(ex),warm=prelude?.stage==="warm"&&!editing;
    const cue=n&&!warm?focusCue(ex,n,r,draft,prev,editing):null;
    // Without reps the prescription line can list targets too long to sit beside the buttons: it then takes the row,
    // and the buttons, held together, follow it.
    const fit=!!noRepPrescription(ex);
    const actions=`<button type="button" class="fx-actions"${peek?dead():` data-ex-actions="${esc(ex.id)}" aria-haspopup="dialog" aria-controls="exActionsSheet"`} aria-label="${esc(t("ex.actions.title"))}">${exerciseActionIcon("overflow")}<span class="fx-actions__label">${esc(t("ex.actions.open"))}</span></button>`;
    const headActions=fit?`<span class="fx-head__acts">${noteAdd}${actions}</span>`:noteAdd+actions;
    // A barbell set's load as plates per side (kilograms only): one quiet line under the reps that follows the shelf.
    if(cue&&cue.kind!=="ramp"){const bar=focusPlateBarKg(ex);if(bar!=null)cue.plates=focusPlateText(bar,setFieldVals(ex,n,r,draft,prev).kgVal)}
    // The cue slot holds the cue, or while a rest runs the inline rest in its place (L3 swaps the one for the other).
    const slotHtml=warm?`<div class="fx-slot">${preludeCueHtml(prelude,{peek})}</div>`:cue?focusSlotHtml(ex,n,r,cue,{peek,name,draft,editing}):"";
    const quietRow=prelude?.stage==="suppressed"&&!editing?preludeQuietRowHtml(prelude,{peek}):"";
    const nextRow=hasNext&&nextName
      ?`<button type="button" class="fx-next"${peek?dead():" data-fnextrow"}><span>${esc(t("focus.next_row",{name:"\u0000"})).replace("\u0000",`<b>${esc(nextName)}</b>`)}</span>`+
        `<span class="icon-mask icon-mask--sm icon-mask--chev-down fx-next__chev" aria-hidden="true"></span></button>`:"";
    return `<article class="exercise exercise--focus is-${r.status}${peek?" is-peek":" is-current"}${focusHeroCompact.has(ex.id)?" is-hero-compact":""}"`+
      (peek?` aria-hidden="true" inert data-peek="${esc(ex.id)}"`:` data-ex="${esc(ex.id)}"`)+`>`+
      `<div class="fcard__context" role="region" aria-label="${esc(name)}" tabindex="${peek?-1:0}">`+
      // The lifts hidden today head the context and scroll with it (owner, 2026-11-03): scrolling up brings the bar back,
      // and it never sits over the cue. A neighbour carries the same bar, inert, so a swipe lands on what it showed.
      focusSkipbarHtml(peek)+
      // The header names the exercise (layout D), so its row here is the prescription line alone.
      `<div class="fx-head"><div class="fx-head__row${fit?" fx-head__row--fit":""}"><p class="focus-ex__meta">${esc(focusExMeta(ex))}</p>${headActions}</div>${note}</div>`+
      slotHtml+quietRow+
      `<div class="fcard__ledger">`+
      `${focusLedgerHtml(ex,r,draft,prev,{peek})}</div>`+nextRow+`</div>`+
      focusShelfHtml(ex,r,draft,prev,{allDone,hasNext,peek})+`</article>`}

  /** The deck: the live card plus an inert copy of each neighbour, parked off
   *  screen in its own slot. Dragging — or tapping through — moves all three
   *  together, the way a paged view does. */
  /** @type {FocusDeckHtml} */
  function focusDeckHtml(ex,r,draft,prev,{fl,at}){
    const committedSets=draftCommittedSetKeys();
    const allDone=fl.every(e=>{for(let n=1;n<=sessionSetCount(e);n++)if(!committedSets.has(`${e.id}_${n}`))return false;return true});
    /** @param {string} inner @param {string} [side] */
    const slot=(inner,side)=>`<div class="deck__slot${side?` deck__slot--${side}`:""}"${side?' aria-hidden="true"':""}>${inner}</div>`;
    /** @param {number} i */
    const nameAt=i=>fl[i]?exerciseDisplayName(sessionExercise(fl[i])):"";
    // A neighbour is rendered exactly as it will be once it lands: same ledger,
    // same shelf — the swipe is a move, not a rebuild.
    /** @param {number} i @param {string} side */
    const peek=(i,side)=>fl[i]
      ? (()=>{const active=sessionExercise(fl[i]);return slot(focusCardHtml(active,recommendation(active),draft,last(active),
          {peek:true,hasNext:i<fl.length-1,allDone,nextName:nameAt(i+1)}),side)
        })()
      : "";
    return `<div class="deck" id="focusDeck" role="group" aria-roledescription="carousel" aria-label="${esc(t("focus.deck_aria"))}"><div class="deck__track" id="focusTrack">`+
      peek(at-1,"prev")+
      slot(focusCardHtml(ex,r,draft,prev,{hasNext:at<fl.length-1,allDone,nextName:nameAt(at+1)}))+
      peek(at+1,"next")+
      `</div></div>`}

  // @ci-domain global
  /** How many of each exercise's oldest logged rows the last measurement hid, kept so a render starts from it, and the
   *  exercises whose hero last had to step down (`fitFocusLedger`). */
  /** @type {Map<string, number>} */
  const focusLedgerFolded=new Map();
  /** @type {Set<string>} */
  const focusHeroCompact=new Set();
  /** @param {string} exId */
  function focusLedgerFoldedCount(exId){return focusLedgerFolded.get(exId)||0}

  /** After a render, bring every card in the deck to the row that matters — the
   *  peeks included, so a neighbour rides in already showing what it will show
   *  once it lands. The card's own height comes from the layout, so nothing is
   *  measured into a stale number. */
  function sizeFocusDeck(){
    const cards=$$("#focusDeck .exercise--focus");
    if(cards.length)cards.forEach(card=>{fitFocusLedger(card);sizeFocusCard(card)});
    else{fitFocusLedger(focusCard());sizeFocusCard(focusCard())}
    syncFocusFloor();watchFocusFit()}
  /** A logged row comes back only when it fits with this much to spare, and goes only when the content overflows, so a
   *  rest tab or keyboard that moves the window's foot by a few pixels never makes the table flicker. */
  const FOCUS_LEDGER_SPARE=4;
  /** Fold the oldest logged rows that do not fit above the shelf and the rest tab, and bring back the ones that do (#517).
   *  Measured from the rendered geometry, never a breakpoint. */
  /** The context region runs on under the shelf (the card scrolls behind it, owner 2026-11-19): the shelf's height is
   *  what the region's end spacer and overlap take (`--focus-shelf-under`). A card not drawn (a parked neighbour) keeps
   *  the height it had. */
  /** @param {HTMLElement | null} card */
  function syncShelfUnder(card){
    const shelf=card?.querySelector(".focus-shelf"),h=shelf?Math.ceil(shelf.getBoundingClientRect().height):0;
    if(card&&h>0&&card.style.getPropertyValue("--focus-shelf-under")!==`${h}px`)card.style.setProperty("--focus-shelf-under",`${h}px`)}
  /** The foot of the context region's window: the shelf's top edge, or the rest tab's top where it rises out of the shelf.
   *  The region itself runs on under both. */
  /** @param {HTMLElement} card @param {DOMRect} box */
  function focusWindowFoot(card,box){
    let foot=box.bottom;
    for(const el of [card.querySelector(".focus-shelf"),card.querySelector(".resttab")])
      if(el&&el.getClientRects().length)foot=Math.min(foot,el.getBoundingClientRect().top);
    return foot}
  /** @param {HTMLElement | null} card */
  function fitFocusLedger(card){
    syncShelfUnder(card);
    const context=card?.querySelector(".fcard__context"),rows=context?.querySelector(".ledger__rows");if(!card||!context||!rows)return false;
    const more=/** @type {HTMLElement | null} */ (context.querySelector(".ledger__more")),exId=rows.id.slice("ledger_".length);
    // The context ends above the rest tab's rise (the tab sits on the shelf's top edge and rises out of it).
    const tab=/** @type {HTMLElement | null} */ (card.querySelector(".resttab")),shelf=card.querySelector(".focus-shelf");
    const rise=tab&&tab.offsetParent===shelf?Math.max(0,Math.ceil(-tab.offsetTop)):0;
    // What this fit changes: a refit that changes nothing leaves the window where the lifter scrolled it.
    const before=[card.style.getPropertyValue("--rest-tab-rise"),card.style.getPropertyValue("--focus-shelf-under"),card.classList.contains("is-hero-compact"),card.classList.contains("is-standing-compact"),
      [.../** @type {NodeListOf<HTMLElement>} */ (rows.querySelectorAll(":scope > [data-ldone]"))].filter(row=>row.hidden).length].join();
    const changed=()=>before!==[card.style.getPropertyValue("--rest-tab-rise"),card.style.getPropertyValue("--focus-shelf-under"),card.classList.contains("is-hero-compact"),card.classList.contains("is-standing-compact"),
      [.../** @type {NodeListOf<HTMLElement>} */ (rows.querySelectorAll(":scope > [data-ldone]"))].filter(row=>row.hidden).length].join();
    card.classList.remove("is-standing-compact");
    if(card.style.getPropertyValue("--rest-tab-rise")!==`${rise}px`)card.style.setProperty("--rest-tab-rise",`${rise}px`);
    const open=rows.querySelector(".ledgerline--open"),hero=context.querySelector(".fx-cue__l1");
    // A finished exercise has no open set and no hero: its whole ledger shows, at the hero's own size.
    if(!open||!hero){card.classList.remove("is-hero-compact");focusHeroCompact.delete(exId);return changed()}
    // Open (by the lifter or for a correction), the table shows every row and the disclosure only closes it.
    if(more?.getAttribute("aria-expanded")==="true")return changed();
    const done=more?[.../** @type {NodeListOf<HTMLElement>} */ (rows.querySelectorAll(":scope > [data-ldone]"))]:[];
    // The hero, the evidence line and the open set come first: what lies from the top of the region (from the hero's first
    // line once it has stepped down) to the open set's foot must fit above the window's foot, the rest tab's rise when it
    // rises higher (as `sizeFocusCard` reads it). What comes after the open set scrolls. Positive overflows.
    const over=()=>{
      const box=context.getBoundingClientRect(),bottom=focusWindowFoot(card,box);
      const from=card.classList.contains("is-hero-compact")?hero.getBoundingClientRect().top:box.top-context.scrollTop;
      return open.getBoundingClientRect().bottom-from-(bottom-box.top)};
    let folded=done.filter(row=>row.hidden).length;
    /** @param {number} k */
    const fold=k=>{
      folded=k;done.forEach((row,i)=>{row.hidden=i<k});
      if(!more)return;
      more.hidden=!k;
      const label=focusLedgerMoreLabel(k);if(more.innerHTML!==label)more.innerHTML=label};
    /** @param {boolean} on */
    const compact=on=>{card.classList.toggle("is-hero-compact",on);if(on)focusHeroCompact.add(exId);else focusHeroCompact.delete(exId)};
    // The hero steps back up only when it fits at full size with every logged row folded, with room to spare.
    if(card.classList.contains("is-hero-compact")){
      const kept=folded;compact(false);fold(done.length);
      if(over()>-FOCUS_LEDGER_SPARE){compact(true);fold(kept)}}
    fold(folded);
    while(folded<done.length&&over()>0)fold(folded+1);
    // Logged rows give way first; the hero steps down only when the open set still would not stay whole below it, and
    // while it is down every logged row stays folded.
    if(folded===done.length&&over()>0)compact(true);
    if(card.classList.contains("is-hero-compact"))fold(done.length);
    else while(folded>0){fold(folded-1);if(over()<=-FOCUS_LEDGER_SPARE)continue;fold(folded+1);break}
    // Standing participates in the whole window's budget, including a wrapped movement name above the hero.
    // Tighten only when the normal compact treatment still leaves the open row under the shelf, or the hero above the window.
    if(card.classList.contains("is-hero-compact")&&!card.classList.contains("is-text-scaled")){
      const box=context.getBoundingClientRect(),bottom=focusWindowFoot(card,box);
      card.classList.toggle("is-standing-compact",context.querySelector(".fx-cue__standing")
        ?open.getBoundingClientRect().bottom+context.scrollTop>bottom:over()>0)}
    focusLedgerFolded.set(exId,folded);
    return changed()}
  /** The window's foot moves without a render: the keyboard, the rest tab rising out of the shelf, a text-size change.
   *  Watching the context region and the shelf refits the table on the frame after, and so does the end of any motion
   *  in the card: a measurement taken while the rest tab was still rising read a foot it no longer has. */
  /** @type {ResizeObserver | null} */
  let focusFitWatch=null;
  let focusFitFrame=0;
  function refitFocusSoon(){
    cancelAnimationFrame(focusFitFrame);
    // Only a fit that folded or unfolded a row, stepped the hero or moved the rest tab's rise re-places the open set:
    // otherwise the window stays where the lifter scrolled it.
    focusFitFrame=requestAnimationFrame(()=>{const card=focusCard();if(card&&fitFocusLedger(card))sizeFocusCard(card)})}
  function watchFocusFit(){
    if(typeof ResizeObserver!=="function")return;
    if(!focusFitWatch){
      focusFitWatch=new ResizeObserver(refitFocusSoon);
      /** @param {Event} event */
      const settled=event=>{if(event.target instanceof Element&&event.target.closest(".exercise--focus.is-current"))refitFocusSoon()};
      for(const type of ["animationend","transitionend"])document.addEventListener(type,settled,true)}
    focusFitWatch.disconnect();
    const card=focusCard();
    for(const el of [card?.querySelector(".fcard__context"),card?.querySelector(".focus-shelf")])if(el)focusFitWatch.observe(el)}
  /** The shelf keeps its fields, pads and action whole at every text size, and its height depends on the text, so the
   *  layout cannot know it. This publishes the height the shell has to keep (the rigid chrome, the progress bar, the
   *  context region's floor and the shelf) as `--focus-floor` and `--focus-form-floor`; the stylesheet lets banners above
   *  the deck give way to it. Watching the header and the shelf republishes it when a timer widens a chip
   *  or an edit rebuilds the shelf. */
  /** @type {ResizeObserver | null} */
  let focusFloorWatch=null;
  /** @type {Element[]} */
  let focusFloorWatched=[];
  let focusFloorRaf=0;
  function syncFocusFloor(){
    const card=focusCard(),shell=$("#workoutShell"),shelf=card?.querySelector(".focus-shelf"),head=shell?.querySelector(".wo-head");
    if(!card||!shell||!shelf||!head)return;
    syncTextScale(card);syncShelfUnder(card);
    /** @param {Element | null | undefined} el */
    const tall=el=>el&&el.getClientRects().length?el.getBoundingClientRect().height:0;
    const context=card.querySelector(".fcard__context");
    // At enlarged text the context region's floor is the open set itself (#541): the shelf comes first, then the set
    // being logged, and the banners and guides above give way and scroll inside themselves before it is squeezed out.
    const openSet=card.classList.contains("is-text-scaled")?context?.querySelector(".ledgerline--open"):null;
    if(openSet)card.style.setProperty("--focus-context-floor",`${Math.ceil(tall(openSet))}px`);
    else card.style.removeProperty("--focus-context-floor");
    const least=context?getComputedStyle(context):null;
    // The card's own floor: the shelf whole, under the context region at its least. With the keyboard up the other
    // floors stand down, and this one makes what sits above the deck (a draft recovery) give way instead of the shelf.
    // The band the region leaves for the rest tab's rise (#550) is part of its floor; it stands down with the keyboard up.
    // The region runs on under the shelf by `under`, in its overlap, its end spacer (shelf plus band) and its min-height.
    const under=parseFloat(card.style.getPropertyValue("--focus-shelf-under"))||0;
    const rise=context?Math.max(0,(parseFloat(getComputedStyle(context,"::after").height)||0)-under):0;
    const target=card.querySelector(":scope > .fx-cue__l1");
    const deck=tall(shelf)+tall(target)+rise+(least?(parseFloat(least.paddingTop)||0)+(parseFloat(least.paddingBottom)||0):0);
    shell.style.setProperty("--focus-deck-floor",`${Math.ceil(deck)}px`);
    let form=tall($("#woProgress"))+tall(shelf)+tall(target)+rise+(least?Math.max((parseFloat(least.minHeight)||0)-under-rise,parseFloat(least.paddingTop)+parseFloat(least.paddingBottom)):0);
    for(const el of $("#workout")?.children||[])if(!el.matches(".deck"))form+=tall(el);
    shell.style.setProperty("--focus-form-floor",`${Math.ceil(form)}px`);
    shell.style.setProperty("--focus-floor",`${Math.ceil(form+tall(head))}px`);
    // The floor just gave the context region its height; bring the open set into it again against that height. Only
    // when the floor or the region's height changed: a sync that changed neither leaves the window where the lifter
    // scrolled it (a no-op sync after a scroll used to snap a large-text card back).
    // Text above the set that reflows after it was placed (the hero settling at 200%) moves it under scroll anchoring,
    // which rounds each move to a whole pixel; a set left cut by under 2px is that drift, not the lifter's scroll, so it
    // is brought back too (#584).
    if(context&&openSet){
      const placed=`${card.style.getPropertyValue("--focus-context-floor")}|${Math.round(context.clientHeight)}`;
      const cut=openSet.getBoundingClientRect().top-context.getBoundingClientRect().top;
      if(card.dataset.floorPlaced!==placed||cut<0&&cut>-2){card.dataset.floorPlaced=placed;sizeFocusCard(card)}}
    if(typeof ResizeObserver!=="function")return;
    // Observing starts with a notification of its own, so the watch is only re-pointed when its elements changed.
    // The context region too (#541): a banner that appears above the deck (a draft recovery, say) shrinks it, and the
    // open set has to be brought back into it.
    const watched=[head,shelf,target,$("#woProgress"),context,...(context?.children||[])].filter(el=>el!=null);
    if(focusFloorWatched.length===watched.length&&watched.every((el,i)=>el===focusFloorWatched[i]))return;
    const watch=focusFloorWatch??=new ResizeObserver(()=>{
      if(focusFloorRaf)return;
      focusFloorRaf=requestAnimationFrame(()=>{focusFloorRaf=0;syncFocusFloor()})});
    watch.disconnect();
    watched.forEach(el=>watch.observe(el));
    focusFloorWatched=watched}
  /** The card's large-text state follows the root size, read live: a text-size change while Focus is open restyles it
   *  on the next floor sync (the header's ResizeObserver), not only on the next full render. */
  function rootTextScaled(){
    const rootFontSize=parseFloat(getComputedStyle(document.documentElement).fontSize);
    return Number.isFinite(rootFontSize)&&rootFontSize>16.1}
  /** @param {HTMLElement | null} card */
  function syncTextScale(card){
    card?.classList.toggle("is-text-scaled",rootTextScaled())}
  /** @param {HTMLElement | null} card */
  function sizeFocusCard(card){
    if(!card)return;
    syncTextScale(card);
    // The context region scrolls as one: keep the row being worked on in view. At the first set nothing has been
    // logged and the shelf already shows the set, so the card opens at its top with the exercise's prescription and the
    // hero. An opening ramp brings its fitting standing and open row together; later rows scroll into view. At large
    // text (Plan 075 phase 5) the open set comes first, at every set.
    const scaled=card.classList.contains("is-text-scaled");
    const context=card.querySelector(".fcard__context");
    const open=/** @type {HTMLElement | null | undefined} */ (context?.querySelector(".ledgerline--open"));if(!context||!open)return;
    const box=context.getBoundingClientRect(),row=open.getBoundingClientRect();
    // The rest tab rises out of the shelf over the window's foot; the row is in view only above it.
    const tab=card.querySelector(".resttab"),bottom=Math.min(focusWindowFoot(card,box),tab?tab.getBoundingClientRect().top-4:Infinity);
    if(!scaled&&+/** @type {string} */ (open.dataset.lrow)<=1&&context.scrollTop===0){
      const standing=context.querySelector(".fx-cue.is-ramp .fx-cue__standing");
      if(!standing||row.bottom<=bottom||row.bottom-standing.getBoundingClientRect().top>bottom-box.top)return}
    // At large text the region is only as tall as the open set (#541): a margin, or moving back to show a cut line whole,
    // would push the set itself out, so it is aligned to the region's top whenever it is not wholly in view.
    // Floored: the region's top can sit on a fraction of a pixel and the scroll on a whole one, and a rounded scroll
    // would leave the set's top edge under the region's.
    if(scaled){if(row.top<box.top||row.bottom>bottom)context.scrollTop=Math.max(0,Math.floor(context.scrollTop+row.top-box.top))}
    else if(row.bottom>bottom){
      // The window moves on past a line it would cut.
      context.scrollTop=wholeLineScroll(context,context.scrollTop+row.bottom-bottom+8,1)}
    else if(row.top<box.top)context.scrollTop=wholeLineScroll(context,Math.max(0,context.scrollTop-(box.top-row.top)-8),-1);
    else if(context.scrollTop>0){
      // The row is in view, but what sits above it may have changed height since: show a cut line whole if the row stays in view, else move on past it.
      const back=wholeLineScroll(context,context.scrollTop,-1);
      context.scrollTop=row.bottom+(context.scrollTop-back)<=bottom?back
        :wholeLineScroll(context,context.scrollTop,1,context.scrollTop+Math.max(0,row.top-box.top))}
    // The hero's first line stays in view whenever the open set can stay whole below it (#523), at large text too: the
    // window scrolls only as far as the open set needs. Where both cannot fit, the open set comes first (#541) and the
    // standing stays with the row when the whole hero cannot fit, and the hero is the first thing scrolling up reaches.
    const at=context.getBoundingClientRect(),origin=at.top-context.scrollTop;
    const foot=focusWindowFoot(card,at)-at.top;
    const rowBottom=open.getBoundingClientRect().bottom-origin;
    let most=Math.floor(open.getBoundingClientRect().top-origin);
    for(const lead of context.querySelectorAll(".fx-cue__l1,.fx-cue__standing")){
      const leadTop=lead.getBoundingClientRect().top-origin;
      if(rowBottom-leadTop>foot)continue;
      most=Math.min(most,Math.floor(leadTop));
      const target=context.scrollTop>leadTop?Math.max(0,Math.ceil(rowBottom-foot)):context.scrollTop;
      // Preserve the established placement unless real context text is cut. A correction must leave both the hero
      // and the open row whole; the hero's fractional top is an upper bound, never a boundary to round past.
      context.scrollTop=scaled?target:uncutFocusContext(context,target,Math.max(0,Math.ceil(rowBottom-foot)),Math.floor(leadTop));
      break}
    // Repair a cut line only inside the interval that preserves the fitting hero and open row.
    if(context.scrollTop>0){
      context.scrollTop=uncutFocusContext(context,context.scrollTop,
        Math.max(0,Math.ceil(rowBottom-foot)),Math.min(most,context.scrollHeight-context.clientHeight),[context])}}
  /** Note and Actions are drawn as outlines this far inside their 44px targets, which overlap the lines around them. */
  const CHIP_TARGET_INSET=6;
  /** Repair only a clipped text line or chip outline, within the interval that keeps the current row and its lead
   *  visible. In the compact hero the outlines can reach into the hero's first line; no stop clears both, and the text wins. */
  /** @param {Element} context @param {number} target @param {number} least @param {number} most @param {Iterable<Element>} [blocks] */
  function uncutFocusContext(context,target,least,most,blocks=context.querySelectorAll(".fx-head,.fx-cue__standing,.fx-cue__evidence")){
    const origin=context.getBoundingClientRect().top-context.scrollTop;
    /** @type {{top: number, bottom: number}[]} */
    const lines=[];
    /** @type {{top: number, bottom: number}[]} */
    const chips=[];
    for(const block of blocks){
      const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
      for(let node=walker.nextNode();node;node=walker.nextNode()){
        if(!/** @type {string} */ (node.textContent).trim())continue;
        const range=document.createRange();range.selectNodeContents(node);
        for(const r of range.getClientRects())if(r.width>1&&r.height>1)lines.push({top:r.top-origin,bottom:r.bottom-origin})}
      for(const chip of block.querySelectorAll(".fx-head__row button")){
        const r=chip.getBoundingClientRect();if(r.height>1)chips.push({top:r.top-origin+CHIP_TARGET_INSET,bottom:r.bottom-origin-CHIP_TARGET_INSET})}}
    for(const kept of [[...lines,...chips],lines]){
      /** @param {number} at */
      const whole=at=>!kept.some(r=>r.top<at-0.5&&r.bottom>at+0.5);
      if(whole(target))return target;
      const stops=[Math.floor(most),Math.ceil(least),...kept.flatMap(r=>[Math.floor(r.top),Math.ceil(r.bottom)])]
        .filter(at=>at>=least&&at<=most&&whole(at));
      if(stops.length)return stops.sort((a,b)=>Math.abs(a-target)-Math.abs(b-target))[0]}
    return target}
  /** A scroll position for the context region that leaves no line cut at its top edge, under the segment bar: from
   *  `target`, `dir` 1 moves on past a cut line and -1 moves back to show it whole, never beyond `limit`. The
   *  Note and Actions outlines count as lines of their own, or their foot would show under the bar. Each stop is a
   *  whole pixel: the region scrolls by whole pixels, so a fractional stop would land just short of the line's edge
   *  and leave it cut. */
  /** @param {Element} context @param {number} target @param {number} dir */
  function wholeLineScroll(context,target,dir,limit=Infinity){
    const origin=context.getBoundingClientRect().top-context.scrollTop;
    const lines=[...context.querySelectorAll("*")].filter(el=>(!el.children.length||el.matches(".fx-head__row button"))&&el.getClientRects().length).map(el=>{
      const r=el.getBoundingClientRect(),inset=el.matches(".fx-head__row button")?CHIP_TARGET_INSET:0;
      return{top:r.top-origin+inset,bottom:r.bottom-origin-inset}}).filter(r=>r.bottom-r.top>=1);
    const most=Math.min(limit,context.scrollHeight-context.clientHeight);
    let at=Math.max(0,Math.min(target,most));
    for(let i=0;i<8;i++){
      const cut=lines.filter(r=>r.top<at-0.5&&r.bottom>at+0.5);if(!cut.length)break;
      const next=dir>0?Math.ceil(Math.max(...cut.map(r=>r.bottom))):Math.max(0,Math.floor(Math.min(...cut.map(r=>r.top))));
      if(next>most)break;
      at=next}
    return at}

  return Object.freeze({focusLedgerRowsHtml,focusShelfHtml,shelfFaceHtml,focusSkipbarHtml,focusDeckHtml,focusLedgerFoldedCount,
    preludeShelfHtml,preludeSummaryRowHtml,stepWarmupPad,syncWarmupLadderPads,refitFocusSoon,sizeFocusCard,rootTextScaled,syncFocusFloor,sizeFocusDeck,fitFocusLedger,cueFigureHtml});
});
