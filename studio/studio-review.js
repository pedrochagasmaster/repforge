/* Trainer site review data (Plan 086 slice 6). Pure functions over the training
 * updates one client sent; no UI, no storage, no I/O, and nothing is logged.
 *
 * reviewClient(documents) answers what the review screen must show:
 *   attendance  sessions done against training days planned, week by week
 *   exercises   per exercise: the load by week since the first week, and the
 *               client's notes on that exercise
 *   sessionNotes  notes the client wrote on a whole session
 *   effort      reps in reserve by week
 *   effortCounts  working sets by reps left as logged: 0 or 1, 2 or 3, 4 or more
 *
 * Weeks are Monday-based calendar weeks counted from the week of the first
 * session the trainer holds (week 1), so a missed week shows as an empty week
 * instead of disappearing.
 */
(function trainerSiteReview(root) {
  "use strict";

  const DAY_MS = 86_400_000;
  const Metrics = typeof module !== "undefined" && module.exports ? require("../exercise-metrics.js") : root.RepForgeExerciseMetrics;
  // What a metric id means (exercise-metrics.js: the ids are the catalogue's, the same for every exercise).
  const SEMANTIC = new Map((Metrics?.DEFINITIONS || []).map((definition) => [definition.id, definition.semantic]));
  const LOAD_KINDS = ["loadKg", "loadPerSideKg", "persistentLoadPerSideKg", "assistanceKg"];
  const REP_KINDS = ["reps", "repsPerSide"];

  /**
   * A logged set's figures as the app recorded them. A set the app logged with metrics (per-side reps and load,
   * assistance, time) carries them in `metricValues` and leaves its plain `load` and `reps` empty; a set without
   * metrics has only `load` and `reps`.
   *   load, loadKind   the load figure and what it is (loadKg, loadPerSideKg, persistentLoadPerSideKg, assistanceKg)
   *   reps, repsKind   the reps figure and what it is (reps, repsPerSide)
   *   partialReps      partial reps after the last full rep
   *   records          every metric in the order logged: { semantic, value, unit }
   */
  function setFigures(set) {
    const records = (Array.isArray(set?.metricValues) ? set.metricValues : [])
      .map((entry) => ({ semantic: SEMANTIC.get(entry.metricId) ?? null, value: entry.value, unit: entry.unit ?? null }))
      .filter((entry) => entry.semantic && typeof entry.value === "number" && Number.isFinite(entry.value));
    const pick = (kinds) => records.find((entry) => kinds.includes(entry.semantic)) || null;
    const loadRecord = pick(LOAD_KINDS), repsRecord = pick(REP_KINDS);
    const load = loadRecord ? loadRecord.value : (typeof set?.load === "number" ? set.load : null);
    const reps = repsRecord ? repsRecord.value : (typeof set?.reps === "number" ? set.reps : null);
    return {
      load, loadKind: loadRecord ? loadRecord.semantic : load === null ? null : "loadKg",
      reps, repsKind: repsRecord ? repsRecord.semantic : reps === null ? null : "reps",
      partialReps: Number.isSafeInteger(set?.partialReps) && set.partialReps > 0 ? set.partialReps : 0,
      records,
    };
  }
  /** Which of two loads is the better set: the heavier, except that less assistance is the better assisted set. */
  const better = (kind, value, than) => (kind === "assistanceKg" ? value < than : value > than);

  function dayNumber(date) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(date)) return null;
    const time = Date.parse(date);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time / DAY_MS : null;
  }

  /** The Monday that starts the week of `day` (days since the epoch; 1970-01-01 was a Thursday). */
  function weekStart(day) {
    return day - (((day + 3) % 7 + 7) % 7);
  }

  function isoDate(day) {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
  }

  function trainingDays(definition) {
    return (Array.isArray(definition?.days) ? definition.days : []).filter((day) => day.kind === "training");
  }

  /**
   * Every session once, oldest first, each with the program it was logged
   * under. A session that arrives in two updates (a link opened twice, or
   * overlapping sends) is taken from the update listed last; reviewUpdates
   * lists them in the order they were received.
   */
  function sessionsOf(documents) {
    const byId = new Map();
    for (const document of documents) {
      for (const session of document.sessions) byId.set(session.id, { session, program: document.program });
    }
    return [...byId.values()]
      .filter((entry) => dayNumber(entry.session.date) !== null)
      .sort((left, right) => left.session.completedAt.localeCompare(right.session.completedAt) || left.session.id.localeCompare(right.session.id));
  }

  /**
   * A logged set can identify its slot directly or through a composite row id.
   * Keep the slot and the performed movement independent so notes follow the
   * slot and loads follow the movement performed there.
   */
  function exerciseResolver(program) {
    const slots = new Map();
    const byDayAndMovement = new Map();
    const byMovement = new Map();
    for (const day of trainingDays(program.definition)) {
      for (const slot of day.slots || []) {
        slots.set(slot.id, slot);
        byDayAndMovement.set(day.name + "\u0000" + slot.exerciseId, slot);
        byMovement.set(slot.exerciseId, byMovement.has(slot.exerciseId) ? null : slot);
      }
    }
    return (set, session) => {
      const performed = set.performedName && set.performedName !== set.name ? set.performedName : null;
      const separator = set.exerciseId.lastIndexOf("#");
      const compositeSlot = separator > 0 && slots.get(set.exerciseId.slice(0, separator));
      const programmed = slots.get(set.exerciseId) || compositeSlot;
      let slotId = programmed?.id ?? null;
      if (!slotId && !performed && set.libraryId) {
        slotId = (byDayAndMovement.get(session.day + "\u0000" + set.libraryId) || byMovement.get(set.libraryId))?.id ?? null;
      }
      const name = performed || set.name;
      const replacement = compositeSlot && programmed === compositeSlot ? set.exerciseId.slice(separator + 1) : "";
      const movementRef = replacement !== session.id ? replacement : "";
      const reportedLibrary = (performed || movementRef) && set.libraryId === programmed?.exerciseId ? null : set.libraryId;
      const libraryId = reportedLibrary ?? (performed || movementRef ? null : programmed?.exerciseId ?? null);
      const movement = libraryId ? ["library", libraryId]
        : movementRef ? ["reference", movementRef] : ["name", name.trim().toLowerCase()];
      return { slotId, movement, libraryId, name };
    };
  }

  function isWorkingSet(set) {
    return set.warmup !== true && set.ramp !== true;
  }

  function round(value, places = 2) {
    const factor = 10 ** places;
    return Math.round(value * factor) / factor;
  }

  /**
   * Derived review data for one client from the update documents the trainer
   * holds for them (validated values, in any order).
   */
  function reviewClient(documents) {
    const entries = sessionsOf(Array.isArray(documents) ? documents : []);
    if (!entries.length) {
      return { firstWeekStart: null, weeks: [], attendance: [], exercises: [], sessionNotes: [], effort: [],
        effortCounts: { low: 0, mid: 0, high: 0, rated: 0 } };
    }
    const dates = entries.map((entry) => dayNumber(entry.session.date));
    const first = weekStart(dates.reduce((earliest, day) => Math.min(earliest, day)));
    const last = weekStart(dates.reduce((latest, day) => Math.max(latest, day)));
    const weekCount = (last - first) / 7 + 1;
    const weekOf = (session) => (weekStart(dayNumber(session.date)) - first) / 7 + 1;

    const attendance = Array.from({ length: weekCount }, (_, index) => ({
      week: index + 1, start: isoDate(first + index * 7), planned: null, done: 0, sessions: [],
    }));
    const effortSums = Array.from({ length: weekCount }, () => ({ total: 0, sets: 0, hardSets: 0, unrated: 0 }));
    const exercises = new Map();
    const sessionNotes = [];
    const effortCounts = { low: 0, mid: 0, high: 0, rated: 0 };
    let planned = trainingDays(entries[0].program.definition).length;

    for (const { session, program } of entries) {
      const week = weekOf(session);
      const row = attendance[week - 1];
      planned = trainingDays(program.definition).length;
      row.planned = planned;
      row.done += 1;
      row.sessions.push({ id: session.id, date: session.date, day: session.day });
      if (session.notes && session.notes.trim()) sessionNotes.push({ week, date: session.date, sessionId: session.id, day: session.day, text: session.notes.trim() });

      const resolve = exerciseResolver(program);
      const notedHere = new Set();
      for (const set of session.sets) {
        const identity = resolve(set, session);
        const working = isWorkingSet(set);
        if (!working && !set.note) continue;
        const figures = setFigures(set);
        const key = JSON.stringify([identity.slotId, identity.movement, figures.loadKind]);
        if (!exercises.has(key)) {
          exercises.set(key, { ...identity, key, firstWeek: week, weeks: new Map(), notes: [], loadKind: figures.loadKind });
        }
        const exercise = exercises.get(key);
        exercise.name = identity.name;
        exercise.firstWeek = Math.min(exercise.firstWeek, week);
        // The app stores an exercise note on every row; keep it once even if the rows use different load kinds.
        const noteKey = JSON.stringify([identity.slotId, identity.movement, set.note]);
        if (set.note && !notedHere.has(noteKey)) {
          notedHere.add(noteKey);
          exercise.notes.push({ week, date: session.date, sessionId: session.id, text: set.note });
        }
        if (!working) continue;
        if (!exercise.weeks.has(week)) exercise.weeks.set(week, { week, sets: 0, topLoad: null, repsAtTopLoad: null, bestReps: null, rirTotal: 0, rirSets: 0 });
        const cell = exercise.weeks.get(week);
        cell.sets += 1;
        if (figures.reps !== null && (cell.bestReps === null || figures.reps > cell.bestReps)) cell.bestReps = figures.reps;
        if (figures.load !== null && (cell.topLoad === null || better(figures.loadKind, figures.load, cell.topLoad)
          || (figures.load === cell.topLoad && figures.reps !== null && (cell.repsAtTopLoad === null || figures.reps > cell.repsAtTopLoad)))) {
          cell.topLoad = figures.load;
          cell.repsAtTopLoad = figures.reps;
        }
        const effort = effortSums[week - 1];
        if (set.rir === null) effort.unrated += 1;
        else {
          cell.rirTotal += set.rir;
          cell.rirSets += 1;
          effort.total += set.rir;
          effort.sets += 1;
          if (set.rir <= 1) effort.hardSets += 1;
          effortCounts.rated += 1;
          if (set.rir < 2) effortCounts.low += 1;
          else if (set.rir < 4) effortCounts.mid += 1;
          else effortCounts.high += 1;
        }
      }
    }

    // A week with no session keeps the plan of the week before it, so a missed week reads 0 of n.
    let carried = trainingDays(entries[0].program.definition).length;
    for (const row of attendance) {
      if (row.planned === null) row.planned = carried;
      carried = row.planned;
    }

    const exerciseList = [...exercises.values()].map((exercise) => {
      const loadByWeek = [];
      for (let week = exercise.firstWeek; week <= weekCount; week += 1) {
        const cell = exercise.weeks.get(week);
        loadByWeek.push(cell
          ? { week, sets: cell.sets, topLoad: cell.topLoad, repsAtTopLoad: cell.repsAtTopLoad, bestReps: cell.bestReps,
            meanRir: cell.rirSets ? round(cell.rirTotal / cell.rirSets) : null }
          : { week, sets: 0, topLoad: null, repsAtTopLoad: null, bestReps: null, meanRir: null });
      }
      const loaded = loadByWeek.filter((cell) => cell.topLoad !== null);
      return {
        key: exercise.key, slotId: exercise.slotId, libraryId: exercise.libraryId, name: exercise.name,
        firstWeek: exercise.firstWeek,
        loadKind: exercise.loadKind,
        loadByWeek,
        loadChange: loaded.length >= 2 ? round(loaded.at(-1).topLoad - loaded[0].topLoad) : null,
        notes: exercise.notes,
      };
    });

    return {
      firstWeekStart: isoDate(first),
      weeks: attendance.map((row) => ({ week: row.week, start: row.start })),
      attendance,
      exercises: exerciseList,
      sessionNotes,
      effort: effortSums.map((sum, index) => ({
        week: index + 1,
        meanRir: sum.sets ? round(sum.total / sum.sets) : null,
        sets: sum.sets,
        hardSets: sum.hardSets,
        unratedSets: sum.unrated,
      })),
      effortCounts,
    };
  }

  /**
   * The review for one client from their stored updates: [{ receivedAt, document }].
   * When the same session arrives more than once with different content (the
   * client corrected it in History and sent again), the copy the trainer
   * received most recently is the one used. The order sessions are shown in
   * does not change: it is always the order they were trained.
   */
  function reviewUpdates(updates) {
    const byReceipt = [...(Array.isArray(updates) ? updates : [])]
      .sort((left, right) => String(left.receivedAt).localeCompare(String(right.receivedAt)));
    return reviewClient(byReceipt.map((update) => update.document));
  }

  /** Editor notes follow the slot even when its movement or load kind changes. */
  function latestNoteBySlot(review) {
    const notes = new Map();
    for (const { slotId, notes: seriesNotes } of review.exercises) {
      if (!slotId) continue;
      for (const note of seriesNotes) {
        const latest = notes.get(slotId);
        if (!latest || note.date > latest.date || (note.date === latest.date && note.sessionId > latest.sessionId)) {
          notes.set(slotId, note);
        }
      }
    }
    return notes;
  }

  const api = Object.freeze({ reviewClient, reviewUpdates, latestNoteBySlot, sessionsOf, setFigures, weekStart, dayNumber });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TauriferStudioReview = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
