import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import Catalog from "../exercise-catalog.js";
import Metrics from "../exercise-metrics.js";
import Entry from "../program-entry.js";
import I18n from "../i18n.js";
import RawSchema from "../state-schema.js";
// Plan 088 C3: the normalized-state shape contract, with this suite's own normalizeLoaded calls checked against it.
import { assertStateCoverage, withStateContract } from "./state-schema-shape.mjs";
const Schema = withStateContract(RawSchema);

const state = (overrides = {}) => ({ program: [], log: [], ...overrides });
const instant = "2026-09-12T10:00:00.000Z";
const later = "2026-09-12T10:01:00.000Z";
const seed = JSON.parse(readFileSync(new URL("./fixtures/seed-program-v067.json", import.meta.url), "utf8"));

test("legacy states accept plain records and refuse non-records or malformed fields", () => {
  assert.equal(Schema.isPlainStateObject(Object.create(null)), true);
  assert.equal(Schema.isPlainStateObject({}), true);
  for (const value of [null, [], new Date(instant), Object.create({ extra: true })]) {
    assert.equal(Schema.isPlainStateObject(value), false);
  }
  assert.equal(Schema.isValidStateShape(state()), true);
  assert.equal(Schema.isValidStateShape(state({ program: [{ primary: "Quads" }], log: [{}] })), true);
  assert.equal(Schema.isValidStateShape(Object.assign(Object.create(null), state())), true);
  for (const invalid of [
    { log: [] }, state({ log: {} }), state({ program: [{ primary: "made-up" }] }),
    state({ program: [{ hasRepTarget: "yes" }] }), state({ programHistory: [{}, null] }),
    state({ customExercises: [{ id: "foreign-id", name: "Lift" }] }), state({ sessionEvents: [] }),
    Object.assign(Object.create({ inherited: true }), state()),
  ]) {
    assert.equal(Schema.isValidStateShape(invalid), false);
  }
});

test("log row and program metadata validation keep the released bounds", () => {
  const log = { setIndex: 0, primary: null, performedPrimary: "Quads", lastRepSlow: false };
  assert.equal(Schema.isSafeLogRow(log), true);
  for (const change of [{ setIndex: -1 }, { partialReps: 2 }, { lastRepSlow: 1 }, { effortSource: "other" },
    { performedPrimary: "made-up" }, { warmupOrdinal: 1 }, { blockId: " " }]) {
    assert.equal(Schema.isSafeLogRow({ ...log, ...change }), false);
  }
  assert.equal(Schema.isSafeLogRow({ origin: "suggested-warmup", warmupOrdinal: 2, set: 0, setIndex: 0, warmup: true }), true);
  const meta = { id: "program", blockId: "block", progressionRelations: [] };
  assert.equal(Schema.isSafeProgressionMeta(meta), true);
  assert.equal(Schema.isSafeProgressionMeta(null), true);
  for (const change of [{ blockId: "program" }, { progressionRelations: {} },
    { progressionModifiers: ["x".repeat(4001)] }, { programStructure: { week: Infinity } },
    { plannedVolumeHistory: { schemaVersion: 1 } }]) {
    assert.equal(Schema.isSafeProgressionMeta({ ...meta, ...change }), false);
  }
});

