(function (root) {
  "use strict";

  const globalObj = /** @type {Record<string, any>} */ (root);
  const GENERATOR_VERSION = "073.5";
  /* Earlier versions this generator reproduces exactly inside their own domain
     (Plan 076): 073.4 is 073.5 restricted to seven regular weeks and at most one
     first or last lighter week. A baseline regenerated as one of them carries its
     stamps and identity, so a program made then can still be compared with what
     its generator made. */
  const BASELINE_VERSIONS = Object.freeze(["073.4"]);
  const LEGACY_DOMAIN_MESSAGE = "Choose a supported split, seven normal cycles, and at most one first or last deload.";

  /** @param {Record<string, any>} request @returns {boolean} */
  function legacyDomain(request) {
    const deload = request.deloadCycles || [];
    return (request.cycles === 7 && deload.length === 0)
      || (request.cycles === 8 && deload.length === 1 && (deload[0] === 1 || deload[0] === 8));
  }

  /** @type {EnginePolicyApi} */
  const POLICY = globalObj?.RepForgeEnginePolicy || (typeof require === "function" ? /** @type {EnginePolicyApi} */ (require("./engine-policy.js")) : null);
  /** @type {GenerationIdentityApi} */
  const IDENTITY = globalObj?.RepForgeGenerationIdentity || (typeof require === "function" ? /** @type {GenerationIdentityApi} */ (require("./generation-identity.js")) : null);
  /** @type {GenerationCandidatesApi} */
  const CANDIDATES = globalObj?.RepForgeGenerationCandidates || (typeof require === "function" ? /** @type {GenerationCandidatesApi} */ (require("./generation-candidates.js")) : null);
  /** @type {GenerationLayoutApi} */
  const LAYOUT = globalObj?.RepForgeGenerationLayout || (typeof require === "function" ? /** @type {GenerationLayoutApi} */ (require("./generation-layout.js")) : null);
  /** @type {ExerciseMetricsApi} */
  const METRIC_DOMAIN = globalObj?.RepForgeExerciseMetrics || (typeof require === "function" ? /** @type {ExerciseMetricsApi} */ (require("./exercise-metrics.js")) : null);
  if (!METRIC_DOMAIN) throw new Error("RepForgeExerciseMetrics unavailable");

  const PROGRAM_SCHEMA_VERSION = 2;
  const SUPPORTED_PROGRAM_SCHEMA_VERSIONS = Object.freeze([1, 2]);
  /** @type {readonly ProgramRole[]} */
  const ROLES = Object.freeze([
    "hypertrophyPrimaryCompound", "hypertrophySecondaryCompound", "hypertrophyAccessory",
    "strengthPrimaryCompound", "strengthSecondaryCompound", "strengthAccessory", "manual",
  ]);
  const SPLITS = Object.freeze(Object.fromEntries(LAYOUT.SPLITS.map((split) => [split.id, Object.freeze({
    compatibleDays: Object.freeze([...split.daysPerWeek]),
    variants: split.variants,
  })])));
  const TIME_CEILINGS = Object.freeze([20, 40, 60, 90, 120, 150]);
  /** @type {readonly PeriodizationPattern[]} */
  const PERIODIZATIONS = Object.freeze(["static", "linear", "reverse_linear", "undulating"]);
  const { GOALS } = POLICY;
  /** @type {readonly ExperienceLevel[]} */
  const EXPERIENCES = Object.freeze(["beginner", "intermediate", "advanced"]);
  const COMPETENCY_KEYS = Object.freeze([
    "pullups10", "pullups5", "pushups15", "inclineBarbell10", "overheadPress10", "bodyweightDips10", "benchPress10",
  ]);
  const REQUEST_ID_LIST_FIELDS = Object.freeze([
    "emphasisMuscleIds", "deprioritizedMuscleIds", "excludedExerciseIds", "excludedMuscleIds", "preferredExerciseIds",
  ]);
  const { MUSCLE_ATTRIBUTION_MAX_LENGTH, isMuscleToken } = METRIC_DOMAIN;
  /** @type {Readonly<Record<string, { readonly semantic: string, readonly unit: string | null }>>} */
  const METRIC_SEMANTICS = Object.freeze(Object.fromEntries(
    METRIC_DOMAIN.DEFINITIONS.map(({ sourceName, semantic, unit }) => [sourceName || semantic, Object.freeze({ semantic, unit })]),
  ));
  /** @type {Readonly<Record<string, string>>} */
  const PRECONDITION_COMPETENCIES = Object.freeze({
    "Barbell bench press preconditions": "benchPress10",
    "Barbell overhead press preconditions": "overheadPress10",
    "45° incline barbell press preconditions": "inclineBarbell10",
    "Bodyweight dip preconditions": "bodyweightDips10",
    "Bodyweight vertical pulls preconditions": "pullups5",
    "Weighted vertical pulls preconditions": "pullups10",
    "Intermediate push-up preconditions": "pushups15",
  });

  const PROGRAM_KEYS = new Set(["schemaVersion", "generatorVersion", "seed", "request", "days", "cycles", "deloadCycles", "provenance"]);
  const DAY_KEYS = new Set(["id", "name", "kind", "order", "slots"]);
  const SLOT_KEYS = new Set(["id", "purposeId", "exerciseId", "sourceExerciseIds", "role", "musclePurposeIds", "movementPatternIds",
    "exerciseTypeId", "metricIds", "metricDefinitions", "metricOrigin", "loadingModel", "prescriptionsByCycle", "order",
    "displayName", "setupNotes", "manualAttribution", "lateralityIds", "executionMode", "alternates"]);
  const MAX_SLOT_ALTERNATES = 5;
  const CYCLE_KEYS = new Set(["cycleIndex", "sets"]);
  const SET_KEYS = new Set(["id", "cycleIndex", "setIndex", "metricType", "metricIds", "metricDefinitions", "targets", "rir", "restSeconds", "status", "provenance"]);
  const REQUEST_KEYS = new Set(["goal", "experience", "daysPerWeek", "timeCeilingMinutes", "gymProfile", "competencyAnswers",
    "movementConfirmations", "emphasisMuscleIds", "deprioritizedMuscleIds", "excludedExerciseIds", "excludedMuscleIds",
    "preferredExerciseIds", "split", "periodization", "cycles", "deloadCycles", "seed", "executionContexts"]);
  const ROOT_PROVENANCE_KEYS = new Set(["source", "policyVersion", "goal", "split", "selection", "approximations", "estimatedSessionSeconds", "focusNotApplied", "generationBudgetMinutes"]);
  const SET_PROVENANCE_KEYS = new Set(["source", "policyVersion", "periodization", "deload", "approximation"]);
  const CUSTOM_EXERCISE_KEYS = new Set(["id", "name", "namePt", "equipment", "primary", "secondary", "notes", "metricIds", "metricDefinitions"]);
  const FORBIDDEN_PERFORMED_KEYS = new Set(["actual", "actuals", "performed", "performedAt", "performedValues", "metricValues", "completed", "completedAt"]);

  /** @param {unknown} value @returns {value is Record<string, any>} */
  const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  /** @param {unknown} value @returns {value is number} */
  const finite = (value) => typeof value === "number" && Number.isFinite(value);
  /** @template T @param {readonly T[]} values @returns {T[]} */
  const unique = (values) => [...new Set(values)];
  /** @template T @param {T} value @returns {T} */
  const clone = (value) => JSON.parse(JSON.stringify(value));
  /** @param {object} object @param {string} key @returns {boolean} */
  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  /** @param {readonly string[]} values @returns {string[]} */
  const sorted = (values) => [...values].sort();
  /** @param {unknown} value @returns {value is string} */
  const structuralId = (value) => typeof value === "string" && value.trim().length > 0;
  /** @param {string} field @param {string} code @param {string} message @returns {CompilerIssue} */
  const fieldIssue = (field, code, message) => ({ field, code, message });
  /** @param {(CompilerIssue | { code: "insufficient_candidates" })[]} conflicts */
  const failure = (conflicts) => ({ ok: false, value: null, conflicts, explanations: [] });

  /** @param {unknown} catalog @returns {catalog is RawCatalogSnapshot} */
  function validCatalog(catalog) {
    return isPlainObject(catalog) && Array.isArray(catalog.exercises) && isPlainObject(catalog.uuidIndex);
  }

  /** @param {RawCatalogSnapshot} catalog @param {unknown} id @returns {CatalogUuidEntry | null} */
  function catalogObject(catalog, id) {
    return typeof id === "string" && owns(catalog.uuidIndex, id) ? catalog.uuidIndex[id] : null;
  }

  /** @param {Record<string, any>} jobValue @param {RawCatalogSnapshot} catalog */
  function resolveJobPolicy(jobValue, catalog) {
    if (Array.isArray(jobValue.patternIds) && Array.isArray(jobValue.muscleIds) && typeof jobValue.exerciseTypeId === "string") {
      /** @type {string[]} */
      const issues = [];
      jobValue.patternIds.forEach((/** @type {string} */ id) => {
        if (catalogObject(catalog, id)?.type !== "movementPattern") issues.push(`movementPattern ${id} is absent or invalid`);
      });
      jobValue.muscleIds.forEach((/** @type {string} */ id) => {
        if (catalogObject(catalog, id)?.type !== "featureMuscleGroup") issues.push(`featureMuscleGroup ${id} is absent or invalid`);
      });
      if (catalogObject(catalog, jobValue.exerciseTypeId)?.type !== "exerciseType") {
        issues.push(`exerciseType ${jobValue.exerciseTypeId} is absent or invalid`);
      }
      return { ...jobValue, patternIds: [...jobValue.patternIds], muscleIds: [...jobValue.muscleIds], issues };
    }
    return { ...jobValue, issues: ["The slot does not carry current catalog identities."] };
  }

  /** @param {Record<string, any>} request @param {RawCatalogSnapshot} catalog @param {CompilerIssue[]} issues */
  function validateRequestGymProfile(request, catalog, issues) {
    if (!isPlainObject(request.gymProfile) || !Array.isArray(request.gymProfile.equipmentIds)) {
      issues.push(fieldIssue("gymProfile.equipmentIds", "equipment_required", "Choose the equipment available in this gym."));
      return;
    }
    for (const key of Object.keys(request.gymProfile)) {
      if (!["equipmentIds", "equipmentLoadsKg"].includes(key)) {
        issues.push(fieldIssue(`gymProfile.${key}`, "unknown_request_field", "This gym input is not supported."));
      }
    }
    const unknown = request.gymProfile.equipmentIds.filter((/** @type {unknown} */ id) => catalogObject(catalog, id)?.type !== "equipment");
    if (unknown.length) issues.push(fieldIssue("gymProfile.equipmentIds", "unknown_equipment", "The equipment profile contains an unknown equipment ID."));
    request.gymProfile.equipmentIds = sorted(unique(request.gymProfile.equipmentIds));
    const loads = request.gymProfile.equipmentLoadsKg;
    if (loads !== undefined) {
      if (!isPlainObject(loads) || Object.entries(loads).some(([id, grid]) => catalogObject(catalog, id)?.type !== "equipment"
        || !Array.isArray(grid) || grid.some((load) => !finite(load) || load < 0))) {
        issues.push(fieldIssue("gymProfile.equipmentLoadsKg", "invalid_request", "Expected catalog equipment IDs and nonnegative load grids."));
      } else if (!Object.keys(loads).length) delete request.gymProfile.equipmentLoadsKg;
    }
  }

  /** @param {Record<string, any>} request @param {RawCatalogSnapshot} catalog @param {CompilerIssue[]} issues */
  function validateRequestListsAndConfirmations(request, catalog, issues) {
    for (const field of REQUEST_ID_LIST_FIELDS) {
      if (request[field] === undefined) request[field] = [];
      if (!Array.isArray(request[field]) || request[field].some((/** @type {unknown} */ id) => typeof id !== "string" || !id)) {
        issues.push(fieldIssue(field, "invalid_id_list", "Expected a list of catalog IDs."));
        continue;
      }
      request[field] = sorted(unique(request[field]));
      const expected = field.includes("Muscle") ? "featureMuscleGroup" : "exercise";
      if (request[field].some((/** @type {string} */ id) => catalogObject(catalog, id)?.type !== expected)) {
        issues.push(fieldIssue(field, "unknown_catalog_id", `Each ID must name a ${expected} record.`));
      }
    }
    if (request.competencyAnswers !== undefined && !isPlainObject(request.competencyAnswers)) {
      issues.push(fieldIssue("competencyAnswers", "invalid_competency_answers", "Expected explicit movement ability answers."));
    }
    request.competencyAnswers = isPlainObject(request.competencyAnswers) ? request.competencyAnswers : {};
    for (const key of Object.keys(request.competencyAnswers)) {
      if (!COMPETENCY_KEYS.includes(key)) issues.push(fieldIssue(`competencyAnswers.${key}`, "unknown_request_field", "This movement ability is not supported."));
    }
    for (const key of COMPETENCY_KEYS) {
      if (request.competencyAnswers[key] === undefined) request.competencyAnswers[key] = null;
      if (![true, false, null].includes(request.competencyAnswers[key])) {
        issues.push(fieldIssue(`competencyAnswers.${key}`, "invalid_competency_answer", "Answer yes, no, or leave this movement ability unconfirmed."));
      }
    }
    if (request.movementConfirmations !== undefined && !isPlainObject(request.movementConfirmations)) {
      issues.push(fieldIssue("movementConfirmations", "invalid_movement_confirmations", "Expected movement confirmations."));
    }
    request.movementConfirmations = isPlainObject(request.movementConfirmations) ? request.movementConfirmations : {};
    for (const [exerciseId, ids] of Object.entries(request.movementConfirmations)) {
      if (catalogObject(catalog, exerciseId)?.type !== "exercise" || !Array.isArray(ids)
        || ids.some((id) => catalogObject(catalog, id)?.type !== "preconditions")) {
        issues.push(fieldIssue(`movementConfirmations.${exerciseId}`, "invalid_movement_confirmation", "Confirmations must name prerequisites for a current catalog exercise."));
      } else request.movementConfirmations[exerciseId] = sorted(unique(ids));
    }
  }

  /** @param {Record<string, any>} request @param {RawCatalogSnapshot} catalog @param {CompilerIssue[]} issues */
  function validateRequestExecutionContexts(request, catalog, issues) {
    if (request.executionContexts !== undefined && !isPlainObject(request.executionContexts)) {
      issues.push(fieldIssue("executionContexts", "invalid_execution_context", "Expected execution contexts."));
    }
    request.executionContexts = isPlainObject(request.executionContexts) ? request.executionContexts : {};
    for (const [exerciseId, mode] of Object.entries(request.executionContexts)) {
      const exercise = catalog.exercises.find((entry) => entry.id === exerciseId);
      if (catalogObject(catalog, exerciseId)?.type !== "exercise" || !["bilateral", "unilateral"].includes(mode)) {
        issues.push(fieldIssue(`executionContexts.${exerciseId}`, "invalid_execution_context", "Choose bilateral or unilateral execution for a current catalog exercise."));
        continue;
      }
      const names = unique((exercise?.laterality || []).map((id) => catalogObject(catalog, id)?.name).filter(Boolean));
      const onlyUnilateral = names.includes("Unilateral") && !names.includes("Bilateral");
      const onlyBilateral = names.includes("Bilateral") && !names.includes("Unilateral");
      if ((onlyUnilateral && mode !== "unilateral") || (onlyBilateral && mode !== "bilateral")) {
        issues.push(fieldIssue(`executionContexts.${exerciseId}`, "conflicting_execution_context", "Execution mode cannot contradict a movement’s sole catalog laterality."));
      }
    }
  }

  /** @param {unknown} rawRequest @param {RawCatalogSnapshot} catalog @returns {{ ok: true, value: Record<string, any> } | { ok: false, issues: CompilerIssue[] }} */
  function validateRequest(rawRequest, catalog) {
    /** @type {CompilerIssue[]} */
    const issues = [];
    if (!isPlainObject(rawRequest)) return { ok: false, issues: [fieldIssue("request", "invalid_request", "Expected a request object.")] };
    for (const key of Object.keys(rawRequest)) {
      if (!REQUEST_KEYS.has(key) || key === "seed") issues.push(fieldIssue(key, "unknown_request_field", "This generation input is not supported."));
    }
    /** @type {Record<string, any>} */
    let request;
    try { request = JSON.parse(IDENTITY.canonicalJSON(rawRequest)); }
    catch { return { ok: false, issues: [fieldIssue("request", "invalid_request", "Expected plain JSON generation inputs.")] }; }
    if (!GOALS.includes(request.goal)) issues.push(fieldIssue("goal", "unsupported_goal", "Choose hypertrophy, strength, or hybrid."));
    if (!EXPERIENCES.includes(request.experience)) issues.push(fieldIssue("experience", "unsupported_experience", "Choose beginner, intermediate, or advanced."));
    if (!Number.isInteger(request.daysPerWeek) || request.daysPerWeek < 2 || request.daysPerWeek > 6) {
      issues.push(fieldIssue("daysPerWeek", "unsupported_frequency", "Training frequency must be between two and six days."));
    }
    if (!TIME_CEILINGS.includes(request.timeCeilingMinutes)) {
      issues.push(fieldIssue("timeCeilingMinutes", "unsupported_time_ceiling", "Choose 20, 40, 60, 90, 120, or 150 minutes."));
    }
    validateRequestGymProfile(request, catalog, issues);
    request.split = request.split ?? "auto";
    if (request.split !== "auto" && !owns(SPLITS, request.split)) issues.push(fieldIssue("split", "unsupported_split", "Choose an authored split."));
    if (Number.isInteger(request.daysPerWeek) && owns(SPLITS, request.split) && !SPLITS[request.split].compatibleDays.includes(request.daysPerWeek)) {
      issues.push(fieldIssue("split", "split_frequency_mismatch", "This split is only available at its authored training frequency."));
    }
    request.periodization = request.periodization ?? "static";
    if (!PERIODIZATIONS.includes(request.periodization)) issues.push(fieldIssue("periodization", "unsupported_periodization", "Choose static, linear, reverse linear, or undulating."));
    request.cycles = request.cycles === undefined ? 7 : request.cycles;
    if (!Number.isInteger(request.cycles) || request.cycles < 1 || request.cycles > 12) {
      issues.push(fieldIssue("cycles", "unsupported_cycle_count", "Cycle count must be between one and twelve."));
    }
    request.deloadCycles = request.deloadCycles === undefined ? [] : request.deloadCycles;
    if (!Array.isArray(request.deloadCycles) || request.deloadCycles.some((/** @type {unknown} */ cycle) =>
      !Number.isInteger(cycle) || /** @type {number} */ (cycle) < 1 || /** @type {number} */ (cycle) > request.cycles)
      || new Set(request.deloadCycles).size !== request.deloadCycles.length) {
      issues.push(fieldIssue("deloadCycles", "invalid_deload_cycles", "Deload cycles must be unique cycle numbers inside this program."));
    }
    validateRequestListsAndConfirmations(request, catalog, issues);
    validateRequestExecutionContexts(request, catalog, issues);
    if (!request.gymProfile) request.gymProfile = { equipmentIds: [] };
    if (Array.isArray(request.emphasisMuscleIds) && Array.isArray(request.deprioritizedMuscleIds)
      && request.emphasisMuscleIds.some((/** @type {string} */ id) => request.deprioritizedMuscleIds.includes(id))) {
      issues.push(fieldIssue("emphasisMuscleIds", "contradictory_muscle_priorities", "A muscle cannot be both prioritized and deprioritized."));
    }
    if (Array.isArray(request.deloadCycles)) request.deloadCycles.sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
    if (request.split === "auto" && Number.isInteger(request.daysPerWeek)) request.split = automaticSplit(request.daysPerWeek);
    return issues.length ? { ok: false, issues } : { ok: true, value: JSON.parse(IDENTITY.canonicalJSON(request)) };
  }

  /** @param {Record<string, any>} request @returns {string[]} */
  function availableSplits(request) {
    return Object.keys(SPLITS).filter((id) => LAYOUT.supportsRequest({
      ...request, split: id, periodization: request.periodization ?? "static",
      cycles: request.cycles ?? 7, deloadCycles: request.deloadCycles || [],
    }));
  }

  /** @param {unknown} request @param {unknown} catalog @returns {{ ok: true, value: Record<string, any> } | { ok: false, issues: CompilerIssue[] }} */
  function canonicalizeRequest(request, catalog) {
    if (!validCatalog(catalog)) return { ok: false, issues: [fieldIssue("catalog", "invalid_catalog", "A raw catalog snapshot is required.")] };
    return validateRequest(request, catalog);
  }

  /** @param {unknown} request @param {unknown} catalog @param {string} [version] @returns {string} */
  function generationIdentity(request, catalog, version = GENERATOR_VERSION) {
    const normalized = canonicalizeRequest(request, catalog);
    if (!normalized.ok || !validCatalog(catalog)) throw new TypeError("Cannot identify invalid generation inputs");
    return IDENTITY.generationIdentity(normalized.value, catalog, version);
  }

  /** @param {number} days @returns {string | undefined} */
  function automaticSplit(days) {
    /** @type {Record<number, string>} */
    const map = {
      2: "full_body", 3: "upper_lower_full", 4: "upper_lower_upper_lower",
      5: "push_pull_legs_upper_lower", 6: "push_pull_legs_push_pull_legs",
    };
    return map[days];
  }

  /** @param {string[]} ids @param {RawCatalogSnapshot} catalog @returns {Set<string>} */
  function equipmentClosure(ids, catalog) {
    /** @type {Set<string>} */
    const closed = new Set();
    for (const id of ids) {
      /** @type {string | undefined} */
      let current = id;
      const chain = new Set();
      while (typeof current === "string" && !chain.has(current)) {
        chain.add(current);
        const equipment = catalogObject(catalog, current);
        if (!equipment || equipment.type !== "equipment") break;
        closed.add(current);
        current = equipment.pluralOf;
      }
    }
    return closed;
  }

  /** @param {CatalogExercise} exercise @param {Record<string, any>} context @param {RawCatalogSnapshot} catalog */
  function equipmentContexts(exercise, context, catalog) {
    const profile = context.gymProfile || context;
    const availableIds = Array.isArray(profile.equipmentIds) ? profile.equipmentIds : [];
    const available = equipmentClosure(availableIds, catalog);
    /** @param {string[] | undefined} ids @param {string} expectedType */
    const groups = (ids, expectedType) => {
      if (!Array.isArray(ids) || ids.length === 0) return [{ groupId: /** @type {string | null} */ (null), equipmentIds: /** @type {string[]} */ ([]) }];
      /** @type {Array<{ groupId: string | null, equipmentIds: string[] }>} */
      const satisfied = [];
      for (const groupId of ids) {
        const group = catalogObject(catalog, groupId);
        if (group?.type === "equipment") {
          if (available.has(groupId)) satisfied.push({ groupId: null, equipmentIds: [groupId] });
          continue;
        }
        if (!group || group.type !== expectedType || !Array.isArray(group.equipment)) continue;
        const required = unique(group.equipment);
        if (required.every((id) => available.has(id))) satisfied.push({ groupId, equipmentIds: sorted(required) });
      }
      return satisfied;
    };
    const resistance = groups(exercise.resistanceEquipmentGroupIds, "resistanceEquipmentGroup");
    const support = groups(exercise.supportEquipmentGroupIds, "supportEquipmentGroup");
    if (!resistance.length || !support.length) return [];
    return resistance.flatMap((resistanceGroup) => support.map((supportGroup) => ({
      resistanceGroupId: resistanceGroup.groupId,
      supportGroupId: supportGroup.groupId,
      equipmentIds: sorted(unique([...resistanceGroup.equipmentIds, ...supportGroup.equipmentIds])),
    })));
  }

  /** @param {CatalogExercise} exercise @param {Record<string, any>} context @param {RawCatalogSnapshot} catalog @returns {{ ok: true, confirmations: string[] } | { ok: false, failures: Array<{ prerequisiteId: string, competency?: string | null, reason: string }> }} */
  function prerequisitesSatisfied(exercise, context, catalog) {
    const ids = Array.isArray(exercise.preconditions) ? exercise.preconditions : [];
    if (!ids.length) return { ok: true, confirmations: [] };
    const confirmations = context.movementConfirmations?.[exercise.id];
    const confirmed = new Set(Array.isArray(confirmations) ? confirmations : []);
    /** @type {Array<{ prerequisiteId: string, competency?: string | null, reason: string }>} */
    const failures = [];
    for (const id of ids) {
      const item = catalogObject(catalog, id);
      if (!item || item.type !== "preconditions") { failures.push({ prerequisiteId: id, reason: "unknown_prerequisite" }); continue; }
      const competency = item.name ? PRECONDITION_COMPETENCIES[item.name] : undefined;
      if (competency) {
        if (context.competencyAnswers?.[competency] === true) continue;
        if (context.competencyAnswers?.[competency] === false) {
          failures.push({ prerequisiteId: id, competency, reason: "competency_answer_no" });
          continue;
        }
      }
      if (confirmed.has(id)) continue;
      failures.push({ prerequisiteId: id, competency: competency || null, reason: "movement_confirmation_required" });
    }
    return failures.length ? { ok: false, failures } : { ok: true, confirmations: ids };
  }

  /** @param {CatalogExercise} exercise @param {RawCatalogSnapshot} catalog @returns {(MetricDefinition | null)[]} */
  function metricDefinitionsFor(exercise, catalog) {
    const ids = Array.isArray(exercise.exerciseMetrics) ? exercise.exerciseMetrics : [];
    const canonical = METRIC_DOMAIN.definitionsForIds(ids);
    const raw = METRIC_DOMAIN.validateRawIds(ids, catalog.uuidIndex, { allowEmpty: true });
    return canonical.ok && raw.ok ? canonical.value : ids.map(() => null);
  }

  /** @param {(MetricDefinition | null)[]} definitions @returns {"reps" | "repsPerSide" | null} */
  function repsSemantic(definitions) {
    if (definitions.some((entry) => entry?.semantic === "reps")) return "reps";
    if (definitions.some((entry) => entry?.semantic === "repsPerSide")) return "repsPerSide";
    return null;
  }

  /** @param {CatalogExercise} exercise @param {Record<string, any>} context @param {RawCatalogSnapshot} catalog @returns {ExecutionMode | null} */
  function executionMode(exercise, context, catalog) {
    const explicit = context.executionContexts?.[exercise.id];
    const names = unique((Array.isArray(exercise.laterality) ? exercise.laterality : [])
      .map((id) => catalogObject(catalog, id)?.name).filter((name) => typeof name === "string"));
    const unilateral = names.includes("Unilateral");
    const bilateral = names.includes("Bilateral");
    if (unilateral && bilateral) return ["bilateral", "unilateral"].includes(explicit) ? explicit : null;
    if (unilateral) return "unilateral";
    if (bilateral) return "bilateral";
    return ["bilateral", "unilateral"].includes(explicit) ? explicit : null;
  }

  /** @type {Readonly<Record<string, string>>} */
  const ROLE_TIER_FIELDS = Object.freeze({
    hypertrophyPrimaryCompound: "hypertrophyPrimaryCompoundRecommendationLevel",
    hypertrophySecondaryCompound: "hypertrophySecondaryCompoundRecommendationLevel",
    hypertrophyAccessory: "hypertrophyAccessoryRecommendationLevel",
    strengthPrimaryCompound: "strengthPrimaryCompoundRecommendationLevel",
    strengthSecondaryCompound: "strengthSecondaryCompoundRecommendationLevel",
    strengthAccessory: "strengthAccessoryRecommendationLevel",
  });

  /** @param {CatalogExercise} exercise @param {string} role @returns {number | null} */
  function roleTier(exercise, role) {
    const field = ROLE_TIER_FIELDS[role];
    const value = field ? exercise[field] : undefined;
    return finite(value) ? value : null;
  }

  /** @param {CatalogExercise} exercise @param {Record<string, any>} resolvedJob @returns {boolean} */
  function matchesPurpose(exercise, resolvedJob) {
    if (!Array.isArray(exercise.movementPattern) || !exercise.movementPattern.some((id) => resolvedJob.patternIds.includes(id))) return false;
    if (!Array.isArray(exercise.primaryFeatureMuscle) || !exercise.primaryFeatureMuscle.some((id) => resolvedJob.muscleIds.includes(id))) return false;
    return exercise.exerciseType === resolvedJob.exerciseTypeId;
  }

  /** @param {CatalogExercise} exercise @param {string[]} excludedMuscleIds @returns {boolean} */
  function excludedByMuscle(exercise, excludedMuscleIds) {
    const trained = unique([
      ...(Array.isArray(exercise.primaryFeatureMuscle) ? exercise.primaryFeatureMuscle : []),
      ...(Array.isArray(exercise.secondaryFeatureMuscle) ? exercise.secondaryFeatureMuscle : []),
    ]);
    return trained.some((id) => excludedMuscleIds.includes(id));
  }

  /** @param {CatalogExercise} exercise @param {Record<string, any>} resolvedJob @param {string} role @param {Record<string, any>} context @param {RawCatalogSnapshot} catalog @param {{ excludedIds: Set<string>, usedIds: Set<string>, usedGroups: Set<string> }} sets @returns {string | null} */
  function candidateFailure(exercise, resolvedJob, role, context, catalog, sets) {
    if (!matchesPurpose(exercise, resolvedJob)) return "purpose_mismatch";
    if (roleTier(exercise, role) === null) return "role_tier_unavailable";
    if ((context.excludedExerciseIds || []).includes(exercise.id) || sets.excludedIds.has(exercise.id)) return "exercise_excluded";
    if (excludedByMuscle(exercise, context.excludedMuscleIds || [])) return "muscle_excluded";
    const metricIds = Array.isArray(exercise.exerciseMetrics) ? exercise.exerciseMetrics : [];
    const metricDefinitions = metricDefinitionsFor(exercise, catalog);
    if (!metricIds.length || metricDefinitions.some((definition) => !definition) || !repsSemantic(metricDefinitions)) {
      return "metric_not_automatically_prescribable";
    }
    if (repsSemantic(metricDefinitions) === "repsPerSide" && !executionMode(exercise, context, catalog)) return "execution_context_required";
    if (!prerequisitesSatisfied(exercise, context, catalog).ok) return "prerequisite_confirmation_required";
    if (!equipmentContexts(exercise, context, catalog).length) return "equipment_unavailable";
    return usedFailure(exercise, sets.usedIds, sets.usedGroups);
  }

  /** @param {{ roleTier: number, _preferred: boolean, exerciseId: string }} left @param {{ roleTier: number, _preferred: boolean, exerciseId: string }} right @returns {number} */
  function compareCandidates(left, right) {
    return left.roleTier - right.roleTier
      || Number(right._preferred) - Number(left._preferred)
      || (left.exerciseId < right.exerciseId ? -1 : left.exerciseId > right.exerciseId ? 1 : 0);
  }

  /** @param {CatalogExercise} exercise @param {Set<string>} usedIds @param {Set<string>} usedGroups @returns {string | null} */
  function usedFailure(exercise, usedIds, usedGroups) {
    if (usedIds.has(exercise.id)) return "exercise_repeated";
    const groupings = Array.isArray(exercise.exclusionGroupings) ? exercise.exclusionGroupings : [];
    return groupings.some((id) => usedGroups.has(id)) ? "exclusion_group_collision" : null;
  }

  /** @param {Record<string, any>} jobValue @param {string} role @param {Record<string, any>} context @param {RawCatalogSnapshot} catalog @param {{ excludedIds: Set<string>, usedIds: Set<string>, usedGroups: Set<string> }} sets */
  function candidatesForJob(jobValue, role, context, catalog, sets) {
    const resolvedJob = resolveJobPolicy(jobValue, catalog);
    if (resolvedJob.issues.length) return [];
    const candidates = [];
    for (const exercise of catalog.exercises) {
      if (candidateFailure(exercise, resolvedJob, role, context, catalog, sets)) continue;
      candidates.push({
        exerciseId: exercise.id,
        roleTier: /** @type {number} */ (roleTier(exercise, role)),
        eligibleEquipmentContexts: equipmentContexts(exercise, context, catalog),
        reasons: ["purpose_match", "required_role_tier", "hard_constraints_passed"],
        _preferred: (context.preferredExerciseIds || []).includes(exercise.id),
        _exercise: exercise,
      });
    }
    return candidates.sort(compareCandidates);
  }

  /** @param {number} frequency @returns {number[] | undefined} */
  function scheduledTrainingIndexes(frequency) {
    /** @type {Record<number, number[]>} */
    const maps = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 2, 4, 6], 5: [0, 1, 2, 4, 6], 6: [0, 1, 2, 4, 5, 6] };
    return maps[frequency];
  }

  /** @param {Record<string, any>} definition @param {string} dayId @returns {string | null} */
  function generatedDayNameKey(definition, dayId) {
    const request = definition?.request;
    if (!request || !owns(SPLITS, request.split) || !Array.isArray(definition.days)) return null;
    const trainingIndexes = scheduledTrainingIndexes(request.daysPerWeek);
    if (!trainingIndexes || !SPLITS[request.split].compatibleDays.includes(request.daysPerWeek)) return null;
    const position = definition.days.findIndex((day) => day?.id === dayId);
    const authoredIndex = trainingIndexes.indexOf(position);
    if (authoredIndex < 0 || definition.days[position].kind !== "training") return null;
    const authored = SPLITS[request.split].variants[request.daysPerWeek]?.days[authoredIndex];
    const name = authored?.name === "Full" ? "Full Body" : authored?.name;
    if (!name || definition.days[position].name !== name) return null;
    return `program.split_day.${name.toLowerCase().replace(/\s+/g, "_")}`;
  }

  /** @param {{ allocate?: (path: string) => string } | string} seed @param {string} value @returns {string} */
  function stableId(seed, value) {
    return typeof seed === "object" && seed?.allocate ? seed.allocate(value) : IDENTITY.digestCanonical([String(seed), value]);
  }

  /** @param {unknown} rawRequest @param {unknown} catalogSnapshot @param {Record<string, any>} [options] */
  function generateProgram(rawRequest, catalogSnapshot, options = {}) {
    const diagnosticVersion = options?.diagnostics;
    /** @type {Record<string, any> | null} */
    const diagnostics = diagnosticVersion === "allocation-lineage@1" ? {
      kind: "taurifer-generation-diagnostics", schemaVersion: 1, version: diagnosticVersion,
      terminalStage: "validation", slots: [],
    } : null;
    /** @param {Record<string, any>} result */
    const finish = (result) => (diagnostics ? { ...result, diagnostics } : result);
    if (diagnosticVersion !== undefined && !diagnostics) {
      return failure([fieldIssue("diagnostics", "invalid_diagnostics", "Choose allocation-lineage@1 or omit diagnostics.")]);
    }
    const policy = POLICY.normalizeEnginePolicy(options?.enginePolicy);
    if (!policy.ok) return finish(failure([{ field: "enginePolicy", code: "invalid_engine_policy", issues: policy.issues }]));
    if (!validCatalog(catalogSnapshot)) return finish(failure([fieldIssue("catalog", "invalid_catalog", "A raw catalog snapshot is required.")]));
    const version = options?.asVersion === undefined ? GENERATOR_VERSION : options.asVersion;
    if (version !== GENERATOR_VERSION && !BASELINE_VERSIONS.includes(version)) {
      return finish(failure([fieldIssue("asVersion", "unsupported_generator_version", `Choose ${BASELINE_VERSIONS.join(", ")} or omit asVersion.`)]));
    }
    const normalized = validateRequest(rawRequest, catalogSnapshot);
    if (!normalized.ok) return finish(failure(normalized.issues));
    const namespace = generationIdentity(normalized.value, catalogSnapshot, version);
    const seedValue = { namespace, allocate: IDENTITY.createIdAllocator(namespace) };
    return finish(generateRecovered(normalized.value, catalogSnapshot, seedValue, policy, diagnostics, version));
  }

  /** @param {SelectedTemplate} template @returns {RepClass} */
  function recoveredRepClass(template) {
    if (template.type === "accessory") return "assistance";
    const isPull = template.exercise.patterns.some((pattern) => ["horizontalPull", "verticalPull"].includes(pattern));
    return template.type === "primary" ? (isPull ? "first_pull" : "first_push_lower")
      : isPull ? "secondary_pull" : "secondary_push_lower";
  }

  /** @param {Record<string, any>} request @param {RepClass} repClass @param {EnginePolicy} policy @returns {number[]} */
  function recoveredDoseCenters(request, repClass, policy) {
    const goal = /** @type {GenerationGoal} */ (request.goal);
    const centers = policy.prescription.periodizedRepCenters[goal][repClass];
    const indices = policy.periodization.indices[request.periodization];
    const regularWeeks = request.cycles - request.deloadCycles.length;
    return indices ? Array.from({ length: regularWeeks }, (_, week) =>
      centers[indices[POLICY.periodizationPosition(request.periodization, week + 1, regularWeeks)]])
      : Array(regularWeeks).fill(policy.prescription.staticRepCenters[goal][repClass]);
  }

  /** @param {number} count @param {EnginePolicy} policy @returns {number} */
  function retainedDeloadSetCount(count, policy) {
    return Math.max(1, Math.floor(policy.deload.setRetention * count));
  }

  /** @param {{ request: Record<string, any>, template: SelectedTemplate, repsKey: string | null, namespace: { allocate: (path: string) => string }, path: string, policy: EnginePolicy, isDefault: boolean, version: string }} args */
  function recoveredPrescriptions({ request, template, repsKey, namespace, path, policy, isDefault, version }) {
    const repClass = recoveredRepClass(template);
    const centers = recoveredDoseCenters(request, repClass, policy);
    const adjustments = policy.prescription.rirAdjustmentsBySetCount;
    const baseRir = policy.prescription.baseRirByClass[repClass];
    const normal = centers.map((center) => Array.from({ length: template.numSets }, (_, index) => ({
      targets: /** @type {Record<string, Record<string, number>>} */ (repsKey ? { [repsKey]: { min: center - 1, max: center + 1 } } : {}),
      rir: repsKey ? Math.max(0, baseRir + adjustments[template.numSets][index]) + (request.experience === "beginner" ? policy.prescription.beginnerRirBonus : 0) : null,
      restSeconds: policy.prescription.restSeconds[template.type === "accessory" ? "accessory" : "compound"],
      status: repsKey ? "ready" : "manual",
    })));
    let normalIndex = 0;
    return Array.from({ length: request.cycles }, (_, index) => {
      const cycleIndex = index + 1;
      const deload = request.deloadCycles.includes(cycleIndex);
      const endpoint = cycleIndex === 1 ? normal[0] : normal[normal.length - 1];
      const source = deload ? endpoint.slice(0, retainedDeloadSetCount(endpoint.length, policy)) : normal[normalIndex++];
      return {
        cycleIndex,
        sets: source.map((set, setIndex) => ({
          ...set,
          id: `set-${stableId(namespace, `${path}/cycle/${cycleIndex}/set/${setIndex + 1}`)}`,
          cycleIndex, setIndex: setIndex + 1, metricType: "source_metrics@1",
          targets: deload && repsKey
            ? { [repsKey]: Object.fromEntries(Object.entries(set.targets[repsKey]).map(([bound, value]) => [bound, value === null ? null : Math.round(policy.deload.repRetention * value)])) }
            : clone(set.targets),
          rir: deload && repsKey ? (set.rir ?? 0) + policy.deload.rirBonus : set.rir,
          provenance: {
            source: isDefault ? (request.periodization === "static" ? "recovered_static_rules" : "recovered_periodized_rules") : "experimental_policy",
            policyVersion: isDefault ? version : "engine-policy@1",
            periodization: request.periodization, deload, approximation: false,
          },
        })),
      };
    });
  }

  /** @param {{ layout: Extract<LayoutResult, { status: "ok" }>, request: Record<string, any>, catalog: RawCatalogSnapshot, selector: CandidateSelector, namespace: { allocate: (path: string) => string }, policyResult: Extract<EnginePolicyResult, { ok: true }>, diagnostics: Record<string, any> | null, version: string }} args */
  function buildRecoveredDays({ layout, request, catalog, selector, namespace, policyResult, diagnostics, version }) {
    const policy = policyResult.value;
    /** @type {Record<string, number>} */
    const estimatedSessionSeconds = {};
    const days = layout.weeklySlots.map((trainingIndex, weekIndex) => {
      const dayId = `day-${stableId(namespace, `week/${weekIndex}`)}`;
      if (trainingIndex === null) return { id: dayId, name: "Rest", kind: "rest", order: weekIndex + 1, slots: [] };
      const source = layout.days[trainingIndex];
      const name = source.name === "Full" ? "Full Body" : source.name;
      estimatedSessionSeconds[dayId] = layout.estimatedSessionSeconds[trainingIndex];
      const slots = source.templates.map((template, slotIndex) => {
        const exercise = template.exercise.raw;
        const metrics = metricDefinitionsFor(exercise, catalog);
        const repsKey = repsSemantic(metrics);
        const accessory = template.type === "accessory";
        const primary = template.type === "primary";
        const strength = request.goal === "strength";
        const role = primary ? (request.goal === "hypertrophy" ? "hypertrophyPrimaryCompound" : "strengthPrimaryCompound")
          : accessory ? (strength ? "strengthAccessory" : "hypertrophyAccessory")
          : strength ? "strengthSecondaryCompound" : "hypertrophySecondaryCompound";
        const path = `day/${trainingIndex}/slot/${slotIndex}`;
        const muscleId = accessory && template.accessoryMuscle ? selector.muscleId(template.accessoryMuscle) : null;
        const slot = {
          id: `slot-${stableId(namespace, `${path}/exercise/${exercise.id}`)}`,
          purposeId: `generated_${template.type}_${accessory ? template.accessoryMuscle : trainingIndex}_${slotIndex}`,
          exerciseId: exercise.id, sourceExerciseIds: [exercise.id], role,
          musclePurposeIds: muscleId ? [muscleId] : [...(exercise.primaryFeatureMuscle || [])],
          movementPatternIds: [...(exercise.movementPattern || [])],
          exerciseTypeId: exercise.exerciseType,
          metricIds: [...(exercise.exerciseMetrics || [])], metricDefinitions: metrics.map((metric) => ({ ...metric })),
          metricOrigin: "source_catalog", lateralityIds: [...(exercise.laterality || [])],
          executionMode: executionMode(exercise, request, catalog),
          loadingModel: { bodyweightCoefficient: finite(exercise.bodyweight) ? exercise.bodyweight : null, assistanceDirection: "subtract" },
          order: slotIndex + 1,
          prescriptionsByCycle: recoveredPrescriptions({ request, template, repsKey, namespace, path, policy, isDefault: policyResult.isDefault, version }),
        };
        if (diagnostics && layout.diagnosticRecords) {
          const record = layout.diagnosticRecords.find((item) => item.template === template);
          if (record) {
            const initialWeekIndex = record.initialDayIndex === undefined ? -1 : layout.weeklySlots.indexOf(record.initialDayIndex);
            diagnostics.slots.push({
              lineage: record.lineage, origin: "recovered_template",
              purposeId: slot.purposeId, slotId: slot.id, exerciseId: slot.exerciseId, repClass: recoveredRepClass(template),
              initialWeekIndex, finalDayId: dayId, baseSetCount: record.baseSetCount,
              afterExperienceSetCount: template.numSets, finalSetCount: template.numSets, retained: true,
            });
          }
        }
        return slot;
      });
      return { id: dayId, name, kind: "training", order: weekIndex + 1, slots };
    });
    return { days, estimatedSessionSeconds };
  }

  /** @param {Record<string, any>} request @param {RawCatalogSnapshot} catalog @param {{ namespace: string, allocate: (path: string) => string }} namespace @param {Extract<EnginePolicyResult, { ok: true }>} policyResult @param {Record<string, any> | null} diagnostics @param {string} [version] */
  function generateRecovered(request, catalog, namespace, policyResult, diagnostics, version = GENERATOR_VERSION) {
    const policy = policyResult.value;
    if (diagnostics) diagnostics.terminalStage = "selection";
    if (version !== GENERATOR_VERSION ? !legacyDomain(request) || !LAYOUT.supportsRequest(request) : !LAYOUT.supportsRequest(request)) {
      return failure([fieldIssue("split", "unsupported_generation_domain", version !== GENERATOR_VERSION ? LEGACY_DOMAIN_MESSAGE
        : "Choose a supported split, four to ten normal cycles, and at most one first or last deload.")]);
    }
    /** @param {CatalogExercise} exercise */
    const hardAllowed = (exercise) => {
      if (request.excludedExerciseIds.includes(exercise.id) || excludedByMuscle(exercise, request.excludedMuscleIds)) return false;
      if (!prerequisitesSatisfied(exercise, request, catalog).ok) return false;
      const metrics = metricDefinitionsFor(exercise, catalog);
      if (!metrics.length || metrics.some((metric) => !metric)) return false;
      return repsSemantic(metrics) !== "repsPerSide" || executionMode(exercise, request, catalog) !== null;
    };
    const selectorResult = createCandidatesSafe(catalog, request, hardAllowed);
    if (!selectorResult.ok) {
      if (!(selectorResult.error instanceof TypeError || selectorResult.error instanceof RangeError)) throw selectorResult.error;
      return failure([fieldIssue("request", "unsupported_generation_domain", selectorResult.error.message)]);
    }
    const selector = selectorResult.value;
    const layout = LAYOUT.generate(request, selector, { enginePolicy: policy, diagnostics: !!diagnostics });
    if (diagnostics) {
      diagnostics.allocation = {
        requestedMinutes: request.timeCeilingMinutes,
        budgetMinutes: layout.status === "unsupported" ? null : layout.budgetMinutes,
        selected: layout.status === "unsupported" ? null : clone(layout.allocations),
        estimatedSecondsByDay: {},
      };
    }
    if (layout.status !== "ok" || layout.days.some((day) => !day.templates.length)) {
      return failure((layout.status === "insufficient" && layout.issues) || [
        fieldIssue("request", layout.status === "unsupported" ? layout.code : "insufficient_candidates",
          "The selected equipment and movement confirmations cannot fill this program."),
      ]);
    }
    const { days, estimatedSessionSeconds } = buildRecoveredDays({ layout, request, catalog, selector, namespace, policyResult, diagnostics, version });
    const output = {
      schemaVersion: PROGRAM_SCHEMA_VERSION, generatorVersion: version, request: clone(request), days,
      cycles: request.cycles, deloadCycles: [...request.deloadCycles],
      provenance: {
        source: policyResult.isDefault ? "recovered_generation_rules" : "experimental_policy",
        policyVersion: policyResult.isDefault ? version : "engine-policy@1",
        goal: request.goal, split: request.split,
        selection: "recovered-pool_then-explicit-preference_then-ascii-id",
        approximations: policyResult.isDefault ? [] : ["experimental-engine-policy"],
        generationBudgetMinutes: layout.budgetMinutes, estimatedSessionSeconds, focusNotApplied: [],
      },
    };
    if (diagnostics) {
      diagnostics.slots = diagnostics.slots.map((/** @type {Record<string, any>} */ { initialWeekIndex, ...record }) => ({
        ...record, initialDayId: initialWeekIndex < 0 ? null : days[initialWeekIndex].id,
      }));
      diagnostics.terminalStage = "definition_validation";
      diagnostics.allocation.estimatedSecondsByDay = clone(estimatedSessionSeconds);
    }
    const checked = inspectProgramDefinition(output, catalog, [], false);
    if (!checked.ok) return failure([{ code: "generated_program_invalid", field: "program", issues: checked.issues }]);
    if (diagnostics) diagnostics.terminalStage = "complete";
    return {
      ok: true, value: output, conflicts: [],
      explanations: [{ code: policyResult.isDefault ? "recovered_initial_rules" : "experimental_engine_policy", generationBudgetMinutes: layout.budgetMinutes }],
      confirmationOffers: confirmationOffers(output, request, catalog),
    };
  }

  /** @param {RawCatalogSnapshot} catalog @param {Record<string, any>} request @param {(exercise: CatalogExercise) => boolean} hardAllowed @returns {{ ok: true, value: CandidateSelector } | { ok: false, error: unknown }} */
  function createCandidatesSafe(catalog, request, hardAllowed) {
    try { return { ok: true, value: CANDIDATES.create(catalog, request, hardAllowed) }; }
    catch (error) { return { ok: false, error }; }
  }

  /** @param {unknown} target @returns {number} */
  function estimateSetReps(target) {
    if (finite(target) && target >= 0) return target;
    if (isPlainObject(target)) {
      if (finite(target.value) && target.value >= 0) return target.value;
      if (finite(target.exact) && target.exact >= 0) return target.exact;
      const repMin = finite(target.min) ? target.min : 8;
      const repMax = finite(target.max) ? target.max : 12;
      return (repMin + repMax) / 2;
    }
    return 10;
  }

  /** @param {Record<string, any>} slot @param {number | undefined} cycleIndex @returns {number} */
  function estimateSlotSeconds(slot, cycleIndex) {
    const cycle = cycleIndex === undefined ? slot.prescriptionsByCycle?.[0]
      : slot.prescriptionsByCycle?.find((/** @type {Record<string, any>} */ entry) => entry.cycleIndex === cycleIndex);
    const cycleSets = Array.isArray(cycle?.sets) ? cycle.sets : [];
    const sets = Number.isInteger(slot._setCount) ? slot._setCount : cycleSets.length;
    if (sets <= 0) return 0;
    const repetitionMetric = slot.metricDefinitions?.find((/** @type {MetricDefinition} */ entry) => entry.semantic === "reps" || entry.semantic === "repsPerSide");
    const repSemantic = repetitionMetric?.semantic;
    const mode = slot._executionMode ?? slot.executionMode;
    const sides = repSemantic === "repsPerSide" && mode === "unilateral" ? 2 : 1;
    const defaultRest = slot.role?.endsWith("Accessory") ? 90 : 120;
    let workSeconds = 0, restSeconds = 0;
    for (let i = 0; i < sets; i += 1) {
      const set = cycleSets[i] ?? cycleSets[0];
      const reps = estimateSetReps(repSemantic ? set?.targets?.[repSemantic] : undefined);
      workSeconds += reps * 4 * sides;
      if (i < sets - 1) {
        const rest = set?.restSeconds;
        restSeconds += finite(rest) && rest >= 0 ? rest : defaultRest;
      }
    }
    return 60 + workSeconds + restSeconds;
  }

  /** @param {Record<string, any>} day @param {number | undefined} cycleIndex @param {unknown} catalogSnapshot @param {Record<string, any>} [options] @returns {number} */
  function estimateDaySeconds(day, cycleIndex, catalogSnapshot, options = {}) {
    const normalizedPolicy = POLICY.normalizeEnginePolicy(options.enginePolicy);
    if (!normalizedPolicy.ok) throw new TypeError("Invalid engine policy for duration estimate");
    const policy = normalizedPolicy.value;
    if (day.kind !== "training") return 0;
    if (validCatalog(catalogSnapshot) && day.slots.length && day.slots.every((/** @type {Record<string, any>} */ slot) => {
      const cycle = cycleIndex === undefined ? slot.prescriptionsByCycle?.[0]
        : slot.prescriptionsByCycle?.find((/** @type {Record<string, any>} */ entry) => entry.cycleIndex === cycleIndex);
      return cycle?.sets?.length && cycle.sets.every((/** @type {Record<string, any>} */ set) => set.provenance?.source === "recovered_static_rules"
        || set.provenance?.source === "recovered_periodized_rules"
        || set.provenance?.source === "experimental_policy"
        || (set.provenance?.source === "lifter_review" && [GENERATOR_VERSION, ...BASELINE_VERSIONS].includes(set.provenance.policyVersion)));
    })) {
      const templates = day.slots.map((/** @type {Record<string, any>} */ slot) => {
        const raw = catalogSnapshot.exercises.find((exercise) => exercise.id === slot.exerciseId);
        const cycle = cycleIndex === undefined ? slot.prescriptionsByCycle[0]
          : slot.prescriptionsByCycle.find((/** @type {Record<string, any>} */ entry) => entry.cycleIndex === cycleIndex);
        if (!raw) return null;
        /** @type {TemplateRoleType} */
        const type = slot.role.endsWith("Accessory") ? "accessory" : slot.role.endsWith("PrimaryCompound") ? "primary" : "secondary";
        return /** @type {SelectedTemplate} */ ({
          exercise: CANDIDATES.describeExercise(raw), numSets: cycle.sets.length,
          restSecondsBySet: cycle.sets.map((/** @type {Record<string, any>} */ set) => set.restSeconds),
          type, accessoryMuscle: null,
        });
      });
      if (templates.every(Boolean)) return LAYOUT.estimateTemplatesSeconds(/** @type {SelectedTemplate[]} */ (templates), policy);
    }
    if (!day.slots.length) return 180;
    return 180 + day.slots.reduce((/** @type {number} */ sum, /** @type {Record<string, any>} */ slot) => sum + estimateSlotSeconds(slot, cycleIndex), 0);
  }

  /** @param {Record<string, any>} program @param {Record<string, any>} request @param {RawCatalogSnapshot} catalog */
  function confirmationOffers(program, request, catalog) {
    /** @type {Array<Record<string, any>>} */
    const offers = [];
    /** @type {Array<{ day: Record<string, any>, slot: Record<string, any> }>} */
    const slots = program.days.flatMap((/** @type {Record<string, any>} */ day) => day.slots.map((/** @type {Record<string, any>} */ slot) => ({ day, slot })));
    for (const { day, slot } of slots) {
      const current = catalog.exercises.find((exercise) => exercise.id === slot.exerciseId);
      if (!current) continue;
      const currentTier = roleTier(current, slot.role);
      if (currentTier === null) continue;
      const currentCandidate = { exerciseId: current.id, roleTier: currentTier, _preferred: request.preferredExerciseIds.includes(current.id) };
      const purpose = { patternIds: slot.movementPatternIds, muscleIds: slot.musclePurposeIds, exerciseTypeId: slot.exerciseTypeId };
      const usedIds = new Set(slots.filter((entry) => entry.slot !== slot).map((entry) => entry.slot.exerciseId));
      const usedGroups = new Set(catalog.exercises.filter((exercise) => usedIds.has(exercise.id)).flatMap((exercise) => exercise.exclusionGroupings || []));
      /** @type {{ candidate: { exerciseId: string, roleTier: number, _preferred: boolean }, prerequisiteIds: string[] } | null} */
      let best = null;
      for (const exercise of catalog.exercises) {
        const prerequisites = prerequisitesSatisfied(exercise, request, catalog);
        if (prerequisites.ok || prerequisites.failures.some((item) => item.reason !== "movement_confirmation_required")) continue;
        const tier = roleTier(exercise, slot.role);
        if (tier === null) continue;
        const candidate = { exerciseId: exercise.id, roleTier: tier, _preferred: request.preferredExerciseIds.includes(exercise.id) };
        if (compareCandidates(candidate, currentCandidate) >= 0 || (best && compareCandidates(candidate, best.candidate) >= 0)) continue;
        const prerequisiteIds = prerequisites.failures.map((item) => item.prerequisiteId).sort();
        const confirmed = {
          ...request,
          movementConfirmations: {
            ...request.movementConfirmations,
            [exercise.id]: unique([...(request.movementConfirmations[exercise.id] || []), ...prerequisiteIds]),
          },
        };
        if (candidateFailure(exercise, purpose, slot.role, confirmed, catalog, { excludedIds: new Set(), usedIds, usedGroups })) continue;
        best = { candidate, prerequisiteIds };
      }
      if (best) {
        offers.push({
          dayId: day.id, slotId: slot.id, currentExerciseId: slot.exerciseId,
          offeredExerciseId: best.candidate.exerciseId, prerequisiteIds: best.prerequisiteIds,
        });
      }
    }
    return offers;
  }

  /** @param {CatalogExercise} exercise @param {string} goal @returns {string | null} */
  function inferManualRole(exercise, goal) {
    const prefix = goal === "strength" ? "strength" : "hypertrophy";
    const altPrefix = prefix === "strength" ? "hypertrophy" : "strength";
    for (const p of [prefix, altPrefix]) {
      for (const s of ["PrimaryCompound", "SecondaryCompound", "Accessory"]) {
        const role = `${p}${s}`;
        if (roleTier(exercise, role) !== null) return role;
      }
    }
    return null;
  }

  /** @param {Record<string, any>} program @param {unknown} context @param {RawCatalogSnapshot} catalog @param {boolean} isManual @returns {Record<string, any>} */
  function normalizeSubstitutionContext(program, context, catalog, isManual) {
    /** @type {Record<string, any>} */
    const normalized = {};
    if (isPlainObject(program.request)) Object.assign(normalized, program.request);
    if (isPlainObject(context)) Object.assign(normalized, context);
    if (isManual) {
      if (!["hybrid", "hypertrophy", "strength"].includes(normalized.goal)) normalized.goal = "hypertrophy";
      if (!["beginner", "intermediate", "advanced"].includes(normalized.experience)) normalized.experience = "intermediate";
      const hasEquip = Array.isArray(normalized.gymProfile?.equipmentIds) || Array.isArray(normalized.equipmentIds);
      if (!hasEquip) {
        const allEquipmentIds = Object.entries(catalog.uuidIndex).filter(([, item]) => item?.type === "equipment").map(([id]) => id);
        const baseProfile = isPlainObject(normalized.gymProfile) ? normalized.gymProfile : {};
        normalized.gymProfile = Object.assign({}, baseProfile, { equipmentIds: allEquipmentIds });
      }
    }
    return normalized;
  }

  /** @param {unknown} program @param {string} slotId @param {unknown} context @param {unknown} catalog @returns {Record<string, any>[]} */
  function findSubstitutions(program, slotId, context, catalog) {
    if (!validCatalog(catalog) || !isPlainObject(program) || !Array.isArray(program.days)) return [];
    /** @type {Record<string, any> | null} */
    let selectedSlot = null;
    for (const day of program.days) {
      if (Array.isArray(day.slots)) selectedSlot = day.slots.find((/** @type {Record<string, any>} */ slot) => slot.id === slotId) || selectedSlot;
    }
    if (!selectedSlot) return [];
    const isManual = selectedSlot.role === "manual";
    if (!isManual && !selectedSlot.purposeId) return [];
    const selectedExercise = catalog.exercises.find((exercise) => exercise.id === selectedSlot.exerciseId);
    if (isManual && !selectedExercise) return [];
    const normalizedContext = normalizeSubstitutionContext(program, context, catalog, isManual);
    /** @type {Set<string>} */
    const excludedIds = new Set([selectedSlot.exerciseId]);
    /** @type {Set<string>} */
    const usedIds = new Set();
    /** @type {Set<string>} */
    const usedGroups = new Set();
    for (const day of program.days) for (const slot of day.slots || []) {
      if (slot.id === slotId) continue;
      usedIds.add(slot.exerciseId);
      const exercise = catalog.exercises.find((entry) => entry.id === slot.exerciseId);
      for (const id of exercise?.exclusionGroupings || []) usedGroups.add(id);
    }
    const patternIds = isManual
      ? (Array.isArray(selectedSlot.movementPatternIds) && selectedSlot.movementPatternIds.length ? selectedSlot.movementPatternIds : (selectedExercise?.movementPattern || []))
      : selectedSlot.movementPatternIds;
    const rawMuscleIds = isManual
      ? (Array.isArray(selectedExercise?.primaryFeatureMuscle) && selectedExercise.primaryFeatureMuscle.length ? selectedExercise.primaryFeatureMuscle : (selectedSlot.musclePurposeIds || []))
      : selectedSlot.musclePurposeIds;
    const exerciseTypeId = isManual
      ? (typeof selectedSlot.exerciseTypeId === "string" ? selectedSlot.exerciseTypeId : (typeof selectedExercise?.exerciseType === "string" ? selectedExercise.exerciseType : null))
      : selectedSlot.exerciseTypeId;
    if (!Array.isArray(patternIds) || !patternIds.length || !Array.isArray(rawMuscleIds) || !rawMuscleIds.length || typeof exerciseTypeId !== "string") return [];
    const effectiveRole = isManual && selectedExercise ? inferManualRole(selectedExercise, normalizedContext.goal) : selectedSlot.role;
    if (!effectiveRole) return [];
    const purposeMuscles = effectiveRole.endsWith("Accessory") ? rawMuscleIds : (selectedExercise?.primaryFeatureMuscle || rawMuscleIds);
    const candidates = candidatesForJob({ purposeId: selectedSlot.purposeId || `manual_${selectedSlot.id}`, patternIds, muscleIds: purposeMuscles, exerciseTypeId },
      effectiveRole, normalizedContext, catalog, { excludedIds, usedIds, usedGroups });
    const selectorResult = createCandidatesSafe(catalog, normalizedContext, (exercise) => prerequisitesSatisfied(exercise, normalizedContext, catalog).ok);
    if (!selectorResult.ok) return [];
    /** @type {TemplateRoleType} */
    const sourceType = effectiveRole.endsWith("PrimaryCompound") ? "primary" : effectiveRole.endsWith("Accessory") ? "accessory" : "secondary";
    return candidates.filter((candidate) => selectorResult.value.eligibleForRole(candidate.exerciseId, sourceType)).map((candidate) => ({
      exerciseId: candidate.exerciseId, roleTier: candidate.roleTier, eligibleEquipmentContexts: candidate.eligibleEquipmentContexts,
      metricIds: [.../** @type {string[]} */ (candidate._exercise.exerciseMetrics)], metricDefinitions: metricDefinitionsFor(candidate._exercise, catalog),
      bodyweightCoefficient: finite(candidate._exercise.bodyweight) ? candidate._exercise.bodyweight : null,
      executionMode: executionMode(candidate._exercise, normalizedContext, catalog), reasons: candidate.reasons,
    }));
  }

  /** @param {unknown} program @param {number} cycleNumber @returns {Record<string, any>[]} */
  function prescriptionsForCycle(program, cycleNumber) {
    if (!isPlainObject(program) || !Array.isArray(program.days) || !Number.isInteger(cycleNumber)) return [];
    /** @type {Record<string, any>[]} */
    const results = [];
    for (const day of program.days) {
      if (day.kind !== "training") continue;
      for (const slot of day.slots || []) {
        const cycle = (slot.prescriptionsByCycle || []).find((/** @type {Record<string, any>} */ entry) => entry.cycleIndex === cycleNumber);
        if (!cycle) continue;
        for (const set of cycle.sets || []) results.push({
          ...clone(set), metricIds: [...slot.metricIds], metricDefinitions: slot.metricDefinitions.map((/** @type {MetricDefinition} */ entry) => ({ ...entry })),
          slotId: slot.id, purposeId: slot.purposeId, exerciseId: slot.exerciseId,
          role: slot.role, loadingModel: clone(slot.loadingModel), dayId: day.id, dayName: day.name,
        });
      }
    }
    return results;
  }

  /** @param {unknown} value @param {Set<string>} allowed @param {string} path @param {string[]} issues @returns {value is Record<string, any>} */
  function checkKeys(value, allowed, path, issues) {
    if (!isPlainObject(value)) { issues.push(`${path}: expected an object`); return false; }
    for (const key of Object.keys(value)) if (!allowed.has(key)) issues.push(`${path}.${key}: unsupported field`);
    return true;
  }

  /** @param {unknown} definitions @param {RawCatalogSnapshot | null} catalog */
  function inspectCustomExerciseDefinitions(definitions, catalog) {
    /** @type {string[]} */
    const issues = [];
    /** @type {Map<string, Record<string, any>>} */
    const byId = new Map();
    if (!Array.isArray(definitions)) return { ok: false, issues: ["customExerciseDefinitions: expected an array"], byId };
    definitions.forEach((custom, index) => {
      const path = `customExerciseDefinitions[${index}]`;
      if (!checkKeys(custom, CUSTOM_EXERCISE_KEYS, path, issues)) return;
      if (typeof custom.id !== "string" || !custom.id.startsWith("custom:") || custom.id.length <= "custom:".length || custom.id.length > 128) {
        issues.push(`${path}.id: invalid custom identity`);
      } else {
        if (byId.has(custom.id) || (catalog && catalogObject(catalog, custom.id))) issues.push(`${path}.id: repeated or shadows catalog ID`);
        byId.set(custom.id, custom);
      }
      if (typeof custom.name !== "string" || !custom.name.trim() || custom.name.length > 200) issues.push(`${path}.name: expected a bounded name`);
      if (owns(custom, "namePt") && (typeof custom.namePt !== "string" || !custom.namePt.trim() || custom.namePt.length > 200)) {
        issues.push(`${path}.namePt: invalid Portuguese name`);
      }
      if (owns(custom, "equipment") && (!Array.isArray(custom.equipment) || custom.equipment.length > 64
        || custom.equipment.some((/** @type {unknown} */ value) => typeof value !== "string" || !value.trim() || value.length > 100))) {
        issues.push(`${path}.equipment: invalid equipment tags`);
      }
      for (const field of ["primary", "secondary"]) if (owns(custom, field)) {
        const value = custom[field];
        if (typeof value !== "string" || value.length > MUSCLE_ATTRIBUTION_MAX_LENGTH
          || (value.trim() !== "" && value.split(",").some((token) => !isMuscleToken(token.trim())))) {
          issues.push(`${path}.${field}: invalid muscle attribution`);
        }
      }
      if (owns(custom, "notes") && (typeof custom.notes !== "string" || custom.notes.length > 2000)) issues.push(`${path}.notes: invalid setup notes`);
      if (!Array.isArray(custom.metricIds) || !Array.isArray(custom.metricDefinitions)) {
        issues.push(`${path}.metricIds and metricDefinitions: required ordered arrays`);
      } else {
        const metrics = METRIC_DOMAIN.validateDefinitions(custom.metricIds, custom.metricDefinitions, { allowEmpty: true });
        if (!metrics.ok) issues.push(...metrics.issues.map((issue) => `${path}.${issue}`));
      }
      rejectPerformedFields(custom, path, issues);
    });
    return { ok: issues.length === 0, issues, byId };
  }

  /** @param {unknown} definitions @param {unknown} [catalogSnapshot] @returns {ValidationResult} */
  function validateCustomExerciseDefinitions(definitions, catalogSnapshot) {
    const checked = inspectCustomExerciseDefinitions(definitions, validCatalog(catalogSnapshot) ? catalogSnapshot : null);
    return { ok: checked.ok, issues: checked.issues };
  }

  /** @param {unknown} value @param {string} path @param {string[]} issues @param {Set<object>} [seen] */
  function rejectPerformedFields(value, path, issues, seen = new Set()) {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_PERFORMED_KEYS.has(key)) issues.push(`${path}.${key}: performed values do not belong in a program definition`);
      rejectPerformedFields(child, `${path}.${key}`, issues, seen);
    }
  }

  /** @param {Record<string, any>} request @param {string[]} issues */
  function validateSnapshotStructuralIds(request, issues) {
    for (const field of REQUEST_ID_LIST_FIELDS) {
      if (Array.isArray(request[field]) && request[field].some((/** @type {unknown} */ id) => !structuralId(id))) {
        issues.push(`program.request.${field}: expected nonempty identity strings`);
      }
    }
    if (Array.isArray(request.gymProfile?.equipmentIds) && request.gymProfile.equipmentIds.some((/** @type {unknown} */ id) => !structuralId(id))) {
      issues.push("program.request.gymProfile.equipmentIds: expected nonempty identity strings");
    }
    for (const field of ["movementConfirmations", "executionContexts"]) if (isPlainObject(request[field])) {
      for (const [id, value] of Object.entries(request[field])) {
        if (!structuralId(id) || (field === "movementConfirmations" && Array.isArray(value) && value.some((item) => !structuralId(item)))) {
          issues.push(`program.request.${field}.${id}: invalid identity`);
        }
      }
    }
    if (isPlainObject(request.gymProfile?.equipmentLoadsKg) && Object.keys(request.gymProfile.equipmentLoadsKg).some((id) => !structuralId(id))) {
      issues.push("program.request.gymProfile.equipmentLoadsKg: invalid identity");
    }
  }

  /** @param {unknown} request @param {RawCatalogSnapshot | null} catalog @param {string[]} issues @param {boolean} [structureOnly] */
  function validateRequestSnapshot(request, catalog, issues, structureOnly = false) {
    if (!checkKeys(request, REQUEST_KEYS, "program.request", issues)) return;
    if (request.goal !== undefined && !GOALS.includes(request.goal)) issues.push("program.request.goal: unsupported");
    if (request.experience !== undefined && !EXPERIENCES.includes(request.experience)) issues.push("program.request.experience: unsupported");
    if (request.daysPerWeek !== undefined && (!Number.isInteger(request.daysPerWeek) || request.daysPerWeek < 2 || request.daysPerWeek > 6)) issues.push("program.request.daysPerWeek: unsupported");
    if (request.timeCeilingMinutes !== undefined && !TIME_CEILINGS.includes(request.timeCeilingMinutes)) issues.push("program.request.timeCeilingMinutes: unsupported");
    if (request.split !== undefined && (structureOnly ? !structuralId(request.split) : request.split !== "auto" && !owns(SPLITS, request.split))) issues.push("program.request.split: unsupported");
    if (request.periodization !== undefined && !PERIODIZATIONS.includes(request.periodization)) issues.push("program.request.periodization: unsupported");
    if (request.cycles !== undefined && (!Number.isInteger(request.cycles) || request.cycles < 1 || request.cycles > 12)) issues.push("program.request.cycles: unsupported");
    if (request.seed !== undefined && typeof request.seed !== "string") issues.push("program.request.seed: expected a string");
    if (request.gymProfile !== undefined && checkKeys(request.gymProfile, new Set(["equipmentIds", "equipmentLoadsKg"]), "program.request.gymProfile", issues)) {
      if (!Array.isArray(request.gymProfile.equipmentIds) || request.gymProfile.equipmentIds.some((/** @type {unknown} */ id) => typeof id !== "string" || (catalog && catalogObject(catalog, id)?.type !== "equipment"))) {
        issues.push("program.request.gymProfile.equipmentIds: invalid catalog IDs");
      }
      if (request.gymProfile.equipmentLoadsKg !== undefined) {
        if (!isPlainObject(request.gymProfile.equipmentLoadsKg)) issues.push("program.request.gymProfile.equipmentLoadsKg: expected a record");
        else for (const [id, loads] of Object.entries(request.gymProfile.equipmentLoadsKg)) {
          if ((catalog && catalogObject(catalog, id)?.type !== "equipment") || !Array.isArray(loads) || loads.some((load) => !finite(load) || load < 0)) {
            issues.push(`program.request.gymProfile.equipmentLoadsKg.${id}: invalid load grid`);
          }
        }
      }
    }
    for (const field of REQUEST_ID_LIST_FIELDS) {
      if (request[field] === undefined) continue;
      const expected = field.includes("Muscle") ? "featureMuscleGroup" : "exercise";
      if (!Array.isArray(request[field]) || request[field].some((/** @type {unknown} */ id) => typeof id !== "string" || (catalog && catalogObject(catalog, id)?.type !== expected))) {
        issues.push(`program.request.${field}: invalid catalog IDs`);
      }
    }
    if (request.competencyAnswers !== undefined && checkKeys(request.competencyAnswers, new Set(COMPETENCY_KEYS), "program.request.competencyAnswers", issues)) {
      for (const [key, answer] of Object.entries(request.competencyAnswers)) {
        if (![true, false, null].includes(answer)) issues.push(`program.request.competencyAnswers.${key}: invalid answer`);
      }
    }
    if (request.movementConfirmations !== undefined) {
      if (!isPlainObject(request.movementConfirmations)) issues.push("program.request.movementConfirmations: expected a record");
      else for (const [exerciseId, ids] of Object.entries(request.movementConfirmations)) {
        if ((catalog && catalogObject(catalog, exerciseId)?.type !== "exercise") || !Array.isArray(ids)
          || ids.some((id) => catalog && catalogObject(catalog, id)?.type !== "preconditions")) {
          issues.push(`program.request.movementConfirmations.${exerciseId}: invalid prerequisite IDs`);
        }
      }
    }
    if (request.executionContexts !== undefined) {
      if (!isPlainObject(request.executionContexts)) issues.push("program.request.executionContexts: expected a record");
      else for (const [id, mode] of Object.entries(request.executionContexts)) {
        if ((catalog ? catalogObject(catalog, id)?.type !== "exercise" : !structureOnly) || !["bilateral", "unilateral"].includes(mode)) {
          issues.push(`program.request.executionContexts.${id}: invalid execution mode`);
        }
      }
    }
    if (structureOnly) validateSnapshotStructuralIds(request, issues);
    if (request.deloadCycles !== undefined && (!Array.isArray(request.deloadCycles)
      || request.deloadCycles.some((/** @type {unknown} */ cycle) => !Number.isInteger(cycle) || /** @type {number} */ (cycle) < 1 || /** @type {number} */ (cycle) > (request.cycles || 12)))) {
      issues.push("program.request.deloadCycles: invalid cycles");
    }
  }

  /** @param {Record<string, any>} program @param {boolean} structureOnly @param {string[]} issues */
  function inspectProgramProvenance(program, structureOnly, issues) {
    if (!checkKeys(program.provenance, ROOT_PROVENANCE_KEYS, "program.provenance", issues)) return false;
    for (const key of ["source", "policyVersion"]) {
      if (typeof program.provenance[key] !== "string" || !program.provenance[key]) issues.push(`program.provenance.${key}: required`);
    }
    if (program.provenance.goal !== undefined && !GOALS.includes(program.provenance.goal)) issues.push("program.provenance.goal: unsupported");
    if (program.provenance.split !== undefined && (structureOnly ? !structuralId(program.provenance.split) : program.provenance.split !== "auto" && !owns(SPLITS, program.provenance.split))) {
      issues.push("program.provenance.split: unsupported");
    }
    if (program.provenance.generationBudgetMinutes !== undefined && (!finite(program.provenance.generationBudgetMinutes) || program.provenance.generationBudgetMinutes <= 0)) {
      issues.push("program.provenance.generationBudgetMinutes: expected a positive number");
    }
    if (program.provenance.selection !== undefined && typeof program.provenance.selection !== "string") issues.push("program.provenance.selection: expected a string");
    if (program.provenance.approximations !== undefined && (!Array.isArray(program.provenance.approximations) || program.provenance.approximations.some((/** @type {unknown} */ entry) => typeof entry !== "string"))) {
      issues.push("program.provenance.approximations: invalid list");
    }
    if (program.provenance.estimatedSessionSeconds !== undefined && (!isPlainObject(program.provenance.estimatedSessionSeconds)
      || Object.values(program.provenance.estimatedSessionSeconds).some((seconds) => !finite(seconds) || seconds < 0))) {
      issues.push("program.provenance.estimatedSessionSeconds: invalid estimates");
    }
    if (program.provenance.focusNotApplied !== undefined && (!Array.isArray(program.provenance.focusNotApplied)
      || program.provenance.focusNotApplied.some((/** @type {unknown} */ entry) => !isPlainObject(entry) || typeof entry.muscleId !== "string" || typeof entry.reason !== "string"))) {
      issues.push("program.provenance.focusNotApplied: invalid entries");
    }
    return true;
  }

  /** @param {Record<string, any>} slot @param {string} slotPath @param {Record<string, any>} ctx */
  function inspectSlotPrescriptions(slot, slotPath, ctx) {
    const { program, prescriptionIds, issues } = ctx;
    if (!Array.isArray(slot.prescriptionsByCycle) || slot.prescriptionsByCycle.length !== program.cycles) {
      issues.push(`${slotPath}.prescriptionsByCycle: expected one list per cycle`);
      return;
    }
    for (const [cycleIndex, cycle] of slot.prescriptionsByCycle.entries()) {
      const cyclePath = `${slotPath}.prescriptionsByCycle[${cycleIndex}]`;
      if (!checkKeys(cycle, CYCLE_KEYS, cyclePath, issues)) continue;
      if (cycle.cycleIndex !== cycleIndex + 1 || !Array.isArray(cycle.sets)) issues.push(`${cyclePath}: malformed or unordered cycle`);
      if (!Array.isArray(cycle.sets)) continue;
      for (const [setIndex, set] of cycle.sets.entries()) {
        const setPath = `${cyclePath}.sets[${setIndex}]`;
        if (!checkKeys(set, SET_KEYS, setPath, issues)) continue;
        if (typeof set.id !== "string" || !set.id || prescriptionIds.has(set.id)) issues.push(`${setPath}.id: missing or repeated`);
        prescriptionIds.add(set.id);
        if (set.cycleIndex !== cycle.cycleIndex || set.setIndex !== setIndex + 1) issues.push(`${setPath}: cycle/set order mismatch`);
        if (set.metricType !== "source_metrics@1") issues.push(`${setPath}.metricType: unsupported`);
        if (set.metricIds !== undefined || set.metricDefinitions !== undefined) {
          if (!Array.isArray(set.metricIds) || JSON.stringify(set.metricIds) !== JSON.stringify(slot.metricIds)) issues.push(`${setPath}.metricIds: differs from slot composition`);
          if (!Array.isArray(set.metricDefinitions) || JSON.stringify(set.metricDefinitions) !== JSON.stringify(slot.metricDefinitions)) issues.push(`${setPath}.metricDefinitions: differs from slot definitions`);
        }
        const targets = METRIC_DOMAIN.validateTargets(slot.metricIds || [], set.targets);
        if (!targets.ok) issues.push(...targets.issues.map((issue) => `${setPath}.${issue}`));
        if (set.rir !== null && (!finite(set.rir) || set.rir < 0 || set.rir > 6)) issues.push(`${setPath}.rir: outside 0–6`);
        if (set.restSeconds !== null && (!Number.isSafeInteger(set.restSeconds) || set.restSeconds < 0 || set.restSeconds > 86400)) issues.push(`${setPath}.restSeconds: invalid`);
        if (!["ready", "manual", "configuration_required"].includes(set.status)) issues.push(`${setPath}.status: unsupported`);
        if (!slot.metricIds?.length && set.status !== "configuration_required") issues.push(`${setPath}.status: explicit metric configuration required`);
        if (slot.metricOrigin === "user_defined" && slot.metricIds?.length && set.status !== "manual") issues.push(`${setPath}.status: user-defined metrics require a manual prescription`);
        if (!checkKeys(set.provenance, SET_PROVENANCE_KEYS, `${setPath}.provenance`, issues)) continue;
        if (typeof set.provenance.source !== "string" || !set.provenance.source || typeof set.provenance.policyVersion !== "string" || !set.provenance.policyVersion) {
          issues.push(`${setPath}.provenance: source and policyVersion required`);
        }
        if (set.provenance.periodization !== undefined && !PERIODIZATIONS.includes(set.provenance.periodization)) issues.push(`${setPath}.provenance.periodization: unsupported`);
        if (set.provenance.deload !== undefined && typeof set.provenance.deload !== "boolean") issues.push(`${setPath}.provenance.deload: expected boolean`);
        if (set.provenance.approximation !== undefined && typeof set.provenance.approximation !== "boolean") issues.push(`${setPath}.provenance.approximation: expected boolean`);
      }
    }
  }

  /** @param {Record<string, any>} slot @param {string} slotPath @param {Record<string, any>} ctx */
  function inspectSlotCatalogAndAlternates(slot, slotPath, ctx) {
    const { catalog, customById, issues } = ctx;
    if (checkKeys(slot.loadingModel, new Set(["bodyweightCoefficient", "assistanceDirection"]), `${slotPath}.loadingModel`, issues)) {
      if (slot.loadingModel.bodyweightCoefficient !== null
        && (!finite(slot.loadingModel.bodyweightCoefficient) || slot.loadingModel.bodyweightCoefficient < 0 || slot.loadingModel.bodyweightCoefficient > 1)) {
        issues.push(`${slotPath}.loadingModel.bodyweightCoefficient: invalid`);
      }
      if (slot.loadingModel.assistanceDirection !== undefined && !["subtract", null].includes(slot.loadingModel.assistanceDirection)) {
        issues.push(`${slotPath}.loadingModel.assistanceDirection: unsupported`);
      }
    }
    if (slot.alternates !== undefined) {
      if (!Array.isArray(slot.alternates)) issues.push(`${slotPath}.alternates: expected an array`);
      else {
        if (slot.alternates.length > MAX_SLOT_ALTERNATES) issues.push(`${slotPath}.alternates: at most ${MAX_SLOT_ALTERNATES} alternates`);
        const seenAlternates = new Set();
        slot.alternates.forEach((/** @type {unknown} */ id, /** @type {number} */ alternateIndex) => {
          const alternatePath = `${slotPath}.alternates[${alternateIndex}]`;
          if (typeof id !== "string" || !id) { issues.push(`${alternatePath}: expected an exercise ID`); return; }
          if (seenAlternates.has(id)) issues.push(`${alternatePath}: repeated alternate`);
          seenAlternates.add(id);
          if (id === slot.exerciseId) issues.push(`${alternatePath}: the slot's own exercise is not an alternate`);
          if (catalog && !customById.has(id) && !catalog.exercises.some((/** @type {CatalogExercise} */ entry) => entry.id === id)) {
            issues.push(`${alternatePath}: unknown catalog or custom exercise`);
          }
        });
      }
    }
    const custom = customById.get(slot.exerciseId);
    if (custom) {
      if (slot.metricOrigin !== "user_defined") issues.push(`${slotPath}.metricOrigin: custom exercises require user-defined metrics`);
      if (JSON.stringify(slot.metricIds) !== JSON.stringify(custom.metricIds)) issues.push(`${slotPath}.metricIds: differs from custom definition`);
      if (JSON.stringify(slot.metricDefinitions) !== JSON.stringify(custom.metricDefinitions)) issues.push(`${slotPath}.metricDefinitions: differs from custom definition`);
    }
    if (catalog) {
      const exercise = catalog.exercises.find((/** @type {CatalogExercise} */ entry) => entry.id === slot.exerciseId) || null;
      if (!exercise && !custom) issues.push(`${slotPath}.exerciseId: unknown catalog or custom exercise`);
      if (exercise) {
        const sourceMetrics = Array.isArray(exercise.exerciseMetrics) ? exercise.exerciseMetrics : [];
        if (sourceMetrics.length > 0) {
          if (slot.metricOrigin !== "source_catalog" || JSON.stringify(slot.metricIds) !== JSON.stringify(sourceMetrics)) {
            issues.push(`${slotPath}.metricIds: must match source catalog composition`);
          }
          const rawMetrics = METRIC_DOMAIN.validateRawIds(slot.metricIds, catalog.uuidIndex);
          if (!rawMetrics.ok) issues.push(...rawMetrics.issues.map((issue) => `${slotPath}.${issue}`));
        } else if (slot.metricOrigin === "user_defined") {
          if (slot.role !== "manual") issues.push(`${slotPath}.metricOrigin: manual role required for metricless source selection`);
        } else if (slot.metricIds?.length) issues.push(`${slotPath}.metricIds: metricless source must be configured explicitly`);
        const sourceCoefficient = finite(exercise.bodyweight) ? exercise.bodyweight : null;
        if (slot.loadingModel?.bodyweightCoefficient !== sourceCoefficient) issues.push(`${slotPath}.loadingModel.bodyweightCoefficient: differs from source catalog`);
      }
    }
    if (slot.metricOrigin === "user_defined" && slot.role !== "manual") issues.push(`${slotPath}.metricOrigin: manual role required`);
  }

  /** @param {Record<string, any>} slot @param {number} slotIndex @param {string} dayPath @param {Record<string, any>} ctx */
  function inspectSlot(slot, slotIndex, dayPath, ctx) {
    const { catalog, structureOnly, slotIds, generatedExerciseIds, issues } = ctx;
    const slotPath = `${dayPath}.slots[${slotIndex}]`;
    if (!checkKeys(slot, SLOT_KEYS, slotPath, issues)) return;
    if (typeof slot.id !== "string" || !slot.id || slotIds.has(slot.id)) issues.push(`${slotPath}.id: missing or repeated`);
    slotIds.add(slot.id);
    if (slot.order !== slotIndex + 1) issues.push(`${slotPath}.order: must follow day slot order`);
    if (typeof slot.purposeId !== "string" || !slot.purposeId) issues.push(`${slotPath}.purposeId: required`);
    if (typeof slot.exerciseId !== "string" || !slot.exerciseId) issues.push(`${slotPath}.exerciseId: required`);
    else if (slot.role !== "manual") {
      if (generatedExerciseIds.has(slot.exerciseId)) issues.push(`${slotPath}.exerciseId: generated exercise repeated`);
      generatedExerciseIds.add(slot.exerciseId);
    }
    if (!ROLES.includes(slot.role)) issues.push(`${slotPath}.role: unsupported`);
    if (!Array.isArray(slot.sourceExerciseIds) || !slot.sourceExerciseIds.includes(slot.exerciseId)
      || slot.sourceExerciseIds.some((/** @type {unknown} */ id) => typeof id !== "string")) {
      issues.push(`${slotPath}.sourceExerciseIds: must include selected exercise`);
    }
    for (const field of ["musclePurposeIds", "movementPatternIds", "metricIds", "metricDefinitions"]) {
      if (!Array.isArray(slot[field])) issues.push(`${slotPath}.${field}: expected an array`);
    }
    if (structureOnly) {
      for (const field of ["sourceExerciseIds", "musclePurposeIds", "movementPatternIds", "lateralityIds"]) {
        if (Array.isArray(slot[field]) && slot[field].some((/** @type {unknown} */ id) => !structuralId(id))) issues.push(`${slotPath}.${field}: expected nonempty identity strings`);
      }
      if (slot.exerciseTypeId !== undefined && !structuralId(slot.exerciseTypeId)) issues.push(`${slotPath}.exerciseTypeId: expected a nonempty identity string`);
    }
    if (catalog && Array.isArray(slot.musclePurposeIds) && slot.musclePurposeIds.some((/** @type {unknown} */ id) => catalogObject(catalog, id)?.type !== "featureMuscleGroup")) issues.push(`${slotPath}.musclePurposeIds: invalid feature muscle IDs`);
    if (catalog && Array.isArray(slot.movementPatternIds) && slot.movementPatternIds.some((/** @type {unknown} */ id) => catalogObject(catalog, id)?.type !== "movementPattern")) issues.push(`${slotPath}.movementPatternIds: invalid movement pattern IDs`);
    if (catalog && slot.exerciseTypeId !== undefined && catalogObject(catalog, slot.exerciseTypeId)?.type !== "exerciseType") issues.push(`${slotPath}.exerciseTypeId: invalid exercise type ID`);
    if (slot.displayName !== undefined && (typeof slot.displayName !== "string" || slot.displayName.length > 200)) issues.push(`${slotPath}.displayName: invalid text`);
    if (slot.setupNotes !== undefined && (typeof slot.setupNotes !== "string" || slot.setupNotes.length > 2000)) issues.push(`${slotPath}.setupNotes: invalid text`);
    if (slot.manualAttribution !== undefined) {
      if (slot.role !== "manual" || !checkKeys(slot.manualAttribution, new Set(["primary", "secondary"]), `${slotPath}.manualAttribution`, issues)) {
        issues.push(`${slotPath}.manualAttribution: manual slots only`);
      } else for (const [field, text] of Object.entries(slot.manualAttribution)) {
        if (typeof text !== "string" || text.length > MUSCLE_ATTRIBUTION_MAX_LENGTH || text.split(",").some((token) => !isMuscleToken(token.trim()))) {
          issues.push(`${slotPath}.manualAttribution.${field}: invalid muscle label`);
        }
      }
    }
    if (slot.lateralityIds !== undefined && (!Array.isArray(slot.lateralityIds) || slot.lateralityIds.some((/** @type {unknown} */ id) => catalog && catalogObject(catalog, id)?.type !== "laterality"))) issues.push(`${slotPath}.lateralityIds: invalid`);
    if (slot.executionMode !== undefined && slot.executionMode !== null && !["bilateral", "unilateral"].includes(slot.executionMode)) issues.push(`${slotPath}.executionMode: invalid`);
    if (!["source_catalog", "user_defined"].includes(slot.metricOrigin)) issues.push(`${slotPath}.metricOrigin: unsupported`);
    if (Array.isArray(slot.metricIds) && Array.isArray(slot.metricDefinitions)) {
      const checked = METRIC_DOMAIN.validateDefinitions(slot.metricIds, slot.metricDefinitions, { allowEmpty: true });
      if (!checked.ok) issues.push(...checked.issues.map((issue) => `${slotPath}.${issue}`));
    }
    inspectSlotCatalogAndAlternates(slot, slotPath, ctx);
    inspectSlotPrescriptions(slot, slotPath, ctx);
  }

  /** @param {unknown} program @param {unknown} catalogSnapshot @param {unknown} customExerciseDefinitions @param {boolean} structureOnly @returns {ValidationResult} */
  function inspectProgramDefinition(program, catalogSnapshot, customExerciseDefinitions, structureOnly) {
    /** @type {string[]} */
    const issues = [];
    if (!checkKeys(program, PROGRAM_KEYS, "program", issues)) return { ok: false, issues };
    if (!SUPPORTED_PROGRAM_SCHEMA_VERSIONS.includes(program.schemaVersion)) issues.push("program.schemaVersion: unsupported");
    if (typeof program.generatorVersion !== "string" || !program.generatorVersion) issues.push("program.generatorVersion: expected a version");
    if (program.seed !== undefined && typeof program.seed !== "string") issues.push("program.seed: expected a string");
    const catalog = validCatalog(catalogSnapshot) ? catalogSnapshot : null;
    validateRequestSnapshot(program.request, catalog, issues, structureOnly);
    if (!Number.isInteger(program.cycles) || program.cycles < 1 || program.cycles > 12) issues.push("program.cycles: unsupported");
    if (!Array.isArray(program.deloadCycles) || program.deloadCycles.some((/** @type {unknown} */ value) => !Number.isInteger(value) || /** @type {number} */ (value) < 1 || /** @type {number} */ (value) > program.cycles)
      || new Set(Array.isArray(program.deloadCycles) ? program.deloadCycles : []).size !== (Array.isArray(program.deloadCycles) ? program.deloadCycles.length : 0)) {
      issues.push("program.deloadCycles: invalid cycles");
    }
    if (!Array.isArray(program.days) || program.days.length !== 7) issues.push("program.days: expected an ordered seven-day week");
    if (!inspectProgramProvenance(program, structureOnly, issues)) return { ok: false, issues };
    if (catalogSnapshot && !validCatalog(catalogSnapshot)) issues.push("catalog: invalid raw snapshot");
    const checkedCustom = inspectCustomExerciseDefinitions(customExerciseDefinitions, catalog);
    issues.push(...checkedCustom.issues);
    const ctx = {
      program, catalog, structureOnly, customById: checkedCustom.byId, issues,
      dayIds: new Set(), trainingDayNames: new Set(), restDayNames: new Set(),
      slotIds: new Set(), prescriptionIds: new Set(), generatedExerciseIds: new Set(),
    };
    if (Array.isArray(program.days)) program.days.forEach((day, dayIndex) => {
      const dayPath = `program.days[${dayIndex}]`;
      if (!checkKeys(day, DAY_KEYS, dayPath, issues)) return;
      if (typeof day.id !== "string" || !day.id || ctx.dayIds.has(day.id)) issues.push(`${dayPath}.id: missing or repeated`);
      ctx.dayIds.add(day.id);
      const dayName = typeof day.name === "string" ? day.name.trim() : "";
      if (!dayName) issues.push(`${dayPath}.name: expected a name`);
      if (!["training", "rest"].includes(day.kind)) issues.push(`${dayPath}.kind: expected training or rest`);
      if (dayName) {
        if (day.kind === "training") {
          if (ctx.trainingDayNames.has(dayName) || ctx.restDayNames.has(dayName)) issues.push(`${dayPath}.name: repeated day name`);
          ctx.trainingDayNames.add(dayName);
        } else if (day.kind === "rest") {
          if (ctx.trainingDayNames.has(dayName)) issues.push(`${dayPath}.name: repeated day name`);
          ctx.restDayNames.add(dayName);
        }
      }
      if (day.order !== dayIndex + 1) issues.push(`${dayPath}.order: must follow week order`);
      if (!Array.isArray(day.slots)) { issues.push(`${dayPath}.slots: expected an array`); return; }
      if (day.kind === "rest" && day.slots.length) issues.push(`${dayPath}.slots: rest days cannot contain slots`);
      day.slots.forEach((/** @type {Record<string, any>} */ slot, /** @type {number} */ slotIndex) => inspectSlot(slot, slotIndex, dayPath, ctx));
    });
    rejectPerformedFields(program, "program", issues);
    return { ok: issues.length === 0, issues };
  }

  /** @param {unknown} program @param {unknown} [customExerciseDefinitions] @returns {ValidationResult} */
  function validateProgramDefinitionStructure(program, customExerciseDefinitions = []) {
    try {
      const data = JSON.parse(IDENTITY.canonicalJSON({ program, customExerciseDefinitions }), (key, value) => {
        if (["__proto__", "prototype", "constructor"].includes(key)) throw new TypeError("Unsafe data key");
        return value;
      });
      return inspectProgramDefinition(data.program, null, data.customExerciseDefinitions, true);
    } catch {
      return { ok: false, issues: ["program: expected a supported plain JSON program definition"] };
    }
  }

  /** @param {Record<string, any>} program @returns {Record<string, any>} */
  function canonicalizeProgramDefinition(program) {
    const next = clone(program);
    next.schemaVersion = PROGRAM_SCHEMA_VERSION;
    for (const day of next.days || []) {
      for (const slot of day.slots || []) {
        if (Array.isArray(slot.alternates) && !slot.alternates.length) delete slot.alternates;
        for (const cycle of slot.prescriptionsByCycle || []) {
          for (const set of cycle.sets || []) {
            delete set.metricIds;
            delete set.metricDefinitions;
          }
        }
      }
    }
    return next;
  }

  /** @param {string} name */
  function apiMetricDefinition(name) {
    const entry = METRIC_SEMANTICS[name];
    return entry ? { semantic: entry.semantic, unit: entry.unit } : null;
  }

  /** @type {ProgramCompilerApi} */
  const api = Object.freeze({
    GENERATOR_VERSION, BASELINE_VERSIONS, PROGRAM_SCHEMA_VERSION, MAX_SLOT_ALTERNATES,
    SPLITS, GOALS, EXPERIENCES, TIME_CEILINGS, PERIODIZATIONS, PRECONDITION_COMPETENCIES,
    generateProgram, canonicalizeRequest, normalizeProgramRequest: canonicalizeRequest,
    generationIdentity, availableSplits, generatedDayNameKey, findSubstitutions,
    validateProgramDefinition: (/** @type {unknown} */ program, /** @type {unknown} */ catalogSnapshot,
      /** @type {unknown[]} */ customExerciseDefinitions = []) =>
      inspectProgramDefinition(program, catalogSnapshot, customExerciseDefinitions, false),
    validateProgramDefinitionStructure, canonicalizeProgramDefinition,
    validateCustomExerciseDefinitions, prescriptionsForCycle, estimateDaySeconds,
    metricDefinitionForName: apiMetricDefinition,
  });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) globalObj.RepForgeProgramCompiler = api;
})(typeof window !== "undefined" ? window : globalThis);
