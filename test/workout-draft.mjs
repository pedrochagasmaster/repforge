#!/usr/bin/env node
import { createRequire } from "node:module";
import fc from "fast-check";
// Plan 088 C3: every History projection below is checked against the cross-boundary shape contract.
import { assertHistoryProjectionCoverage, withHistoryProjectionContract } from "./workout-draft-shape.mjs";

const require = createRequire(import.meta.url);
const ExerciseMetrics = require("../exercise-metrics.js");
const rawExerciseCatalog = require("../assets/exercise-catalog.json");
globalThis.RepForgeExerciseCatalog = { snapshot: () => rawExerciseCatalog };
const Draft = withHistoryProjectionContract(require("../workout-draft.js"));

const results = { passed: 0, failed: 0 };
function assert(condition, name, detail = "") {
  if (condition) {
    results.passed++;
    console.log(`  ✓ ${name}`);
    return;
  }
  results.failed++;
  console.log(`  ✗ ${name}`);
  if (detail) console.log(`    ${detail}`);
}

function programContext({ rirMode = "numeric" } = {}) {
  return {
    programId: "program-051",
    programFingerprint: "fingerprint-051",
    durableRevision: 17,
    dayId: "stable-day-1",
    dayLabel: "Day 1",
    scheduleDate: "2026-08-15",
    unit: "kg",
    rirMode,
    exercises: [
      {
        exerciseInstanceId: "slot-squat",
        sourceExerciseId: "source-squat",
        libraryId: "sq_hs",
        displayName: "Hack squat",
        sets: 2,
        setIds: ["squat-set-1", "squat-set-2"],
        minReps: 6,
        maxReps: 10,
        targetRir: 2,
        notes: "Feet shoulder width",
        primary: "Quads",
        secondary: "Glutes,Adductors",
        movementPattern: "squat",
        progressionStrategy: "double_progression",
        sourceFingerprint: "source-fingerprint-squat",
        programmedSets: [
          { suggestedLoad: 50, suggestedReps: 10, targetRir: 2 },
          { suggestedLoad: 52.5, suggestedReps: 8, targetRir: 1 },
        ],
      },
      {
        exerciseInstanceId: "slot-curl",
        sourceExerciseId: "source-curl",
        movementId: "slot:slot-curl",
        displayName: "Seated leg curl",
        sets: 1,
        setIds: ["curl-set-1"],
        minReps: 8,
        maxReps: 12,
        targetRir: 2,
        notes: "",
        primary: "Hamstrings",
        secondary: "",
        movementPattern: "knee_flexion",
        progressionStrategy: "double_progression",
        sourceFingerprint: "source-fingerprint-curl",
        programmedSets: [{ suggestedLoad: 30, suggestedReps: 12, targetRir: 2 }],
      },
    ],
  };
}

function sessionSelection() {
  return {
    draftId: "draft-051",
    writer: { installationId: "install-a", tabId: "tab-a", operationId: "create-051" },
    startedAt: "2026-08-15T10:00:00.000Z",
    updatedAt: "2026-08-15T10:00:00.000Z",
    scheduleDate: "2026-08-15",
    selectedExerciseId: "slot-squat",
    bodyweight: "",
    notes: "",
  };
}

function fresh(options) {
  return Draft.create(programContext(options), sessionSelection(), {
    "slot-squat": {
      exerciseInstanceId: "slot-squat",
      setupNotes: "Previous rack setting",
      sets: [
        { ordinal: 1, load: 47.5, reps: 9, rir: 2 },
        { ordinal: 2, load: 47.5, reps: 8, rir: 1 },
      ],
    },
  });
}

{
  const context = programContext();
  context.exercises[0].programmedSets[0].targetRir = null;
  const draft = Draft.create(context, sessionSelection(), {
    "slot-squat": { exerciseInstanceId: "slot-squat", sets: [{ ordinal: 1, rir: 5 }] },
  });
  assert(!Draft.isDomainError(draft) && draft.exercises["slot-squat"].sets["squat-set-1"].programmed.targetRir === null,
    "an explicit absent set target remains absent ahead of exercise defaults and history", JSON.stringify(draft));
}

let operation = 0;
function command(draft, type, values = {}) {
  const id = `operation-${++operation}`;
  const input = {
    type,
    operationId: id,
    expectedRevision: draft.revision,
    updatedAt: `2026-08-15T10:${String(operation).padStart(2, "0")}:00.000Z`,
    writer: { installationId: "install-a", tabId: "tab-a" },
    ...values,
  };
  return { input, result: Draft.reduce(draft, input) };
}

function apply(draft, type, values) {
  const step = command(draft, type, values);
  if (Draft.isDomainError(step.result)) throw new Error(`${type}: ${JSON.stringify(step.result)}`);
  return step.result;
}

function same(value, expected) {
  return JSON.stringify(value) === JSON.stringify(expected);
}

{
  const exerciseInstanceId = "slot-squat";
  const target = { exerciseInstanceId };
  const completedAt = "2026-08-15T10:05:00.000Z";
  const draft = apply(fresh(), "editSetField", { ...target, setId: "squat-set-1", field: "load", value: "57.5" });
  const completed = apply(draft, "completeSet", { ...target, setId: "squat-set-1", completedAt });
  const initial = completed.exercises[exerciseInstanceId];
  const added = apply(completed, "addWorkingSet", target);
  const exercise = added.exercises[exerciseInstanceId], set = exercise.sets[exercise.setOrder.at(-1)];
  assert(same(exercise.setOrder, ["squat-set-1", "squat-set-2", "slot-squat:extra:3"]) &&
    set.ordinal === 3 && set.role === "working" && set.completion === "pending" &&
    same(set.programmed, initial.sets["squat-set-2"].programmed),
    "Add set appends a pending working set with the last working prescription");
  assert(same(set.edited, { load: "57.5", reps: "10", rir: null, effort: null }) &&
    same(set.touched, { load: false, reps: false, effort: false }),
    "Add set prefills from completed work and leaves effort empty");
  assert(same(Draft.parse(JSON.stringify(Draft.serialize(added)), programContext()).draft, added) &&
    same(initial.sets["squat-set-1"], exercise.sets["squat-set-1"]),
    "Add set survives serialization and leaves the completed set intact");
  const finishing = apply(added, "beginFinish");
  assert(Draft.toHistoryRows(finishing, completedAt).length === 1, "History excludes an untouched extra set");
  const logged = apply(added, "completeSet", { ...target, setId: set.setId, completedAt });
  const rows = Draft.toHistoryRows(apply(logged, "beginFinish"), completedAt);
  assert(rows.length === 2 && rows[1].set === 3 && rows[1].setIndex === 2 && rows[1].load === 57.5,
    "History includes the completed extra set with its own ordinal and index");
  const duplicate = command(added, "addWorkingSet", { ...target, setId: set.setId }).result;
  assert(duplicate.code === "invalid-add-working-set", "Add set refuses an existing set identity");
  let full = added;
  for (let count = 3; count < 20; count++) full = apply(full, "addWorkingSet", target);
  assert(full.exercises[exerciseInstanceId].setOrder.length === 20 &&
    command(full, "addWorkingSet", target).result.code === "set-limit",
    "Add set caps an exercise at 20 total sets");
}

function rawExercise(id) {
  return rawExerciseCatalog.exercises.find(exercise => exercise.id === id);
}

function metricProgramContext(sourceId, exerciseInstanceId = "metric-slot") {
  const source = rawExercise(sourceId);
  const metricIds = source.exerciseMetrics;
  const metricDefinitions = ExerciseMetrics.definitionsForIds(metricIds).value;
  const semantics = new Set(metricDefinitions.map(metric => metric.semantic));
  const loadingConvention = semantics.has("assistanceKg") ? "assistance"
    : semantics.has("loadPerSideKg") || semantics.has("persistentLoadPerSideKg") ? "per_side"
      : metricDefinitions.length === 1 && (semantics.has("reps") || semantics.has("repsPerSide")) ? "bodyweight" : "external";
  const coefficient = source.bodyweight ?? null;
  const loadingModel = { bodyweightCoefficient: coefficient };
  const loadingContext = {
    loadingConvention,
    bodyweightKg: null,
    bodyweightContributionEnabled: null,
    externalLoadMultiplier: loadingConvention === "per_side" ? null : loadingConvention === "bodyweight" ? 0 : 1,
    bodyweightCoefficient: coefficient,
  };
  const targets = Object.fromEntries(metricDefinitions.map(metric => [metric.semantic,
    metric.semantic.startsWith("reps") ? 10 : metric.semantic.startsWith("load") ? 50 : 30]));
  return {
    programId: "program-metric-swap",
    programFingerprint: "fingerprint-metric-swap",
    durableRevision: 4,
    dayId: "metric-day",
    dayLabel: "Metric day",
    scheduleDate: "2026-08-15",
    unit: "kg",
    rirMode: "numeric",
    exercises: [{
      exerciseInstanceId,
      sourceExerciseId: `source-${exerciseInstanceId}`,
      libraryId: sourceId,
      displayName: source.name,
      sets: 2,
      setIds: [`${exerciseInstanceId}-set-1`, `${exerciseInstanceId}-set-2`],
      minReps: 6,
      maxReps: 15,
      targetRir: 2,
      notes: "",
      primary: "Quads",
      secondary: "Glutes",
      movementPattern: "squat",
      progressionStrategy: "double_progression",
      sourceFingerprint: `source-fingerprint-${exerciseInstanceId}`,
      metricOrigin: "source_catalog",
      metricDefinitions,
      loadingModel,
      loadingConvention,
      loadingContext,
      programmedSets: [1, 2].map(() => ({
        suggestedReps: 10,
        minReps: 6,
        maxReps: 15,
        targetRir: 2,
        metricDefinitions,
        targets,
        restSeconds: 120,
      })),
    }],
  };
}

function metricReplacementProgram(sourceId, setCount = 2) {
  const source = rawExercise(sourceId);
  const metricIds = [...source.exerciseMetrics];
  const metricDefinitions = ExerciseMetrics.definitionsForIds(metricIds).value;
  const semantics = new Set(metricDefinitions.map(metric => metric.semantic));
  const loadingConvention = semantics.has("assistanceKg") ? "assistance"
    : semantics.has("loadPerSideKg") || semantics.has("persistentLoadPerSideKg") ? "per_side"
      : metricDefinitions.length === 1 && (semantics.has("reps") || semantics.has("repsPerSide")) ? "bodyweight" : "external";
  const coefficient = source.bodyweight ?? null;
  const loadingModel = { bodyweightCoefficient: coefficient };
  const loadingContext = {
    loadingConvention,
    bodyweightKg: null,
    bodyweightContributionEnabled: null,
    externalLoadMultiplier: loadingConvention === "per_side" ? null : loadingConvention === "bodyweight" ? 0 : 1,
    bodyweightCoefficient: coefficient,
  };
  const targets = Object.fromEntries(metricDefinitions.map(metric => [metric.semantic,
    metric.semantic.startsWith("reps") ? 8 : metric.semantic.startsWith("load") ? 45 : 24]));
  return {
    sourceLibraryId: sourceId,
    metricOrigin: "source_catalog",
    metricIds,
    metricDefinitions,
    loadingModel,
    loadingConvention,
    loadingContext,
    equipmentId: null,
    programmedSets: Array.from({ length: setCount }, () => ({
      metricDefinitions,
      targets,
      restSeconds: 150,
      minReps: 6,
      maxReps: 10,
      suggestedReps: 8,
      previousMetrics: [],
    })),
  };
}

console.log("DraftV2 creation and serialization");
const initial = fresh();
assert(!Draft.isDomainError(initial), "create accepts explicit program, session, writer, and stable set identities", JSON.stringify(initial));
assert(initial.schemaVersion === 2 && initial.revision === 0 && initial.draftId === "draft-051", "create establishes the version and initial revision");
assert(Object.isFrozen(Draft) && Object.isFrozen(initial) && Object.isFrozen(initial.exercises["slot-squat"].sets["squat-set-1"]), "the public API and aggregate are frozen deeply");
assert(same(initial.exerciseOrder, ["slot-squat", "slot-curl"]) &&
  same(initial.exercises["slot-squat"].setOrder, ["squat-set-1", "squat-set-2"]), "create preserves explicit exercise and set order");
assert(initial.exercises["slot-squat"].sets["squat-set-1"].edited.load === "50" &&
  initial.exercises["slot-squat"].sets["squat-set-2"].edited.reps === "8", "programmed suggestions become untapped draft field text");
assert(initial.exercises["slot-squat"].programmed.notes === "Feet shoulder width" &&
  initial.exercises["slot-squat"].setupNotes === "Previous rack setting", "programmed setup instructions stay distinct from the lifter's exercise note");
assert(same(initial.session.contextTouched, { day: false, date: false, sessionNotes: false, bodyweight: false }),
  "fresh creation starts with no explicit session-context intent");
const explicitlySelectedDay = Draft.create(programContext(), {
  ...sessionSelection(),
  contextTouched: { day: true, date: false, sessionNotes: false, bodyweight: false },
}, {});
assert(!Draft.isDomainError(explicitlySelectedDay) && explicitlySelectedDay.session.contextTouched.day === true &&
  Draft.isPristine(explicitlySelectedDay) === false,
  "an explicit day selection survives creation and keeps the draft disposable-safe");

const serialized = Draft.serialize(initial);
const parsed = Draft.parse(JSON.stringify(serialized), programContext());
assert(parsed.kind === "valid" && same(parsed.draft, initial), "serialize and parse round-trip the complete aggregate");
const earlierV2 = structuredClone(serialized);
delete earlierV2.session.contextTouched;
const earlierParsed = Draft.parse(JSON.stringify(earlierV2), programContext());
assert(earlierParsed.kind === "valid" && same(earlierParsed.draft.session.contextTouched,
  { day: false, date: false, sessionNotes: false, bodyweight: false }),
  "earlier DraftV2 without context intent gets an explicit all-false compatibility shape");
const invalidContext = structuredClone(serialized);
invalidContext.session.contextTouched = { day: true, date: false, sessionNotes: false, bodyweight: false, future: true };
assert(Draft.parse(JSON.stringify(invalidContext), programContext()).kind === "invalid",
  "DraftV2 rejects unknown context-intent fields instead of discarding them");
assert(Draft.parse(null).kind === "absent" && Draft.parse("{").kind === "invalid", "parse distinguishes absent and invalid storage");
assert(Draft.parse(JSON.stringify({ __day: "Day 1", slot_1_load: "50" })).kind === "legacy", "parse classifies the legacy flat shape without migrating it");
assert(Draft.parse(JSON.stringify(serialized), { programId: "other" }).kind === "stale", "parse rejects a valid draft from a different current program as stale");
const forgedSubstitution = structuredClone(serialized);
forgedSubstitution.exercises["slot-squat"].substitution = {
  original: {
    exerciseInstanceId: "slot-squat",
    sourceExerciseId: "source-curl",
    displayName: "Seated leg curl",
    primary: "Hamstrings",
    secondary: "",
  },
  replacement: {
    exerciseInstanceId: "replacement-pulldown-051",
    sourceExerciseId: "pd_mc",
    libraryId: "pd_mc",
    displayName: "Lat pulldown",
    primary: "Lats",
    secondary: "Biceps,Forearms",
  },
  selectedAt: "2026-08-15T10:00:00.000Z",
};
const forgedParsed = Draft.parse(JSON.stringify(forgedSubstitution));
assert(forgedParsed.kind === "invalid" && forgedParsed.issues.some((issue) => issue.endsWith("substitution.original:provenance")),
  "parse rejects a substitution whose original snapshot does not match its owning exercise", JSON.stringify(forgedParsed));

const clone = Draft.logicalCloneSection(initial);
const expectedClone = structuredClone(initial);
delete expectedClone.writer;
delete expectedClone.revision;
delete expectedClone.program.durableRevision;
assert(!hasOwn(clone, "writer") && !hasOwn(clone, "revision") && !hasOwn(clone.program, "durableRevision") &&
  hasOwn(initial, "writer") && initial.revision === 0 && initial.program.durableRevision === 17 &&
  same(clone, expectedClone), "logical clone preserves every logical field and strips only operational revisions without mutating state");
