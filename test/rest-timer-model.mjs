#!/usr/bin/env node
/**
 * Rest-clock model and record store (rest-timer.js), with an injected clock and storage.
 *
 * Isolation is justified here because the failure modes are transition-order bugs that the browser suite
 * (test/rest-timer.mjs) reaches only slowly and through the real timers:
 *   - a start or a restart must move the deadline and reset the bell for that deadline;
 *   - the bell (announcement and notice) fires once per deadline, however many ticks or catch-ups see it;
 *   - a nudge back above zero re-arms the bell, and a nudge that stays at or below zero does not;
 *   - paused overtime is a real state: it holds the overrun, resumes into overtime, and never rings while held;
 *   - the count-up stops ticking at its cap, and a catch-up after a long hidden stretch rings once and caps;
 *   - stopping returns to idle with the armed length cleared;
 *   - a snapshot read back after a reload restores the same clock, and restoring never rings or re-arms the bell.
 * The browser suite keeps the end-to-end guards; this file owns the transitions.
 */
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const clock = require("../rest-timer.js");

const { createRestClock, view, start, toggleHold, setRemaining, nudge, setLength, settle, stop, snapshot, restore, reconcileRemoteRest, expiresAt, snapshotValid, capReached, fromSnapshot, EFFECTS, OVERTIME_MAX_SEC, MAX_SEC } = clock;
const T0 = 1_000_000;
const SEC = 1000;
let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${String(error?.message || error).split("\n").slice(0, 6).join("\n    ")}`);
  }
}

function running(sec, now = T0, extra = {}) {
  return start(createRestClock(), { sec, exerciseId: "ex-1", now, ...extra }).state;
}

console.log("Rest clock model");

check("the module exports one clock with the named effects and the one-hour cap", () => {
  assert.equal(typeof createRestClock, "function");
  assert.equal(EFFECTS.BELL, "bell");
  assert.equal(EFFECTS.REARMED, "rearmed");
  assert.equal(EFFECTS.CLEARED, "cleared");
  assert.equal(OVERTIME_MAX_SEC, 3600);
});

check("an idle clock is idle, ticks nothing, and keeps only the armed length", () => {
  const state = createRestClock(90);
  const v = view(state, T0);
  assert.equal(v.phase, "idle");
  assert.equal(v.active, false);
  assert.equal(v.ticking, false);
  assert.equal(v.lengthSec, 90);
});

check("start sets the deadline from now, arms the bell for it, and re-arms the notices", () => {
  const { state, effects } = start(createRestClock(), { sec: 60, exerciseId: "ex-1", now: T0 });
  const v = view(state, T0);
  assert.equal(v.phase, "running");
  assert.equal(v.leftMs, 60 * SEC);
  assert.equal(v.lengthSec, 60);
  assert.equal(v.exerciseId, "ex-1");
  assert.equal(v.rang, false);
  assert.equal(v.ticking, true);
  assert.deepEqual(effects, [EFFECTS.REARMED]);
});

check("start with no length does nothing: no deadline, no effects", () => {
  const idle = createRestClock(60);
  const { state, effects } = start(idle, { sec: 0, exerciseId: "ex-1", now: T0 });
  assert.equal(view(state, T0).active, false);
  assert.equal(state.lengthSec, 60);
  assert.deepEqual(effects, []);
});

check("start while running moves the deadline to the new length (a restart), not to the old one", () => {
  const first = running(120);
  const { state } = start(first, { sec: 30, exerciseId: "ex-1", now: T0 + 40 * SEC });
  const v = view(state, T0 + 40 * SEC);
  assert.equal(v.leftMs, 30 * SEC);
  assert.equal(v.lengthSec, 30);
});

check("start while held runs the clock again from the new length", () => {
  const held = toggleHold(running(120), T0 + 10 * SEC).state;
  const { state } = start(held, { sec: 45, exerciseId: "ex-1", now: T0 + 50 * SEC });
  const v = view(state, T0 + 50 * SEC);
  assert.equal(v.held, false);
  assert.equal(v.leftMs, 45 * SEC);
});

check("the bell comes when the deadline passes, once, and the overrun then counts up in overtime", () => {
  const state = running(60);
  assert.deepEqual(settle(state, T0 + 59 * SEC).effects, []);
  const rung = settle(state, T0 + 60 * SEC);
  assert.deepEqual(rung.effects, [EFFECTS.BELL]);
  assert.equal(view(rung.state, T0 + 60 * SEC).phase, "overtime");
  assert.equal(view(rung.state, T0 + 60 * SEC).rang, true);
  const later = settle(rung.state, T0 + 63 * SEC);
  assert.deepEqual(later.effects, [], "a later tick in overtime does not ring again");
  assert.equal(view(later.state, T0 + 63 * SEC).overSec, 3);
});

check("a catch-up after a long hidden stretch rings once and lands in the cap", () => {
  const caught = settle(running(60), T0 + (60 + 3700) * SEC);
  assert.deepEqual(caught.effects, [EFFECTS.BELL]);
  const v = view(caught.state, T0 + (60 + 3700) * SEC);
  assert.equal(v.phase, "capped");
  assert.equal(v.ticking, false);
  assert.equal(v.overSec, 3700);
});

check("the count-up stops ticking at its cap, and a settle past the cap changes nothing", () => {
  const rung = settle(running(60), T0 + 60 * SEC).state;
  const atCap = T0 + (60 + OVERTIME_MAX_SEC) * SEC;
  assert.equal(view(rung, atCap).phase, "capped");
  assert.equal(view(rung, atCap).ticking, false);
  assert.deepEqual(settle(rung, atCap + 60 * SEC).effects, []);
});

check("a nudge back above zero re-arms the bell: the next deadline rings again", () => {
  const rung = settle(running(60), T0 + 62 * SEC).state;
  const nudged = nudge(rung, { deltaSec: 30, now: T0 + 62 * SEC });
  assert.equal(view(nudged.state, T0 + 62 * SEC).rang, false);
  assert.ok(nudged.effects.includes(EFFECTS.REARMED));
  assert.equal(view(nudged.state, T0 + 62 * SEC).leftMs, 28 * SEC);
  assert.deepEqual(settle(nudged.state, T0 + 90 * SEC).effects, [EFFECTS.BELL]);
});

check("a nudge that stays at or below zero keeps the bell spent: no second ring for the same deadline", () => {
  const rung = settle(running(60), T0 + 62 * SEC).state;
  const nudged = nudge(rung, { deltaSec: -10, now: T0 + 62 * SEC });
  assert.equal(view(nudged.state, T0 + 62 * SEC).rang, true);
  assert.equal(nudged.effects.includes(EFFECTS.REARMED), false);
  assert.deepEqual(settle(nudged.state, T0 + 62 * SEC).effects, []);
});

check("a nudge that takes the time past the armed length grows the length; below it, the length holds", () => {
  const below = nudge(running(60), { deltaSec: -15, now: T0 });
  assert.equal(below.state.lengthSec, 60);
  const past = nudge(running(60), { deltaSec: 45, now: T0 });
  assert.equal(past.state.lengthSec, 105);
});

check("a nudge is clamped to the one-hour cap on each side", () => {
  const far = nudge(running(60), { deltaSec: -100000, now: T0 + 60 * SEC });
  assert.equal(view(far.state, T0 + 60 * SEC).leftMs, -OVERTIME_MAX_SEC * SEC);
  const up = nudge(running(60), { deltaSec: 100000, now: T0 });
  assert.equal(view(up.state, T0).leftMs, 3600 * SEC);
});

check("a nudge with no rest running changes nothing", () => {
  const idle = createRestClock(60);
  const { state, effects } = nudge(idle, { deltaSec: 30, now: T0 });
  assert.equal(view(state, T0).active, false);
  assert.deepEqual(effects, []);
});

check("holding a running clock freezes its time left, however long it is held", () => {
  const held = toggleHold(running(60), T0 + 58 * SEC).state;
  assert.equal(view(held, T0 + 58 * SEC).phase, "paused");
  assert.equal(view(held, T0 + 58 * SEC).leftMs, 2 * SEC);
  assert.equal(view(held, T0 + 500 * SEC).leftMs, 2 * SEC);
  assert.equal(view(held, T0 + 500 * SEC).ticking, false);
});

check("resuming counts the held time from the moment it resumes", () => {
  const held = toggleHold(running(60), T0 + 58 * SEC).state;
  const resumed = toggleHold(held, T0 + 500 * SEC).state;
  const v = view(resumed, T0 + 500 * SEC);
  assert.equal(v.held, false);
  assert.equal(v.leftMs, 2 * SEC);
  assert.equal(v.ticking, true);
});

check("paused overtime is a real state: it holds the overrun, is not ticking, and resumes into overtime", () => {
  const rung = settle(running(60), T0 + 65 * SEC).state;
  const held = toggleHold(rung, T0 + 65 * SEC).state;
  const h = view(held, T0 + 80 * SEC);
  assert.equal(h.phase, "paused-overtime");
  assert.equal(h.done, true);
  assert.equal(h.leftMs, -5 * SEC);
  assert.equal(h.ticking, false);
  assert.deepEqual(settle(held, T0 + 80 * SEC).effects, [], "a held overrun never rings");
  const resumed = toggleHold(held, T0 + 80 * SEC).state;
  assert.equal(view(resumed, T0 + 81 * SEC).phase, "overtime");
  assert.equal(view(resumed, T0 + 81 * SEC).overSec, 6);
  assert.equal(view(resumed, T0 + 81 * SEC).ticking, true);
});

check("a clock held before its bell rings once when it runs out after resume", () => {
  const held = toggleHold(running(60), T0 + 60 * SEC - 100).state;
  assert.deepEqual(settle(held, T0 + 90 * SEC).effects, []);
  const resumed = toggleHold(held, T0 + 90 * SEC).state;
  assert.deepEqual(settle(resumed, T0 + 90 * SEC).effects, [EFFECTS.BELL]);
});

check("paused past the cap resumes capped, with no ticking", () => {
  const rung = settle(running(60), T0 + 60 * SEC).state;
  const held = toggleHold(rung, T0 + (60 + 3700) * SEC).state;
  assert.equal(view(held, T0 + (60 + 3700) * SEC).phase, "paused-overtime");
  const resumed = toggleHold(held, T0 + 9000 * SEC).state;
  assert.equal(view(resumed, T0 + 9000 * SEC).phase, "capped");
  assert.equal(view(resumed, T0 + 9000 * SEC).ticking, false);
});

check("setRemaining moves a held clock's remainder, and moves a running deadline", () => {
  const held = toggleHold(running(60), T0 + 10 * SEC).state;
  const moved = setRemaining(held, { ms: 300 * SEC, now: T0 + 20 * SEC }).state;
  assert.equal(view(moved, T0 + 90 * SEC).leftMs, 300 * SEC);
  const runningAgain = setRemaining(held, { ms: 20 * SEC, held: false, now: T0 + 30 * SEC }).state;
  assert.equal(view(runningAgain, T0 + 30 * SEC).held, false);
  assert.equal(view(runningAgain, T0 + 30 * SEC).leftMs, 20 * SEC);
});

check("setRemaining can hold a running clock at an explicit remainder", () => {
  const holding = setRemaining(running(60), { ms: 298 * SEC, held: true, now: T0 }).state;
  assert.equal(view(holding, T0 + 999 * SEC).phase, "paused");
  assert.equal(view(holding, T0 + 999 * SEC).leftMs, 298 * SEC);
});

check("setRemaining keeps the armed length unless one is given", () => {
  const kept = setRemaining(running(60), { ms: 10 * SEC, now: T0 }).state;
  assert.equal(kept.lengthSec, 60);
  const given = setRemaining(running(60), { ms: 10 * SEC, lengthSec: 300, now: T0 }).state;
  assert.equal(given.lengthSec, 300);
});

check("setLength changes the armed length without moving the clock or re-arming the bell", () => {
  const rung = settle(running(60), T0 + 61 * SEC).state;
  const { state, effects } = setLength(rung, 90);
  assert.equal(state.lengthSec, 90);
  assert.equal(view(state, T0 + 61 * SEC).leftMs, -1 * SEC);
  assert.equal(view(state, T0 + 61 * SEC).rang, true);
  assert.deepEqual(effects, []);
});

check("setLength on an idle clock is the length the next rest runs for", () => {
  const { state } = setLength(createRestClock(0), 150);
  assert.equal(view(state, T0).active, false);
  assert.equal(state.lengthSec, 150);
});

check("stop returns to idle, clears the armed length, and says so to the notices", () => {
  const { state, effects } = stop(running(60));
  assert.equal(view(state, T0).active, false);
  assert.equal(state.lengthSec, 0);
  assert.deepEqual(effects, [EFFECTS.CLEARED]);
});

check("only overtime and running tick; capped, held and idle never do", () => {
  const ticking = (state, now) => view(state, now).ticking;
  assert.equal(ticking(running(60), T0), true);
  assert.equal(ticking(settle(running(60), T0 + 61 * SEC).state, T0 + 61 * SEC), true);
  assert.equal(ticking(toggleHold(running(60), T0).state, T0), false);
  assert.equal(ticking(createRestClock(60), T0), false);
  assert.equal(ticking(settle(running(60), T0 + (60 + 3600) * SEC).state, T0 + (60 + 3600) * SEC), false);
});

check("an idle clock has no snapshot, and a running, held or overrun clock snapshots its deadline or remainder", () => {
  assert.equal(snapshot(createRestClock(90), T0), null);
  assert.equal(snapshot(running(60), T0).deadlineMs, T0 + 60 * SEC);
  assert.equal(snapshot(toggleHold(running(60), T0 + 10 * SEC).state, T0 + 10 * SEC).remainingMs, 50 * SEC);
  assert.equal(snapshot(settle(running(60), T0 + 63 * SEC).state, T0 + 63 * SEC).rang, true);
});

check("a snapshot read back restores the same clock at any later time: deadline, held remainder, overrun and bell", () => {
  const WRITTEN = T0 + 63 * SEC;
  const cases = [
    { name: "running", state: running(60) },
    { name: "held", state: toggleHold(running(120), T0 + 10 * SEC).state },
    { name: "overrun", state: settle(running(60), T0 + 63 * SEC).state },
    { name: "held overrun", state: toggleHold(settle(running(60), T0 + 63 * SEC).state, T0 + 63 * SEC).state },
  ];
  for (const { name, state } of cases) {
    const saved = JSON.parse(JSON.stringify(snapshot(state, WRITTEN)));
    const { state: restored, effects } = restore(createRestClock(0), saved, WRITTEN);
    assert.deepEqual(effects, [], `${name}: restoring makes no sound and no notice`);
    for (const later of [T0 + 61 * SEC, T0 + 200 * SEC]) {
      assert.deepEqual(view(restored, later), view(state, later), `${name} at +${(later - T0) / SEC}s reads the same`);
    }
  }
});

check("a restored overrun whose bell already rang does not ring again", () => {
  const saved = JSON.parse(JSON.stringify(snapshot(settle(running(60), T0 + 61 * SEC).state, T0 + 61 * SEC)));
  const { state } = restore(createRestClock(0), saved, T0 + 61 * SEC);
  assert.deepEqual(settle(state, T0 + 400 * SEC).effects, []);
  assert.equal(view(state, T0 + 400 * SEC).rang, true);
});

check("a restored running rest whose deadline passed while the page was gone rings once, as it was due", () => {
  const { state } = restore(createRestClock(0), JSON.parse(JSON.stringify(snapshot(running(60), T0))), T0);
  assert.deepEqual(settle(state, T0 + 30 * SEC).effects, []);
  const rung = settle(state, T0 + 61 * SEC);
  assert.deepEqual(rung.effects, [EFFECTS.BELL]);
  assert.deepEqual(settle(rung.state, T0 + 90 * SEC).effects, []);
});

check("restore takes only a well-formed snapshot into an idle clock, and anything else leaves the clock as it is", () => {
  const idle = createRestClock(90);
  for (const bad of [null, undefined, "running", 7, {}, { kind: "idle" }, { kind: "running", lengthSec: 60, rang: false },
    { kind: "running", deadlineMs: Number.NaN, lengthSec: 60, rang: false }, { kind: "paused", lengthSec: 60, rang: false },
    { kind: "paused", remainingMs: 1000, lengthSec: -5, rang: false }, { kind: "running", deadlineMs: T0, lengthSec: 60, rang: "yes" }]) {
    const result = restore(idle, bad, T0);
    assert.equal(result.state, idle, `refused: ${JSON.stringify(bad)}`);
    assert.deepEqual(result.effects, []);
  }
  const armed = running(60);
  assert.equal(restore(armed, snapshot(running(90, T0 + 5 * SEC), T0 + 5 * SEC), T0 + 5 * SEC).state, armed, "a clock already armed keeps its own deadline");
});

check("a snapshot carries the wall time its count-up would reach the one-hour cap, and nothing is carried for idle", () => {
  assert.equal(expiresAt(createRestClock(90), T0), null);
  assert.equal(snapshot(running(60), T0).expiresAt, T0 + 60 * SEC + OVERTIME_MAX_SEC * SEC);
  assert.equal(snapshot(settle(running(60), T0 + 63 * SEC).state, T0 + 63 * SEC).expiresAt, T0 + 60 * SEC + OVERTIME_MAX_SEC * SEC,
    "an overrun is measured from its deadline, not from when it was written");
  const held = toggleHold(running(120), T0 + 10 * SEC).state;
  assert.equal(snapshot(held, T0 + 10 * SEC).expiresAt, T0 + 10 * SEC + 110 * SEC + OVERTIME_MAX_SEC * SEC,
    "a held rest is measured as if it had kept running from the moment it was written");
});

check("a snapshot past its expiry is refused, and one just before it is restored", () => {
  const saved = JSON.parse(JSON.stringify(snapshot(running(60), T0)));
  const before = restore(createRestClock(0), saved, saved.expiresAt - 1);
  assert.equal(view(before.state, saved.expiresAt - 1).active, true, "one millisecond before the expiry it restores");
  const after = restore(createRestClock(0), saved, saved.expiresAt);
  assert.equal(after.state.kind, "idle", "at the expiry it is gone");
  assert.deepEqual(after.effects, []);
});

check("a snapshot with no expiry is not restored", () => {
  const { expiresAt: _dropped, ...noExpiry } = snapshot(running(60), T0);
  assert.equal(restore(createRestClock(0), noExpiry, T0).state.kind, "idle");
});


// A record is data the device wrote, and this device can be given a bad one: an expiry that does not agree with its deadline,
// time left beyond a rest's maximum (a clock rolled back), or a paused remainder written in the future are not restorable.
const CAP = OVERTIME_MAX_SEC * SEC;
const savedRunning = (deadlineMs, expires = deadlineMs + CAP) => ({ kind: "running", deadlineMs, lengthSec: 120, exerciseId: null, rang: false, expiresAt: expires });

check("a record must agree with itself: running needs the expiry its deadline implies, and time left within the rest maximum", () => {
  assert.equal(snapshotValid(savedRunning(T0 + 120 * SEC), T0), true, "a consistent running record is valid");
  assert.equal(snapshotValid({ kind: "running", lengthSec: 120, exerciseId: null, rang: false, expiresAt: 1 }, T0), false, "an expiry alone is not a clock");
  assert.equal(snapshotValid(savedRunning(T0 + 120 * SEC, T0 - SEC), T0), false, "a deadline ahead with an expiry already past is refused");
  assert.equal(snapshotValid(savedRunning(T0 + 120 * SEC, T0 + 120 * SEC + CAP + SEC), T0), false, "an expiry not one cap past the deadline is refused");
  assert.equal(snapshotValid(savedRunning(T0 + 24 * 3600 * SEC + 120 * SEC), T0), false, "a rolled-back clock: a day of time left is refused");
  assert.equal(snapshotValid(savedRunning(T0 + 864_000_000_000, T0 + CAP), T0), false, "a far-future deadline with an unrelated expiry is refused");
});

check("a paused remainder must be within the rest maximum and must not come from the future", () => {
  const held = toggleHold(running(120), T0 + 10 * SEC).state;
  const saved = JSON.parse(JSON.stringify(snapshot(held, T0 + 10 * SEC)));
  assert.equal(snapshotValid(saved, T0 + 10 * SEC), true, "a held snapshot is valid where it was written");
  assert.equal(snapshotValid({ ...saved, remainingMs: MAX_SEC * SEC + SEC }, T0 + 10 * SEC), false, "a remainder beyond the maximum is refused");
  assert.equal(snapshotValid(saved, T0 - 60 * SEC), false, "a record written after the clock now reads is refused");
});

check("a record past the cap is capped; a malformed record is not", () => {
  assert.equal(capReached(savedRunning(T0), T0 + CAP), true, "a valid running record at its expiry has reached the cap");
  assert.equal(capReached(savedRunning(T0), T0 + CAP - 1), false, "one millisecond short of the cap has not");
  assert.equal(capReached({ kind: "running", expiresAt: 1, rang: false }, T0 + CAP), false, "a malformed record never reports the cap");
});

check("a valid record becomes the clock it describes, and an invalid one becomes nothing", () => {
  const armed = fromSnapshot(savedRunning(T0 + 120 * SEC), T0);
  assert.equal(view(armed, T0).leftMs, 120 * SEC);
  assert.equal(fromSnapshot({ kind: "running", expiresAt: 1 }, T0), null);
  assert.equal(fromSnapshot(savedRunning(T0 + 120 * SEC, T0 - SEC), T0), null);
  assert.equal(fromSnapshot(savedRunning(T0), T0 + CAP), null, "a capped record is not adopted as a live rest");
});

check("restore refuses a record that claims more time than a rest allows", () => {
  const rolled = restore(createRestClock(0), savedRunning(T0 + 24 * 3600 * SEC + 120 * SEC), T0);
  assert.equal(rolled.state.kind, "idle");
  assert.deepEqual(rolled.effects, []);
});

// A held rest keeps the expiry it was first held with. Restoring it and writing it again move nothing; a nudge while held
// moves nothing; a resume and a new hold take a new expiry, because that is a new hold.
check("a held rest keeps the expiry it was first held with, through a restore and a later rewrite", () => {
  const held = toggleHold(running(120), T0 + 10 * SEC).state;
  const first = JSON.parse(JSON.stringify(snapshot(held, T0 + 10 * SEC)));
  const restored = restore(createRestClock(0), first, T0 + 30 * SEC).state;
  assert.equal(snapshot(restored, T0 + 30 * SEC).expiresAt, first.expiresAt, "a restore does not renew the expiry");
  assert.equal(snapshot(restored, T0 + 60 * SEC).expiresAt, first.expiresAt, "a later rewrite does not renew it either");
});

check("a nudge while held keeps the expiry; a resume and a new hold take a new one", () => {
  const held = toggleHold(running(120), T0 + 10 * SEC).state;
  const expiry = snapshot(held, T0 + 10 * SEC).expiresAt;
  const nudged = setRemaining(held, { ms: 200 * SEC, now: T0 + 20 * SEC }).state;
  assert.equal(snapshot(nudged, T0 + 20 * SEC).expiresAt, expiry, "a nudge while held keeps the expiry");
  const resumed = toggleHold(nudged, T0 + 30 * SEC).state;
  const reheld = toggleHold(resumed, T0 + 40 * SEC).state;
  // Resumed at T0+30 with 200 s left, so the deadline is T0+230; at T0+40, 190 s remain. The new hold's expiry follows from that.
  assert.equal(snapshot(reheld, T0 + 40 * SEC).expiresAt, T0 + 40 * SEC + 190 * SEC + OVERTIME_MAX_SEC * SEC,
    "a new hold after a resume takes the expiry of that hold");
});

// A held rest whose remainder is moved after its hold is still a record this device wrote: taking time off, or turning the
// dial, changes the remainder and not the expiry, so the record must stay valid. The record is checked a moment later.
check("a held rest taken off by −30 s is still a valid record a moment later", () => {
  const held = toggleHold(running(120), T0 + 10 * SEC).state;
  const nudged = setRemaining(held, { ms: 80 * SEC, now: T0 + 10 * SEC }).state;
  const saved = JSON.parse(JSON.stringify(snapshot(nudged, T0 + 10 * SEC)));
  assert.equal(snapshotValid(saved, T0 + 20 * SEC), true, "a −30 s record is valid at T0+20 s");
  assert.equal(fromSnapshot(saved, T0 + 20 * SEC).remainingMs, 80 * SEC, "and restores the remainder it was taken down to");
});

check("a held rest whose dial was turned down after the hold is still a valid record a moment later", () => {
  const held = toggleHold(running(120), T0 + 10 * SEC).state;
  const turned = setRemaining(held, { ms: 60 * SEC, now: T0 + 10 * SEC }).state;
  const saved = JSON.parse(JSON.stringify(snapshot(turned, T0 + 10 * SEC)));
  assert.equal(snapshotValid(saved, T0 + 20 * SEC), true, "a dial-turned record is valid at T0+20 s");
});

check("a held record whose expiry lies further from its hold than any held rest can last is refused", () => {
  const held = toggleHold(running(120), T0 + 10 * SEC).state;
  const saved = JSON.parse(JSON.stringify(snapshot(held, T0 + 10 * SEC)));
  saved.expiresAt = saved.heldAt + MAX_SEC * SEC + OVERTIME_MAX_SEC * SEC + SEC;
  assert.equal(snapshotValid(saved, T0 + 20 * SEC), false, "one second past the longest held lifetime is refused");
});

check("Prelude: a warm-up rest carries its kind through start, view, hold, resume, nudge and restart", () => {
  const warm = start(createRestClock(0), { sec: 60, exerciseId: "ex", now: T0, restKind: "warmup" }).state;
  assert.equal(view(warm, T0).restKind, "warmup", "the view names a warm-up rest");
  const held = toggleHold(warm, T0 + 5 * SEC).state;
  assert.equal(view(held, T0 + 6 * SEC).restKind, "warmup", "a held warm-up rest keeps its kind");
  const resumed = toggleHold(held, T0 + 8 * SEC).state;
  assert.equal(view(resumed, T0 + 8 * SEC).restKind, "warmup", "a resumed warm-up rest keeps its kind");
  assert.equal(view(nudge(resumed, { deltaSec: 15, now: T0 + 9 * SEC }).state, T0 + 9 * SEC).restKind, "warmup", "a nudge keeps the kind");
  assert.equal(view(setRemaining(resumed, { ms: 30 * SEC, now: T0 + 9 * SEC }).state, T0 + 9 * SEC).restKind, "warmup", "a dial turn keeps the kind");
  const working = start(warm, { sec: 120, exerciseId: "ex", now: T0 + 10 * SEC }).state;
  assert.equal(view(working, T0 + 10 * SEC).restKind, "working", "a restart without a kind is a working rest");
  assert.equal(view(createRestClock(0), T0).restKind, "working", "an idle clock reads as working");
});

check("Prelude: the kind survives snapshot and restore, and a legacy snapshot with no kind is a working rest", () => {
  const warm = start(createRestClock(0), { sec: 60, exerciseId: "ex", now: T0, restKind: "warmup" }).state;
  const saved = JSON.parse(JSON.stringify(snapshot(warm, T0 + SEC)));
  assert.equal(saved.restKind, "warmup", "the snapshot carries the warm-up kind");
  assert.equal(snapshotValid(saved, T0 + 2 * SEC), true);
  assert.equal(view(restore(createRestClock(0), saved, T0 + 2 * SEC).state, T0 + 2 * SEC).restKind, "warmup", "a restored clock is still a warm-up rest");
  const held = JSON.parse(JSON.stringify(snapshot(toggleHold(warm, T0 + 5 * SEC).state, T0 + 5 * SEC)));
  assert.equal(view(restore(createRestClock(0), held, T0 + 6 * SEC).state, T0 + 6 * SEC).restKind, "warmup", "a restored held clock is still a warm-up rest");
  const legacy = JSON.parse(JSON.stringify(snapshot(running(120), T0 + SEC)));
  assert.equal(Object.hasOwn(legacy, "restKind"), false, "a working rest keeps the original snapshot shape");
  assert.equal(view(restore(createRestClock(0), legacy, T0 + 2 * SEC).state, T0 + 2 * SEC).restKind, "working", "a legacy snapshot restores as working");
  for (const bad of ["rest", 3, null, ""]) assert.equal(snapshotValid({ ...saved, restKind: bad }, T0 + 2 * SEC), false, `a snapshot with kind ${JSON.stringify(bad)} is refused`);
});

// Literal fixtures from the pre-extraction record. Comparing strings also pins property order and omitted fields.
const RECORD_KEY = "repforge_rest_v1";
const ENDED_KEY = "repforge_rest_ended_v1";
const DRAFT_ID = "draft-1";
const RUNNING_RAW = '{"draftId":"draft-1","rest":{"kind":"running","deadlineMs":1060000,"lengthSec":60,"exerciseId":"ex-1","rang":false,"expiresAt":4660000}}';
const PAUSED_RAW = '{"draftId":"draft-1","rest":{"kind":"paused","remainingMs":50000,"lengthSec":60,"exerciseId":"ex-1","rang":false,"heldAt":1010000,"expiresAt":4660000}}';
const RUNG_RAW = '{"draftId":"draft-1","rest":{"kind":"running","deadlineMs":1060000,"lengthSec":60,"exerciseId":"ex-1","rang":true,"expiresAt":4660000}}';
const ENDED_RAW = '{"draftId":"draft-1","ended":true}';
const ENDED_NOTE = "{\"draftId\":\"draft-1\",\"raw\":\"{\\\"draftId\\\":\\\"draft-1\\\",\\\"ended\\\":true}\"}";

const readRecord = ["local", "getItem", RECORD_KEY];
const removeRecord = ["local", "removeItem", RECORD_KEY];
const readNote = ["session", "getItem", ENDED_KEY];
const clearNote = ["session", "removeItem", ENDED_KEY];
const clearLegacy = ["session", "removeItem", RECORD_KEY];
const writeRecord = raw => ["local", "setItem", RECORD_KEY, raw];
const writeNote = raw => ["session", "setItem", ENDED_KEY, raw];

function recordFixture({ raw, note, legacy, time = T0 } = {}) {
  const calls = [];
  const refused = new Set();
  function storage(area, entries) {
    const values = new Map(entries.filter(([, value]) => value !== undefined));
    function attempt(method, ...args) {
      calls.push([area, method, ...args]);
      if (refused.has(area + "." + method)) {
        const error = method === "setItem" ? "QuotaExceededError" : "SecurityError";
        throw new DOMException("Storage refused", error);
      }
    }
    return {
      values,
      getItem(key) { attempt("getItem", key); return values.get(key) ?? null; },
      setItem(key, value) { attempt("setItem", key, value); values.set(key, value); },
      removeItem(key) { attempt("removeItem", key); values.delete(key); },
    };
  }
  const local = storage("local", [[RECORD_KEY, raw]]);
  const session = storage("session", [[ENDED_KEY, note], [RECORD_KEY, legacy]]);
  const store = clock.createRestRecordStore({ local, session, now: () => time });
  function expectCalls(...expected) {
    assert.deepEqual(calls.splice(0), expected);
  }
  return { store, expectCalls, refused, local, session };
}

for (const [label, state, raw, time] of [
  ["running", running(60), RUNNING_RAW, T0],
  ["paused", toggleHold(running(60), T0 + 10 * SEC).state, PAUSED_RAW, T0 + 10 * SEC],
  ["rung", settle(running(60), T0 + 60 * SEC).state, RUNG_RAW, T0 + 60 * SEC],
]) {
  check(`the store writes the original ${label} bytes and restores that clock`, () => {
    const { store, expectCalls, local } = recordFixture({ time });
    assert.equal(store.save(state, DRAFT_ID), true);
    expectCalls(writeRecord(raw), clearNote);
    assert.equal(local.values.get(RECORD_KEY), raw);
    assert.deepEqual(store.restore(createRestClock(), DRAFT_ID), {
      kind: "restored", transition: { state, effects: [] },
    });
    expectCalls(clearLegacy, readRecord, readNote);
  });
}

check("restore drops the old tab copy and settles a bell due during reload", () => {
  const { store, expectCalls, session } = recordFixture({ raw: RUNNING_RAW, legacy: "old tab copy", time: T0 + 61 * SEC });
  const restored = store.restore(createRestClock(), DRAFT_ID);
  assert.equal(restored.kind, "restored");
  assert.equal(restored.transition.state.rang, true);
  assert.deepEqual(restored.transition.effects, [EFFECTS.BELL]);
  expectCalls(clearLegacy, readRecord, readNote);
  assert.equal(session.values.has(RECORD_KEY), false);
});

for (const [label, raw, draftId, time, kind] of [
  ["a different draft", RUNNING_RAW, "draft-2", T0, "ignored"],
  ["an expired paused clock", PAUSED_RAW, DRAFT_ID, 4_660_000, "ignored"],
  ["a running clock at the cap", RUNNING_RAW, DRAFT_ID, 4_660_000, "capped"],
  ["malformed bytes", "{bad", DRAFT_ID, T0, "ignored"],
]) {
  check(`restore removes ${label} without bringing back the rest`, () => {
    const { store, expectCalls, local } = recordFixture({ raw, time });
    assert.equal(store.restore(createRestClock(), draftId).kind, kind);
    expectCalls(clearLegacy, readRecord, readNote, readNote, removeRecord, clearNote);
    assert.equal(local.values.has(RECORD_KEY), false);
  });
}

check("ending a rest removes its record before clearing the tab note", () => {
  const { store, expectCalls, local, session } = recordFixture({ raw: ENDED_RAW, note: ENDED_NOTE });
  store.remove(DRAFT_ID);
  expectCalls(readNote, removeRecord, clearNote);
  assert.equal(local.values.has(RECORD_KEY), false);
  assert.equal(session.values.has(ENDED_KEY), false);
});

check("a quota failure is reported and the next retry publishes the same bytes", () => {
  const { store, expectCalls, refused, local } = recordFixture();
  const state = running(60);
  refused.add("local.setItem");
  assert.equal(store.save(state, DRAFT_ID), false);
  expectCalls(writeRecord(RUNNING_RAW));
  assert.equal(local.values.has(RECORD_KEY), false);
  refused.clear();
  store.retry(state, DRAFT_ID);
  expectCalls(readNote, writeRecord(RUNNING_RAW), clearNote);
  assert.equal(local.values.get(RECORD_KEY), RUNNING_RAW);
  store.retry(state, DRAFT_ID);
  expectCalls(readNote);
});

check("a refused removal writes both ended markers and retries the removal", () => {
  const { store, expectCalls, refused, local, session } = recordFixture();
  store.save(running(60), DRAFT_ID);
  expectCalls(writeRecord(RUNNING_RAW), clearNote);
  refused.add("local.removeItem");
  store.remove(DRAFT_ID);
  expectCalls(readNote, removeRecord, readRecord, writeRecord(ENDED_RAW), writeNote(ENDED_NOTE));
  assert.equal(local.values.get(RECORD_KEY), ENDED_RAW);
  assert.equal(session.values.get(ENDED_KEY), ENDED_NOTE);
  refused.clear();
  store.retry(createRestClock(), DRAFT_ID);
  expectCalls(readRecord, readNote, readNote, removeRecord, clearNote);
  assert.equal(local.values.has(RECORD_KEY), false);
  assert.equal(session.values.has(ENDED_KEY), false);
});

check("restore recognizes the device ended marker without the original tab", () => {
  const { store, expectCalls, local } = recordFixture({ raw: ENDED_RAW });
  assert.equal(store.restore(createRestClock(), DRAFT_ID).kind, "ignored");
  expectCalls(clearLegacy, readRecord, readNote, removeRecord, clearNote);
  assert.equal(local.values.has(RECORD_KEY), false);
});

check("when removal and marker writes fail, the original tab note still prevents restoration", () => {
  const originalNote = JSON.stringify({ draftId: DRAFT_ID, raw: RUNNING_RAW });
  const { store, expectCalls, refused, local, session } = recordFixture();
  const state = running(60);
  store.save(state, DRAFT_ID);
  expectCalls(writeRecord(RUNNING_RAW), clearNote);
  refused.add("local.removeItem");
  refused.add("local.setItem");
  store.save(createRestClock(), DRAFT_ID);
  expectCalls(readNote, removeRecord, readRecord, writeRecord(ENDED_RAW), writeNote(originalNote));
  assert.equal(local.values.get(RECORD_KEY), RUNNING_RAW);
  assert.equal(session.values.get(ENDED_KEY), originalNote);
  const reopened = recordFixture({ raw: RUNNING_RAW, note: originalNote });
  assert.equal(reopened.store.restore(createRestClock(), DRAFT_ID).kind, "ignored");
  reopened.expectCalls(clearLegacy, readRecord, readNote, readNote, removeRecord, clearNote);
});

check("a removal retry leaves another tab's newer record intact", () => {
  const { store, expectCalls, refused, local } = recordFixture();
  store.save(running(60), DRAFT_ID);
  expectCalls(writeRecord(RUNNING_RAW), clearNote);
  refused.add("local.removeItem");
  store.remove(DRAFT_ID);
  expectCalls(readNote, removeRecord, readRecord, writeRecord(ENDED_RAW), writeNote(ENDED_NOTE));
  // Another tab published different bytes with the same draft id.
  local.values.set(RECORD_KEY, PAUSED_RAW);
  refused.clear();
  store.retry(createRestClock(), DRAFT_ID);
  expectCalls(readRecord, readNote, clearNote);
  assert.equal(local.values.get(RECORD_KEY), PAUSED_RAW);
});

check("accessing a denied storage object stays within the operation's error guard", () => {
  const calls = [];
  const store = clock.createRestRecordStore({
    get local() { calls.push("local"); throw new DOMException("Storage denied", "SecurityError"); },
    get session() { calls.push("session"); throw new DOMException("Storage denied", "SecurityError"); },
    now: () => T0,
  });
  assert.deepEqual(calls, []);
  assert.equal(store.save(running(60), DRAFT_ID), false);
  assert.deepEqual(calls.splice(0), ["local"]);
  assert.equal(store.restore(createRestClock(), DRAFT_ID).kind, "ignored");
  assert.deepEqual(calls, ["session", "local", "session", "session", "local", "local", "session"]);
});

check("reconcileRemoteRest stops an active clock on null or { ended: true } and leaves idle unchanged", () => {
  const active = running(90);
  const idle = createRestClock(90);
  for (const clearing of [null, { ended: true }, { draftId: DRAFT_ID, ended: true }, JSON.stringify({ draftId: DRAFT_ID, ended: true })]) {
    const stopped = reconcileRemoteRest(active, clearing, T0);
    assert.equal(stopped.state.kind, "idle");
    assert.equal(stopped.state.lengthSec, 0);
    assert.deepEqual(stopped.effects, [EFFECTS.CLEARED]);
    const idleRes = reconcileRemoteRest(idle, clearing, T0);
    assert.equal(idleRes.state, idle);
    assert.deepEqual(idleRes.effects, []);
  }
});

check("reconcileRemoteRest adopts valid remote snapshots (raw or wrapped) with no effects when different", () => {
  const idle = createRestClock(0);
  const remoteRunning = running(120, T0);
  const snapRunning = snapshot(remoteRunning, T0);
  const adopted = reconcileRemoteRest(idle, snapRunning, T0);
  assert.equal(adopted.state.kind, "running");
  assert.equal(adopted.state.deadlineMs, remoteRunning.deadlineMs);
  assert.equal(adopted.state.lengthSec, 120);
  assert.deepEqual(adopted.effects, []);

  // Identical state is a no-op returning the original reference.
  const same = reconcileRemoteRest(adopted.state, snapRunning, T0);
  assert.equal(same.state, adopted.state);
  assert.deepEqual(same.effects, []);

  // Wrapped { draftId, rest } record and JSON string are both supported; pause/nudge/restKind changes reconcile.
  const remotePaused = toggleHold(running(120, T0, { restKind: "warmup" }), T0 + 15 * SEC).state;
  const wrapped = { draftId: DRAFT_ID, rest: snapshot(remotePaused, T0 + 15 * SEC) };
  const fromWrapped = reconcileRemoteRest(adopted.state, wrapped, T0 + 20 * SEC);
  assert.equal(fromWrapped.state.kind, "paused");
  assert.equal(fromWrapped.state.remainingMs, remotePaused.remainingMs);
  assert.equal(fromWrapped.state.restKind, "warmup");
  assert.deepEqual(fromWrapped.effects, []);

  const fromJson = reconcileRemoteRest(idle, JSON.stringify(wrapped), T0 + 20 * SEC);
  assert.equal(fromJson.state.kind, "paused");
  assert.equal(fromJson.state.restKind, "warmup");
  assert.deepEqual(fromJson.effects, []);

  // Different rang flag triggers reconciliation.
  const rungRemote = settle(remoteRunning, T0 + 121 * SEC).state;
  const reconciledRang = reconcileRemoteRest(remoteRunning, snapshot(rungRemote, T0 + 121 * SEC), T0 + 121 * SEC);
  assert.equal(reconciledRang.state.rang, true);
  assert.deepEqual(reconciledRang.effects, []);
});

check("reconcileRemoteRest ignores invalid, expired, malformed, or undefined records", () => {
  const active = running(60, T0);
  const expired = snapshot(running(60, T0), T0);
  const pastExpiry = expired.expiresAt + 1;
  for (const bad of [undefined, "not-json{", {}, { kind: "bogus" }, { rest: null }, expired]) {
    const res = reconcileRemoteRest(active, bad, pastExpiry);
    assert.equal(res.state, active);
    assert.deepEqual(res.effects, []);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
