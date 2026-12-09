// Plan 088 C3: the shape of the normalized durable state, the result `RepForgeStateSchema.normalizeLoaded` hands to
// boot, import and install transfer (app.js, durable-state.js, install-transfer-contract.js validateDurableState).
// Imported by test/state-schema.mjs (run by the fast durable-outcome-contract suite), which also routes its own
// normalizeLoaded calls through `withStateContract`.
//
// The state-schema module owns the top level, settings, programMeta, customExercises and the session maps. Program
// rows are built by the injected `normalizeProgramRows` (app.js's Exercise.toJSON) and log rows are cloned unchanged
// (their contract is test/workout-draft-shape.mjs and isSafeLogRow), so both are only typed as lists of records here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { acceptedMutations, arrayOf, assertShape, literal, object, oneOf, record, unseenPaths } from "./lib/shape.mjs";

const require = createRequire(import.meta.url);
const Schema = require("../state-schema.js");

const nullableText = oneOf("string", "null");
const settings = object({
  jumpPct: "number", minJump: "number", rirHigh: "number", hardRir: "number", restSec: "integer", lastExport: "string",
  unit: literal("kg", "lb"),
  // null only on the first-run path, which returns the defaults without normalizing them.
  lang: oneOf("text", "null"),
  rirMode: literal("effort", "numeric"),
  voiceInputEnabled: "boolean", maxSetPrompts: "boolean", slowRepTaps: "boolean", expandRepRange: "boolean", weightMatch: "boolean",
  warmupSuggestions: "boolean", restAutoStart: "boolean", restChime: "boolean", keepAwake: "boolean",
  notify: object({ enabled: "boolean", timer: "boolean", session: "boolean", unfinished: "boolean", missed: "boolean" }, {}, { open: true }),
}, {}, { open: true }); // A newer build's settings keys ride along untouched.

const programMeta = object({
  id: "text", name: "string", started: nullableText, created: "text", updated: "text",
  goal: nullableText, experience: nullableText, daysPerWeek: oneOf("number", "null"), splitType: nullableText,
  equipment: arrayOf("string"), priorityMuscles: arrayOf("string"), sessionLength: nullableText,
  mesocycleLengthWeeks: "integer", mesocycleStatus: literal("active", "completed"), completedAt: nullableText, onboarded: "boolean",
  progressionRelations: arrayOf("any"), progressionModifiers: arrayOf("any"), progressionIncompatibilities: arrayOf("any"),
  programStructure: oneOf(object({}, {}, { open: true }), "null"),
  entrySource: oneOf(object({ route: "text", fingerprint: "text" }), "null"),
}, {
  // Always written by normalizeProgramMeta, but absent from defaultProgramMeta (the first-run and no-meta paths).
  blockPromptDismissedId: nullableText,
  adaptations: "any", plannedVolumeHistory: object({}, {}, { open: true }), programDefinition: object({ days: arrayOf("any") }, {}, { open: true }),
  blockId: "text", compilerContext: object({ schemaVersion: "number" }, {}, { open: true }), transitionIn: object({}, {}, { open: true }),
  loadingConfiguration: object({ byExerciseId: record(object({ loadStepKg: "number" })) }),
  trainer: object({ displayName: "text" }, { registration: "any" }),
  trainerSend: object({ blockId: "text", lastSentAt: nullableText, prevSentAt: nullableText, linkCreatedAt: nullableText, snoozedAt: nullableText }),
});

const customExercise = object({
  id: "text", name: "text", namePt: "string", archived: "boolean", equipment: arrayOf("string"), primary: "string", secondary: "string",
  notes: "string", patterns: arrayOf("any", { max: 0 }), beginnerFriendly: literal(true), custom: literal(true), created: "text",
}, { metricIds: arrayOf("text", { min: 1 }), metricDefinitions: arrayOf("any", { min: 1 }) });

export const NormalizedStateShape = object({
  settings, programMeta,
  program: arrayOf(object({}, {}, { open: true })),
  log: arrayOf(object({}, {}, { open: true })),
  programHistory: arrayOf(object({ program: arrayOf("any") }, {}, { open: true })),
  customExercises: arrayOf(customExercise),
  [Schema.STORAGE_REV]: "integer",
}, {
  recoveryTransitions: "any", _storageFollowUp: "any", _storageSetupActivation: "any", profile: object({}, {}, { open: true }),
  sessionEvents: record(object({ v: literal(1), skips: arrayOf("any"), pain: arrayOf("any") })),
  sessionTiming: record(object({ startedAt: "text", completedAt: "text", durationSeconds: "integer" })),
  warmupObservations: object({}, {}, { open: true }), warmupPreferences: object({}, {}, { open: true }),
  calibrationPreferences: record(object({ v: literal(1), resetAt: "text" }, {}, { open: true })),
  programmingContext: object({}, {}, { open: true }),
});

