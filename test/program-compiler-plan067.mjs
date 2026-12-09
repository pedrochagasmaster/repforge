#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
// Plan 088 C3: the corpus shape contract, and every generation below checked against it.
import { withCompilerContract } from "./program-compiler-shape.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const Compiler = withCompilerContract(require(path.join(root, "program-compiler.js")));
const Metrics = require(path.join(root, "exercise-metrics.js"));
const raw = JSON.parse(fs.readFileSync(path.join(root, "plans/067/data/app_file.json"), "utf8"));
require(path.join(root, "generation-identity.js")).prepareCatalog(raw);
const gym = JSON.parse(fs.readFileSync(path.join(root, "plans/067/data/gym.json"), "utf8"));

// These pure proofs cover combinatorial boundaries that a browser flow cannot
// enumerate reliably: all-or-nothing slot feasibility, canonical tie resolution,
// multi-set/cycle dose construction, raw equipment-group closure, and unknown
// prerequisite refusal. The production browser journey separately proves the
// Generate → review → activation path.

const movementConfirmations = Object.fromEntries(raw.exercises.map(exercise =>
  [exercise.id, [...exercise.preconditions]]));

function request(overrides = {}) {
  return {
    goal: "hypertrophy",
    experience: "intermediate",
    daysPerWeek: 4,
    timeCeilingMinutes: 90,
    gymProfile: { equipmentIds: gym.equipment.map((entry) => entry.equipmentId) },
    competencyAnswers: {
      pullups10: true, pullups5: true, pushups15: true, inclineBarbell10: true,
      overheadPress10: true, bodyweightDips10: true, benchPress10: true,
    },
    movementConfirmations,
    emphasisMuscleIds: [],
    deprioritizedMuscleIds: [],
    excludedExerciseIds: [],
    excludedMuscleIds: [],
    preferredExerciseIds: [],
    split: "auto",
    periodization: "static",
    cycles: 7,
    deloadCycles: [],
    ...overrides,
  };
}

// Pin the full serialized results (including conflicts) for the generation
// fixtures below. Sorted-key hashing would miss changes to property order.
const generatedBytes = createHash("sha256");
function generateProgram(input, catalog) {
  const result = Compiler.generateProgram(input, catalog);
  generatedBytes.update(JSON.stringify(result) + "\n");
  return result;
}

const standard = generateProgram(request(), raw);
assert.equal(standard.ok, true, `standard four-day plan should compile: ${JSON.stringify(standard.conflicts)}`);
assert.deepEqual(standard.conflicts, []);
assert.equal(standard.value.schemaVersion, 2);
assert.equal(standard.value.generatorVersion, Compiler.GENERATOR_VERSION);
assert.equal(standard.value.seed, undefined);
assert.equal(standard.value.cycles, 7);
assert.deepEqual(standard.value.days.filter((day) => day.kind === "training").map((day) => day.name), [
  "Upper A", "Lower A", "Upper B", "Lower B",
]);
assert.equal(standard.value.request.split, "upper_lower_upper_lower");
assert.equal(standard.value.provenance.source, "recovered_generation_rules");
assert.equal(standard.value.provenance.generationBudgetMinutes, 75);

for (const slot of standard.value.days.flatMap((day) => day.slots)) {
  assert.ok(slot.id && slot.purposeId && slot.exerciseId, "slots retain stable job and selected exercise identities");
  assert.ok(slot.sourceExerciseIds.includes(slot.exerciseId));
  assert.ok(Array.isArray(slot.metricIds) && slot.metricIds.length > 0, "prescriptions retain the source metric UUID composition");
  assert.equal(slot.prescriptionsByCycle.length, 7);
  for (const cycle of slot.prescriptionsByCycle) {
    assert.equal(cycle.sets.length, slot.prescriptionsByCycle[0].sets.length, "static cycles preserve set dose");
    for (const set of cycle.sets) {
      // Schema v2: a set derives its metric identity from its slot rather than
      // storing it again; prescriptionsForCycle is the one place that
      // materializes it back for engine/app consumers.
      assert.equal(set.metricIds, undefined, "a generated set stores no metric composition of its own");
      assert.equal(set.metricDefinitions, undefined, "a generated set stores no metric definitions of its own");
      const repDefinition = slot.metricDefinitions.find((entry) => entry.semantic === "reps" || entry.semantic === "repsPerSide");
      assert.deepEqual(Object.keys(set.targets), repDefinition ? [repDefinition.semantic] : [], "generation only targets declared source reps, without inventing load");
      if (repDefinition) {
        assert.ok(set.targets[repDefinition.semantic].min >= 1 && set.targets[repDefinition.semantic].max <= 30);
        assert.ok(set.rir >= 0 && set.rir <= 6);
      } else assert.equal(set.rir, null);
      assert.equal(set.actual, undefined, "prescriptions do not contain performed values");
    }
  }
}

const compact = generateProgram(request({ timeCeilingMinutes: 40 }), raw);
assert.equal(compact.ok, true, `compact four-day plan should compile: ${JSON.stringify(compact.conflicts)}`);
assert.equal(compact.value.provenance.source, "recovered_generation_rules");
assert.equal(compact.value.provenance.generationBudgetMinutes, 30);
assert.equal(Compiler.validateProgramDefinition(compact.value, raw).ok, true);

