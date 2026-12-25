// Standing boundaries are deterministic arithmetic: provenance, decay, pair agreement and breaks.
// The frozen outputs came from the base engine before standing existed, using these same real API inputs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInContext } from "node:vm";
import { loadRootScripts } from "./lib/load-root.mjs";
import { cases } from "./fixtures/engine-standing.mjs";
const require = createRequire(import.meta.url);
const Engine = require("../progression-engine.js");
const Gauge = require("../calibration-gauge.js");
const frozen = JSON.parse(readFileSync(new URL("./fixtures/engine-standing.json", import.meta.url)));
const results = new Map();
for (const { name, input } of cases) {
  const before = structuredClone(input);
  const [result] = Engine.recommendSets(...input);
  const { standing, ...selection } = result;
  assert.deepEqual(selection, frozen.cases[name === "warmup" ? "no-history" : name], `${name}: every existing result field, including selected load and reps, stays unchanged`);
  assert.deepEqual(input, before, `${name}: input is not mutated`);
  assert.equal(standing?.version, "standing@078.1", `${name}: standing exists on every result`);
  assert.deepEqual(Engine.recommendSets(...structuredClone(input))[0], result, `${name}: replay is deterministic`);
  results.set(name, standing);
}
const standing = (name, word, reasons) => {
  const value = results.get(name);
  assert.equal(value.word, word, name);
  assert.deepEqual(value.reasons, reasons, name);
  return value.evidence;
};
const empty = { sets: 0, sessions: 0, pairs: 0, agreement: null, gapDays: null, checks: 0, spread: null, state: "uncalibrated" };
assert.deepEqual(standing("no-history", "first", ["no_history"]), empty);
assert.deepEqual(standing("one-session-ten-days", "learning", ["few_sets", "few_sessions"]), {
  ...empty, sets: 3 * Gauge.decay("2026-10-30", "2026-11-09"), sessions: 1, pairs: 2, agreement: 1, gapDays: 10,
});
assert.deepEqual(standing("four-sessions", "solid", []), { ...empty, sets: 12, sessions: 4, pairs: 8, agreement: 1, gapDays: 0 });
assert.deepEqual(standing("three-on-target-checks", "solid", []), {
  sets: 12, sessions: 4, pairs: 8, agreement: 1, gapDays: 0, checks: 3, spread: 0, state: "calibrated",
});
const disagreement = standing("four-of-nine-pairs", "learning", ["disagreement"]);
assert.equal(disagreement.pairs, 9);
assert.equal(disagreement.agreement, 4 / 9);
assert.equal(standing("fifty-day-break", "learning", ["break"]).gapDays, 50);
assert.equal(standing("six-sets-two-sessions", "solid", []).sets, 6);
standing("below-six-sets", "learning", ["few_sets"]);
standing("six-sets-one-session", "learning", ["few_sessions"]);
assert.equal(standing("agreement-at-point-six", "solid", []).agreement, 0.6);
assert.equal(standing("three-disagreeing-pairs", "solid", []).pairs, 3);
assert.equal(standing("four-disagreeing-pairs", "learning", ["disagreement"]).pairs, 4);
standing("forty-one-day-gap", "solid", []);
standing("forty-two-day-gap", "learning", ["break"]);
for (const source of ["rir", "reps_left", "prefilled", "failure", "effort", "reps_left_3plus", "reps_left_5plus", "null"]) {
  const evidence = standing(`quality-${source}`, "solid", []);
  assert.equal(evidence.sets, ["rir", "reps_left", "prefilled", "failure"].includes(source) ? 12 : 6, source);
  assert.equal(evidence.sessions, 4);
  assert.equal(evidence.pairs, 8);
  assert.equal(evidence.agreement, 1);
}
assert.deepEqual(standing("quality-unsure", "learning", ["few_sets", "few_sessions"]), { ...empty, gapDays: 0 });
assert.deepEqual(standing("warmup", "first", ["no_history"]), empty);
assert.deepEqual(standing("missing-date", "learning", ["few_sets", "few_sessions"]), empty);
assert.equal(standing("ninety-day-decay", "learning", ["few_sets", "break"]).sets, 3);
assert.equal(standing("missing-source", "solid", []).sets, 6);
const partlyDated = standing("undated-pair-endpoint", "learning", ["few_sets"]);
assert.equal(partlyDated.sets, 4);
assert.equal(partlyDated.pairs, 2, "a zero-weight undated endpoint cannot form a pair");
const missingEffort = standing("missing-rir-between-pairs", "learning", ["few_sets"]);
assert.equal(missingEffort.sets, 5);
assert.equal(missingEffort.pairs, 2, "missing effort breaks the pair sequence instead of joining its neighbours");
const identical = standing("identical-pairs", "solid", []);
assert.equal(identical.pairs, 0);
assert.equal(identical.agreement, null);
const inconsistent = standing("inconsistent-checks", "learning", ["inconsistent_checks"]);
assert.equal(inconsistent.checks, 4);
assert.equal(inconsistent.spread, 3);
assert.equal(inconsistent.state, "uncalibrated");
assert.equal(standing("foreign-calibration", "solid", []).checks, 0);
assert.deepEqual(standing("live-only", "first", ["live_only"]), empty);
assert.deepEqual(standing("configuration-required", "first", ["no_history"]), empty);
assert.deepEqual(standing("invalid", "first", ["no_history"]), empty);
for (const delta of [-1, 1, 2]) {
  const evidence = standing(`bounded-shift-${delta}`, "solid", []);
  assert.equal(evidence.checks, 4);
  assert.equal(evidence.state, delta < 0 ? "under" : "over");
}
for (const name of ["wrong-equipment", "missing-rir"]) assert.deepEqual(standing(name, "first", ["no_history"]), empty);
// The gauge and engine use exactly the same exported pair rule, including both bounds and the RIR cap.
for (const [ratio, agree] of [[0.849, false], [0.85, true], [1.03, true], [1.031, false]]) {
  const pair = Gauge.pairsFrom([
    { key: "lift", session: "s", set: 0, load: 100, reps: 28, rir: 2, q: 1 },
    { key: "lift", session: "s", set: 1, load: 100 * ratio, reps: 28, rir: 2, q: 1 },
  ], (load, reps, rir) => load * (1 + (reps + rir) / 30));
  assert.equal(pair[0].agree, agree);
}
assert.equal(Engine.STANDING_VERSION, "standing@078.1");
assert.equal(Engine.CALIBRATION_VERSION, "calibration@077.1");
console.log(`PASS engine standing: ${cases.length} frozen selection/standing cases and shared pair boundaries`);

