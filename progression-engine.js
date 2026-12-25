(function (root) {
  "use strict";

  const ENGINE_VERSION = "078.5";
  const STANDING_VERSION = "standing@078.1";
  // Reps in reserve are reliable near failure and guesses far from it, so a performed set earns capacity for at most
  // this many (owner, 2026-11-05; Plan 077 OD-23b). Targets keep their own 0–6 bound.
  const RIR_CREDIT_CAP = 5;
  // The most one session can lift the history anchor above the median of the latest three.
  const ANCHOR_JUMP_LIMIT = 0.15;
  // Fatigue sampling: scan comparable history for up to three eligible transitions; one observation alone is shrunk
  // toward zero with a 5% ceiling until at least two comparable transitions confirm a larger drop.
  const FATIGUE_WINDOW = 3;
  const MIN_FATIGUE_SAMPLES = 2;
  const SINGLE_SAMPLE_FATIGUE_CAP = 0.05;
  // Effort calibration (Plan 077, OD-18): the caller's per-lift shift, read as `rir − delta` on reported sets. Only this
  // version is understood; any other, or a delta outside [−1, 2], leaves the engine as it was (delta 0).
  const CALIBRATION_VERSION = "calibration@077.1";
  const CALIBRATION_DELTA = Object.freeze({ min: -1, max: 2 });
  // A shifted suggestion stays within one available-load step above, and two below, the unshifted one.
  const CALIBRATION_STEPS = Object.freeze({ up: 1, down: 2 });
  const FORMULA_VERSION = "rir-adjusted-epley@067.1";
  /** The share of the body a lift must move before bodyweight counts toward its load (owner rule, 2026-11-05). */
  const BODYWEIGHT_MATERIAL_THRESHOLD = 0.3;
  const METRIC_DOMAIN = root?.RepForgeExerciseMetrics ||
    (typeof require === "function" ? require("./exercise-metrics.js") : null);
  if (!METRIC_DOMAIN) throw new Error("RepForgeExerciseMetrics unavailable");

  const DEFINITIONS_BY_ID = new Map(METRIC_DOMAIN.DEFINITIONS.map((entry) => [entry.id, entry]));
  const SUPPORTED_SEMANTICS = Object.freeze({
    external: ["loadKg", "reps"],
    external_reps_per_side: ["loadKg", "repsPerSide"],
    assistance: ["reps", "assistanceKg"],
    bodyweight: ["reps"],
    bodyweight_reps_per_side: ["repsPerSide"],
    per_side: ["repsPerSide", "loadPerSideKg"],
    per_side_reps: ["reps", "loadPerSideKg"],
    persistent_per_side: ["persistentLoadPerSideKg", "repsPerSide"],
  });
  const CANONICAL_KIND_BY_COMPOSITION = Object.freeze({
    external_reps_per_side: "external",
    bodyweight_reps_per_side: "bodyweight",
    per_side_reps: "per_side",
  });
  const LOADING_CONVENTIONS = new Set(["external", "assistance", "bodyweight", "per_side"]);
  const DEFAULT_SETTINGS = Object.freeze({ expandRepRange: true, calibrationDelta: 0 });
  const REASONS = Object.freeze({
    available_loads_required: "Set the available loads for this equipment before requesting an automatic load.",
    bodyweight_required: "Record the current bodyweight before using bodyweight contribution.",
    configuration_required: "Complete the loading configuration before requesting an automatic recommendation.",
    execution_context_required: "Set whether both sides move together or one side moves at a time before requesting automatic progression.",
    historical_bodyweight_required: "This movement needs the bodyweight captured with the performed set; current bodyweight cannot replace it.",
    invalid_prescription: "The prescription or its source metric definitions are invalid.",
    loading_context_required: "Choose the equipment and loading convention for this exercise.",
    loading_convention_mismatch: "The selected loading convention does not match this exercise's source metrics.",
    loading_convention_required: "A comparable loading convention is not recorded.",
    no_candidate_in_range: "No available load and repetition pair meets the target RIR range.",
    no_comparable_history: "Complete a comparable set with a recorded RIR before using automatic progression.",
    no_candidate_after_expansion: "No available load and repetition pair meets the expanded range and target RIR.",
    no_repetition_target: "This metric combination has no supported repetition target for adaptive load progression.",
    no_supported_capacity: "This source metric combination remains manually prescribed.",
    per_side_convention_required: "Set an explicit per-side load multiplier before estimating total load.",
    current_session_anchor: "The recommendation uses the latest completed comparable set in this session.",
    history_anchor: "The recommendation uses median first-set capacity from up to three comparable sessions.",
    rep_range_expanded: "The search expanded the repetition range by one at each boundary per pass, up to four passes.",
    rir_target_required: "Set a target RIR from zero through four before requesting an automatic recommendation.",
    target_range_required: "Set a valid repetition target range before requesting an automatic recommendation.",
  });

  const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const finite = (value) => typeof value === "number" && Number.isFinite(value);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

  function median(values) {
    if (!values.length) return 0;
    const ordered = [...values].sort((left, right) => left - right);
    const middle = Math.floor(ordered.length / 2);
    return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
  }

  function prescriptionShape(value, { performedOnly = false } = {}) {
    if (!isPlainObject(value)) return { ok: false, reasons: ["invalid_prescription"] };
    if (typeof value.id !== "string" || typeof value.slotId !== "string" || typeof value.exerciseId !== "string"
      || !Number.isInteger(value.setIndex) || value.setIndex < 1
      || value.metricType !== "source_metrics@1") return { ok: false, reasons: ["invalid_prescription"] };
    const definitions = METRIC_DOMAIN.validateDefinitions(value.metricIds, value.metricDefinitions, { allowEmpty: true });
    if (!definitions.ok) return { ok: false, reasons: ["invalid_prescription"] };
    const semantics = (value.metricDefinitions || []).map((entry) => entry.semantic);
    const composition = Object.keys(SUPPORTED_SEMANTICS).find((key) => same(SUPPORTED_SEMANTICS[key], semantics)) || null;
    if (!composition) return { ok: true, supported: false, kind: null, semantics, reasons: ["no_supported_capacity"] };
    const kind = CANONICAL_KIND_BY_COMPOSITION[composition] || composition;
    const requiresExecutionMode = semantics.includes("repsPerSide")
      || semantics.includes("loadPerSideKg") || semantics.includes("persistentLoadPerSideKg");
    const repSemantic = semantics.includes("reps") ? "reps" : semantics.includes("repsPerSide") ? "repsPerSide" : null;
    if (!repSemantic) return { ok: true, supported: false, kind, semantics, reasons: ["no_repetition_target"] };
    const coefficient = value.loadingModel?.bodyweightCoefficient;
    const identity = { composition, kind, semantics, repSemantic, requiresExecutionMode,
      coefficient: effectiveBodyweightCoefficient(coefficient, kind), catalogCoefficient: coefficient };
    if (performedOnly) return { ok: true, supported: finite(coefficient) && coefficient >= 0 && coefficient <= 1, ...identity };
    const targets = METRIC_DOMAIN.validateTargets(value.metricIds, value.targets);
    if (!targets.ok || !isPlainObject(value.targets) || !hasOwn(value.targets, repSemantic)) {
      return { ok: true, supported: false, kind, semantics, repSemantic, reasons: ["target_range_required"] };
    }
    const target = value.targets[repSemantic];
    const range = finite(target) ? { min: target, max: target }
      : isPlainObject(target) ? { min: target.min, max: target.max } : null;
    if (!range || !Number.isSafeInteger(range.min) || !Number.isSafeInteger(range.max)
      || range.min < 1 || range.max < range.min || range.max > 30) {
      return { ok: true, supported: false, kind, semantics, repSemantic, reasons: ["target_range_required"] };
    }
    if (!finite(value.rir) || value.rir < 0 || value.rir > 6) {
      return { ok: true, supported: false, kind, semantics, repSemantic, range, reasons: ["rir_target_required"] };
    }
    if (!finite(coefficient) || coefficient < 0 || coefficient > 1) {
      return { ok: true, supported: false, kind, semantics, repSemantic, range, reasons: ["configuration_required"] };
    }
    if (value.status === "configuration_required") {
      return { ok: true, supported: false, kind, semantics, repSemantic, range, reasons: ["configuration_required"] };
    }
    if (value.status === "manual") {
      return { ok: true, supported: false, kind, semantics, repSemantic, range, reasons: ["no_supported_capacity"] };
    }
    if (value.status !== "ready") return { ok: false, reasons: ["invalid_prescription"] };
    return { ok: true, supported: true, ...identity, range, reasons: [] };
  }

  function normalizeSettings(value) {
    if (value === undefined) return { ok: true, value: DEFAULT_SETTINGS };
    if (!isPlainObject(value)) return { ok: false, reasons: ["invalid_prescription"] };
    const result = { ...DEFAULT_SETTINGS };
    if (hasOwn(value, "expandRepRange")) {
      if (typeof value.expandRepRange !== "boolean") return { ok: false, reasons: ["invalid_prescription"] };
      result.expandRepRange = value.expandRepRange;
    }
    const calibration = value.calibration;
    if (isPlainObject(calibration) && calibration.version === CALIBRATION_VERSION && finite(calibration.delta)
      && calibration.delta >= CALIBRATION_DELTA.min && calibration.delta <= CALIBRATION_DELTA.max) {
      result.calibrationDelta = calibration.delta;
    }
    return { ok: true, value: result };
  }

  function currentConfiguration(prescription, shape, loadingContext, evidenceOnly = false) {
    const bySlotId = isPlainObject(loadingContext?.bySlotId) ? loadingContext.bySlotId : null;
    const context = bySlotId && isPlainObject(bySlotId[prescription.slotId]) ? bySlotId[prescription.slotId] : null;
    if (!context) return { ok: false, status: "configuration_required", reasons: ["loading_context_required"] };
    const convention = context.loadingConvention;
    if (!LOADING_CONVENTIONS.has(convention)) {
      return { ok: false, status: "configuration_required", reasons: ["loading_convention_required"] };
    }
    const executionMode = context.executionMode;
    if (shape.requiresExecutionMode && executionMode !== "bilateral" && executionMode !== "unilateral") {
      return { ok: false, status: "configuration_required", reasons: ["execution_context_required"] };
    }
    if (shape.kind === "persistent_per_side" && convention !== "per_side") {
      return { ok: false, status: "configuration_required", reasons: ["loading_convention_mismatch"] };
    }
    if (shape.kind !== "persistent_per_side" && convention !== shape.kind) {
      return { ok: false, status: "configuration_required", reasons: ["loading_convention_mismatch"] };
    }
    if (shape.coefficient > 0) {
      if (typeof context.bodyweightContributionEnabled !== "boolean") {
        return { ok: false, status: "configuration_required", reasons: ["configuration_required"] };
      }
      if (context.bodyweightContributionEnabled && (!finite(context.bodyweightKg) || context.bodyweightKg <= 0)) {
        return { ok: false, status: "configuration_required", reasons: ["bodyweight_required"] };
      }
    }
    let multiplier;
    if (shape.kind === "per_side" || shape.kind === "persistent_per_side") {
      if (!finite(context.externalLoadMultiplier) || context.externalLoadMultiplier <= 0 || context.externalLoadMultiplier > 10) {
        return { ok: false, status: "configuration_required", reasons: ["per_side_convention_required"] };
      }
      multiplier = context.externalLoadMultiplier;
    } else if (shape.kind === "bodyweight") {
      if (context.externalLoadMultiplier !== 0) {
        return { ok: false, status: "configuration_required", reasons: ["configuration_required"] };
      }
      multiplier = 0;
    } else if (context.externalLoadMultiplier === 1) {
      multiplier = 1;
    } else {
      return { ok: false, status: "configuration_required", reasons: ["configuration_required"] };
    }
    if (shape.requiresExecutionMode) {
      const expectedMultiplier = shape.kind === "persistent_per_side" ? 2
        : shape.kind === "per_side" ? (executionMode === "bilateral" ? 2 : 1)
          : shape.kind === "bodyweight" ? 0 : 1;
      if (multiplier !== expectedMultiplier) {
        return { ok: false, status: "configuration_required", reasons: ["loading_convention_mismatch"] };
      }
    }
    const displayLoadSemantic = shape.kind === "external" ? "loadKg"
      : shape.kind === "assistance" ? "assistanceKg"
        : shape.kind === "per_side" ? "loadPerSideKg"
          : shape.kind === "persistent_per_side" ? "persistentLoadPerSideKg" : null;
    let loads = [];
    if (displayLoadSemantic && !evidenceOnly) {
      if (!Array.isArray(context.availableLoadsKg) || context.availableLoadsKg.length === 0
        || context.availableLoadsKg.some((load) => !finite(load) || load < 0 || load > 1000)
        || new Set(context.availableLoadsKg).size !== context.availableLoadsKg.length) {
        return { ok: false, status: "configuration_required", reasons: ["available_loads_required"] };
      }
      loads = [...context.availableLoadsKg].sort((left, right) => left - right);
    } else if (context.availableLoadsKg !== undefined && (!Array.isArray(context.availableLoadsKg)
      || context.availableLoadsKg.some((load) => !finite(load) || load < 0 || load > 1000))) {
      return { ok: false, status: "configuration_required", reasons: ["configuration_required"] };
    }
    return {
      ok: true,
      context,
      convention,
      multiplier,
      displayLoadSemantic,
      loads,
      bodyweightContributionEnabled: shape.coefficient > 0 ? context.bodyweightContributionEnabled : false,
      bodyweightKg: shape.coefficient > 0 && context.bodyweightContributionEnabled ? context.bodyweightKg : null,
      bodyweightContributionKg: shape.coefficient > 0 && context.bodyweightContributionEnabled
        ? shape.coefficient * context.bodyweightKg : 0,
    };
  }

  function metricValuesBySemantic(value, shape) {
    if (!Array.isArray(value.metricIds)) return null;
    const checked = METRIC_DOMAIN.validateMetricValues(value.metricIds, value.metricValues);
    if (!checked.ok || !Array.isArray(value.metricValues)) return null;
    const values = {};
    for (const entry of value.metricValues) {
      const definition = DEFINITIONS_BY_ID.get(entry.metricId);
      if (!definition) return null;
      values[definition.semantic] = entry.value;
    }
    return values;
  }

  /** Bodyweight counts toward a lift's load only where it is a material share of it (owner rule, 2026-11-05): from
   *  BODYWEIGHT_MATERIAL_THRESHOLD of the body up (pull-ups, dips, push-ups, squats, lunges, calf raises…). Below it a
   *  loaded lift's effective coefficient is 0: no bodyweight contribution, no bodyweight dependency, no mismatch. A
   *  reps-only bodyweight movement has no external load, so its coefficient is its whole load and is kept. Stored
   *  coefficients stay as the catalog gives them; this reads them. */
  function effectiveBodyweightCoefficient(coefficient, kind = "external") {
    if (!finite(coefficient)) return coefficient;
    if (kind === "bodyweight") return coefficient;
    return coefficient >= BODYWEIGHT_MATERIAL_THRESHOLD ? coefficient : 0;
  }

  function transformActualLoad(values, shape, convention, capturedContext) {
    if (!isPlainObject(capturedContext)) {
      if (shape.coefficient > 0) return { ok: false, reason: "historical_bodyweight_required" };
      return { ok: false, reason: "loading_convention_mismatch" };
    }
    if (capturedContext.loadingConvention !== convention) {
      return { ok: false, reason: "loading_convention_mismatch" };
    }
    // Compared as the engine reads them, so a set recorded under a coefficient now below the threshold anchors normally.
    if (effectiveBodyweightCoefficient(capturedContext.bodyweightCoefficient, shape.kind) !== shape.coefficient) {
      return { ok: false, reason: "loading_convention_mismatch" };
    }
    let bodyweightContributionKg = 0;
    if (shape.coefficient > 0) {
      if (typeof capturedContext.bodyweightContributionEnabled !== "boolean") {
        return { ok: false, reason: "historical_bodyweight_required" };
      }
      if (capturedContext.bodyweightContributionEnabled) {
        if (!finite(capturedContext.bodyweightKg) || capturedContext.bodyweightKg <= 0) {
          return { ok: false, reason: "historical_bodyweight_required" };
        }
        bodyweightContributionKg = shape.coefficient * capturedContext.bodyweightKg;
      }
    }
    let multiplier;
    if (shape.kind === "per_side" || shape.kind === "persistent_per_side") {
      if (!finite(capturedContext.externalLoadMultiplier) || capturedContext.externalLoadMultiplier <= 0
        || capturedContext.externalLoadMultiplier > 10) return { ok: false, reason: "per_side_convention_required" };
      multiplier = capturedContext.externalLoadMultiplier;
    } else if (shape.kind === "bodyweight") {
      if (capturedContext.externalLoadMultiplier !== 0) {
        return { ok: false, reason: "loading_convention_mismatch" };
      }
      multiplier = 0;
    } else if (capturedContext.externalLoadMultiplier !== 1) {
      return { ok: false, reason: "loading_convention_mismatch" };
    } else {
      multiplier = 1;
    }
    const expectedConventionMultiplier = shape.kind === "per_side" || shape.kind === "persistent_per_side"
      ? multiplier : shape.kind === "bodyweight" ? 0 : multiplier;
    const displaySemantic = shape.kind === "external" ? "loadKg"
      : shape.kind === "assistance" ? "assistanceKg"
        : shape.kind === "per_side" ? "loadPerSideKg"
          : shape.kind === "persistent_per_side" ? "persistentLoadPerSideKg" : null;
    const displayLoadKg = displaySemantic ? values[displaySemantic] : null;
    if (displaySemantic && !finite(displayLoadKg)) return { ok: false, reason: "loading_convention_mismatch" };
    const externalLoadKg = displayLoadKg == null ? 0 : displayLoadKg * expectedConventionMultiplier;
    const effectiveLoadKg = shape.kind === "assistance"
      ? bodyweightContributionKg - externalLoadKg
      : bodyweightContributionKg + externalLoadKg;
    if (!finite(effectiveLoadKg) || effectiveLoadKg <= 0) return { ok: false, reason: "loading_convention_mismatch" };
    const repsSemantic = shape.semantics.includes("reps") ? "reps" : "repsPerSide";
    const reps = values[repsSemantic];
    if (!Number.isSafeInteger(reps) || reps <= 0) return { ok: false, reason: "no_supported_capacity" };
    return {
      ok: true,
      effectiveLoadKg,
      displayLoadKg,
      bodyweightContributionKg,
      multiplier,
      reps,
    };
  }

  function parsePerformedSet(value, shape, prescription, config, delta = 0) {
    if (!isPlainObject(value) || value.completed !== true || value.warmup === true || value.work === false || value.origin === "ramp" || value.origin === "suggested-warmup" || value.exerciseId !== prescription.exerciseId
      || !Number.isInteger(value.setIndex) || value.setIndex < 0 || !finite(value.rir) || value.rir < 0) return null;
    if (!Array.isArray(value.metricIds) || !same(value.metricIds, prescription.metricIds)) return null;
    if (value.equipmentId !== config.context.equipmentId || value.loadingConvention !== config.convention) return null;
    const values = metricValuesBySemantic(value, shape);
    if (!values) return null;
    const capturedContext = isPlainObject(value.loadingContext) ? value.loadingContext : null;
    let normalizedCapturedContext = capturedContext;
    if ((shape.kind === "per_side" || shape.kind === "persistent_per_side")
      && capturedContext?.externalLoadMultiplier === null) {
      normalizedCapturedContext = { ...capturedContext, externalLoadMultiplier: config.multiplier };
    }
    // Contribution unknown (owner decision 2026-11-04): a set recorded with no bodyweight (bodyweightKg null, contribution
    // not on) does not say what its bodyweight was, so it is not a different loading setup. The current configuration
    // stands for it: its contribution and the bodyweight it resolves (session, last logged, setup). A set that recorded a
    // bodyweight keeps its own. Unknown sets therefore follow a later change to the resolved bodyweight.
    if (normalizedCapturedContext && shape.coefficient > 0 && normalizedCapturedContext.bodyweightKg == null
      && normalizedCapturedContext.bodyweightContributionEnabled !== true) {
      normalizedCapturedContext = { ...normalizedCapturedContext,
        bodyweightContributionEnabled: config.bodyweightContributionEnabled, bodyweightKg: config.bodyweightKg };
    }
    if (normalizedCapturedContext) {
      const capturedMultiplier = normalizedCapturedContext.externalLoadMultiplier;
      if (capturedMultiplier !== config.multiplier) return { ok: false, reason: "loading_convention_mismatch" };
      if (shape.coefficient > 0
        && normalizedCapturedContext.bodyweightContributionEnabled !== config.bodyweightContributionEnabled) {
        return { ok: false, reason: "loading_convention_mismatch" };
      }
    }
    const transformed = transformActualLoad(values, shape, config.convention, normalizedCapturedContext);
    if (!transformed.ok) return transformed;
    // A max set's 0 is measured, not reported, so the calibration shift never moves it (Plan 077, OD-18).
    const failure = value.effortSource === "failure";
    const rir = failure || !delta ? value.rir : Math.max(0, value.rir - delta);
    const capacityKg = transformed.effectiveLoadKg * (1 + (transformed.reps + Math.min(rir, RIR_CREDIT_CAP)) / 30);
    return {
      failure,
      ordinaryReps: shape.repSemantic === "reps",
      partialReps: Number.isInteger(value.partialReps) && value.partialReps >= 1 && value.partialReps <= 5
        ? value.partialReps : 0,
      executionMode: value.executionMode ?? null,
      effortSource: value.effortSource,
      warmup: value.warmup,
      date: value.date,
      ...transformed,
      capacityKg,
      sessionId: typeof value.sessionId === "string" ? value.sessionId : null,
      equipmentId: value.equipmentId ?? null,
      loadingConvention: value.loadingConvention,
      setIndex: value.setIndex,
      rir: value.rir,
    };
  }

  function comparePartialEvidence(previous, current) {
    const numericZero = set => set?.ordinaryReps && !set.failure && set.rir === 0 &&
      (set.effortSource === "rir" || set.effortSource === "reps_left");
    if (!numericZero(previous) || !numericZero(current) || previous.setIndex !== current.setIndex ||
      previous.reps !== current.reps || Math.abs(previous.displayLoadKg - current.displayLoadKg) > 1e-6 ||
      Math.abs(previous.effectiveLoadKg - current.effectiveLoadKg) > 1e-6 ||
      previous.executionMode !== current.executionMode) return null;
    const difference = current.partialReps - previous.partialReps;
    return { status: difference > 0 ? "win" : difference < 0 ? "loss" : "even", difference, previous, current };
  }

  /** Match a working slot against the immediately preceding comparable session. */
  function partialRepComparison(prescription, history, current, setIndex, loadingContext) {
    const shape = prescriptionShape(prescription, { performedOnly: true });
    if (!shape.ok || !shape.supported) return null;
    const config = currentConfiguration(prescription, shape, loadingContext, true);
    if (!config.ok) return null;
    const latest = current ? parsePerformedSet(current, shape, prescription, config) : null;
    if (current && (!latest || latest.ok === false)) return null;
    for (let i = history.length - 1; i >= 0; i--) {
      const session = parseSession(history[i], shape, prescription, config);
      if (!session.sets.length) continue;
      const previous = session.sets.find(set => set.setIndex === setIndex);
      if (!current) return previous?.ordinaryReps && !previous.failure && previous.rir === 0 &&
        ["rir", "reps_left"].includes(previous.effortSource) ? previous : null;
      return comparePartialEvidence(previous, latest);
    }
    return null;
  }

  function parseSession(session, shape, prescription, config, delta = 0) {
    if (!isPlainObject(session) || session.completed !== true || !Array.isArray(session.sets)) return { sessionId: null, sets: [], reasons: [] };
    const sessionId = typeof session.sessionId === "string" ? session.sessionId : null;
    const sets = [];
    const reasons = new Set();
    for (const value of session.sets) {
      if (!isPlainObject(value) || value.exerciseId !== prescription.exerciseId) continue;
      const parsed = parsePerformedSet(value, shape, prescription, config, delta);
      if (parsed?.ok === false) reasons.add(parsed.reason);
      else if (parsed) sets.push({ ...parsed, sessionId, date: parsed.date ?? session.date });
    }
    return { sessionId, sets: sets.sort((left, right) => left.setIndex - right.setIndex), reasons: [...reasons] };
  }

  function sessionFirstSet(session) {
    return session.sets.find((entry) => entry.setIndex === 0) || null;
  }

  function fatigueFrom(sessions) {
    const eligibleSessions = sessions.filter((session) => sessionFirstSet(session));
    const recentSessions = eligibleSessions.slice(-FATIGUE_WINDOW);
    const lastSetIndex = Math.max(-1, ...eligibleSessions.flatMap((session) => session.sets.map((set) => set.setIndex)));
    const latestSession = eligibleSessions.at(-1) || null;
    const adjacentDrops = [];
    for (let fromSetIndex = 0; fromSetIndex < lastSetIndex; fromSetIndex += 1) {
      const observations = [];
      for (const session of eligibleSessions) {
        const previous = session.sets.find((set) => set.setIndex === fromSetIndex);
        const next = session.sets.find((set) => set.setIndex === fromSetIndex + 1);
        // The drop into a max set mixes the lifter's reporting error with fatigue, so it is not fatigue (Plan 077, OD-19).
        if (!previous || !next || previous.capacityKg <= 0 || previous.failure || next.failure) continue;
        observations.push({
          isLatestSession: session === latestSession,
          drop: (previous.capacityKg - next.capacityKg) / previous.capacityKg,
        });
      }
      const recentDrops = observations.slice(-FATIGUE_WINDOW);
      let drop = 0;
      if (recentDrops.length === 1) {
        drop = Math.min(clamp(recentDrops[0].drop, 0, 0.15) * 0.5, SINGLE_SAMPLE_FATIGUE_CAP);
      } else if (recentDrops.length >= MIN_FATIGUE_SAMPLES) {
        const medianDrop = clamp(median(recentDrops.map((entry) => entry.drop)), 0, 0.15);
        const latest = recentDrops[recentDrops.length - 1];
        // Mirror Set 1's recent-improvement protection on subsequent sets: when the latest comparable session itself
        // recorded a smaller non-outlier drop than the median, do not lag behind that improvement.
        const improvedLatest = latest.isLatestSession && latest.drop < medianDrop && latest.drop >= -ANCHOR_JUMP_LIMIT;
        drop = improvedLatest ? clamp(latest.drop, 0, 0.15) : medianDrop;
      }
      adjacentDrops.push({
        fromSetIndex,
        toSetIndex: fromSetIndex + 1,
        drop: Math.round(drop * 1e12) / 1e12,
      });
    }
    return {
      adjacentDrops,
      sampleSessionIds: recentSessions.map((session) => session.sessionId),
    };
  }

  function fatigueDropAfter(fatigue, fromSetIndex) {
    return fatigue.adjacentDrops.find((entry) => entry.fromSetIndex === fromSetIndex)?.drop ?? 0;
  }

  function futureCapacity(capacityKg, prescriptionSetIndex, fatigue, fromAnchorSetIndex = 0) {
    let projected = capacityKg;
    const start = Number.isInteger(fromAnchorSetIndex) && fromAnchorSetIndex >= 0 ? fromAnchorSetIndex : 0;
    for (let fromSetIndex = start; fromSetIndex < prescriptionSetIndex - 1; fromSetIndex += 1) {
      projected *= 1 - fatigueDropAfter(fatigue, fromSetIndex);
    }
    return projected;
  }

  function makeHistoryAnchor(sessions) {
    const withFirst = sessions.map((session) => ({ session, first: sessionFirstSet(session) }))
      .filter((entry) => entry.first);
    const latest = withFirst.slice(-3);
    if (!latest.length) return null;
    const mostRecent = latest.at(-1);
    // The median steadies the estimate against one odd session, but it lags a lifter who improved: it cannot sit below
    // the latest first set's own capacity, read as the median reads it (reps left capped, calibration applied) (owner,
    // 2026-11-24). A latest set further above the median than ANCHOR_JUMP_LIMIT is the odd session and is ignored.
    const medianKg = median(latest.map((entry) => entry.first.capacityKg));
    const latestKg = mostRecent.first.capacityKg;
    const capacityKg = latestKg > medianKg && latestKg <= medianKg * (1 + ANCHOR_JUMP_LIMIT) ? latestKg : medianKg;
    return {
      source: "history",
      sessionId: mostRecent.session.sessionId,
      sessionIds: latest.map((entry) => entry.session.sessionId),
      setIndex: 0,
      effectiveLoadKg: median(latest.map((entry) => entry.first.effectiveLoadKg)),
      capacityKg,
      displayLoadKg: mostRecent.first.displayLoadKg,
      loadingConvention: mostRecent.first.loadingConvention,
      equipmentId: mostRecent.first.equipmentId,
    };
  }

  function currentSessionAnchor(currentRows, shape, prescription, config, delta = 0) {
    const eligible = [];
    const reasons = new Set();
    const targetSetIndex = prescription.setIndex - 1;
    for (const value of Array.isArray(currentRows) ? currentRows : []) {
      if (!isPlainObject(value) || value.exerciseId !== prescription.exerciseId
        || value.completed !== true || !Number.isInteger(value.setIndex) || value.setIndex >= targetSetIndex) continue;
      const parsed = parsePerformedSet(value, shape, prescription, config, delta);
      if (parsed?.ok === false) reasons.add(parsed.reason);
      else if (parsed) eligible.push(parsed);
    }
    eligible.sort((left, right) => left.setIndex - right.setIndex);
    const latest = eligible.at(-1);
    return latest ? {
      anchor: {
        source: "current_session",
        sessionId: latest.sessionId,
        sessionIds: [],
        setIndex: latest.setIndex,
        effectiveLoadKg: latest.effectiveLoadKg,
        capacityKg: latest.capacityKg,
        displayLoadKg: latest.displayLoadKg,
        loadingConvention: latest.loadingConvention,
        equipmentId: latest.equipmentId,
      },
      reasons: [...reasons],
    } : { anchor: null, reasons: [...reasons] };
  }

  function toEffectiveLoad(displayLoadKg, shape, config) {
    const external = displayLoadKg == null ? 0 : displayLoadKg * config.multiplier;
    const effectiveLoadKg = shape.kind === "assistance"
      ? config.bodyweightContributionKg - external
      : config.bodyweightContributionKg + external;
    return finite(effectiveLoadKg) && effectiveLoadKg > 0 ? effectiveLoadKg : null;
  }

  function compareCandidates(left, right, midpoint, targetRir, anchor) {
    // Candidates strictly inside [targetRir, targetRir + 1) sit on the prescribed effort; the upper boundary
    // (predictedRir === targetRir + 1) is a full rep easier than prescribed and remains only as a fallback.
    const leftOnEffort = left.predictedRir < targetRir + 1 - 1e-9;
    const rightOnEffort = right.predictedRir < targetRir + 1 - 1e-9;
    if (leftOnEffort !== rightOnEffort) return leftOnEffort ? -1 : 1;
    // Prefer load continuity (exact match first, then smallest load change) before chasing rep-range midpoint.
    if (finite(anchor?.displayLoadKg)) {
      const leftLoadChange = Math.abs(left.displayLoadKg - anchor.displayLoadKg);
      const rightLoadChange = Math.abs(right.displayLoadKg - anchor.displayLoadKg);
      if (Math.abs(leftLoadChange - rightLoadChange) > 1e-9) return leftLoadChange - rightLoadChange;
    }
    const leftDistance = Math.abs(left.reps - midpoint);
    const rightDistance = Math.abs(right.reps - midpoint);
    if (leftDistance !== rightDistance) return leftDistance - rightDistance;
    const leftRirDistance = Math.abs(left.predictedRir - targetRir);
    const rightRirDistance = Math.abs(right.predictedRir - targetRir);
    if (Math.abs(leftRirDistance - rightRirDistance) > 1e-9) return leftRirDistance - rightRirDistance;
    const leftLoad = left.displayLoadKg ?? 0;
    const rightLoad = right.displayLoadKg ?? 0;
    return leftLoad - rightLoad || left.reps - right.reps;
  }

  function candidatesForRange(range, shape, config, projectedCapacityKg, targetRir, settings, anchor, bound = null) {
    const midpoint = (range.min + range.max) / 2;
    const candidates = [];
    const loads = (config.displayLoadSemantic ? config.loads : [null])
      .filter((load) => !bound || (load != null && load >= bound.min - 1e-9 && load <= bound.max + 1e-9));
    for (const displayLoadKg of loads) {
      const effectiveLoadKg = toEffectiveLoad(displayLoadKg, shape, config);
      if (effectiveLoadKg == null) continue;
      for (let reps = range.min; reps <= range.max; reps += 1) {
        const predictedRir = 30 * (projectedCapacityKg / effectiveLoadKg - 1) - reps;
        if (!finite(predictedRir) || predictedRir < targetRir - 1e-9 || predictedRir > targetRir + 1 + 1e-9) continue;
        candidates.push({ displayLoadKg, effectiveLoadKg, reps, predictedRir });
      }
    }
    return candidates.sort((left, right) => compareCandidates(left, right, midpoint, targetRir, anchor));
  }

  function targetFields(shape, repSemantic, reps, rir, displayLoadKg) {
    const targets = { [repSemantic]: reps, rir };
    if (shape.kind === "external" && displayLoadKg != null) targets.loadKg = displayLoadKg;
    else if (shape.kind === "assistance" && displayLoadKg != null) targets.assistanceKg = displayLoadKg;
    else if (shape.kind === "per_side" && displayLoadKg != null) targets.loadPerSideKg = displayLoadKg;
    else if (shape.kind === "persistent_per_side" && displayLoadKg != null) targets.persistentLoadPerSideKg = displayLoadKg;
    return targets;
  }

  function makeRecommendation(prescription, status, reasonCodes, overrides = {}) {
    const shape = overrides.shape;
    const { shape: ignoredShape, ...publicOverrides } = overrides;
    const repSemantic = shape?.repSemantic || (prescription?.metricDefinitions || []).find((entry) =>
      entry?.semantic === "reps" || entry?.semantic === "repsPerSide")?.semantic || "reps";
    const targetValue = prescription?.targets?.[repSemantic];
    const range = finite(targetValue) ? { min: targetValue, max: targetValue }
      : isPlainObject(targetValue) && finite(targetValue.min) && finite(targetValue.max)
        ? { min: targetValue.min, max: targetValue.max } : null;
    const midpointReps = range ? Math.round((range.min + range.max) / 2) : undefined;
    const targets = midpointReps === undefined ? {} : { [repSemantic]: midpointReps };
    if (finite(prescription?.rir)) targets.rir = prescription.rir;
    const codes = [...new Set(reasonCodes)];
    return {
      prescriptionId: typeof prescription?.id === "string" ? prescription.id : null,
      slotId: typeof prescription?.slotId === "string" ? prescription.slotId : null,
      exerciseId: typeof prescription?.exerciseId === "string" ? prescription.exerciseId : null,
      setIndex: Number.isInteger(prescription?.setIndex) ? prescription.setIndex : null,
      status,
      targets,
      reasonCodes: codes,
      reasons: codes.map((code) => REASONS[code] || "Automatic progression is unavailable for this set."),
      formulaVersion: FORMULA_VERSION,
      historyAnchor: null,
      fatigue: { adjacentDrops: [], sampleSessionIds: [], projectedCapacityKg: null },
      loadingAssumptions: null,
      ...publicOverrides,
    };
  }

  function recommendOne(prescription, history, currentSession, loadingContext, settings) {
    const shape = prescriptionShape(prescription);
    if (!shape.ok) return makeRecommendation(prescription, "invalid", shape.reasons, { shape });
    if (!shape.supported) {
      const status = shape.reasons.includes("configuration_required") ? "configuration_required" : "manual";
      return makeRecommendation(prescription, status, shape.reasons, { shape });
    }
    const config = currentConfiguration(prescription, shape, loadingContext);
    if (!config.ok) return makeRecommendation(prescription, config.status, config.reasons, { shape });
    const settingsResult = normalizeSettings(settings);
    if (!settingsResult.ok) return makeRecommendation(prescription, "invalid", settingsResult.reasons, { shape });
    const options = settingsResult.value;

    // One solve per reading of the lifter's reported RIR: as logged (delta 0), and shifted by their calibration within
    // the load bound of the unshifted suggestion (Plan 077, OD-18).
    const solve = (delta, bound) => {
      const parsedHistory = (Array.isArray(history) ? history : [])
        .map((session) => parseSession(session, shape, prescription, config, delta));
      const live = currentSessionAnchor(currentSession, shape, prescription, config, delta);
      const anchor = live.anchor || makeHistoryAnchor(parsedHistory);
      if (!anchor) return { parsedHistory, live, anchor: null };
      const fatigue = fatigueFrom(parsedHistory);
      const projectedCapacityKg = futureCapacity(anchor.capacityKg, prescription.setIndex, fatigue, anchor.setIndex);
      let selected = null;
      let searchedRange = { ...shape.range };
      let candidates = candidatesForRange(searchedRange, shape, config, projectedCapacityKg,
        prescription.rir, options, anchor, bound);
      if (candidates.length) selected = candidates[0];
      if (!selected && options.expandRepRange) {
        for (let pass = 0; pass < 4 && !selected; pass += 1) {
          searchedRange = {
            min: Math.max(3, searchedRange.min - 1),
            max: Math.min(30, searchedRange.max + 1),
          };
          candidates = candidatesForRange(searchedRange, shape, config, projectedCapacityKg,
            prescription.rir, options, anchor, bound);
          if (candidates.length) selected = candidates[0];
          if (searchedRange.min === 3 && searchedRange.max === 30) break;
        }
      }
      return { parsedHistory, live, anchor, fatigue, projectedCapacityKg, selected, searchedRange };
    };
    const baseline = solve(0, null);
    let run = baseline;
    const delta = options.calibrationDelta;
    if (delta && baseline.selected) {
      const at = baseline.selected.displayLoadKg == null ? -1 : config.loads.indexOf(baseline.selected.displayLoadKg);
      const bound = at < 0 ? null : {
        min: config.loads[Math.max(0, at - CALIBRATION_STEPS.down)],
        max: config.loads[Math.min(config.loads.length - 1, at + CALIBRATION_STEPS.up)],
      };
      const shifted = solve(delta, bound);
      // A shift that finds nothing inside the bound leaves the unshifted suggestion: calibration never removes one.
      if (shifted.selected) run = shifted;
    }
    const { parsedHistory, live, anchor, fatigue, projectedCapacityKg, selected, searchedRange } = run;
    if (!anchor) {
      const reasons = new Set(["no_comparable_history", ...parsedHistory.flatMap((session) => session.reasons), ...live.reasons]);
      return makeRecommendation(prescription,
        reasons.has("historical_bodyweight_required") || reasons.has("per_side_convention_required")
          ? "configuration_required" : "manual",
        [...reasons], { shape });
    }
    const displayLoadSemantic = config.displayLoadSemantic;
    if (!selected) {
      const expanded = !same(searchedRange, shape.range);
      return makeRecommendation(prescription, "manual",
        [expanded ? "no_candidate_after_expansion" : "no_candidate_in_range"], {
          shape,
          historyAnchor: anchor,
          fatigue: { ...fatigue, projectedCapacityKg },
          loadingAssumptions: {
            equipmentId: config.context.equipmentId ?? null,
            loadingConvention: config.convention,
            availableLoadsKg: [...config.loads],
            bodyweightContributionEnabled: config.bodyweightContributionEnabled,
            bodyweightKg: config.bodyweightKg,
            bodyweightContributionKg: config.bodyweightContributionKg,
            externalLoadMultiplier: config.multiplier,
            assistanceDirection: shape.kind === "assistance" ? "subtract" : null,
          },
          expandedRepRange: expanded ? searchedRange : undefined,
        });
    }
    const values = targetFields(shape, shape.repSemantic, selected.reps, prescription.rir, selected.displayLoadKg);
    const expanded = !same(searchedRange, shape.range);
    const reasonCodes = [
      anchor.source === "current_session" ? "current_session_anchor" : "history_anchor",
      ...(expanded ? ["rep_range_expanded"] : []),
    ];
    return makeRecommendation(prescription, "recommended", reasonCodes, {
      shape,
      targets: values,
      historyAnchor: anchor,
      fatigue: { ...fatigue, projectedCapacityKg },
      loadingAssumptions: {
        equipmentId: config.context.equipmentId ?? null,
        loadingConvention: config.convention,
        availableLoadsKg: [...config.loads],
        bodyweightContributionEnabled: config.bodyweightContributionEnabled,
        bodyweightKg: config.bodyweightKg,
        bodyweightContributionKg: config.bodyweightContributionKg,
        externalLoadMultiplier: config.multiplier,
        assistanceDirection: shape.kind === "assistance" ? "subtract" : null,
      },
      targetEffectiveLoadKg: selected.effectiveLoadKg,
      predictedRir: selected.predictedRir,
      repRange: searchedRange,
      displayLoadSemantic,
      calibration: {
        version: CALIBRATION_VERSION,
        delta: run === baseline ? 0 : delta,
        // Whether the shift moved what the lifter is asked to do (the Why line says so only then).
        moved: run !== baseline && (selected.displayLoadKg !== baseline.selected.displayLoadKg || selected.reps !== baseline.selected.reps),
        baseline: run === baseline ? null : { displayLoadKg: baseline.selected.displayLoadKg, reps: baseline.selected.reps },
      },
    });
  }

  /** Did this lift's performance drop (owner rule, 2026-11-06)? A lighter suggestion is not evidence of fatigue: the
   *  engine also lowers a load to fit the rep range or the effort target. A drop is read only from what was performed,
   *  on the first working set the anchor reads: at least two comparable earlier sessions, and the latest one did fewer
   *  reps or less load than the one before it at the same or a harder effort, so its capacity is lower. */
  function performanceTrend(prescription, history = [], loadingContext = {}) {
    const result = (status, comparableSessions) => ({ status, comparableSessions, dropped: status === "dropped" });
    const shape = prescriptionShape(prescription);
    if (!shape.ok || !shape.supported) return result("insufficient_history", 0);
    const config = currentConfiguration(prescription, shape, loadingContext);
    if (!config.ok) return result("insufficient_history", 0);
    const firsts = (Array.isArray(history) ? history.slice(-1000) : [])
      .map((session) => sessionFirstSet(parseSession(session, shape, prescription, config)))
      .filter(Boolean);
    if (firsts.length < 2) return result("insufficient_history", firsts.length);
    const [previous, latest] = firsts.slice(-2);
    const dropped = latest.rir <= previous.rir
      && latest.effectiveLoadKg <= previous.effectiveLoadKg + 1e-9 && latest.reps <= previous.reps
      && latest.capacityKg < previous.capacityKg - 1e-9;
    const partialTie = comparePartialEvidence(previous, latest);
    return { ...result(dropped ? "dropped" : "steady", firsts.length),
      ...(partialTie ? { partialTie: partialTie.status } : {}) };
  }

  const emptyStandingEvidence = () => ({ sets: 0, sessions: 0, pairs: 0, agreement: null, gapDays: null,
    checks: 0, spread: null, state: "uncalibrated" });

  const gauge = () => root?.RepForgeCalibrationGauge ||
    (typeof require === "function" ? require("./calibration-gauge.js") : null);

  /** A standing with the calibration evidence filled in and nothing read from history yet. */
  function calibrationEvidence(calibration) {
    return { ...emptyStandingEvidence(),
      checks: Number.isInteger(calibration?.n) && calibration.n >= 0 ? calibration.n : 0,
      spread: finite(calibration?.spread) && calibration.spread >= 0 ? calibration.spread : null,
      state: ["uncalibrated", "calibrated", "over", "under"].includes(calibration?.state)
        ? calibration.state : "uncalibrated" };
  }
  const standingOf = (word, reasons, evidence) => ({ version: STANDING_VERSION, word, reasons, evidence });
  const settingsCalibration = (calibration) => isPlainObject(calibration)
    && calibration.version === CALIBRATION_VERSION ? calibration : null;

  /** Standing reads the same comparable rows as selection, without changing the anchor or the solve.
   *  `settings.now` is an ISO date for historical replay; one local calendar day is shared by a batch by default. */
  function standingFor(result, prescription, history, loadingContext, settings, now) {
    // The gauge loads later in the page shell; resolve its pure helpers when a recommendation is requested.
    const calibration = settingsCalibration(settings?.calibration);
    if (!result.historyAnchor || result.status === "configuration_required") {
      return standingOf("first", ["no_history"], calibrationEvidence(calibration));
    }
    const shape = prescriptionShape(prescription);
    const config = currentConfiguration(prescription, shape, loadingContext);
    return standingFromHistory(prescription, history, shape, config, calibration, now, result.historyAnchor.source);
  }

  function standingFromHistory(prescription, history, shape, config, calibration, now, source) {
    const ledger = evidenceLedger(prescription, shape, config);
    for (const session of history) ledger.add(session);
    return ledger.standing(calibration, now, source);
  }

  const sessionCapacity = (load, reps, rir) => load * (1 + (reps + rir) / 30);

  /** What one reading configuration makes of a history, gathered one session at a time so that a history read again
   *  after it grows parses only the new sets. `sessions` holds the comparable ones. */
  function evidenceLedger(prescription, shape, config) {
    const quality = gauge();
    const /** @type {any[]} */ sessions = [], /** @type {any[]} */ observations = [], /** @type {any[]} */ pairs = [];
    const sessionKeys = new Set();
    let anchored = false, repeatedSession = false;
    /** @type {number | null} */
    let latestComparableDay = null;
    const day = (date) => Math.floor(Date.parse(date) / 86400000);
    // A pair carries its own day number: it is weighed on every later read.
    const pairsOf = (rows) => quality.pairsFrom(rows, sessionCapacity)
      .map((pair) => ({ ...pair, at: quality.dayNumber(pair.date) }));
    function add(session) {
      if (!isPlainObject(session) || session.completed !== true || !Array.isArray(session.sets)) return;
      const sets = [], found = [];
      for (const value of session.sets) {
        if (!isPlainObject(value) || value.exerciseId !== prescription.exerciseId
          || !Number.isInteger(value.setIndex) || value.setIndex < 0) continue;
        const set = parsePerformedSet(value, shape, prescription, config);
        const comparable = set && set.ok !== false;
        const date = value.date ?? session.date;
        let at = null;
        if (comparable) {
          if (set.setIndex === 0) anchored = true;
          const comparedDay = day(date);
          if (finite(comparedDay)) {
            latestComparableDay = latestComparableDay == null ? comparedDay : Math.max(latestComparableDay, comparedDay);
          }
          at = quality.dayNumber(date);
          sets.push({ ...set, date, calibration: value.calibration ?? null, startingLoad: value.startingLoad ?? null });
        }
        found.push({ key: prescription.exerciseId, session: session.sessionId, set: value.setIndex, date, at,
          load: comparable ? set.effectiveLoadKg : null, reps: comparable ? set.reps : null, rir: value.rir,
          q: at == null ? 0 : quality.performanceQuality(set) });
      }
      // Sets sharing a session id pair across calls; that history is re-paired whole when it is read.
      if (sessionKeys.has(`${session.sessionId}`)) repeatedSession = true;
      sessionKeys.add(`${session.sessionId}`);
      // Keep uncountable rows in the sequence so a missing effort cannot join two otherwise separated sets.
      for (const pair of pairsOf(found)) pairs.push(pair);
      for (const observation of found) observations.push(observation);
      if (sets.length) sessions.push({ sessionId: session.sessionId, date: session.date,
        sets: sets.sort((left, right) => left.setIndex - right.setIndex) });
    }
    function standing(calibration, now, source) {
      const evidence = calibrationEvidence(calibration);
      if (!anchored && source === "current_session") return standingOf("first", ["live_only"], evidence);
      const today = quality.dayNumber(now);
      const counted = new Set();
      let weighted = 0;
      for (const observation of observations) {
        if (!(observation.q > 0)) continue;
        const weight = quality.weigh(observation.at, today);
        if (!(weight > 0)) continue;
        weighted += observation.q * weight;
        counted.add(observation.session);
      }
      evidence.sets = weighted;
      evidence.sessions = counted.size;
      let pairCount = 0, pairWeight = 0, agreedWeight = 0;
      for (const pair of repeatedSession ? pairsOf(observations) : pairs) {
        const age = quality.weigh(pair.at, today);
        if (!(age > 0)) continue;
        pairCount += 1;
        pairWeight += pair.q * age;
        if (pair.agree) agreedWeight += pair.q * age;
      }
      evidence.pairs = pairCount;
      evidence.agreement = pairWeight > 0 ? agreedWeight / pairWeight : null;
      if (latestComparableDay != null && finite(day(now))) evidence.gapDays = Math.max(0, day(now) - latestComparableDay);
      const reasons = [];
      if (evidence.sets < 6) reasons.push("few_sets");
      if (evidence.sessions < 2) reasons.push("few_sessions");
      if (evidence.pairs >= 4 && evidence.agreement < 0.6) reasons.push("disagreement");
      if (evidence.state === "uncalibrated" && calibration?.reason === "inconsistent") reasons.push("inconsistent_checks");
      if (evidence.gapDays >= 42) reasons.push("break");
      return standingOf(reasons.length ? "learning" : "solid", reasons, evidence);
    }
    return { add, standing, sessions, get anchored() { return anchored; } };
  }

  /** A history that is read repeatedly while it grows. Each set is parsed once, and again only when what it is parsed
   *  against changes. The current bodyweight is part of that only while some set recorded none of its own. */
  function growingEvidence() {
    const /** @type {any[]} */ history = [];
    let borrows = false, signature = "", read = 0;
    /** @type {any} */
    let ledger = null;
    const recordsNoBodyweight = (set) => isPlainObject(set?.loadingContext)
      && set.loadingContext.bodyweightKg == null && set.loadingContext.bodyweightContributionEnabled !== true;
    return {
      history,
      add(session) {
        history.push(session);
        if (!borrows && Array.isArray(session?.sets)) borrows = session.sets.some(recordsNoBodyweight);
      },
      /** `select` narrows a session to the sets this reading takes; `selection` names that choice. */
      ledger(prescription, shape, config, select = (session) => session, selection = null) {
        const key = JSON.stringify([prescription.exerciseId, prescription.metricIds, shape.kind, shape.semantics,
          shape.repSemantic, shape.coefficient, config.convention, config.context.equipmentId,
          config.context.equipmentId === undefined, config.multiplier, config.bodyweightContributionEnabled,
          borrows ? config.bodyweightKg : null, selection]);
        if (key !== signature) {
          signature = key;
          ledger = evidenceLedger(prescription, shape, config);
          read = 0;
        }
        while (read < history.length) ledger.add(select(history[read++]));
        return ledger;
      },
    };
  }

  /** The standing `recommendSets` reports for one prescription with no live session, over a history added session by
   *  session, without solving for a target. `anchored` says whether that solve would find a history anchor. */
  function standingReader() {
    const evidence = growingEvidence();
    return {
      add: evidence.add,
      read(prescription, loadingContext, { now, calibration = null } = {}) {
        const applied = settingsCalibration(calibration);
        const shape = prescriptionShape(prescription);
        const config = shape.ok && shape.supported ? currentConfiguration(prescription, shape, loadingContext) : null;
        let ledger = null;
        // recommendSets reads the last 1000 sessions.
        if (config?.ok && evidence.history.length > 1000) {
          ledger = evidenceLedger(prescription, shape, config);
          for (const session of evidence.history.slice(-1000)) ledger.add(session);
        } else if (config?.ok) ledger = evidence.ledger(prescription, shape, config);
        const anchored = !!ledger?.anchored;
        return { anchored,
          get standing() {
            return anchored ? ledger.standing(applied, now, "history")
              : standingOf("first", ["no_history"], calibrationEvidence(applied));
          } };
      },
    };
  }

  /** Saved evidence has no historical target range. Validate its capacity semantics and captured
   * configuration, then use the same parser and standing producer as recommendations. */
  function savedShape(lift) {
    if (!isPlainObject(lift) || typeof lift.exerciseId !== "string" || !lift.exerciseId ||
      lift.metricType !== "source_metrics@1" ||
      !METRIC_DOMAIN.validateDefinitions(lift.metricIds, lift.metricDefinitions, { allowEmpty: true }).ok) return null;
    const semantics = lift.metricDefinitions.map(metric => metric.semantic);
    const composition = Object.keys(SUPPORTED_SEMANTICS).find(key => same(SUPPORTED_SEMANTICS[key], semantics));
    const coefficient = lift.loadingModel?.bodyweightCoefficient;
    if (!composition || !finite(coefficient) || coefficient < 0 || coefficient > 1) return null;
    const kind = CANONICAL_KIND_BY_COMPOSITION[composition] || composition;
    return { kind, semantics, coefficient: effectiveBodyweightCoefficient(coefficient, kind),
      requiresExecutionMode: semantics.some(value => ["repsPerSide", "loadPerSideKg", "persistentLoadPerSideKg"].includes(value)) };
  }

  /** Canonical engine-comparable identity. Names, slot ids, load grids and current bodyweight are not identity. */
  function savedLiftIdentity(lift) {
    const shape = savedShape(lift), context = lift?.context;
    if (!shape || !isPlainObject(context)) return null;
    return JSON.stringify([lift.exerciseId, lift.metricIds, shape.semantics, context.equipmentId ?? null,
      context.loadingConvention ?? null, shape.requiresExecutionMode ? context.executionMode ?? null : null, context.externalLoadMultiplier ?? null,
      shape.coefficient, shape.coefficient > 0 ? context.bodyweightContributionEnabled ?? null : false]);
  }

  /** `readSavedLift` over a history added session by session: the same reading, without parsing earlier sets again.
   *  The returned `sessions` grow with the reader, and `standing` is worked out only when asked for. */
  function savedLiftReader() {
    const evidence = growingEvidence();
    return {
      add: evidence.add,
      read(lift, { now, calibration = null } = {}) {
        calibration = calibration?.version === CALIBRATION_VERSION ? calibration : null;
        const shape = savedShape(lift);
        const unavailable = reasons => ({ available: false, reasons, sessions: [], standing: null });
        if (!shape) return unavailable(["unsupported_saved_context"]);
        const descriptor = { ...lift, slotId: lift.slotId || "saved-evidence" };
        const config = currentConfiguration(descriptor, shape, { bySlotId: { [descriptor.slotId]: lift.context } }, true);
        if (!config.ok) return unavailable(config.reasons);
        const mode = shape.requiresExecutionMode ? lift.context.executionMode : null;
        // The source rows retain their provenance; a warm-up or ramp is never a working observation.
        const working = session => session?.completed !== true ? session : { ...session,
          sets: (session.sets || []).filter(set => set && !set.warmup && set.origin !== "ramp" && set.origin !== "suggested-warmup" && set.work !== false &&
            (!shape.requiresExecutionMode || set.loadingContext?.executionMode === mode)) };
        const ledger = evidence.ledger(descriptor, shape, config, working, mode);
        return { available: true, reasons: [], sessions: ledger.sessions,
          get standing() {
            return ledger.anchored ? ledger.standing(calibration, now, "history")
              : standingOf("first", ["no_history"], emptyStandingEvidence());
          } };
      },
    };
  }

  function readSavedLift(lift, history = [], options = {}) {
    const reader = savedLiftReader();
    for (const session of history) reader.add(session);
    const { available, reasons, sessions, standing } = reader.read(lift, options);
    return { available, reasons, sessions, standing };
  }

  function recommendSets(prescriptions, history = [], currentSession = [], loadingContext = {}, settings = {}) {
    if (!Array.isArray(prescriptions)) return [];
    const boundedHistory = Array.isArray(history) ? history.slice(-1000) : [];
    const boundedSession = Array.isArray(currentSession) ? currentSession.slice(-100) : [];
    const date = new Date();
    const now = settings?.now ?? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    // A batch repeats a slot's prescription for each working set. Standing scans the same history for all of them.
    // Keep this reuse inside the call, so edited history, a different day or calibration can never leave stale evidence.
    const standings = new Map();
    return prescriptions.map((prescription) => {
      const result = recommendOne(prescription, boundedHistory, boundedSession, loadingContext, settings);
      let standing;
      try {
        const key = result.historyAnchor ? JSON.stringify({ ...prescription, id: null, setIndex: null,
          standingSource: result.historyAnchor.source, standingConfigurationRequired: result.status === "configuration_required" }) : null;
        standing = key == null ? null : standings.get(key);
        if (!standing) {
          standing = standingFor(result, prescription, boundedHistory, loadingContext, settings, now);
          if (key != null) standings.set(key, standing);
        }
        standing = { ...standing, reasons: [...standing.reasons], evidence: { ...standing.evidence } };
      }
      catch {
        // Standing is supporting evidence. Its failure cannot take an already selected target away.
        standing = { unavailable: true, version: STANDING_VERSION, word: result.historyAnchor ? "learning" : "first",
          reasons: result.historyAnchor ? ["few_sets", "few_sessions"] : ["no_history"], evidence: emptyStandingEvidence() };
      }
      return { ...result, standing };
    });
  }

  const api = Object.freeze({ ENGINE_VERSION, STANDING_VERSION, RIR_CREDIT_CAP, CALIBRATION_VERSION, CALIBRATION_STEPS, FORMULA_VERSION, SUPPORTED_SEMANTICS, BODYWEIGHT_MATERIAL_THRESHOLD,
    effectiveBodyweightCoefficient, partialRepComparison, performanceTrend, recommendSets, savedLiftIdentity, readSavedLift,
    savedLiftReader, standingReader });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.RepForgeProgression = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
