/* Program entry preview, review rendering and page motion (Plan 088 X4c). */
(/** @param {typeof globalThis & {TauriferEntryUi?: {create: (host: EntryPreviewHost) => EntryPreviewUiApi}}} root */ function(root,create){
  root.TauriferEntryUi=Object.freeze({create});
})(typeof window!=="undefined"?window:globalThis,/** @param {EntryPreviewHost} host */ function create(host){
  "use strict";
  const {t,tp,tOr,esc,monoNums,sum,cloneSnapshot,libraryEntry,libraryName,entryMuscleStateLabel,
    activeEntryDraft,hasActiveProgram,entryChangeKey,entryHeading,entryResultName,entryAdjustIssue,
    previewDayLabel,programPrescriptionSummary,exerciseDisplayName,entryAnswerRebuildPending,
    ProgramEntry,ProgramCompiler,ProgramEntryAdapter,flatProgramFromDefinition,ENTRY_ENVIRONMENTS,
    $,requireEntryValue,entryHubMode,entryIsB,renderEntryMotionPage,releaseSwallowedClick}=host;

  /* A generated candidate's preview is a pure projection of its definition, so
     the review editor rebuilds it the same way after every adjustment. */
  /**
   * @param {EntryProgramDefinition} definition
   * @param {string | null | undefined} route
   * @returns {EntryPreview & { days: EntryPreviewDay[] }}
   */
  function generatedPreview(definition,route){
    /** @type {EntryProgramRow[]} */
    const program=flatProgramFromDefinition(definition,[],1);
    const days=definition.days.filter(day=>day.kind==="training").map((day,index)=>({dayId:day.id,label:day.name,order:index+1,
      exercises:program.filter(row=>row.dayId===day.id).map(cloneSnapshot)}));
    return{source:route,frequency:days.length,program,programDefinition:definition,
      programStructure:{schemaVersion:1,days:days.map(({dayId,label,order})=>({dayId,label,order})),provenance:{source:"generated"}},
      days,customExercises:[],primaryMuscles:[]}}
  /**
   * @param {{ answers?: EntryAnswers }} from
   * @returns {EntryGeneratorRequestResult}
   */
  function entryGeneratorRequest(from){
    const answers=from.answers||{};
    const mapped=answers.programRequest?{ok:true,value:cloneSnapshot(answers.programRequest)}
      :ProgramEntryAdapter.programRequestFromAnswers(answers,host.rawExerciseCatalog);
    if(!mapped.ok)return{ok:false,failure:{code:"rules_changed",conflicts:mapped.conflicts}};
    const canonical=ProgramCompiler.canonicalizeRequest(mapped.value,host.rawExerciseCatalog);
    return canonical.ok?{ok:true,request:canonical.value}
      :{ok:false,failure:{code:"rules_changed",conflicts:canonical.issues}}}
  /**
   * @param {EntryState} from
   * @param {EntryServicesApi | null} services
   * @param {Record<string, unknown>} request
   * @param {EntryProgramDefinition} definition
   * @returns {EntryResult}
   */
  function entryCandidate(from,services,request,definition){
    const answers=from.answers||{},preview=generatedPreview(definition,from.route);
    const days=preview.days;
    const name=t("entry.result.generated_name",{days:days.length});
    return{
      fingerprint:ProgramCompiler.generationIdentity(request,host.rawExerciseCatalog),
      name,
      selected:{id:"generated",source:"generator",daysPerWeek:days.length},
      candidates:[],
      alternative:null,
      preview,
      telemetry:{goal:answers.desiredResult,frequency:String(days.length),family:"generated"},
      explanation:Object.fromEntries(Object.entries({desiredResult:answers.desiredResult,
        structuredExperience:answers.structuredExperience,daysPerWeek:days.length,
        sessionMinutes:answers.sessionMinutes,mainConstraint:answers.environment?.kind}).filter(([,value])=>value!==undefined))}}

  /* Shared links carry working sets and the released rest setting, but not the
     compiler's exercise-class warmups or station transitions. Estimate only the
     time represented by those payload facts; the UI labels it "about" and leaves
     the value absent when the inputs cannot support even that bounded estimate.
     This keeps Import and older shared drafts on their existing paths. */
  /**
   * @param {EntryProgramRow[] | null | undefined} exercises
   * @param {{ restSec?: number | string } | null | undefined} settings
   * @returns {number | null}
   */
  function sharedPreviewDayMinutes(exercises,settings){
    const rows=Array.isArray(exercises)?exercises:[],time=ProgramCompiler?.RULES?.time;
    const rest=Number(settings?.restSec),working=Number(time?.workingSetSeconds),minimum=Number(time?.bufferMinimumSeconds),percent=Number(time?.bufferPercent);
    if(!rows.length||!Number.isFinite(rest)||rest<0||![working,minimum,percent].every(Number.isFinite))return null;
    let subtotal=0;
    for(const exercise of rows){
      const sets=Number(exercise?.sets);
      if(!Number.isInteger(sets)||sets<1)return null;
      subtotal+=sets*working+Math.max(0,sets-1)*rest;
    }
    return Math.ceil((subtotal+Math.max(minimum,Math.ceil(subtotal*percent/100)))/60);
  }
  /**
   * @param {EntryProgramRow[] | null | undefined} program
   * @param {EntryProgramStructure | null | undefined} structure
   * @param {{ restSec?: number | string } | null | undefined} settings
   * @returns {EntryPreviewDay[]}
   */
  function sharedPreviewDays(program,structure,settings){
    const rows=Array.isArray(program)?program:[];
    /** @type {Array<EntryProgramStructureDay & { label: string }>} */
    const sourceDays=Array.isArray(structure?.days)&&structure.days.length
      ?structure.days.map(item=>({dayId:item.dayId,label:item.label||item.dayId,
        ...(item.displayNameKey?{displayNameKey:item.displayNameKey}:{}),
        ...(item.nameOverride?{nameOverride:item.nameOverride}:{})}))
      :[...new Set(rows.map(exercise=>exercise?.day).filter(/** @param {string | undefined} v @returns {v is string} */ v=>Boolean(v)))].map(label=>({dayId:label,label}));
    return sourceDays.filter(day=>day.dayId||day.label).map(day=>{
      const exercises=rows.filter(exercise=>exercise?.dayId?exercise.dayId===day.dayId:exercise.day===day.label).map(cloneSnapshot);
      const estimateMinutes=sharedPreviewDayMinutes(exercises,settings);
      /** @type {EntryPreviewDay} */
      const out={dayId:day.dayId||day.label,label:day.label||day.dayId,
        ...(day.displayNameKey?{displayNameKey:day.displayNameKey}:{}),
        ...(day.nameOverride?{nameOverride:day.nameOverride}:{}),exercises};
      if(estimateMinutes!==null)out.estimateMinutes=estimateMinutes;
      return out;
    });
  }
  /* A canonical preview's day length is the generator's own estimate of that
     day's prescription; a flat preview may carry its own estimate instead. */
  /**
   * @param {EntryPreview | null | undefined} preview
   * @param {EntryPreviewDay | null | undefined} day
   * @returns {number | null}
   */
  function previewDayMinutes(preview,day){
    const estimate=Number(day?.estimateMinutes);
    if(estimate>0)return estimate;
    const canonical=preview?.programDefinition?.days?.find?.(item=>item.id===day?.dayId||item.name===day?.label);
    if(!canonical||typeof ProgramCompiler?.estimateDaySeconds!=="function")return null;
    try{const seconds=ProgramCompiler.estimateDaySeconds(canonical,undefined,host.rawExerciseCatalog);return seconds>0?Math.ceil(seconds/60):null}
    catch{return null}}
  /** @param {EntryPreview | null | undefined} preview */
  function entryPreviewFacts(preview){
    const program=Array.isArray(preview?.program)?preview.program:[];
    const estimates=(preview?.days||[]).map(day=>previewDayMinutes(preview,day)||0).filter(Boolean);
    return{
      exercises:program.length,
      sets:sum(program.map(exercise=>Number(exercise.sets)||0)),
      minMinutes:estimates.length?Math.min(...estimates):null,
      maxMinutes:estimates.length?Math.max(...estimates):null}}
  /** @param {EntryAnswers} [answers] */
  function entryEnvironmentLabel(answers=host.entryState?.answers||{}){
    return entryEnvironmentKindLabel(answers.environment?.kind)}
  /** @param {string | null | undefined} kind */
  function entryEnvironmentKindLabel(kind){
    if(!kind)return"";
    return ENTRY_ENVIRONMENTS.includes(kind)?t(`entry.gym.${kind}`):t(`entry.environment.${kind}`)}
  /**
   * @param {EntryPreview | null | undefined} preview
   * @returns {EntryAnswers}
   */
  function entryPreviewAnswers(preview){
    const answers=host.entryState?.answers||{},meta=preview?.sharedMeta;
    if(host.entryState?.route!=="shared"||!meta||typeof meta!=="object")return answers;
    /** @type {EntryEnvironmentAnswer} */
    const environment={...(answers.environment||{})};
    // A setup draft stored before Plan 067 may still carry shared equipment and
    // muscles; they show as stored, trimmed (no module maps them since then).
    if(Array.isArray(meta.equipment))environment.equipment=meta.equipment.map(value=>String(value).trim().toLowerCase()).filter(Boolean);
    const primaryMuscles=Array.isArray(meta.priorityMuscles)
      ?meta.priorityMuscles.map(value=>String(value).trim()).filter(Boolean):answers.primaryMuscles;
    return{...answers,environment,primaryMuscles};
  }
  /** @param {EntryAnswers} [answers] */
  function entryPriorityLabel(answers=host.entryState?.answers||{}){
    const facts=[];
    const custom=host.entryState?.route==="custom";
    const muscles=answers.primaryMuscles||[];
    if(muscles.length)facts.push(muscles.map(muscle=>{
      const key=String(muscle).trim(),label=t(`entry.muscle.${key}`);
      return label===`entry.muscle.${key}`?key:label;
    }).join(", "));
    if(custom){
      /** @type {Array<[string[] | undefined, EntryMuscleState]>} */
      const groups=[[answers.deEmphasizedMuscles,"deemphasize"],[answers.ignoredMuscles,"ignore"]];
      for(const [muscles,stateKey] of groups){
        const list=muscles||[];
        if(list.length)facts.push(`${entryMuscleStateLabel(stateKey)}: ${list.map(muscle=>{
          const label=t(`entry.muscle.${muscle}`);return label===`entry.muscle.${muscle}`?muscle:label;
        }).join(", ")}`)}}
    const movements=answers.priorityMovements||[];
    if(movements.length)facts.push(movements.map(movement=>tOr(`entry.movement.${movement}`,movement)).join(", "));
    if(!custom){
      const mustHave=(answers.mustHaveExercises||[]).map(exerciseId=>libraryEntry(exerciseId)).filter(Boolean);
      if(mustHave.length)facts.push(t("entry.preview.must_have",{exercises:mustHave.map(libraryName).join(", ")}))}
    return facts.join(" · ")||t("entry.preview.priorities_none")}
  /** @param {EntryAnswers} [answers] */
  function entryExercisePreferenceLabel(answers=host.entryState?.answers||{}){
    const facts=[];
    const included=(answers.mustHaveExercises||[]).map(exerciseId=>libraryEntry(exerciseId)).filter(Boolean);
    const avoided=(answers.exerciseConstraints||[]).map(item=>libraryEntry(item.exerciseId)).filter(Boolean);
    if(included.length)facts.push(t("entry.preview.include",{exercises:included.map(libraryName).join(", ")}));
    if(avoided.length)facts.push(t("entry.preview.avoid",{exercises:avoided.map(libraryName).join(", ")}));
    return facts.join(" · ")||t("entry.preview.exercise_preferences_none")}
  /** @param {string | null | undefined} [route] */
  function entrySourceLabel(route=host.entryState?.route){
    /** @type {Record<string, string>} */
    const labels={
      recommend:t("entry.preview.source.recommend"),custom:t("entry.preview.source.custom"),
      browse:t("entry.preview.source.browse"),build:t("entry.preview.source.build"),
      import:t("entry.preview.source.import"),shared:t("entry.preview.source.shared")};
    return (route&&labels[route])||labels.import}
  /** @param {EntryPreview | null | undefined} preview */
  function entryDurationLabel(preview){
    const facts=entryPreviewFacts(preview);
    if(!facts.minMinutes)return"";
    if(facts.minMinutes===facts.maxMinutes)return t("entry.preview.minutes",{n:facts.minMinutes});
    return t("entry.result.duration",{min:facts.minMinutes,max:facts.maxMinutes})}
  /* Collapse a min/max pair to the exact form when both ends agree. */
  /**
   * @param {number} min
   * @param {number} max
   * @param {string} rangeKey
   * @param {string} exactKey
   */
  function entryRangeLabel(min,max,rangeKey,exactKey){
    return min===max?t(exactKey,{n:min}):t(rangeKey,{min,max})}
  /* A canonical preview adapts where the generator wrote ready prescriptions;
     otherwise the lifter sets the numbers. */
  /** @param {EntryPreview | null | undefined} preview */
  function entryProgressionSentence(preview){
    const definition=preview?.programDefinition;
    if(definition&&Array.isArray(definition.days)){
      const statuses=definition.days.flatMap(day=>day.slots||[]).flatMap(slot=>(slot.prescriptionsByCycle?.[0]?.sets||[]).map(set=>set.status));
      return t(statuses.includes("ready")?"entry.result.why_progression_adaptive":"entry.result.why_progression_manual")}
    return t("entry.result.why_progression",{progression:entryProgressionLabel(preview)})}
  /** @param {EntryPreview | null | undefined} preview */
  function entryProgressionLabel(preview){
    const ids=[...new Set((preview?.program||[]).map(exercise=>exercise.progression?.strategy?.id).filter(/** @param {string | undefined} v @returns {v is string} */ v=>Boolean(v)))];
    /** @type {Record<string, string>} */
    const labels={range:t("program.progression.strategy.range"),rep_goal:t("program.progression.strategy.rep_goal"),
      effort_target:t("program.progression.strategy.effort_target"),anchor_backoff:t("program.progression.strategy.anchor_backoff")};
    return ids.map(id=>labels[id]||id).filter(Boolean).join(" · ")||t("entry.result.progression_default")}
  /**
   * @param {EntryPreview | null | undefined} preview
   * @param {unknown} progressionIssue
   */
  function entryPreviewProgressionCopy(preview, progressionIssue){
    if(progressionIssue)return"entry.preview.progression_incompatible";
    const rows=Array.isArray(preview?.program)?preview.program:[];
    let manual=false,unsupported=false;
    for(const exercise of rows){
      const strategy=exercise?.progression?.strategy;
      if(strategy?.id==="manual"){
        manual=true;
        if(strategy.params?.unsupportedImport)unsupported=true;
        continue;
      }
      const legacy=typeof exercise?.progressionType==="string"?exercise.progressionType.trim():"";
      if(legacy&&legacy!=="double_progression")unsupported=true;
    }
    if(unsupported)return"entry.preview.progression_manual_unsupported";
    if(manual)return"entry.preview.progression_manual";
    return"entry.preview.progression_body"}
  /** @param {number} n */
  function entryExerciseCountLabel(n){return t("entry.preview.exercises",{n,exercise:tp(n,"exercise")})}
  /* Copy for every code the compiler, the entry model and the app can hand the
     interface. Each code maps to a catalog key; a code with no entry is a drift,
     never a raw string on screen: it logs loudly and shows the generic sentence.
     test/program-entry-browser.mjs reads the compiler and entry sources and fails
     when one of them emits a code this table does not know. */
  /** @type {EntryCodeCopyTable} */
  const ENTRY_CODE_COPY=Object.freeze({
    limitation:Object.freeze({
      "home.pull_capability_unavailable":"entry.adjusted.limit.home_pull",
      conditional_slot_unresolved:"entry.adjusted.limit.conditional_slot_unresolved",
      optional_slot_unresolved:"entry.adjusted.limit.optional_slot_unresolved",
      deemphasized_optional_omitted:"entry.adjusted.limit.deemphasized_optional_omitted",
      ignored_direct_work_omitted:"entry.adjusted.limit.ignored_direct_work_omitted",
      "home.posterior_capability_unavailable":"entry.adjusted.limit.home_posterior",
      "capability.demanding_exercise_selected":"entry.adjusted.limit.demanding_exercise",
      "priority.no_room":"entry.adjusted.limit.priority_no_room",
      "priority.at_set_ceiling":"entry.adjusted.limit.priority_at_set_ceiling",
      "priority.no_eligible_slot":"entry.adjusted.limit.priority_no_eligible_slot"}),
    reduction:Object.freeze({
      remove_priority_bonus:"entry.adjusted.reduce.remove_priority_bonus",
      remove_optional:"entry.adjusted.reduce.remove_optional",
      efficient_two_set:"entry.adjusted.reduce.efficient_two_set",
      reselect_redundant:"entry.adjusted.reduce.reselect_redundant",
      omit_redundant:"entry.adjusted.reduce.omit_redundant",
      trim_reducible_assistance:"entry.adjusted.reduce.trim_reducible_assistance",
      omit_accessory:"entry.adjusted.reduce.omit_accessory",
      minimum_dose_single_set:"entry.adjusted.reduce.minimum_dose_single_set"}),
    failure:Object.freeze({
      family_unresolved:"entry.issue.compile",incomplete_answers:"entry.issue.compile",invalid_context:"entry.issue.compile",
      compiler_conflict:"entry.issue.compile",unsupported_blueprint:"entry.issue.compile",invalid_instance:"entry.issue.compile",
      invalid_customization:"entry.issue.compile",unknown_slot:"entry.issue.compile",substitution_unknown:"entry.issue.compile",
      substitution_incompatible:"entry.issue.compile",substitution_prescription_incompatible:"entry.issue.compile",
      rebuild_failed:"entry.issue.compile",build_failed:"entry.issue.compile",compile_threw:"entry.issue.compile",
      build_setup_incomplete:"entry.issue.program_name",
      time_ceiling_conflict:"entry.issue.time_ceiling",ignored_muscle_required:"entry.issue.ignored_required",
      required_slot_unresolved:"entry.issue.required_slot",
      exercise_preference_conflict:"entry.issue.include_avoid",must_have_avoided:"entry.issue.include_avoid",
      must_have_unavailable:"entry.result.must_unavailable_title",
      // Canonical generator conflicts and Generate's own answer mapping.
      time_ceiling_exceeded:"entry.issue.time_ceiling_generated",no_eligible_exercise:"entry.issue.required_slot",
      no_complete_program:"entry.issue.compile",generated_program_invalid:"entry.issue.compile",
      insufficient_candidates:"entry.issue.required_slot",
      policy_identity_unresolved:"entry.issue.compile",invalid_request:"entry.issue.compile",invalid_catalog:"entry.issue.compile",
      unsupported_generation_domain:"entry.issue.compile",
      generation_conflict:"entry.issue.compile",rules_changed:"entry.issue.generic",catalog_unavailable:"entry.issue.compile",
      goal_required:"entry.issue.generic",experience_required:"entry.issue.generic",days_unsupported:"entry.issue.generic",
      environment_required:"entry.issue.generic"}),
    readiness:Object.freeze({
      live_revision_required:"entry.issue.generic",active_program_changed:"entry.conflict.body",
      preview_not_ready:"entry.issue.review_first",candidate_incomplete:"entry.editor.incomplete",
      rules_changed_rebuild_required:"entry.rules_changed.body_rebuild",
      progression_incompatible:"entry.preview.activation_blocked",program_exercises_required:"entry.editor.incomplete",
      program_days_required:"entry.editor.incomplete",exercise_invalid:"entry.editor.exercise_invalid",day_empty:"entry.editor.incomplete"})});
  /**
   * @param {string} kind
   * @param {unknown} code
   * @returns {string | null}
   */
  function entryCodeKey(kind,code){
    /** @type {Readonly<Record<string, Readonly<Record<string, string>> | undefined>>} */
    const tables=ENTRY_CODE_COPY;
    const table=tables[kind]||{},text=String(code??"");
    return table[text]||table[text.split(":")[0]]||null}
  /**
   * @param {string} kind
   * @param {unknown} code
   * @returns {string}
   */
  function entryCodeText(kind,code){
    const key=entryCodeKey(kind,code);
    if(!key){console.error(`program entry: no copy for ${kind} code "${code}"`);return t("entry.issue.generic")}
    return t(key)}
  /* A compile failure as sentences: each conflict the compiler named, else the
     failure's own code. Never the code itself. */
  /** @param {EntryCompileError | null | undefined} failure */
  function entryFailureText(failure){
    const codes=[];
    const obj=failure&&typeof failure==="object"?failure:null;
    const conflicts=Array.isArray(obj?.conflicts)?obj.conflicts:[];
    if(obj?.code==="must_have_unavailable"||obj?.code==="exercise_preference_conflict"||!conflicts.length)codes.push(obj?.code||failure);
    else for(const conflict of conflicts)codes.push(conflict?.code);
    return[...new Set(codes.map(code=>entryCodeText("failure",code)))].join(" ")}

  function entryPreviewHasProgressionIssue(preview=host.entryState?.result?.preview){
    return (Array.isArray(preview?.progressionIncompatibilities)&&preview.progressionIncompatibilities.length>0)||
      (preview?.program||[]).some(exercise=>exercise?.progressionIncompatibility)}
  /* The facts strip: four Mono values, each with its unit beneath (days, minutes
     a session, exercises, working sets). The sentence the catalog always read is
     kept as the strip's accessible text, so meaning is unchanged. */
  /** @param {EntryPreview} preview */
  function renderEntryFactsStrip(preview){
    const facts=entryPreviewFacts(preview),duration=entryDurationLabel(preview);
    const days=(preview.days||[]).length;
    const cells=[
      [String(days),t(days===1?"entry.facts.day_one":"entry.facts.days")],
      facts.minMinutes?[facts.minMinutes===facts.maxMinutes?String(facts.minMinutes):`${facts.minMinutes}–${facts.maxMinutes}`,t("entry.facts.minutes")]:null,
      [String(facts.exercises),tp(facts.exercises,"exercise")],
      [String(facts.sets),t("entry.facts.sets")]].filter(cell=>cell!==null);
    return `<p class="visually-hidden">${esc([entryExerciseCountLabel(facts.exercises),t("entry.preview.sets",{n:facts.sets}),duration].filter(Boolean).join(" · "))}</p>`+
      `<div class="entry__strip" aria-hidden="true">${cells.map(([value,unit])=>
        `<div class="entry__strip-cell"><span class="entry__strip-value">${esc(value)}</span><span class="entry__strip-unit">${esc(unit)}</span></div>`).join("")}</div>`}
  /* What a change did to the program, in one sentence and a Before / Now pair.
     Every review has the slot; the Recommend and Custom reviews fill it when an
     answer changes. `change` is `{lead, before, after, changed, total}`. */
  /** @param {EntryChangeStatement | null} change */
  function renderEntryChangeStatement(change){
    if(!change||!change.key||change.key!==entryChangeKey())return"";
    const sentence=!change.changed?t("entry.change.none"):change.changed===1
      ?t("entry.change.one",{total:change.total}):t("entry.change.many",{n:change.changed,total:change.total});
    const extraNames=change.changedNames&&change.changedNames.length>1
      ?`<p class="entry__change-extra">${esc(t("review.confirm.also_changes",{exercises:change.changedNames.join(", ")}))}</p>`:"";
    return `<div class="entry__change" id="entryChange" tabindex="-1" role="status" aria-live="polite" data-change-statement data-changed="${change.changed}" data-total="${change.total}">`+
      `<p class="entry__change-line">${esc([change.lead,sentence].filter(Boolean).join(" "))}${change.changedNames?.length?` <span class="visually-hidden">${esc(change.changedNames.join(", "))}</span>`:""}</p>`+
      extraNames+
      (change.before&&change.after&&(change.changed||change.before!==change.after)?
        `<dl class="entry__change-grid"><dt>${esc(change.beforeLabel||t("entry.change.before"))}</dt><dd>${monoNums(change.before)}</dd><dt>${esc(change.afterLabel||t("entry.change.after"))}</dt><dd>${monoNums(change.after)}</dd></dl>`:"")+
      `</div>`}
  function renderPreviewStep({merged=false}={}){
    const preview=activeEntryDraft().result?.preview;
    if(!preview)return `<p class="lede" role="alert">${esc(t("entry.error.summary"))}</p>`;
    const previewAnswers=entryPreviewAnswers(preview);
    const days=renderEntryWeek(preview);
    const progressionIssue=entryPreviewHasProgressionIssue(preview);
    const compromises=(preview.limitations||[]).length+(preview.reductions||[]).length;
    const environment=entryEnvironmentLabel(previewAnswers);
    const custom=host.entryState?.route==="custom";
    const reviewRows=[
      {icon:"target",lab:t("entry.preview.priorities"),text:entryPriorityLabel(previewAnswers)},
      ...(custom?[{icon:"dumbbell",lab:t("entry.preview.exercise_preferences"),text:entryExercisePreferenceLabel(previewAnswers)}]:[]),
      {icon:"building",lab:t("entry.preview.equipment"),text:environment||t("entry.preview.equipment_unspecified")},
      {icon:"trend",lab:t("entry.preview.progression"),text:t(entryPreviewProgressionCopy(preview,progressionIssue))},
      {icon:"scale",lab:t("entry.preview.compromises"),text:compromises?t("entry.preview.compromises_some",{n:compromises}):t("entry.preview.compromises_none")},
    ];
    return (merged?`<h2 id="entryCandidateReviewTitle" class="entry__group-lab entry__section-head">${esc(t("entry.preview.title"))}</h2>`:entryHeading(t("entry.preview.title")))+`<p class="onb__explain">${esc(t("entry.preview.lede"))}</p>`+
      (hasActiveProgram()&&!host.entryUiNotice&&host.entryState?.step!=="activation_conflict"
        ?`<p class="entry__active" role="status">${esc(t("entry.active_notice"))}</p>`:"")+
      `<div class="entry__decision"><div class="entry__ident--boxed"><h3>${esc(entryResultName()||activeEntryDraft().answers.programName||t("untitled_program"))}</h3>`+
      `<p class="entry__source"><span>${esc(t("entry.preview.source"))}</span> ${esc(entrySourceLabel())}</p></div>`+
      renderEntryFactsStrip(preview)+
      renderEntryChangeStatement(host.entryChange)+
      `<p class="entry__group-lab entry__section-head">${esc(t("entry.preview.days"))}</p><div class="onb__review">${days.join("")}</div>`+
      /* Each facet keeps its heading element: the review's heading outline is how
         a screen-reader user jumps between Priorities, Equipment, Progression and
         Compromises, so the redesign restyles `h4` rather than demoting it. */
      `<ul class="entry__rows">`+reviewRows.map(row=>`<li class="entry__row"><span class="entry__row-ico icon-mask icon-mask--${esc(row.icon)}" aria-hidden="true"></span><div class="entry__row-body"><h4 class="entry__row-lab">${esc(row.lab)}</h4><p>${esc(row.text)}</p></div></li>`).join("")+`</ul></div>`+
      renderEntryMore()+renderEntryPinned({progressionIssue,configurationIssue:entryNeedsMetricConfiguration()})}
  function renderSharedReviewStep(){
    const preview=host.entryState?.result?.preview;
    if(!preview?.programDefinition)return `<p class="lede" role="alert">${esc(t("entry.error.summary"))}</p>`;
    return `<section id="entryCandidateReview" class="entry__review" aria-labelledby="entryHeading">`+
      `<div id="entryReview" class="entry__adjust ph-no-capture"></div>`+
      renderEntryPinned({progressionIssue:entryPreviewHasProgressionIssue(preview),
        configurationIssue:entryNeedsMetricConfiguration(),reviewIssue:entryAdjustIssue()})+
      `</section>`}
  /* The week is a stack of hairline bands. The first day is open, so the first
     exercise is on the first screen (K-32); the others fold away. */
  /** @param {EntryPreview} preview */
  function renderEntryWeek(preview){
    return (preview.days||[]).map((day,index)=>{
      const exercises=day.exercises||[],sets=sum(exercises.map(exercise=>Number(exercise.sets)||0)),minutes=previewDayMinutes(preview,day);
      const dayName=previewDayLabel(day,index,preview);
      return `<details class="onb__day"${index===0?" open":""}><summary class="onb__dayname"><span class="onb__daynum" aria-hidden="true">${index+1}</span>${esc(dayName)}`+
      `<span>${monoNums(`${entryExerciseCountLabel(exercises.length)} · ${t("entry.preview.sets",{n:sets})}${minutes?` · ${t("entry.preview.minutes",{n:minutes})}`:""}`)}</span></summary>`+
      exercises.map(ex=>{const summary=ex.hasRepTarget===false?programPrescriptionSummary(ex):`${ex.sets}×${ex.min}–${ex.max}`;
        return `<div class="onb__ex"><b>${esc(exerciseDisplayName(ex))}</b>${ex.sets!=null?` · ${esc(summary)}`:""}</div>`}).join("")+
      (!exercises.length?`<div class="onb__ex">${esc(t("program.empty.exercises"))}</div>`:"")+
      `</details>`})}
  function renderEntryMore({edit=true}={}){
    return `<section class="entry__more" aria-labelledby="entryMoreLab"><p class="entry__group-lab entry__section-head" id="entryMoreLab">${esc(t("entry.preview.more"))}</p>`+
      `<div class="entry__confirm-alt">${edit?`<button type="button" id="entryEdit" class="btn btn--steel"><span class="icon-mask icon-mask--pencil icon-mask--sm" aria-hidden="true"></span>${esc(t("entry.preview.edit"))}</button>`:""}`+
      `<button type="button" id="entryRestart" class="btn btn--steel btn--destructive" aria-haspopup="dialog"><span class="icon-mask icon-mask--reset icon-mask--sm" aria-hidden="true"></span>${esc(t("entry.preview.restart"))}</button></div></section>`}
  /* The confirm action is the point of the screen, so it is pinned: a long
     program cannot scroll it away, and a blocked one says why directly above. */
  /* A custom movement arrives without a metric composition until the lifter
     chooses what it records; the program cannot start before that. */
  function entryNeedsMetricConfiguration(){
    try{
      if(!host.entryState)return false;
      /** @type {string[]} */
      const issues=ProgramEntry.candidateActivationIssues(host.entryState);
      return issues.some(issue=>issue.startsWith("metric_configuration_required:"))}
    catch{return false}}
  /** @param {{progressionIssue?: boolean, configurationIssue?: boolean, reviewIssue?: string | null}} [options] */
  function renderEntryPinned({progressionIssue=false,configurationIssue=false,reviewIssue=null}={}){
    const activateLabel=hasActiveProgram()?t("entry.preview.activate_replace"):t("entry.preview.activate_first");
    const blocked=progressionIssue||configurationIssue||!!reviewIssue;
    const reason=progressionIssue?t("entry.preview.activation_blocked"):reviewIssue?t(reviewIssue):t("entry.preview.metrics_required");
    return `<div class="entry__pinned">`+
      (blocked?`<p id="entryActivationStatus" class="entry__reason" role="alert" tabindex="-1">${esc(reason)}</p>`:"")+
      `<button type="button" id="entryActivate" class="btn btn--cta${blocked?" btn--noarrow":""}" data-entry-blocked="${blocked?"true":"false"}"`+
      `${blocked||entryAnswerRebuildPending()?" disabled":""}${blocked?` aria-describedby="entryActivationStatus"`:""}>${esc(activateLabel)}</button></div>`}

  let /** @type {(PromiseLike<unknown> & { cancel?: () => void }) | null} */ entryMotionRun=null,
    /** @type {(() => void) | null} */ entryMotionCleanup=null,
    /** @type {EntryEdgeSwipeState | null} */ entryEdgeSwipe=null,
    /** @type {Element | null} */ entryEdgeUnder=null,
    entrySwipeCommitting=false;
  /** @param {EntryState | null} state */
  function entryMotionRank(state){
    if(!state)return null;
    if(state.route==="recommend"){
      if(state.step==="entry")return-1;
      const index=ProgramEntry.ROUTE_STEPS.recommend.indexOf(state.step);
      return index>=0?index:null}
    return !state.route&&state.step==="entry"?-1:null}
  /** @param {EntryState | null} from @param {EntryState | null} to */
  function entryMotionDirection(from,to){
    if(host.setupEditorOpen||host.entryDialog||host.entryUiNotice==="resume")return null;
    const a=entryMotionRank(from),b=entryMotionRank(to);
    if(a==null||b==null||a===b)return null;
    return b>a?"in":"out"}
  function entryMotionAvailable(){
    const motion=host.entryUiWindow.RepForgeMotion;
    return host.entryUiWindow.__repforgeBooted===true&&!!motion?.animatePush&&motion.available?.()===true&&motion.reducedMotion?.()!==true}
  function entryStandaloneDisplay(){
    try{return window.matchMedia?.("(display-mode: standalone)")?.matches===true}catch{return false}}
  function entryMotionLivePage(){
    const body=$("#onbBody");
    return /** @type {HTMLElement | null} */ (body?.querySelector(":scope > .entry-motion-page:not([aria-hidden='true'])")||null)}
  /** @param {HTMLElement | null} page */
  function cloneEntryMotionPage(page){
    if(!page)return null;
    const copy=/** @type {HTMLElement} */ (page.cloneNode(true));
    copy.id="onbBody";copy.classList.add("onb__body");
    copy.classList.remove("is-push-over","is-push-under","is-edge-swiping");
    copy.style.removeProperty("transform");
    copy.inert=true;copy.setAttribute("aria-hidden","true");copy.dataset.entryMotionCopy="true";
    return copy}
  function removeEntryMotionUnder(){
    entryEdgeUnder?.remove();entryEdgeUnder=null;
    const body=$("#onbBody");
    if(!entryMotionRun&&!body?.querySelector(":scope > .entry-motion-page.is-push-over, :scope > .entry-motion-page.is-push-under"))
      body?.classList.remove("entry-motion-active")}
  function disposeEntryEdgeSwipe(){
    const edge=entryEdgeSwipe;entryEdgeSwipe=null;
    if(!edge)return;
    edge.watch.disconnect();edge.registration.dispose();
    removeEntryMotionUnder()}
  function clearEntryMotion(){
    disposeEntryEdgeSwipe();
    const run=entryMotionRun;entryMotionRun=null;
    run?.cancel?.();
    const cleanup=entryMotionCleanup;entryMotionCleanup=null;
    cleanup?.();
    const body=$("#onbBody");
    /** @type {NodeListOf<HTMLElement> | undefined} */ (body?.querySelectorAll(":scope > .entry-motion-page"))?.forEach(page=>{
      page.classList.remove("is-push-over","is-push-under","is-edge-swiping");
      if(page.dataset.entryMotionCopy==="true")page.remove()});
    body?.classList.remove("entry-motion-active")}
  /** @param {EntryState | null} state @param {EntryMotionPageOptions} [options] */
  function entryMotionPageClasses(state,{hub=!state?.route||state.step==="entry"}={}){
    if(hub)return "entry-body entry-body--entry entry-route--hub entry-motion-page";
    const pageState=requireEntryValue(state);
    return `entry-body entry-body--${pageState.step} entry-route--${pageState.route} entry-motion-page`}
  /** @param {EntryState | null} state @param {string} html @param {EntryMotionPageOptions} [options] */
  function entryMotionPage(state,html,options){
    const page=document.createElement("div");
    page.id="onbBody";
    page.className=entryMotionPageClasses(state,options);
    page.classList.add("onb__body");
    page.innerHTML=html;
    page.inert=true;page.setAttribute("aria-hidden","true");page.dataset.entryMotionCopy="true";
    return page}
  function entryMotionPreviousState(){
    if(!host.entryState||entryHubMode()||!entryIsB())return null;
    const previous=ProgramEntry.back(host.entryState);
    return entryMotionRank(previous)==null?null:previous}
  /** @param {HTMLElement} page */
  function mountEntryEdgeUnder(page){
    if(entryEdgeUnder)return;
    const body=$("#onbBody"),previous=entryMotionPreviousState();
    const under=previous&&renderEntryMotionPage(previous);
    if(!body||!under)return;
    under.classList.add("is-push-under");
    body.classList.add("entry-motion-active");body.append(under);
    entryEdgeUnder=under}
  function syncEntryEdgeSwipe(){
    const page=entryMotionLivePage(),motion=host.entryUiWindow.RepForgeMotion;
    const eligible=page&&entryIsB()&&!entryHubMode()&&!entryMotionRun&&
      (entryMotionRank(host.entryState)??0)>-1&&motion?.registerEdgeSwipeBack&&motion.available?.()===true;
    const onboarding=$("#onboarding");
    onboarding?.classList.toggle("entry-edge-swipe-active",!!eligible&&entryStandaloneDisplay());
    if(entryEdgeSwipe?.page===page&&eligible)return;
    disposeEntryEdgeSwipe();
    if(!eligible||!motion.registerEdgeSwipeBack)return;
    const registration=motion.registerEdgeSwipeBack({page,onCommit:()=>{
      entrySwipeCommitting=true;
      try{releaseSwallowedClick();$("#onbBack")?.click()}finally{entrySwipeCommitting=false}}});
    if(!registration)return;
    const watch=new MutationObserver(()=>{
      if(page.classList.contains("is-edge-swiping"))mountEntryEdgeUnder(page);
      else removeEntryMotionUnder()});
    watch.observe(page,{attributes:true,attributeFilter:["class"]});
    entryEdgeSwipe={page,registration,watch}}
  /** @param {EntryPageTransition} transition */
  function startEntryPageTransition({direction,outgoing}){
    const body=$("#onbBody"),live=entryMotionLivePage(),motion=host.entryUiWindow.RepForgeMotion;
    if(!body||!live||!outgoing||!motion?.animatePush||!entryMotionAvailable()){
      outgoing?.remove();syncEntryEdgeSwipe();return}
    disposeEntryEdgeSwipe();
    const pushed=direction==="in"?live:outgoing;
    const under=direction==="in"?outgoing:live;
    body.classList.add("entry-motion-active");
    under.classList.add("is-push-under");
    pushed.classList.add("is-push-over");
    if(direction==="in")body.append(outgoing);else body.append(outgoing);
    let run;
    const cleanup=()=>{
      outgoing.remove();live.classList.remove("is-push-under","is-push-over");
      body.classList.remove("entry-motion-active");
      if(entryMotionCleanup===cleanup)entryMotionCleanup=null};
    entryMotionCleanup=cleanup;
    run=motion.animatePush(pushed,{direction});
    entryMotionRun=run;
    Promise.resolve(run).then(()=>{
      if(entryMotionRun!==run)return;
      entryMotionRun=null;cleanup();syncEntryEdgeSwipe()})}
  function startEntryEdgeSwipeSync(){
    if(entryMotionRun)return;
    syncEntryEdgeSwipe()}
  function isEntrySwipeCommitting(){return entrySwipeCommitting}

  /** @param {EntryPreviewMountHooks} installHooks */
  function mount(installHooks){
    installHooks(entryExerciseCountLabel,{table:ENTRY_CODE_COPY,key:entryCodeKey,text:entryCodeText});
  }

  return {mount,generatedPreview,entryGeneratorRequest,entryCandidate,
    sharedPreviewDays,previewDayMinutes,entryPreviewFacts,entryEnvironmentLabel,entryEnvironmentKindLabel,
    entryPreviewAnswers,entryPriorityLabel,entryExercisePreferenceLabel,entrySourceLabel,entryDurationLabel,
    entryRangeLabel,entryProgressionSentence,entryPreviewProgressionCopy,entryExerciseCountLabel,entryCodeText,
    entryFailureText,entryPreviewHasProgressionIssue,renderEntryChangeStatement,renderPreviewStep,
    renderSharedReviewStep,renderEntryMore,entryNeedsMetricConfiguration,renderEntryPinned,
    entryMotionDirection,entryMotionAvailable,entryMotionLivePage,cloneEntryMotionPage,clearEntryMotion,
    entryMotionPageClasses,entryMotionPage,startEntryPageTransition,startEntryEdgeSwipeSync,isEntrySwipeCommitting};
});