// A browser realm has no CommonJS fallback. Missing or broken standing helpers cannot discard a selected batch.
const realm = loadRootScripts(["exercise-metrics.js", "progression-engine.js"]);
const faultInput = structuredClone(cases.find(({ name }) => name === "four-sessions").input);
faultInput[0].push({ ...faultInput[0][0], id: "slot-a:c1:s2", setIndex: 2 });
const withoutStanding = (rows) => rows.map(({ standing, ...selection }) => selection);
const selectedBatch = withoutStanding(Engine.recommendSets(...faultInput));
const noEvidence = { unavailable: true, version: "standing@078.1", word: "learning", reasons: ["few_sets", "few_sessions"], evidence: empty };
const broken = () => { throw new Error("standing failed"); };
const faults = [undefined, {}, { decay: Gauge.decay },
  { ...Gauge, decay: broken }, { ...Gauge, rowQuality: broken }, { ...Gauge, performanceQuality: broken }, { ...Gauge, pairsFrom: broken }];
for (const [index, fault] of faults.entries()) {
  realm.RepForgeCalibrationGauge = fault;
  // Deserialize inside the realm so real plain-object boundary validation applies.
  realm.inputJson = JSON.stringify(faultInput);
  const actual = JSON.parse(runInContext("JSON.stringify(RepForgeProgression.recommendSets(...JSON.parse(inputJson)))", realm));
  assert.deepEqual(withoutStanding(actual), selectedBatch, `standing fault ${index} retains every selected result in the batch`);
  for (const result of actual) assert.deepEqual(result.standing, noEvidence, `standing fault ${index} makes no evidence claim`);
}
loadRootScripts(["effort-calibration.js", "calibration-gauge.js"], { context: realm });
assert.equal(runInContext("RepForgeProgression.recommendSets(...JSON.parse(inputJson))[0].standing.word", realm), "solid",
  "helpers loaded after the engine can supply standing without reloading the engine");
console.log(`PASS standing failure boundary: ${faults.length} helper faults preserve complete two-prescription batches`);

