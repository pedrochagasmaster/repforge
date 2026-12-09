// Plan 088 C3: the shape of the workout draft's History projection, the rows (and session events) that
// `RepForgeWorkoutDraft.toHistoryRows` hands to the session commit, which appends them to the durable log unchanged.
// History, Progress, the progression engine, the CSV export and install transfer read them from there.
// Executed by test/workout-draft.mjs, which routes every toHistoryRows call through `withHistoryProjectionContract`
// and then calls `assertHistoryProjectionCoverage`.
//
// app.js's in-memory `workoutDraftProjection` (`__done`, `__touched`, ...) is a layer 4 function and is not reachable
// from Node without reading app.js source; it is not covered here.
import assert from "node:assert/strict";
import { acceptedMutations, arrayOf, assertShape, literal, object, oneOf, unseenPaths } from "./lib/shape.mjs";

const EFFORT_SOURCES = ["rir", "effort", "reps_left", "reps_left_3plus", "reps_left_5plus", "unsure", "prefilled", "failure"];
const CONVENTIONS = ["external", "assistance", "per_side", "bodyweight"];
const nullableNumber = oneOf("number", "null");
const metricDefinition = object({ id: "text", sourceName: "text", semantic: "text", unit: "text" });

const base = {
  session: "text", date: "text", day: "string", name: "string", exerciseId: "text",
  set: "integer", setIndex: "integer", load: nullableNumber, reps: nullableNumber, rir: nullableNumber,
  notes: "string", created: "text",
  primary: "string", secondary: "string", performedName: "string", performedPrimary: "string", performedSecondary: "string",
};
const optional = {
  blockId: "text", performedLibraryId: "text", performedMovementId: "text", exNote: "text", bodyweight: "number", warmup: literal(true),
};
/** Present together when the set was programmed with source metrics (every set a current program produces). */
const metricFields = {
  metricIds: arrayOf("text", { min: 1 }), metricDefinitions: arrayOf(metricDefinition, { min: 1 }), metricOrigin: "text",
  metricValues: arrayOf(object({ metricId: "text", value: nullableNumber, unit: "text" }), { min: 1 }),
  metricType: literal("source_metrics@1"), restSeconds: oneOf("integer", "null"),
  sourceLibraryId: oneOf("text", "null"), equipmentId: oneOf("text", "null"),
  loadingConvention: literal(...CONVENTIONS),
  loadingContext: object({
    loadingConvention: literal(...CONVENTIONS), bodyweightKg: nullableNumber,
    externalLoadMultiplier: nullableNumber, bodyweightContributionEnabled: "boolean",
  }, {
    bodyweightCoefficient: "number", availableLoadsKg: arrayOf("number"), executionMode: literal("bilateral", "unilateral"),
  }),
};
const setOnly = {
  effortSource: literal(...EFFORT_SOURCES),
  partialReps: "integer",
  lastRepSlow: "boolean",
  calibration: object({ v: literal(1), predictedReps: "integer", predictionEdited: "boolean", prefillBasis: literal("reps_rir", "reps") }),
  origin: literal("ramp"),
  startingLoad: object({ v: literal(1), openingKg: "number", basis: literal("prior", "ratio", "floor", "typed"), ramps: "integer", version: "text" }),
};

const MetricSetRow = object({ ...base, ...metricFields }, { ...optional, ...setOnly, loadingModel: object({}, { bodyweightCoefficient: "number", assistanceDirection: "text" }) });
const LegacySetRow = object(base, { ...optional, ...setOnly });
/** A completed Prelude step: a suggested warm-up beside the sets, numbered by its own ordinal. */
const PreludeRow = object({
  ...base, ...metricFields, set: literal(0), setIndex: literal(0), rir: "null",
  warmup: literal(true), origin: literal("suggested-warmup"), warmupOrdinal: "integer",
  loadingModel: object({}, { bodyweightCoefficient: "number", assistanceDirection: "text" }),
}, { blockId: "text", performedLibraryId: "text", performedMovementId: "text", exNote: "text", bodyweight: "number" });

export const HistoryRowShape = oneOf(PreludeRow, MetricSetRow, LegacySetRow);
export const SessionEventsShape = object({
  v: literal(1),
  skips: arrayOf(object({ exerciseId: "text", name: "string", slotId: "text" }, { reason: "text" })),
  pain: arrayOf(object({ exerciseId: "text", name: "string", kind: literal("pain", "discomfort"), swapped: "boolean", slotId: "text" })),
});
export const HistoryProjectionShape = oneOf(arrayOf(HistoryRowShape), object({ rows: arrayOf(HistoryRowShape), sessionEvents: SessionEventsShape }));