function hasOwn(value, key) { return Object.prototype.hasOwnProperty.call(value, key); }

console.log("\nSuggestion ownership and revision guard");
const suggestionBaseline = fresh();
const suggestionBytes = JSON.stringify(suggestionBaseline);
const refreshValues = {
  sourceRevision: suggestionBaseline.revision,
  updates: [{
    exerciseInstanceId: "slot-squat",
    setId: "squat-set-2",
    fields: { load: "112.5", reps: "9" },
  }],
};
const refreshedSuggestion = command(suggestionBaseline, "refreshUntouchedSuggestions", refreshValues).result;
assert(!Draft.isDomainError(refreshedSuggestion) &&
  refreshedSuggestion.exercises["slot-squat"].sets["squat-set-2"].edited.load === "112.5" &&
  refreshedSuggestion.exercises["slot-squat"].sets["squat-set-2"].edited.reps === "9" &&
  !refreshedSuggestion.exercises["slot-squat"].sets["squat-set-2"].touched.load,
"refreshUntouchedSuggestions records compiler values as pending suggestion-owned fields");
assert(JSON.stringify(suggestionBaseline) === suggestionBytes,
  "refreshUntouchedSuggestions never mutates its input aggregate");
const staleSuggestion = command(suggestionBaseline, "refreshUntouchedSuggestions", {
  ...refreshValues,
  sourceRevision: suggestionBaseline.revision + 1,
}).result;
assert(staleSuggestion.code === "stale-suggestion",
  "refreshUntouchedSuggestions rejects a computation from another source revision", JSON.stringify(staleSuggestion));
for (const [field, value] of [["load", "garbage"], ["reps", "4.5"], ["rir", "not-a-number"], ["effort", "medium"]]) {
  const invalidSuggestion = command(suggestionBaseline, "refreshUntouchedSuggestions", {
    sourceRevision: suggestionBaseline.revision,
    updates: [{ exerciseInstanceId: "slot-squat", setId: "squat-set-2", fields: { [field]: value } }],
  }).result;
  assert(Draft.isDomainError(invalidSuggestion) && invalidSuggestion.code === "invalid-suggestion-value",
    `refreshUntouchedSuggestions rejects invalid derived ${field} values`, JSON.stringify(invalidSuggestion));
}
let ownershipDraft = apply(suggestionBaseline, "editSetField", {
  exerciseInstanceId: "slot-squat", setId: "squat-set-2", field: "load", value: "1",
});
ownershipDraft = apply(ownershipDraft, "repeatPreviousSetValues", {
  exerciseInstanceId: "slot-curl", values: [{ ordinal: 1, load: "1", reps: "8", rir: "1" }],
});
ownershipDraft = apply(ownershipDraft, "markWarmup", { exerciseInstanceId: "slot-squat", setId: "squat-set-1" });
ownershipDraft = apply(ownershipDraft, "skipExercise", { exerciseInstanceId: "slot-curl" });
const ownedBeforeRefresh = JSON.stringify(ownershipDraft);
const ownedRefresh = command(ownershipDraft, "refreshUntouchedSuggestions", {
  sourceRevision: ownershipDraft.revision,
  updates: [
    { exerciseInstanceId: "slot-squat", setId: "squat-set-1", fields: { load: "112.5", reps: "9" } },
    { exerciseInstanceId: "slot-squat", setId: "squat-set-2", fields: { load: "112.5", reps: "9" } },
    { exerciseInstanceId: "slot-curl", setId: "curl-set-1", fields: { load: "99", reps: "9" } },
  ],
}).result;
assert(!Draft.isDomainError(ownedRefresh) &&
  ownedRefresh.exercises["slot-squat"].sets["squat-set-2"].edited.load === "1" &&
  ownedRefresh.exercises["slot-squat"].sets["squat-set-1"].role === "warmup" &&
  ownedRefresh.exercises["slot-curl"].sets["curl-set-1"].edited.load === "1" &&
  JSON.stringify(ownershipDraft) === ownedBeforeRefresh,
  "refreshUntouchedSuggestions preserves explicit, warmup, and skipped ownership");

console.log("\nClosed command transitions and correction semantics");
let draft = initial;
const originalBytes = JSON.stringify(draft);
draft = apply(draft, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "load", value: "55" });
assert(JSON.stringify(initial) === originalBytes && initial.revision === 0, "reduce never mutates its input aggregate");
assert(draft.revision === 1 && draft.exercises["slot-squat"].sets["squat-set-1"].edited.load === "55" &&
  draft.exercises["slot-squat"].sets["squat-set-1"].touched.load, "editSetField records exact field text and touch state");

draft = apply(draft, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "reps", value: "10" });
draft = apply(draft, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "rir", value: "2" });
draft = apply(draft, "completeSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", completedAt: "2026-08-15T10:05:00.000Z" });
assert(draft.exercises["slot-squat"].sets["squat-set-1"].completion.completedAt.endsWith(".000Z"), "completeSet commits a saveable set with caller time");
draft = apply(draft, "uncommitSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-1" });
assert(draft.exercises["slot-squat"].sets["squat-set-1"].completion === "pending" &&
  draft.exercises["slot-squat"].sets["squat-set-1"].edited.load === "55", "uncommitSet retains corrected values and touches");
draft = apply(draft, "completeSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", completedAt: "2026-08-15T10:06:00.000Z" });

draft = apply(draft, "markWarmup", { exerciseInstanceId: "slot-squat", setId: "squat-set-2" });
assert(draft.exercises["slot-squat"].sets["squat-set-2"].role === "warmup", "markWarmup changes only the explicit set role");
draft = apply(draft, "markWorking", { exerciseInstanceId: "slot-squat", setId: "squat-set-2" });
assert(draft.exercises["slot-squat"].sets["squat-set-2"].role === "working", "markWorking reverses the role without changing values");
draft = apply(draft, "markWarmup", { exerciseInstanceId: "slot-squat", setId: "squat-set-2" });

const beforeSkip = JSON.stringify(draft.exercises["slot-curl"]);
draft = apply(draft, "skipExercise", { exerciseInstanceId: "slot-curl" });
draft = apply(draft, "restoreExercise", { exerciseInstanceId: "slot-curl" });
assert(JSON.stringify(draft.exercises["slot-curl"]) === beforeSkip,
  "skip and restore preserve the complete exercise subtree");

// Owner decision 2026-11-04: a lift hidden by Trim is marked as trimmed, on the draft, so it survives a reload; a manual
// skip carries no reason, and restoring clears it. History rows keep their meaning: a skipped lift records nothing.
{
  let trimmed = apply(draft, "skipExercise", { exerciseInstanceId: "slot-curl", reason: "trim" });
  assert(trimmed.exercises["slot-curl"].status === "skipped" && trimmed.exercises["slot-curl"].skipReason === "trim",
    "a Trim skip records why it was hidden", JSON.stringify(trimmed.exercises["slot-curl"].skipReason));
  assert(Draft.validate(trimmed).ok, "a draft with a trimmed lift validates", JSON.stringify(Draft.validate(trimmed).issues));
  const reread = JSON.parse(JSON.stringify(trimmed));
  assert(Draft.validate(reread).ok && reread.exercises["slot-curl"].skipReason === "trim", "the reason survives a stored round trip");
  const manual = apply(draft, "skipExercise", { exerciseInstanceId: "slot-curl" });
  assert(!Object.prototype.hasOwnProperty.call(manual.exercises["slot-curl"], "skipReason"), "a manual skip carries no reason");
  const retrimmedManual = apply(trimmed, "skipExercise", { exerciseInstanceId: "slot-curl" });
  assert(!Object.prototype.hasOwnProperty.call(retrimmedManual.exercises["slot-curl"], "skipReason"), "skipping by hand replaces a trim reason");
  const restored = apply(trimmed, "restoreExercise", { exerciseInstanceId: "slot-curl" });
  assert(JSON.stringify(restored.exercises["slot-curl"]) === beforeSkip, "restoring a trimmed lift clears its reason and returns the subtree whole");
  const bad = structuredClone(trimmed); bad.exercises["slot-curl"].skipReason = "unknown";
  assert(!Draft.validate(bad).ok, "unknown skip reasons are refused");
  const activeWithReason = structuredClone(trimmed); activeWithReason.exercises["slot-curl"].status = "active";
  assert(!Draft.validate(activeWithReason).ok, "an active lift carries no skip reason");
}

const replacement = {
  exerciseInstanceId: "replacement-pulldown-051",
  sourceExerciseId: "pd_mc",
  libraryId: "pd_mc",
  displayName: "Lat pulldown",
  primary: "Lats",
  secondary: "Biceps,Forearms",
};
const beforeSubstitution = JSON.stringify(draft.exercises["slot-squat"].sets);
draft = apply(draft, "substituteExercise", {
  exerciseInstanceId: "slot-squat",
  replacement,
  selectedAt: "2026-08-15T10:07:00.000Z",
});
assert(draft.exercises["slot-squat"].substitution.original.sourceExerciseId === "source-squat" &&
  draft.exercises["slot-squat"].substitution.replacement.libraryId === "pd_mc", "substitution snapshots distinct original and performed provenance");
const reusedIdentity = command(draft, "substituteExercise", {
  exerciseInstanceId: "slot-squat",
  replacement: { ...replacement, exerciseInstanceId: "slot-curl" },
  selectedAt: "2026-08-15T10:07:30.000Z",
}).result;
assert(reusedIdentity.code === "substitution-identity-in-use", "substitution cannot reuse another active exercise's historical identity");
draft = apply(draft, "restoreOriginalExercise", { exerciseInstanceId: "slot-squat" });
assert(draft.exercises["slot-squat"].substitution === null && JSON.stringify(draft.exercises["slot-squat"].sets) === beforeSubstitution,
  "restoreOriginalExercise retains every set value and identity");
draft = apply(draft, "substituteExercise", {
  exerciseInstanceId: "slot-squat",
  replacement,
  selectedAt: "2026-08-15T10:08:00.000Z",
});

draft = apply(draft, "repeatPreviousSetValues", {
  exerciseInstanceId: "slot-curl",
  values: [{ ordinal: 1, load: 35, reps: 12, rir: 2 }],
});
const repeated = draft.exercises["slot-curl"].sets["curl-set-1"];
assert(same(repeated.edited, { load: "35", reps: "12", rir: "2", effort: null }) &&
  repeated.completion === "pending" && repeated.touched.load && repeated.touched.reps && repeated.touched.effort,
  "repeatPreviousSetValues copies caller-supplied previous-session values as edits without completion", JSON.stringify(repeated));

draft = apply(draft, "setExerciseNotes", { exerciseInstanceId: "slot-squat", value: "Rack 7, shoulder blades down." });
draft = apply(draft, "setSessionNotes", { value: "Plan 051 parity session" });
draft = apply(draft, "setBodyweight", { value: "82.5" });
draft = apply(draft, "setSessionDate", { value: "2026-08-16" });
draft = apply(draft, "selectExercise", { exerciseInstanceId: "slot-curl" });
assert(draft.session.notes.includes("parity") && draft.session.bodyweight === "82.5" &&
  draft.program.scheduleDate === "2026-08-16" && draft.session.selectedExerciseId === "slot-curl" &&
  same(draft.session.contextTouched, { day: false, date: true, sessionNotes: true, bodyweight: true }),
  "session metadata commands retain explicit intent, including after values are later cleared");
draft = apply(draft, "setSessionNotes", { value: "" });
draft = apply(draft, "setBodyweight", { value: "" });
draft = apply(draft, "setSessionDate", { value: "" });
assert(draft.session.notes === "" && draft.session.bodyweight === "" && draft.program.scheduleDate === "" &&
  same(draft.session.contextTouched, { day: false, date: true, sessionNotes: true, bodyweight: true }),
  "clearing touched session values preserves their durable intent markers");

const setOrderBeforeReorder = draft.exerciseOrder.map((id) =>
  [id, draft.exercises[id].setOrder.slice(), JSON.stringify(draft.exercises[id].sets), draft.exercises[id].programmed.order]);
draft = apply(draft, "reorderExercises", { exerciseOrder: ["slot-curl", "slot-squat"] });
assert(same(draft.exerciseOrder, ["slot-curl", "slot-squat"]) && setOrderBeforeReorder.every(([id, order, sets, programmedOrder]) =>
  same(draft.exercises[id].setOrder, order) && JSON.stringify(draft.exercises[id].sets) === sets &&
  draft.exercises[id].programmed.order === programmedOrder), "exercise reorder preserves programmed snapshots, set order, and content");

const finishStep = command(draft, "beginFinish");
const finishing = finishStep.result;
assert(finishing.session.status === "finishing", "beginFinish creates a revisioned finish snapshot");
assert(Draft.validateForSave(draft).some((issue) => issue.code === "finish-required") &&
  !Draft.validateForSave(finishing).some((issue) => issue.code === "finish-required"),
  "F0a transition: save validation requires beginFinish before cancellation returns to active");
assert(Draft.reduce(finishing, finishStep.input) === finishing, "replaying the latest operation is idempotent");
const stale = Draft.reduce(finishing, { ...finishStep.input, operationId: "stale-operation", expectedRevision: finishing.revision - 1 });
assert(stale.code === "stale-revision", "a command against an old revision fails closed");
const editWhileFinishing = command(finishing, "setSessionNotes", { value: "must not land" }).result;
assert(editWhileFinishing.code === "finish-in-progress", "ordinary edits cannot mutate an open finish snapshot");
// F0a WF7: replay takes precedence over both revision and finishing-status guards.
assert(Draft.reduce(finishing, { ...finishStep.input, type: "setSessionNotes", expectedRevision: 0, value: "ignored" }) === finishing,
  "F0a WF7 gap: repeated operation id bypasses stale revision and finishing status");
const redundantCancel = apply(fresh(), "cancelFinish");
assert(redundantCancel.session.status === "active" && redundantCancel.revision === fresh().revision + 1,
  "F0a WF7 gap: cancelFinish on active draft increments revision");
// F0a WF1–WF6 and DR1–DR3/DR5 involve the browser coordinator and are outside this module interface.
const activeAgain = apply(finishing, "cancelFinish");
assert(activeAgain.session.status === "active", "cancelFinish reopens the same draft without losing values");
assert(command(activeAgain, "unknownCommand").result.code === "unknown-command", "the reducer rejects commands outside its closed set");
for (const [name, values, code] of [
  ["missing set id", { exerciseInstanceId: "slot-squat", field: "load", value: "5" }, "unknown-set"],
  ["unknown set id", { exerciseInstanceId: "slot-squat", setId: "missing", field: "load", value: "5" }, "unknown-set"],
  ["inherited set key", { exerciseInstanceId: "slot-squat", setId: "toString", field: "load", value: "5" }, "unknown-set"],
  ["inherited exercise key", { exerciseInstanceId: "toString", setId: "missing", field: "load", value: "5" }, "unknown-exercise"],
]) {
  const result = command(activeAgain, "editSetField", values).result;
  assert(result.code === code, `${name} returns a domain error instead of throwing`, JSON.stringify(result));
}
for (const [type, values] of [
  ["completeSet", { completedAt: "2026-08-15T10:30:00.000Z" }],
  ["uncommitSet", {}],
  ["markWarmup", {}],
  ["markWorking", {}],
]) {
  const result = command(activeAgain, type, {
    exerciseInstanceId: "slot-squat",
    setId: "toString",
    ...values,
  }).result;
  assert(result.code === "unknown-set", `${type} rejects an inherited set key without throwing`, JSON.stringify(result));
}
const inheritedRepeat = command(activeAgain, "repeatPreviousSetValues", {
  exerciseInstanceId: "slot-squat",
  values: [{ setId: "toString", load: 50 }],
}).result;
assert(inheritedRepeat.code === "unknown-set", "repeatPreviousSetValues rejects an inherited set key without throwing", JSON.stringify(inheritedRepeat));

