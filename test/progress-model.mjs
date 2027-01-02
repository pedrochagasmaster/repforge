#!/usr/bin/env node
// progress-model.js against the known schedule in test/fixtures/progress-evidence-v1.json. The expectations are
// computed by hand from that schedule.
import assert from "node:assert/strict";
import "./week-review.mjs";
import "./findings.mjs";
import "./saved-profile.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixturePath = path.join(root, "test/fixtures/progress-evidence-v1.json");
const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
const modelPath = path.join(root, "progress-model.js");
const { default: model } = await import(pathToFileURL(modelPath).href);

assert.equal(fixture.kind, "taurifer-progress-evidence-fixtures");
assert.equal(fixture.schemaVersion, 1);

const { program, log, expected } = fixture;
const anchor = fixture.anchorDate;

const strength = expected.strengthEvidence;

const now = `${anchor}T12:00:00`;
const weekStatus = model.buildWeekStatus(program, { started: program.started, mesocycleLengthWeeks: program.mesocycleLengthWeeks }, log, now);
assert.equal(weekStatus.status, "in-progress");
assert.equal(weekStatus.completedSessions, expected.currentWeek.completedSessions);
assert.equal(weekStatus.plannedSessions, expected.currentWeek.plannedSessions);
assert.equal(weekStatus.completedWorkingSets, expected.currentWeek.completedWorkingSets);
assert.equal(weekStatus.plannedWorkingSets, expected.currentWeek.plannedWorkingSets);
assert.equal(weekStatus.outcome, undefined, "partial week must not carry a final weekly outcome");

const freshStatus = model.buildWeekStatus(program, { started: program.started, mesocycleLengthWeeks: program.mesocycleLengthWeeks }, [], now);
assert.equal(freshStatus.status, "in-progress", "a started week with zero logs is live, not failing");
assert.equal(freshStatus.completedSessions, 0);
assert.equal(freshStatus.outcome, undefined, "fresh program must not infer an outcome");

const noBlock = model.buildWeekStatus(program, { started: null, mesocycleLengthWeeks: program.mesocycleLengthWeeks }, [], now);
assert.equal(noBlock.status, "not-started");
assert.equal(noBlock.outcome, undefined);

const freshQueue = model.buildProgramActionQueue(program, { started: program.started }, [], {});
assert.deepEqual(freshQueue, expected.freshProgram.actionItems, "fresh program has no action items");

const review = model.buildReviewCheckpoint(program, { started: program.started, mesocycleLengthWeeks: program.mesocycleLengthWeeks }, log, now);
assert.equal(review.lifecycle, "active-block");
assert.equal(review.structuralActions.length, 0, "active-block checkpoint exposes no structural confirms");

for (const [exerciseId, exp] of Object.entries(strength)) {
  const series = model.buildStrengthEvidence("current-block", exerciseId, log, { started: program.started });
  assert.equal(series.points.length, exp.currentBlock.points, `${exerciseId} block points`);
  assert.equal(series.presentation, exp.currentBlock.presentation, `${exerciseId} presentation`);
  if (exp.currentBlock.evidenceState) {
    assert.equal(series.evidenceState, exp.currentBlock.evidenceState, `${exerciseId} evidence state`);
    assert.equal(series.reason, exp.currentBlock.reason, `${exerciseId} insufficiency reason`);
    assert.equal(series.outcome, undefined, `${exerciseId} insufficient carries no outcome`);
  }
}

const volume = model.buildVolumeEvidence("block-to-date", program, { started: program.started }, log, now);
assert.equal(volume.completedWorkingSets, expected.blockToDate.completedWorkingSets);
assert.equal(volume.plannedWorkingSets, expected.blockToDate.plannedWorkingSets);
assert.equal(volume.period.plannedSessions, expected.blockToDate.plannedSessions);
assert.equal(volume.period.elapsedNumberedWeeks, expected.blockToDate.elapsedNumberedWeeks);
assert.equal(volume.periodStatus, "in-progress");

const thisWeek = model.buildVolumeEvidence("this-week", program, { started: program.started }, log, now);
assert.equal(thisWeek.completedWorkingSets, expected.currentWeek.completedWorkingSets);
assert.equal(thisWeek.plannedWorkingSets, expected.currentWeek.plannedWorkingSets);
assert.equal(thisWeek.period.start, expected.currentWeek.start);
assert.equal(thisWeek.period.end, expected.currentWeek.end);
assert.equal(thisWeek.periodStatus, "in-progress", "partial week is in progress, not a decline");

const freshVolume = model.buildVolumeEvidence("block-to-date", program, { started: program.started }, [], now);
assert.equal(freshVolume.completedWorkingSets, 0);
assert.equal(freshVolume.evidenceState, "insufficient", "zero completed work is insufficient, not zero progress");

const effortGated = model.buildVolumeEvidence("this-week", program,
  { started: program.started, hardRir: 4 },
  [
    { session: "hard", date: "2026-09-14", load: 60, reps: 8, rir: 2, work: true },
    { session: "far", date: "2026-09-14", load: 60, reps: 8, rir: 5, work: true },
    { session: "missing", date: "2026-09-14", load: 60, reps: 8, work: true },
    { session: "warmup", date: "2026-09-14", load: 20, reps: 8, rir: 1, warmup: true, work: true },
  ], now);
assert.equal(effortGated.completedWorkingSets, 1,
  "volume evidence counts only hard working sets with a qualifying RIR");
assert.equal(effortGated.completedRows.length, 1,
  "the scoped volume projection exposes the same hard rows used by its total");

const prAll = model.buildPREvidence("all-history", log, { started: program.started })
  .filter((e) => e.exerciseId === "bench");
assert.deepEqual(prAll.map((e) => e.date), ["2026-08-24", "2026-08-31", "2026-09-07", "2026-09-14"], "bench load PRs across history");
const prBlock = model.buildPREvidence("current-block", log, { started: program.started })
  .filter((e) => e.exerciseId === "bench");
assert.deepEqual(prBlock.map((e) => e.date), ["2026-09-07", "2026-09-14"], "bench load PRs inside the block");
assert.equal(prBlock[0].priorValue, 80, "PR entry carries the prior top value");
assert.ok(prAll.every((e) => e.kind === "load"));