/** Declared, but no fixture of the owner suite reaches them; each is a gap in fixtures, not in the producer. */
export const HISTORY_PROJECTION_UNREACHED = Object.freeze({
  "$.blockId": "no owner fixture finishes a draft whose program carries a blockId",
  "$.partialReps": "the owner proves partial reps on the draft, not through toHistoryRows",
  "$.loadingContext.availableLoadsKg": "no owner fixture programs a load grid on a metric set",
  "$.loadingContext.executionMode": "no owner fixture programs an execution mode on a metric set",
  "$.loadingModel.assistanceDirection": "draft fixtures carry only bodyweightCoefficient in loadingModel",
});

const rowsSeen = new Set(), eventsSeen = new Set();
const samples = { rows: [], events: null };

/** The draft module with toHistoryRows checked. A domain error (an unsaveable draft) passes through unchecked. */
export function withHistoryProjectionContract(Draft) {
  return Object.freeze({
    ...Draft,
    toHistoryRows(...args) {
      const result = Draft.toHistoryRows(...args);
      if (Draft.isDomainError(result)) return result;
      const rows = Array.isArray(result) ? result : result.rows;
      rows.forEach((row) => {
        assertShape(row, HistoryRowShape, { seen: rowsSeen });
        // `load` and `reps` mirror the metric values the row carries.
        for (const [semantic, field] of [["loadKg", "load"], ["reps", "reps"]]) {
          const index = row.metricDefinitions?.findIndex((metric) => metric.semantic === semantic) ?? -1;
          if (index >= 0) assert.equal(row[field], row.metricValues[index].value, `${field} mirrors its ${semantic} metric value`);
        }
        if (row.partialReps != null) assert.equal(row.effortSource, "reps_left", "partial reps are recorded as reps left");
        if (row.performedLibraryId) assert.ok(!Object.hasOwn(row, "performedMovementId"), "a row names one performed identity");
        if (samples.rows.length < 50) samples.rows.push(row);
      });
      if (!Array.isArray(result)) {
        assert.deepEqual(Object.keys(result).sort(), ["rows", "sessionEvents"]);
        assertShape(result.sessionEvents, SessionEventsShape, { seen: eventsSeen });
        samples.events ??= result.sessionEvents;
      }
      return result;
    },
  });
}

/** After the owner's fixtures: coverage of the declared fields, and the negative control on rows they produced. */
export function assertHistoryProjectionCoverage() {
  assert.deepEqual(unseenPaths(HistoryRowShape, rowsSeen).filter((entry) => !Object.hasOwn(HISTORY_PROJECTION_UNREACHED, entry)), [],
    "the owner's drafts produce every declared History row field");
  assert.deepEqual(unseenPaths(SessionEventsShape, eventsSeen), [], "the owner's drafts produce every declared session-event field");
  const metric = samples.rows.find((row) => row.metricIds && !row.origin);
  const legacy = samples.rows.find((row) => !row.metricIds);
  const prelude = samples.rows.find((row) => row.origin === "suggested-warmup");
  assert.ok(metric && legacy && prelude && samples.events, "the owner's fixtures reach metric, legacy and Prelude rows and session events");
  assert.deepEqual(acceptedMutations(metric, HistoryRowShape, [
    ["missing session", (row) => { delete row.session; }],
    ["metric row without loadingContext", (row) => { delete row.loadingContext; }],
    ["unknown field", (row) => { row.work = true; }],
    ["effortSource outside the vocabulary", (row) => { row.effortSource = "guess"; }],
    ["warmup false instead of absent", (row) => { row.warmup = false; }],
    ["metricType renamed", (row) => { row.metricType = "source_metrics@2"; }],
  ]), [], "every metric-row mutation fails the contract");
  assert.deepEqual(acceptedMutations(legacy, HistoryRowShape, [
    ["load as text", (row) => { row.load = "60"; }],
    ["half the metric fields", (row) => { row.metricIds = ["x"]; }],
  ]), [], "every legacy-row mutation fails the contract");
  assert.deepEqual(acceptedMutations(prelude, HistoryRowShape, [
    ["Prelude row with an RIR", (row) => { row.rir = 2; }],
    ["Prelude row without its ordinal", (row) => { delete row.warmupOrdinal; }],
    ["Prelude row with an effort source", (row) => { row.effortSource = "rir"; }],
  ]), [], "every Prelude-row mutation fails the contract");
  assert.deepEqual(acceptedMutations(samples.events, SessionEventsShape, [
    ["missing pain list", (events) => { delete events.pain; }],
    ["pain kind outside the vocabulary", (events) => { events.pain.push({ exerciseId: "a", name: "", kind: "ache", swapped: false, slotId: "s" }); }],
    ["replacementId leaks into the record", (events) => { events.pain.push({ exerciseId: "a", name: "", kind: "pain", swapped: true, slotId: "s", replacementId: "b" }); }],
  ]), [], "every session-events mutation fails the contract");
  console.log(`History projection shape: ${rowsSeen.size} row field paths reached, negative controls rejected`);
}