for (const source of ["prefilled", "unsure", "failure"]) {
  const input = structuredClone(cases.find(({ name }) => name === "fifty-day-break").input);
  const before = Engine.recommendSets(...input)[0];
  const recent = structuredClone(input[1][0]);
  recent.sessionId = `recent-${source}`;
  recent.date = input[4].now;
  recent.sets = recent.sets.map((set) => ({ ...set, effortSource: source }));
  input[1].push(recent);
  const after = Engine.recommendSets(...input)[0];
  assert.equal(after.standing.evidence.gapDays, 0, `${source}: the latest comparable session ends the break`);
  assert.equal(after.standing.word, "solid", `${source}: a comparable session ends a break`);
  assert.deepEqual(after.standing.reasons, []);
  if (source === "unsure") {
    for (const key of ["sets", "sessions", "pairs", "agreement"])
      assert.equal(after.standing.evidence[key], before.standing.evidence[key], `${source}: no additional standing ${key}`);
  } else {
    assert.ok(after.standing.evidence.sets > before.standing.evidence.sets, `${source}: counts as performance standing evidence`);
    assert.equal(after.standing.evidence.sessions, before.standing.evidence.sessions + 1, `${source}: adds a comparable session`);
  }
  assert.deepEqual(after.targets, before.targets, `${source}: target selection is unchanged`);
  for (const date of [undefined, "not-a-date"]) {
    recent.date = date;
    const undated = Engine.recommendSets(...input)[0];
    assert.equal(undated.standing.evidence.gapDays, 50, "an undated comparable session supplies no date arithmetic");
    assert.deepEqual(undated.standing.reasons, ["break"]);
  }
}
console.log("PASS latest comparable session: prefilled and failure add performance standing; unsure ends a break without adding evidence");

// At 22:30 in Brazil, the next UTC day must not advance the local break boundary.
const previousTimezone = process.env.TZ;
try {
  process.env.TZ = "America/Sao_Paulo";
  realm.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : ["2026-11-09T01:30:00Z"])); }
  };
  const input = structuredClone(cases.find(({ name }) => name === "forty-two-day-gap").input);
  delete input[4].now;
  realm.inputJson = JSON.stringify(input);
  const [local] = JSON.parse(runInContext("JSON.stringify(RepForgeProgression.recommendSets(...JSON.parse(inputJson)))", realm));
  assert.equal(local.standing.evidence.gapDays, 41, "the default engine day follows Brazil's local November 8");
  assert.equal(local.standing.word, "solid");
  assert.deepEqual(local.standing.reasons, []);
  input[4].now = "2026-11-09";
  realm.inputJson = JSON.stringify(input);
  const [replay] = JSON.parse(runInContext("JSON.stringify(RepForgeProgression.recommendSets(...JSON.parse(inputJson)))", realm));
  assert.equal(replay.standing.evidence.gapDays, 42, "an explicit replay day remains deterministic");
  assert.deepEqual(replay.standing.reasons, ["break"]);
  assert.deepEqual(withoutStanding([local]), withoutStanding([replay]), "calendar choice does not change any selection field");
} finally {
  if (previousTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = previousTimezone;
}
console.log("PASS local calendar: Brazil's late evening and explicit replay retain their own days");

// A replay reads standing as the history grows; it must say what a recommendation over each prefix says, including when
// a bodyweight borrowed by sets that recorded none changes between reads.
{
  const bodyweight = cases.find((item) => item.name === "four-sessions").input;
  const prescription = { ...bodyweight[0][0], loadingModel: { bodyweightCoefficient: 0.65 } };
  const shared = { ...bodyweight[3].bySlotId[prescription.slotId], bodyweightContributionEnabled: true };
  const unrecorded = bodyweight[1].map((item) => ({ ...item, sets: item.sets.map((set) => ({ ...set,
    loadingContext: { ...set.loadingContext, bodyweightCoefficient: 0.65, bodyweightKg: null } })) }));
  const inputs = [...cases.filter((item) => !["invalid", "live-only"].includes(item.name)).map((item) => item.input),
    [[prescription], unrecorded, [], { bySlotId: { [prescription.slotId]: shared } }, bodyweight[4]]];
  for (const [prescriptions, history, , loading, settings] of inputs) {
    const reader = Engine.standingReader();
    for (const [index, session] of history.entries()) {
      reader.add(session);
      const context = structuredClone(loading);
      const slot = context.bySlotId?.[prescriptions[0].slotId];
      if (slot?.bodyweightContributionEnabled) slot.bodyweightKg = 70 + index;
      const [result] = Engine.recommendSets([prescriptions[0]], history.slice(0, index + 1), [], context, settings);
      const read = reader.read(prescriptions[0], context, settings);
      assert.deepEqual(read.standing, result.standing);
      assert.equal(read.anchored, !!result.historyAnchor);
    }
  }
}