test("definition and metric rows fail closed until a catalog is supplied or loaded", async () => {
  const catalogBytes = readFileSync(new URL("../assets/exercise-catalog.json", import.meta.url), "utf8");
  const catalogSnapshot = JSON.parse(catalogBytes);
  const program = state({ program: seed.program, programMeta: seed.programMeta });
  const source = catalogSnapshot.exercises.find(exercise => exercise.id === seed.program[0].libraryId);
  const metricIds = source.exerciseMetrics;
  const metricDefinitions = Metrics.definitionsForIds(metricIds).value;
  const metricValues = metricDefinitions.map(({ id, unit, semantic }) => ({
    metricId: id, unit, value: semantic === "loadKg" ? 40 : 8,
  }));
  const row = {
    setIndex: 0, sourceLibraryId: source.id, metricType: "source_metrics@1", metricOrigin: "source_catalog",
    metricIds, metricDefinitions, metricValues, equipmentId: null, restSeconds: null,
    loadingConvention: "external", loadingModel: { bodyweightCoefficient: source.bodyweight },
    loadingContext: { bodyweightKg: null, bodyweightContributionEnabled: false, externalLoadMultiplier: 1,
      loadingConvention: "external", bodyweightCoefficient: source.bodyweight },
    load: 40, reps: 8, rir: null,
  };
  const metricState = state({ log: [row] });

  assert.throws(() => Catalog.snapshot(), /Await/);
  assert.equal(Schema.isValidStateShape(state({ log: [{}] })), true);
  assert.equal(Schema.isValidStateShape(program), false);
  assert.equal(Schema.isSafeLogRow(row), false);
  assert.equal(Schema.isValidStateShape(metricState), false);
  assert.equal(Schema.isValidStateShape(program, { catalogSnapshot }), true);
  assert.equal(Schema.isValidStateShape(metricState, { catalogSnapshot }), true);

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: true, text: async () => catalogBytes });
    await Catalog.load();
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(Schema.isValidStateShape(program), true);
  assert.equal(Schema.isValidStateShape(metricState), true);
  assert.equal(Schema.isValidStateShape(state({ log: [{ ...row, load: 39 }] })), false);
  assert.equal(Schema.isValidStateShape(state({ log: [{ ...row, equipmentId: source.id }] })), false);
  assert.equal(Schema.isValidStateShape(state({ programMeta: { programDefinition: {} } })), false);
  assert.equal(Schema.isValidStateShape(program, { catalogSnapshot: null }), false);
});

function recoveryRecord() {
  return {
    schemaVersion: 1, transitionId: "recovery", kind: "recovery_week", createdAt: instant, status: "committed",
    predecessor: { programId: "program", blockId: "previous" }, diagnosis: {}, derivation: {},
    progressionContract: {}, archiveId: null, confirmedAt: later, proposalHash: "a".repeat(64),
    diff: { days: [], exercises: [], prescriptions: [], recoveryWeek: {
      schemaVersion: 1, policyVersion: 2, transitionId: "recovery", blockId: "successor",
      activePeriod: "nextBlockWeek1", eligibilityEvidence: { sourceBlockId: "previous" },
      baseProgramFingerprint: "fingerprint", entries: [{}], createdAt: instant, confirmedAt: later,
      reassessmentDueAt: later, reassessmentOutcome: null,
    } },
  };
}

test("recovery carrier classifies known malformed records, conflicts and unknown envelopes", () => {
  const valid = recoveryRecord();
  const carrier = { schemaVersion: 1, records: [valid], quarantine: [] };
  assert.equal(Schema.classifyRecoveryCarrier(undefined).kind, "absent");
  assert.equal(Schema.isValidRecoveryTransitions(carrier), true);
  assert.deepEqual(Schema.classifyRecoveryCarrier(carrier).valid, [valid]);
  assert.equal(Schema.classifyRecoveryCarrier(carrier).needsEvidence, false);

  const malformed = { ...valid, status: "pending" };
  const snapshot = state({ recoveryTransitions: { ...carrier, records: [malformed] } });
  const raw = JSON.stringify(snapshot);
  assert.equal(Schema.isValidStateShape(snapshot), false);
  assert.deepEqual(Schema.carrierReadStatus(snapshot, raw), {
    status: "valid", raw, parsed: snapshot,
    recoveryCarrierClassification: { kind: "known", valid: [], malformed: [malformed], conflicts: [], needsEvidence: true },
  });
  assert.equal(Schema.carrierReadStatus({ ...snapshot, log: null }, raw), null);
  assert.equal(Schema.carrierReadStatus(state(), "{}"), null);

  const conflict = structuredClone(valid);
  conflict.proposalHash = "b".repeat(64);
  assert.deepEqual(Schema.classifyRecoveryCarrier({ ...carrier, records: [valid, conflict] }).conflicts,
    [{ targetBlockId: "successor", records: [valid, conflict] }]);
  for (const unknown of [{ ...carrier, schemaVersion: 2 }, { ...carrier, extra: true },
    { ...carrier, records: [{ ...valid, extra: true }] }, { ...carrier, quarantine: [{}] }]) {
    assert.equal(Schema.isValidRecoveryTransitions(unknown), false);
    assert.deepEqual(Schema.classifyRecoveryCarrier(unknown), { kind: "unknown" });
    assert.equal(Schema.carrierReadStatus(state({ recoveryTransitions: unknown }), raw), null);
  }
});

