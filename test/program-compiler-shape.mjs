// Plan 088 C3: the shape of a compiled program, the result `RepForgeProgramCompiler.generateProgram` hands to entry,
// review, activation and storage, and of the prescriptions `prescriptionsForCycle` hands to the progression engine.
// Executed by test/program-compiler-plan067.mjs, which also routes its own generateProgram and prescriptionsForCycle
// calls through `withCompilerContract`.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { corpusCases } from "./fixtures/program-compiler-corpus-cases.mjs";
import { acceptedMutations, arrayOf, assertShape, literal, object, oneOf, record, unseenPaths } from "./lib/shape.mjs";

const require = createRequire(import.meta.url);
const Compiler = require("../program-compiler.js");
const Engine = require("../progression-engine.js");
const Adapter = require("../program-entry-adapter.js");
const Catalog = require("../assets/exercise-catalog.json");
require("../generation-identity.js").prepareCatalog(Catalog);

const GENERATED_ROLES = ["hypertrophyPrimaryCompound", "hypertrophySecondaryCompound", "hypertrophyAccessory",
  "strengthPrimaryCompound", "strengthSecondaryCompound", "strengthAccessory"];
const repRange = object({ min: "integer", max: "integer" });
const metricDefinition = object({ id: "text", sourceName: "text", semantic: "text", unit: "text" });
const loadingModel = object({ bodyweightCoefficient: oneOf("number", "null"), assistanceDirection: literal("subtract") });
const setProvenance = object({
  source: literal("recovered_static_rules", "recovered_periodized_rules", "experimental_policy"),
  policyVersion: "text", periodization: "text", deload: "boolean", approximation: "boolean",
});
const setFields = {
  id: "text", cycleIndex: "integer", setIndex: "integer", metricType: literal("source_metrics@1"),
  // The generator writes only rep ranges; load targets come from the editor and manual producers.
  targets: object({}, { reps: repRange, repsPerSide: repRange }),
  rir: oneOf("integer", "null"),
  restSeconds: oneOf("integer", "null"),
  status: literal("ready", "manual"),
  provenance: setProvenance,
};
const slot = object({
  id: "text", purposeId: "text", exerciseId: "text", sourceExerciseIds: arrayOf("text", { min: 1 }),
  role: literal(...GENERATED_ROLES), musclePurposeIds: arrayOf("text"), movementPatternIds: arrayOf("text"),
  exerciseTypeId: "text", metricIds: arrayOf("text", { min: 1 }), metricDefinitions: arrayOf(metricDefinition, { min: 1 }),
  metricOrigin: literal("source_catalog"), lateralityIds: arrayOf("text"), executionMode: oneOf(literal("bilateral", "unilateral"), "null"),
  loadingModel, order: "integer",
  prescriptionsByCycle: arrayOf(object({ cycleIndex: "integer", sets: arrayOf(object(setFields), { min: 1 }) }), { min: 1 }),
});
const program = object({
  schemaVersion: literal(Compiler.PROGRAM_SCHEMA_VERSION),
  generatorVersion: literal(Compiler.GENERATOR_VERSION),
  // The canonical request echoes the caller's answers; its own contract is canonicalizeRequest's.
  request: object({ goal: "text", experience: "text", daysPerWeek: "integer" }, {}, { open: true }),
  days: arrayOf(oneOf(
    object({ id: "text", name: "text", kind: literal("training"), order: "integer", slots: arrayOf(slot, { min: 1 }) }),
    object({ id: "text", name: "text", kind: literal("rest"), order: "integer", slots: arrayOf("any", { max: 0 }) }),
  ), { min: 1 }),
  cycles: "integer",
  deloadCycles: arrayOf("integer"),
  provenance: object({
    source: literal("recovered_generation_rules", "experimental_policy"),
    policyVersion: "text", goal: "text", split: "text", selection: "text", approximations: arrayOf("any"),
    generationBudgetMinutes: "integer",
    // Keyed by day id (program-review.js and studio rewrite it keyed by day name; recorded in Plan 088 section 7).
    estimatedSessionSeconds: record("integer"),
    focusNotApplied: arrayOf("any"),
  }),
});

export const GeneratedShape = oneOf(
  object({
    ok: literal(true), value: program, conflicts: arrayOf("any", { max: 0 }),
    explanations: arrayOf(object({ code: literal("recovered_initial_rules", "experimental_engine_policy"), generationBudgetMinutes: "integer" }), { min: 1 }),
    confirmationOffers: arrayOf(object({ dayId: "text", slotId: "text", currentExerciseId: "text", offeredExerciseId: "text", prerequisiteIds: arrayOf("text", { min: 1 }) })),
  }, { diagnostics: "any" }),
  object({
    ok: literal(false), value: "null", explanations: arrayOf("any", { max: 0 }),
    // Request validation names the field and a sentence; the search refusals carry only a code.
    conflicts: arrayOf(oneOf(object({ field: "text", code: "text", message: "text" }), object({ code: "text" })), { min: 1 }),
  }),
);