console.log("\nDraft validity remains distinct from save readiness");
let invalidText = fresh();
invalidText = apply(invalidText, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "load", value: "1e3" });
invalidText = apply(invalidText, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "reps", value: "" });
assert(Draft.validate(invalidText).ok && Draft.parse(JSON.stringify(invalidText)).kind === "valid", "blank and invalid numeric text remains a valid reloadable draft");
assert(Draft.validateForSave(apply(invalidText, "beginFinish")).some((issue) => issue.code === "invalid-load") &&
  Draft.validateForSave(apply(invalidText, "beginFinish")).some((issue) => issue.code === "invalid-reps"), "save validation rejects exponent load and blank reps without clearing them");

function saveIssueFor(load) {
  let candidate = fresh();
  candidate = apply(candidate, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "load", value: load });
  candidate = apply(candidate, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "reps", value: "8" });
  candidate = apply(candidate, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "rir", value: "2" });
  candidate = apply(candidate, "beginFinish");
  return Draft.validateForSave(candidate);
}
assert(!saveIssueFor("1000").some((issue) => issue.code === "invalid-load"), "the inclusive 1000 kg load boundary remains saveable");
for (const value of ["1000.1", "1e3", "1,5", ".5", "-5", "0"]) {
  assert(saveIssueFor(value).some((issue) => issue.code === "invalid-load"), `load grammar rejects ${JSON.stringify(value)}`);
}

let badDate = fresh();
badDate = apply(badDate, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "load", value: "50" });
badDate = apply(badDate, "setSessionDate", { value: "2026-02-30" });
badDate = apply(badDate, "setBodyweight", { value: "-1" });
badDate = apply(badDate, "beginFinish");
assert(Draft.validateForSave(badDate).some((issue) => issue.code === "invalid-date") &&
  Draft.validateForSave(badDate).some((issue) => issue.code === "invalid-bodyweight"), "invalid editable date and bodyweight remain recoverable but block save");
let blankDate = fresh();
blankDate = apply(blankDate, "setSessionDate", { value: "" });
assert(Draft.validate(blankDate).ok && Draft.parse(JSON.stringify(blankDate)).kind === "valid", "a blank edited date remains a valid reloadable draft");
blankDate = apply(blankDate, "beginFinish");
assert(Draft.validateForSave(blankDate).some((issue) => issue.code === "invalid-date"), "a blank edited date blocks save at the boundary");

let effortDraft = fresh({ rirMode: "effort" });
effortDraft = apply(effortDraft, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "effort", value: "max" });
effortDraft = apply(effortDraft, "completeSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", completedAt: "2026-08-15T10:00:00.000Z" });
effortDraft = apply(effortDraft, "beginFinish");
const effortRows = Draft.toHistoryRows(effortDraft, "2026-08-15T11:00:00.000Z");
assert(effortRows[0].rir === 0, "effort mode compiles its locale-neutral value to current numeric History RIR");

console.log("\nEffort provenance (Plan 077 PR 1, OD-1)");
{
  const at = { exerciseInstanceId: "slot-squat", setId: "squat-set-1", completedAt: "2026-08-15T10:00:00.000Z" };
  // An untouched effort-mode set logs the value its field shows: completion materialises it and says it was a prefill.
  let prefilled = fresh({ rirMode: "effort" });
  prefilled = apply(prefilled, "completeSet", { ...at, prefill: { field: "effort", value: "hard" } });
  const pset = prefilled.exercises["slot-squat"].sets["squat-set-1"];
  assert(pset.edited.effort === "hard" && pset.completion.effortSource === "prefilled",
    "completing an untouched effort-mode set materialises the shown effort and records effortSource prefilled", JSON.stringify(pset));
  // A label the lifter chose is effort; a chosen number is reps_left.
  let label = fresh({ rirMode: "effort" });
  label = apply(label, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "effort", value: "max" });
  label = apply(label, "completeSet", { ...at, prefill: { field: "effort", value: "hard" } });
  const lset = label.exercises["slot-squat"].sets["squat-set-1"];
  assert(lset.edited.effort === "max" && lset.completion.effortSource === "effort", "a chosen label records effortSource effort and keeps the lifter's value over the prefill", JSON.stringify(lset));
  let typed = fresh();
  typed = apply(typed, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "rir", value: "1" });
  typed = apply(typed, "completeSet", at);
  assert(typed.exercises["slot-squat"].sets["squat-set-1"].completion.effortSource === "reps_left", "a numeric chip records effortSource reps_left");
  let floor = fresh();
  floor = apply(floor, "editSetField", { ...at, field: "rir", value: "5" });
  floor = apply(floor, "completeSet", at);
  assert(floor.exercises["slot-squat"].sets["squat-set-1"].completion.effortSource === "reps_left_5plus", "5+ records its floor provenance");
  // Untouched in numeric mode with no prefill passed: the programmed target is what the field showed.
  let target = fresh();
  target = apply(target, "completeSet", at);
  const tset = target.exercises["slot-squat"].sets["squat-set-1"];
  assert(tset.edited.rir === "2" && tset.completion.effortSource === "prefilled", "an untouched numeric set materialises its target RIR as a prefill", JSON.stringify(tset));
  // Uncommitting a prefilled set returns it to untouched, so logging it again is still a prefill.
  let again = apply(prefilled, "uncommitSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-1" });
  assert(again.exercises["slot-squat"].sets["squat-set-1"].touched.effort === false, "uncommitting a prefilled set leaves its effort untouched");
  again = apply(again, "completeSet", { ...at, prefill: { field: "effort", value: "hard" } });
  assert(again.exercises["slot-squat"].sets["squat-set-1"].completion.effortSource === "prefilled", "re-logging it records prefilled again");
  // History rows carry the source.
  let finished = apply(prefilled, "beginFinish");
  const provRows = Draft.toHistoryRows(finished, "2026-08-15T11:00:00.000Z");
  assert(!Draft.isDomainError(provRows) && provRows[0].effortSource === "prefilled" && provRows[0].rir === 1, "toHistoryRows emits effortSource beside the mapped RIR", JSON.stringify(provRows[0]));
  const typedRows = Draft.toHistoryRows(apply(typed, "beginFinish"), "2026-08-15T11:00:00.000Z");
  assert(!Draft.isDomainError(typedRows) && typedRows[0].effortSource === "reps_left", "a numeric row says reps_left");
  // A draft from before PR 1: its completed set has no source, it still validates and finishes, and its row has no key.
  const legacy = JSON.parse(JSON.stringify(typed));
  delete legacy.exercises["slot-squat"].sets["squat-set-1"].completion.effortSource;
  const legacyParsed = Draft.parse(JSON.stringify(legacy));
  assert(legacyParsed.kind === "valid", "a pre-PR draft without completion.effortSource still parses", JSON.stringify(legacyParsed.issues || ""));
  const legacyRows = Draft.toHistoryRows(apply(legacyParsed.draft, "beginFinish"), "2026-08-15T11:00:00.000Z");
  assert(!Draft.isDomainError(legacyRows) && !Object.hasOwn(legacyRows[0], "effortSource"), "a pre-PR completed set saves without effortSource: nothing is fabricated", JSON.stringify(legacyRows[0]));
  // Validation: only the enum.
  for (const value of ["rir", "effort", "reps_left", "reps_left_3plus", "reps_left_5plus", "unsure", "prefilled", "failure"]) {
    const withSource = JSON.parse(JSON.stringify(typed));
    withSource.exercises["slot-squat"].sets["squat-set-1"].completion.effortSource = value;
    assert(Draft.validate(withSource).ok, `completion.effortSource ${value} validates`);
  }
  const unknown = JSON.parse(JSON.stringify(typed));
  unknown.exercises["slot-squat"].sets["squat-set-1"].completion.effortSource = "x";
  assert(!Draft.validate(unknown).ok, "an unknown completion.effortSource is refused");
  assert(Array.isArray(Draft.EFFORT_SOURCES) && Draft.EFFORT_SOURCES.length === 8, "the enum is exported for the app and the contract", String(Draft.EFFORT_SOURCES));
}

console.log("\nMax sets (Plan 077 PR 3, OD-7 and OD-17)");
{
  const s1 = { exerciseInstanceId: "slot-squat", setId: "squat-set-1" };
  const s2 = { exerciseInstanceId: "slot-squat", setId: "squat-set-2" };
  const guess = { v: 1, predictedReps: 10, predictionEdited: false, prefillBasis: "reps_rir" };
  const ready = (options) => {
    let draft = fresh(options);
    draft = apply(draft, "editSetField", { ...s1, field: "reps", value: "9" });
    draft = apply(draft, "editSetField", { ...s1, field: options?.rirMode === "effort" ? "effort" : "rir", value: options?.rirMode === "effort" ? "hard" : "2" });
    draft = apply(draft, "completeSet", { ...s1, completedAt: "2026-08-15T10:00:00.000Z" });
    return apply(draft, "editSetField", { ...s2, field: "load", value: "50" });
  };
  // The last set taken to failure at the load of the set before: RIR 0, source failure, the guess beside it.
  let max = apply(ready(), "startMaxSet", { ...s2, calibration: guess });
  assert(same(max.exercises["slot-squat"].sets["squat-set-2"].calibration, guess), "startMaxSet holds the guess on the pending set");
  max = apply(max, "editSetField", { ...s2, field: "reps", value: "12" });
  max = apply(max, "completeSet", { ...s2, completedAt: "2026-08-15T10:05:00.000Z", prefill: { field: "rir", value: "1" } });
  const mset = max.exercises["slot-squat"].sets["squat-set-2"];
  assert(mset.edited.rir === "0" && mset.completion.effortSource === "failure", "a max set logs 0 reps left with effortSource failure, over any prefill", JSON.stringify(mset));
  const maxRows = Draft.toHistoryRows(apply(max, "beginFinish"), "2026-08-15T11:00:00.000Z");
  assert(!Draft.isDomainError(maxRows) && maxRows[1].rir === 0 && maxRows[1].reps === 12 && maxRows[1].effortSource === "failure" &&
    same(maxRows[1].calibration, guess) && !Object.hasOwn(maxRows[0], "calibration"),
    "its History row is a normal 0-RIR set with the guess stored as calibration", JSON.stringify(maxRows));
  // Effort mode logs Max; uncommitting and logging again keeps it a max set.
  let word = apply(ready({ rirMode: "effort" }), "startMaxSet", { ...s2, calibration: guess });
  word = apply(word, "completeSet", { ...s2, completedAt: "2026-08-15T10:05:00.000Z", prefill: { field: "effort", value: "hard" } });
  word = apply(word, "uncommitSet", s2);
  word = apply(word, "completeSet", { ...s2, completedAt: "2026-08-15T10:06:00.000Z" });
  const wset = word.exercises["slot-squat"].sets["squat-set-2"];
  assert(wset.edited.effort === "max" && wset.completion.effortSource === "failure" && !!wset.calibration,
    "in effort mode it logs Max, and re-logging after an edit keeps it a max set", JSON.stringify(wset));
  // Another load, or another effort, makes it a normal set (OD-17).
  let moved = apply(ready(), "startMaxSet", { ...s2, calibration: guess });
  moved = apply(moved, "editSetField", { ...s2, field: "load", value: "52.5" });
  moved = apply(moved, "completeSet", { ...s2, completedAt: "2026-08-15T10:05:00.000Z" });
  assert(!moved.exercises["slot-squat"].sets["squat-set-2"].calibration &&
    moved.exercises["slot-squat"].sets["squat-set-2"].completion.effortSource !== "failure", "a max set at a different load saves as a normal set");
  let eased = apply(ready(), "startMaxSet", { ...s2, calibration: guess });
  eased = apply(eased, "editSetField", { ...s2, field: "rir", value: "2" });
  assert(!eased.exercises["slot-squat"].sets["squat-set-2"].calibration, "logging reps left other than 0 cancels the max set");
  let zero = apply(ready(), "startMaxSet", { ...s2, calibration: guess });
  zero = apply(zero, "editSetField", { ...s2, field: "rir", value: "0" });
  assert(!!zero.exercises["slot-squat"].sets["squat-set-2"].calibration, "an explicit 0 keeps it");
  // Cancelling, and the guards.
  const cancelled = apply(apply(ready(), "startMaxSet", { ...s2, calibration: guess }), "cancelMaxSet", s2);
  assert(!Object.hasOwn(cancelled.exercises["slot-squat"].sets["squat-set-2"], "calibration"), "cancelMaxSet removes the guess");
  assert(Draft.isDomainError(command(ready(), "startMaxSet", { ...s1, calibration: guess }).result), "a logged set can't become a max set");
  for (const bad of [{ ...guess, predictedReps: 0 }, { ...guess, predictedReps: 31 }, { ...guess, predictedReps: 2.5 },
    { ...guess, v: 2 }, { ...guess, prefillBasis: "x" }, { ...guess, predictionEdited: "no" }, { ...guess, extra: 1 }]) {
    assert(Draft.isDomainError(command(ready(), "startMaxSet", { ...s2, calibration: bad }).result), `startMaxSet refuses ${JSON.stringify(bad)}`);
  }
  const corrupt = JSON.parse(JSON.stringify(max));
  corrupt.exercises["slot-squat"].sets["squat-set-2"].calibration.predictedReps = "10";
  assert(!Draft.validate(corrupt).ok, "a draft with a malformed calibration is refused");
  assert(Draft.validCalibration(guess) && !Draft.validCalibration(null), "validCalibration is exported for the app and the contract");
}

console.log("\nEffort stages (Plan 077 PR 2, OD-2 to OD-5)");
{
  const at = { exerciseInstanceId: "slot-squat", setId: "squat-set-1", completedAt: "2026-08-15T10:00:00.000Z" };
  const logWith = (mode, field, value) => {
    let d = fresh({ rirMode: mode });
    d = apply(d, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field, value });
    d = apply(d, "completeSet", at);
    const set = d.exercises["slot-squat"].sets["squat-set-1"];
    const rows = Draft.toHistoryRows(apply(d, "beginFinish"), "2026-08-15T11:00:00.000Z");
    return { set, row: Draft.isDomainError(rows) ? rows : rows[0] };
  };
  // Stage B tokens save with their RIR and say they were reps left.
  for (const [token, rir, source] of [["r0", 0, "reps_left"], ["r1", 1, "reps_left"], ["r2", 2, "reps_left"], ["r3p", 3, "reps_left_3plus"]]) {
    const { set, row } = logWith("effort", "effort", token);
    assert(set.completion.effortSource === source && row.rir === rir && row.effortSource === source,
      `stage-B ${token} saves rir ${rir} with effortSource ${source}`, JSON.stringify({ completion: set.completion, row }));
  }
  // "Not sure" is unknown effort: rir null, in either mode.
  for (const mode of ["effort", "numeric"]) {
    const { set, row } = logWith(mode, "effort", "unsure");
    assert(set.completion.effortSource === "unsure" && row.rir === null && row.effortSource === "unsure",
      `"Not sure" in ${mode} mode saves rir null with effortSource unsure`, JSON.stringify({ completion: set.completion, row }));
  }
  // An edit of one vocabulary clears the other on that set (OD-5).
  let both = fresh({ rirMode: "effort" });
  both = apply(both, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "effort", value: "hard" });
  both = apply(both, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "rir", value: "2" });
  const bset = both.exercises["slot-squat"].sets["squat-set-1"];
  assert(bset.edited.rir === "2" && bset.edited.effort == null, "a rir edit clears the set's effort word", JSON.stringify(bset.edited));
  both = apply(both, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "effort", value: "r1" });
  assert(both.exercises["slot-squat"].sets["squat-set-1"].edited.rir == null, "an effort edit clears the set's number");
  // Switching mode mid-workout: completed sets keep value and source, a touched pending set keeps its edit, an
  // untouched pending set takes the new mode's prefill.
  let mid = fresh();
  mid = apply(mid, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "rir", value: "1" });
  mid = apply(mid, "completeSet", at);
  mid = apply(mid, "editSetField", { exerciseInstanceId: "slot-curl", setId: mid.exercises["slot-curl"].setOrder[0], field: "rir", value: "3" });
  mid = apply(mid, "setRirMode", { value: "effort" });
  assert(mid.program.rirMode === "effort", "setRirMode switches the workout's mode");
  const done = mid.exercises["slot-squat"].sets["squat-set-1"];
  assert(done.edited.rir === "1" && done.completion.effortSource === "reps_left", "a completed set keeps its value and source across the switch", JSON.stringify(done));
  const curlId = mid.exercises["slot-curl"].setOrder[0];
  mid = apply(mid, "completeSet", { exerciseInstanceId: "slot-curl", setId: curlId, completedAt: "2026-08-15T10:10:00.000Z" });
  const curl = mid.exercises["slot-curl"].sets[curlId];
  assert(curl.edited.rir === "3" && curl.completion.effortSource === "reps_left", "a pending set edited before the switch keeps its edit and logs as reps_left", JSON.stringify(curl));
  mid = apply(mid, "completeSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-2", completedAt: "2026-08-15T10:12:00.000Z", prefill: { field: "effort", value: "r2" } });
  const second = mid.exercises["slot-squat"].sets["squat-set-2"];
  assert(second.edited.effort === "r2" && second.completion.effortSource === "prefilled", "an untouched pending set takes the new mode's prefill", JSON.stringify(second));
  const midRows = Draft.toHistoryRows(apply(mid, "beginFinish"), "2026-08-15T11:00:00.000Z");
  assert(!Draft.isDomainError(midRows) && midRows.map((row) => row.rir).join() === "1,2,3", "History reads each set from its own field", JSON.stringify(Draft.isDomainError(midRows) ? midRows : midRows.map((row) => [row.set, row.rir, row.effortSource])));
  const badMode = fresh();
  assert(Draft.isDomainError(command(badMode, "setRirMode", { value: "loud" }).result), "setRirMode refuses an unknown mode");
}