const replay = generateProgram(request(), raw);
assert.deepEqual(replay, standard, "the canonical request replays selection, IDs and provenance");
const impossible = generateProgram(request({ gymProfile: { equipmentIds: [] } }), raw);
assert.equal(impossible.ok, false, "missing mandatory equipment must not produce a partial program");
assert.equal(impossible.value, null);
assert.ok(impossible.conflicts.some((conflict) => conflict.code === "insufficient_candidates"));

const incompatibleSplit = generateProgram(request({ split: "push_pull_legs" }), raw);
assert.equal(incompatibleSplit.ok, false, "a three-day split cannot be silently used at four days");
assert.ok(incompatibleSplit.conflicts.some((conflict) => conflict.code === "split_frequency_mismatch"));

const soleUnilateral = raw.exercises.find((exercise) => exercise.name === "Single arm machine rear delt fly");
assert.ok(soleUnilateral, "the source fixture includes a sole-unilateral exercise");
assert.deepEqual(soleUnilateral.laterality.map((id) => raw.uuidIndex[id].name), ["Unilateral"]);
const contradictoryMode = generateProgram(request({
  executionContexts: { [soleUnilateral.id]: "bilateral" },
}), raw);
assert.equal(contradictoryMode.ok, false, "an explicit bilateral override cannot contradict a sole-unilateral source record");
assert.ok(contradictoryMode.conflicts.some((conflict) => conflict.code === "conflicting_execution_context"));

const inclineBarbell = raw.exercises.find((exercise) => exercise.name === "45° incline barbell press");
const inclineResistance = raw.uuidIndex[inclineBarbell.resistanceEquipmentGroupIds[0]];
const pluralWeightPlatesId = "25a5c6f170d880c1a55ac08cf52671ab";
const singleWeightPlateId = "1a45c6f170d880629cdcc99a2ff615cf";
assert.ok(inclineResistance.equipment.includes(pluralWeightPlatesId));
const isolatedPurpose = structuredClone(standard.value);
const isolatedSlot = isolatedPurpose.days[0].slots[0];
for (const day of isolatedPurpose.days) day.slots = [];
isolatedPurpose.days[0].slots.push(isolatedSlot);
const singularOnlyEquipment = [
  "19e5c6f170d8801cac93cf6853bd86b8", // Barbell
  singleWeightPlateId, // Weight plate; does not imply Weight plates
  "25b5c6f170d8805db24ce3ad378a4739", // Incline bench press station
];
const groupedCandidates = Compiler.findSubstitutions(isolatedPurpose, isolatedSlot.id, {
  gymProfile: { equipmentIds: singularOnlyEquipment },
  competencyAnswers: { inclineBarbell10: true },
  movementConfirmations: { [inclineBarbell.id]: inclineBarbell.preconditions },
}, raw);
assert.ok(!groupedCandidates.some((candidate) => candidate.exerciseId === inclineBarbell.id),
  "required plural equipment stays unavailable when only its singular child is selected");

const main = standard.value.days.find((day) => day.name === "Upper A").slots[0];
const noConfirmations = Compiler.findSubstitutions(standard.value, main.id, {
  gymProfile: { equipmentIds: gym.equipment.map((entry) => entry.equipmentId) },
  movementConfirmations: {}, competencyAnswers: {},
}, raw);
assert.ok(noConfirmations.every((candidate) => !raw.exercises.find((exercise) => exercise.id === candidate.exerciseId).preconditions.length),
  "unknown prerequisites cannot be treated as satisfied for substitutions");
assert.ok(noConfirmations.every((candidate) => candidate.exerciseId !== main.exerciseId));

const edited = structuredClone(standard.value);
const editedAnchor = edited.days.find((day) => day.name === "Upper A").slots[0];
const editedReps = editedAnchor.metricDefinitions.find((entry) => entry.semantic === "reps" || entry.semantic === "repsPerSide").semantic;
const retainedMax = editedAnchor.prescriptionsByCycle[0].sets[0].targets[editedReps].max;
editedAnchor.prescriptionsByCycle[0].sets[0].targets[editedReps].min = 3;
const substitutions = Compiler.findSubstitutions(edited, main.id, {
  gymProfile: { equipmentIds: gym.equipment.map((entry) => entry.equipmentId) },
  movementConfirmations,
  competencyAnswers: {},
}, raw);
assert.ok(substitutions.length > 0);
assert.ok(substitutions.every((candidate) => candidate.exerciseId !== main.exerciseId));
assert.ok(substitutions.every((candidate) => candidate.roleTier !== null && candidate.eligibleEquipmentContexts.length > 0));
assert.deepEqual(editedAnchor.prescriptionsByCycle[0].sets[0].targets[editedReps], { min: 3, max: retainedMax }, "substitution discovery must not mutate or replace the slot dose");

// Priorities now enter recovered accessory selection; they no longer mint
// legacy emphasis_* jobs. Their source effect is covered by generation parity.

const manualRepeat = structuredClone(standard.value);
const manualSlot = structuredClone(manualRepeat.days[0].slots[0]);
manualSlot.id = "manual-repeat-slot";
manualSlot.purposeId = "manual";
manualSlot.role = "manual";
manualSlot.order = manualRepeat.days[2].slots.length + 1;
for (const cycle of manualSlot.prescriptionsByCycle) for (const set of cycle.sets) set.id = `manual-repeat-${cycle.cycleIndex}-${set.setIndex}`;
manualRepeat.days[2].slots.push(manualSlot);
assert.deepEqual(Compiler.validateProgramDefinition(manualRepeat, raw), { ok: true, issues: [] },
  "a manual Build program may intentionally use the same exercise on multiple days");