/** One entry of prescriptionsForCycle on a generated program: the set, plus its slot's and day's fields. */
export const PrescriptionShape = object({
  ...setFields,
  metricIds: arrayOf("text", { min: 1 }), metricDefinitions: arrayOf(metricDefinition, { min: 1 }),
  slotId: "text", purposeId: "text", exerciseId: "text", role: literal(...GENERATED_ROLES), loadingModel,
  dayId: "text", dayName: "text",
});

export const generatedSeen = new Set();
export const prescriptionSeen = new Set();

/** The compiler with its two cross-boundary producers checked. `generated` tracks programs this wrapper produced,
 *  so prescriptions from hand-written definitions (the owner's editor and manual fixtures) are not held to the
 *  generator's narrower shape. */
export function withCompilerContract(compiler) {
  const generated = new WeakSet();
  return Object.freeze({
    ...compiler,
    generateProgram(...args) {
      const result = compiler.generateProgram(...args);
      assertShape(result, GeneratedShape, { seen: generatedSeen });
      if (result.ok) generated.add(result.value);
      return result;
    },
    prescriptionsForCycle(definition, cycle) {
      const results = compiler.prescriptionsForCycle(definition, cycle);
      assert.ok(Array.isArray(results), "prescriptionsForCycle returns an array");
      if (generated.has(definition)) results.forEach((entry) => assertShape(entry, PrescriptionShape, { seen: prescriptionSeen }));
      return results;
    },
  });
}

// The shared corpus requests, a deterministic sixth of the plain grid plus every variant (55 of 180, with the six
// refusals), and the two request-validation refusals.
const checked = withCompilerContract(Compiler);
const cases = corpusCases({ Adapter, Catalog }).filter((_, index, all) => index % 6 === 0 || index >= all.length - 30);
const results = cases.map(({ request }) => checked.generateProgram(request, Catalog));
results.push(checked.generateProgram({}, Catalog), checked.generateProgram(null, Catalog));
const programs = results.filter((result) => result.ok).map((result) => result.value);
assert.ok(programs.length > 0 && programs.length < results.length, "the sample holds both programs and refusals");

// The compiler-to-engine boundary: every compiled prescription is one the engine accepts as a prescription. With no
// loading context a ready set is configuration_required, a set without a rep target is manual; never invalid.
let prescriptions = 0;
for (const value of programs) {
  for (let cycle = 1; cycle <= value.cycles; cycle += 1) {
    const entries = checked.prescriptionsForCycle(value, cycle);
    prescriptions += entries.length;
    for (const [index, result] of Engine.recommendSets(entries, [], [], {}).entries()) {
      assert.notEqual(result.status, "invalid", `${entries[index].id}: the engine refuses a compiled prescription: ${result.reasonCodes}`);
      assert.equal(result.status, entries[index].status === "ready" ? "configuration_required" : "manual", entries[index].id);
    }
  }
}
assert.deepEqual(checked.prescriptionsForCycle(programs[0], 0), [], "a cycle outside the program has no prescriptions");

assert.deepEqual(unseenPaths(GeneratedShape, generatedSeen).filter((entry) => entry !== "$.diagnostics"), [],
  "the corpus sample produces every declared generated-program field (diagnostics is an opt-in debugging output)");
assert.deepEqual(unseenPaths(PrescriptionShape, prescriptionSeen), [], "the corpus sample produces every declared prescription field");

// Negative control.
const success = results.find((result) => result.ok);
assert.deepEqual(acceptedMutations(success, GeneratedShape, [
  ["missing provenance", (value) => { delete value.value.provenance; }],
  ["slot with an equipmentId", (value) => { value.value.days.find((day) => day.kind === "training").slots[0].equipmentId = "rack"; }],
  ["set status outside the generator's", (value) => { value.value.days.find((day) => day.kind === "training").slots[0].prescriptionsByCycle[0].sets[0].status = "configuration_required"; }],
  ["load target on a generated set", (value) => { value.value.days.find((day) => day.kind === "training").slots[0].prescriptionsByCycle[0].sets[0].targets.loadKg = 60; }],
  ["rest day with slots", (value) => { const rest = value.value.days.find((day) => day.kind === "rest"); if (rest) rest.slots.push({}); else value.value.days[0].kind = "rest"; }],
  ["refusal fields on a success", (value) => { value.value = null; }],
  ["top-level seed", (value) => { value.value.seed = "1"; }],
]), [], "every generated-program mutation fails the contract");
const entry = checked.prescriptionsForCycle(success.value, 1)[0];
assert.deepEqual(acceptedMutations(entry, PrescriptionShape, [
  ["missing slotId", (value) => { delete value.slotId; }],
  ["missing metricDefinitions", (value) => { delete value.metricDefinitions; }],
  ["metricType renamed", (value) => { value.metricType = "source_metrics@2"; }],
  ["rir as text", (value) => { value.rir = "2"; }],
]), [], "every prescription mutation fails the contract");

console.log(`compiled program shape: ${results.length} generations (${programs.length} programs), ${prescriptions} prescriptions accepted by the engine, negative controls rejected`);
