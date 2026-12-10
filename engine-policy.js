/* Complete per-call experimental policies for the recovered 073.5 generator.
   Zero set overrides retain allocation; null rest retains recovered rest. */
(function (root) {
  "use strict";
  /** @type {readonly RepClass[]} */
  const REP_CLASSES = ["first_push_lower", "first_pull", "secondary_push_lower", "secondary_pull", "assistance"];
  /** @type {readonly GenerationGoal[]} */
  const GOALS = Object.freeze(["hypertrophy", "strength", "hybrid"]);
  /** @type {Record<string, number[]>} */
  const TABLES = {
    secondaryStrengthPush: [5, 6, 7, 7, 8, 9, 10],
    low: [3, 4, 5, 5, 6, 7, 8], mid: [6, 8, 8, 9, 10, 11, 12],
    high: [8, 10, 10, 11, 13, 13, 15], accessory: [10, 13, 13, 15, 17, 18, 20],
  };
  /** @type {Record<GenerationGoal, number[]>} */
  const staticCenters = {
    hypertrophy: [8, 10, 10, 12, 15], strength: [5, 8, 8, 10, 10], hybrid: [5, 8, 10, 12, 15],
  };
  /** @type {Record<GenerationGoal, string[]>} */
  const tableKeys = {
    hypertrophy: ["mid", "high", "high", "high", "accessory"],
    strength: ["low", "mid", "secondaryStrengthPush", "high", "high"],
    hybrid: ["low", "mid", "high", "high", "accessory"],
  };
  /** @template T @param {T} value @returns {T} */
  const freeze = (value) => {
    if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  /** @template T @param {T} value @returns {T} */
  const clone = (value) => JSON.parse(JSON.stringify(value));
  /** @type {EnginePolicy} */
  const defaults = freeze({
    kind: "taurifer-engine-policy", schemaVersion: 1,
    volume: { setsByType: { primary: 0, secondary: 0, accessory: 0 }, beginnerSetReduction: 0 },
    allocation: {
      budgetMinutesByCeiling: { 20: 18, 40: 30, 60: 50, 90: 75, 120: 105, 150: 125 },
      compoundFraction: { strength: 0.6, other: 0.5 },
    },
    prescription: {
      staticRepCenters: /** @type {Record<GenerationGoal, Record<RepClass, number>>} */ (
        Object.fromEntries(GOALS.map((goal) => [goal, Object.fromEntries(REP_CLASSES.map((key, i) => [key, staticCenters[goal][i]]))]))
      ),
      periodizedRepCenters: /** @type {Record<GenerationGoal, Record<RepClass, number[]>>} */ (
        Object.fromEntries(GOALS.map((goal) => [goal, Object.fromEntries(REP_CLASSES.map((key, i) => [key, [...TABLES[tableKeys[goal][i]]]]))]))
      ),
      baseRirByClass: { first_push_lower: 2, first_pull: 1, secondary_push_lower: 2, secondary_pull: 1, assistance: 0 },
      rirAdjustmentsBySetCount: { 1: [0], 2: [0, -1], 3: [1, 0, -1], 4: [1, 0, 0, -1], 5: [1, 0, 0, -1, -1], 6: [1, 1, 0, 0, -1, -1] },
      beginnerRirBonus: 0, restSeconds: { compound: null, accessory: null },
    },
    periodization: { indices: { linear: [6, 6, 4, 3, 2, 0, 0], reverse_linear: [0, 0, 2, 3, 4, 6, 6], undulating: [6, 3, 0, 6, 2, 4, 0] } },
    deload: { setRetention: 0.8, repRetention: 0.8, rirBonus: 3 },
    timeModel: {
      perExerciseOverheadSeconds: 120, isolationFixedSeconds: 90, compoundFixedSeconds: 180,
      secondsPerSet: 30, coreRestSeconds: 60, isolationRestSeconds: 90, upperRestSeconds: 120, lowerRestSeconds: 180,
    },
  });
  /** @type {EnginePolicyField[]} */
  const fields = [];
  /** @param {string} path @param {unknown} value @returns {EnginePolicyFieldRule} */
  function rule(path, value) {
    if (path.startsWith("volume.setsByType.")) return { min: 0, max: 6, integer: true, unit: "sets", dependency: "0 preserves recovered allocation; override applies before distribution." };
    if (path === "volume.beginnerSetReduction") return { min: 0, max: 2, integer: true, unit: "sets", dependency: "Subtract after allocation/override, retaining at least one set." };
    if (path.startsWith("allocation.budget")) return { min: 1, max: 180, integer: true, unit: "minutes", dependency: "Allocation budget, not a final duration ceiling." };
    if (path.startsWith("allocation.compoundFraction")) return { min: 0.1, max: 0.9, integer: false, unit: "fraction" };
    if (path.includes("RepCenters")) return { min: 3, max: 29, integer: true, unit: "reps", dependency: "Normal rep range is center minus/plus one; deload scales each bound." };
    if (path.startsWith("periodization.indices.")) return { min: 0, max: 6, integer: true, unit: "table index" };
    if (path.includes("rirAdjustments")) return { min: -6, max: 6, integer: true, unit: "RIR", dependency: "Added to role base; zero floor, then beginner and deload bonuses. Final RIR must not exceed 6." };
    if (path.includes("Rir") || path.endsWith("rirBonus")) return { min: 0, max: 6, integer: true, unit: "RIR", dependency: "All base + adjustment + beginner/deload combinations must fit RIR 0–6." };
    if (path.startsWith("deload.")) return { min: 0.1, max: 1, integer: false, unit: "fraction", dependency: "Floor retained count, minimum one; round rep bounds after multiplying." };
    return { min: 0, max: 900, integer: true, nullable: value === null, unit: "seconds", dependency: value === null ? "Null preserves recovered rest and its regional duration fallback." : "Recovered per-template duration model; includes explicit between-set rest." };
  }
  /** @param {unknown} value @param {string} [path] */
  function describe(value, path = "") {
    if (value && typeof value === "object") {
      Object.entries(value).forEach(([key, child]) => describe(child, path ? `${path}.${key}` : key));
    } else if (path !== "kind" && path !== "schemaVersion") {
      const leaf = path.split(".").at(-1) || path;
      fields.push({ path, label: leaf.replace(/([a-z])([A-Z])/g, "$1 $2"), default: /** @type {number | null} */ (value), ...rule(path, value) });
    }
  }
  describe(defaults);
  /** @type {EnginePolicyMetadata} */
  const metadata = freeze({ kind: "taurifer-engine-policy-metadata", schemaVersion: 1, engineVersion: "073.5", repClasses: REP_CLASSES, fields });
  const fieldMap = new Map(fields.map((field) => [field.path, field]));
  /** @param {unknown} value @returns {value is Record<string, unknown>} */
  const plain = (value) => !!value && typeof value === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(value));

  /** @param {unknown} [input] @returns {EnginePolicyResult} */
  function normalizeEnginePolicy(input) {
    if (input === undefined) return { ok: true, value: cloneFrozenDefault(), isDefault: true };
    /** @type {EnginePolicyIssue[]} */
    const issues = [];
    /** @param {string} path @param {string} code @param {string} message */
    const issue = (path, code, message) => issues.push({ path, code, message });
    /** @param {unknown} value @param {unknown} expected @param {string} path @returns {any} */
    function visit(value, expected, path) {
      if (expected && typeof expected === "object") {
        const array = Array.isArray(expected);
        if (array ? !Array.isArray(value) : !plain(value) || Array.isArray(value)) {
          issue(path, "invalid_type", array ? "Expected a dense array." : "Expected a plain data object.");
          return;
        }
        const source = /** @type {Record<string, unknown>} */ (value);
        const expectedObj = /** @type {Record<string, unknown>} */ (expected);
        const allowed = new Set(Reflect.ownKeys(expectedObj).filter((key) => key !== "length"));
        for (const key of Reflect.ownKeys(source)) {
          if (array && key === "length") continue;
          const descriptor = Object.getOwnPropertyDescriptor(source, key);
          if (typeof key !== "string" || ["__proto__", "constructor", "prototype"].includes(key) || !allowed.has(key)) {
            issue(path ? `${path}.${String(key)}` : String(key), "unknown_field", "Unsupported policy field.");
          } else if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
            issue(`${path}.${String(key)}`, "invalid_data", "Expected enumerable data properties, without accessors.");
          }
        }
        if (array && /** @type {unknown[]} */ (value).length !== expected.length) {
          issue(path, "invalid_length", `Expected exactly ${expected.length} entries.`);
        }
        /** @type {Record<string, unknown>} */
        const output = array ? /** @type {any} */ ([]) : {};
        for (const key of allowed) {
          const strKey = String(key);
          const next = path ? `${path}.${strKey}` : strKey;
          const descriptor = Object.getOwnPropertyDescriptor(source, key);
          if (!descriptor) { issue(next, "missing_field", "A complete policy snapshot is required."); continue; }
          if (!("value" in descriptor)) continue;
          output[strKey] = visit(descriptor.value, expectedObj[strKey], next);
        }
        return output;
      }
      if (path === "kind" || path === "schemaVersion") {
        if (value !== expected) issue(path, "unsupported_policy", `Expected ${expected}.`);
        return value;
      }
      const field = fieldMap.get(path);
      if (!field) { issue(path, "unknown_field", "Unsupported policy field."); return value; }
      if (value === null && field.nullable) return null;
      if (typeof value !== "number" || !Number.isFinite(value) || (field.integer && !Number.isInteger(value))
        || value < field.min || value > field.max) {
        issue(path, "invalid_number", `Expected ${field.integer ? "an integer" : "a number"} from ${field.min} to ${field.max}${field.nullable ? ", or null" : ""}.`);
      }
      return Object.is(value, -0) ? 0 : value;
    }
    /** @type {EnginePolicy | undefined} */
    let value;
    try { value = visit(input, defaults, ""); }
    catch { issue("", "invalid_data", "Expected a plain policy data snapshot."); }
    if (!issues.length && value) {
      for (const repClass of REP_CLASSES) {
        const base = value.prescription.baseRirByClass[repClass];
        const bonus = value.prescription.beginnerRirBonus + value.deload.rirBonus;
        if (Object.values(value.prescription.rirAdjustmentsBySetCount).some((adjustments) => adjustments.some((delta) => Math.max(0, base + delta) + bonus > 6))) {
          issue(`prescription.baseRirByClass.${repClass}`, "rir_overflow", "Base RIR plus set adjustment, beginnerRirBonus and deload.rirBonus must not exceed 6; lower one of these fields.");
        }
      }
    }
    return issues.length || !value
      ? { ok: false, issues }
      : { ok: true, value: freeze(value), isDefault: JSON.stringify(value) === JSON.stringify(defaults) };
  }
  /** @returns {EnginePolicy} */
  function cloneFrozenDefault() { return freeze(clone(defaults)); }
  /* Plan 076 OD-2: the rep-pattern tables describe seven regular weeks. A block
     of N regular weeks samples linear and reverse linear along that curve, so
     seven weeks read the table unchanged and its first and last steps always
     hold; undulating is a sequence, so it repeats. Returns a table position. */
  /** @param {string} pattern @param {number} week @param {number} regularWeeks @returns {number} */
  function periodizationPosition(pattern, week, regularWeeks) {
    if (!Number.isInteger(week) || !Number.isInteger(regularWeeks) || regularWeeks < 1 || week < 1 || week > regularWeeks) {
      throw new RangeError("periodizationPosition needs 1 <= week <= regularWeeks");
    }
    if (pattern === "undulating") return (week - 1) % 7;
    return regularWeeks === 1 ? 0 : Math.round((week - 1) * 6 / (regularWeeks - 1));
  }
  /** @type {EnginePolicyApi} */
  const api = Object.freeze({
    normalizeEnginePolicy,
    getDefaultEnginePolicy: cloneFrozenDefault,
    getEnginePolicyMetadata: () => metadata,
    periodizationPosition,
    GOALS,
  });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  /** @type {Record<string, any>} */ (root).RepForgeEnginePolicy = api;
})(typeof window !== "undefined" ? window : globalThis);