test("state validation and pending transaction parsing validate the previous revision together", () => {
  const previous = state({ [Schema.STORAGE_REV]: 1, optional: undefined });
  const effect = { kind: "clear-draft", expectedRaw: "prior draft", precondition: "abort-changed" };
  const receipt = { version: 1, id: "txn", effect, previous };
  const snapshot = state({ [Schema.STORAGE_REV]: 2, [Schema.STORAGE_DRAFT_TXN]: receipt });
  assert.equal(Schema.isValidStateShape(snapshot), true);
  const pending = Schema.pendingDraftTransaction(snapshot);
  assert.deepEqual(pending, { id: "txn", effect, previous });
  assert.notEqual(pending.previous, previous);
  for (const invalid of [
    { ...receipt, effect: { ...effect, precondition: "match-only" } },
    { ...receipt, previous: { ...previous, log: null } },
    { ...receipt, previous: { ...previous, [Schema.STORAGE_REV]: 2 } },
    { ...receipt, previous: { ...previous, [Schema.STORAGE_DRAFT_TXN]: receipt } },
  ]) {
    const candidate = { ...snapshot, [Schema.STORAGE_DRAFT_TXN]: invalid };
    assert.equal(Schema.pendingDraftTransaction(candidate), null);
    assert.equal(Schema.isValidStateShape(candidate), false);
  }
  assert.equal(Schema.draftEffectOutcome(null).status, "none");
  assert.equal(Schema.draftEffectOutcome({ ...effect, expectedRaw: false }).status, "invalid");
  assert.equal(Schema.draftEffectOutcome(Object.assign(Object.create({ legacy: true }), effect)).status, "valid");
  assert.equal(Schema.readRevision(snapshot), 2);
  assert.equal(Schema.readRevision({ [Schema.STORAGE_REV]: -0 }), 0);
  assert.equal(Schema.readRevision({ [Schema.STORAGE_REV]: -0 }, true), -0);
});

test("version-one transitions and setup receipts keep their individual contracts", () => {
  const shared = { schemaVersion: 1, transitionId: "transition", proposalHash: "hash" };
  const incoming = { ...shared, status: "committed", archiveId: "archive", confirmedAt: later,
    successor: { programId: "successor" }, predecessor: { programId: "program" } };
  const outgoing = { ...shared, successorProgramId: "successor" };
  assert.equal(Schema.isCoherentV1TransitionIn(incoming), true);
  assert.equal(Schema.isCoherentV1TransitionIn({ ...incoming, successor: {} }), false);
  assert.equal(Schema.isCoherentV1TransitionIn({ ...incoming, status: "pending" }), false);
  assert.equal(Schema.isCoherentV1TransitionOut(outgoing), true);
  assert.equal(Schema.isCoherentV1TransitionOut({ ...outgoing, transitionId: " " }), false);
  assert.equal(Schema.isCoherentV1TransitionOut({ ...outgoing, schemaVersion: 2 }), false);
  assert.equal(Schema.isValidStateShape(state({
    programMeta: { transitionIn: incoming }, programHistory: [{ transitionOut: outgoing }],
  })), true);

  const raw = "x".repeat(70001);
  const marker = Schema.setupActivationMarker(raw, "program");
  assert.ok(Entry.MAX_DRAFT_ENVELOPE_BYTES > raw.length);
  assert.equal(Schema.isValidSetupActivationMarker(marker, 70000), false);
  assert.equal(Schema.setupActivationMatches(marker, raw, "program"), true);
  assert.equal(Schema.isValidSetupActivationMarker({ ...marker, revision: 0 }), false);
});