const benchAllSeries = model.buildStrengthEvidence("all-history", "bench", log, { started: program.started });
assert.equal(benchAllSeries.presentation, "trend");
assert.equal(benchAllSeries.evidenceCount, strength.bench.allHistory.points);

// Two sets of one workout tie on load and full reps: the point shows the larger partial count, in either order.
for (const counts of [[1, 3], [3, 1]]) {
  const tied = counts.map((partialReps, index) => ({ exerciseId: "bench", session: "tie-session", date: "2026-09-21", load: 100, reps: 6, rir: 0, partialReps, set: index + 1 }));
  const [point] = model.buildStrengthEvidence("all-history", "bench", tied, { started: program.started }).points;
  assert.equal(point.partialReps, 3, `the point keeps the 6+3 set when the sets arrive as ${counts.join(",")}`);
}
// Only two sets that both ended at 0 reps left can break a tie on partials.
const mixed = [{ rir: 1 }, { rir: 0, partialReps: 2 }].map((fields, index) =>
  ({ exerciseId: "bench", session: "mixed-session", date: "2026-09-22", load: 100, reps: 6, set: index + 1, ...fields }));
const [mixedPoint] = model.buildStrengthEvidence("all-history", "bench", mixed, { started: program.started }).points;
assert.equal(mixedPoint.partialReps, undefined, "a set with reps left cannot be out-partialled by a 0-left set");

const evidenceRecords = [
  { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 3, outcome: "improved" },
  { exerciseId: "squat", evidenceState: "insufficient", evidenceCount: 1, reason: "single-observation", outcome: "declined" },
];
const scopedRecords = model.normalizeEvidenceRecords(evidenceRecords, { scope: "current-block" });
assert.equal(scopedRecords[0].scope, "current-block", "the canonical record carries its scope");
assert.equal(scopedRecords[1].outcome, undefined, "normalization removes outcomes from insufficient records");
const canonicalMeta = { started: program.started, mesocycleLengthWeeks: program.mesocycleLengthWeeks, evidenceRecords };
assert.equal(model.buildStrengthEvidence("current-block", "bench", log, canonicalMeta).outcome, "improved",
  "Strength consumes the canonical evidence record");
assert.equal(model.buildStrengthEvidence("current-block", "squat", log, canonicalMeta).outcome, undefined,
  "an insufficient record cannot carry an outcome into Strength");
assert.deepEqual(model.buildReviewCheckpoint(program, canonicalMeta, log, now).observedOutcomes,
  [{ exerciseId: "bench", outcome: "improved" }], "Review consumes the same canonical record");
assert.deepEqual(model.buildProgramActionQueue(program, canonicalMeta, log, evidenceRecords).map((x) => x.destinationId),
  ["bench"], "the action queue excludes insufficient canonical records");
const allHistoryOnly = [{ exerciseId: "bench", scope: "all-history", evidenceState: "sufficient", evidenceCount: 3, outcome: "improved" }];
assert.deepEqual(model.buildProgramActionQueue(program, canonicalMeta, log, allHistoryOnly), [],
  "current-block action queue rejects an all-history-only record");
assert.deepEqual(model.buildReviewCheckpoint(program, { ...canonicalMeta, evidenceRecords: allHistoryOnly }, log, now).observedOutcomes, [],
  "current-block Review rejects an all-history-only record");
assert.equal(model.buildStrengthEvidence("current-block", "bench", log.map((row) => ({ ...row, capacity: 999 })), {
  started: program.started,
  evidenceRecords: [{ ...scopedRecords[0], scope: "current-block" }],
}).points.at(-1).value, 85, "Strength points keep load numeric instead of accepting a capacity display value");
assert.equal(model.buildStrengthEvidence("current-block", "bench", log, {
  started: program.started,
  evidenceRecords: [{ ...scopedRecords[0], scope: "all-history" }],
}).outcome, undefined, "an all-history record cannot leak into current-block Strength");

// The canonical record boundary rejects claims that do not carry an
// authoritative outcome/recommendation pair, and strips action vocabulary
// from neutral records.
assert.equal(model.normalizeEvidenceRecord({ exerciseId: "bench", scope: "current-block", evidenceState: "sufficient", evidenceCount: 2 }), null,
  "sufficient evidence without an outcome is not a valid canonical record");
assert.equal(model.normalizeEvidenceRecord({ exerciseId: "bench", scope: "current-block", evidenceState: "sufficient", evidenceCount: 2, outcome: "improved", recommendation: "review" }), null,
  "a recommendation inconsistent with the authoritative outcome is rejected");
assert.deepEqual(model.normalizeEvidenceRecord({ exerciseId: "bench", scope: "current-block", evidenceState: "insufficient", evidenceCount: 2, outcome: "improved", recommendation: "progress" }),
  { exerciseId: "bench", scope: "current-block", evidenceState: "insufficient", evidenceCount: 2, reason: "untested" },
  "insufficient evidence is neutral and cannot carry an action outcome");
assert.deepEqual(model.normalizeEvidenceRecord({ exerciseId: "bench", scope: "current-block", evidenceState: "insufficient", evidenceCount: 2, reason: "missing-effort", outcome: "declined" }),
  { exerciseId: "bench", scope: "current-block", evidenceState: "insufficient", evidenceCount: 2, reason: "missing-effort" },
  "insufficient evidence keeps its failure-to-prove reason without leaking an outcome");

// Provenance, not date alone, owns current-block scope. Chronology remains
// deterministic for two sessions recorded on the same day.
const provenanceRows = [
  { exerciseId: "bench", session: "old", date: "2026-09-10", created: "2026-09-10T08:00:00.000Z", blockId: "old-block", load: 200, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "early", date: "2026-09-10", created: "2026-09-10T09:00:00.000Z", blockId: "current-block", load: 100, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "late", date: "2026-09-10", created: "2026-09-10T18:00:00.000Z", blockId: "current-block", load: 105, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "legacy", date: "2026-09-11", created: "2026-09-11T08:00:00.000Z", load: 300, reps: 8, rir: 2, work: true },
];
const provenanceMeta = { started: "2026-09-01", mesocycleLengthWeeks: 2, blockId: "current-block" };
const scoped = model.buildStrengthEvidence("current-block", "bench", provenanceRows, provenanceMeta);
assert.deepEqual(scoped.points.map((point) => point.value), [100, 105],
  "current-block strength excludes foreign and legacy rows even on overlapping dates");