const configuredCustomDefinition = structuredClone(manualRepeat);
const configuredCustomSlot = configuredCustomDefinition.days[2].slots[0];
configuredCustomSlot.purposeId = "manual";
configuredCustomSlot.exerciseId = "custom:configured-row";
configuredCustomSlot.sourceExerciseIds = [configuredCustomSlot.exerciseId];
configuredCustomSlot.role = "manual";
configuredCustomSlot.metricOrigin = "user_defined";
for (const cycle of configuredCustomSlot.prescriptionsByCycle) {
  for (const set of cycle.sets) set.status = "manual";
}
assert.deepEqual(Compiler.validateProgramDefinition(configuredCustomDefinition, raw, [
  { id: "custom:configured-row", name: "Coach row", metricIds: [...configuredCustomSlot.metricIds],
    metricDefinitions: configuredCustomSlot.metricDefinitions.map((definition) => ({ ...definition })) },
]), { ok: true, issues: [] }, "a manual custom exercise with configured source metrics stays manually prescribed, not permanently configuration-required");

for (const [primary, customAccepted, manualAccepted] of [
  ["\u00a0Tibs, Neck\u2003, Serratus, Tibs", true, true],
  ["Chest" + " ".repeat(495), true, true],
  ["Chest" + " ".repeat(496), false, false],
  [" ", true, false],
  ["Chest,", false, false],
  ["quads", false, false],
]) {
  const custom = { id: configuredCustomSlot.exerciseId, name: "Coach row", primary,
    metricIds: configuredCustomSlot.metricIds, metricDefinitions: configuredCustomSlot.metricDefinitions };
  assert.deepEqual(Compiler.validateProgramDefinition(configuredCustomDefinition, raw, [custom]), {
    ok: customAccepted,
    issues: customAccepted ? [] : ["customExerciseDefinitions[0].primary: invalid muscle attribution"],
  }, `custom attribution ${JSON.stringify(primary.trim())} of length ${primary.length}`);

  manualSlot.manualAttribution = { primary };
  const slotIndex = manualRepeat.days[2].slots.indexOf(manualSlot);
  assert.deepEqual(Compiler.validateProgramDefinition(manualRepeat, raw), {
    ok: manualAccepted,
    issues: manualAccepted ? [] : [`program.days[2].slots[${slotIndex}].manualAttribution.primary: invalid muscle label`],
  }, `manual attribution ${JSON.stringify(primary.trim())} of length ${primary.length}`);
  delete manualSlot.manualAttribution;
}

const unboundedCustomCoefficient = structuredClone(configuredCustomDefinition);
unboundedCustomCoefficient.days[2].slots[0].loadingModel.bodyweightCoefficient = 1.25;
assert.equal(Compiler.validateProgramDefinition(unboundedCustomCoefficient, raw, [
  { id: "custom:configured-row", name: "Coach row", metricIds: [...configuredCustomSlot.metricIds],
    metricDefinitions: configuredCustomSlot.metricDefinitions.map((definition) => ({ ...definition })) },
]).ok, false, "custom loading coefficients must obey the shared [0, 1] bound");

const unconfiguredCustomDefinition = structuredClone(configuredCustomDefinition);
const unconfiguredCustomSlot = unconfiguredCustomDefinition.days[2].slots[0];
unconfiguredCustomSlot.metricIds = [];
unconfiguredCustomSlot.metricDefinitions = [];
for (const cycle of unconfiguredCustomSlot.prescriptionsByCycle) {
  for (const set of cycle.sets) {
    set.metricIds = [];
    set.metricDefinitions = [];
    set.targets = {};
    set.status = "configuration_required";
  }
}
assert.deepEqual(Compiler.validateProgramDefinition(unconfiguredCustomDefinition, raw, [
  { id: "custom:configured-row", name: "Coach row", metricIds: [], metricDefinitions: [] },
]), { ok: true, issues: [] }, "an actually unconfigured custom movement remains explicitly configuration-required");

const sourceUnknownBodyweight = raw.exercises.find((exercise) => exercise.name === "Landmine hack squat");
assert.ok(sourceUnknownBodyweight, "raw catalog includes the reviewed landmine hack squat source record");
assert.equal(sourceUnknownBodyweight.bodyweight, null, "the raw source explicitly marks its bodyweight coefficient unknown");
assert.deepEqual(sourceUnknownBodyweight.exerciseMetrics.map((id) => raw.uuidIndex[id]?.name), ["Weight", "Reps"]);
const unknownCoefficientDefinition = structuredClone(manualRepeat);
const unknownCoefficientSlot = unknownCoefficientDefinition.days[2].slots.find((entry) => entry.id === "manual-repeat-slot");
unknownCoefficientSlot.exerciseId = sourceUnknownBodyweight.id;
unknownCoefficientSlot.sourceExerciseIds = [sourceUnknownBodyweight.id];
unknownCoefficientSlot.metricIds = [...sourceUnknownBodyweight.exerciseMetrics];
unknownCoefficientSlot.metricDefinitions = Metrics.definitionsForIds(unknownCoefficientSlot.metricIds).value;
unknownCoefficientSlot.metricOrigin = "source_catalog";
unknownCoefficientSlot.lateralityIds = [...sourceUnknownBodyweight.laterality];
unknownCoefficientSlot.executionMode = "bilateral";
unknownCoefficientSlot.loadingModel.bodyweightCoefficient = sourceUnknownBodyweight.bodyweight;
assert.deepEqual(Compiler.validateProgramDefinition(unknownCoefficientDefinition, raw), { ok: true, issues: [] },
  "a real raw movement with unknown coefficient keeps null as a valid, explicit source value");