test("settings preserve unknown fields and normalize legacy numeric values", () => {
  const input = {
    jumpPct: "3", hardRir: 12, restSec: "30.6", unit: "lb", lang: "pt",
    rirMode: "effort", effortScale: "reps", notify: { timer: false, future: [1] }, future: { value: 4 },
  };
  const i18n = {
    normalizeLang: lang => lang === "pt" || lang === "en" ? lang : null,
    detectLang: () => { throw new Error("state-schema must not call detectLang"); },
  };
  const normalized = Schema.normalizeSettings(input, { i18n });
  assert.deepEqual(normalized, {
    ...Schema.DEFAULTS, jumpPct: 3, restSec: 31, unit: "lb", lang: "pt", rirMode: "numeric",
    notify: { ...Schema.DEFAULTS.notify, timer: false, future: [1] }, future: { value: 4 },
  });
  assert.notEqual(normalized.future, input.future);
  assert.equal(input.effortScale, "reps");
  assert.equal(Schema.normalizeSettings({}, { i18n }).lang, "en");
  assert.equal(Schema.normalizeSettings({}, { i18n, defaultLang: "pt" }).lang, "pt");
  // Even with the real RepForgeI18n global loaded, schema normalization must never read navigator.
  const prevI18n = globalThis.RepForgeI18n;
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  let navigatorReads = 0;
  try {
    globalThis.RepForgeI18n = I18n;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      get() { navigatorReads += 1; throw new Error("state-schema must not read navigator"); },
    });
    assert.equal(Schema.normalizeSettings({}).lang, "en");
    assert.equal(Schema.normalizeSettings({}, { defaultLang: "pt" }).lang, "pt");
    assert.equal(Schema.normalizeSettings({ lang: "pt" }).lang, "pt");
    assert.equal(navigatorReads, 0);
  } finally {
    if (prevI18n === undefined) delete globalThis.RepForgeI18n;
    else globalThis.RepForgeI18n = prevI18n;
    if (prevNavigator) Object.defineProperty(globalThis, "navigator", prevNavigator);
    else delete globalThis.navigator;
  }
});

test("log migration fills captured attribution and numbers once", () => {
  const snapshot = state({ program: [{ id: "slot", day: "A", name: "Lift", movementId: "manual" }],
    log: [{ name: "Lift", day: "A", load: "2,5", reps: "3", rir: "", primary: "Quads" }] });
  assert.equal(Schema.migrateLogSnapshot(snapshot), true);
  assert.deepEqual(snapshot.log, [{ name: "Lift", day: "A", load: 2.5, reps: 3, rir: 0, primary: "Quads",
    exerciseId: "slot", performedName: "Lift", performedMovementId: "manual", performedPrimary: "Quads", rirMeasured: false }]);
  assert.equal(Schema.migrateLogSnapshot(snapshot), false);
});

test("normalizeLoaded preserves incoming data and delegates row construction for active and archived programs", () => {
  const input = state({
    program: [{ id: "current" }], programHistory: [{ program: [{ id: "archived" }], meta: { name: "Old" } }],
    log: [{ session: "session", date: "2026-09-12", partialReps: 0 }],
    programMeta: { name: " Current " }, _storageRevision: 7,
    sessionTiming: {
      session: { startedAt: instant, completedAt: later, durationSeconds: 60 },
      deleted: { startedAt: instant, completedAt: later, durationSeconds: 60 },
    },
  });
  const options = {
    now: () => instant, uid: () => "program-id",
    normalizeProgramRows: (rows, lookup, { preserveLinkedSnapshot = false } = {}) =>
      rows.map(row => ({ ...row, preserveLinkedSnapshot, unknownLibraryId: lookup("missing") })),
    withExplicitProgramStructure: (program, meta, { freezeHistory = false } = {}) =>
      ({ program, meta: { ...meta, freezeHistory } }),
  };
  const before = structuredClone(input);
  // The stub hooks above add fields production never adds (freezeHistory), so this call is outside the C3 contract.
  const normalized = RawSchema.normalizeLoaded(input, options);
  assert.deepEqual(input, before);
  assert.deepEqual(normalized.program, [{ id: "current", preserveLinkedSnapshot: false, unknownLibraryId: null }]);
  assert.deepEqual(normalized.programHistory, [{
    program: [{ id: "archived", preserveLinkedSnapshot: true, unknownLibraryId: null }], meta: { name: "Old", freezeHistory: true },
  }]);
  assert.equal(normalized.programMeta.id, "program-id");
  assert.equal(normalized.programMeta.name, "Current");
  assert.equal(normalized.programMeta.started, "2026-09-12");
  assert.equal(normalized.programMeta.created, instant);
  assert.equal(normalized.settings.rirMode, "numeric");
  assert.deepEqual(normalized.log, [{ session: "session", date: "2026-09-12" }]);
  assert.deepEqual(normalized.sessionTiming, { session: input.sessionTiming.session });
  assert.equal(normalized._storageRevision, 7);
  assert.equal(Schema.normalizeLoaded(null, options).settings.rirMode, "effort");
  assert.throws(() => Schema.normalizeLoaded(state({ log: null }), options), /Invalid Taurifer state/);
});

test("Plan 088 C3: every declared normalized-state field is produced by a fixture", () => assertStateCoverage());
