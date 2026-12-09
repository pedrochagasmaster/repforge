// Plan 088 C3: the shape of a progression recommendation, the result `RepForgeProgression.recommendSets` hands to the
// workout path (app.js reads it for the suggestion, the Why sheet, calibration and the opening load).
// Executed by test/progression-engine-plan067.mjs, which also routes every recommendation it computes through
// `withRecommendationContract` and then requires every declared field to have been produced by some fixture.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { cases } from "./fixtures/engine-standing.mjs";
import { acceptedMutations, arrayOf, assertShape, literal, object, oneOf, unseenPaths } from "./lib/shape.mjs";

const require = createRequire(import.meta.url);
const Engine = require("../progression-engine.js");

const range = object({ min: "integer", max: "integer" });
const STATUSES = ["recommended", "manual", "configuration_required", "invalid"];
const STANDING_REASONS = ["no_history", "live_only", "few_sets", "few_sessions", "disagreement", "inconsistent_checks", "break"];

const standing = object({
  version: literal(Engine.STANDING_VERSION),
  word: literal("first", "learning", "solid"),
  reasons: arrayOf(literal(...STANDING_REASONS)),
  evidence: object({
    sets: "number", sessions: "integer", pairs: "integer", agreement: oneOf("number", "null"),
    gapDays: oneOf("integer", "null"), checks: "integer", spread: oneOf("number", "null"),
    state: literal("uncalibrated", "calibrated", "over", "under"),
  }),
}, {
  // Only the fallback when computing standing threw: supporting evidence never removes a selected target.
  unavailable: literal(true),
});

const targets = object({}, {
  reps: "integer", repsPerSide: "integer", rir: "number",
  loadKg: "number", assistanceKg: "number", loadPerSideKg: "number", persistentLoadPerSideKg: "number",
});

const historyAnchor = object({
  source: literal("history", "current_session"),
  sessionId: oneOf("string", "null"),
  sessionIds: arrayOf("string"),
  setIndex: "integer",
  effectiveLoadKg: "number",
  capacityKg: "number",
  displayLoadKg: oneOf("number", "null"),
  loadingConvention: "text",
  equipmentId: oneOf("string", "null"),
});

const fatigue = (projected) => object({
  adjacentDrops: arrayOf(object({ fromSetIndex: "integer", toSetIndex: "integer", drop: "number" })),
  sampleSessionIds: arrayOf(oneOf("string", "null")),
  projectedCapacityKg: projected,
});

const loadingAssumptions = object({
  equipmentId: oneOf("string", "null"),
  loadingConvention: "text",
  availableLoadsKg: arrayOf("number"),
  bodyweightContributionEnabled: "boolean",
  bodyweightKg: oneOf("number", "null"),
  bodyweightContributionKg: "number",
  externalLoadMultiplier: oneOf("number", "null"),
  assistanceDirection: oneOf(literal("subtract"), "null"),
});

const common = {
  prescriptionId: oneOf("string", "null"),
  slotId: oneOf("string", "null"),
  exerciseId: oneOf("string", "null"),
  setIndex: oneOf("integer", "null"),
  targets,
  reasonCodes: arrayOf("text"),
  reasons: arrayOf("text"),
  formulaVersion: literal(Engine.FORMULA_VERSION),
  standing,
};

/** A recommended set: the engine selected a load and reps from an anchor. */
const Recommended = object({
  ...common,
  status: literal("recommended"),
  historyAnchor,
  fatigue: fatigue("number"),
  loadingAssumptions,
  targetEffectiveLoadKg: "number",
  predictedRir: "number",
  repRange: range,
  displayLoadSemantic: oneOf(literal("loadKg", "assistanceKg", "loadPerSideKg", "persistentLoadPerSideKg"), "null"),
  calibration: object({
    version: literal(Engine.CALIBRATION_VERSION),
    delta: "number",
    moved: "boolean",
    baseline: oneOf("null", object({ displayLoadKg: oneOf("number", "null"), reps: "integer" })),
  }),
});

/** Anchored but no candidate fits the (possibly expanded) range: manual, with the evidence it searched. */
const NoCandidate = object({
  ...common,
  status: literal("manual"),
  historyAnchor,
  fatigue: fatigue("number"),
  loadingAssumptions,
  // Always present as a key; undefined when the range was not expanded.
  expandedRepRange: oneOf(range, "undefined"),
});

