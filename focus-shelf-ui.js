/* Focus workout shelf and card presentation (Plan 088 W6–W7). */
(function (root, create) {
  root.TauriferFocusShelfUi = Object.freeze({ create });
})(window, /** @param {FocusShelfHost} host */ function create(host) {
  "use strict";
  const {esc, t, dead, fmt, draftSetAt, metricLabel, partialOptionLabel, unitLabel, effortLabel,
    partialCount, pendingFieldValue, metricTextValue, shelfText, metricTargetText, metricDisplayUnit,
    shelfTouched, focusMetricDefinitions, setLoadExerciseId, shelfLoadStep, focusList, tp,
    hasPendingField, metricWheelKind, performedRepsHtml, effortPopHtml, stageTokens, setLoadLadderKg,
    ladderPad, partialPage, focusActiveSet, preludeView, preludeShelfHtml, focusDoneSets, focusIsFresh,
    normalFinishIssues, focusCanAddSet, shelfFor, setFieldVals, lastSetCarry, partialsSpoken,
    partialSuffixHtml, parseDec, beatsOn, METRIC_FIELD_SEMANTICS,
    exerciseDisplayName, sessionExercise, draftSkippedExerciseIds, exercises, lastExerciseNote,
    focusCue, focusPlateBarKg, focusPlateText, preludeCueHtml, focusSlotHtml, preludeQuietRowHtml,
    focusExMeta, exerciseActionIcon, focusLedgerHtml, draftCommittedSetKeys, sessionSetCount,
    recommendation, last}=host;

  // @ci-domain workout,session
  /** @param {FocusShelfExercise} ex @param {number} n @param {FocusShelfMetric} metric @param {FocusShelfSet} set @param {FocusShelfFieldOptions & {carry: FocusShelfCarry | null, grouped?: boolean}} options */
  function shelfMetricFieldHtml(ex,n,metric,set,{ui,touched,peek,carry,grouped=false}){
    const key=`${ex.id}_${n}`,fieldId=`metric_${metric.id}`,inputKey=`${key}_${fieldId}`,selected=ui.field===fieldId;
    const live=selected&&ui.editing&&!peek;
    const pending=pendingFieldValue(inputKey);
    // A value carried from the set logged above fills the field (and the input the pads step from) while it stays untouched.
    const carried=carry?.metrics?.[metric.id]?.value??null;
    // Pending overlay/recovery values are already display text; carry and draft values are canonical metric values.
    const raw=carried??set.edited.metrics?.[metric.id]??"";
    const display=pending??metricTextValue(raw,metric);
    const shown=display!==""?shelfText(display):metricTargetText(set.programmed.targets?.[metric.semantic]);
    const target=metricTargetText(set.programmed.targets?.[metric.semantic]);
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
  /** @param {FocusShelfExercise} ex @param {FocusCardRecommendation} r @param {FocusCardDraft} draft @param {unknown} prev @param {FocusCardOptions} opts */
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
    // A barbell set's load as plates per side (kilograms only): one quiet line under the reps that follows the shelf.
    if(cue&&cue.kind!=="ramp"){const bar=focusPlateBarKg(ex);if(bar!=null)cue.plates=focusPlateText(bar,setFieldVals(ex,n,r,draft,prev).kgVal)}
    // The cue slot holds the cue, or while a rest runs the inline rest in its place (L3 swaps the one for the other).
    const slotHtml=warm?`<div class="fx-slot">${preludeCueHtml(prelude,{peek})}</div>`:cue?focusSlotHtml(ex,n,r,cue,{peek,name,draft,editing}):"";
    const quietRow=prelude?.stage==="suppressed"&&!editing?preludeQuietRowHtml(prelude,{peek}):"";
    const nextRow=hasNext&&nextName
      ?`<button type="button" class="fx-next"${peek?dead():" data-fnextrow"}><span>${esc(t("focus.next_row",{name:"\u0000"})).replace("\u0000",`<b>${esc(nextName)}</b>`)}</span>`+
        `<span class="icon-mask icon-mask--sm icon-mask--chev-down fx-next__chev" aria-hidden="true"></span></button>`:"";
    return `<article class="exercise exercise--focus is-${r.status}${peek?" is-peek":" is-current"}${host.isFocusHeroCompact(ex.id)?" is-hero-compact":""}"`+
      (peek?` aria-hidden="true" inert data-peek="${esc(ex.id)}"`:` data-ex="${esc(ex.id)}"`)+`>`+
      `<div class="fcard__context" role="region" aria-label="${esc(name)}" tabindex="${peek?-1:0}">`+
      // The lifts hidden today head the context and scroll with it (owner, 2026-11-03): scrolling up brings the bar back,
      // and it never sits over the cue. A neighbour carries the same bar, inert, so a swipe lands on what it showed.
      focusSkipbarHtml(peek)+
      // The header names the exercise (layout D), so its row here is the prescription line alone.
      `<div class="fx-head"><div class="fx-head__row"><p class="focus-ex__meta">${esc(focusExMeta(ex))}</p>${noteAdd}<button type="button" class="fx-actions"${peek?dead():` data-ex-actions="${esc(ex.id)}" aria-haspopup="dialog" aria-controls="exActionsSheet"`} aria-label="${esc(t("ex.actions.title"))}">${exerciseActionIcon("overflow")}<span class="fx-actions__label">${esc(t("ex.actions.open"))}</span></button></div>${note}</div>`+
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

  return Object.freeze({focusShelfHtml,shelfFaceHtml,focusSkipbarHtml,focusDeckHtml});
});