for (const inventedCoefficient of [0, 0.7]) {
  const invented = structuredClone(unknownCoefficientDefinition);
  invented.days[2].slots.find((entry) => entry.id === "manual-repeat-slot")
    .loadingModel.bodyweightCoefficient = inventedCoefficient;
  assert.equal(Compiler.validateProgramDefinition(invented, raw).ok, false,
    `an invented ${inventedCoefficient} coefficient cannot replace the raw source null`);
}

const unsafeCustomDefinition = Compiler.validateProgramDefinition(configuredCustomDefinition, raw, [
  { id: "custom:configured-row", name: "Coach row", metricIds: [...configuredCustomSlot.metricIds],
    metricDefinitions: configuredCustomSlot.metricDefinitions.map((definition) => ({ ...definition })),
    performedValues: [{ metricId: configuredCustomSlot.metricIds[0], value: 777, unit: "kg" }] },
]);
assert.equal(unsafeCustomDefinition.ok, false, "custom definitions reject unreviewed fields that could carry performed values");

const badMetricSemantic = structuredClone(standard.value);
badMetricSemantic.days[0].slots[0].metricDefinitions[0].semantic = "fabricatedLoad";
assert.equal(Compiler.validateProgramDefinition(badMetricSemantic, raw).ok, false,
  "definition semantics must match the canonical source UUID, name, and unit");
const malformedSlotOrder = structuredClone(standard.value);
malformedSlotOrder.days[0].slots[0].order = {};
assert.equal(Compiler.validateProgramDefinition(malformedSlotOrder, raw).ok, false,
  "slot ordering is a bounded canonical ordinal, never an arbitrary JSON object");

const overlongRest = structuredClone(standard.value);
overlongRest.days[0].slots[0].prescriptionsByCycle[0].sets[0].restSeconds = 86401;
assert.equal(Compiler.validateProgramDefinition(overlongRest, raw).ok, false,
  "rest duration is bounded to one day at the canonical definition boundary");
const fractionalRest = structuredClone(standard.value);
fractionalRest.days[0].slots[0].prescriptionsByCycle[0].sets[0].restSeconds = 0.5;
assert.equal(Compiler.validateProgramDefinition(fractionalRest, raw).ok, false,
  "rest duration is an integer number of seconds so a generated slot can become a valid DraftV2 set");

const zeroLoadGridDefinition = structuredClone(standard.value);
const gridEquipmentId = zeroLoadGridDefinition.request.gymProfile.equipmentIds[0];
zeroLoadGridDefinition.request.gymProfile.equipmentLoadsKg = { [gridEquipmentId]: [0, 5, 10] };
assert.deepEqual(Compiler.validateProgramDefinition(zeroLoadGridDefinition, raw), { ok: true, issues: [] },
  "a configured external load grid may include zero for a real equipment UUID");
const negativeLoadGridDefinition = structuredClone(zeroLoadGridDefinition);
negativeLoadGridDefinition.request.gymProfile.equipmentLoadsKg[gridEquipmentId] = [-0.5, 5, 10];
assert.equal(Compiler.validateProgramDefinition(negativeLoadGridDefinition, raw).ok, false,
  "load grids preserve the zero boundary while still refusing negative loads");

const badTargetMetric = structuredClone(standard.value);
const badTargetSlot = badTargetMetric.days[0].slots[0];
const badTargetSet = badTargetSlot.prescriptionsByCycle[0].sets[0];
badTargetSet.targets.durationSeconds = { min: 1, max: 2 };
assert.equal(Compiler.validateProgramDefinition(badTargetMetric, raw).ok, false,
  "a globally known semantic key is invalid unless its exact source metric ID is in the composition");

const injectedPerformedValues = structuredClone(standard.value);
injectedPerformedValues.days[0].slots[0].prescriptionsByCycle[0].sets[0].performedValues = [{ metricId: "x", value: 999 }];
assert.equal(Compiler.validateProgramDefinition(injectedPerformedValues, raw).ok, false,
  "performed values are rejected recursively at the program import boundary");

assert.equal(Metrics.validateMetricValues(["2555c6f170d88072bbf6d9ad3f16ea86"], [
  { metricId: "2555c6f170d88072bbf6d9ad3f16ea86", value: 0.5, unit: "reps" },
]).ok, false, "performed repetitions must be positive integers");
assert.equal(Metrics.validateMetricValues(["2555c6f170d88063941ef7c8956d760c"], [
  { metricId: "2555c6f170d88063941ef7c8956d760c", value: 0, unit: "seconds" },
]).ok, false, "performed duration must be positive");
assert.equal(Metrics.validateMetricValues(["2555c6f170d88022b3b4ef4ae5fe7571"], [
  { metricId: "2555c6f170d88022b3b4ef4ae5fe7571", value: 0, unit: "metres" },
]).ok, false, "an unsupported metric composition remains rejected");
assert.equal(Metrics.validateMetricValues(["2555c6f170d8805cafa6d16d3fdddbaa", "25a5c6f170d88022b3b4ef4ae5fe7571"], [
  { metricId: "2555c6f170d8805cafa6d16d3fdddbaa", value: 10, unit: "kg" },
  { metricId: "25a5c6f170d88022b3b4ef4ae5fe7571", value: 1.5, unit: "metres" },
]).ok, true, "a valid observed composition accepts fractional positive metres");
assert.equal(Metrics.validateMetricValues(["2555c6f170d8805cafa6d16d3fdddbaa", "25a5c6f170d88022b3b4ef4ae5fe7571"], [
  { metricId: "2555c6f170d8805cafa6d16d3fdddbaa", value: 10, unit: "kg" },
  { metricId: "25a5c6f170d88022b3b4ef4ae5fe7571", value: 0, unit: "metres" },
]).ok, false, "distance values must be positive in a valid source composition");
for (const invalidActual of [null, "8", ""]) {
  assert.equal(Metrics.validateMetricValues(["2555c6f170d88072bbf6d9ad3f16ea86"], [
    { metricId: "2555c6f170d88072bbf6d9ad3f16ea86", value: invalidActual, unit: "reps" },
  ]).ok, false, "performed values must be finite numbers, distinct from editable text/null input");
}
assert.equal(Metrics.validateTargets(["2555c6f170d88072bbf6d9ad3f16ea86"], { reps: { min: 0.5, max: 4 } }).ok, false,
  "repetition target bounds must be positive integers");
