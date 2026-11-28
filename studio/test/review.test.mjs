// Derived review data for one client: attendance by week, notes on their
// exercise, load per exercise by week since the first week, and effort.
// Expectations are computed from the update's own sessions, never copied from output.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Review, programInput, trainingSlots, trainingUpdate } from "./fixtures.mjs";

const empty = { firstWeekStart: null, weeks: [], attendance: [], exercises: [], sessionNotes: [], effort: [] };

describe("client review", () => {
  test("no updates is an empty review, not an error", () => {
    assert.deepEqual(Review.reviewClient([]), empty);
    assert.deepEqual(Review.reviewClient(undefined), empty);
  });

  test("attendance counts sessions against planned training days, week by week from the first week", () => {
    const update = trainingUpdate({ weeks: 3 }).value;
    const review = Review.reviewClient([update]);
    assert.equal(review.firstWeekStart, "2026-09-07", "the Monday of the first session's week");
    assert.deepEqual(review.attendance.map(({ week, start, planned, done }) => [week, start, planned, done]),
      [[1, "2026-09-07", 4, 4], [2, "2026-09-14", 4, 4], [3, "2026-09-21", 4, 4]]);
    assert.deepEqual(review.attendance[0].sessions.map((session) => session.date), ["2026-09-07", "2026-09-09", "2026-09-11", "2026-09-13"]);
    assert.equal(review.attendance[0].sessions[0].day, update.sessions[0].day);
  });

  test("a missed week and a short week show as such instead of disappearing", () => {
    const update = trainingUpdate({ weeks: 4, mutateLog: (log) => log.filter((row) => {
      if (row.date >= "2026-09-14" && row.date <= "2026-09-20") return false; // the whole second week
      return row.date !== "2026-09-25"; // one session of the third
    }) }).value;
    const review = Review.reviewClient([update]);
    assert.deepEqual(review.attendance.map(({ planned, done }) => [planned, done]), [[4, 4], [4, 0], [4, 3], [4, 4]]);
    assert.deepEqual(review.effort[1], { week: 2, meanRir: null, sets: 0, hardSets: 0, unratedSets: 0 });
  });

  test("load per exercise by week is the heaviest working set of each week, for every training slot", () => {
    const update = trainingUpdate({ weeks: 3 }).value;
    const review = Review.reviewClient([update]);
    const slots = trainingSlots(update.program.definition);
    assert.equal(review.exercises.length, slots.length, "one entry per training slot");
    for (const slot of slots) {
      const exercise = review.exercises.find((entry) => entry.slotId === slot.id);
      assert.ok(exercise, "slot " + slot.id);
      assert.equal(exercise.libraryId, slot.exerciseId);
      const sets = update.sessions.flatMap((session) => session.sets.filter((set) => set.exerciseId === slot.id).map((set) => ({ ...set, date: session.date })));
      assert.equal(exercise.loadByWeek.length, 3);
      exercise.loadByWeek.forEach((cell, index) => {
        const from = ["2026-09-07", "2026-09-14", "2026-09-21"][index];
        const to = ["2026-09-13", "2026-09-20", "2026-09-27"][index];
        const inWeek = sets.filter((set) => set.date >= from && set.date <= to);
        const loads = inWeek.map((set) => set.load).filter((load) => load !== null);
        assert.equal(cell.week, index + 1);
        assert.equal(cell.sets, inWeek.length);
        assert.equal(cell.topLoad, loads.length ? Math.max(...loads) : null);
        const rated = inWeek.filter((set) => set.rir !== null);
        assert.equal(cell.meanRir, rated.length ? Math.round(rated.reduce((sum, set) => sum + set.rir, 0) / rated.length * 100) / 100 : null);
      });
      const loaded = exercise.loadByWeek.filter((cell) => cell.topLoad !== null);
      assert.equal(exercise.loadChange, loaded.length >= 2 ? Math.round((loaded.at(-1).topLoad - loaded[0].topLoad) * 100) / 100 : null);
    }
  });

  test("a note is keyed to the exercise it is about, once per session, and session notes stay with the session", () => {
    const update = trainingUpdate({ weeks: 3 }).value;
    const review = Review.reviewClient([update]);
    const expected = new Map();
    for (const session of update.sessions) {
      for (const set of session.sets) {
        if (!set.note) continue;
        const key = set.exerciseId + "\u0000" + session.id + "\u0000" + set.note;
        expected.set(key, { slotId: set.exerciseId, sessionId: session.id, text: set.note, date: session.date });
      }
    }
    assert.ok(expected.size > 3, "the fixture has exercise notes");
    const actual = review.exercises.flatMap((exercise) => exercise.notes.map((note) => ({ slotId: exercise.slotId, sessionId: note.sessionId, text: note.text, date: note.date })));
    const sort = (list) => [...list].sort((a, b) => (a.slotId + a.sessionId).localeCompare(b.slotId + b.sessionId));
    assert.deepEqual(sort(actual), sort([...expected.values()]));
    const sessionNotes = update.sessions.filter((session) => session.notes).map((session) => ({ sessionId: session.id, text: session.notes }));
    assert.deepEqual(review.sessionNotes.map(({ sessionId, text }) => ({ sessionId, text })), sessionNotes);
    assert.ok(review.sessionNotes.some((note) => /Joelho direito/u.test(note.text)), "a note about pain reaches the trainer verbatim");
    assert.ok(review.sessionNotes.every((note) => note.week >= 1 && note.week <= 3));
  });

  test("effort is the mean reps in reserve of working sets by week; warm-up and ramp sets are left out", () => {
    const update = trainingUpdate({ weeks: 2, mutateLog: (log) => log.map((row, index) => {
      if (index === 0) return { ...row, warmup: true, rir: 9, load: 999 };
      if (index === 1) return { ...row, origin: "ramp", rir: 9, load: 998 };
      if (index === 2) return { ...row, rir: 0 };
      if (index === 3) return { ...row, rir: null };
      return row;
    }) }).value;
    const review = Review.reviewClient([update]);
    const working = update.sessions.filter((session) => session.date <= "2026-09-13")
      .flatMap((session) => session.sets).filter((set) => !set.warmup && !set.ramp);
    const rated = working.filter((set) => set.rir !== null);
    assert.deepEqual(review.effort[0], {
      week: 1,
      meanRir: Math.round(rated.reduce((sum, set) => sum + set.rir, 0) / rated.length * 100) / 100,
      sets: rated.length,
      hardSets: rated.filter((set) => set.rir <= 1).length,
      unratedSets: 1,
    });
    assert.ok(review.effort[0].hardSets >= 1);
    assert.equal(review.exercises.some((exercise) => exercise.loadByWeek.some((cell) => cell.topLoad >= 998)), false, "a warm-up or ramp load is never the week's load");
  });

  test("several updates join into one history, and a session received twice counts once", () => {
    const first = trainingUpdate({ weeks: 2 }).value;
    const all = trainingUpdate({ weeks: 5 }).value;
    const cutoff = first.sessions.at(-1).completedAt;
    const second = trainingUpdate({ weeks: 5, lastSentAt: cutoff }).value;
    assert.equal(second.sessions.length, 12);
    const joined = Review.reviewClient([second, first]);
    assert.deepEqual(joined, Review.reviewClient([all]), "two sends read the same as one");
    assert.deepEqual(Review.reviewClient([first, all, first]), Review.reviewClient([all]), "overlapping updates do not double a session");
    assert.deepEqual(joined.attendance.map((row) => row.done), [4, 4, 4, 4, 4]);
    const exercise = joined.exercises[0];
    assert.equal(exercise.firstWeek, 1);
    assert.equal(exercise.loadByWeek.length, 5, "loads run from the first week to the latest");
  });

  test("a swapped or ad hoc exercise is kept apart from the slot it replaced", () => {
    const program = programInput();
    const slot = trainingSlots(program.definition)[0];
    const other = trainingSlots(program.definition).find((entry) => entry.exerciseId !== slot.exerciseId);
    const update = trainingUpdate({ weeks: 2, mutateLog: (log) => log.map((row) => {
      if (row.exerciseId !== slot.id || row.date > "2026-09-13") return row;
      return { ...row, performedName: "Supino com halteres", performedLibraryId: other.exerciseId, exNote: "Barra ocupada" };
    }) }).value;
    const review = Review.reviewClient([update]);
    const programmed = review.exercises.find((entry) => entry.slotId === slot.id);
    assert.equal(programmed.firstWeek, 2, "the slot's own history starts when it was actually performed");
    const swapped = review.exercises.find((entry) => entry.name === "Supino com halteres");
    assert.ok(swapped);
    assert.equal(swapped.slotId, null);
    assert.deepEqual(swapped.notes.map((note) => note.text), ["Barra ocupada"]);
    assert.deepEqual(swapped.loadByWeek.map((cell) => cell.sets > 0), [true, false]);
  });
});
