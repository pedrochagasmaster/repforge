#!/usr/bin/env node
// Permanent regression suite backed by an anonymized alpha-tester workout history fixture.
// Pins: load-continuity candidate ranking, multi-session & improvement-responsive fatigue estimation,
// single-sample fatigue shrinkage, performance standing separated from RIR calibration quality, and 0-RIR copy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Engine = require("../progression-engine.js");
const Gauge = require("../calibration-gauge.js");
const Calibration = require("../effort-calibration.js");
const fixture = JSON.parse(readFileSync(new URL("./fixtures/progression-history-regression.json", import.meta.url), "utf8"));
const en = JSON.parse(readFileSync(new URL("../i18n-en.json", import.meta.url), "utf8"));
const pt = JSON.parse(readFileSync(new URL("../i18n-pt.json", import.meta.url), "utf8"));

function buildInputs(lift, { sessions = lift.sessions, live = [] } = {}) {
  const loads = Array.from({ length: lift.loadingConvention === "per_side" ? 25 : 120 }, (_, i) => (i + 1) * lift.stepKg);
  const loadingContext = {
    equipmentId: null,
    loadingConvention: lift.loadingConvention,
    executionMode: lift.executionMode,
    externalLoadMultiplier: lift.externalLoadMultiplier,
    bodyweightContributionEnabled: false,
    bodyweightKg: null,
    bodyweightCoefficient: lift.loadingModel.bodyweightCoefficient,
  };
  const prescriptions = lift.prescriptions.map((set) => ({
    id: `${lift.slotId}:c1:s${set.setIndex}`,
    slotId: lift.slotId,
    cycleIndex: 1,
    setIndex: set.setIndex,
    exerciseId: lift.exerciseId,
    metricType: "source_metrics@1",
    metricIds: lift.metricIds,
    metricDefinitions: lift.metricDefinitions,
    loadingModel: lift.loadingModel,
    targets: set.targets,
    rir: set.rir,
    status: set.status,
  }));
  const toEngineSet = (set, date) => ({
    exerciseId: lift.exerciseId,
    completed: true,
    setIndex: set.setIndex,
    rir: set.rir,
    ...(set.effortSource ? { effortSource: set.effortSource } : {}),
    ...(date ? { date } : {}),
    metricIds: lift.metricIds,
    metricValues: set.metricValues,
    equipmentId: null,
    loadingConvention: lift.loadingConvention,
    loadingContext,
  });
  const history = sessions.map((session) => ({
    sessionId: session.sessionId,
    date: session.date,
    completed: true,
    sets: session.sets.map((set) => toEngineSet(set, session.date)),
  }));
  const currentSession = live.map((set) => toEngineSet(set, fixture.replayDate));
  const ctx = { bySlotId: { [lift.slotId]: { ...loadingContext, availableLoadsKg: loads } } };
  return { prescriptions, history, currentSession, ctx };
}

function recommendLift(slug, options = {}) {
  const lift = fixture.lifts[slug];
  const { prescriptions, history, currentSession, ctx } = buildInputs(lift, options);
  return Engine.recommendSets(prescriptions, history, currentSession, ctx, {
    now: fixture.replayDate,
    weightMatch: false,
    expandRepRange: true,
    ...(options.settings || {}),
  });
}

function summarize(results) {
  return results.map((r) => [
    r.targets.loadKg ?? r.targets.loadPerSideKg,
    r.targets.reps ?? r.targets.repsPerSide,
    r.targets.rir,
  ]);
}

// 1. Incline machine press: live Set 2 after 120 x 10 @ 2 RIR.
{
  const incline = fixture.lifts["incline-machine-press"];
  const liveSet1 = {
    setIndex: 0,
    rir: 2,
    effortSource: "prefilled",
    metricValues: [
      { metricId: incline.metricIds[0], value: 120, unit: "kg" },
      { metricId: incline.metricIds[1], value: 10, unit: "reps" },
    ],
  };
  const recs = recommendLift("incline-machine-press", { live: [liveSet1] });
  const set2 = recs[1];
  assert.equal(set2.status, "recommended");
  assert.equal(set2.historyAnchor.source, "current_session");
  // Scans past the two excluded failure sessions (s3, s5) to collect 3 valid non-failure drops (5.42%, 6.04%, 7.14%).
  assert.ok(Math.abs(set2.fatigue.adjacentDrops[0].drop - (160 - 110 * (1 + 11 / 30)) / 160) < 1e-6,
    `expected 3-session non-failure median drop (~6.04%), got ${set2.fatigue.adjacentDrops[0].drop}`);
  // Load continuity picks 117.5 x 8 @ 2 (-2.5 kg), never the old 110 x 10 @ 2 (-10 kg) midpoint cliff.
  assert.deepEqual([set2.targets.loadKg, set2.targets.reps, set2.targets.rir], [117.5, 8, 2]);
  assert.equal(set2.standing.word, "solid", "5 sessions (10 working sets) must not stay in learning");

  // Single-sample guard: when only the last 3 sessions exist (2 failure + 1 non-failure = 1 eligible drop),
  // single-observation shrinkage keeps 120 kg instead of imposing a full 7.14% drop from one session.
  const onlyLastThree = recommendLift("incline-machine-press", {
    sessions: incline.sessions.slice(-3),
    live: [liveSet1],
  });
  assert.ok(onlyLastThree[1].fatigue.adjacentDrops[0].drop <= 0.05,
    "a single non-failure fatigue observation cannot exceed the 5% cap");
  assert.equal(onlyLastThree[1].targets.loadKg, 120,
    "insufficient fatigue evidence keeps the anchor load instead of forcing a weight drop");
}