/** Declared, reachable from a stored state, but no existing fixture carries them. Fixture gaps, not producer gaps. */
export const STATE_UNREACHED = Object.freeze(Object.fromEntries([
  "$.recoveryTransitions", "$._storageFollowUp", "$._storageSetupActivation", "$.profile", "$.warmupObservations",
  "$.warmupPreferences", "$.calibrationPreferences", "$.programmingContext",
  "$.programMeta.adaptations", "$.programMeta.plannedVolumeHistory", "$.programMeta.blockId", "$.programMeta.compilerContext",
  "$.programMeta.transitionIn", "$.programMeta.loadingConfiguration", "$.programMeta.loadingConfiguration.byExerciseId",
  "$.programMeta.loadingConfiguration.byExerciseId{}.loadStepKg", "$.programMeta.trainer", "$.programMeta.trainer.displayName",
  "$.programMeta.trainer.registration", "$.programMeta.trainerSend", "$.programMeta.trainerSend.blockId",
  "$.programMeta.trainerSend.lastSentAt", "$.programMeta.trainerSend.prevSentAt", "$.programMeta.trainerSend.linkCreatedAt",
  "$.programMeta.trainerSend.snoozedAt", "$.programMeta.entrySource.route", "$.programMeta.entrySource.fingerprint",
  "$.programMeta.compilerContext.schemaVersion", "$.customExercises[].metricIds", "$.customExercises[].metricDefinitions",
  "$.calibrationPreferences{}.v", "$.calibrationPreferences{}.resetAt", "$.programHistory[].program",
].map((path) => [path, "no existing fixture state carries it"])));

const seen = new Set();
export function withStateContract(schema) {
  return Object.freeze({
    ...schema,
    normalizeLoaded(...args) {
      const result = schema.normalizeLoaded(...args);
      assertShape(result, NormalizedStateShape, { seen });
      return result;
    },
  });
}

// The existing fixture states: first run, the seed program and the install-transfer clone's durable state, which
// also gets the session maps its own log row implies.
const catalogSnapshot = JSON.parse(readFileSync(new URL("../assets/exercise-catalog.json", import.meta.url), "utf8"));
const seed = JSON.parse(readFileSync(new URL("./fixtures/seed-program-v067.json", import.meta.url), "utf8"));
const clone = JSON.parse(readFileSync(new URL("./fixtures/install-transfer-clone-v1.json", import.meta.url), "utf8")).durableState;
const session = clone.log[0].session;
const options = {
  catalogSnapshot, now: () => "2026-12-01T00:00:00.000Z", uid: () => "program-id",
  normalizeProgramRows: (rows) => structuredClone(rows), withExplicitProgramStructure: (program, meta) => ({ program, meta }),
};
const checked = withStateContract(Schema);
const states = {
  firstRun: checked.normalizeLoaded(null, options),
  seed: checked.normalizeLoaded({ settings: {}, programMeta: seed.programMeta, program: seed.program, log: [], programHistory: [], customExercises: [] }, options),
  clone: checked.normalizeLoaded({
    ...clone,
    sessionTiming: { [session]: { startedAt: "2026-09-28T08:00:00.000Z", completedAt: "2026-09-28T09:00:00.000Z", durationSeconds: 3600 } },
    sessionEvents: { [session]: { v: 1, skips: [], pain: [] } },
  }, options),
};
assert.equal(Object.hasOwn(states.firstRun.programMeta, "blockPromptDismissedId"), false,
  "first run: defaultProgramMeta has no blockPromptDismissedId (recorded in Plan 088 section 7)");
assert.equal(states.seed.programMeta.blockPromptDismissedId, null, "a normalized meta always carries blockPromptDismissedId");

// Negative control.
assert.deepEqual(acceptedMutations(states.clone, NormalizedStateShape, [
  ["missing customExercises", (state) => { delete state.customExercises; }],
  ["unknown top-level field", (state) => { state.drafts = []; }],
  ["programMeta unknown field", (state) => { state.programMeta.suggestLoadsPending = true; }],
  ["programMeta.mesocycleStatus outside the vocabulary", (state) => { state.programMeta.mesocycleStatus = "paused"; }],
  ["settings.rirMode outside the vocabulary", (state) => { state.settings.rirMode = "rpe"; }],
  ["settings.notify missing a flag", (state) => { delete state.settings.notify.timer; }],
  ["storage revision as text", (state) => { state[Schema.STORAGE_REV] = "7"; }],
  ["session timing without duration", (state) => { delete state.sessionTiming[session].durationSeconds; }],
  ["custom exercise without its custom flag", (state) => { delete state.customExercises[0].custom; }],
]), [], "every normalized-state mutation fails the contract");

/** Called by the owner as its last test, after its own normalizeLoaded calls went through the wrapper. */
export function assertStateCoverage() {
  assert.deepEqual(unseenPaths(NormalizedStateShape, seen).filter((path) => !Object.hasOwn(STATE_UNREACHED, path)), [],
    "the fixture states produce every declared normalized-state field");
}
