(function (root) {
  "use strict";

  const globalObj = /** @type {Record<string, any>} */ (root);
  /** @type {GenerationIdentityApi} */
  const { laxCanonicalJson } = globalObj?.RepForgeGenerationIdentity ||
    (typeof require === "function" ? /** @type {GenerationIdentityApi} */ (require("./generation-identity.js")) : null);

  /** @param {unknown} value @returns {value is Record<string, any>} */
  function isPlainObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  /** @param {unknown} [injected] @returns {ProgramCompilerApi} */
  function compilerApi(injected) {
    const compiler = /** @type {ProgramCompilerApi | null} */ (injected || globalObj?.RepForgeProgramCompiler ||
      (typeof require === "function" ? require("./program-compiler.js") : null));
    if (!compiler || typeof compiler.generateProgram !== "function" ||
      typeof compiler.validateProgramDefinition !== "function") {
      throw new TypeError("Canonical program compiler unavailable");
    }
    return compiler;
  }

  /** @param {unknown} injected @returns {RawCatalogSnapshot} */
  function rawCatalogSnapshot(injected) {
    const catalog = injected || null;
    if (!isPlainObject(catalog) || !Array.isArray(catalog.exercises) || !catalog.exercises.length ||
      !isPlainObject(catalog.uuidIndex) || !Object.keys(catalog.uuidIndex).length ||
      typeof catalog.generatedAt !== "string" || !catalog.generatedAt) {
      throw new TypeError("A checked raw catalog snapshot is required");
    }
    return /** @type {RawCatalogSnapshot} */ (catalog);
  }

  /** @param {unknown} value @returns {string} */
  function fingerprint(value) {
    const text = laxCanonicalJson(value);
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return `pe-${(hash >>> 0).toString(16).padStart(8, "0")}`;
  }

  /** @param {ProgramCompilerApi} Compiler */
  function currentVersions(Compiler) {
    return {
      compiler: String(Compiler.GENERATOR_VERSION ?? "manual@1"),
      family: "retired",
      blueprint: String(Compiler.PROGRAM_SCHEMA_VERSION ?? 1),
      catalogue: "raw-uuid@1",
      rules: "source-metrics@1",
      context: "program-definition@1",
      progression: String(Compiler.GENERATOR_VERSION ?? "manual@1"),
      recentConsistency: "retired",
      simpleStart: "retired",
    };
  }

  /** @param {Record<string, any>} answers @param {ProgramCompilerApi} Compiler @param {RawCatalogSnapshot} catalog */
  function buildEmptyProgram(answers, Compiler, catalog) {
    const name = typeof answers?.programName === "string" ? answers.programName.trim() : "";
    const daysPerWeek = answers?.daysPerWeek;
    if (!name || name.length > 80 || !Number.isInteger(daysPerWeek) || daysPerWeek < 2 || daysPerWeek > 6) {
      return { ok: false, code: "build_setup_incomplete", conflicts: [] };
    }
    const cycles = Number.isInteger(answers.cycles) ? answers.cycles : 7;
    if (cycles < 1 || cycles > 12) return { ok: false, code: "build_setup_incomplete", conflicts: [] };
    const days = Array.from({ length: 7 }, (_, index) => ({
      id: `manual-day-${index + 1}`,
      name: `Day ${index + 1}`,
      kind: index < daysPerWeek ? "training" : "rest",
      order: index + 1,
      slots: [],
    }));
    const programDefinition = {
      schemaVersion: 2,
      generatorVersion: "manual@1",
      request: {},
      days,
      cycles,
      deloadCycles: [],
      provenance: { source: "manual", policyVersion: "manual@1" },
    };
    const checked = Compiler.validateProgramDefinition(programDefinition, catalog);
    if (!checked.ok) return { ok: false, code: "build_definition_invalid", conflicts: checked.issues };
    const previewDays = days.slice(0, daysPerWeek).map((day) => ({
      dayId: day.id,
      label: day.name,
      order: day.order,
      exercises: [],
    }));
    const programStructure = {
      schemaVersion: 1,
      days: previewDays.map(({ dayId, label, order }) => ({ dayId, label, order })),
      provenance: { source: "manual" },
    };
    const preview = {
      source: "manual_build",
      frequency: daysPerWeek,
      program: [],
      programDefinition,
      programStructure,
      days: previewDays,
      customExercises: [],
      primaryMuscles: [],
    };
    return {
      ok: true,
      fingerprint: fingerprint({ name, programDefinition }),
      name,
      program: [],
      programDefinition,
      programStructure,
      preview,
    };
  }

  /** @param {unknown} value @returns {string} */
  function foldName(value) {
    return String(value == null ? "" : value).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().trim().replace(/\s+/g, " ");
  }

  /** @param {Record<string, any> | null | undefined} row @returns {string} */
  function exerciseIdentity(row) {
    return row && row.libraryId ? `lib:${row.libraryId}` : `name:${foldName(row && row.name)}`;
  }

  /** @param {unknown} before @param {unknown} after */
  function identityDiff(before, after) {
    /** @param {unknown} value @returns {Record<string, any>[]} */
    const rows = (value) => (isPlainObject(value) && Array.isArray(value.program) ? value.program : Array.isArray(value) ? value : []);
    /** @param {Record<string, any>[]} list */
    const tally = (list) => {
      /** @type {Map<string, number>} */
      const counts = new Map();
      for (const row of list) {
        const key = exerciseIdentity(row);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      return counts;
    };
    const was = tally(rows(before)), now = tally(rows(after));
    let added = 0, removed = 0;
    for (const [key, count] of now) added += Math.max(0, count - (was.get(key) || 0));
    for (const [key, count] of was) removed += Math.max(0, count - (now.get(key) || 0));
    const total = rows(after).length;
    return { added, removed, n: Math.min(total, Math.max(added, removed)), total };
  }

  // ---- Generate answers -> canonical generator request ---------------------
  /** @type {Readonly<Record<string, GenerationGoal>>} */
  const GOALS = Object.freeze({ muscle_growth: "hypertrophy", balanced: "hybrid", strength: "strength" });
  /** @type {Readonly<Record<string, ExperienceLevel>>} */
  const EXPERIENCE = Object.freeze({ first: "beginner", under_6m: "beginner", "6_to_24m": "intermediate", over_24m: "advanced" });
  /** @type {Readonly<Record<string, string>>} */
  const GYM_FLAGS = Object.freeze({
    everything: "*", commercial_gym: "commercialGym", warehouse_gym: "warehouseGym", basic_gym: "localGym",
    full_home: "garageGym", limited_home: "homeGym", other: "localGym",
  });
  /** @type {Readonly<Record<string, readonly string[]>>} */
  const EQUIPMENT_GROUPS = Object.freeze({
    barbell: Object.freeze([
      "19e5c6f170d8801cac93cf6853bd86b8",
      "1a45c6f170d880629cdcc99a2ff615cf",
      "25a5c6f170d880c1a55ac08cf52671ab",
      "25d5c6f170d880eba241c26f8f426024",
      "25a5c6f170d8805b8c95e7e5b4e8a989",
    ]),
    rack: Object.freeze(["19e5c6f170d880119a7ec9fe338f8fea", "2625c6f170d880788ea1cb74ceda4648"]),
    bench: Object.freeze(["1a05c6f170d880d8a7efe4721e964f2d", "19e5c6f170d8802b9d8ed6e425798f6b"]),
    dumbbells: Object.freeze(["25a5c6f170d880589ffdf4f627a75b44", "19e5c6f170d8808593d8ecf408c4f749"]),
    kettlebells: Object.freeze(["19e5c6f170d880e791c3da3a74828f0e", "25a5c6f170d880478d81c880d6ee06a0"]),
    pullup_bar: Object.freeze(["19e5c6f170d88018a872fe18a35ae8aa", "25e5c6f170d8808e8276fa6902887bff"]),
    dip_bars: Object.freeze(["19e5c6f170d88050bdbefcbb91c01f16"]),
    cable: Object.freeze([
      "19e5c6f170d880d28b46e9ccddcfba1a",
      "25a5c6f170d8805cb60bd3ee71311ad1",
      "25c5c6f170d88024ac71dfa51cae3bc0",
      "2b25c6f170d880edbbdadcfb8841bfd1",
      "25d5c6f170d880a286ead7979054a9c0",
    ]),
    smith: Object.freeze(["19e5c6f170d880d29affc687810a9a8a"]),
    ez_bar: Object.freeze(["19e5c6f170d88074bf1af2264ccaf192"]),
    leg_press: Object.freeze(["19e5c6f170d880038662ee8145175f92", "25c5c6f170d880b0a509d9d5c13748d0", "19e5c6f170d880d3914cc4c2631393cd"]),
    bands: Object.freeze([
      "19e5c6f170d880d5bf4ae225c061f55d",
      "25b5c6f170d880619592ca5ba65fc1b3",
      "25a5c6f170d880c2be66d2f10537c1c1",
      "2605c6f170d8804bb8e0ca7c86ed38d9",
    ]),
    suspension: Object.freeze([
      "19f5c6f170d880eea412c7ca7d833844",
      "2605c6f170d880cf825feab5ae68d7a4",
      "27d5c6f170d880138553d4c610c9ddc8",
      "19e5c6f170d880ee9089e447b5f8f9e6",
    ]),
  });
  const PERIODIZATIONS = Object.freeze(["static", "linear", "reverse_linear", "undulating"]);
  const GENERATED_BLOCK_WEEKS = Object.freeze({ min: 4, max: 10, default: 7 });
  /** @type {Readonly<Record<string, string>>} */
  const MUSCLE_IDS = Object.freeze({
    chest: "2545c6f170d8805f823bcfb076a74397", back: "2545c6f170d880da9b28f1e024be796b",
    quads: "2545c6f170d88084b35affb3c3375aa6", hamstrings: "2545c6f170d88002b193de9106604e79",
    glutes: "2545c6f170d8804bb1fbdfc4471debe5", side_delts: "2545c6f170d880088132c5739103e625",
    rear_delts: "2545c6f170d880a9899eec0e496c8cba", front_delts: "2545c6f170d8809a8fa7e24a77c25416",
    biceps: "2545c6f170d880349546e5d8f6df2e2a", triceps: "2545c6f170d88017a44bcd5bc21b8d98",
    calves: "2545c6f170d880bbb34fc724d677176f", lats: "2545c6f170d88060a50ec9b41a066a5d",
    forearms: "2545c6f170d88024b49fcea90e7d1ed9", lower_back: "2545c6f170d880768fc0ec766d080c01",
    abductors: "2545c6f170d8803d89bcf1ee5a11b23b", adductors: "2545c6f170d880a0ad32cd4e83834959",
    neck: "2545c6f170d88021b648feb29a2427c2", upper_traps: "2545c6f170d880af953ace5a631c8cd2",
    abs: "2545c6f170d8806aab76c6830449a3ff", serratus: "27a5c6f170d880c39b2df5e861495666",
    tibs: "27a5c6f170d880a5baa9c716b240d0f6", obliques: "2545c6f170d8809da3f3cd80f2f14a4d",
  });
  const COMPETENCY_KEYS = Object.freeze([
    "pullups10", "pullups5", "pushups15", "inclineBarbell10", "overheadPress10", "bodyweightDips10", "benchPress10",
  ]);
  const TIME_CEILINGS = Object.freeze([20, 40, 60, 90, 120, 150]);

  /** @param {Record<string, any>} answers @param {ProgramCompilerApi} Compiler @param {RawCatalogSnapshot} catalog */
  function splitChoices(answers, Compiler, catalog) {
    const days = answers?.daysPerWeek;
    if (!Number.isInteger(days)) return { choices: [] };
    const mapped = programRequestFromAnswers({ ...answers, splitPreference: "auto" }, catalog);
    if (!mapped.ok) return { choices: [] };
    const canonical = Compiler.canonicalizeRequest(mapped.value, catalog);
    if (!canonical.ok) return { choices: [] };
    const available = Compiler.availableSplits(mapped.value);
    return {
      choices: Object.entries(Compiler.SPLITS)
        .filter(([id, split]) => split.compatibleDays.includes(days) && available.includes(id))
        .map(([id]) => ({ id, default: id === canonical.value.split, frequency: days })),
    };
  }

  /** @param {string | undefined} preference @param {Record<string, any>} request @returns {string | null} */
  function compatibleSplit(preference, request) {
    const Compiler = compilerApi();
    if (preference === undefined || preference === "auto") return "auto";
    const split = Compiler.SPLITS[preference];
    const available = Compiler.availableSplits({ ...request, split: preference });
    return split && split.compatibleDays.includes(request.daysPerWeek) && available.includes(preference) ? preference : null;
  }

  /** @param {unknown} answers @param {RawCatalogSnapshot | null | undefined} catalog @returns {{ ok: true, value: Record<string, any> } | { ok: false, conflicts: Array<{ field: string, code: string }> }} */
  function programRequestFromAnswers(answers, catalog) {
    /** @type {Array<{ field: string, code: string }>} */
    const conflicts = [];
    /** @param {string} code */
    const conflict = (code) => conflicts.push({ field: code.replace(/_(required|unsupported)$/, ""), code });
    const source = isPlainObject(answers) ? answers : {};
    if (!catalog || !isPlainObject(catalog.uuidIndex)) return { ok: false, conflicts: [{ field: "catalog", code: "catalog_unavailable" }] };
    const index = catalog.uuidIndex;
    const goal = GOALS[source.desiredResult];
    if (!goal) conflict("goal_required");
    const experience = EXPERIENCE[source.structuredExperience];
    if (!experience) conflict("experience_required");
    const days = source.daysPerWeek;
    if (!Number.isInteger(days) || days < 2 || days > 6) conflict("days_unsupported");
    const flag = GYM_FLAGS[source.environment?.kind];
    if (!flag) conflict("environment_required");
    if (conflicts.length) return { ok: false, conflicts };
    const minutes = Number.isFinite(source.sessionMinutes) ? source.sessionMinutes : 60;
    const ceiling = [...TIME_CEILINGS].reverse().find((value) => value <= minutes) ?? TIME_CEILINGS[0];
    /** @param {string} type @param {(entry: CatalogUuidEntry) => boolean} predicate */
    const ids = (type, predicate) => Object.keys(index).filter((id) => index[id]?.type === type && predicate(index[id])).sort();
    /** @param {unknown} tokens */
    const muscleIds = (tokens) => (Array.isArray(tokens) ? tokens : []).map((token) =>
      MUSCLE_IDS[token]).filter((id) => Boolean(id) && index[id]?.type === "featureMuscleGroup");
    /** @param {unknown} values */
    const exerciseIds = (values) => (Array.isArray(values) ? values : [])
      .filter((id) => typeof id === "string" && index[id]?.type === "exercise");
    const answersIn = isPlainObject(source.competencyAnswers) ? source.competencyAnswers : {};
    const cycles = source.block?.cycles === undefined ? 7 : source.block.cycles;
    if (!Number.isInteger(cycles) || cycles < GENERATED_BLOCK_WEEKS.min || cycles > GENERATED_BLOCK_WEEKS.max) {
      return { ok: false, conflicts: [{ field: "block", code: "block_cycles_unsupported" }] };
    }
    const block = {
      cycles,
      periodization: PERIODIZATIONS.includes(source.block?.periodization) ? source.block.periodization : "static",
    };
    /** @type {Record<string, any>} */
    const request = {
      goal, experience, daysPerWeek: days, timeCeilingMinutes: ceiling,
      gymProfile: { equipmentIds: gymEquipment(ids("equipment", (entry) => flag === "*" || entry[flag] === 1), source.environment.adjust) },
      competencyAnswers: competencies(answersIn),
      movementConfirmations: confirmations(source.movementConfirmations, catalog),
      emphasisMuscleIds: muscleIds(source.primaryMuscles),
      deprioritizedMuscleIds: muscleIds(source.deEmphasizedMuscles),
      excludedExerciseIds: exerciseIds((source.exerciseConstraints || []).map((/** @type {Record<string, any>} */ item) => item?.exerciseId)),
      excludedMuscleIds: muscleIds(source.ignoredMuscles),
      preferredExerciseIds: exerciseIds(source.mustHaveExercises),
      split: "auto",
      periodization: block.periodization,
      cycles: block.cycles + (source.deload === true ? 1 : 0),
      deloadCycles: source.deload === true ? [source.deloadPosition === "start" ? 1 : block.cycles + 1] : [],
    };
    const resolvedSplit = compatibleSplit(source.splitPreference, request);
    if (resolvedSplit === null) return { ok: false, conflicts: [{ field: "split", code: "split_unsupported" }] };
    request.split = resolvedSplit;
    return { ok: true, value: request };
  }

  /** @param {Record<string, unknown>} answersIn @returns {Record<string, boolean | null>} */
  function competencies(answersIn) {
    /** @type {Record<string, boolean | null>} */
    const out = Object.fromEntries(COMPETENCY_KEYS.map((key) =>
      [key, typeof answersIn[key] === "boolean" ? answersIn[key] : null]));
    if (out.pullups10 === true) out.pullups5 = true;
    return out;
  }

  /** @param {string} kind @param {RawCatalogSnapshot | null | undefined} catalog @returns {string[]} */
  function presetEquipmentGroups(kind, catalog) {
    const flag = GYM_FLAGS[kind];
    const index = catalog && isPlainObject(catalog.uuidIndex) ? catalog.uuidIndex : null;
    if (!flag || !index) return [];
    /** @param {string} id */
    const inPreset = (id) => index[id]?.type === "equipment" && (flag === "*" || index[id][flag] === 1);
    return Object.keys(EQUIPMENT_GROUPS).filter((token) => EQUIPMENT_GROUPS[token].some(inPreset));
  }

  /** @param {string[]} preset @param {{ add?: string[], remove?: string[] } | null | undefined} adjust @returns {string[]} */
  function gymEquipment(preset, adjust) {
    /** @param {unknown} tokens @returns {string[]} */
    const members = (tokens) => (Array.isArray(tokens) ? tokens : [])
      .flatMap((token) => (Object.prototype.hasOwnProperty.call(EQUIPMENT_GROUPS, token) ? [...EQUIPMENT_GROUPS[token]] : []));
    const removed = new Set(members(adjust?.remove));
    return [...new Set([...preset, ...members(adjust?.add)])].filter((id) => !removed.has(id)).sort();
  }

  /** @param {unknown} value @param {RawCatalogSnapshot} catalog @returns {Record<string, string[]>} */
  function confirmations(value, catalog) {
    if (!isPlainObject(value) || !Object.keys(value).length) return {};
    const exercises = new Map((Array.isArray(catalog.exercises) ? catalog.exercises : []).map((exercise) => [exercise.id, exercise]));
    /** @type {Record<string, string[]>} */
    const output = {};
    for (const exerciseId of Object.keys(value).sort()) {
      const exercise = exercises.get(exerciseId);
      const own = new Set(Array.isArray(exercise?.preconditions) ? exercise.preconditions : []);
      const listed = Array.isArray(value[exerciseId]) ? value[exerciseId] : [];
      if (listed.length && listed.every((id) => own.has(id))) output[exerciseId] = [...new Set(listed)].sort();
    }
    return output;
  }

  /** @param {{ generate?: (request: Record<string, any>, options: { signal?: AbortSignal }) => Promise<Record<string, any>>, request?: Record<string, any>, result?: Record<string, any>, signal?: AbortSignal }} [args] */
  async function verifyConfirmationOffers({ generate, request, result, signal } = {}) {
    if (!generate || !request || !result?.ok || !Array.isArray(result.confirmationOffers)) return [];
    const before = /** @type {Array<{ id: string, exerciseId: string, dayIndex: number, slotIndex: number }>} */ (
      result.value.days.flatMap((/** @type {Record<string, any>} */ day, /** @type {number} */ dayIndex) =>
        day.slots.map((/** @type {Record<string, any>} */ slot, /** @type {number} */ slotIndex) =>
          ({ id: slot.id, exerciseId: slot.exerciseId, dayIndex, slotIndex })))
    );
    const verified = await Promise.all(result.confirmationOffers.map(async (/** @type {Record<string, any>} */ offer) => {
      const confirmed = await generate({
        ...request,
        movementConfirmations: { ...(request.movementConfirmations || {}), [offer.offeredExerciseId]: [...offer.prerequisiteIds] },
      }, { signal });
      if (!confirmed?.ok) return null;
      const target = before.find((slot) => slot.id === offer.slotId);
      /** @param {{ dayIndex: number, slotIndex: number }} slot */
      const after = (slot) => confirmed.value.days[slot.dayIndex]?.slots[slot.slotIndex]?.exerciseId;
      if (!target || after(target) !== offer.offeredExerciseId) return null;
      const alsoChangedSlotIds = before.filter((slot) => slot.id !== offer.slotId && after(slot) !== slot.exerciseId)
        .map((slot) => slot.id);
      return { ...offer, prerequisiteIds: [...offer.prerequisiteIds], alsoChangedSlotIds };
    }));
    return verified.filter(Boolean);
  }

  /** @param {{ Compiler?: ProgramCompilerApi, catalog?: RawCatalogSnapshot }} [options] */
  function createProductionServices(options) {
    const opts = isPlainObject(options) ? options : {};
    const Compiler = compilerApi(opts.Compiler);
    const catalog = rawCatalogSnapshot(opts.catalog);
    const versions = currentVersions(Compiler);
    return Object.freeze({
      version: versions.compiler,
      currentVersions: () => ({ ...versions }),
      generateProgram: (/** @type {{ request?: unknown }} */ { request } = {}) => Compiler.generateProgram(request, catalog),
      buildEmptyProgram: (/** @type {Record<string, any>} */ answers) => buildEmptyProgram(answers, Compiler, catalog),
      splitChoices: (/** @type {Record<string, any>} */ answers) => splitChoices(answers, Compiler, catalog),
      fingerprint,
      identityDiff,
    });
  }

  const api = Object.freeze({
    createProductionServices,
    programRequestFromAnswers,
    EQUIPMENT_GROUPS,
    presetEquipmentGroups,
    verifyConfirmationOffers,
    currentVersions: (/** @type {unknown} */ Compiler) => currentVersions(compilerApi(Compiler)),
    fingerprint,
    identityDiff,
    buildEmptyProgram: (/** @type {Record<string, any>} */ answers, /** @type {unknown} */ options) => {
      const opts = isPlainObject(options) ? options : {};
      return buildEmptyProgram(answers, compilerApi(opts.Compiler), rawCatalogSnapshot(opts.catalog));
    },
  });

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalObj.RepForgeProgramEntryAdapter = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