console.log("\nWas the last rep slow? (Plan 077 PR 4, OD-25)");
{
  const at = { exerciseInstanceId: "slot-squat", setId: "squat-set-1" };
  let d = fresh();
  d = apply(d, "editSetField", { ...at, field: "rir", value: "1" });
  assert(Draft.isDomainError(command(d, "setLastRepSlow", { ...at, value: true }).result), "a pending set takes no answer");
  d = apply(d, "completeSet", { ...at, completedAt: "2026-08-15T10:00:00.000Z" });
  d = apply(d, "setLastRepSlow", { ...at, value: true });
  assert(d.exercises["slot-squat"].sets["squat-set-1"].completion.lastRepSlow === true, "an answer is stored on the completed set");
  for (const bad of ["yes", 1, undefined]) {
    assert(Draft.isDomainError(command(d, "setLastRepSlow", { ...at, value: bad }).result), `setLastRepSlow refuses ${JSON.stringify(bad)}`);
  }
  let both = apply(d, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-2", field: "rir", value: "2" });
  both = apply(both, "completeSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-2", completedAt: "2026-08-15T10:05:00.000Z" });
  const rows = Draft.toHistoryRows(apply(both, "beginFinish"), "2026-08-15T11:00:00.000Z");
  assert(!Draft.isDomainError(rows) && rows.length >= 2 && rows[0].lastRepSlow === true && !("lastRepSlow" in rows[1]),
    "the row carries the answer; an unanswered set's row has no key", Draft.isDomainError(rows) ? rows : rows.slice(0, 2));
  const cleared = apply(d, "setLastRepSlow", { ...at, value: null });
  assert(!("lastRepSlow" in cleared.exercises["slot-squat"].sets["squat-set-1"].completion), "null clears the answer");
  const tampered = JSON.parse(JSON.stringify(d));
  tampered.exercises["slot-squat"].sets["squat-set-1"].completion.lastRepSlow = "yes";
  assert(!Draft.validate(tampered).ok, "validation refuses a non-boolean answer");
}

console.log("\nDeterministic current-meaning History compilation");
let historyDraft = fresh();
historyDraft = apply(historyDraft, "substituteExercise", { exerciseInstanceId: "slot-squat", replacement, selectedAt: "2026-08-15T10:19:00.000Z" });
historyDraft = apply(historyDraft, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "load", value: "55" });
historyDraft = apply(historyDraft, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "reps", value: "10" });
historyDraft = apply(historyDraft, "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "rir", value: "2" });
historyDraft = apply(historyDraft, "completeSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", completedAt: "2026-08-15T10:20:00.000Z" });
historyDraft = apply(historyDraft, "markWarmup", { exerciseInstanceId: "slot-squat", setId: "squat-set-2" });
historyDraft = apply(historyDraft, "repeatPreviousSetValues", { exerciseInstanceId: "slot-curl", values: [{ ordinal: 1, load: 35, reps: 12, rir: 2 }] });
historyDraft = apply(historyDraft, "setExerciseNotes", { exerciseInstanceId: "slot-squat", value: "Rack 7, shoulder blades down." });
historyDraft = apply(historyDraft, "setSessionNotes", { value: "  Plan 051 parity session  " });
historyDraft = apply(historyDraft, "setBodyweight", { value: "82.5" });
historyDraft = apply(historyDraft, "beginFinish");
const rows = Draft.toHistoryRows(historyDraft, "2026-08-15T11:00:00.000Z");
const rowsAgain = Draft.toHistoryRows(historyDraft, "2026-08-15T11:00:00.000Z");
assert(!Draft.isDomainError(rows) && same(rows, rowsAgain), "toHistoryRows is deterministic and does not mutate its finish snapshot");
assert(rows.length === 3 && rows[0].exerciseId === "slot-squat" && rows[0].name === "Hack squat" &&
  rows[0].performedName === "Lat pulldown" && rows[0].performedLibraryId === "pd_mc" &&
  rows[0].primary === "Quads" && rows[0].performedPrimary === "Lats", "History rows preserve original slot and performed substitution provenance");
assert(rows[1].warmup === true && rows[2].exerciseId === "slot-curl" && rows[2].performedMovementId === "slot:slot-curl",
  "History includes explicit warm-ups and touched incomplete sets with fallback performed identity");
assert(rows.every((row) => row.day === "Day 1" && row.exerciseId !== "source-squat" &&
  row.notes === "Plan 051 parity session" && row.bodyweight === 82.5 && row.session === "draft-051"),
  "History uses display day, actual program-slot identity, trimmed notes, and stable draft identity");

console.log("\nMetric compositions without repetitions carry no flat rep range");
{
  const replessSource = "1a35c6f170d88025a7a1f34e94c394c5";
  const context = metricProgramContext(replessSource, "repless-slot");
  const [exercise] = context.exercises;
  exercise.minReps = null;
  exercise.maxReps = null;
  for (const spec of exercise.programmedSets) {
    delete spec.suggestedReps;
    spec.minReps = null;
    spec.maxReps = null;
  }
  const created = Draft.create(context, { ...sessionSelection(), draftId: "repless-draft", selectedExerciseId: "repless-slot" }, {});
  assert(!Draft.isDomainError(created) && created.exercises["repless-slot"].programmed.minReps == null &&
    created.exercises["repless-slot"].programmed.maxReps == null,
    "a source-catalog weight + per-side distance movement creates a draft without inventing a rep range", JSON.stringify(created));
  const legacy = programContext();
  legacy.exercises[0].minReps = null;
  legacy.exercises[0].maxReps = null;
  const rejected = Draft.create(legacy, sessionSelection(), {});
  assert(Draft.isDomainError(rejected), "a legacy flat exercise without metric definitions still requires its rep range", JSON.stringify(rejected));
  const half = metricProgramContext(replessSource, "repless-half");
  half.exercises[0].minReps = null;
  for (const spec of half.exercises[0].programmedSets) { delete spec.suggestedReps; spec.minReps = null; spec.maxReps = null; }
  const halfResult = Draft.create(half, { ...sessionSelection(), draftId: "repless-half-draft", selectedExerciseId: "repless-half" }, {});
  assert(Draft.isDomainError(halfResult), "a metric-backed exercise cannot carry half a flat rep range", JSON.stringify(halfResult));
}

console.log("\nModule consumers without the page catalog loader validate metric drafts");
{
  // The install-transfer Worker loads this module with no browser globals.
  const created = Draft.create(metricProgramContext("1a15c6f170d88074b3d4e1548e32c508", "worker-slot"),
    { ...sessionSelection(), draftId: "worker-draft", selectedExerciseId: "worker-slot" }, {});
  const { spawnSync } = await import("node:child_process");
  const probe = spawnSync(process.execPath, ["-e", `
    const Draft = require(${JSON.stringify(require.resolve("../workout-draft.js"))});
    const input = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const result = Draft.validate(input);
    process.stdout.write(JSON.stringify({ global: typeof globalThis.RepForgeExerciseCatalog, ok: !!result?.ok, issues: result?.issues?.slice(0, 3) }));
  `], { input: JSON.stringify(created), encoding: "utf8" });
  const outcome = JSON.parse(probe.stdout || "{}");
  assert(!Draft.isDomainError(created) && outcome.global === "undefined" && outcome.ok === true,
    "a metric draft validates through the module alone, without RepForgeExerciseCatalog", probe.stdout + probe.stderr);
}

console.log("\nHistory rows record whether bodyweight contributed to the load");
{
  const rowFor = (sourceId, bodyweight) => {
    let draft = Draft.create(metricProgramContext(sourceId, "bw-slot"), { ...sessionSelection(), draftId: `bw-${sourceId}-${bodyweight}`, selectedExerciseId: "bw-slot" }, {});
    const metricIds = rawExercise(sourceId).exerciseMetrics;
    for (const [index, metricId] of metricIds.entries()) {
      draft = apply(draft, "editMetricValue", { exerciseInstanceId: "bw-slot", setId: "bw-slot-set-1", metricId, value: index === 0 ? "8" : "20" });
    }
    draft = apply(draft, "editSetField", { exerciseInstanceId: "bw-slot", setId: "bw-slot-set-1", field: "rir", value: "2" });
    draft = apply(draft, "completeSet", { exerciseInstanceId: "bw-slot", setId: "bw-slot-set-1", completedAt: "2026-08-15T10:30:00.000Z" });
    if (bodyweight != null) draft = apply(draft, "setBodyweight", { value: String(bodyweight) });
    draft = apply(draft, "beginFinish");
    return Draft.toHistoryRows(draft, "2026-08-15T11:00:00.000Z")[0];
  };
  const assisted = "2a95c6f170d8805e8b27cb88e703eac7";
  const external = "1a15c6f170d88074b3d4e1548e32c508";
  assert(rowFor(assisted, 82.5)?.loadingContext?.bodyweightContributionEnabled === true,
    "a bodyweight-loaded movement with a session bodyweight records the contribution as enabled");
  assert(rowFor(assisted, null)?.loadingContext?.bodyweightContributionEnabled === false,
    "without a session bodyweight the contribution is recorded as not applied");
  assert(rowFor(external, 82.5)?.loadingContext?.bodyweightContributionEnabled === false,
    "a movement with no bodyweight coefficient records no contribution");
}

console.log("\nMetric-aware substitution preserves completed work and reprograms only untouched sets");
const originalMetricSource = "2a15c6f170d88066b38fd65f8757716f";
const replacementMetricSource = "2aa5c6f170d880c08fcbf27e03a0e2dc";
const originalMetricIds = rawExercise(originalMetricSource).exerciseMetrics;
const replacementMetricIds = rawExercise(replacementMetricSource).exerciseMetrics;
const metricSlotId = "metric-slot";
const metricDraftId = "metric-swap-draft";
const makeMetricDraft = () => Draft.create(metricProgramContext(originalMetricSource, metricSlotId), {
  ...sessionSelection(),
  draftId: metricDraftId,
  selectedExerciseId: metricSlotId,
}, {});
const metricOriginal = rawExercise(originalMetricSource);
const metricReplacement = rawExercise(replacementMetricSource);
const replacementSnapshot = {
  exerciseInstanceId: "replacement-metric-movement",
  sourceExerciseId: replacementMetricSource,
  libraryId: replacementMetricSource,
  displayName: metricReplacement.name,
  primary: "Quads",
  secondary: "Glutes",
};
const replacementProgram = metricReplacementProgram(replacementMetricSource);
let sourceBoundDraft = makeMetricDraft();
assert(!Draft.isDomainError(sourceBoundDraft), "metric source creates a complete DraftV2 source context", JSON.stringify(sourceBoundDraft));
{
  const raw = JSON.stringify(Draft.serialize(sourceBoundDraft));
  let rowReads = 0;
  const exercises = new Proxy(rawExerciseCatalog.exercises, {
    get(target, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) rowReads++;
      return Reflect.get(target, key, receiver);
    },
  });
  const catalog = { ...rawExerciseCatalog, exercises };
  const previous = globalThis.RepForgeExerciseCatalog;
  globalThis.RepForgeExerciseCatalog = { snapshot: () => catalog };
  try {
    const first = Draft.parse(raw);
    rowReads = 0;
    const second = Draft.parse(raw);
    assert(first.kind === "valid" && second.kind === "valid" && same(first.draft, second.draft),
      "the indexed lookup preserves raw catalog metric binding on repeated parsing");
    assert(rowReads === 0, "warm draft parsing does not walk the exercise catalog");
  } finally {
    globalThis.RepForgeExerciseCatalog = previous;
  }
}
if (!Draft.isDomainError(sourceBoundDraft)) {
  for (const [index, metricId] of originalMetricIds.entries()) {
    sourceBoundDraft = apply(sourceBoundDraft, "editMetricValue", {
      exerciseInstanceId: metricSlotId,
      setId: `${metricSlotId}-set-1`,
      metricId,
      value: index === 0 ? "12" : "18",
    });
  }
  sourceBoundDraft = apply(sourceBoundDraft, "completeSet", {
    exerciseInstanceId: metricSlotId,
    setId: `${metricSlotId}-set-1`,
    completedAt: "2026-08-15T10:30:00.000Z",
  });
  const swappedCommand = command(sourceBoundDraft, "substituteExercise", {
    exerciseInstanceId: metricSlotId,
    replacement: replacementSnapshot,
    replacementProgram,
    selectedAt: "2026-08-15T10:31:00.000Z",
  });
  assert(!Draft.isDomainError(swappedCommand.result), "a valid source-bound metric replacement is accepted", JSON.stringify(swappedCommand.result));
  if (!Draft.isDomainError(swappedCommand.result)) {
    sourceBoundDraft = swappedCommand.result;
    const slot = sourceBoundDraft.exercises[metricSlotId];
    const completed = slot.sets[`${metricSlotId}-set-1`];
    const pending = slot.sets[`${metricSlotId}-set-2`];
    assert(same(slot.setOrder, [`${metricSlotId}-set-1`, `${metricSlotId}-set-2`]) &&
      same(slot.sets[`${metricSlotId}-set-1`].programmed.metricIds, originalMetricIds) &&
      same(pending.programmed.metricIds, replacementMetricIds),
      "substitution keeps stable set identity, keeps the completed source composition, and applies the replacement composition only to pending sets");
    assert(completed.performed?.libraryId === originalMetricSource &&
      pending.programmed.sourceLibraryId === replacementMetricSource &&
      pending.programmed.loadingConvention === "external" &&
      pending.programmed.loadingModel?.bodyweightCoefficient === metricReplacement.bodyweight &&
      same(pending.programmed.targets, replacementProgram.programmedSets[1].targets),
      "completed movement provenance stays captured while pending prescriptions and loading context switch to the replacement");
    for (const metricId of replacementMetricIds) {
      sourceBoundDraft = apply(sourceBoundDraft, "editMetricValue", {
        exerciseInstanceId: metricSlotId,
        setId: `${metricSlotId}-set-2`,
        metricId,
        value: metricId === replacementMetricIds[0] ? "45" : "8",
      });
    }
    sourceBoundDraft = apply(sourceBoundDraft, "beginFinish");
    const metricRows = Draft.toHistoryRows(sourceBoundDraft, "2026-08-15T11:00:00.000Z");
    const completedRow = metricRows.find(row => row.set === 1);
    const replacementRow = metricRows.find(row => row.set === 2);
    assert(completedRow?.sourceLibraryId === originalMetricSource &&
      completedRow?.performedLibraryId === originalMetricSource &&
      same(completedRow?.metricIds, originalMetricIds) && completedRow?.loadingConvention === "per_side" &&
      completedRow?.loadingModel?.bodyweightCoefficient === metricOriginal.bodyweight,
      "completed History row retains its original source identity, ordered metrics, and loading context");
    assert(replacementRow?.exerciseId === metricSlotId &&
      replacementRow?.sourceLibraryId === replacementMetricSource &&
      replacementRow?.performedLibraryId === replacementMetricSource &&
      same(replacementRow?.metricIds, replacementMetricIds) && replacementRow?.loadingConvention === "external" &&
      replacementRow?.loadingModel?.bodyweightCoefficient === metricReplacement.bodyweight,
      "pending History row uses replacement-bound ordered metrics, performed identity, and exact raw loading coefficient");
  }
}

