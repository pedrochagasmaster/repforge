// Derived review data for one client: attendance by week, notes on their
// exercise, load per exercise by week since the first week, and effort.
// Expectations are computed from the update's own sessions, never copied from output.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Review, programInput, seededWorkspace, trainingSlots, trainingUpdate } from "./fixtures.mjs";
import { mountStudio } from "./ui-fixture.mjs";

const empty = { firstWeekStart: null, weeks: [], attendance: [], exercises: [], sessionNotes: [], effort: [],
  effortCounts: { low: 0, mid: 0, high: 0, rated: 0 } };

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
      // Lifts the app logs with per-side or assistance metrics are compared in their own test below.
      if (!slot.metricDefinitions.some((metric) => metric.semantic === "loadKg")) continue;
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

  test("effort counts the working sets by reps left as logged: 0 or 1, 2 or 3, 4 or more; unrated, warm-up and ramp sets are left out", () => {
    const update = trainingUpdate({ weeks: 2, mutateLog: (log) => log.map((row, index) => {
      if (index === 0) return { ...row, warmup: true, rir: 0 };
      if (index === 1) return { ...row, origin: "ramp", rir: 0 };
      if (index === 2) return { ...row, rir: null };
      const rir = [0, 1, 2, 3, 4, 5][index % 6];
      return { ...row, rir };
    }) }).value;
    const review = Review.reviewClient([update]);
    const rated = update.sessions.flatMap((session) => session.sets).filter((set) => !set.warmup && !set.ramp && set.rir !== null);
    assert.ok(rated.length > 20);
    assert.deepEqual(review.effortCounts, {
      low: rated.filter((set) => set.rir <= 1).length,
      mid: rated.filter((set) => set.rir >= 2 && set.rir <= 3).length,
      high: rated.filter((set) => set.rir >= 4).length,
      rated: rated.length,
    });
    assert.equal(review.effortCounts.rated, review.effort.reduce((sum, week) => sum + week.sets, 0), "the same sets the weekly effort counts");
  });

  test("a set's figures are read from its metrics: per-side reps and load, assistance, and partial reps", () => {
    const program = programInput();
    const update = trainingUpdate({ program, weeks: 1, mutateLog: (log) => log.map((row, index) => (index === 0 ? { ...row, partialReps: 2 } : row)) }).value;
    const slots = trainingSlots(program.definition);
    const kinds = (slot) => slot.metricDefinitions.map((metric) => metric.semantic).join("+");
    const perSide = slots.find((slot) => kinds(slot) === "repsPerSide+loadPerSideKg");
    const assisted = slots.find((slot) => kinds(slot) === "reps+assistanceKg");
    const sets = update.sessions.flatMap((session) => session.sets);
    const sideSet = sets.find((set) => set.exerciseId === perSide.id);
    const value = (set, semantic) => set.metricValues.find((entry) => entry.metricId === perSide.metricDefinitions.concat(assisted.metricDefinitions).find((metric) => metric.semantic === semantic).id).value;
    assert.equal(sideSet.load, null, "the app leaves a per-side set's plain load empty");
    assert.deepEqual(Review.setFigures(sideSet), {
      load: value(sideSet, "loadPerSideKg"), loadKind: "loadPerSideKg", reps: value(sideSet, "repsPerSide"), repsKind: "repsPerSide", partialReps: 0,
      records: [{ semantic: "repsPerSide", value: value(sideSet, "repsPerSide"), unit: "reps" }, { semantic: "loadPerSideKg", value: value(sideSet, "loadPerSideKg"), unit: "kg" }],
    });
    const dip = sets.find((set) => set.exerciseId === assisted.id);
    assert.equal(Review.setFigures(dip).loadKind, "assistanceKg");
    assert.equal(Review.setFigures(dip).load, value(dip, "assistanceKg"));
    assert.equal(Review.setFigures(update.sessions[0].sets[0]).partialReps, 2);
    const plain = { exerciseId: "x", name: "x", set: 1, load: 60, reps: 8, rir: 2 };
    assert.deepEqual(Review.setFigures(plain), { load: 60, loadKind: "loadKg", reps: 8, repsKind: "reps", partialReps: 0, records: [] }, "a set without metrics keeps its load and reps");
  });

  test("loads compare like with like: per-side lifts by their heaviest side, assisted lifts by their least assistance", () => {
    const program = programInput();
    const update = trainingUpdate({ program, weeks: 3 }).value;
    const review = Review.reviewClient([update]);
    const kinds = (slot) => slot.metricDefinitions.map((metric) => metric.semantic).join("+");
    for (const [kind, semantic, pick] of [["repsPerSide+loadPerSideKg", "loadPerSideKg", Math.max], ["reps+assistanceKg", "assistanceKg", Math.min]]) {
      const slot = trainingSlots(program.definition).find((entry) => kinds(entry) === kind);
      const metricId = slot.metricDefinitions.find((metric) => metric.semantic === semantic).id;
      const exercise = review.exercises.find((entry) => entry.slotId === slot.id);
      assert.equal(exercise.loadKind, semantic, kind);
      exercise.loadByWeek.forEach((cell, index) => {
        const values = update.sessions.filter((session) => review.attendance[index].sessions.some((entry) => entry.id === session.id))
          .flatMap((session) => session.sets).filter((set) => set.exerciseId === slot.id && !set.warmup && !set.ramp)
          .map((set) => set.metricValues.find((entry) => entry.metricId === metricId).value);
        assert.equal(cell.topLoad, values.length ? pick(...values) : null, `${kind} week ${index + 1}`);
      });
    }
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
    const programmed = review.exercises.find((entry) => entry.slotId === slot.id && entry.libraryId === slot.exerciseId);
    assert.equal(programmed.firstWeek, 2, "the slot's own history starts when it was actually performed");
    const swapped = review.exercises.find((entry) => entry.name === "Supino com halteres");
    assert.ok(swapped);
    assert.equal(swapped.slotId, slot.id);
    assert.deepEqual(swapped.notes.map((note) => note.text), ["Barra ocupada"]);
    assert.deepEqual(swapped.loadByWeek.map((cell) => cell.sets > 0), [true, false]);
  });

  test("workout substitutions keep separate load series and Adjust notes for each encoded slot", () => {
    const program = programInput();
    const [first, second, substitute] = trainingSlots(program.definition);
    const logSubstitution = (slot, load, note) => (log) => {
      const row = log.find((entry) => entry.exerciseId === slot.id);
      return [{ ...row, exerciseId: `${slot.id}#${substitute.exerciseId}`, performedName: "Substitute lift",
        performedLibraryId: substitute.exerciseId, load, metricValues: [], exNote: note }];
    };
    const updates = [
      trainingUpdate({ program, weeks: 1, mutateLog: logSubstitution(first, 40, "First slot note") }).value,
      trainingUpdate({ program, weeks: 1, start: "2026-09-14T18:00:00.000Z", sessionPrefix: "next",
        mutateLog: logSubstitution(second, 80, "Second slot note") }).value,
    ];
    assert.deepEqual(updates.map((update) => update.sessions[0].sets[0].exerciseId),
      [`${first.id}#${substitute.exerciseId}`, `${second.id}#${substitute.exerciseId}`]);
    const review = Review.reviewClient(updates);
    assert.deepEqual(review.exercises.map(({ slotId, loadByWeek, loadChange }) =>
      [slotId, loadByWeek.map((week) => week.topLoad), loadChange]), [[first.id, [40, null], null], [second.id, [80], null]]);
    assert.deepEqual([...Review.latestNoteBySlot(review)].map(([slotId, note]) => [slotId, note.text]),
      [[first.id, "First slot note"], [second.id, "Second slot note"]]);
  });
});