assert.deepEqual(scoped.points.map((point) => point.created), ["2026-09-10T09:00:00.000Z", "2026-09-10T18:00:00.000Z"],
  "same-day strength points use creation chronology");
const allHistory = model.buildStrengthEvidence("all-history", "bench", provenanceRows, provenanceMeta);
assert.deepEqual(allHistory.points.map((point) => point.value), [200, 100, 105, 300],
  "all-history explicitly retains foreign and legacy rows");

// Chronology is date-first. A missing creation timestamp is not an earlier
// event than a dated row merely because String(null) sorts first.
const mixedTimestampRows = [
  { exerciseId: "bench", session: "newer-date-no-created", date: "2026-09-16", load: 105, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "older-date-created", date: "2026-09-15", created: "2026-09-15T18:00:00.000Z", load: 100, reps: 8, rir: 2, work: true },
];
const mixedStrength = model.buildStrengthEvidence("all-history", "bench", mixedTimestampRows, {});
assert.deepEqual(mixedStrength.points.map((point) => point.value), [100, 105],
  "strength chronology orders by workout date before optional creation time");
assert.equal(mixedStrength.latest.session, "newer-date-no-created",
  "latest strength value follows the latest workout date when created is absent");
assert.deepEqual(mixedStrength.comparison, { from: 100, to: 105, absolute: 5, percentage: 5 },
  "latest/previous comparison uses the same mixed-timestamp chronology");
const mixedPrs = model.buildPREvidence("all-history", mixedTimestampRows, {});
assert.deepEqual(mixedPrs.map((entry) => ({ date: entry.date, value: entry.value, priorValue: entry.priorValue })),
  [{ date: "2026-09-16", value: 105, priorValue: 100 }],
  "PR chronology uses the same date-first ordering as Strength");

const chronologyRows = [
  { exerciseId: "bench", session: "z-no-created", date: "2026-09-17", load: 120, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "a-created", date: "2026-09-17", created: "2026-09-17T10:00:00.000Z", load: 115, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "z-created", date: "2026-09-18", created: "2026-09-18T10:00:00.000Z", load: 125, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "a-no-created", date: "2026-09-18", load: 122.5, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "b-tied", date: "2026-09-19", created: "2026-09-19T10:00:00.000Z", load: 130, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "a-tied", date: "2026-09-19", created: "2026-09-19T10:00:00.000Z", load: 127.5, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "b-no-created", date: "2026-09-20", load: 135, reps: 8, rir: 2, work: true },
  { exerciseId: "bench", session: "a-no-created-later", date: "2026-09-20", load: 132.5, reps: 8, rir: 2, work: true },
];
const chronology = model.buildStrengthEvidence("all-history", "bench", chronologyRows, {});
assert.deepEqual(chronology.points.map((point) => point.session), [
  "z-no-created", "a-created", "a-no-created", "z-created", "a-tied", "b-tied",
  "a-no-created-later", "b-no-created",
], "same-day chronology orders missing timestamps before present timestamps for a strict total order");
const legacyOnly = [{ exerciseId: "rdl", session: "legacy", date: "2026-09-10", load: 80, reps: 8, rir: 2, work: true }];
assert.equal(model.buildStrengthEvidence("current-block", "rdl", legacyOnly, provenanceMeta).evidenceCount, 0,
  "legacy rows without block provenance do not silently enter a modern current block");
assert.equal(model.buildStrengthEvidence("all-history", "rdl", legacyOnly, provenanceMeta).evidenceCount, 1,
  "legacy rows remain available in explicit all-history mode");
const scopedVolume = model.buildVolumeEvidence("this-week", program, {
  ...provenanceMeta, hardRir: 4, weekPrescriptions: [{ plannedSessions: 1, plannedWorkingSets: 2 }],
}, provenanceRows, "2026-09-10T12:00:00");
assert.equal(scopedVolume.completedWorkingSets, 2,
  "volume uses the same current-block provenance boundary as Strength");

const rdlComparison = model.buildStrengthEvidence("current-block", "rdl", log, { started: program.started });
assert.equal(rdlComparison.presentation, "comparison");
assert.equal(rdlComparison.evidenceState, "insufficient",
  "a point count alone cannot promote Strength without an authoritative comparable outcome");
assert.equal(rdlComparison.comparison.absolute, 2.5, "two-point comparison keeps an absolute numeric delta");
assert.ok(Math.abs(rdlComparison.comparison.percentage - 2.5) < 0.000001,
  "two-point comparison keeps the percentage delta");

const prescribed = model.buildVolumeEvidence("block-to-date", program, {
  started: program.started,
  mesocycleLengthWeeks: program.mesocycleLengthWeeks,
  weekPrescriptions: [
    { plannedSessions: 3, plannedWorkingSets: 6 },
    { plannedSessions: 3, plannedWorkingSets: 12 },
    { plannedSessions: 3, plannedWorkingSets: 12 },
  ],
}, log, "2026-09-16T12:00:00");
assert.equal(prescribed.plannedWorkingSets, 30,
  "block-to-date preserves the recovery-week prescription after the overlay is inactive");

const compactHistory = model.buildVolumeEvidence("block-to-date", program, {
  started: program.started,
  mesocycleLengthWeeks: program.mesocycleLengthWeeks,
  plannedVolumeHistory: {
    schemaVersion: 1,
    throughWeek: 2,
    plannedSessions: 6,
    plannedWorkingSets: 18,
    muscles: { direct: { Chest: 12 }, secondary: { Triceps: 3 } },
  },
  weekPrescriptions: [
    { week: 3, plannedSessions: 3, plannedWorkingSets: 12 },
  ],
}, log, "2026-09-16T12:00:00");
assert.equal(compactHistory.plannedWorkingSets, 30,
  "the model consumes the compact historical aggregate once and adds only uncovered weeks");
assert.equal(compactHistory.period.plannedSessions, 9,
  "the model preserves aggregate sessions while projecting the current week");