/** No anchor or no usable configuration: the defaults of makeRecommendation. */
const Unavailable = object({
  ...common,
  status: literal("manual", "configuration_required", "invalid"),
  historyAnchor: "null",
  fatigue: object({ adjacentDrops: arrayOf("any", { max: 0 }), sampleSessionIds: arrayOf("any", { max: 0 }), projectedCapacityKg: "null" }),
  loadingAssumptions: "null",
});

export const RecommendationShape = oneOf(Recommended, NoCandidate, Unavailable);
export const recommendationSeen = new Set();

/** Asserts one recommendation's shape plus the invariants a shape cannot state. */
export function assertRecommendation(result, seen = recommendationSeen) {
  assertShape(result, RecommendationShape, { seen });
  assert.ok(STATUSES.includes(result.status));
  assert.equal(result.reasons.length, result.reasonCodes.length, "every reason code carries its sentence");
  assert.equal(new Set(result.reasonCodes).size, result.reasonCodes.length, "reason codes are unique");
  if (result.status === "recommended") {
    assert.ok(result.reasonCodes.includes(result.historyAnchor.source === "current_session" ? "current_session_anchor" : "history_anchor"));
  }
}

/** The engine with recommendSets checked: same results, each one asserted against the contract. */
export function withRecommendationContract(engine, seen = recommendationSeen) {
  return Object.freeze({
    ...engine,
    recommendSets(...args) {
      const results = engine.recommendSets(...args);
      assert.ok(Array.isArray(results), "recommendSets returns an array");
      if (Array.isArray(args[0])) assert.equal(results.length, args[0].length, "one recommendation per prescription");
      results.forEach((result) => assertRecommendation(result, seen));
      return results;
    },
  });
}

/** Called by the owner after its own fixtures ran: every declared field must have been produced by one of them. */
/** Declared but unreachable on fixtures, each with its reason. */
export const RECOMMENDATION_UNREACHED = Object.freeze({
  "$.standing.unavailable": "set only by recommendSets' catch fallback when computing standing throws; no valid input reaches it",
});
export function assertRecommendationCoverage(seen = recommendationSeen) {
  assert.deepEqual(unseenPaths(RecommendationShape, seen).filter((entry) => !Object.hasOwn(RECOMMENDATION_UNREACHED, entry)), [],
    "every field the recommendation contract declares is produced by a fixture; drop a field no producer path returns");
}

// The shared standing fixtures: every status, standing words and calibration states.
const checked = withRecommendationContract(Engine);
const byStatus = new Map();
for (const { name, input } of cases) {
  for (const result of checked.recommendSets(...structuredClone(input))) byStatus.set(result.status, { name, result });
}
assert.deepEqual([...byStatus.keys()].sort(), [...STATUSES].sort(), "the standing fixtures reach every status");
assert.deepEqual(checked.recommendSets("not an array"), [], "a non-array batch is empty, not an error");

// Negative control: the contract rejects each kind of drift.
const recommended = byStatus.get("recommended").result;
const unavailable = byStatus.get("invalid").result;
assert.deepEqual(acceptedMutations(recommended, RecommendationShape, [
  ["missing standing", (value) => { delete value.standing; }],
  ["unknown top-level field", (value) => { value.suggestion = 1; }],
  ["targets.loadKg as text", (value) => { value.targets.loadKg = "102.5"; }],
  ["unknown status", (value) => { value.status = "suggested"; }],
  ["historyAnchor without capacity", (value) => { delete value.historyAnchor.capacityKg; }],
  ["recommended without calibration", (value) => { delete value.calibration; }],
  ["standing word outside the vocabulary", (value) => { value.standing.word = "strong"; }],
  ["calibration.moved missing", (value) => { delete value.calibration.moved; }],
  ["loadingAssumptions renamed field", (value) => { value.loadingAssumptions.loads = value.loadingAssumptions.availableLoadsKg; delete value.loadingAssumptions.availableLoadsKg; }],
]), [], "every recommended-result mutation fails the contract");
assert.deepEqual(acceptedMutations(unavailable, RecommendationShape, [
  ["unavailable result with an anchor object", (value) => { value.historyAnchor = {}; }],
  ["unavailable result with a projected capacity", (value) => { value.fatigue.projectedCapacityKg = 1; }],
  ["reasonCodes not an array", (value) => { value.reasonCodes = "invalid_prescription"; }],
]), [], "every unavailable-result mutation fails the contract");
assert.throws(() => assertRecommendation({ ...recommended, reasons: [] }), /reason code/, "reason sentences pair with codes");

console.log(`progression recommendation shape: ${cases.length} standing fixtures, all ${STATUSES.length} statuses, negative controls rejected`);