assert.equal(Metrics.validateTargets(["2555c6f170d88063941ef7c8956d760c"], { durationSeconds: 0 }).ok, false,
  "duration targets must be positive");
assert.equal(Metrics.validateTargets(["2555c6f170d8805cafa6d16d3fdddbaa", "2555c6f170d88072bbf6d9ad3f16ea86"], {
  loadKg: { min: 0, max: 10, performedValues: [999] }, reps: { min: 1, max: 3 },
}).ok, false, "target range objects reject unknown nested fields");

const uniqueMetricCompositions = new Map();
for (const exercise of raw.exercises) uniqueMetricCompositions.set(JSON.stringify(exercise.exerciseMetrics), exercise.exerciseMetrics);
assert.equal(uniqueMetricCompositions.size, 18, "the source corpus has 17 populated compositions and one explicit empty composition");
assert.deepEqual(Metrics.SOURCE_COMPOSITIONS.map(JSON.stringify).sort(), [...uniqueMetricCompositions.keys()].sort(),
  "the canonical helper allows exactly the source metric compositions in source order");
const knownBilateral = raw.exercises.find((exercise) => exercise.name === "45° cable rear delt fly");
assert.ok(knownBilateral, "raw laterality fixture identifies the bilateral per-side movement");
assert.equal(knownBilateral.laterality.map((id) => raw.uuidIndex[id].name).includes("Bilateral"), true);
const repsPerSideDefinition = Metrics.byName("Reps per side");
const estimateSlot = {
  role: "hypertrophyAccessory",
  metricDefinitions: [repsPerSideDefinition],
  executionMode: "bilateral",
  prescriptionsByCycle: [{ sets: [
    { targets: { repsPerSide: { min: 14, max: 16 } }, restSeconds: 90 },
    { targets: { repsPerSide: { min: 14, max: 16 } }, restSeconds: 90 },
  ] }],
};
const bilateralEstimate = Compiler.estimateDaySeconds({ kind: "training", slots: [estimateSlot] });
const unilateralEstimate = Compiler.estimateDaySeconds({ kind: "training", slots: [{ ...estimateSlot, executionMode: "unilateral" }] });
assert.equal(unilateralEstimate - bilateralEstimate, 120,
  "a bilateral 45-degree cable rear-delt fly counts reps once; explicitly sequential unilateral execution counts both sides");
assert.ok(Compiler.estimateDaySeconds(standard.value.days.find((day) => day.kind === "training")) > 180,
  "day estimates use final cycle prescriptions instead of treating every generated day as empty");
// A Review regeneration that carries a week-specific edit must keep every
// week inside the ceiling, so a day is estimated for the cycle asked about.
const cycleSlot = { ...estimateSlot, prescriptionsByCycle: [
  { cycleIndex: 1, sets: estimateSlot.prescriptionsByCycle[0].sets },
  { cycleIndex: 2, sets: [...estimateSlot.prescriptionsByCycle[0].sets, ...estimateSlot.prescriptionsByCycle[0].sets] },
  { cycleIndex: 3, sets: [] },
] };
const cycleDay = { kind: "training", slots: [cycleSlot] };
assert.equal(Compiler.estimateDaySeconds(cycleDay, 1), Compiler.estimateDaySeconds(cycleDay),
  "without a cycle the estimate is the first cycle's");
assert.equal(Compiler.estimateDaySeconds(cycleDay, 2) - Compiler.estimateDaySeconds(cycleDay, 1), 2 * (15 * 4 + 90),
  "a cycle with two more sets costs their work and rest");
assert.equal(Compiler.estimateDaySeconds(cycleDay, 3), 180, "a cycle with no sets costs only the day overhead");
assert.equal(Compiler.estimateDaySeconds(cycleDay, 4), 180, "a cycle the slot does not have costs nothing for it");

// The progression engine reads each prescription's bodyweight coefficient;
// a projection without it makes every set configuration-required.
for (const projected of Compiler.prescriptionsForCycle(standard.value, 1)) {
  const slot = standard.value.days.flatMap((day) => day.slots).find((candidate) => candidate.id === projected.slotId);
  assert.deepEqual(projected.loadingModel, slot.loadingModel, "cycle prescriptions carry their slot's loading model");
  // Schema v2 drops a set's own metric composition; prescriptionsForCycle is
  // the one boundary that materializes it back onto every returned prescription.
  assert.deepEqual(projected.metricIds, slot.metricIds, "cycle prescriptions materialize their slot's metric IDs");
  assert.deepEqual(projected.metricDefinitions, slot.metricDefinitions, "cycle prescriptions materialize their slot's metric definitions");
}