const completedBlock = model.buildVolumeEvidence("block-to-date", program, {
  started: program.started,
  mesocycleLengthWeeks: program.mesocycleLengthWeeks,
  weekPrescriptions: Array.from({ length: 4 }, () => ({ plannedSessions: 3, plannedWorkingSets: 11 })),
}, [...log, { session: "after-block", date: "2026-10-01", exercise: "bench", load: 100, reps: 8, work: true }], "2026-10-02T12:00:00");
assert.equal(completedBlock.periodStatus, "complete", "completed block volume is a closed period");
assert.equal(completedBlock.period.end, "2026-09-27", "completed block ends at its durable block boundary");
assert.equal(completedBlock.plannedWorkingSets, 44, "completed block sums every numbered prescription once");
assert.equal(completedBlock.completedWorkingSets, expected.blockToDate.completedWorkingSets,
  "completed block excludes post-block work from its historical denominator");

// Architecture-audit acceptance: deterministic, correction-sensitive,
// identity-stable, and archive/current-separated.
const source = fs.readFileSync(modelPath, "utf8");
for (const forbidden of ["document", "localStorage", "sessionStorage", "XMLHttpRequest", "fetch("]) {
  assert.ok(!source.includes(forbidden), `pure model must not contain ${forbidden}`);
}

const metaWith = { started: program.started, mesocycleLengthWeeks: program.mesocycleLengthWeeks };
const runAll = () => ({
  week: model.buildWeekStatus(program, metaWith, log, now),
  queue: model.buildProgramActionQueue(program, metaWith, log, []),
  review: model.buildReviewCheckpoint(program, metaWith, log, now),
  strength: model.buildStrengthEvidence("current-block", "bench", log, metaWith),
  volume: model.buildVolumeEvidence("block-to-date", program, metaWith, log, now),
  prs: model.buildPREvidence("current-block", log, metaWith),
});
assert.deepEqual(runAll(), runAll(), "identical snapshots produce identical results");

// A same-length correction (one row's load fixed in place) must change the
// result: no memo may survive on array length or last timestamp.
const corrected = log.map((r) => r.session === "s-b3" ? { ...r, load: 84 } : r);
assert.notDeepEqual(
  model.buildStrengthEvidence("current-block", "bench", corrected, metaWith).points,
  model.buildStrengthEvidence("current-block", "bench", log, metaWith).points,
  "same-length correction invalidates the prior projection");

// A display-name change never moves movement identity: matching is by
// exercise id, so evidence is unchanged when only the display label differs.
const renamed = log.map((r) => r.exercise === "bench" ? { ...r, name: "Bench press (renamed)" } : r);
assert.deepEqual(
  model.buildStrengthEvidence("current-block", "bench", renamed, metaWith),
  model.buildStrengthEvidence("current-block", "bench", log, metaWith),
  "display rename does not change movement identity");

// Archived (pre-block) evidence never leaks into the current-block scope.
const blockPoints = model.buildStrengthEvidence("current-block", "bench", log, metaWith).points.map((p) => p.value);
assert.deepEqual(blockPoints, [80, 82.5, 85], "current-block scope excludes archived pre-block rows");

const afterBlock = [...log, { session: "s-after", date: "2026-09-28", exercise: "bench", load: 90, reps: 8, work: true }];
assert.deepEqual(
  model.buildStrengthEvidence("current-block", "bench", afterBlock, metaWith).points.map((p) => p.value),
  [80, 82.5, 85],
  "current-block scope also excludes rows after the durable block end"
);
assert.equal(
  model.buildStrengthEvidence("all-history", "bench", afterBlock, metaWith).points.at(-1).value,
  90,
  "all-history scope retains post-block rows explicitly"
);

// Permutation-invariant chronology across same-day rows mixing present and missing created timestamps.
const sameDay = [
  { session: "a", date: "2026-09-14", created: "2026-09-14T18:00:00Z", exercise: "bench", load: 80, reps: 8, rir: 1, work: true },
  { session: "b", date: "2026-09-14", created: null, exercise: "bench", load: 80, reps: 8, rir: 1, work: true },
  { session: "c", date: "2026-09-14", created: "2026-09-14T08:00:00Z", exercise: "bench", load: 80, reps: 8, rir: 1, work: true },
];
for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
  const ordered = order.map((idx) => sameDay[idx]);
  const series = model.buildStrengthEvidence("all-history", "bench", ordered, {});
  assert.deepEqual(series.points.map((p) => p.session), ["b", "c", "a"],
    `chronology is permutation-invariant for order ${order.join(",")}`);
  assert.equal(series.latest.session, "a", `latest session stays deterministic for order ${order.join(",")}`);
}

// Unmeasured effort (null, empty, whitespace, or rirMeasured: false) is never counted as a hard working set.
const unmeasuredRows = [
  { session: "u1", date: "2026-09-01", exercise: "bench", load: 80, reps: 8, rir: null, work: true },
  { session: "u1", date: "2026-09-01", exercise: "bench", load: 80, reps: 8, rir: "", work: true },
  { session: "u1", date: "2026-09-01", exercise: "bench", load: 80, reps: 8, rir: " ", work: true },
  { session: "u1", date: "2026-09-01", exercise: "bench", load: 80, reps: 8, rir: 0, rirMeasured: false, work: true },
  { session: "u1", date: "2026-09-01", exercise: "bench", load: 80, reps: 8, rir: 1, rirMeasured: true, work: true },
];
assert.equal(
  model.buildVolumeEvidence("block-to-date", program, { ...metaWith, hardRir: 0 }, unmeasuredRows, "2026-09-02").completedWorkingSets,
  0,
  "hardRir: 0 counts neither unmeasured RIR nor RIR 1 sets"
);
assert.equal(
  model.buildVolumeEvidence("block-to-date", program, { ...metaWith, hardRir: 2 }, unmeasuredRows, "2026-09-02").completedWorkingSets,
  1,
  "only measured RIR within hardRir counts toward completed working sets"
);

// Future program start returns not-started consistently across Week Status and both Volume scopes.
const futureMeta = { started: "2026-05-11", mesocycleLengthWeeks: 6 };
const futureWeek = model.buildWeekStatus(program, futureMeta, [], "2026-05-03");
const futureThisWeek = model.buildVolumeEvidence("this-week", program, futureMeta, [], "2026-05-03");
const futureBlock = model.buildVolumeEvidence("block-to-date", program, futureMeta, [], "2026-05-03");
assert.equal(futureWeek.week, null, "future program start has no active week number");
assert.equal(futureWeek.status, "not-started", "future program start reports week status not-started");
assert.equal(futureThisWeek.periodStatus, "not-started", "future program start reports this-week volume not-started");
assert.equal(futureBlock.periodStatus, "not-started", "future program start reports block-to-date volume not-started");