// 2. EZ-bar preacher curl: Dec 2 improvement (30 x 8, 8, 8 @ 0) is respected immediately, not regressed to 8, 7, 7.
{
  const curl = fixture.lifts["ez-bar-preacher-curl"];
  const preSession = recommendLift("ez-bar-preacher-curl");
  assert.deepEqual(summarize(preSession), [[30, 8, 0], [30, 8, 0], [30, 8, 0]]);
  assert.equal(preSession[0].fatigue.adjacentDrops[0].drop, 0, "latest session 0% drop clears stale 2.63% median");
  assert.equal(preSession[0].standing.word, "solid", "5 sessions (15 working sets) must be solid even with prefilled 0 RIR");

  const liveSet1 = {
    setIndex: 0,
    rir: 0,
    effortSource: "prefilled",
    metricValues: [
      { metricId: curl.metricIds[0], value: 30, unit: "kg" },
      { metricId: curl.metricIds[1], value: 8, unit: "reps" },
    ],
  };
  const liveRecs = recommendLift("ez-bar-preacher-curl", { live: [liveSet1] });
  assert.deepEqual([liveRecs[1].targets.loadKg, liveRecs[1].targets.reps], [30, 8],
    "live Set 2 after 30 x 8 @ 0 also forecasts 30 x 8, not 30 x 7");
}

// 3. Load continuity across the rest of the anonymized alpha program (no needless midpoint plate changes).
assert.deepEqual(summarize(recommendLift("standing-ez-triceps")), [[57.5, 8, 1], [57.5, 8, 1], [57.5, 8, 1]]);
assert.deepEqual(summarize(recommendLift("chest-supported-tbar-row")), [[50, 8, 1], [50, 8, 0]]);
assert.deepEqual(summarize(recommendLift("barbell-overhead-press")), [[65, 4, 1], [65, 5, 0]]);
assert.deepEqual(summarize(recommendLift("conventional-deadlift")), [[140, 5, 1], [140, 6, 0]]);
assert.deepEqual(summarize(recommendLift("barbell-bench-press")), [[120, 5, 1], [120, 6, 0]]);
assert.deepEqual(summarize(recommendLift("standing-db-lateral-raise")), [[16, 9, 1], [16, 8, 0], [16, 8, 0]]);

// 4. Double progression still advances load once top of rep range is exceeded on effort.
{
  const bench = fixture.lifts["barbell-bench-press"];
  const topOut = recommendLift("barbell-bench-press", {
    sessions: [{
      sessionId: "top-out",
      date: "2026-12-10",
      completed: true,
      sets: [{
        setIndex: 0,
        rir: 2,
        effortSource: "rir",
        metricValues: [
          { metricId: bench.metricIds[0], value: 120, unit: "kg" },
          { metricId: bench.metricIds[1], value: 6, unit: "reps" },
        ],
      }],
    }],
  });
  assert.equal(topOut[0].targets.loadKg, 122.5, "exceeding top of rep range at +1 RIR advances load by one step");
}

// 5. Performance standing is separated from RIR calibration confidence.
for (const slug of [
  "incline-machine-press", "ez-bar-preacher-curl", "standing-ez-triceps",
  "chest-supported-tbar-row", "barbell-overhead-press", "conventional-deadlift",
  "barbell-bench-press", "standing-db-lateral-raise",
]) {
  const [first] = recommendLift(slug);
  assert.equal(first.standing.word, "solid", `${slug}: 5+ sessions should have solid performance standing`);
  assert.equal(first.standing.evidence.state, "uncalibrated", `${slug}: RIR calibration stays uncalibrated without checks`);
  assert.deepEqual(
    Calibration.shouldOffer({ standing: first.standing, calibration: { state: "uncalibrated", n: 0, reason: "few" } }),
    { ok: true, reason: "learning" },
    `${slug}: solid performance standing still allows test-set calibration offers when uncalibrated`,
  );
}
assert.equal(Gauge.rowQuality({ effortSource: "prefilled" }), 0, "RIR calibration quality keeps prefilled at 0");
assert.equal(Gauge.performanceQuality({ effortSource: "prefilled" }), 1, "performance standing counts confirmed prefilled sets");
assert.equal(Gauge.performanceQuality({ effortSource: "failure" }), 1, "performance standing counts measured failure sets");
assert.equal(Gauge.performanceQuality({ effortSource: "unsure" }), 0, "unsure rows still count 0 everywhere");

// 6. 0-RIR Focus copy distinguishes predicted reps from a stopping cap in both EN and PT.
for (const key of ["focus.cue.reps_zero", "focus.evidence.target_zero", "focus.evidence.target_fatigue_zero"]) {
  assert.equal(typeof en[key], "string", `EN missing ${key}`);
  assert.equal(typeof pt[key], "string", `PT missing ${key}`);
  assert.ok(en[key].includes("{reps}") && pt[key].includes("{reps}"), `${key} keeps {reps} placeholder`);
  assert.ok(!/\bRIR\b/i.test(en[key]) && !/\bRIR\b/i.test(pt[key]), `${key} avoids technical RIR label`);
}

console.log("PASS progression history regression: anonymized alpha backup fixture (9 lifts) and 0-RIR copy");
