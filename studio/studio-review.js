/* Trainer site review data (Plan 086 slice 6). Pure functions over the training
 * updates one client sent; no UI, no storage, no I/O, and nothing is logged.
 *
 * reviewClient(documents) answers what the review screen must show:
 *   attendance  sessions done against training days planned, week by week
 *   exercises   per exercise: the load by week since the first week, and the
 *               client's notes on that exercise
 *   sessionNotes  notes the client wrote on a whole session
 *   effort      reps in reserve by week
 *
 * Weeks are Monday-based calendar weeks counted from the week of the first
 * session the trainer holds (week 1), so a missed week shows as an empty week
 * instead of disappearing.
 */
(function trainerSiteReview(root) {
  "use strict";

  const DAY_MS = 86_400_000;

  function dayNumber(date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(String(date));
    if (!match) return null;
    const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isFinite(time) ? Math.floor(time / DAY_MS) : null;
  }

  /** The Monday that starts the week of `day` (days since the epoch; 1970-01-01 was a Thursday). */
  function weekStart(day) {
    return day - ((day + 3) % 7);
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
   * Which exercise of the program a logged set is about. A programmed row
   * carries its slot id; a replacement or an ad hoc exercise does not, so the
   * resolver falls back to the day's slot for that movement, then to the
   * movement, then to the name the client saw.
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
      const programmed = slots.get(set.exerciseId);
      // A swap logged on a programmed slot is a different movement: keep it apart from the slot's own history.
      if (programmed && !performed && (!set.libraryId || set.libraryId === programmed.exerciseId)) {
        return { key: "slot:" + programmed.id, slotId: programmed.id, libraryId: programmed.exerciseId, name: set.name };
      }
      if (!performed && set.libraryId) {
        const slot = byDayAndMovement.get(session.day + "\u0000" + set.libraryId) || byMovement.get(set.libraryId);
        if (slot) return { key: "slot:" + slot.id, slotId: slot.id, libraryId: slot.exerciseId, name: set.name };
      }
      const name = performed || set.name;
      if (set.libraryId) return { key: "movement:" + set.libraryId, slotId: null, libraryId: set.libraryId, name };
      return { key: "name:" + name.trim().toLowerCase(), slotId: null, libraryId: null, name };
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
    if (!entries.length) return { firstWeekStart: null, weeks: [], attendance: [], exercises: [], sessionNotes: [], effort: [] };
    const first = weekStart(dayNumber(entries[0].session.date));
    const last = weekStart(Math.max(...entries.map((entry) => dayNumber(entry.session.date))));
    const weekCount = (last - first) / 7 + 1;
    const weekOf = (session) => (weekStart(dayNumber(session.date)) - first) / 7 + 1;

    const attendance = Array.from({ length: weekCount }, (_, index) => ({
      week: index + 1, start: isoDate(first + index * 7), planned: null, done: 0, sessions: [],
    }));
    const effortSums = Array.from({ length: weekCount }, () => ({ total: 0, sets: 0, hardSets: 0, unrated: 0 }));
    const exercises = new Map();
    const sessionNotes = [];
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
        if (!exercises.has(identity.key)) {
          exercises.set(identity.key, { ...identity, firstWeek: week, weeks: new Map(), notes: [] });
        }
        const exercise = exercises.get(identity.key);
        exercise.name = identity.name;
        // The app stores an exercise note on every row of that exercise; keep it once per session.
        if (set.note && !notedHere.has(identity.key + "\u0000" + set.note)) {
          notedHere.add(identity.key + "\u0000" + set.note);
          exercise.notes.push({ week, date: session.date, sessionId: session.id, text: set.note });
        }
        if (!isWorkingSet(set)) continue;
        if (!exercise.weeks.has(week)) exercise.weeks.set(week, { week, sets: 0, topLoad: null, repsAtTopLoad: null, bestReps: null, rirTotal: 0, rirSets: 0 });
        const cell = exercise.weeks.get(week);
        cell.sets += 1;
        if (set.reps !== null && (cell.bestReps === null || set.reps > cell.bestReps)) cell.bestReps = set.reps;
        if (set.load !== null && (cell.topLoad === null || set.load > cell.topLoad
          || (set.load === cell.topLoad && set.reps !== null && (cell.repsAtTopLoad === null || set.reps > cell.repsAtTopLoad)))) {
          cell.topLoad = set.load;
          cell.repsAtTopLoad = set.reps;
        }
        const effort = effortSums[week - 1];
        if (set.rir === null) effort.unrated += 1;
        else {
          cell.rirTotal += set.rir;
          cell.rirSets += 1;
          effort.total += set.rir;
          effort.sets += 1;
          if (set.rir <= 1) effort.hardSets += 1;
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

  const api = Object.freeze({ reviewClient, reviewUpdates, sessionsOf, weekStart, dayNumber });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TauriferStudioReview = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