// Issue #1106: Next-block evidence thresholds, action ordering, and recovery priority.
{
  assert.equal(model.NEXT_BLOCK_THRESHOLDS.minSessions, 2);
  assert.equal(model.NEXT_BLOCK_THRESHOLDS.minComparableLifts, 2);

  const nbProgram = [
    { id: "bench", day: "Day 1", sets: 3, primary: "Chest" },
    { id: "squat", day: "Day 2", sets: 3, primary: "Quads" },
    { id: "row", day: "Day 3", sets: 3, primary: "Back" },
  ];
  const nbMeta = { started: "2026-08-03", mesocycleLengthWeeks: 4, mesocycleStatus: "completed", blockId: "blk-1" };
  const nbNow = "2026-08-31T12:00:00";

  // Active block remains strictly read-only.
  const activeReview = model.buildReviewCheckpoint(nbProgram, { ...nbMeta, mesocycleStatus: "active" }, [], "2026-08-17T12:00:00");
  assert.equal(activeReview.lifecycle, "active-block");
  assert.deepEqual(activeReview.structuralActions, []);
  assert.deepEqual(activeReview.actionOrder, []);
  assert.equal(activeReview.nextBlock, null);

  // Sparse data (no sessions): ineligible, explains limitation, repeat first, recovery last, new-program offered.
  const noSessions = model.buildReviewCheckpoint(nbProgram, { ...nbMeta, evidenceRecords: [] }, [], nbNow);
  assert.equal(noSessions.nextBlock.eligible, false);
  assert.equal(noSessions.nextBlock.limitationReason, "no-sessions");
  assert.equal(noSessions.nextBlock.recoveryPriority, false);
  assert.equal(noSessions.actionOrder[0], "repeat", "sparse data puts literal repeat first, not recovery");
  assert.ok(noSessions.actionOrder.includes("new-program"), "Review offers creating a new program");
  assert.equal(noSessions.actionOrder.at(-1), "recovery-week", "recovery is still available without false priority");
  assert.ok(!noSessions.actionOrder.includes("generate-next-block"));

  // Missing effort records: ineligible with missing-effort limitation.
  const missingEffort = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "insufficient", evidenceCount: 2, reason: "missing-effort" },
      { exerciseId: "squat", evidenceState: "insufficient", evidenceCount: 2, reason: "missing-effort" },
    ],
  }, [], nbNow);
  assert.equal(missingEffort.nextBlock.eligible, false);
  assert.equal(missingEffort.nextBlock.limitationReason, "missing-effort");

  // Incomparable history: ineligible with incomparable-data limitation.
  const incomparable = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "insufficient", evidenceCount: 2, reason: "changed-load" },
      { exerciseId: "squat", evidenceState: "insufficient", evidenceCount: 2, reason: "incompatible-exposure" },
    ],
  }, [], nbNow);
  assert.equal(incomparable.nextBlock.eligible, false);
  assert.equal(incomparable.nextBlock.limitationReason, "incomparable-data");

  // Only 1 comparable lift in a 3-lift program: below threshold -> sparse-data.
  const oneLift = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 3, outcome: "improved" },
      { exerciseId: "squat", evidenceState: "insufficient", evidenceCount: 1, reason: "single-observation" },
    ],
  }, [], nbNow);
  assert.equal(oneLift.nextBlock.eligible, false);
  assert.equal(oneLift.nextBlock.limitationReason, "sparse-data");

  // Single-exercise program meets threshold with 1 comparable lift (>= 2 sessions).
  const singleProgram = model.buildReviewCheckpoint([{ id: "bench", day: "Day 1", sets: 3, primary: "Chest" }], {
    ...nbMeta,
    evidenceRecords: [{ exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 2, outcome: "improved" }],
  }, [], nbNow);
  assert.equal(singleProgram.nextBlock.eligible, true);
  assert.equal(singleProgram.actionOrder[0], "generate-next-block");

  // Mixed results meeting threshold: generate-next-block is primary, recovery NOT prioritized from one decline.
  const mixed = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 4, outcome: "improved" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 4, outcome: "declined" },
      { exerciseId: "row", evidenceState: "sufficient", evidenceCount: 4, outcome: "maintained" },
    ],
    recoveryQualifyingPatterns: ["knee-dominant"],
    stalledCount: 0,
    recurringFatigue: false,
  }, [], nbNow);
  assert.equal(mixed.nextBlock.eligible, true);
  assert.equal(mixed.nextBlock.recoveryPriority, false, "single primary pattern decline never prioritizes recovery");
  assert.equal(mixed.actionOrder[0], "generate-next-block");
  assert.equal(mixed.actionOrder.at(-1), "recovery-week");
  assert.ok(mixed.actionOrder.includes("new-program"));
  assert.ok(mixed.actionOrder.includes("repeat"));

  // Clear multi-pattern decline/fatigue gives recovery priority while keeping generate-next-block available.
  const fatigued = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 4, outcome: "declined" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 4, outcome: "declined" },
      { exerciseId: "row", evidenceState: "sufficient", evidenceCount: 4, outcome: "maintained" },
    ],
    recoveryNegativePatterns: ["knee-dominant", "horizontal press"],
    recoveryQualifyingPatterns: ["knee-dominant", "horizontal press"],
    stalledCount: 1,
    recurringFatigue: true,
  }, [], nbNow);
  assert.equal(fatigued.nextBlock.eligible, true);
  assert.equal(fatigued.nextBlock.recoveryPriority, true);
  assert.equal(fatigued.nextBlock.recoveryReason, "multi-pattern-decline");
  assert.equal(fatigued.actionOrder[0], "recovery-week");
  assert.equal(fatigued.actionOrder[1], "generate-next-block");

  // Regression cases for tightened recovery prioritization (Requirement 3):
  // 1. Two declines concentrated in ONE pattern + a stable (maintained) exercise in another pattern -> NO recovery priority.
  const onePatternTwoDeclines = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 4, outcome: "declined" },
      { exerciseId: "incline", evidenceState: "sufficient", evidenceCount: 4, outcome: "declined" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 4, outcome: "maintained" },
    ],
    recoveryNegativePatterns: ["horizontal press"],
    recoveryQualifyingPatterns: ["horizontal press", "knee-dominant"],
    stalledCount: 0,
    recurringFatigue: false,
  }, [], nbNow);
  assert.equal(onePatternTwoDeclines.nextBlock.recoveryPriority, false,
    "two declines in one pattern plus a stable exercise in another must not prioritize recovery");
  assert.equal(onePatternTwoDeclines.actionOrder[0], "generate-next-block");
  assert.ok(onePatternTwoDeclines.actionOrder.includes("recovery-week"), "recovery remains manually accessible");

  // 2. Single decline alongside several maintained exercises -> NO recovery priority.
  const singleDeclineMaintained = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 4, outcome: "declined" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 4, outcome: "maintained" },
      { exerciseId: "rdl", evidenceState: "sufficient", evidenceCount: 4, outcome: "maintained" },
    ],
    recoveryNegativePatterns: ["horizontal press"],
    recoveryQualifyingPatterns: ["horizontal press", "knee-dominant", "hip/hinge"],
    stalledCount: 0,
    recurringFatigue: false,
  }, [], nbNow);
  assert.equal(singleDeclineMaintained.nextBlock.recoveryPriority, false,
    "single decline with maintained patterns must not prioritize recovery");
  assert.ok(singleDeclineMaintained.actionOrder.includes("recovery-week"));

  // 3. Genuine multi-pattern deterioration (without recurring fatigue) -> recovery priority via multi-pattern-decline.
  const multiPatternDecline = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 4, outcome: "declined" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 4, outcome: "maintained" },
    ],
    // Squat stalled with sufficient evidence -> independently supported negative evidence in knee-dominant.
    recoveryNegativePatterns: ["horizontal press", "knee-dominant"],
    recoveryQualifyingPatterns: ["horizontal press", "knee-dominant"],
    stalledCount: 1,
    recurringFatigue: false,
  }, [], nbNow);
  assert.equal(multiPatternDecline.nextBlock.recoveryPriority, true);
  assert.equal(multiPatternDecline.nextBlock.recoveryReason, "multi-pattern-decline");
  assert.equal(multiPatternDecline.actionOrder[0], "recovery-week");

  // 4. Missed sessions without performance deterioration -> NO recovery priority.
  const missedNoDecline = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 2, outcome: "improved" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 2, outcome: "maintained" },
    ],
    recoveryNegativePatterns: [],
    recoveryQualifyingPatterns: ["knee-dominant"],
    stalledCount: 0,
    recurringFatigue: false,
  }, [
    { session: "m1", date: "2026-08-03", blockId: "blk-1", exerciseId: "bench", load: 80, reps: 8, rir: 2, work: true },
    { session: "m2", date: "2026-08-17", blockId: "blk-1", exerciseId: "bench", load: 82.5, reps: 8, rir: 2, work: true },
  ], nbNow);
  assert.equal(missedNoDecline.nextBlock.recoveryPriority, false,
    "missed sessions without deterioration must not prioritize recovery");
  assert.equal(missedNoDecline.actionOrder[0], "generate-next-block");
  assert.ok(missedNoDecline.actionOrder.includes("recovery-week"));

  // 5. Recurring fatigue with adequate supporting evidence -> recovery priority via recurring-fatigue.
  const recurringFatigueSupported = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 4, outcome: "maintained" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 4, outcome: "maintained" },
    ],
    recoveryNegativePatterns: [],
    recoveryQualifyingPatterns: ["horizontal press", "knee-dominant"],
    stalledCount: 0,
    recurringFatigue: true,
  }, [], nbNow);
  assert.equal(recurringFatigueSupported.nextBlock.recoveryPriority, true);
  assert.equal(recurringFatigueSupported.nextBlock.recoveryReason, "recurring-fatigue");
  assert.equal(recurringFatigueSupported.actionOrder[0], "recovery-week");

  // 6. Sparse or incomparable evidence (even if recurringFatigue flag is set) -> NO recovery priority, recovery still accessible.
  const sparseFatigue = model.buildReviewCheckpoint(nbProgram, {
    ...nbMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "insufficient", evidenceCount: 0, reason: "untested" },
      { exerciseId: "squat", evidenceState: "insufficient", evidenceCount: 0, reason: "untested" },
    ],
    recoveryNegativePatterns: [],
    recoveryQualifyingPatterns: [],
    recurringFatigue: true,
  }, [], nbNow);
  assert.equal(sparseFatigue.nextBlock.eligible, false);
  assert.equal(sparseFatigue.nextBlock.limitationReason, "no-sessions",
    "untested program records with zero sessions still report no-sessions");
  assert.equal(sparseFatigue.nextBlock.recoveryPriority, false,
    "sparse evidence never prioritizes recovery");
  assert.ok(sparseFatigue.actionOrder.includes("recovery-week"));
}

