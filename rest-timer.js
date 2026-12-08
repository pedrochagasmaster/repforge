(function restTimerModule(root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.RepForgeRestTimer = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function restTimerFactory() {
  "use strict";

  /** The longest rest a lifter can arm, and the longest a nudge can put on the clock, in seconds. */
  const MAX_SEC = 60 * 60;
  /** Past the bell the count-up reads up to this many seconds, and then nothing ticks. */
  const OVERTIME_MAX_SEC = 60 * 60;

  /** What a transition asks the host to do besides keeping the state. */
  const EFFECTS = Object.freeze({ BELL: "bell", REARMED: "rearmed", CLEARED: "cleared" });
  const NO_EFFECTS = Object.freeze([]);

  // Stored states. A running clock keeps its deadline and nothing else time-dependent: overtime and the cap are read from
  // the deadline by view(), so no stored phase can go stale. `rang` is whether the bell has been settled for this deadline.
  //   { kind: "idle", lengthSec }
  //   { kind: "running", deadlineMs, lengthSec, exerciseId, rang, restKind? }
  //   { kind: "paused", remainingMs, lengthSec, exerciseId, rang, restKind? }   remainingMs <= 0 is paused overtime
  // restKind is "warmup" for a rest after a suggested warm-up (Plan 085) and absent for a working rest, so a state or a
  // snapshot from before it existed is a working rest and a working rest keeps its original shape.

  function freeze(state) {
    return Object.freeze(state);
  }

  function result(state, effects) {
    return Object.freeze({ state, effects });
  }

  function unchanged(state) {
    return result(state, NO_EFFECTS);
  }

  const kindOf = state => state.restKind === "warmup" ? "warmup" : "working";
  const withKind = (state, restKind) => restKind === "warmup" ? { ...state, restKind } : state;

  function createRestClock(lengthSec = 0) {
    return freeze({ kind: "idle", lengthSec });
  }

  /** What the clock reads at `now`. Idle has no time left: the caller reads the plan for it. */
  function view(state, now) {
    if (state.kind === "idle") {
      return freeze({ phase: "idle", active: false, held: false, rang: false, ticking: false, lengthSec: state.lengthSec,
        exerciseId: null, leftMs: null, leftSec: null, done: false, overSec: 0, restKind: "working" });
    }
    const held = state.kind === "paused";
    const leftMs = held ? state.remainingMs : state.deadlineMs - now;
    const leftSec = Math.round(leftMs / 1000);
    const done = leftSec <= 0;
    const overSec = Math.max(0, -leftSec);
    let phase;
    if (held) phase = done ? "paused-overtime" : "paused";
    else if (!done) phase = "running";
    else phase = overSec >= OVERTIME_MAX_SEC ? "capped" : "overtime";
    return freeze({ phase, active: true, held, rang: state.rang, ticking: phase === "running" || phase === "overtime",
      lengthSec: state.lengthSec, exerciseId: state.exerciseId, leftMs, leftSec, done, overSec, restKind: kindOf(state) });
  }

  /** A new rest: the deadline is `sec` from now, and the bell is armed for that deadline. Nothing without a length. */
  function start(state, { sec, exerciseId = null, now, restKind = "working" }) {
    if (!(sec > 0)) return unchanged(state);
    return result(freeze(withKind({ kind: "running", deadlineMs: now + sec * 1000, lengthSec: sec, exerciseId, rang: false }, restKind)),
      [EFFECTS.REARMED]);
  }

  /** Hold a running clock where it stands, or let a held one run again from its remainder. */
  function toggleHold(state, now) {
    if (state.kind === "running") {
      const remainingMs = state.deadlineMs - now;
      return result(freeze(withKind({ kind: "paused", remainingMs, lengthSec: state.lengthSec, exerciseId: state.exerciseId, rang: state.rang,
        heldAt: now, expiresAt: now + remainingMs + OVERTIME_MAX_SEC * 1000 }, kindOf(state))), NO_EFFECTS);
    }
    if (state.kind === "paused") {
      return result(freeze(withKind({ kind: "running", deadlineMs: now + state.remainingMs, lengthSec: state.lengthSec,
        exerciseId: state.exerciseId, rang: state.rang }, kindOf(state))), NO_EFFECTS);
    }
    return unchanged(state);
  }

  /**
   * Put `ms` on the clock: a new deadline when running, the remainder when held. `held` may switch which it is. A time
   * above zero is a new bell to ring, so it re-arms the notices; a time at or below zero keeps the bell spent.
   */
  function setRemaining(state, { ms, now, lengthSec, held }) {
    if (state.kind === "idle") return unchanged(state);
    const length = lengthSec === undefined ? state.lengthSec : lengthSec;
    const nextHeld = held === undefined ? state.kind === "paused" : held;
    const rang = ms > 0 ? false : state.rang;
    // A held rest keeps the expiry it was first held with: moving its remainder while held does not renew it.
    const holding = state.kind === "paused" && state.expiresAt !== undefined;
    const heldAt = holding ? state.heldAt : now;
    const expires = holding ? state.expiresAt : now + ms + OVERTIME_MAX_SEC * 1000;
    const next = withKind(nextHeld
      ? { kind: "paused", remainingMs: ms, lengthSec: length, exerciseId: state.exerciseId, rang, heldAt, expiresAt: expires }
      : { kind: "running", deadlineMs: now + ms, lengthSec: length, exerciseId: state.exerciseId, rang }, kindOf(state));
    return result(freeze(next), ms > 0 ? [EFFECTS.REARMED] : NO_EFFECTS);
  }

  /** A ±nudge on a rest that is armed. The ring's full turn grows only when the time left goes past it. */
  function nudge(state, { deltaSec, now }) {
    if (state.kind === "idle") return unchanged(state);
    const v = view(state, now);
    const ms = Math.min(MAX_SEC * 1000, Math.max(-OVERTIME_MAX_SEC * 1000, v.leftMs + deltaSec * 1000));
    const left = Math.ceil(ms / 1000);
    const lengthSec = left > v.lengthSec ? Math.min(MAX_SEC, left) : v.lengthSec;
    return setRemaining(state, { ms, now, lengthSec });
  }

  /** The length the next rest runs for (idle), or the ring's full turn (armed). The clock does not move. */
  function setLength(state, sec) {
    return result(freeze({ ...state, lengthSec: sec }), NO_EFFECTS);
  }

  /** The time-driven step: the bell, once for a deadline, as soon as it has passed. Called by every tick and catch-up. */
  function settle(state, now) {
    if (state.kind !== "running" || state.rang) return unchanged(state);
    if (!view(state, now).done) return unchanged(state);
    return result(freeze({ ...state, rang: true }), [EFFECTS.BELL]);
  }

  /** End the rest. The clock is idle again with no armed length. */
  function stop() {
    return result(createRestClock(0), [EFFECTS.CLEARED]);
  }

  /** The armed clock as plain data a reload can read back, or null when idle. The deadline or held remainder is all the time it keeps. */
  function snapshot(state, now) {
    if (state.kind === "idle") return null;
    const { lengthSec, exerciseId, rang } = state;
    const expires = expiresAt(state, now);
    return withKind(state.kind === "paused"
      ? { kind: "paused", remainingMs: state.remainingMs, lengthSec, exerciseId, rang, heldAt: state.heldAt, expiresAt: expires }
      : { kind: "running", deadlineMs: state.deadlineMs, lengthSec, exerciseId, rang, expiresAt: expires }, kindOf(state));
  }

  /**
   * The wall time after which a snapshot of this clock is no longer worth restoring: the moment its count-up reaches the
   * one-hour cap, measured on the clock's own timeline. A running rest runs out from its deadline. A held rest is measured
   * as if it had kept running from `now`, so holding it does not keep it alive for longer than the cap allows.
   */
  function expiresAt(state, now) {
    if (state.kind === "idle") return null;
    if (state.kind === "paused") return state.expiresAt ?? now + state.remainingMs + OVERTIME_MAX_SEC * 1000;
    return state.deadlineMs + OVERTIME_MAX_SEC * 1000;
  }

  /**
   * Whether a saved snapshot describes a clock this device could have written: well formed, its expiry agreeing with its
   * own deadline (a running rest) or with its remainder and the moment it was written (a held one), and its time left
   * within the rest maximum. Only a snapshot that passes is restored, adopted from another tab, or trusted for the cap.
   */
  function snapshotValid(saved, now) {
    if (saved === null || typeof saved !== "object" || !Number.isFinite(now)) return false;
    const { kind, lengthSec, rang, expiresAt: expires } = saved;
    const exerciseId = saved.exerciseId ?? null;
    if (!(Number.isFinite(lengthSec) && lengthSec >= 0 && lengthSec <= MAX_SEC)) return false;
    if (!((exerciseId === null || typeof exerciseId === "string") && typeof rang === "boolean" && Number.isFinite(expires))) return false;
    if (saved.restKind !== undefined && saved.restKind !== "warmup" && saved.restKind !== "working") return false;
    if (kind === "running") {
      return Number.isFinite(saved.deadlineMs) && expires === saved.deadlineMs + OVERTIME_MAX_SEC * 1000
        && saved.deadlineMs - now <= MAX_SEC * 1000;
    }
    if (kind === "paused") {
      // The remainder may be moved while held (a nudge, the dial), so the record is bounded by what a held rest can hold: the
      // moment of its first hold is not in the future, and its expiry is no further from that hold than a rest plus the cap.
      const { remainingMs: remaining, heldAt } = saved;
      return Number.isFinite(remaining) && remaining <= MAX_SEC * 1000 && remaining >= -OVERTIME_MAX_SEC * 1000
        && Number.isFinite(heldAt) && heldAt <= now
        && expires > heldAt && expires - heldAt <= (MAX_SEC + OVERTIME_MAX_SEC) * 1000;
    }
    return false;
  }

  /** A valid running snapshot whose count-up has reached the one-hour cap by `now`: its rest ends, and the question may open. */
  function capReached(saved, now) {
    return saved?.kind === "running" && snapshotValid(saved, now) && now >= saved.expiresAt;
  }

  /** The live clock a valid snapshot describes, or null. Malformed, expired and capped snapshots describe no live clock. */
  function fromSnapshot(saved, now) {
    if (!snapshotValid(saved, now) || saved.expiresAt <= now) return null;
    const common = { lengthSec: saved.lengthSec, exerciseId: saved.exerciseId ?? null, rang: saved.rang };
    return freeze(withKind(saved.kind === "paused"
      ? { kind: "paused", remainingMs: saved.remainingMs, heldAt: saved.heldAt, expiresAt: saved.expiresAt, ...common }
      : { kind: "running", deadlineMs: saved.deadlineMs, ...common }, saved.restKind));
  }

  /**
   * Put back a clock read from a snapshot after a reload: the same deadline or held remainder, and the same bell. Only an
   * idle clock takes one, and only a live, valid snapshot. No effect is named, because a restored clock is the same rest,
   * not a new one: its bell was settled before the reload, or is still due.
   */
  function restore(state, saved, now) {
    if (state.kind !== "idle") return unchanged(state);
    const clock = fromSnapshot(saved, now);
    return clock ? result(clock, NO_EFFECTS) : unchanged(state);
  }

  function sameClock(a, b) {
    return a.kind === b.kind
      && a.deadlineMs === b.deadlineMs
      && a.remainingMs === b.remainingMs
      && a.lengthSec === b.lengthSec
      && a.exerciseId === b.exerciseId
      && a.rang === b.rang
      && kindOf(a) === kindOf(b);
  }

  /**
   * Reconcile this tab's rest clock against a remote update to `repforge_rest_v1` (a parsed snapshot,
   * a stored `{ draftId, rest }` or `{ ended: true }` record, its JSON text, or `null` when removed).
   * A remote removal or `{ ended: true }` tombstone stops an active clock so another tab cannot resurrect
   * an ended rest; a valid remote snapshot that differs from `currentClock` is adopted with no bell/notice
   * side effects; invalid, expired, or identical records leave `currentClock` untouched.
   */
  function reconcileRemoteRest(currentClock, rawRecord, now) {
    if (rawRecord === null) {
      return currentClock.kind !== "idle" ? stop() : unchanged(currentClock);
    }
    let record = rawRecord;
    if (typeof record === "string") {
      try { record = JSON.parse(record); } catch { return unchanged(currentClock); }
      if (record === null) return unchanged(currentClock);
    }
    if (!record || typeof record !== "object" || Array.isArray(record)) return unchanged(currentClock);
    if (record.ended === true) {
      return currentClock.kind !== "idle" ? stop() : unchanged(currentClock);
    }
    const saved = Object.prototype.hasOwnProperty.call(record, "rest") ? record.rest : record;
    const remote = fromSnapshot(saved, now);
    if (!remote) return unchanged(currentClock);
    if (sameClock(currentClock, remote)) return unchanged(currentClock);
    return result(remote, NO_EFFECTS);
  }

  function createRestRecordStore(storage) {
    const { key = "repforge_rest_v1", endedKey = "repforge_rest_ended_v1", now } = storage;
    let unsaved = false;
    let lastRaw = null;
    let removalPending = false;

    function read() {
      try {
        const raw = storage.local.getItem(key);
        return { ok: true, raw, record: raw === null ? null : JSON.parse(raw) };
      } catch {
        return { ok: false, raw: null, record: null };
      }
    }

    function endedNote() {
      try { return JSON.parse(storage.session.getItem(endedKey) || "null"); } catch { return null; }
    }

    function forgetEnded() {
      removalPending = false;
      try { storage.session.removeItem(endedKey); } catch {}
    }

    function endedHere(stored) {
      const note = endedNote();
      if (!note || !stored.ok || stored.raw === null) return false;
      return typeof note.raw === "string" && note.raw === stored.raw;
    }

    function remove(draftId) {
      const expectedRaw = endedNote()?.raw ?? lastRaw;
      try {
        storage.local.removeItem(key);
        forgetEnded();
      } catch {
        // On refused removal, only replace the exact record this tab ended.
        const stored = read();
        if (stored.ok && (stored.raw === null || stored.raw !== expectedRaw)) {
          forgetEnded();
          return;
        }
        removalPending = true;
        let raw = expectedRaw;
        if (stored.ok) {
          const marker = JSON.stringify({ draftId: stored.record?.draftId ?? draftId ?? null, ended: true });
          try { storage.local.setItem(key, marker); raw = marker; } catch {}
        }
        try {
          storage.session.setItem(endedKey, JSON.stringify({ draftId: stored.record?.draftId ?? draftId ?? null, raw }));
        } catch {}
      }
    }

    // Report success or failure when publishing a snapshot. An idle clock clears the record.
    function save(state, draftId) {
      const rest = snapshot(state, now());
      if (!rest) {
        unsaved = false;
        remove(draftId);
        return;
      }
      if (!draftId) return;
      const raw = JSON.stringify({ draftId, rest });
      try {
        storage.local.setItem(key, raw);
        lastRaw = raw;
        unsaved = false;
        forgetEnded();
        return true;
      } catch {
        unsaved = true;
        return false;
      }
    }

    function retry(state, draftId) {
      if (removalPending || endedNote()) {
        const stored = read();
        if (stored.ok) {
          if (stored.raw === null) forgetEnded();
          else if (endedHere(stored)) remove(draftId);
          else forgetEnded();
        }
      }
      if (unsaved && state.kind !== "idle") save(state, draftId);
    }

    // Removal falls back to the current clock's draft when the stored record has no readable draft id.
    function restoreRecord(state, draftId, currentDraftId = null) {
      // Drop the tab-scoped copy written before the record moved to device storage.
      try { storage.session.removeItem(key); } catch {}
      const stored = read();
      const record = stored.ok ? stored.record : null;
      const time = now();
      if (stored.ok) lastRaw = stored.raw;
      if (record?.ended === true || endedHere(stored)
        || !draftId || record?.draftId !== draftId || !snapshotValid(record.rest, time)) {
        remove(currentDraftId);
        return { kind: "ignored" };
      }
      if (capReached(record.rest, time)) {
        remove(currentDraftId);
        return { kind: "capped" };
      }
      const restored = restore(state, record.rest, time);
      if (restored.state.kind === "idle") {
        remove(currentDraftId);
        return { kind: "ignored" };
      }
      const settled = settle(restored.state, time);
      return { kind: "restored", transition: { state: settled.state, effects: [...restored.effects, ...settled.effects] } };
    }

    return { save, remove, retry, restore: restoreRecord };
  }

  return Object.freeze({
    MAX_SEC,
    OVERTIME_MAX_SEC,
    EFFECTS,
    createRestClock,
    view,
    start,
    toggleHold,
    setRemaining,
    nudge,
    setLength,
    settle,
    stop,
    snapshot,
    expiresAt,
    snapshotValid,
    capReached,
    fromSnapshot,
    restore,
    reconcileRemoteRest,
    createRestRecordStore,
  });
});