let touchedPendingDraft = makeMetricDraft();
if (!Draft.isDomainError(touchedPendingDraft)) {
  const completedId = `${metricSlotId}-set-1`;
  for (const [index, metricId] of originalMetricIds.entries()) {
    touchedPendingDraft = apply(touchedPendingDraft, "editMetricValue", {
      exerciseInstanceId: metricSlotId, setId: completedId, metricId, value: index === 0 ? "12" : "18",
    });
  }
  touchedPendingDraft = apply(touchedPendingDraft, "completeSet", {
    exerciseInstanceId: metricSlotId, setId: completedId, completedAt: "2026-08-15T10:31:00.000Z",
  });
  touchedPendingDraft = apply(touchedPendingDraft, "editMetricValue", {
    exerciseInstanceId: metricSlotId,
    setId: `${metricSlotId}-set-2`,
    metricId: originalMetricIds[0],
    value: "13",
  });
  const touchedBeforeSwap = JSON.stringify(touchedPendingDraft);
  const swap = {
    exerciseInstanceId: metricSlotId,
    replacement: replacementSnapshot,
    replacementProgram,
    selectedAt: "2026-08-15T10:32:00.000Z",
  };
  const touchedSwap = command(touchedPendingDraft, "substituteExercise", swap).result;
  assert(Draft.isDomainError(touchedSwap) && touchedSwap.code === "substitution-touched-pending-set" &&
    JSON.stringify(touchedPendingDraft) === touchedBeforeSwap,
    "substitution refuses an affected pending set with lifter-owned metric input");
  const cleared = apply(touchedPendingDraft, "substituteExercise", { ...swap, clearTouchedPending: true });
  const setId = `${metricSlotId}-set-2`, exercise = cleared.exercises[metricSlotId];
  assert(same(exercise.sets[setId].programmed.metricIds, replacementMetricIds) &&
    Object.values(exercise.sets[setId].touched.metrics).every(value => value === false) &&
    exercise.sets[setId].edited.rir === null &&
    same(exercise.sets[completedId], touchedPendingDraft.exercises[metricSlotId].sets[completedId]),
    "Clear and swap resets pending input and preserves the completed set exactly");
  const added = apply(cleared, "addWorkingSet", { exerciseInstanceId: metricSlotId });
  const restored = apply(added, "restoreOriginalExercise", { exerciseInstanceId: metricSlotId });
  const restoredExercise = restored.exercises[metricSlotId];
  assert(same(restoredExercise.sets[setId], touchedPendingDraft.exercises[metricSlotId].sets[setId]) &&
    same(restoredExercise.sets[restoredExercise.setOrder.at(-1)].programmed.metricIds, originalMetricIds),
    "Restore recovers the original pending values and rebinds an extra pending set to the original composition");
}

const invalidMetricBinding = structuredClone(replacementProgram);
invalidMetricBinding.metricIds = [...originalMetricIds];
invalidMetricBinding.metricDefinitions = ExerciseMetrics.definitionsForIds(originalMetricIds).value;
invalidMetricBinding.programmedSets = invalidMetricBinding.programmedSets.map(spec => ({
  ...spec,
  metricDefinitions: invalidMetricBinding.metricDefinitions,
}));
let invalidBindingDraft = makeMetricDraft();
if (!Draft.isDomainError(invalidBindingDraft)) {
  const invalidSwap = command(invalidBindingDraft, "substituteExercise", {
    exerciseInstanceId: metricSlotId,
    replacement: replacementSnapshot,
    replacementProgram: invalidMetricBinding,
    selectedAt: "2026-08-15T10:33:00.000Z",
  }).result;
  assert(Draft.isDomainError(invalidSwap) && invalidSwap.code === "invalid-substitution-program",
    "a valid metric UUID set from the wrong raw source exercise is rejected", JSON.stringify(invalidSwap));
}

console.log("\nProperty checks: immutability, round-trip, and identity preservation");
try {
  fc.assert(fc.property(
    fc.array(fc.record({
      exercise: fc.constantFrom("slot-squat", "slot-curl"),
      load: fc.integer({ min: 1, max: 1000 }),
      reps: fc.integer({ min: 1, max: 30 }),
      rir: fc.integer({ min: 0, max: 8 }),
    }), { maxLength: 25 }),
    (edits) => {
      let value = fresh();
      const identities = value.exerciseOrder.map((id) => [id, value.exercises[id].setOrder.slice()]);
      for (const edit of edits) {
        const setId = value.exercises[edit.exercise].setOrder[0];
        for (const [field, fieldValue] of [["load", edit.load], ["reps", edit.reps], ["rir", edit.rir]]) {
          const before = JSON.stringify(value);
          const next = apply(value, "editSetField", { exerciseInstanceId: edit.exercise, setId, field, value: String(fieldValue) });
          if (JSON.stringify(value) !== before) return false;
          value = next;
        }
      }
      const roundTrip = Draft.parse(JSON.stringify(Draft.serialize(value)));
      return roundTrip.kind === "valid" && same(roundTrip.draft, value) && identities.every(([id, setOrder]) =>
        same(value.exercises[id].setOrder, setOrder));
    },
  ), { numRuns: 100, seed: 510051 });
  assert(true, "100 seeded command streams round-trip without mutation or set-identity drift");
} catch (error) {
  assert(false, "100 seeded command streams round-trip without mutation or set-identity drift", error.stack);
}

try {
  fc.assert(fc.property(fc.boolean(), fc.boolean(), (skip, substitute) => {
    let value = fresh();
    const original = JSON.stringify(value.exercises["slot-squat"]);
    if (skip) {
      value = apply(value, "skipExercise", { exerciseInstanceId: "slot-squat" });
      value = apply(value, "restoreExercise", { exerciseInstanceId: "slot-squat" });
    }
    if (substitute) {
      value = apply(value, "substituteExercise", { exerciseInstanceId: "slot-squat", replacement, selectedAt: "2026-08-15T10:00:00.000Z" });
      value = apply(value, "restoreOriginalExercise", { exerciseInstanceId: "slot-squat" });
    }
    return JSON.stringify(value.exercises["slot-squat"]) === original;
  }), { numRuns: 20, seed: 510052 });
  assert(true, "skip/restore and substitute/restore preserve the prior exercise subtree");
} catch (error) {
  assert(false, "skip/restore and substitute/restore preserve the prior exercise subtree", error.stack);
}

assert(Draft.migrateLegacy({ __day: "Day 1" }).code === "invalid-migration-snapshot", "legacy conversion fails closed without its explicit rendered snapshot");