// Extended-block regression fixture (Requirement 2): 7 prescribed weeks, 21 planned sessions,
// 227 planned working sets, 22 completed sessions over 10 calendar weeks (5 after planned end).
{
  const extPath = path.join(root, "test/fixtures/extended-block-v1.json");
  const ext = JSON.parse(fs.readFileSync(extPath, "utf8"));
  const extNow = `${ext.anchorDate}T12:00:00`;

  const bounds = model.evidenceBounds("current-block", ext.meta, extNow);
  assert.equal(bounds.start, ext.meta.started);
  assert.equal(bounds.plannedEnd, ext.expected.plannedEnd);
  assert.equal(bounds.extended, true);

  const blockRows = model.blockEvidenceRows(ext.log, ext.meta, extNow);
  assert.ok(blockRows.every((r) => r.blockId === ext.meta.blockId), "never includes foreign or legacy rows");
  assert.ok(blockRows.every((r) => r.date >= ext.meta.started), "never includes pre-start rows");
  assert.equal(new Set(blockRows.map((r) => r.session)).size, ext.expected.completedSessions,
    "all 22 sessions (17 in-calendar + 5 post-calendar) belong to the reviewed block");

  const vol = model.buildVolumeEvidence("block-to-date", ext.program, ext.meta, ext.log, extNow);
  assert.equal(vol.period.plannedSessions, ext.expected.plannedSessions, "prescribed 21 planned sessions are preserved");
  assert.equal(vol.period.plannedWorkingSets, ext.expected.plannedWorkingSets, "prescribed 227 planned working sets are never inflated");
  assert.equal(vol.completedSessions, ext.expected.completedSessions, "all 22 completed sessions count toward block-to-date volume");
  assert.equal(vol.period.plannedEnd, ext.expected.plannedEnd);
  assert.equal(vol.period.end, ext.expected.actualExecutionEnd, "period end reflects actual extended execution date");

  const benchSeries = model.buildStrengthEvidence("current-block", "bench", ext.log, { ...ext.meta, asOf: ext.anchorDate });
  assert.equal(benchSeries.evidenceCount, ext.expected.benchPoints, "strength series includes post-calendar bench sessions");
  assert.equal(benchSeries.latest.value, ext.expected.benchLatestLoad, "latest bench load comes from session 22 after planned end");

  const prs = model.buildPREvidence("current-block", ext.log, { ...ext.meta, asOf: ext.anchorDate })
    .filter((p) => p.exerciseId === "bench");
  assert.equal(prs.at(-1).value, ext.expected.benchLatestLoad, "current-block PRs include session 22");

  const checkpoint = model.buildReviewCheckpoint(ext.program, {
    ...ext.meta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 8, outcome: "improved" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 7, outcome: "improved" },
      { exerciseId: "ohp", evidenceState: "sufficient", evidenceCount: 7, outcome: "improved" },
    ],
  }, ext.log, extNow);
  assert.equal(checkpoint.lifecycle, "block-complete");
  assert.equal(checkpoint.nextBlock.eligible, true);
  assert.equal(checkpoint.nextBlock.completedSessions, 22);
  assert.equal(checkpoint.nextBlock.plannedSessions, 21);
  assert.equal(checkpoint.nextBlock.adherenceRatio, 1, "adherence remains capped at 100%");

  // Archival boundary stops attribution cleanly even for rows carrying the same blockId after completedAt.
  const archivedMeta = { ...ext.meta, completedAt: "2026-08-01T12:00:00.000Z" };
  const archivedRows = model.blockEvidenceRows(ext.log, archivedMeta, extNow);
  assert.equal(new Set(archivedRows.map((r) => r.session)).size, 20, "archival boundary excludes sessions after completedAt");
  const archivedVol = model.buildVolumeEvidence("block-to-date", ext.program, archivedMeta, ext.log, extNow);
  assert.equal(archivedVol.completedSessions, 20, "extended block volume matches blockEvidenceRows at archival boundary");
  assert.equal(archivedVol.periodStatus, "complete");
  assert.equal(archivedVol.period.plannedSessions, ext.expected.plannedSessions);
  assert.equal(archivedVol.period.plannedWorkingSets, ext.expected.plannedWorkingSets);

  // Legacy backup without blockId preserves the original 7-week calendar boundary (17 sessions, no post-calendar leakage).
  const legacyMeta = { ...ext.meta };
  delete legacyMeta.blockId;
  const legacyLog = ext.log.filter((r) => r.blockId === ext.meta.blockId).map(({ blockId, ...rest }) => rest);
  const legacyVol = model.buildVolumeEvidence("block-to-date", ext.program, legacyMeta, legacyLog, extNow);
  assert.equal(legacyVol.completedSessions, ext.expected.inCalendarSessions,
    "legacy backup without blockId preserves the original 7-week calendar boundary");
  assert.equal(legacyVol.period.plannedSessions, ext.expected.plannedSessions);
  assert.equal(legacyVol.period.plannedWorkingSets, ext.expected.plannedWorkingSets);
}