// #314: a schema v1 import (set-level metrics present, identical to the
// slot's — the shape every pre-dedupe release wrote) stays valid and
// normalizes to the exact current v2 output, with no user migration.
const legacyV1 = structuredClone(standard.value);
legacyV1.schemaVersion = 1;
for (const slot of legacyV1.days.flatMap((day) => day.slots)) {
  for (const cycle of slot.prescriptionsByCycle) for (const set of cycle.sets) {
    set.metricIds = [...slot.metricIds];
    set.metricDefinitions = slot.metricDefinitions.map((definition) => ({ ...definition }));
  }
}
assert.deepEqual(Compiler.validateProgramDefinition(legacyV1, raw), { ok: true, issues: [] },
  "a schema v1 definition with set-level metrics identical to its slot's stays valid");
assert.deepEqual(Compiler.canonicalizeProgramDefinition(legacyV1), standard.value,
  "canonicalizing a schema v1 import yields the exact deduped v2 shape the generator emits directly");
const mismatchedV1 = structuredClone(legacyV1);
mismatchedV1.days[0].slots[0].prescriptionsByCycle[0].sets[0].metricIds = [];
assert.equal(Compiler.validateProgramDefinition(mismatchedV1, raw).ok, false,
  "a schema v1 set whose metrics disagree with its slot's is rejected, not silently coerced");

// #316: generated day names are stored in English so fingerprints, setup-link
// recipes and backups stay language-independent; the compiler names the
// translation key for a day only while it still carries the generator's exact
// name at its generated position. A rename, a day the lifter added and a
// hand-built program with the same words stay the lifter's own text.
const en316 = JSON.parse(fs.readFileSync(path.join(root, "i18n-en.json"), "utf8"));
const pt316 = JSON.parse(fs.readFileSync(path.join(root, "i18n-pt.json"), "utf8"));
const splitCases316 = Object.entries(Compiler.SPLITS).flatMap(([split, entry]) =>
  entry.compatibleDays.map((daysPerWeek) => ({ split, daysPerWeek })));
for (const { split, daysPerWeek } of splitCases316) {
  const generated = generateProgram(request({ split, daysPerWeek, ...(split === "upper_lower_full" ? { goal: "hybrid", experience: "advanced", timeCeilingMinutes: 60 } : {}) }), raw);
  assert.equal(generated.ok, true, `${split}/${daysPerWeek} generates`);
  const training = generated.value.days.filter((day) => day.kind === "training");
  for (const day of training) {
    const key = Compiler.generatedDayNameKey(generated.value, day.id);
    assert.equal(typeof key, "string", `${split} ${day.name} has a translation key`);
    assert.equal(en316[key], day.name, `${split} ${day.name} reads as its stored English name in EN`);
    assert.ok(pt316[key] && pt316[key] !== day.name, `${split} ${day.name} has its own PT name (${key})`);
  }
  for (const day of generated.value.days.filter((entry) => entry.kind === "rest")) {
    assert.equal(Compiler.generatedDayNameKey(generated.value, day.id), null, `${split} rest day has no generated name`);
  }
  const renamed = structuredClone(generated.value);
  const [first, second] = renamed.days.filter((day) => day.kind === "training");
  first.name = "Monday heavy";
  assert.equal(Compiler.generatedDayNameKey(renamed, first.id), null, `${split} renamed day keeps the lifter's text`);
  const swapped = structuredClone(generated.value);
  const [a, b] = swapped.days.filter((day) => day.kind === "training");
  [a.name, b.name] = [b.name, a.name];
  assert.equal(Compiler.generatedDayNameKey(swapped, a.id), null, `${split} a day renamed to another generated name keeps the lifter's text`);
  const added = structuredClone(generated.value);
  const rest = added.days.find((day) => day.kind === "rest");
  rest.kind = "training";
  rest.name = second.name === "Lower" ? "Upper" : "Push";
  assert.equal(Compiler.generatedDayNameKey(added, rest.id), null, `${split} a day the lifter added keeps the lifter's text`);
}
const manual316 = structuredClone(standard.value);
manual316.request = {};
manual316.provenance = { source: "manual", policyVersion: "manual@1" };
const manualDay316 = manual316.days.find((day) => day.kind === "training");
assert.equal(Compiler.generatedDayNameKey(manual316, manualDay316.id), null,
  "a hand-built program that uses a generated day name keeps the lifter's text");
assert.equal(Compiler.generatedDayNameKey(null, "day-x"), null, "a missing definition has no generated day names");

// #317: a slot may name ordered alternate movements the swap picker offers
// first. The field is additive and optional, so every definition written
// before it (and every generated one) is unchanged. Its identity rules are a
// combinatorial boundary the browser journey exercises only one path of.
const alternateIds = standard.value.days.flatMap((day) => day.slots.map((slot) => slot.exerciseId))
  .filter((id) => id !== standard.value.days[0].slots[0].exerciseId);
assert.ok(alternateIds.length >= 6, "the fixture offers enough distinct catalog movements to exceed the cap");
assert.equal(standard.value.days.flatMap((day) => day.slots).some((slot) => "alternates" in slot), false,
  "a generated definition carries no alternates field");
const withAlternates = (alternates, custom = []) => {
  const definition = structuredClone(standard.value);
  definition.days[0].slots[0].alternates = alternates;
  return Compiler.validateProgramDefinition(definition, raw, custom);
};
assert.deepEqual(withAlternates(alternateIds.slice(0, 2)), { ok: true, issues: [] },
  "catalog alternates are valid on a slot");