console.log("DraftV2 pristine detection");
assert(Draft.isPristine(initial) === true, "a fresh draft with history-derived notes and untouched suggestions is pristine");
assert(Draft.isPristine(apply(fresh(), "selectExercise", { exerciseInstanceId: "slot-curl" })) === true, "navigation selection is not lifter input");
assert(Draft.isPristine(apply(fresh(), "refreshUntouchedSuggestions", { sourceRevision: 0, updates: [
  { exerciseInstanceId: "slot-squat", setId: "squat-set-1", fields: { load: "55" } },
] })) === true, "untouched suggestion refresh keeps the draft pristine");
assert(Draft.isPristine(apply(fresh(), "editSetField", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", field: "load", value: "55" })) === false, "editing a set value ends pristine state");
assert(Draft.isPristine(apply(fresh(), "completeSet", { exerciseInstanceId: "slot-squat", setId: "squat-set-1", completedAt: "2026-08-15T10:05:00.000Z" })) === false, "completing a set ends pristine state");
assert(Draft.isPristine(apply(fresh(), "skipExercise", { exerciseInstanceId: "slot-curl" })) === false, "skipping an exercise ends pristine state");
assert(Draft.isPristine(apply(fresh(), "setSessionNotes", { value: "tired" })) === false, "session notes end pristine state");
assert(Draft.isPristine(apply(fresh(), "setBodyweight", { value: "80" })) === false, "bodyweight ends pristine state");
assert(Draft.isPristine(apply(fresh(), "beginFinish", {})) === false, "starting the finish flow ends pristine state");
assert(Draft.isPristine(apply(apply(fresh(), "beginFinish", {}), "cancelFinish", {})) === true, "cancelling the finish flow restores pristine state");
assert(Draft.isPristine(null) === false && Draft.isPristine({}) === false, "pristine rejects non-aggregates closed");

console.log("\nIssue #320: a pre-Plan-067 programmed target RIR above 6 clamps and resumes");
for (const legacyTargetRir of [7, 8]) {
  const draft = fresh();
  const setId = draft.exercises["slot-squat"].setOrder[0];
  const rawDraft = JSON.parse(JSON.stringify(Draft.serialize(draft)));
  // Before Plan 067, validation only rejected a negative/non-finite/non-numeric
  // target, so a draft written then could carry any non-negative target RIR.
  rawDraft.exercises["slot-squat"].sets[setId].programmed.targetRir = legacyTargetRir;
  rawDraft.exercises["slot-squat"].sets[setId].edited.load = "61.5";
  rawDraft.exercises["slot-squat"].sets[setId].edited.reps = "7";
  // The lifter's own typed/logged RIR has never had an upper bound (it still
  // doesn't), so a value above 6 here must resume untouched.
  rawDraft.exercises["slot-squat"].sets[setId].edited.rir = "8";

  const parsed = Draft.parse(JSON.stringify(rawDraft));
  assert(parsed.kind === "valid", `a stored draft with programmed target RIR ${legacyTargetRir} parses as valid, not invalid-schema`);
  const parsedSet = parsed.kind === "valid" ? parsed.draft.exercises["slot-squat"].sets[setId] : null;
  assert(parsedSet?.programmed.targetRir === 6, `programmed target RIR ${legacyTargetRir} clamps down to 6`);
  assert(parsedSet?.programmed.targetRirClamped === true, `the clamp from ${legacyTargetRir} is recorded as programmed.targetRirClamped`);
  assert(parsedSet?.edited.load === "61.5" && parsedSet?.edited.reps === "7",
    "the lifter's typed load and reps resume intact alongside the clamp");
  assert(parsedSet?.edited.rir === "8",
    "the lifter's own logged RIR, unbounded before and after Plan 067, resumes untouched by the clamp");

  const resaved = parsed.kind === "valid" ? Draft.serialize(parsed.draft) : null;
  assert(resaved?.exercises["slot-squat"].sets[setId].programmed.targetRir === 6 &&
    resaved?.exercises["slot-squat"].sets[setId].programmed.targetRirClamped === true,
    "the draft saves back out with the clamped target and its marker intact");
}

console.log("\nIssue #320: the clamp still rejects values that were never valid");
{
  const draft = fresh();
  const setId = draft.exercises["slot-squat"].setOrder[0];
  const malformed = {
    "negative": -1,
    "non-numeric": "6",
    "absurd (above the legacy clamp ceiling, likely corruption)": 500,
  };
  for (const [label, badTargetRir] of Object.entries(malformed)) {
    const rawDraft = JSON.parse(JSON.stringify(Draft.serialize(draft)));
    rawDraft.exercises["slot-squat"].sets[setId].programmed.targetRir = badTargetRir;
    const parsed = Draft.parse(JSON.stringify(rawDraft));
    assert(parsed.kind === "invalid" && parsed.code === "invalid-schema",
      `a ${label} programmed target RIR (${JSON.stringify(badTargetRir)}) is still rejected, not clamped`);
  }
  // A JSON-serialized draft can never carry NaN or Infinity (JSON.stringify
  // coerces both to null), so exercise the in-memory object form directly.
  const nonFiniteDraft = JSON.parse(JSON.stringify(Draft.serialize(draft)));
  nonFiniteDraft.exercises["slot-squat"].sets[setId].programmed.targetRir = Number.NaN;
  assert(!Draft.validate(nonFiniteDraft).ok, "a non-finite programmed target RIR is still rejected, not clamped");
}

console.log("\nIssue #320: create() clamps a target RIR that falls back to the lifter's own unbounded historical logged RIR");
{
  const context = programContext();
  context.exercises[0].targetRir = null;
  context.exercises[0].programmedSets = context.exercises[0].programmedSets.map(({ targetRir, ...rest }) => rest);
  const created = Draft.create(context, sessionSelection(), {
    "slot-squat": {
      exerciseInstanceId: "slot-squat",
      setupNotes: "",
      sets: [
        { ordinal: 1, load: 47.5, reps: 9, rir: 8 },
        { ordinal: 2, load: 47.5, reps: 8, rir: 1 },
      ],
    },
  });
  assert(!Draft.isDomainError(created), "create() does not fail closed when the only available target RIR is a historical 8 above the ceiling",
    Draft.isDomainError(created) ? JSON.stringify(created) : "");
  if (!Draft.isDomainError(created)) {
    const setId = created.exercises["slot-squat"].setOrder[0];
    const set = created.exercises["slot-squat"].sets[setId];
    assert(set.programmed.targetRir === 6, "the historical RIR 8 fallback clamps to 6 on creation");
    assert(set.programmed.targetRirClamped === true, "the clamp on creation is recorded as programmed.targetRirClamped");
    assert(Draft.validate(created).ok, "the freshly created draft with the clamped target still validates");
  }
}

// Session facts remain separate from set rows, including a skipped lift.
{
  for (const reason of ["time", "recovery", "pain", "equipment", "schedule", "trim", "other"]) {
    const skipped = apply(fresh(), "skipExercise", { exerciseInstanceId: "slot-curl", reason });
    assert(skipped.exercises["slot-curl"].skipReason === reason, `skip retains closed reason ${reason}`);
  }
  const invalid = command(fresh(), "skipExercise", { exerciseInstanceId: "slot-curl", reason: "free text" }).result;
  assert(Draft.isDomainError(invalid), "skip rejects an unknown reason before changing the draft");
  const marked = command(fresh(), "markDiscomfort", { exerciseInstanceId: "slot-squat", kind: "discomfort" }).result;
  assert(!Draft.isDomainError(marked), "discomfort can be recorded on the draft");
  if (!Draft.isDomainError(marked)) {
    assert(marked.exercises["slot-squat"].discomfort[0].kind === "discomfort", "the discomfort kind survives as a structured mark");
    assert(Draft.validate(JSON.parse(JSON.stringify(marked))).ok, "a serialized discomfort mark remains valid");
    const falseSwap=JSON.parse(JSON.stringify(marked));falseSwap.exercises["slot-squat"].discomfort[0].swapped=true;
    assert(!Draft.validate(falseSwap).ok,"a swap observation must match an actual substitution relation");

  }
}

// A reason answered after the swap is bound to that exact substitution.
{
  const selectedAt = "2026-08-15T11:00:00.000Z";
  const swapped = apply(fresh(), "substituteExercise", {exerciseInstanceId:"slot-squat",replacement,selectedAt});
  const binding = {draftId:swapped.draftId,exerciseInstanceId:"slot-squat",selectedAt,replacementId:replacement.exerciseInstanceId,reason:"pain"};
  const reasoned = command(swapped,"recordSubstitutionReason",binding).result;
  assert(!Draft.isDomainError(reasoned),"post-swap reason accepts the exact substitution");
  if (!Draft.isDomainError(reasoned)) {
    assert(reasoned.exercises["slot-squat"].swapReason === "pain", "post-swap reason is durable");
    assert(reasoned.exercises["slot-squat"].discomfort[0].kind === "pain" && reasoned.exercises["slot-squat"].discomfort[0].swapped === true,"pain swap records its discomfort fact");
  }
  for (const wrong of [{draftId:"different-draft"},{selectedAt:"2026-08-15T12:00:00.000Z"},{replacementId:"different-movement"},{exerciseInstanceId:"slot-curl"},{reason:"free text"}]) {
    assert(Draft.isDomainError(command(swapped,"recordSubstitutionReason",{...binding,...wrong}).result),"stale or malformed post-swap answer is refused");
  }
  const restored = apply(swapped,"restoreOriginalExercise",{exerciseInstanceId:"slot-squat"});
  assert(Draft.isDomainError(command(restored,"recordSubstitutionReason",binding).result),"answer after undoing the swap is refused");
  const second = apply(swapped,"substituteExercise",{exerciseInstanceId:"slot-squat",replacement,selectedAt:"2026-08-15T12:00:00.000Z"});
  assert(Draft.isDomainError(command(second,"recordSubstitutionReason",binding).result),"answer for an earlier swap to the same movement is refused");
}

{
  let eventDraft = fresh();
  eventDraft = apply(eventDraft,"editSetField",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",field:"load",value:"50"});
  eventDraft = apply(eventDraft,"editSetField",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",field:"reps",value:"8"});
  eventDraft = apply(eventDraft,"completeSet",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",completedAt:"2026-08-15T11:00:00.000Z"});
  eventDraft = apply(eventDraft,"skipExercise",{exerciseInstanceId:"slot-curl",reason:"time"});
  eventDraft = apply(eventDraft,"markDiscomfort",{exerciseInstanceId:"slot-squat",kind:"discomfort"});
  const result = Draft.toHistoryRows(apply(eventDraft,"beginFinish"),"2026-08-15T11:01:00.000Z",{includeSessionEvents:true});
  assert(Array.isArray(result.rows),"session compilation exposes rows beside events");
  assert(same(result.sessionEvents,{v:1,skips:[{exerciseId:"slot:slot-curl",name:"Seated leg curl",slotId:"source-curl",reason:"time"}],pain:[{exerciseId:"sq_hs",name:"Hack squat",kind:"discomfort",swapped:false,slotId:"source-squat"}]}),"session compilation includes skipped lifts and discomfort without inventing set rows");
  assert(typeof Draft.validateSessionEvents === "function","session event validation is shared by persistence and transfer");
  if (typeof Draft.validateSessionEvents === "function") {
    const record = {"draft-051":result.sessionEvents};
    assert(Draft.validateSessionEvents(record),"compiled events validate");
    for (const mutate of [r=>r["draft-051"].v=2,r=>r["draft-051"].skips[0].reason="free text",r=>r["draft-051"].pain[0].swapped="yes",r=>r["draft-051"].pain[0].text="private"]) {
      const bad = structuredClone(record);mutate(bad);
      assert(!Draft.validateSessionEvents(bad),"malformed session events fail closed");
    }
  }
}

// Review B2/B3: observations retain movement identity and independent swap facts.
{
  let d=apply(fresh(),"substituteExercise",{exerciseInstanceId:"slot-squat",replacement,selectedAt:"2026-08-15T11:00:00.000Z"});
  d=apply(d,"recordSubstitutionReason",{draftId:d.draftId,exerciseInstanceId:"slot-squat",selectedAt:d.exercises["slot-squat"].substitution.selectedAt,replacementId:replacement.exerciseInstanceId,reason:"pain"});
  const project=draft=>{
    let value=apply(draft,"editSetField",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",field:"load",value:"50"});
    value=apply(value,"editSetField",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",field:"reps",value:"8"});
    value=apply(value,"completeSet",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",completedAt:"2026-08-15T11:30:00.000Z"});
    return Draft.toHistoryRows(apply(value,"beginFinish"),"2026-08-15T12:00:00.000Z",{includeSessionEvents:true}).sessionEvents;
  };
  const original=project(d).pain[0];
  const unspecified=project(apply(d,"skipExercise",{exerciseInstanceId:"slot-curl"}));
  assert(!Object.prototype.hasOwnProperty.call(unspecified.skips[0],"reason"),"an unspecified re-hide never fabricates an Other answer");
  assert(Draft.validateSessionEvents({saved:unspecified}),"an unspecified skip remains a valid session fact");
  assert(original.exerciseId==="sq_hs"&&original.name==="Hack squat","B2: pain swap records the original movement identity and name");
  const added=apply(d,"markDiscomfort",{exerciseInstanceId:"slot-squat",kind:"discomfort"});
  const marks=project(added).pain;
  assert(marks.length===2&&marks.some(mark=>mark.kind==="pain"&&mark.swapped)&&marks.some(mark=>mark.exerciseId===replacement.libraryId&&mark.name===replacement.displayName),"B3: replacement discomfort preserves original pain and swap");
  const restored=apply(d,"restoreOriginalExercise",{exerciseInstanceId:"slot-squat"});
  assert(project(restored).pain[0]?.swapped===false,"B3: restoring the original removes the completed swap fact, not the observation");
  const cleared=command(restored,"clearDiscomfort",{exerciseInstanceId:"slot-squat"}).result;
  assert(!Draft.isDomainError(cleared)&&project(cleared).pain.length===0,"explicit clear retracts the mark");
}

// Every rendered opening basis needs a localized evidence sentence, including restored ratio records.
for(const basis of ["prior","ratio","floor"]){
  const key=`focus.evidence.${basis}`;
  assert(typeof require("../i18n-en.json")[key]==="string"&&typeof require("../i18n-pt.json")[key]==="string",
    `${basis} opening evidence exists in both catalogs`);
}

// Plan 079: insert a warm-up without consuming any programmed working set.
{
  let d=fresh();
  const first=d.exercises["slot-squat"].sets["squat-set-1"];
  const opening={v:1,openingKg:20,basis:"prior",ramps:1,version:"priors@079.1"};
  const payload={exerciseInstanceId:"slot-squat",beforeSetId:"squat-set-1",setId:"ramp-1",role:"warmup",origin:"ramp",
    programmed:first.programmed,edited:{...first.edited,load:"20",reps:"6",rir:"3"},startingLoad:opening};
  const inserted=command(d,"insertSet",payload).result;
  assert(!Draft.isDomainError(inserted),"ramp insertion is a supported draft command",JSON.stringify(inserted));
  if(!Draft.isDomainError(inserted)){
    d=inserted;
    assert(d.exercises["slot-squat"].programmed.sets===fresh().exercises["slot-squat"].programmed.sets,
      "ramp insertion keeps the authored set count so older readers reject expanded coverage safely");
    assert(Draft.isDomainError(command(d,"insertSet",{...payload,setId:"duplicate-easy"}).result),"two callers cannot consume the same Easy answer twice");
    assert(same(d.exercises["slot-squat"].setOrder,["ramp-1","squat-set-1","squat-set-2"]),"ramp precedes the first working set");
    assert(d.exercises["slot-squat"].setOrder.every((id,i)=>d.exercises["slot-squat"].sets[id].ordinal===i+1),"insertion renumbers every ordinal");
    const reset=command(fresh(),"insertSet",{...payload,nextLoadKg:22.5}).result;
    assert(!Draft.isDomainError(reset)&&reset.exercises["slot-squat"].sets["squat-set-1"].edited.load==="22.5"&&
      Object.values(reset.exercises["slot-squat"].sets["squat-set-1"].touched).every(value=>value===false),
      "the next ramp load is an untouched prefill, never a performed working set");
    const mid=apply(fresh(),"completeSet",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",completedAt:"2026-08-15T11:00:00.000Z"});
    assert(Draft.isDomainError(command(mid,"insertSet",payload).result),"a working set blocks insertion even before the ramp limit");
    const undone=apply(mid,"uncommitSet",{exerciseInstanceId:"slot-squat",setId:"squat-set-1"});
    assert(Draft.isDomainError(command(undone,"insertSet",payload).result),"undoing a working set cannot start a mid-exercise ramp");
    assert(!Draft.isPristine(reset),"an accepted opening remains recoverable before any working set is completed");
    assert(Draft.validate(d).ok&&Draft.parse(JSON.stringify(d)).draft.exercises["slot-squat"].sets["ramp-1"].origin==="ramp","ramp and opening provenance survive production parse");
    d=apply(d,"completeSet",{exerciseInstanceId:"slot-squat",setId:"ramp-1",completedAt:"2026-08-15T11:00:00.000Z"});
    for(let i=2;i<=3;i++)d=apply(d,"insertSet",{...payload,setId:`ramp-${i}`,startingLoad:{...opening,ramps:i}});
    assert(Draft.isDomainError(command(d,"insertSet",{...payload,setId:"ramp-4"}).result),"a fourth ramp is refused");
    d=apply(d,"editSetField",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",field:"load",value:"30"});
    d=apply(d,"editSetField",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",field:"reps",value:"6"});
    d=apply(d,"completeSet",{exerciseInstanceId:"slot-squat",setId:"squat-set-1",completedAt:"2026-08-15T11:01:00.000Z"});
    assert(Draft.isDomainError(command(d,"insertSet",{...payload,setId:"late-ramp"}).result),"completed working set prevents mid-exercise insertion");
    const rows=Draft.toHistoryRows(apply(d,"beginFinish"),"2026-08-15T11:02:00.000Z");
    assert(rows[0]?.warmup===true&&!rows[0]?.startingLoad,"ramp saves as an ordinary warm-up without first-working provenance");
    assert(rows[0]?.origin==="ramp","a saved ramp has an explicit marker that cannot be confused with a manual warm-up");
    assert(rows.find(row=>!row.warmup)?.startingLoad?.ramps===3,"only first working row carries the opening and ramp count");
    assert(rows.find(row=>!row.warmup)?.setIndex===0,"only inserted ramps are removed from the saved engine index");
    const bad=structuredClone(d);bad.exercises["slot-squat"].sets["squat-set-1"].startingLoad.extra=true;
    assert(!Draft.validate(bad).ok,"opening provenance rejects unknown fields");
  }
}

// #730: substitution snapshots predate inserted trial ordinals. Restoring the
// original keeps performed work and restores every still-pending prescription.
for(const ramps of [0,1,2,3])for(const workingLogged of [false,true]){
  let d=makeMetricDraft();
  const original=d.exercises[metricSlotId];
  d=apply(d,"substituteExercise",{exerciseInstanceId:metricSlotId,replacement:replacementSnapshot,
    replacementProgram,selectedAt:"2026-08-15T10:00:00.000Z"});
  for(let n=1;n<=ramps;n++){
    const first=d.exercises[metricSlotId].sets[`${metricSlotId}-set-1`];
    const edited={...first.edited,rir:"3",metrics:Object.fromEntries(first.programmed.metrics.map(metric=>[metric.id,
      metric.semantic==="reps"?"8":"20"]))};
    d=apply(d,"insertSet",{exerciseInstanceId:metricSlotId,beforeSetId:first.setId,setId:`restore-ramp-${n}`,
      role:"warmup",origin:"ramp",programmed:first.programmed,edited});
    d=apply(d,"completeSet",{exerciseInstanceId:metricSlotId,setId:`restore-ramp-${n}`,completedAt:"2026-08-15T10:01:00.000Z"});
  }
  if(workingLogged){
    for(const metricId of replacementMetricIds)d=apply(d,"editMetricValue",{exerciseInstanceId:metricSlotId,
      setId:`${metricSlotId}-set-1`,metricId,value:metricId===replacementMetricIds[0]?"20":"8"});
    d=apply(d,"completeSet",{exerciseInstanceId:metricSlotId,setId:`${metricSlotId}-set-1`,completedAt:"2026-08-15T10:02:00.000Z"});
  }
  // Exercise the exact stored shape before issuing the command, as a reload does.
  d=Draft.parse(JSON.stringify(Draft.serialize(d))).draft;
  const before=d.exercises[metricSlotId],outcome=command(d,"restoreOriginalExercise",{exerciseInstanceId:metricSlotId}).result;
  const label=`restore with ${ramps} ramps, working logged=${workingLogged}`;
  assert(!Draft.isDomainError(outcome),`${label}: command applies`,JSON.stringify(outcome));
  if(Draft.isDomainError(outcome))continue;
  const restored=outcome.exercises[metricSlotId];
  assert(restored.substitution===null&&same(restored.setOrder,before.setOrder)&&restored.programmed.sets===original.programmed.sets,
    `${label}: original returns with all authored and ramp identities retained`);
  assert(restored.setOrder.every((id,index)=>restored.sets[id].ordinal===index+1),`${label}: every set has its live ordered ordinal`);
  assert(restored.setOrder.every(id=>before.sets[id].completion!=="pending"?same(restored.sets[id],before.sets[id]):
    same(restored.sets[id].programmed,original.sets[id].programmed)&&same(restored.sets[id].edited,original.sets[id].edited)),
    `${label}: performed replacement work is unchanged and pending original prescriptions return`);
  assert(Draft.parse(JSON.stringify(Draft.serialize(outcome))).kind==="valid",`${label}: the restored aggregate survives reload`);
}

// #733 B2: a movement identity no-op must preserve explicit pending input.
{
  const source=rawExerciseCatalog.exercises.find(ex=>ex.name==="Hack squat");
  const slot="opening-noop",setId=`${slot}-set-1`;
  const original={exerciseInstanceId:slot,sourceExerciseId:source.id,libraryId:source.id,displayName:source.name,primary:"Quads",secondary:""};
  const loadId=ExerciseMetrics.definitionsForIds(source.exerciseMetrics).value.find(metric=>metric.semantic==="loadKg").id;
  const freshOpening=()=>Draft.create(metricProgramContext(source.id,slot),{...sessionSelection(),selectedExerciseId:slot},{});
  const typedOpening=d=>apply(apply(d,"refreshUntouchedSuggestions",{sourceRevision:d.revision,updates:[{exerciseInstanceId:slot,setId,
    fields:{metrics:{[loadId]:"62.5"}},startingLoad:{v:1,openingKg:62.5,basis:"prior",ramps:0,version:"priors@079.1"}}]}),
    "editMetricValue",{exerciseInstanceId:slot,setId,metricId:loadId,value:"72.5"});
  const typed=typedOpening(freshOpening()),before=typed.exercises[slot].sets;
  const restored=apply(typed,"restoreOriginalExercise",{exerciseInstanceId:slot});
  assert(same(restored.exercises[slot].sets,before),"B2: unsubstituted restore preserves every typed value, touched flag and opening");
  assert(same(Draft.parse(JSON.stringify(Draft.serialize(restored))).draft.exercises[slot].sets,before),"B2: no-op restore preserves typed input through reload");
  const samePick=apply(typed,"substituteExercise",{exerciseInstanceId:slot,replacement:{...original,exerciseInstanceId:"same-library-different-slot"},
    replacementProgram:metricReplacementProgram(source.id),selectedAt:"2026-08-15T11:00:00.000Z"});
  assert(same(samePick.exercises[slot].sets,typed.exercises[slot].sets),"B2: same catalog movement is a no-op despite a different instance id");
  const rejected=command(typed,"substituteExercise",{exerciseInstanceId:slot,replacement:replacementSnapshot,replacementProgram,
    selectedAt:"2026-08-15T11:00:00.000Z"}).result;
  assert(Draft.isDomainError(rejected)&&rejected.code==="substitution-touched-pending-set"&&same(typed.exercises[slot].sets,before),
    "B2: an actual reprogramming refuses the typed old load and leaves its source intact");
  const changed=apply(typed,"substituteExercise",{exerciseInstanceId:slot,replacement:replacementSnapshot,selectedAt:"2026-08-15T11:00:00.000Z"});
  const changedSet=changed.exercises[slot].sets[setId];
  assert(!changedSet.startingLoad&&changedSet.edited.metrics[loadId]===null&&changedSet.touched.metrics[loadId]===false,
    "B2: a legacy movement change cannot carry a typed accepted opening to another lift");
  const back=apply(changed,"substituteExercise",{exerciseInstanceId:slot,replacement:original,selectedAt:"2026-08-15T11:01:00.000Z"});
  const typedBack=typedOpening(back),sameRestore=apply(typedBack,"restoreOriginalExercise",{exerciseInstanceId:slot});
  assert(sameRestore.exercises[slot].substitution===null&&same(sameRestore.exercises[slot].sets,typedBack.exercises[slot].sets),
    "B2: restoring an already-original movement preserves all pending values and touched flags");
  const typedReplacement=typedOpening(changed);
  const replacementNoop=apply(typedReplacement,"substituteExercise",{exerciseInstanceId:slot,replacement:replacementSnapshot,replacementProgram,
    selectedAt:"2026-08-15T11:02:00.000Z"});
  assert(same(replacementNoop.exercises[slot].sets,typedReplacement.exercises[slot].sets),"B2: picking the current replacement preserves typed input too");
  assert(same(apply(restored,"restoreOriginalExercise",{exerciseInstanceId:slot}).exercises[slot].sets,before),
    "B2: repeating a no-op restore leaves all input unchanged");
  let programmedSwap=apply(freshOpening(),"substituteExercise",{exerciseInstanceId:slot,replacement:replacementSnapshot,replacementProgram,
    selectedAt:"2026-08-15T11:03:00.000Z"});
  const captured=programmedSwap.exercises[slot].substitution.originalPendingSets;
  programmedSwap=apply(programmedSwap,"substituteExercise",{exerciseInstanceId:slot,replacement:replacementSnapshot,replacementProgram,
    selectedAt:"2026-08-15T11:04:00.000Z"});
  assert(same(programmedSwap.exercises[slot].substitution.originalPendingSets,captured)&&
    same(apply(programmedSwap,"restoreOriginalExercise",{exerciseInstanceId:slot}).exercises[slot].sets,freshOpening().exercises[slot].sets),
    "B2: picking a replacement again retains the original prescriptions for a later real restore");
}

console.log(`\n${results.passed} passed, ${results.failed} failed`);
{
  const at = { exerciseInstanceId: "slot-squat", setId: "squat-set-1" };
  const current = draft => draft.exercises[at.exerciseInstanceId].sets[at.setId];
  const select = (draft, partialReps) => apply(draft, "setNumericEffort", { ...at, value: "0", partialReps });
  const freshDraft = fresh();
  const beforeZero = command(freshDraft, "setNumericEffort", { ...at, value: "0", partialReps: 3 });
  assert(beforeZero.result.code === "invalid-partial-effort", "positive partials require a separate explicit zero entry");
  for (const value of ["6", "-1", "9"]) {
    assert(command(freshDraft, "setNumericEffort", { ...at, value, partialReps: 0 }).result.code === "invalid-partial-effort",
      `the numeric chips bound reps left to 0–5, so ${value} is refused`);
  }
  assert(current(apply(freshDraft, "setNumericEffort", { ...at, value: "5", partialReps: 0 })).edited.rir === "5", "5 reps left is accepted");
  const zero = select(freshDraft, 0), partial = select(zero, 3);
  assert(!Object.hasOwn(current(zero), "partialReps"), "zero is omitted");
  assert(current(Draft.parse(Draft.serialize(partial)).draft).partialReps === 3, "pending partials survive serialization");
  const stale = command(partial, "setNumericEffort", { ...at, expectedRevision: zero.revision, value: "0", partialReps: 1 });
  assert(stale.result.code === "stale-revision", "a count chosen on an earlier draft revision cannot replace the current one");
  for (const count of [-1, 1.5, 6, "2", null]) {
    const malformed = structuredClone(partial);
    current(malformed).partialReps = count;
    assert(Draft.parse(malformed).kind === "invalid", `refuse malformed partial count ${JSON.stringify(count)}`);
  }
  const printedZero = structuredClone(partial);
  current(printedZero).partialReps = 0;
  assert(!Object.hasOwn(current(Draft.parse(printedZero).draft), "partialReps"), "persisted zero canonicalizes to omission");
  for (const [type, fields] of [
    ["setNumericEffort", { value: "2", partialReps: 0 }],
    ["editSetField", { field: "effort", value: "max" }],
    ["markWarmup", {}],
  ]) {
    assert(!Object.hasOwn(current(apply(partial, type, { ...at, ...fields })), "partialReps"), `${type} clears the partial count`);
  }
  const logged = apply(partial, "completeSet", { ...at, completedAt: "2026-08-15T10:05:00.000Z" });
  assert(current(apply(logged, "setRirMode", { value: "effort" })).partialReps === 3,
    "switching global effort mode preserves a logged numeric row");
  const opened = apply(logged, "uncommitSet", { ...at, correct: true });
  const recalled = Draft.parse(Draft.serialize(select(opened, 4))).draft;
  const canceled = apply(recalled, "cancelSetCorrection", at);
  assert(same(current(canceled), current(logged)), "cancel after reload restores the full acknowledged row");
}
{
  // Plan 085 slice 3: Prelude. Suggested warm-ups live beside the exercise's sets, never in them.
  const slot = "prelude-slot", source = "1a25c6f170d8803d8231d083fdd65458";
  const LOAD = "2555c6f170d8805cafa6d16d3fdddbaa", REPS = "2555c6f170d88072bbf6d9ad3f16ea86";
  const prelude = draft => draft.exercises[slot].warmupPrelude;
  const exerciseOf = draft => draft.exercises[slot];
  const plan = (suggestions = [[20, 8], [60, 5], [85, 2]]) => ({
    reason: "baseline", manualAllowed: true, equipmentKind: "barbell", workLoadKg: 105, capturedAt: "2026-08-15T10:00:00.000Z",
    suggestions: suggestions.map(([loadKg, reps]) => ({ loadKg, reps, platesPerSideKg: null })),
    evidence: { liftKey: "lift-squat", workLoadKg: 105, barKg: 20, resetGeneration: null, earlierLift: null, sessions: [],
      skipStreak: 0, unavailableReason: null, lowestLighterLoadKg: 2.5 },
  });
  const init = (draft, suggestions, extra = {}) => apply(draft, "initWarmupPrelude", {
    exerciseInstanceId: slot, plan: plan(suggestions),
    steps: (suggestions || [[20, 8], [60, 5], [85, 2]]).map(([loadKg, reps], index) => ({ stepId: `w${index + 1}`, loadKg, reps })), ...extra });
  const base = () => Draft.create(metricProgramContext(source, slot), { ...sessionSelection(), draftId: "prelude-draft", selectedExerciseId: slot }, {});
  const at = (stepId, extra = {}) => ({ exerciseInstanceId: slot, stepId, ...extra });
  const done = (draft, stepId, minute = 1) => apply(draft, "completeWarmupStep", at(stepId, { completedAt: `2026-08-15T10:0${minute}:00.000Z` }));

  const empty = base();
  assert(!Object.hasOwn(exerciseOf(empty), "warmupPrelude"), "Prelude: a fresh draft carries no warm-up record");
  assert(Draft.isPristine(empty), "Prelude: a fresh draft is pristine");

  const started = init(empty);
  assert(prelude(started).steps.length === 3 && exerciseOf(started).setOrder.length === 2,
    "Prelude: initialize stores three pending steps outside setOrder and sets", JSON.stringify(prelude(started)));
  assert(Object.keys(exerciseOf(started).sets).length === 2 && prelude(started).steps.every(step => step.completion === "pending"),
    "Prelude: the steps are pending and the programmed sets are unchanged");
  assert(Draft.isPristine(started), "Prelude: an untouched suggested plan is still replaceable (pristine)");
  assert(prelude(init(started, [[20, 8], [50, 5]], { replace: true })).steps.length === 2,
    "Prelude: a pristine plan is replaced when the caller says so");
  assert(command(started, "initWarmupPrelude", { exerciseInstanceId: slot, plan: plan(), steps: [] }).result.code === "warmup-prelude-exists",
    "Prelude: initializing twice without replace is refused");

  const edited = apply(started, "editWarmupStep", at("w2", { metricId: LOAD, value: "62.5" }));
  assert(prelude(edited).steps[1].values[LOAD] === "62.5" && prelude(edited).steps[1].touched === true, "Prelude: editing a pending step stores the typed value and marks it touched");
  assert(!Draft.isPristine(edited), "Prelude: an edited plan is user input and is protected");
  assert(command(edited, "editWarmupStep", at("w2", { metricId: "nope", value: "1" })).result.code === "unknown-warmup-metric", "Prelude: an unknown metric is refused");

  const first = done(edited, "w1");
  assert(prelude(first).steps[0].completion.ordinal === 1 && prelude(first).nextOrdinal === 2, "Prelude: completion assigns warm-up ordinal 1");
  assert(command(first, "completeWarmupStep", at("w3", { completedAt: "2026-08-15T10:02:00.000Z" })).result.code === "warmup-step-not-current",
    "Prelude: only the current (first pending) step completes");
  assert(command(first, "completeWarmupStep", at("w1", { completedAt: "2026-08-15T10:02:00.000Z" })).result.code === "warmup-step-not-pending",
    "Prelude: a completed step cannot complete again");
  assert(first.exercises[slot].setOrder.every(id => first.exercises[slot].sets[id].completion === "pending") && Draft.validateForSave({ ...first, session: { ...first.session, status: "finishing" } }).some(issue => issue.code === "no-work"),
    "Prelude: warm-ups alone are not work");

  const second = done(first, "w2", 2);
  const afterSkip = apply(second, "skipWarmupSteps", { exerciseInstanceId: slot });
  assert(prelude(afterSkip).skipped === true && prelude(afterSkip).steps.length === 2 && prelude(afterSkip).steps.every(step => step.completion !== "pending"),
    "Prelude: skip remaining keeps the logged steps and drops the rest");
  const manual = apply(afterSkip, "addWarmupStep", at("m1", { values: { [LOAD]: "40", [REPS]: "5" } }));
  assert(prelude(manual).skipped === false && prelude(manual).steps.at(-1).source === "manual", "Prelude: a manual step resumes the sequence");
  assert(command(manual, "addWarmupStep", at("m2", { values: { [LOAD]: "40", [REPS]: "5" } })).result.code === "warmup-manual-pending",
    "Prelude: one manual step at a time");
  const manualDone = done(manual, "m1", 3);
  assert(prelude(manualDone).steps.at(-1).completion.ordinal === 3, "Prelude: a manual step takes the next ordinal");

  const removed = apply(manualDone, "removeWarmupStep", at("w1"));
  assert(prelude(removed).steps.map(step => step.completion.ordinal).join() === "2,3" && prelude(removed).nextOrdinal === 4,
    "Prelude: removing a completed step leaves its ordinal gap and never reuses it");
  const corrected = apply(removed, "correctWarmupStep", at("w2", { values: { [LOAD]: "65", [REPS]: "4" } }));
  assert(prelude(corrected).steps[0].values[LOAD] === "65" && prelude(corrected).steps[0].completion.ordinal === 2, "Prelude: a correction keeps the ordinal");
  assert(command(started, "removeWarmupStep", at("w1")).result.code === "warmup-step-not-completed", "Prelude: only completed steps are removed");
  assert(command(started, "correctWarmupStep", at("w1", { values: { [LOAD]: "65", [REPS]: "4" } })).result.code === "warmup-step-not-completed", "Prelude: only completed steps are corrected");
  assert(command(corrected, "correctWarmupStep", at("w2", { values: { [LOAD]: "0", [REPS]: "4" } })).result.code === "invalid-warmup-values", "Prelude: a correction needs positive load and reps");

  // Projection: warm-up rows come first, outside the working numbering.
  const worked = (() => {
    let draft = corrected;
    for (const setId of exerciseOf(draft).setOrder) {
      draft = apply(draft, "editMetricValue", { exerciseInstanceId: slot, setId, metricId: LOAD, value: "105" });
      draft = apply(draft, "editMetricValue", { exerciseInstanceId: slot, setId, metricId: REPS, value: "6" });
      draft = apply(draft, "editSetField", { exerciseInstanceId: slot, setId, field: "rir", value: "2" });
      draft = apply(draft, "completeSet", { exerciseInstanceId: slot, setId, completedAt: "2026-08-15T10:10:00.000Z" });
    }
    return apply(draft, "beginFinish", {});
  })();
  const rows = Draft.toHistoryRows(worked, "2026-08-15T10:30:00.000Z");
  assert(Array.isArray(rows) && rows.length === 4, "Prelude: two warm-up rows and two working rows", JSON.stringify(rows));
  const warmRows = rows.filter(row => row.warmup);
  assert(rows.slice(0, 2).every(row => row.warmup) && rows.slice(2).every(row => !row.warmup), "Prelude: warm-up rows precede the working rows");
  assert(same(warmRows.map(row => [row.origin, row.set, row.setIndex, row.warmupOrdinal, row.rir, row.load, row.reps]),
    [["suggested-warmup", 0, 0, 2, null, 65, 4], ["suggested-warmup", 0, 0, 3, null, 40, 5]]), "Prelude: warm-up rows carry origin, set 0, their ordinal and no effort", JSON.stringify(warmRows));
  assert(same(rows.filter(row => !row.warmup).map(row => [row.set, row.setIndex, row.load, row.reps]), [[1, 0, 105, 6], [2, 1, 105, 6]]), "Prelude: working rows keep ordinals 1..M and their index");
  assert(warmRows.every(row => row.metricType === "source_metrics@1" && row.metricValues.length === 2 && !Object.hasOwn(row, "partialReps") && !Object.hasOwn(row, "effortSource")),
    "Prelude: warm-up rows keep the canonical metric attribution, with no effort or partials");

  // Validation refuses malformed records.
  const refuse = (name, mutate) => {
    const copy = structuredClone(second);
    mutate(prelude(copy), copy);
    assert(Draft.parse(copy).kind === "invalid", `Prelude: refuse ${name}`);
  };
  refuse("a duplicate step id", record => { record.steps[2].stepId = record.steps[1].stepId; });
  refuse("a duplicate ordinal", record => { record.steps[1].completion.ordinal = 1; });
  refuse("a completed step after a pending one", record => { record.steps.unshift(record.steps.pop()); });
  refuse("a stale next ordinal", record => { record.nextOrdinal = 2; });
  refuse("an unknown member", record => { record.extra = true; });
  refuse("a logged step with a non-numeric value", record => { record.steps[0].values[LOAD] = "heavy"; });
  refuse("a metric the composition lacks", record => { record.steps[2].values.unknown = "1"; });
  refuse("an unbounded step count", record => { record.steps.push(...Array.from({ length: 7 }, (_, index) => ({ ...structuredClone(record.steps[2]), stepId: `x${index}` }))); });
  refuse("a plan with an unknown reason", record => { record.plan.reason = "psychic"; });
  refuse("a plan with an unknown evidence member", record => { record.plan.evidence.shoeSize = 11; });
  refuse("a skipped record that still holds a pending step", record => { record.skipped = true; });
  refuse("an ordinal above the cap", record => { record.steps[0].completion.ordinal = 7; record.nextOrdinal = 8; });
  assert(Draft.parse(Draft.serialize(second)).kind === "valid" && same(prelude(Draft.parse(Draft.serialize(second)).draft), prelude(second)),
    "Prelude: the record survives serialization unchanged");
  const stale = command(started, "editWarmupStep", at("w2", { metricId: LOAD, value: "62.5", expectedRevision: empty.revision }));
  assert(stale.result.code === "stale-revision", "Prelude: a command on an earlier revision is stale");

  // A swap retires the old pending sequence and keeps the movement each logged step was done as.
  const replacementId = "1a25c6f170d88008a9adde9f71881c36";
  const replacementSource = rawExercise(replacementId);
  assert(replacementSource, "Prelude: the swap fixture exists in the catalog");
  {
    const swapped = apply(second, "substituteExercise", { exerciseInstanceId: slot, selectedAt: "2026-08-15T10:20:00.000Z",
      replacement: { exerciseInstanceId: slot, sourceExerciseId: "source-prelude-slot", displayName: replacementSource.name, libraryId: replacementId, primary: "Quads", secondary: "" } });
    assert(prelude(swapped).steps.every(step => step.completion !== "pending") && prelude(swapped).plan === null && prelude(swapped).steps[0].completion.performed.displayName === exerciseOf(second).displayName,
      "Prelude: a swap retires pending steps and freezes logged steps under the movement they were done as", JSON.stringify(prelude(swapped)));
  }
}
{
  // Plan 085 slice 3: the two durable maps. Observations carry natural selectors, never row ids.
  const exerciseId = "slot-1", session = "saved-1";
  const row = (extra = {}) => ({ session, date: "2026-08-01", exerciseId, set: 1, setIndex: 0, load: 105, reps: 6, rir: 1, performedLibraryId: "lib-squat", ...extra });
  const metrics = (load, reps) => ({ metricDefinitions: [{ id: "L", semantic: "loadKg" }, { id: "R", semantic: "reps" }],
    metricValues: [{ metricId: "L", value: load, unit: "kg" }, { metricId: "R", value: reps, unit: "reps" }] });
  const warm = (ordinal, load, reps, extra = {}) => row({ set: 0, setIndex: 0, load, reps, rir: null, warmup: true, origin: "suggested-warmup", warmupOrdinal: ordinal, ...metrics(load, reps), ...extra });
  const log = [warm(1, 20, 8), warm(3, 60, 5), warm(4, 85, 2), row()];
  const grid = [20, 60, 85].map(rung => ({ rungKg: rung, belowKg: 2.5, aboveKg: 2.5 }));
  const observation = (extra = {}) => ({ v: 1, liftKey: "lift-a", exerciseId, performedKey: "lib-squat", workingOrdinal: 1, warmupOrdinals: [1, 3, 4],
    savedAt: 1_800_000_000_000, resetGeneration: null, decision: "completed", workLoadKg: 105, barKg: 20, earlierLift: null, stepGrid: grid, ...extra });
  const map = (...observations) => ({ [session]: { v: 1, observations } });
  assert(Draft.validateWarmupObservations(map(observation())) === true, "Observations: a well-formed map is accepted");
  assert(Draft.validateWarmupObservations(map(observation()), log) === true, "Observations: it resolves against the live rows, gaps in the ordinals included");
  assert(Draft.validateWarmupObservations(map(observation({ warmupOrdinals: [1, 2, 4] })), log) === false, "Observations: a selector with no matching row is refused");
  assert(Draft.validateWarmupObservations(map(observation()), [...log, warm(3, 61, 5)]) === false, "Observations: an ambiguous selector is refused");
  assert(Draft.validateWarmupObservations(map(observation()), log.slice(0, 3)) === false, "Observations: a missing working row is refused");
  assert(Draft.validateWarmupObservations(map(observation({ performedKey: "lib-other" })), log) === false, "Observations: a different performed identity is refused");
  assert(Draft.validateWarmupObservations(map(observation()), log.map(item => item.warmup ? item : { ...item, performedLibraryId: "lib-other" })) === false, "Observations: the working row must be the same performed movement");
  assert(Draft.validateWarmupObservations({ other: { v: 1, observations: [observation()] } }, log) === false, "Observations: a session with no rows owns nothing");
  assert(Draft.validateWarmupObservations(map(observation(), observation())) === false, "Observations: one observation per lift in a session");
  assert(Draft.validateWarmupObservations(map(observation({ decision: "skipped", warmupOrdinals: [], stepGrid: [] })), log.filter(item => !item.warmup)) === true, "Observations: a whole skip has no warm-up rows");
  assert(Draft.validateWarmupObservations(map(observation({ decision: "skipped" }))) === false, "Observations: a skip cannot name warm-up ordinals");
  for (const [name, mutate] of [
    ["an unknown version", o => { o.v = 2; }], ["an extra member", o => { o.payload = "x"; }], ["seven ordinals", o => { o.warmupOrdinals = [1, 2, 3, 4, 5, 6, 7]; o.stepGrid = Array(7).fill(grid[0]); }],
    ["a grid that does not match the ordinals", o => { o.stepGrid = grid.slice(1); }], ["descending ordinals", o => { o.warmupOrdinals = [4, 3, 1]; }],
    ["a non-finite save time", o => { o.savedAt = Infinity; }], ["an unknown decision", o => { o.decision = "forgot"; }], ["a fractional working ordinal", o => { o.workingOrdinal = 1.5; }],
    ["a grid rung of zero", o => { o.stepGrid = [{ rungKg: 0, belowKg: null, aboveKg: null }, grid[1], grid[2]]; }],
  ]) {
    const bad = observation(); mutate(bad);
    assert(Draft.validateWarmupObservations(map(bad)) === false, `Observations: refuse ${name}`);
  }
  assert(Draft.validateWarmupObservations([]) === false && Draft.validateWarmupObservations({ [session]: [] }) === false && Draft.validateWarmupObservations({ [session]: { v: 2, observations: [] } }) === false,
    "Observations: wrong containers and versions are refused");
  assert(Draft.validateWarmupObservations({ [session]: { v: 1, observations: [], extra: 1 } }) === false, "Observations: a session record has only its version and observations");

  const resolved = Draft.resolveWarmupObservations(map(observation()), log);
  assert(resolved.length === 1 && resolved[0].sessionId === session && resolved[0].steps.length === 3 &&
    resolved[0].steps.map(step => [step.loadKg, step.reps].join("x")).join() === "20x8,60x5,85x2",
    "Observations: resolving reads the canonical load and reps from the rows", JSON.stringify(resolved));
  assert(new Set([resolved[0].workingSetId, ...resolved[0].warmupSetIds]).size === 4 && resolved[0].warmupSetIds[0] !== resolved[0].warmupSetIds[1],
    "Observations: working and warm-up identifiers are distinct, deterministic call-local strings");
  assert(JSON.stringify(Draft.resolveWarmupObservations(map(observation()), log)) === JSON.stringify(resolved), "Observations: resolution is deterministic");
  assert(Draft.resolveWarmupObservations(map(observation()), log.slice(0, 3)).length === 0, "Observations: an unresolvable observation resolves to nothing");
  const pruned = Draft.pruneWarmupObservations({ ...map(observation()), gone: { v: 1, observations: [observation()] } }, log);
  assert(Object.keys(pruned || {}).join() === session, "Observations: pruning drops sessions that no longer resolve");
  assert(Draft.pruneWarmupObservations(map(observation()), log.slice(0, 3)) === null, "Observations: an empty result is omitted");

  assert(Draft.validateWarmupPreferences({ "lift-a": { v: 1, resetGeneration: "g1", resetAt: "2026-08-01T00:00:00.000Z" } }) === true, "Preferences: a reset token per lift is accepted");
  for (const bad of [[], { "lift-a": { v: 2, resetGeneration: "g1", resetAt: "2026-08-01T00:00:00.000Z" } }, { "lift-a": { v: 1, resetGeneration: "", resetAt: "x" } },
    { "lift-a": { v: 1, resetGeneration: "g1", resetAt: "x", extra: 1 } }, { "": { v: 1, resetGeneration: "g1", resetAt: "x" } }]) {
    assert(Draft.validateWarmupPreferences(bad) === false, `Preferences: refuse ${JSON.stringify(bad)}`);
  }
}
{
  // A reps-only lift (no load metric) takes a manual warm-up too: one reps value, projected with no load.
  const repsOnly = rawExerciseCatalog.exercises.find(exercise => exercise.exerciseMetrics.length === 1 &&
    ExerciseMetrics.definitionsForIds(exercise.exerciseMetrics).value[0].semantic === "reps");
  const slot = "reps-only-slot";
  const draft = Draft.create(metricProgramContext(repsOnly.id, slot), { ...sessionSelection(), draftId: "reps-only-draft", selectedExerciseId: slot }, {});
  const repsId = ExerciseMetrics.definitionsForIds(repsOnly.exerciseMetrics).value[0].id;
  const plan = { reason: "none-with-reason", manualAllowed: true, equipmentKind: null, workLoadKg: null, capturedAt: "2026-08-15T10:00:00.000Z", suggestions: [],
    evidence: { liftKey: "lift-bw", workLoadKg: null, barKg: null, resetGeneration: null, earlierLift: null, sessions: [], skipStreak: 0, unavailableReason: "bodyweight", lowestLighterLoadKg: null } };
  const added = apply(draft, "addWarmupStep", { exerciseInstanceId: slot, stepId: "bw1", plan, values: { [repsId]: "8" } });
  const logged = apply(added, "completeWarmupStep", { exerciseInstanceId: slot, stepId: "bw1", completedAt: "2026-08-15T10:05:00.000Z" });
  assert(Draft.parse(Draft.serialize(logged)).kind === "valid", "Prelude: a reps-only record survives serialization");
  assert(command(draft, "addWarmupStep", { exerciseInstanceId: slot, stepId: "bw2", plan, values: { [repsId]: "8", other: "1" } }).result.code === "unknown-warmup-metric", "Prelude: a reps-only step takes only its reps");
}
{
  // Repeat last session: never overwrite completed sets, and return the unchanged draft on a no-op.
  const exId = "slot-squat";
  const completedAt = "2026-08-15T10:05:00.000Z";
  let d = fresh();
  d = apply(d, "editSetField", { exerciseInstanceId: exId, setId: "squat-set-1", field: "load", value: "100" });
  d = apply(d, "editSetField", { exerciseInstanceId: exId, setId: "squat-set-1", field: "reps", value: "8" });
  d = apply(d, "setNumericEffort", { exerciseInstanceId: exId, setId: "squat-set-1", value: "0", partialReps: 0 });
  d = apply(d, "setNumericEffort", { exerciseInstanceId: exId, setId: "squat-set-1", value: "0", partialReps: 2 });
  d = apply(d, "completeSet", { exerciseInstanceId: exId, setId: "squat-set-1", completedAt });
  d = apply(d, "setNumericEffort", { exerciseInstanceId: exId, setId: "squat-set-2", value: "0", partialReps: 0 });
  d = apply(d, "setNumericEffort", { exerciseInstanceId: exId, setId: "squat-set-2", value: "0", partialReps: 1 });
  const completedSet1Before = JSON.stringify(d.exercises[exId].sets["squat-set-1"]);
  const revBefore = d.revision;
  const repeatedMixed = apply(d, "repeatPreviousSetValues", {
    exerciseInstanceId: exId,
    values: [
      { ordinal: 1, load: 80, reps: 12, rir: 3 },
      { ordinal: 2, load: 82.5, reps: 10, rir: 2 },
    ],
  });
  const set1After = repeatedMixed.exercises[exId].sets["squat-set-1"];
  const set2After = repeatedMixed.exercises[exId].sets["squat-set-2"];
  assert(JSON.stringify(set1After) === completedSet1Before && set1After.partialReps === 2 &&
    set1After.completion.completedAt === completedAt && set1After.completion.effortSource === "reps_left",
    "repeatPreviousSetValues leaves an already-completed set and its partials/completion intact", JSON.stringify(set1After));
  assert(same(set2After.edited, { load: "82.5", reps: "10", rir: "2", effort: null }) &&
    set2After.touched.load && set2After.touched.reps && set2After.touched.effort &&
    !Object.hasOwn(set2After, "partialReps") && repeatedMixed.revision === revBefore + 1,
    "repeatPreviousSetValues still updates pending sets and clears their partials", JSON.stringify(set2After));

  const bothDone = apply(repeatedMixed, "completeSet", { exerciseInstanceId: exId, setId: "squat-set-2", completedAt: "2026-08-15T10:08:00.000Z" });
  const bothDoneSnapshot = JSON.stringify(bothDone);
  const noOpByOrdinal = command(bothDone, "repeatPreviousSetValues", {
    exerciseInstanceId: exId,
    values: [
      { ordinal: 1, load: 60, reps: 15, rir: 4 },
      { ordinal: 2, load: 60, reps: 15, rir: 4 },
    ],
  }).result;
  assert(noOpByOrdinal === bothDone && noOpByOrdinal.revision === bothDone.revision &&
    JSON.stringify(noOpByOrdinal) === bothDoneSnapshot,
    "repeatPreviousSetValues returns the unchanged draft with no revision bump when no pending sets match");

  const noOpBySetId = command(bothDone, "repeatPreviousSetValues", {
    exerciseInstanceId: exId,
    values: [{ setId: "squat-set-1", load: 60, reps: 15, rir: 4 }],
  }).result;
  assert(noOpBySetId === bothDone,
    "repeatPreviousSetValues returns the unchanged draft when targeting a completed setId");

  const noOpEmpty = command(d, "repeatPreviousSetValues", { exerciseInstanceId: exId, values: [] }).result;
  assert(noOpEmpty === d, "repeatPreviousSetValues returns the unchanged draft when values is empty");

  // Metric sets: a completed set with metrics is skipped cleanly; a pending set with metrics is updated.
  const benchId = rawExerciseCatalog.exercises.find(exercise => {
    const defs = ExerciseMetrics.definitionsForIds(exercise.exerciseMetrics).value;
    return defs.length === 2 && defs.some(m => m.semantic === "loadKg") && defs.some(m => m.semantic === "reps");
  }).id;
  const metricSlot = "metric-repeat-slot";
  const metricDefs = ExerciseMetrics.definitionsForIds(rawExercise(benchId).exerciseMetrics).value;
  const loadMetricId = metricDefs.find(m => m.semantic === "loadKg").id;
  const repsMetricId = metricDefs.find(m => m.semantic === "reps").id;
  let md = Draft.create(metricProgramContext(benchId, metricSlot), { ...sessionSelection(), draftId: "draft-repeat-metrics", selectedExerciseId: metricSlot }, {});
  md = apply(md, "editMetricValue", { exerciseInstanceId: metricSlot, setId: `${metricSlot}-set-1`, metricId: loadMetricId, value: "90" });
  md = apply(md, "editMetricValue", { exerciseInstanceId: metricSlot, setId: `${metricSlot}-set-1`, metricId: repsMetricId, value: "6" });
  md = apply(md, "editSetField", { exerciseInstanceId: metricSlot, setId: `${metricSlot}-set-1`, field: "rir", value: "1" });
  md = apply(md, "completeSet", { exerciseInstanceId: metricSlot, setId: `${metricSlot}-set-1`, completedAt });
  const mSet1Before = JSON.stringify(md.exercises[metricSlot].sets[`${metricSlot}-set-1`]);
  const mdRepeated = apply(md, "repeatPreviousSetValues", {
    exerciseInstanceId: metricSlot,
    values: [
      { ordinal: 1, metrics: { "nonexistent-after-swap": "50" }, rir: 3 },
      { ordinal: 2, metrics: { [loadMetricId]: 75, [repsMetricId]: 8 }, rir: 2 },
    ],
  });
  assert(JSON.stringify(mdRepeated.exercises[metricSlot].sets[`${metricSlot}-set-1`]) === mSet1Before,
    "repeatPreviousSetValues skips completed metric sets without overwriting or failing on historical metrics");
  assert(mdRepeated.exercises[metricSlot].sets[`${metricSlot}-set-2`].edited.metrics[loadMetricId] === "75" &&
    mdRepeated.exercises[metricSlot].sets[`${metricSlot}-set-2`].edited.metrics[repsMetricId] === "8" &&
    mdRepeated.exercises[metricSlot].sets[`${metricSlot}-set-2`].edited.rir === "2",
    "repeatPreviousSetValues updates pending metric sets");
}
assertHistoryProjectionCoverage();
if (results.failed) process.exitCode = 1;