// Completion boundary consistency across early completion, normal completion, and extended completion.
{
  const prog = [
    { id: "bench", day: "Day 1", sets: 4, primary: "Chest" },
    { id: "squat", day: "Day 2", sets: 4, primary: "Quads" },
    { id: "row", day: "Day 3", sets: 3, primary: "Back" },
  ];
  const mkSession = (session, date, blockId, load = 80) => [
    { session, date, exerciseId: "bench", day: "Day 1", load, reps: 8, rir: 1, rirMeasured: true, work: true, ...(blockId ? { blockId } : {}) },
    { session, date, exerciseId: "squat", day: "Day 2", load: load + 20, reps: 8, rir: 1, rirMeasured: true, work: true, ...(blockId ? { blockId } : {}) },
  ];

  // 1. Early completion before prescribed end: exact owner reproduction.
  //    Starts 2026-10-25, 7 prescribed weeks (plannedEnd 2026-12-12), completedAt 2026-11-15,
  //    mesocycleStatus completed, evaluated 2026-11-21, with 7 sessions <= completedAt and 3 after.
  const earlyBlockId = "blk-early-2026";
  const earlyMeta = {
    started: "2026-10-25",
    mesocycleLengthWeeks: 7,
    blockId: earlyBlockId,
    completedAt: "2026-11-15T18:00:00.000Z",
    mesocycleStatus: "completed",
  };
  const earlyDates = [
    "2026-10-26", "2026-10-28", "2026-10-30",
    "2026-11-02", "2026-11-05", "2026-11-09", "2026-11-15",
  ];
  const postCutoffDates = ["2026-11-16", "2026-11-18", "2026-11-20"];
  const earlyLog = [
    ...earlyDates.flatMap((d, i) => mkSession(`early-${i + 1}`, d, earlyBlockId, 70 + i * 2.5)),
    ...postCutoffDates.flatMap((d, i) => mkSession(`post-${i + 1}`, d, earlyBlockId, 100 + i * 5)),
  ];
  const evalEarly = "2026-11-21T12:00:00";

  const earlyRows = model.blockEvidenceRows(earlyLog, earlyMeta, evalEarly);
  assert.equal(new Set(earlyRows.map((r) => r.session)).size, 7,
    "early completion: blockEvidenceRows returns 7 sessions on/before completedAt");

  const earlyVol = model.buildVolumeEvidence("block-to-date", prog, earlyMeta, earlyLog, evalEarly);
  assert.equal(earlyVol.completedSessions, 7,
    "early completion: buildVolumeEvidence(block-to-date) matches blockEvidenceRows (7 sessions, excludes post-completedAt rows)");
  assert.equal(earlyVol.completedWorkingSets, 14,
    "early completion: hard working sets exclude post-completedAt rows");
  assert.equal(earlyVol.periodStatus, "complete",
    "early completion: periodStatus is complete");
  assert.equal(earlyVol.period.periodStatus, "complete",
    "early completion: period.periodStatus is complete");
  assert.equal(earlyVol.period.end, "2026-11-15",
    "early completion: period.end respects archival cutoff");
  assert.equal(earlyVol.period.plannedEnd, "2026-12-12",
    "early completion: period.plannedEnd preserves original prescribed end");

  // Evaluating later (after original plannedEnd) stays frozen at completedAt with zero drift.
  const earlyVolLater = model.buildVolumeEvidence("block-to-date", prog, earlyMeta, earlyLog, "2026-12-30T12:00:00");
  assert.equal(earlyVolLater.completedSessions, 7);
  assert.equal(earlyVolLater.periodStatus, "complete");
  assert.equal(earlyVolLater.period.end, "2026-11-15");
  assert.equal(earlyVolLater.period.elapsedNumberedWeeks, earlyVol.period.elapsedNumberedWeeks,
    "early completion: elapsed weeks stay frozen at completedAt when evaluated later");
  assert.equal(earlyVolLater.plannedSessions, earlyVol.plannedSessions);
  assert.equal(earlyVolLater.plannedWorkingSets, earlyVol.plannedWorkingSets);

  // Sibling readers (this-week, strength, PRs, review checkpoint, week status) all honor the early archival cutoff.
  // Week 4 starts on 2026-11-15 (day 21), so only the 2026-11-15 session counts; the 3 post-completedAt sessions are excluded.
  const earlyThisWeek = model.buildVolumeEvidence("this-week", prog, earlyMeta, earlyLog, evalEarly);
  assert.equal(earlyThisWeek.periodStatus, "complete", "early completion: this-week volume reports complete");
  assert.equal(earlyThisWeek.completedSessions, 1,
    "early completion: this-week keeps the 2026-11-15 session and excludes the 3 post-completedAt sessions");

  const earlyStrength = model.buildStrengthEvidence("current-block", "bench", earlyLog, earlyMeta);
  assert.equal(earlyStrength.evidenceCount, 7, "early completion: strength series excludes post-completedAt sessions");
  assert.equal(earlyStrength.latest.value, 85, "early completion: strength latest load comes from 2026-11-15, not post-cutoff");

  const earlyPRs = model.buildPREvidence("current-block", earlyLog, earlyMeta).filter((p) => p.exerciseId === "bench");
  assert.equal(earlyPRs.at(-1).value, 85, "early completion: PRs exclude post-completedAt sessions");

  const earlyReview = model.buildReviewCheckpoint(prog, {
    ...earlyMeta,
    evidenceRecords: [
      { exerciseId: "bench", evidenceState: "sufficient", evidenceCount: 7, outcome: "improved" },
      { exerciseId: "squat", evidenceState: "sufficient", evidenceCount: 7, outcome: "improved" },
    ],
  }, earlyLog, evalEarly);
  assert.equal(earlyReview.lifecycle, "block-complete");
  assert.equal(earlyReview.end, "2026-11-15", "early completion: review checkpoint end respects completedAt");
  assert.equal(earlyReview.nextBlock.completedSessions, 7, "early completion: next-block evaluation sees 7 sessions");

  const earlyWeekStatus = model.buildWeekStatus(prog, earlyMeta, earlyLog, evalEarly);
  assert.equal(earlyWeekStatus.status, "complete", "early completion: week status reports complete");

  // Early archival via completedAt alone (without explicit mesocycleStatus) and legacy backup without blockId.
  const archivedOnlyVol = model.buildVolumeEvidence("block-to-date", prog,
    { started: "2026-10-25", mesocycleLengthWeeks: 7, blockId: earlyBlockId, completedAt: "2026-11-15" }, earlyLog, evalEarly);
  assert.equal(archivedOnlyVol.completedSessions, 7);
  assert.equal(archivedOnlyVol.periodStatus, "complete");

  const legacyEarlyLog = earlyLog.map(({ blockId, ...rest }) => rest);
  const legacyEarlyVol = model.buildVolumeEvidence("block-to-date", prog,
    { started: "2026-10-25", mesocycleLengthWeeks: 7, completedAt: "2026-11-15", mesocycleStatus: "completed" }, legacyEarlyLog, evalEarly);
  assert.equal(legacyEarlyVol.completedSessions, 7, "early completion: legacy backup without blockId also respects completedAt");
  assert.equal(legacyEarlyVol.periodStatus, "complete");
  assert.equal(legacyEarlyVol.period.end, "2026-11-15");

  // 2. Normal completion at the prescribed 7-week end (2026-10-25 -> 2026-12-12).
  const normalBlockId = "blk-normal-2026";
  const normalMeta = {
    started: "2026-10-25",
    mesocycleLengthWeeks: 7,
    blockId: normalBlockId,
    completedAt: "2026-12-12T20:00:00.000Z",
    mesocycleStatus: "completed",
  };
  const normalLog = [];
  for (let w = 0; w < 7; w++) {
    for (let d = 0; d < 3; d++) {
      const date = new Date(Date.UTC(2026, 9, 25 + w * 7 + d * 2)).toISOString().slice(0, 10);
      normalLog.push(...mkSession(`norm-${w}-${d}`, date, normalBlockId, 70 + w * 2.5));
    }
  }
  normalLog.push(...mkSession("norm-after", "2026-12-14", normalBlockId, 110));
  const evalNormal = "2026-12-18T12:00:00";

  const normalRows = model.blockEvidenceRows(normalLog, normalMeta, evalNormal);
  const normalVol = model.buildVolumeEvidence("block-to-date", prog, normalMeta, normalLog, evalNormal);
  assert.equal(new Set(normalRows.map((r) => r.session)).size, 21, "normal completion: blockEvidenceRows counts all 21 in-block sessions");
  assert.equal(normalVol.completedSessions, 21, "normal completion: buildVolumeEvidence matches blockEvidenceRows (21 sessions)");
  assert.equal(normalVol.periodStatus, "complete");
  assert.equal(normalVol.period.end, "2026-12-12");
  assert.equal(normalVol.period.plannedEnd, "2026-12-12");
  assert.equal(normalVol.plannedSessions, 21);
  assert.equal(normalVol.plannedWorkingSets, 77);
}

console.log("PASS: progress evidence model matrix");