assert.deepEqual(withAlternates([]), { ok: true, issues: [] }, "an empty alternates list is valid input");
const customAlternate = { id: "custom:alt-row", name: "Coach row", metricIds: [], metricDefinitions: [] };
assert.deepEqual(withAlternates([customAlternate.id, alternateIds[0]], [customAlternate]), { ok: true, issues: [] },
  "a custom movement the program carries may be an alternate");
for (const [label, alternates, custom] of [
  ["a custom alternate without its definition", [customAlternate.id], []],
  ["an unknown catalog identity", ["00000000000000000000000000000000"], []],
  ["a repeated alternate", [alternateIds[0], alternateIds[0]], []],
  ["the slot's own movement", [standard.value.days[0].slots[0].exerciseId], []],
  ["more alternates than the cap", alternateIds.slice(0, Compiler.MAX_SLOT_ALTERNATES + 1), []],
  ["a non-string identity", [7], []],
  ["an empty identity", [""], []],
  ["a non-array value", alternateIds[0], []],
]) {
  const checked = withAlternates(alternates, custom);
  assert.equal(checked.ok, false, `${label} is refused`);
  assert.ok(checked.issues.some((issue) => issue.startsWith("program.days[0].slots[0].alternates")),
    `${label} is reported against the slot's alternates: ${JSON.stringify(checked.issues)}`);
}
assert.equal(Compiler.MAX_SLOT_ALTERNATES, 5, "the alternates cap is a published compiler constant");
const keptAlternates = structuredClone(standard.value);
keptAlternates.days[0].slots[0].alternates = alternateIds.slice(0, 3);
assert.deepEqual(Compiler.canonicalizeProgramDefinition(keptAlternates).days[0].slots[0].alternates, alternateIds.slice(0, 3),
  "canonicalization keeps alternates in their authored order");
const emptyAlternates = structuredClone(standard.value);
emptyAlternates.days[0].slots[0].alternates = [];
assert.deepEqual(Compiler.canonicalizeProgramDefinition(emptyAlternates), standard.value,
  "an empty alternates list canonicalizes to the absent field, so the two spellings are one definition");
assert.equal(Compiler.PROGRAM_SCHEMA_VERSION, 2, "alternates are additive; they do not bump the program schema");

// #340 (Plan 072 OD-11): "10 strict pull-ups" answers the weighted vertical
// pull prerequisite. Yes makes those movements eligible without a movement
// confirmation, No refuses them, and Not sure leaves them to a confirmation.
const weightedPullPrerequisite = Object.entries(raw.uuidIndex)
  .find(([, entry]) => entry.type === "preconditions" && entry.name === "Weighted vertical pulls preconditions")[0];
const weightedPulls = raw.exercises.filter((exercise) => (exercise.preconditions || []).includes(weightedPullPrerequisite))
  .map((exercise) => exercise.id).sort();
assert.equal(weightedPulls.length, 3, "three catalog movements carry the weighted vertical pull prerequisite");
// Hold equipment availability constant while proving the capability boundary.
const pullGym = { equipmentIds: Object.entries(raw.uuidIndex).filter(([, entry]) => entry.type === "equipment").map(([id]) => id) };
const pullAnswer = (pullups10) => request({ gymProfile: pullGym, movementConfirmations: {},
  competencyAnswers: { ...Object.fromEntries(Object.keys(request().competencyAnswers).map(key => [key, null])), pullups10 } });
const pullProgram = (pullups10) => generateProgram(pullAnswer(pullups10), raw);
const pullSlot = (program) => program.value.days.flatMap((day) => day.slots).find((slot) => slot.role.endsWith("PrimaryCompound") && slot.movementPatternIds.includes("19e5c6f170d8808fbc7ffe35bc0bf0ca"));
const verticalBase = pullProgram(null);
assert.equal(verticalBase.ok, true, JSON.stringify(verticalBase.conflicts));
const pullCandidates = (pullups10) => Compiler.findSubstitutions(verticalBase.value, pullSlot(verticalBase).id, {
  gymProfile: pullGym,
  movementConfirmations: {}, competencyAnswers: { pullups10 },
}, raw).map((candidate) => candidate.exerciseId);
assert.ok(weightedPulls.every((id) => pullCandidates(true).includes(id)),
  "pullups10 = yes makes every weighted vertical pull an eligible substitute");
assert.ok(weightedPulls.every((id) => !pullCandidates(null).includes(id) && !pullCandidates(false).includes(id)),
  "pullups10 unanswered or no keeps the weighted vertical pulls behind their prerequisite");
const ids = (program) => program.value.days.flatMap((day) => day.slots.map((slot) => slot.exerciseId));
const unsure = pullProgram(null), yes = pullProgram(true);
assert.equal(unsure.ok && yes.ok, true);
assert.ok(!ids(unsure).some((id) => weightedPulls.includes(id)),
  "without the answer no weighted vertical pull is selected");
assert.deepEqual(pullProgram(true), yes, "capability answers regenerate deterministically");

assert.equal(generatedBytes.digest("hex"), "74dd0d2bd9c9e1f67444d05f40f6605f4874873c9a711ef88c2e28869f1a0cb1",
  "compiler fixture results retain their original JSON bytes");