test("only real calendar days can be placed on the review calendar", () => {
  assert.equal(Review.dayNumber("2024-02-29") + 1, Review.dayNumber("2024-03-01"));
  for (const date of ["2026-02-29", "2026-02-30", "not-a-date", "2026-09-07T12:00:00Z"]) {
    assert.equal(Review.dayNumber(date), null, date);
  }
});

test("a swap and a different load kind keep independent series while notes still pair by slot", () => {
  const first = trainingUpdate({ weeks: 1 }).value;
  const slot = trainingSlots(first.program.definition)[0];
  const session = first.sessions.find((entry) => entry.sets.some((set) => set.exerciseId === slot.id));
  const row = { exerciseId: slot.id, set: 1, reps: 8, rir: 2 };
  session.sets = [{ ...row, libraryId: slot.exerciseId, name: "Cable row", load: 40, note: "Narrow grip" }];
  first.sessions = [session];

  const second = structuredClone(first);
  const swapped = trainingSlots(second.program.definition)[0];
  swapped.exerciseId = "machine-row";
  second.sessions = [{ ...session, id: "second", date: "2026-09-14", completedAt: "2026-09-14T20:00:00Z", sets: [
    { ...row, libraryId: swapped.exerciseId, name: "Machine row", load: 65, note: "Seat at three" },
    { ...row, set: 2, libraryId: swapped.exerciseId, name: "Machine row", load: 68, note: "Seat at three",
      metricValues: [{ metricId: trainingSlots(first.program.definition).flatMap((entry) => entry.metricDefinitions)
        .find((metric) => metric.semantic === "loadPerSideKg").id, value: 25 }] },
  ] }];
  const review = Review.reviewClient([first, second]);
  assert.deepEqual(review.exercises.map((exercise) => [exercise.name, exercise.loadKind,
    exercise.loadByWeek.map((week) => week.topLoad), exercise.loadChange]), [
    ["Cable row", "loadKg", [40, null], null],
    ["Machine row", "loadKg", [65], null],
    ["Machine row", "loadPerSideKg", [25], null],
  ]);
  assert.deepEqual(Review.latestNoteBySlot(review).get(slot.id), {
    week: 2, date: "2026-09-14", sessionId: "second", text: "Seat at three",
  });
  assert.deepEqual(review.exercises.flatMap((exercise) => exercise.notes.map((note) => [exercise.slotId, note.text])),
    [[slot.id, "Narrow grip"], [slot.id, "Seat at three"]]);
});

test("Review replaces its loading screen with the unreadable-record page after a rejected read", async () => {
  const { workspace, clients: [id] } = seededWorkspace();
  workspace.updates.fixture = { id: "fixture", rev: 1, clientId: id, sessionIds: ["one"], receivedAt: "2026-09-07T20:00:00Z" };
  const ui = mountStudio({ workspace, reviewClient: async () => { throw new Error("read failed"); } });
  await ui.click("open-client", { id });
  await new Promise(setImmediate);
  assert.equal(ui.screen, "refused:invalid-stored-data");
  assert.match(ui.html, /data-act="reload"/u);
});
