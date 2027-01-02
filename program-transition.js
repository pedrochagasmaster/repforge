(function attachProgramTransition(root) {
  "use strict";

  const { laxCanonicalJson } = root?.RepForgeGenerationIdentity ||
    (typeof require === "function" ? require("./generation-identity.js") : null);

  const SCHEMA_VERSION = 1;
  const KIND = "program_definition_replacement";
  const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  const OBJECT_PROTO = Object.prototype;
  const ARRAY_PROTO = Array.prototype;
  const replacementCapabilities = new WeakSet();

  function plainRecord(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === OBJECT_PROTO || proto === null;
  }

  function copyJson(value, path = "$", seen = new Set()) {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new TypeError(`${path}: non-finite number`);
      return value;
    }
    if (typeof value !== "object" || seen.has(value)) throw new TypeError(`${path}: unsupported JSON value`);
    seen.add(value);
    let result;
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== ARRAY_PROTO || Object.getOwnPropertySymbols(value).length) {
        throw new TypeError(`${path}: unsupported array`);
      }
      const names = Object.getOwnPropertyNames(value);
      if (names.length !== value.length + 1 || !names.includes("length")) throw new TypeError(`${path}: sparse or extended array`);
      result = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
          throw new TypeError(`${path}[${index}]: expected own data`);
        }
        result.push(copyJson(descriptor.value, `${path}[${index}]`, seen));
      }
    } else {
      if (!plainRecord(value) || Object.getOwnPropertySymbols(value).length) throw new TypeError(`${path}: unsupported object`);
      result = {};
      for (const key of Object.getOwnPropertyNames(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (DANGEROUS_KEYS.has(key) || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
          throw new TypeError(`${path}.${key}: unsupported property`);
        }
        result[key] = copyJson(descriptor.value, `${path}.${key}`, seen);
      }
    }
    seen.delete(value);
    return result;
  }

  function deepFreeze(value) {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      Object.values(value).forEach(deepFreeze);
      Object.freeze(value);
    }
    return value;
  }

  function ownKeysAre(value, expected) {
    return plainRecord(value) && Object.keys(value).length === expected.length &&
      expected.every((key) => Object.hasOwn(value, key));
  }

  function validIdentity(value) {
    return typeof value === "string" && value.length > 0 && value.length <= 256 &&
      value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
  }

  function isCanonicalInstant(value) {
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return false;
    const milliseconds = Date.parse(value);
    return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value;
  }

  function compilerApi() {
    if (root.RepForgeProgramCompiler) return root.RepForgeProgramCompiler;
    if (typeof require === "function") return require("./program-compiler.js");
    return null;
  }

  function exerciseMetricsApi() {
    if (root.RepForgeExerciseMetrics) return root.RepForgeExerciseMetrics;
    if (typeof require === "function") return require("./exercise-metrics.js");
    return null;
  }

  function catalogFrom(value) {
    if (value !== undefined) return value;
    try {
      return root.RepForgeExerciseCatalog?.snapshot?.() || null;
    } catch {
      return null;
    }
  }

  function validateCustomDefinitions(definitions, catalog) {
    if (!Array.isArray(definitions)) return { ok: false, code: "custom_definitions_invalid" };
    const compiler = compilerApi();
    if (!compiler || typeof compiler.validateProgramDefinition !== "function") {
      return { ok: false, code: "program_compiler_unavailable" };
    }
    // Compiler validation is the sole authority for the custom definition schema.
    // This preflight rejects malformed arrays before handing them to that boundary.
    const metricDomain = exerciseMetricsApi();
    if (!metricDomain) return { ok: false, code: "exercise_metrics_unavailable" };
    for (const [index, definition] of definitions.entries()) {
      if (!plainRecord(definition)) return { ok: false, code: `custom_definition_${index}_invalid` };
      try { copyJson(definition, `customExerciseDefinitions[${index}]`); }
      catch { return { ok: false, code: `custom_definition_${index}_invalid` }; }
    }
    return { ok: true };
  }

  function validateProgramDefinition(programDefinition, customDefinitions, catalog) {
    const compiler = compilerApi();
    if (!compiler || typeof compiler.validateProgramDefinition !== "function") {
      return { ok: false, code: "program_compiler_unavailable" };
    }
    if (!catalog || !Array.isArray(catalog.exercises) || !plainRecord(catalog.uuidIndex)) {
      return { ok: false, code: "catalog_unavailable" };
    }
    const customCheck = validateCustomDefinitions(customDefinitions, catalog);
    if (!customCheck.ok) return customCheck;
    let safeProgram;
    let safeDefinitions;
    try {
      safeProgram = copyJson(programDefinition, "programDefinition");
      safeDefinitions = copyJson(customDefinitions, "customExerciseDefinitions");
    } catch {
      return { ok: false, code: "program_definition_invalid" };
    }
    const checked = compiler.validateProgramDefinition(safeProgram, catalog, safeDefinitions);
    return checked.ok ? { ok: true, value: safeProgram } : { ok: false, code: "program_definition_invalid" };
  }

  async function sha256Hex(text) {
    const crypto = root.crypto;
    const Encoder = root.TextEncoder;
    if (!crypto?.subtle || typeof crypto.subtle.digest !== "function" || typeof Encoder !== "function") {
      throw Object.assign(new TypeError("SHA-256 is unavailable"), { code: "crypto_unavailable" });
    }
    const digest = await crypto.subtle.digest("SHA-256", new Encoder().encode(text));
    return Array.from(new root.Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function proposalPreimage(proposal) {
    const preimage = copyJson(proposal, "proposal");
    delete preimage.proposalHash;
    return preimage;
  }

  async function hashProposal(proposal) {
    return sha256Hex(laxCanonicalJson(proposalPreimage(proposal)));
  }

  async function fingerprintProgramDefinition(programDefinition, customExerciseDefinitions = []) {
    const snapshot = copyJson({ programDefinition, customExerciseDefinitions }, "programSnapshot");
    return `program-definition-sha256:${await sha256Hex(laxCanonicalJson(snapshot))}`;
  }

  function resultInvalid(code) {
    return { ok: false, status: "invalid", code };
  }

  function resultStale(code) {
    return { ok: false, status: "stale", code };
  }

  function canonicalInput(input, catalog) {
    if (!ownKeysAre(input, ["transitionId", "createdAt", "predecessor", "successor", "catalogSnapshot"]) ||
        !validIdentity(input.transitionId) || !isCanonicalInstant(input.createdAt) ||
        !plainRecord(input.predecessor) || !plainRecord(input.successor)) return { ok: false, code: "replacement_input_invalid" };
    const predecessorKeys = ["programId", "durableRevision", "programDefinition", "customExerciseDefinitions"];
    const successorKeys = ["programId", "programDefinition", "customExerciseDefinitions"];
    if (!ownKeysAre(input.predecessor, predecessorKeys) || !ownKeysAre(input.successor, successorKeys) ||
        !validIdentity(input.predecessor.programId) || !Number.isSafeInteger(input.predecessor.durableRevision) ||
        input.predecessor.durableRevision < 0 || !validIdentity(input.successor.programId) ||
        input.successor.programId === input.predecessor.programId) return { ok: false, code: "replacement_input_invalid" };
    const predecessor = validateProgramDefinition(input.predecessor.programDefinition,
      input.predecessor.customExerciseDefinitions, catalog);
    if (!predecessor.ok) return predecessor;
    const successor = validateProgramDefinition(input.successor.programDefinition,
      input.successor.customExerciseDefinitions, catalog);
    if (!successor.ok) return successor;
    return {
      ok: true,
      value: {
        transitionId: input.transitionId,
        createdAt: input.createdAt,
        predecessor: {
          programId: input.predecessor.programId,
          durableRevision: input.predecessor.durableRevision,
          programDefinition: predecessor.value,
          customExerciseDefinitions: input.predecessor.customExerciseDefinitions,
        },
        successor: {
          programId: input.successor.programId,
          programDefinition: successor.value,
          customExerciseDefinitions: input.successor.customExerciseDefinitions,
        },
      },
    };
  }

  // ---- Block-end Review changes -------------------------------------------
  // Each change derives a complete successor ProgramDefinition from the stored
  // one. Regeneration needs the generator request a Build program never had;
  // those programs go to guided editing instead.
  const CHANGE_KINDS = Object.freeze(["fewer_days", "shorter_sessions", "reduce_volume", "recovery_week"]);
  const PROTECTED_ROLE = /PrimaryCompound$|SecondaryCompound$/;

  function unavailable(code, extra = {}) {
    return { ok: false, status: "unavailable", code, ...extra };
  }

  function validChange(change) {
    if (!plainRecord(change) || !CHANGE_KINDS.includes(change.kind)) return false;
    if (change.kind === "fewer_days") return ownKeysAre(change, ["kind", "daysPerWeek"]) && Number.isSafeInteger(change.daysPerWeek);
    if (change.kind === "shorter_sessions") return ownKeysAre(change, ["kind", "sessionMinutes"]) && Number.isSafeInteger(change.sessionMinutes);
    return ownKeysAre(change, ["kind"]);
  }

  function regenerate(definition, overrides, catalog, compiler) {
    if (definition.provenance?.source === "manual" || !plainRecord(definition.request) || !definition.request.goal) {
      return unavailable("manual_program");
    }
    const current = new Set(definition.days.flatMap((day) => day.slots.map((slot) => slot.exerciseId)));
    const preferred = [...new Set([...(definition.request.preferredExerciseIds || []), ...current])].sort();
    const request = { ...copyJson(definition.request, "request"), ...overrides, preferredExerciseIds: preferred };
    delete request.seed;
    if (definition.provenance?.source === "recovered_generation_rules") {
      const canonical = compiler.canonicalizeRequest(request, catalog);
      if (!canonical.ok) {
        return unavailable("generation_conflict", { conflicts: [{ code: "unsupported_generation_domain" }] });
      }
    }
    const generated = compiler.generateProgram(request, catalog);
    if (!generated.ok) return unavailable("generation_conflict", { conflicts: generated.conflicts || [] });
    const carried = carryEdits(definition, generated.value, catalog, compiler);
    return { ok: true, value: carryAlternates(definition, carried.value), carry: carried.carry };
  }

  // ---- Carrying block edits across a regeneration -------------------------
  // An edit is wherever the stored definition differs from what its own
  // canonical request generates. Each one is reapplied, week by week and field
  // by field, to the successor slot holding the same movement, as long as no
  // week then runs longer than the ceiling allows or than the generator's own
  // successor already does. The report holds codes only.
  const CARRIED_FIELDS = Object.freeze(["targets", "rir", "restSeconds"]);

  function trainingSlots(definition) {
    return definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots);
  }

  function cycleOf(slot, cycleIndex) {
    return slot.prescriptionsByCycle.find((cycle) => cycle.cycleIndex === cycleIndex);
  }

  function generatorBaseline(definition, catalog, compiler) {
    const request = copyJson(definition.request, "request");
    delete request.seed;
    // A block made by an earlier version the generator still reproduces exactly
    // (Plan 076) is compared with that version's output, stamps and IDs included,
    // so its edits are still identified when the next block is made by this one.
    const earlier = definition.generatorVersion !== compiler.GENERATOR_VERSION
      && (compiler.BASELINE_VERSIONS || []).includes(definition.generatorVersion);
    let generated;
    try {
      generated = earlier ? compiler.generateProgram(request, catalog, { asVersion: definition.generatorVersion })
        : compiler.generateProgram(request, catalog);
    } catch { return null; }
    if (!generated?.ok || generated.value.generatorVersion !== definition.generatorVersion) return null;
    return generated.value;
  }

  function slotEdits(slot, baselineSlot) {
    const edits = [];
    for (const cycle of slot.prescriptionsByCycle) {
      const freshSets = (baselineSlot && cycleOf(baselineSlot, cycle.cycleIndex)?.sets) || [];
      // A set beyond the generated count is authored whole and counts as "sets".
      const changed = cycle.sets.map((set, index) => index >= freshSets.length ? []
        : CARRIED_FIELDS.filter((field) => laxCanonicalJson(set[field] ?? null) !== laxCanonicalJson(freshSets[index][field] ?? null)));
      const fields = new Set(changed.flat());
      if (cycle.sets.length !== freshSets.length) fields.add("sets");
      if (fields.size) edits.push({ cycleIndex: cycle.cycleIndex, fields: [...fields].sort(), changed, generated: freshSets.length });
    }
    return edits;
  }

  function applyCycleEdit(slot, source, edit) {
    const cycle = cycleOf(slot, edit.cycleIndex);
    const sourceSets = cycleOf(source, edit.cycleIndex).sets;
    if (!cycle) return;
    const count = edit.fields.includes("sets") ? sourceSets.length : cycle.sets.length;
    const template = cycle.sets.at(-1) || sourceSets.at(-1);
    cycle.sets = Array.from({ length: count }, (_, index) => {
      // Ids stay deterministic: re-deriving at confirmation must reproduce them.
      const set = copyJson(cycle.sets[index] || { ...template, id: `set-${slot.id}-${edit.cycleIndex}-${index + 1}-carried`,
        cycleIndex: edit.cycleIndex, setIndex: index + 1 }, "set");
      const from = sourceSets[index];
      const fields = !from ? [] : index >= edit.generated ? CARRIED_FIELDS : edit.changed[index];
      if (!fields.length) return set;
      for (const field of fields) set[field] = copyJson(from[field] ?? null, field);
      set.status = from.status;
      set.provenance = copyJson(from.provenance, "provenance");
      return set;
    });
  }

  // Start each day from the generator's prescriptions, which fit, and add the
  // edits back compounds first and in slot order: an edit stays whole if the
  // day still fits, gives back extra sets if that is enough, or is dropped.
  function fitCarried(successor, generated, carried, compiler, catalog) {
    const ceiling = Number.isFinite(successor.request?.timeCeilingMinutes)
      ? successor.request.timeCeilingMinutes * 60 : Infinity;
    const cycleIndexes = Array.from({ length: successor.cycles }, (_, index) => index + 1);
    for (const day of successor.days.filter((entry) => entry.kind === "training")) {
      const fresh = generated.days.find((entry) => entry.id === day.id);
      const over = () => cycleIndexes.filter((cycleIndex) => compiler.estimateDaySeconds(day, cycleIndex, catalog) >
        Math.max(ceiling, compiler.estimateDaySeconds(fresh, cycleIndex, catalog)));
      const order = day.slots.filter((slot) => carried.has(slot)).sort((left, right) =>
        Number(/Accessory$/.test(left.role)) - Number(/Accessory$/.test(right.role)) || left.order - right.order);
      const wanted = new Map(order.map((slot) => [slot, slot.prescriptionsByCycle]));
      for (const slot of order) slot.prescriptionsByCycle = copyJson(carried.get(slot).fresh.prescriptionsByCycle, "prescriptionsByCycle");
      for (const slot of order) {
        const entry = carried.get(slot);
        slot.prescriptionsByCycle = wanted.get(slot);
        for (const cycleIndex of over()) {
          const sets = cycleOf(slot, cycleIndex).sets;
          const generatedCount = cycleOf(entry.fresh, cycleIndex).sets.length;
          while (sets.length > generatedCount && over().includes(cycleIndex)) { sets.pop(); entry.outcome = "clamped"; }
        }
        if (!over().length) continue;
        slot.prescriptionsByCycle = copyJson(entry.fresh.prescriptionsByCycle, "prescriptionsByCycle");
        entry.outcome = "dropped";
        entry.reason = "over_session_limit";
      }
    }
  }

  // Each predecessor slot's successor is the slot holding the same movement
  // (exercise and metric composition), or null when regeneration removed it.
  // Generated slots claim their movement before a copy the lifter added by
  // hand, which regeneration never reproduces.
  function matchSlots(predecessor, next) {
    const movement = (slot) => `${slot.exerciseId}|${laxCanonicalJson(slot.metricIds)}`;
    const unclaimed = new Map();
    for (const slot of trainingSlots(next)) unclaimed.set(movement(slot), [...(unclaimed.get(movement(slot)) || []), slot]);
    const sources = trainingSlots(predecessor);
    return new Map([...sources.filter((slot) => slot.role !== "manual"), ...sources.filter((slot) => slot.role === "manual")]
      .map((slot) => [slot, unclaimed.get(movement(slot))?.shift() || null]));
  }

  // #317: a slot's alternates are the lifter's own choice, not a prescription,
  // so they travel with the movement whether or not the edits were identified.
  function carryAlternates(predecessor, successor) {
    if (!trainingSlots(predecessor).some((slot) => Array.isArray(slot.alternates) && slot.alternates.length)) return successor;
    const next = copyJson(successor, "programDefinition");
    for (const [source, target] of matchSlots(predecessor, next)) {
      const alternates = (Array.isArray(source.alternates) ? source.alternates : []).filter((id) => id !== target?.exerciseId);
      if (target && alternates.length) target.alternates = [...alternates];
    }
    return next;
  }

  function carryEdits(predecessor, successor, catalog, compiler, baselineOverride = null) {
    const resolvedCatalog = catalogFrom(catalog);
    const resolvedCompiler = compiler || compilerApi();
    const baseline = baselineOverride || generatorBaseline(predecessor, resolvedCatalog, resolvedCompiler);
    if (!baseline) return { value: successor, carry: { identified: false, entries: [] } };
    const next = copyJson(successor, "programDefinition");
    const baselineSlots = new Map(trainingSlots(baseline).map((slot) => [slot.id, slot]));
    const freshSlots = new Map(trainingSlots(successor).map((slot) => [slot.id, slot]));
    const sources = trainingSlots(predecessor);
    const targets = matchSlots(predecessor, next);
    const entries = [];
    const carried = new Map();
    for (const source of sources) {
      const edits = slotEdits(source, baselineSlots.get(source.id));
      const target = targets.get(source);
      if (!edits.length) continue;
      const entry = { source, target, edits, fresh: target && freshSlots.get(target.id),
        outcome: target ? "kept" : "dropped", reason: target ? null : "slot_removed" };
      entries.push(entry);
      if (!target) continue;
      for (const edit of edits) applyCycleEdit(target, source, edit);
      carried.set(target, entry);
    }
    fitCarried(next, successor, carried, resolvedCompiler, resolvedCatalog);
    return { value: next, carry: { identified: true, entries: entries.map((entry) => ({
      exerciseId: entry.source.exerciseId,
      predecessorSlotId: entry.source.id,
      successorSlotId: entry.target?.id || null,
      outcome: entry.outcome,
      reason: entry.reason,
      cycles: entry.edits.map((edit) => ({
        cycleIndex: edit.cycleIndex,
        fields: edit.fields,
        requestedSets: cycleOf(entry.source, edit.cycleIndex).sets.length,
        sets: entry.target ? cycleOf(entry.target, edit.cycleIndex)?.sets.length ?? null : null,
      })),
    })) } };
  }

  /** Carries manual review prescription edits and slot alternates from an edited
   *  draft definition onto a newly regenerated draft definition (same-program
   *  answer-chip rebuild rather than a block transition). Pure and validated. */
  function carryDraftEdits(input) {
    if (!plainRecord(input) || !plainRecord(input.predecessor) || !plainRecord(input.successor)) {
      return resultInvalid("carry_input_invalid");
    }
    const catalog = catalogFrom(input.catalogSnapshot ?? input.catalog);
    const compiler = input.compiler || compilerApi();
    const custom = Array.isArray(input.customExerciseDefinitions) ? input.customExerciseDefinitions : [];
    const predecessor = validateProgramDefinition(input.predecessor, custom, catalog);
    if (!predecessor.ok) return resultInvalid(predecessor.code);
    const successor = validateProgramDefinition(input.successor, custom, catalog);
    if (!successor.ok) return resultInvalid(successor.code);
    let baseline = null;
    if (input.baseline !== undefined && input.baseline !== null) {
      const checkedBaseline = validateProgramDefinition(input.baseline, custom, catalog);
      if (!checkedBaseline.ok) return resultInvalid(checkedBaseline.code);
      baseline = checkedBaseline.value;
    }
    const carried = carryEdits(predecessor.value, successor.value, catalog, compiler, baseline);
    const beforeAlternates = new Map(trainingSlots(carried.value).map((slot) => [slot.id, laxCanonicalJson(slot.alternates || [])]));
    const withAlternates = carryAlternates(predecessor.value, carried.value);
    const checked = validateProgramDefinition(withAlternates, custom, catalog);
    if (!checked.ok) return resultInvalid("carried_definition_invalid");
    const alternatesCarried = trainingSlots(checked.value)
      .filter((slot) => beforeAlternates.get(slot.id) !== laxCanonicalJson(slot.alternates || [])).length;
    return {
      ok: true,
      value: checked.value,
      carry: carried.carry,
      alternatesCarried,
    };
  }

  function reduceVolume(definition) {
    let changed = false;
    const next = copyJson(definition, "programDefinition");
    for (const day of next.days) for (const slot of day.slots) {
      if (PROTECTED_ROLE.test(slot.role)) continue;
      for (const cycle of slot.prescriptionsByCycle) {
        if (cycle.sets.length > 1) { cycle.sets.pop(); changed = true; }
      }
    }
    return changed ? { ok: true, value: next } : unavailable("volume_floor");
  }

  function insertRecoveryWeek(definition) {
    if (definition.cycles >= 12) return unavailable("cycles_limit");
    const next = copyJson(definition, "programDefinition");
    next.cycles = definition.cycles + 1;
    next.deloadCycles = [1, ...definition.deloadCycles.map((cycle) => cycle + 1)];
    if (plainRecord(next.request) && next.request.goal) {
      next.request.cycles = next.cycles;
      next.request.deloadCycles = [...next.deloadCycles];
    }
    for (const day of next.days) for (const slot of day.slots) {
      const first = slot.prescriptionsByCycle[0];
      const deload = {
        cycleIndex: 1,
        sets: first.sets.slice(0, Math.ceil(first.sets.length / 2)).map((set) => ({
          ...set,
          id: `${set.id}~recovery`,
          cycleIndex: 1,
          rir: set.rir == null ? null : Math.min(6, set.rir + 2),
          provenance: { ...set.provenance, deload: true },
        })),
      };
      const shifted = slot.prescriptionsByCycle.map((cycle) => ({
        cycleIndex: cycle.cycleIndex + 1,
        sets: cycle.sets.map((set) => ({ ...set, cycleIndex: cycle.cycleIndex + 1 })),
      }));
      slot.prescriptionsByCycle = [deload, ...shifted];
    }
    return { ok: true, value: next };
  }

  // ---- History-aware next-block proposal (Issue #1106) --------------------
  // Derives one editable successor ProgramDefinition from the current program
  // and comparable logged outcomes. Keeps working exercises in place, flags
  // stalls/declines for review, preserves unsupported/manual prescriptions,
  // and never auto-substitutes or auto-deloads from missed sessions or a
  // decline alone. Returns structured codes and counts only (no UI copy).
  const NEXT_BLOCK_MAX_VOLUME_ADDS = 2;
  const NEXT_BLOCK_ADD_SET_CEILING = 3;
  const NEXT_BLOCK_TRIM_SET_FLOOR = 4;
  const NEXT_BLOCK_SOLID_ADHERENCE = 0.75;
  const NEXT_BLOCK_LOW_ADHERENCE = 0.6;
  const NEXT_BLOCK_UNDER_TARGET_RATIO = 0.7;

  /** @param {any} slot @param {Set<number>} deloadSet */
  function regularCyclesOf(slot, deloadSet) {
    return (slot.prescriptionsByCycle || []).filter((/** @type {any} */ cycle) =>
      !deloadSet.has(cycle.cycleIndex) && !(cycle.sets || []).every((/** @type {any} */ set) => set.provenance?.deload === true));
  }

  /** @param {any} slot @param {Set<number>} deloadSet */
  function isSupportedNextBlockSlot(slot, deloadSet) {
    const cycles = regularCyclesOf(slot, deloadSet);
    if (!cycles.length) return false;
    return cycles.every((/** @type {any} */ cycle) => Array.isArray(cycle.sets) && cycle.sets.length > 0 && cycle.sets.every((/** @type {any} */ set) =>
      set.status === "ready" && typeof set.rir === "number" && Number.isFinite(set.rir) && set.rir >= 0 && set.rir <= 6));
  }

  /** @param {any} slot @param {any} catalog */
  function slotMuscleTokens(slot, catalog) {
    const tokens = new Set();
    const index = catalog?.uuidIndex || {};
    for (const id of slot.musclePurposeIds || []) {
      const name = index[id]?.name;
      if (typeof name === "string" && name.trim()) tokens.add(name.trim().toLowerCase());
    }
    if (typeof slot.manualAttribution?.primary === "string" && slot.manualAttribution.primary.trim()) {
      tokens.add(slot.manualAttribution.primary.trim().toLowerCase());
    }
    if (!tokens.size && catalog?.exercises) {
      const ex = catalog.exercises.find((/** @type {any} */ item) => item.id === slot.exerciseId);
      for (const id of ex?.primaryFeatureMuscle || []) {
        const name = index[id]?.name;
        if (typeof name === "string" && name.trim()) tokens.add(name.trim().toLowerCase());
      }
    }
    return tokens;
  }

  /** @param {any} slot @param {Set<number>} deloadSet */
  function medianRirOfSlot(slot, deloadSet) {
    const cycles = regularCyclesOf(slot, deloadSet);
    const values = cycles.flatMap((/** @type {any} */ cycle) => cycle.sets.map((/** @type {any} */ set) => set.rir)).filter((/** @type {any} */ v) => Number.isFinite(v));
    if (!values.length) return null;
    values.sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
    return values[Math.floor(values.length / 2)];
  }

  /** @param {any} slot @param {Set<number>} deloadSet */
  function easeSlotEffort(slot, deloadSet) {
    const cycles = regularCyclesOf(slot, deloadSet);
    const beforeRir = medianRirOfSlot(slot, deloadSet);
    if (beforeRir === null || beforeRir > 1) return { applied: false };
    let changed = false;
    for (const cycle of cycles) {
      for (const set of cycle.sets) {
        if (set.rir <= 1) {
          set.rir = Math.min(3, set.rir + 1);
          set.provenance = { ...set.provenance, source: "lifter_review" };
          changed = true;
        }
      }
    }
    if (!changed) return { applied: false };
    return { applied: true, beforeRir, afterRir: medianRirOfSlot(slot, deloadSet) };
  }

  /** @param {any} slot @param {any} day @param {Set<number>} deloadSet @param {any} limits @param {any} compiler @param {any} catalog */
  function tryAddVolumeSet(slot, day, deloadSet, limits, compiler, catalog) {
    const cycles = regularCyclesOf(slot, deloadSet);
    const beforeSets = cycles[0]?.sets?.length || 0;
    if (beforeSets < 1 || beforeSets > NEXT_BLOCK_ADD_SET_CEILING) return { applied: false, blockedByTime: false };
    const snapshot = copyJson(slot.prescriptionsByCycle, "prescriptionsByCycle");
    for (const cycle of cycles) {
      if (cycle.sets.length >= 8) continue;
      const last = cycle.sets[cycle.sets.length - 1];
      const nextIndex = cycle.sets.length + 1;
      cycle.sets.push({
        ...copyJson(last, "set"),
        id: `set-${slot.id}-nb-${cycle.cycleIndex}-${nextIndex}`,
        cycleIndex: cycle.cycleIndex,
        setIndex: nextIndex,
        provenance: { ...copyJson(last.provenance, "provenance"), source: "lifter_review" },
      });
    }
    const overCeiling = cycles.some((/** @type {any} */ cycle) => {
      const cap = Math.max(limits.ceilingSeconds, limits.baselineSeconds.get(cycle.cycleIndex) || 0);
      return compiler.estimateDaySeconds(day, cycle.cycleIndex, catalog) > cap;
    });
    if (overCeiling) {
      slot.prescriptionsByCycle = snapshot;
      return { applied: false, blockedByTime: true };
    }
    return { applied: true, blockedByTime: false, beforeSets, afterSets: cycles[0].sets.length };
  }

  /** @param {any} slot @param {Set<number>} deloadSet */
  function tryTrimVolumeSet(slot, deloadSet) {
    if (PROTECTED_ROLE.test(slot.role)) return { applied: false };
    const cycles = regularCyclesOf(slot, deloadSet);
    const beforeSets = cycles[0]?.sets?.length || 0;
    if (beforeSets < NEXT_BLOCK_TRIM_SET_FLOOR) return { applied: false };
    let changed = false;
    for (const cycle of cycles) {
      if (cycle.sets.length >= NEXT_BLOCK_TRIM_SET_FLOOR) {
        cycle.sets.pop();
        changed = true;
      }
    }
    return changed ? { applied: true, beforeSets, afterSets: cycles[0].sets.length } : { applied: false };
  }

  /** @param {any[]} slotSummaries @param {Set<string>} unsupportedIds */
  function buildStartingLoadAssessment(slotSummaries, unsupportedIds) {
    let carriedCount = 0;
    let unanchoredCount = 0;
    const details = [];
    for (const entry of slotSummaries) {
      if (unsupportedIds.has(entry.slotId)) continue;
      if (entry.hasStartingLoadAnchor) {
        carriedCount += 1;
        details.push({
          slotId: entry.slotId,
          exerciseId: entry.exerciseId,
          recommendedLoadKg: Number.isFinite(entry.recommendedLoadKg) ? entry.recommendedLoadKg : null,
          latestLoadKg: Number.isFinite(entry.latestLoadKg) ? entry.latestLoadKg : null,
          direction: entry.loadStepDirection || null,
        });
      } else {
        unanchoredCount += 1;
      }
    }
    const status = carriedCount > 0 && unanchoredCount === 0 ? "history_carried"
      : carriedCount > 0 ? "partial_history" : "preserved";
    return { status, carriedCount, unanchoredCount, unsupportedCount: unsupportedIds.size, details };
  }

  /** @param {any[]} muscles */
  function selectUnderTargetMuscles(muscles) {
    const valid = (Array.isArray(muscles) ? muscles : []).filter((/** @type {any} */ m) => m && typeof m.muscle === "string" && Number(m.planned) > 0);
    const under = valid
      .filter((/** @type {any} */ m) => Number(m.completed) / Number(m.planned) < NEXT_BLOCK_UNDER_TARGET_RATIO)
      .sort((/** @type {any} */ a, /** @type {any} */ b) => (Number(a.completed) / Number(a.planned)) - (Number(b.completed) / Number(b.planned)) || a.muscle.localeCompare(b.muscle))
      .map((/** @type {any} */ m) => m.muscle);
    return { valid, under };
  }

  /** @param {any} next @param {Set<number>} deloadSet @param {Map<string, any>} summaryBySlot @param {Set<string>} underSet @param {any} catalog */
  function collectNextBlockCandidates(next, deloadSet, summaryBySlot, underSet, catalog) {
    const candidates = [];
    for (const day of next.days) {
      if (day.kind !== "training") continue;
      for (const slot of day.slots) {
        if (!isSupportedNextBlockSlot(slot, deloadSet)) continue;
        const fact = summaryBySlot.get(slot.id);
        if (!fact || fact.outcome !== "improved" || fact.stalled || fact.recurringFatigue) continue;
        const sets = regularCyclesOf(slot, deloadSet)[0]?.sets?.length || 0;
        if (sets > NEXT_BLOCK_ADD_SET_CEILING) continue;
        const tokens = slotMuscleTokens(slot, catalog);
        const hitsUnder = [...tokens].some((token) => underSet.has(token));
        candidates.push({ day, slot, hitsUnder, isAccessory: /Accessory$/.test(slot.role), tokens });
      }
    }
    candidates.sort((a, b) =>
      Number(b.hitsUnder) - Number(a.hitsUnder) || Number(a.isAccessory) - Number(b.isAccessory));
    return candidates;
  }

  /** @param {any} next @param {Set<number>} deloadSet @param {Map<string, any>} summaryBySlot @param {any} options */
  function applyNextBlockVolumeAdds(next, deloadSet, summaryBySlot, options) {
    const { underSet, compiler, catalog, ceilingSeconds, baselineByDay } = options;
    const volumeChanges = [];
    const prioritizedMuscles = new Set();
    const addedDays = new Set();
    let blockedByTime = false;
    const candidates = collectNextBlockCandidates(next, deloadSet, summaryBySlot, underSet, catalog);
    for (const candidate of candidates) {
      if (volumeChanges.length >= NEXT_BLOCK_MAX_VOLUME_ADDS) break;
      if (addedDays.has(candidate.day.id)) continue;
      const limits = { ceilingSeconds, baselineSeconds: baselineByDay.get(candidate.day.id) };
      const added = tryAddVolumeSet(candidate.slot, candidate.day, deloadSet, limits, compiler, catalog);
      if (added.blockedByTime) { blockedByTime = true; continue; }
      if (!added.applied) continue;
      addedDays.add(candidate.day.id);
      for (const token of candidate.tokens) if (underSet.has(token)) prioritizedMuscles.add(token);
      volumeChanges.push({
        slotId: candidate.slot.id,
        exerciseId: candidate.slot.exerciseId,
        beforeSets: added.beforeSets,
        afterSets: added.afterSets,
        delta: 1,
        reason: candidate.hitsUnder ? "improved_under_target_muscle" : "improved_with_headroom",
      });
    }
    return { volumeChanges, prioritizedMuscles: [...prioritizedMuscles], blockedByTime };
  }

  /** @param {any} next @param {Set<number>} deloadSet @param {Map<string, any>} summaryBySlot */
  function applyNextBlockVolumeTrims(next, deloadSet, summaryBySlot) {
    const trims = [];
    for (const slot of trainingSlots(next)) {
      if (!isSupportedNextBlockSlot(slot, deloadSet)) continue;
      const fact = summaryBySlot.get(slot.id);
      if (!fact || fact.outcome !== "declined" || !fact.recurringFatigue) continue;
      const trimmed = tryTrimVolumeSet(slot, deloadSet);
      if (!trimmed.applied) continue;
      trims.push({
        slotId: slot.id,
        exerciseId: slot.exerciseId,
        beforeSets: trimmed.beforeSets,
        afterSets: trimmed.afterSets,
        delta: -1,
        reason: "declined_with_fatigue",
      });
    }
    return trims;
  }

  /** @param {any} next @param {Set<number>} deloadSet @param {Map<string, any>} summaryBySlot @param {any} options */
  function applyNextBlockVolume(next, deloadSet, summaryBySlot, options) {
    const { lowAdherence, solidAdherence, underSet, compiler, catalog } = options;
    const ceilingSeconds = Number.isFinite(next.request?.timeCeilingMinutes)
      ? next.request.timeCeilingMinutes * 60 : Infinity;
    const baselineByDay = new Map();
    for (const day of next.days) {
      if (day.kind !== "training") continue;
      const map = new Map();
      for (let cycleIndex = 1; cycleIndex <= next.cycles; cycleIndex += 1) {
        map.set(cycleIndex, compiler.estimateDaySeconds(day, cycleIndex, catalog));
      }
      baselineByDay.set(day.id, map);
    }
    const added = solidAdherence
      ? applyNextBlockVolumeAdds(next, deloadSet, summaryBySlot, { underSet, compiler, catalog, ceilingSeconds, baselineByDay })
      : { volumeChanges: [], prioritizedMuscles: [], blockedByTime: false };
    const trims = lowAdherence ? [] : applyNextBlockVolumeTrims(next, deloadSet, summaryBySlot);
    return {
      volumeChanges: [...added.volumeChanges, ...trims],
      prioritizedMuscles: added.prioritizedMuscles,
      blockedByTime: added.blockedByTime,
    };
  }

  /** @param {any} next @param {Set<number>} deloadSet @param {Map<string, any>} summaryBySlot */
  function analyzeNextBlockSlots(next, deloadSet, summaryBySlot) {
    const keptWorking = [];
    const flagged = [];
    const preservedUnsupported = [];
    const unsupportedIds = new Set();
    const effortChanges = [];
    let supportedCount = 0;
    for (const slot of trainingSlots(next)) {
      const fact = summaryBySlot.get(slot.id) || null;
      const supported = isSupportedNextBlockSlot(slot, deloadSet);
      if (supported) supportedCount += 1;
      else {
        unsupportedIds.add(slot.id);
        preservedUnsupported.push({ slotId: slot.id, exerciseId: slot.exerciseId });
      }
      const isDeclined = fact?.outcome === "declined";
      const isStalled = fact?.stalled === true;
      if (isDeclined || isStalled) {
        const flags = [];
        if (isStalled) flags.push("stalled");
        if (isDeclined) flags.push("declined");
        flagged.push({
          slotId: slot.id,
          exerciseId: slot.exerciseId,
          flags,
          outcome: fact?.outcome || null,
          evidenceCount: Number.isInteger(fact?.evidenceCount) ? fact.evidenceCount : 0,
        });
        if (supported && Number.isFinite(fact?.medianRir) && fact.medianRir <= 0.5) {
          const eased = easeSlotEffort(slot, deloadSet);
          if (eased.applied) {
            effortChanges.push({
              slotId: slot.id,
              exerciseId: slot.exerciseId,
              beforeRir: eased.beforeRir,
              afterRir: eased.afterRir,
              reason: isStalled ? "stalled_near_failure" : "declined_near_failure",
            });
          }
        }
      } else if (fact?.outcome === "improved" || fact?.outcome === "maintained") {
        keptWorking.push({ slotId: slot.id, exerciseId: slot.exerciseId, outcome: fact.outcome });
      }
    }
    return { keptWorking, flagged, preservedUnsupported, unsupportedIds, effortChanges, supportedCount };
  }

  /** @param {any} analysis @param {any} volumeResult @param {any} context */
  function buildNextBlockPlan(analysis, volumeResult, context) {
    const { keptWorking, flagged, preservedUnsupported, unsupportedIds, effortChanges, supportedCount } = analysis;
    const { volumeChanges, prioritizedMuscles, blockedByTime } = volumeResult;
    const { slotSummaries, evidence, adherenceRatio, lowAdherence, validMuscles, underTargetMuscles } = context;
    const hasAdds = volumeChanges.some((/** @type {any} */ c) => c.delta > 0);
    const hasTrims = volumeChanges.some((/** @type {any} */ c) => c.delta < 0);
    const volumeStatus = hasAdds && hasTrims ? "adjusted"
      : hasAdds ? "increased"
      : hasTrims ? "trimmed"
      : supportedCount === 0 ? "unsupported"
      : lowAdherence ? "limited_by_adherence"
      : blockedByTime ? "limited_by_time" : "kept";
    const muscleStatus = !validMuscles.length ? "unsupported"
      : lowAdherence && underTargetMuscles.length ? "adherence_gap"
      : prioritizedMuscles.length ? "rebalanced"
      : underTargetMuscles.length ? "under_target" : "balanced";
    const effortStatus = supportedCount === 0 ? "unsupported" : effortChanges.length ? "adjusted" : "kept";
    return {
      keptWorking,
      flagged,
      volumeChanges,
      effortChanges,
      preservedUnsupported,
      hasChanges: volumeChanges.length > 0 || effortChanges.length > 0,
      assessment: {
        startingLoads: buildStartingLoadAssessment(slotSummaries, unsupportedIds),
        effortTargets: { status: effortStatus, adjustedCount: effortChanges.length, keptCount: supportedCount - effortChanges.length, unsupportedCount: unsupportedIds.size },
        volume: { status: volumeStatus, addedCount: volumeChanges.filter((/** @type {any} */ c) => c.delta > 0).length, trimmedCount: volumeChanges.filter((/** @type {any} */ c) => c.delta < 0).length, keptCount: supportedCount - volumeChanges.length },
        muscleDistribution: { status: muscleStatus, underTargetMuscles, prioritizedMuscles },
      },
      evidence: {
        completedSessions: Number.isInteger(evidence.completedSessions) ? evidence.completedSessions : 0,
        plannedSessions: Number.isInteger(evidence.plannedSessions) ? evidence.plannedSessions : 0,
        adherenceRatio,
        comparableLifts: slotSummaries.filter((/** @type {any} */ s) => s.evidenceState === "sufficient").length,
        improved: slotSummaries.filter((/** @type {any} */ s) => s.outcome === "improved").length,
        maintained: slotSummaries.filter((/** @type {any} */ s) => s.outcome === "maintained").length,
        declined: slotSummaries.filter((/** @type {any} */ s) => s.outcome === "declined").length,
      },
    };
  }

  /** @param {any} input */
  function planNextBlock(input) {
    /** @type {any} */
    let copied;
    try { copied = copyJson(input, "input"); } catch { return resultInvalid("next_block_input_invalid"); }
    if (!plainRecord(copied) || !plainRecord(copied.evidence)) return resultInvalid("next_block_input_invalid");
    const catalog = catalogFrom(copied.catalogSnapshot);
    const custom = Array.isArray(copied.customExerciseDefinitions) ? copied.customExerciseDefinitions : [];
    /** @type {any} */
    const current = validateProgramDefinition(copied.programDefinition, custom, catalog);
    if (!current.ok) return resultInvalid(current.code);
    const evidence = copied.evidence;
    if (evidence.eligible !== true) {
      return unavailable("insufficient_evidence", { reason: String(evidence.limitationReason || "sparse-data") });
    }
    const compiler = compilerApi();
    const next = copyJson(current.value, "programDefinition");
    const deloadSet = new Set(Array.isArray(next.deloadCycles) ? next.deloadCycles : []);
    const slotSummaries = Array.isArray(evidence.slots) ? evidence.slots : [];
    const summaryBySlot = new Map(slotSummaries.map((/** @type {any} */ entry) => [entry.slotId, entry]));
    const adherenceRatio = Number.isFinite(evidence.adherenceRatio) ? evidence.adherenceRatio : null;
    const lowAdherence = adherenceRatio !== null && adherenceRatio < NEXT_BLOCK_LOW_ADHERENCE;
    const solidAdherence = adherenceRatio === null || adherenceRatio >= NEXT_BLOCK_SOLID_ADHERENCE;
    const { valid: validMuscles, under: underTargetMuscles } = selectUnderTargetMuscles(evidence.muscles);
    const underSet = new Set(underTargetMuscles.map((/** @type {string} */ m) => m.toLowerCase()));
    const analysis = analyzeNextBlockSlots(next, deloadSet, summaryBySlot);
    const volumeResult = applyNextBlockVolume(next, deloadSet, summaryBySlot, {
      lowAdherence, solidAdherence, underSet, compiler, catalog,
    });
    /** @type {any} */
    const checked = validateProgramDefinition(next, custom, catalog);
    if (!checked.ok) return resultInvalid("derived_definition_invalid");
    const plan = buildNextBlockPlan(analysis, volumeResult, {
      slotSummaries, evidence, adherenceRatio, lowAdherence, validMuscles, underTargetMuscles,
    });
    return {
      ok: true,
      value: { programDefinition: checked.value, customExerciseDefinitions: custom, plan },
    };
  }

  function deriveSuccessor(input) {
    let copied;
    try { copied = copyJson(input, "input"); } catch { return resultInvalid("derive_input_invalid"); }
    if (!plainRecord(copied) || !validChange(copied.change)) return unavailable("unsupported_change");
    const catalog = catalogFrom(copied.catalogSnapshot);
    const custom = copied.customExerciseDefinitions;
    const current = validateProgramDefinition(copied.programDefinition, custom, catalog);
    if (!current.ok) return resultInvalid(current.code);
    const definition = current.value;
    const compiler = compilerApi();
    const { change } = copied;
    let derived;
    if (change.kind === "fewer_days") {
      if (change.daysPerWeek < 2 || change.daysPerWeek > 6) return unavailable("days_unsupported");
      const trainingDays = definition.days.filter((day) => day.kind === "training").length;
      if (change.daysPerWeek >= trainingDays) return unavailable("not_fewer_days");
      derived = regenerate(definition, { daysPerWeek: change.daysPerWeek, split: "auto" }, catalog, compiler);
    } else if (change.kind === "shorter_sessions") {
      if (change.sessionMinutes < 15 || change.sessionMinutes > 240) return unavailable("minutes_unsupported");
      const ceilings = compiler.TIME_CEILINGS;
      const ceiling = [...ceilings].reverse().find((value) => value <= change.sessionMinutes);
      if (ceiling === undefined) return unavailable("minutes_unsupported");
      if (definition.request?.goal && ceiling >= definition.request.timeCeilingMinutes) return unavailable("not_shorter_sessions");
      derived = regenerate(definition, { timeCeilingMinutes: ceiling }, catalog, compiler);
    } else if (change.kind === "reduce_volume") {
      derived = reduceVolume(definition);
    } else {
      derived = insertRecoveryWeek(definition);
    }
    if (!derived.ok) return derived;
    const checked = validateProgramDefinition(derived.value, custom, catalog);
    if (!checked.ok) return resultInvalid("derived_definition_invalid");
    return { ok: true, value: { programDefinition: checked.value, customExerciseDefinitions: custom, change,
      ...(derived.carry ? { carry: derived.carry } : {}) } };
  }

  // A caller may supply the derivation (#353: the program engine runs it in a
  // worker); it must return exactly what deriveSuccessor returns.
  async function derivationMatches(change, predecessor, successor, catalog, derive = deriveSuccessor) {
    const derived = await derive({
      change,
      programDefinition: predecessor.programDefinition,
      customExerciseDefinitions: predecessor.customExerciseDefinitions,
      catalogSnapshot: catalog,
    });
    if (!derived.ok) return false;
    return await fingerprintProgramDefinition(derived.value.programDefinition, derived.value.customExerciseDefinitions) ===
      await fingerprintProgramDefinition(successor.programDefinition, successor.customExerciseDefinitions);
  }

  async function createReplacementProposal(input, { deriveSuccessor: derive } = {}) {
    try {
      const copied = copyJson(input, "input");
      const catalog = catalogFrom(copied.catalogSnapshot);
      const change = copied.change;
      delete copied.change;
      if (change !== undefined && !validChange(change)) return resultInvalid("unsupported_change");
      const normalized = canonicalInput(copied, catalog);
      if (!normalized.ok) return resultInvalid(normalized.code || "replacement_input_invalid");
      if (change !== undefined && !await derivationMatches(change, normalized.value.predecessor, normalized.value.successor, catalog, derive)) {
        return resultInvalid("successor_derivation_mismatch");
      }
      const proposal = {
        schemaVersion: SCHEMA_VERSION,
        kind: KIND,
        status: "preview",
        transitionId: normalized.value.transitionId,
        createdAt: normalized.value.createdAt,
        predecessor: {
          programId: normalized.value.predecessor.programId,
          durableRevision: normalized.value.predecessor.durableRevision,
          definitionFingerprint: await fingerprintProgramDefinition(
            normalized.value.predecessor.programDefinition,
            normalized.value.predecessor.customExerciseDefinitions,
          ),
        },
        successor: {
          programId: normalized.value.successor.programId,
          definitionFingerprint: await fingerprintProgramDefinition(
            normalized.value.successor.programDefinition,
            normalized.value.successor.customExerciseDefinitions,
          ),
          programDefinition: normalized.value.successor.programDefinition,
          customExerciseDefinitions: normalized.value.successor.customExerciseDefinitions,
        },
      };
      if (change !== undefined) proposal.change = change;
      proposal.proposalHash = await hashProposal(proposal);
      deepFreeze(proposal);
      replacementCapabilities.add(proposal);
      return { ok: true, proposal };
    } catch (error) {
      return resultInvalid(error?.code || "replacement_input_invalid");
    }
  }

  function proposalShape(proposal) {
    const top = ["schemaVersion", "kind", "status", "transitionId", "createdAt", "predecessor", "successor", "proposalHash",
      ...(Object.hasOwn(proposal || {}, "change") ? ["change"] : [])];
    const predecessor = ["programId", "durableRevision", "definitionFingerprint"];
    const successor = ["programId", "definitionFingerprint", "programDefinition", "customExerciseDefinitions"];
    return ownKeysAre(proposal, top) && ownKeysAre(proposal.predecessor, predecessor) &&
      ownKeysAre(proposal.successor, successor) && proposal.schemaVersion === SCHEMA_VERSION &&
      proposal.kind === KIND && proposal.status === "preview" && validIdentity(proposal.transitionId) &&
      isCanonicalInstant(proposal.createdAt) && validIdentity(proposal.predecessor.programId) &&
      Number.isSafeInteger(proposal.predecessor.durableRevision) && proposal.predecessor.durableRevision >= 0 &&
      validIdentity(proposal.predecessor.definitionFingerprint) && validIdentity(proposal.successor.programId) &&
      proposal.successor.programId !== proposal.predecessor.programId &&
      validIdentity(proposal.successor.definitionFingerprint) && typeof proposal.proposalHash === "string" &&
      /^[0-9a-f]{64}$/.test(proposal.proposalHash) && (!Object.hasOwn(proposal, "change") || validChange(proposal.change));
  }

  async function validateProposal(proposal, current, { deriveSuccessor: derive } = {}) {
    let safeProposal;
    let safeCurrent;
    try {
      safeProposal = copyJson(proposal, "proposal");
      safeCurrent = copyJson(current, "current");
    } catch {
      return resultInvalid("proposal_or_current_invalid");
    }
    if (!proposalShape(safeProposal)) return resultInvalid(safeProposal.kind === KIND
      ? "replacement_proposal_invalid" : "unsupported_transition_kind");
    if (!plainRecord(safeCurrent) || !plainRecord(safeCurrent.predecessor)) return resultInvalid("current_predecessor_invalid");
    const catalog = catalogFrom(safeCurrent.catalogSnapshot);
    if (!validIdentity(safeCurrent.predecessor.programId) ||
        !Number.isSafeInteger(safeCurrent.predecessor.durableRevision) || safeCurrent.predecessor.durableRevision < 0 ||
        !Array.isArray(safeCurrent.predecessor.customExerciseDefinitions)) return resultInvalid("current_predecessor_invalid");
    const currentDefinition = validateProgramDefinition(safeCurrent.predecessor.programDefinition,
      safeCurrent.predecessor.customExerciseDefinitions, catalog);
    if (!currentDefinition.ok) return resultInvalid(currentDefinition.code);
    const successorDefinition = validateProgramDefinition(safeProposal.successor.programDefinition,
      safeProposal.successor.customExerciseDefinitions, catalog);
    if (!successorDefinition.ok) return resultInvalid(successorDefinition.code);
    let expectedHash;
    let predecessorFingerprint;
    let successorFingerprint;
    try {
      expectedHash = await hashProposal(safeProposal);
      predecessorFingerprint = await fingerprintProgramDefinition(
        currentDefinition.value,
        safeCurrent.predecessor.customExerciseDefinitions,
      );
      successorFingerprint = await fingerprintProgramDefinition(
        successorDefinition.value,
        safeProposal.successor.customExerciseDefinitions,
      );
    } catch (error) {
      return resultInvalid(error?.code || "proposal_hash_unavailable");
    }
    if (expectedHash !== safeProposal.proposalHash) return resultInvalid("proposal_hash_mismatch");
    if (safeCurrent.predecessor.programId !== safeProposal.predecessor.programId) return resultStale("predecessor_changed");
    if (safeCurrent.predecessor.durableRevision !== safeProposal.predecessor.durableRevision) return resultStale("predecessor_revision_changed");
    if (predecessorFingerprint !== safeProposal.predecessor.definitionFingerprint) return resultStale("predecessor_definition_changed");
    if (successorFingerprint !== safeProposal.successor.definitionFingerprint) return resultInvalid("successor_definition_mismatch");
    if (Object.hasOwn(safeProposal, "change") && !await derivationMatches(safeProposal.change,
      { programDefinition: currentDefinition.value, customExerciseDefinitions: safeCurrent.predecessor.customExerciseDefinitions },
      safeProposal.successor, catalog, derive)) return resultInvalid("successor_derivation_mismatch");
    deepFreeze(safeProposal);
    replacementCapabilities.add(safeProposal);
    return { ok: true, status: "preview", proposal: safeProposal };
  }

  function commitRecord(proposal, options) {
    if (!proposal || typeof proposal !== "object" || !replacementCapabilities.has(proposal)) {
      throw new TypeError("proposal: expected a canonical validated replacement proposal");
    }
    if (!plainRecord(options) || !isCanonicalInstant(options.confirmedAt) ||
        options.confirmedAt < proposal.createdAt || options.archiveId !== proposal.predecessor.programId) {
      throw new TypeError("options: expected canonical confirmation time and predecessor archive id");
    }
    const record = {
      schemaVersion: SCHEMA_VERSION,
      kind: KIND,
      status: "committed",
      transitionId: proposal.transitionId,
      proposalHash: proposal.proposalHash,
      confirmedAt: options.confirmedAt,
      archiveId: options.archiveId,
      predecessor: {
        programId: proposal.predecessor.programId,
        durableRevision: proposal.predecessor.durableRevision,
        definitionFingerprint: proposal.predecessor.definitionFingerprint,
      },
      successor: {
        programId: proposal.successor.programId,
        definitionFingerprint: proposal.successor.definitionFingerprint,
      },
    };
    deepFreeze(record);
    return record;
  }

  // ---- A received program against the current one (Plan 086 slice 3) -------
  // A trainer's update keeps the slot ids of the program it revises, so slots
  // pair by id. A pair with another movement is a swap; a pair whose
  // prescription, rest, metrics, notes or name differ is a change. The result
  // holds ids and kinds only: the caller names and formats them. Two programs
  // that share no training slot are unrelated: the received one is a new
  // program, not an update.
  function trainingSlotEntries(definition) {
    const entries = [];
    (definition?.days || []).forEach((day, dayIndex) => {
      if (day?.kind !== "training") return;
      (day.slots || []).forEach((slot, slotIndex) => entries.push({ day, dayIndex, slot, slotIndex }));
    });
    return entries;
  }

  // A slot's content over the weeks both programs have. Weeks only one of them has are the block's length, which
  // the update sheet reports on its own, so a length change alone does not mark every slot as changed.
  function slotContent(slot, cycles) {
    const content = copyJson(slot, "slot");
    delete content.order;
    if (Array.isArray(content.prescriptionsByCycle))
      content.prescriptionsByCycle = content.prescriptionsByCycle.filter((entry) => !(entry?.cycleIndex > cycles));
    return laxCanonicalJson(content);
  }

  function diffProgramDefinitions(before, after) {
    if (!plainRecord(before) || !plainRecord(after) || !Array.isArray(before.days) || !Array.isArray(after.days)) {
      return resultInvalid("definition_invalid");
    }
    const old = new Map(trainingSlotEntries(before).map((entry) => [entry.slot.id, entry]));
    const sharedCycles = Math.min(Number(before.cycles) || Infinity, Number(after.cycles) || Infinity);
    const next = trainingSlotEntries(after);
    // An update is related when at least half of the current program's training slots are still in it (a swapped
    // slot keeps its id, so it counts). Below that it is another program, which starts a new block (owner, 2026-11-28).
    const kept = new Set(next.map((entry) => entry.slot.id));
    const sharedSlots = [...old.keys()].filter((id) => kept.has(id)).length;
    const related = old.size > 0 && sharedSlots * 2 >= old.size;
    const changes = [];
    for (const entry of next) {
      const prior = old.get(entry.slot.id);
      const base = { dayId: entry.day.id, slotId: entry.slot.id, exerciseId: entry.slot.exerciseId };
      if (!prior) changes.push({ kind: "added", ...base });
      else if (prior.slot.exerciseId !== entry.slot.exerciseId) changes.push({ kind: "swapped", ...base, previousExerciseId: prior.slot.exerciseId });
      else if (slotContent(prior.slot, sharedCycles) !== slotContent(entry.slot, sharedCycles) || prior.day.id !== entry.day.id) changes.push({ kind: "changed", ...base });
    }
    // A removed slot stays where it was: after the received slots of the day it left.
    for (const entry of old.values()) {
      if (!kept.has(entry.slot.id)) changes.push({ kind: "removed", dayId: entry.day.id, slotId: entry.slot.id, exerciseId: entry.slot.exerciseId });
    }
    const dayOrder = new Map();
    for (const day of [...after.days, ...before.days]) if (day?.kind === "training" && !dayOrder.has(day.id)) dayOrder.set(day.id, dayOrder.size);
    const position = (change) => {
      const inAfter = next.find((entry) => entry.slot.id === change.slotId && change.kind !== "removed");
      return inAfter ? inAfter.slotIndex : Number.MAX_SAFE_INTEGER;
    };
    changes.sort((a, b) => (dayOrder.get(a.dayId) - dayOrder.get(b.dayId)) || (position(a) - position(b)));
    return { ok: true, related, sharedSlots, currentSlots: old.size, changes: deepFreeze(changes) };
  }

  const ADAPTATION_PATTERNS = ["recurring_skip","recurring_pain","recurring_fatigue","stall_hard"];
  const ADAPTATION_CAUSES = {
    recurring_skip:["time","equipment","pain","preference","other"],
    recurring_pain:["pain"], recurring_fatigue:["recovery","time","schedule","other"], stall_hard:["hard_sets"],
  };
  const adaptationWeek = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(`${value}T12:00:00Z`).getUTCDay() === 1 &&
    new Date(`${value}T12:00:00Z`).toISOString().slice(0,10) === value;
  const boundedId = value => typeof value === "string" && value.trim().length > 0 && value.length <= 256;
  const adaptationDays = (a,b) => Math.round((Date.parse(a)-Date.parse(b))/86400000);

  function validateAdaptations(value) {
    try { value = copyJson(value); } catch { return false; }
    if (!Array.isArray(value) || value.length > 512) return false;
    const ids = new Set(), weeks = new Set();
    return value.every(record => {
      const keys = ["id","v","blockId","week","pattern","cause","kind","target","proposedAt","decision","decidedAt"];
      if (!plainRecord(record) || Object.keys(record).some(key => ![...keys,"appliedEdit","evaluation"].includes(key)) ||
          keys.some(key => !Object.hasOwn(record,key)) || record.v !== 1 || !boundedId(record.id) || ids.has(record.id) ||
          !boundedId(record.blockId) || !adaptationWeek(record.week) || !ADAPTATION_PATTERNS.includes(record.pattern) ||
          !(ADAPTATION_CAUSES[record.pattern].includes(record.cause) || record.cause === null && record.decision !== "accepted") ||
          !["swap_exercise","drop_exercise","reduce_sets"].includes(record.kind) ||
          !["accepted","declined","snoozed"].includes(record.decision) ||
          !isCanonicalInstant(record.proposedAt) || !isCanonicalInstant(record.decidedAt) || record.decidedAt < record.proposedAt) return false;
      const weekKey = `${record.blockId}:${record.week}`;
      if (weeks.has(weekKey)) return false;
      ids.add(record.id); weeks.add(weekKey);
      const target = record.target;
      const targetKeys = ["slotId","exerciseId",...(record.kind === "swap_exercise" ? ["replacementId"] : []),
        ...(record.kind === "reduce_sets" ? ["setsDelta"] : [])];
      if (!ownKeysAre(target,targetKeys) || !boundedId(target.slotId) || !boundedId(target.exerciseId) ||
          record.kind === "swap_exercise" && (!boundedId(target.replacementId) || target.replacementId === target.exerciseId) ||
          record.kind === "reduce_sets" && target.setsDelta !== -1 ||
          (record.pattern === "recurring_fatigue") !== (record.kind === "reduce_sets") || record.pattern === "stall_hard") return false;
      if (record.decision === "accepted") {
        if (!ownKeysAre(record.appliedEdit,["expectedToken","intent"]) || record.appliedEdit.intent !== "adaptation_apply") return false;
        const token = record.appliedEdit.expectedToken;
        if (!plainRecord(token) || !Number.isSafeInteger(token.revision) || token.revision < 0 ||
            !boundedId(token.programId) || token.blockId !== record.blockId ||
            Object.keys(token).some(key => !["revision","programId","blockId","fingerprint"].includes(key)) ||
            Object.hasOwn(token,"fingerprint") && (typeof token.fingerprint !== "string" || !token.fingerprint || token.fingerprint.length > 1048576)) return false;
      } else if (Object.hasOwn(record,"appliedEdit") || Object.hasOwn(record,"evaluation")) return false;
      if (Object.hasOwn(record,"evaluation")) {
        const evaluation = record.evaluation;
        if (!ownKeysAre(evaluation,["week","outcome"]) || !adaptationWeek(evaluation.week) ||
            adaptationDays(evaluation.week,record.week) < 7 ||
            !["pattern_stopped","pattern_continued","insufficient"].includes(evaluation.outcome)) return false;
      }
      return true;
    });
  }

  function adaptationEligible(records, pattern, blockId, week) {
    return !(records || []).some(record => record.blockId === blockId &&
      (record.week === week || record.pattern === pattern.pattern && record.target.slotId === pattern.slotId &&
        record.target.exerciseId === pattern.exerciseId && (record.decision === "declined" ||
          record.decision === "accepted" && (!record.evaluation || record.evaluation.outcome === "insufficient") || record.decision === "snoozed" && adaptationDays(week,record.week) < 14)));
  }

  function proposeAdaptation(pattern, document, options = {}) {
    if (!pattern || !ADAPTATION_PATTERNS.includes(pattern.pattern) || pattern.pattern === "stall_hard") return null;
    const nextDocument = copyJson(document), definition = nextDocument.programMeta?.programDefinition;
    const day = definition?.days?.find(day => day.slots.some(slot => slot.id === pattern.slotId && slot.exerciseId === pattern.exerciseId));
    const slot = day?.slots.find(slot => slot.id === pattern.slotId);
    if (!slot) return null;
    const target = {slotId:slot.id,exerciseId:slot.exerciseId};
    const cause = options.cause || (pattern.pattern === "recurring_pain" ? "pain" : null);
    if (cause && !ADAPTATION_CAUSES[pattern.pattern].includes(cause)) return null;
    if (pattern.pattern === "recurring_fatigue") {
      let changed = false;
      for (const accessory of day.slots) {
        if (!(accessory.role.endsWith("Accessory") || accessory.role === "manual" && options.isAccessory?.(accessory))) continue;
        for (const cycle of accessory.prescriptionsByCycle || []) {
          if (cycle.cycleIndex < options.cycleIndex || cycle.sets.length <= 1) continue;
          cycle.sets.pop(); changed = true;
        }
        const row = nextDocument.program.find(row => (row.slotId || row.id) === accessory.id);
        if (row) row.sets = accessory.prescriptionsByCycle.find(cycle => cycle.cycleIndex === options.cycleIndex)?.sets.length || row.sets;
      }
      if (!changed) return null;
      return {kind:"reduce_sets",pattern:pattern.pattern,cause,target:{...target,setsDelta:-1},nextDocument};
    }
    const replacementId = (slot.alternates || []).find(id => id !== slot.exerciseId &&
      (pattern.pattern !== "recurring_pain" || options.isDifferentMovement?.(slot.exerciseId,id)));
    if (replacementId) {
      // The editor owns movement composition and clears incompatible load
      // targets. Its canonical builder supplies the replacement document.
      return {kind:"swap_exercise",pattern:pattern.pattern,cause,target:{...target,replacementId},
        nextDocument:options.replaceExercise ? options.replaceExercise(nextDocument,slot,replacementId) : null};
    }
    if (day.slots.length <= 1) return null;
    day.slots = day.slots.filter(item => item.id !== slot.id);
    day.slots.forEach((item,index) => { item.order = index+1; });
    nextDocument.program = nextDocument.program.filter(row => (row.slotId || row.id) !== slot.id);
    for (const row of nextDocument.program.filter(row => row.day === day.name)) row.order = day.slots.find(slot => slot.id === (row.slotId || row.id))?.order || row.order;
    return {kind:"drop_exercise",pattern:pattern.pattern,cause,target,nextDocument};
  }

  function adaptationFollowupRows(record, log) {
    const end = new Date(Date.parse(`${record.week}T12:00:00.000Z`) + 7 * 86400000).toISOString().slice(0,10);
    const approvedAt = Date.parse(record.decidedAt);
    return (log || []).filter(row => row.blockId === record.blockId && row.date >= record.week && row.date < end &&
      typeof row.created === "string" && row.created.includes("T") && /(?:Z|[+-]\d\d:\d\d)$/.test(row.created) &&
      Number.isFinite(Date.parse(row.created)) && Date.parse(row.created) >= approvedAt);
  }

  function evaluateAdaptation(record, patterns, {week,observed}) {
    const continued = patterns.some(pattern => pattern.pattern === record.pattern && pattern.slotId === record.target.slotId &&
      (pattern.exerciseId === record.target.exerciseId || pattern.exerciseId === record.target.replacementId));
    return {week,outcome:!observed ? "insufficient" : continued ? "pattern_continued" : "pattern_stopped"};
  }

  const api = Object.freeze({
    validateAdaptations,
    adaptationEligible,
    proposeAdaptation,
    evaluateAdaptation,
    adaptationFollowupRows,
    ADAPTATION_CAUSES,
    SCHEMA_VERSION,
    KIND,
    hashProposal,
    fingerprintProgramDefinition,
    planNextBlock,
    deriveSuccessor,
    carryDraftEdits,
    carryEdits,
    carryAlternates,
    createReplacementProposal,
    validateProposal,
    commitRecord,
    diffProgramDefinitions,
  });

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.RepForgeProgramTransition = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