// Finding #10: canonical validation rejects duplicate training-day names (and
// training/rest name collisions) while allowing rest days to share "Rest".
{
  const dupTraining = structuredClone(standard.value);
  const trainingDays = dupTraining.days.filter((day) => day.kind === "training");
  trainingDays[1].name = trainingDays[0].name;
  const dupCheck = Compiler.validateProgramDefinition(dupTraining, raw);
  assert.equal(dupCheck.ok, false, "duplicate training-day names are rejected");
  assert.ok(dupCheck.issues.some((issue) => issue.endsWith(".name: repeated day name")), JSON.stringify(dupCheck.issues));
  assert.equal(Compiler.validateProgramDefinitionStructure(dupTraining).ok, false,
    "structural validation also rejects duplicate training-day names");

  const dupTrimmed = structuredClone(standard.value);
  const trimmedTrainingDays = dupTrimmed.days.filter((day) => day.kind === "training");
  trimmedTrainingDays[1].name = ` ${trimmedTrainingDays[0].name} `;
  assert.equal(Compiler.validateProgramDefinition(dupTrimmed, raw).ok, false,
    "whitespace-trimmed duplicate training-day names are rejected");

  const blankName = structuredClone(standard.value);
  blankName.days[0].name = "   ";
  assert.equal(Compiler.validateProgramDefinition(blankName, raw).ok, false,
    "whitespace-only day names are rejected");

  const trainingUsesRestName = structuredClone(standard.value);
  trainingUsesRestName.days.find((day) => day.kind === "training").name = "Rest";
  assert.equal(Compiler.validateProgramDefinition(trainingUsesRestName, raw).ok, false,
    "a training day cannot share a name with a rest day");

  const restUsesTrainingName = structuredClone(standard.value);
  restUsesTrainingName.days.find((day) => day.kind === "rest").name =
    restUsesTrainingName.days.find((day) => day.kind === "training").name;
  assert.equal(Compiler.validateProgramDefinition(restUsesTrainingName, raw).ok, false,
    "a rest day cannot share a name with a training day");

  const restDays = standard.value.days.filter((day) => day.kind === "rest");
  assert.ok(restDays.length >= 2 && restDays.every((day) => day.name === "Rest"));
  assert.equal(Compiler.validateProgramDefinition(standard.value, raw).ok, true,
    "multiple rest days named Rest remain valid");
}

// Finding #25: estimateDaySeconds / estimateSlotSeconds honors fixed rep targets,
// per-set rep targets, and per-set restSeconds while preserving _setCount fallbacks.
{
  const repsDef = Metrics.byName("Reps");
  const fixedSlot = {
    role: "primaryCompound",
    metricDefinitions: [repsDef],
    executionMode: "bilateral",
    prescriptionsByCycle: [{
      sets: [
        { targets: { reps: 5 }, restSeconds: 120 },
        { targets: { reps: 5 }, restSeconds: 120 },
        { targets: { reps: 5 }, restSeconds: 120 },
      ],
    }],
  };
  // 180 day overhead + 60 slot overhead + 3 * (5 * 4) work + 2 * 120 rest = 540 (not 600 from 8-12 fallback)
  assert.equal(Compiler.estimateDaySeconds({ kind: "training", slots: [fixedSlot] }), 540,
    "fixed scalar rep targets use their exact rep count instead of falling back to 8-12");

  const variedSlot = {
    role: "primaryCompound",
    metricDefinitions: [repsDef],
    executionMode: "bilateral",
    prescriptionsByCycle: [{
      sets: [
        { targets: { reps: 5 }, restSeconds: 180 },
        { targets: { reps: 5 }, restSeconds: 120 },
        { targets: { reps: { min: 8, max: 10 } }, restSeconds: 60 },
      ],
    }],
  };
  // 180 + 60 + (5*4 + 5*4 + 9*4) work + (180 + 120) rest = 616 (last set's restSeconds is not counted)
  assert.equal(Compiler.estimateDaySeconds({ kind: "training", slots: [variedSlot] }), 616,
    "per-set rep targets and per-set restSeconds are summed across sets");

  const unilateralFixedSlot = {
    role: "hypertrophyAccessory",
    metricDefinitions: [repsPerSideDefinition],
    executionMode: "unilateral",
    prescriptionsByCycle: [{
      sets: [
        { targets: { repsPerSide: 6 }, restSeconds: 90 },
        { targets: { repsPerSide: 6 }, restSeconds: 90 },
      ],
    }],
  };
  // 180 + 60 + 2 * (6 * 4 * 2) work + 90 rest = 426
  assert.equal(Compiler.estimateDaySeconds({ kind: "training", slots: [unilateralFixedSlot] }), 426,
    "unilateral fixed repsPerSide counts both sides");

  const extraCountSlot = {
    role: "hypertrophyAccessory",
    _setCount: 3,
    metricDefinitions: [repsDef],
    prescriptionsByCycle: [{ sets: [{ targets: { reps: 5 }, restSeconds: null }] }],
  };
  // 180 + 60 + 3 * (5 * 4) + 2 * 90 = 480
  assert.equal(Compiler.estimateDaySeconds({ kind: "training", slots: [extraCountSlot] }), 480,
    "slot._setCount beyond cycle.sets.length falls back to first set and default accessory rest");

  const absentSetsSlot = { role: "primaryCompound", _setCount: 2, metricDefinitions: [repsDef] };
  // 180 + 60 + 2 * (10 * 4) + 120 = 440
  assert.equal(Compiler.estimateDaySeconds({ kind: "training", slots: [absentSetsSlot] }), 440,
    "slot._setCount with absent cycle.sets keeps default 8-12 reps and default rest fallback");
}

console.log("PASS program compiler dose, eligibility and definition contracts");
