#!/usr/bin/env node
/**
 * History frequency, week grouping, and rendering and commit behavior that
 * can be checked with a supplied view and storage boundary.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { loadRootScripts } from "./lib/load-root.mjs";

const require = createRequire(import.meta.url);
require("../history-ui.js");
const { frequency, weekGroups } = globalThis.RepForgeHistoryUi;
assert.equal(typeof frequency, "function", "RepForgeHistoryUi exposes the frequency helper");
assert.equal(typeof weekGroups, "function", "RepForgeHistoryUi exposes the week grouping helper");

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };
const s = (id, date) => ({ session: id, date });

// Block of 6 weeks from Monday 2026-08-10; "today" is Monday 2026-08-31, week 4.
const block = { started: "2026-08-10", weeks: 6, planned: 3, today: "2026-08-31" };
const log = [
  s("a", "2026-08-10"), s("b", "2026-08-12"), s("c", "2026-08-14"), // week 1: Mon, Wed, Fri
  s("d", "2026-08-17"), s("e", "2026-08-19"), s("f", "2026-08-21"), // week 2
  s("g", "2026-08-24"), s("h", "2026-08-26"), // week 3
  s("i", "2026-08-31"), // week 4
];

check("no block means no counts", () => {
  assert.equal(frequency({ sessions: log, started: null, weeks: 6, planned: 3, today: "2026-08-31" }), null);
  assert.equal(frequency({ sessions: log, started: "2026-08-10", weeks: 0, planned: 3, today: "2026-08-31" }), null);
  assert.equal(frequency({ sessions: log, started: "2026-08-10", weeks: 6, planned: 0, today: "2026-08-31" }), null);
  assert.equal(frequency({ sessions: log, started: "not a date", weeks: 6, planned: 3, today: "2026-08-31" }), null);
  assert.equal(frequency(), null);
});

check("sessions per week, with weeks not yet reached marked", () => {
  const f = frequency({ sessions: log, ...block });
  assert.deepEqual(f.weeks.map((w) => w.count), [3, 3, 2, 1, 0, 0]);
  assert.deepEqual(f.weeks.map((w) => w.reached), [true, true, true, true, false, false]);
  assert.deepEqual(f.weeks.map((w) => w.current), [false, false, false, true, false, false]);
  assert.equal(f.now, 4);
  assert.equal(f.total, 6);
});

check("sessions by weekday, Monday first", () => {
  const f = frequency({ sessions: log, ...block });
  // Mon 10, 17, 24, 31 = 4; Wed 12, 19, 26 = 3; Fri 14, 21 = 2.
  assert.deepEqual(f.weekdays.map((d) => d.count), [4, 0, 3, 0, 2, 0, 0]);
  assert.deepEqual(f.weekdays.map((d) => d.index), [0, 1, 2, 3, 4, 5, 6]);
});

check("the total and the planned total match the label", () => {
  const f = frequency({ sessions: log, ...block });
  assert.equal(f.done, 9);
  assert.equal(f.plannedTotal, 18);
  assert.equal(f.planned, 3);
});

check("bars are scaled so a heavy week stays inside the plot", () => {
  const f = frequency({ sessions: log, ...block });
  assert.equal(f.weekScale, 3, "the plan line is the top when no week passes it");
  assert.equal(f.weekdayScale, 4, "one bar per week at most, unless a weekday has more");
  const heavy = frequency({ sessions: [...log, s("x", "2026-08-11"), s("y", "2026-08-13"), s("z", "2026-08-15")], ...block });
  assert.equal(heavy.weeks[0].count, 6);
  assert.equal(heavy.weekScale, 6);
});

check("a session counts once, whatever the rows say", () => {
  const f = frequency({ sessions: [...log, s("a", "2026-08-10")], ...block });
  assert.equal(f.done, 9);
});

check("sessions outside the reached weeks are not counted", () => {
  const f = frequency({ sessions: [...log, s("early", "2026-08-09"), s("future", "2026-09-07"), s("after", "2026-09-30")], ...block });
  assert.equal(f.done, 9);
  assert.deepEqual(f.weeks.map((w) => w.count), [3, 3, 2, 1, 0, 0]);
});

check("no intensity, streak or missed-day field exists", () => {
  const f = frequency({ sessions: log, ...block });
  assert.deepEqual(Object.keys(f).sort(), ["done", "now", "planned", "plannedTotal", "total", "weekScale", "weekdayScale", "weekdays", "weeks"]);
  assert.deepEqual(Object.keys(f.weeks[0]).sort(), ["count", "current", "reached", "week"]);
  assert.deepEqual(Object.keys(f.weekdays[0]).sort(), ["count", "index"]);
});

check("a block past its length stays on its last week", () => {
  const f = frequency({ sessions: log, ...block, today: "2026-10-30" });
  assert.equal(f.now, 6);
  assert.equal(f.weeks.every((w) => w.reached), true);
  assert.deepEqual(f.weeks.map((w) => w.current), [false, false, false, false, false, true]);
});

check("a block that starts later reads as week 1", () => {
  const f = frequency({ sessions: [], ...block, today: "2026-08-01" });
  assert.equal(f.now, 1);
  assert.equal(f.done, 0);
});

check("a daylight-saving change does not move a session across a week", () => {
  // 2026-03-29 is a DST Sunday in Europe; UTC day arithmetic ignores it.
  const f = frequency({ sessions: [s("sun", "2026-03-29"), s("mon", "2026-03-30")], started: "2026-03-23", weeks: 4, planned: 3, today: "2026-03-30" });
  assert.deepEqual(f.weeks.map((w) => w.count), [1, 1, 0, 0]);
  assert.deepEqual(f.weekdays.map((d) => d.count), [1, 0, 0, 0, 0, 0, 1]);
});

// ---- week grouping ----
const newestFirst = (rows) => [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
const current = { key: "current", kind: "current", name: "Now", start: "2026-08-10", end: null, planned: 3 };

check("sessions group under numbered block weeks, newest first", () => {
  const groups = weekGroups({ sessions: newestFirst(log), blocks: [current] });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].kind, "current");
  assert.deepEqual(groups[0].weeks.map((w) => [w.week, w.done, w.planned, w.sessions.length]), [[4, 1, 3, 1], [3, 2, 3, 2], [2, 3, 3, 3], [1, 3, 3, 3]]);
  assert.deepEqual(groups[0].weeks[1].sessions.map((x) => x.session), ["h", "g"]);
});

check("a search narrows the rows but not the week tally", () => {
  const all = newestFirst(log);
  const shown = all.filter((x) => x.session === "e");
  const groups = weekGroups({ sessions: all, shown, blocks: [current] });
  assert.equal(groups[0].weeks.length, 1);
  assert.equal(groups[0].weeks[0].week, 2);
  assert.equal(groups[0].weeks[0].done, 3);
  assert.equal(groups[0].weeks[0].sessions.length, 1);
});

check("earlier blocks sit under their own name", () => {
  const archived = { key: "archive:0", kind: "archived", name: "Spring", start: "2026-06-01", end: "2026-07-12", planned: 4 };
  const rows = newestFirst([...log, s("p1", "2026-06-01"), s("p2", "2026-06-09"), s("p3", "2026-06-12")]);
  const groups = weekGroups({ sessions: rows, blocks: [current, archived] });
  assert.deepEqual(groups.map((g) => [g.kind, g.name]), [["current", "Now"], ["archived", "Spring"]]);
  assert.deepEqual(groups[1].weeks.map((w) => [w.week, w.done, w.planned]), [[2, 2, 4], [1, 1, 4]]);
});

check("sessions outside every block fall into calendar weeks, Monday first", () => {
  const rows = newestFirst([...log, s("o1", "2026-07-26"), s("o2", "2026-07-20"), s("o3", "2026-07-19")]);
  const groups = weekGroups({ sessions: rows, blocks: [current] });
  const open = groups.find((g) => g.kind === "open");
  assert.ok(open, "an open group exists");
  assert.deepEqual(open.weeks.map((w) => [w.week, w.monday, w.done, w.sessions.length]),
    [[null, "2026-07-20", 2, 2], [null, "2026-07-13", 1, 1]]);
});

check("a block with no planned days is not a block", () => {
  const groups = weekGroups({ sessions: newestFirst(log), blocks: [{ ...current, planned: 0 }] });
  assert.equal(groups.every((g) => g.kind === "open"), true);
  assert.equal(groups[0].weeks[0].week, null);
});

check("an empty log has no groups", () => {
  assert.deepEqual(weekGroups({ sessions: [], blocks: [current] }), []);
  assert.deepEqual(weekGroups(), []);
});

{
  const { RepForgeHistoryUi } = loadRootScripts(["history-ui.js"], {
    globals: { document: {}, CSS: { escape: String }, canonicalize: value => value, muscleLabel: String, fmtLoadPlain: String },
  });
  const noop = () => {};
  const classList = { add: noop, remove: noop, toggle: noop };
  const details = { open: false, classList };
  const table = { closest: () => details };
  const selection = { classList }, sessions = {};
  const makeButton = () => {
    const attrs = new Map();
    return {
      addEventListener: noop,
      setAttribute: (name, value) => attrs.set(name, value),
      removeAttribute: name => attrs.delete(name),
      getAttribute: name => attrs.get(name),
    };
  };
  const remove = makeButton(), save = makeButton(), confirm = makeButton(), add = makeButton();
  const kept = { dataset: { edidx: "0" }, querySelector: () => null };
  const removed = {
    dataset: { edidx: "1" }, classList: { add: noop, contains: () => false },
    querySelector: () => null, querySelectorAll: () => [],
  };
  const editRows = [kept, removed];
  const card = {
    addEventListener: noop,
    querySelector: selector => selector === "[data-edsave]" ? save : { value: "2026-08-11" },
    querySelectorAll: () => editRows,
  };
  const extraButton = { ...makeButton(), classList, querySelector: () => null };
  const extra = {
    dataset: { edidx: "2" }, classList: { ...classList, contains: () => false },
    querySelector: selector => selector === "[data-edrm]" ? extraButton : null,
    querySelectorAll: () => [],
  };
  extraButton.closest = selector => selector === ".session--edit" ? card : extra;
  add.dataset = { edAddSet: "0" };
  add.insertAdjacentHTML = (position, html) => {
    assert.equal(position, "beforebegin");
    assert.match(html, /data-edidx="2"/);
    editRows.push(extra);
  };
  remove.closest = selector => selector === ".session--edit" ? card : removed;
  remove.querySelector = () => null;
  remove.classList = classList;
  const nodes = new Map([
    ["#historyTable", table], ["#historySelection", selection], ["#sessions", sessions],
    [".session--edit", card], ['.session--edit[data-editing="saved"]', card],
    ["[data-edsave]", save], ["[data-history-delete-confirm]", confirm], ['.edrow[data-edidx="2"]', extra],
  ]);
  const row = { session: "saved", date: "2026-08-10", day: "Day 1", name: "Squat", load: 100, reps: 5, rir: 2, set: 1, setIndex: 0 };
  const state = { program: [], log: [row, { ...row, set: 2, setIndex: 1, load: 105 }] };
  const proposals = [];
  let finishCommit, preflight;
  const history = RepForgeHistoryUi.create({
    $: selector => nodes.get(selector),
    $$: selector => selector === "[data-edrm]" ? [remove] : selector === "[data-edsave]" ? [save]
      : selector === "[data-ed-add-set]" ? [add] : [],
    t: String, esc: String, cloneSnapshot: structuredClone, currentMovementNames: () => new Map(),
    mergeLogChronology: session => session, compareLogChronology: () => 0, isWork: () => true,
    liftKey: item => item.name, detectPRs: () => [], displayName: item => item.name,
    currentNameForRow: noop, dayLabel: String, canTakeFocus: () => false,
    parseCalendarDate: value => ({ value }), formatLongDate: String, fmtLoad: String, fmt: String,
    unitLabel: () => "kg", performedRepsHtml: String, performedRepsMarked: String,
    partialMarkup: String, partialCount: () => 0, validHistoryPartials: () => false,
    uid: () => String(proposals.length), getState: () => state, readRevision: () => 0, renderApp: noop, toast: noop,
    commitProposedState: (proposal, options) => {
      proposals.push(proposal);
      preflight = options.preflight;
      return new Promise(resolve => { finishCommit = resolve; });
    },
  });

  history.render();
  const initialTable = table.innerHTML;
  assert.match(initialTable, /Squat/, "closed details still expose the set rows");
  let rewrites = 0;
  Object.defineProperty(table, "innerHTML", {
    configurable: true, set: () => { rewrites++; }, get: () => initialTable,
  });
  history.setQuery("squ");
  history.setQuery("squat");
  assert.equal(rewrites, 0, "typing leaves an unchanged closed table alone");
  history.renderWithSource([row]);
  assert.equal(rewrites, 1, "changed rows are still rendered while the details are closed");

  history.startReading("saved");
  history.startEditing();
  remove.onclick({ stopPropagation: noop });
  const failed = { ok: false, committed: false, settled: true };
  const saving = history.saveSessionEdit("saved");
  await Promise.resolve();
  const duplicateSave = history.saveSessionEdit("saved");
  assert.equal(proposals.length, 1, "two Save taps submit only once");
  assert.equal(save.disabled, true);
  assert.equal(save.getAttribute("aria-busy"), "true");
  assert.equal(history.selection().removedRowIndices.join(","), "1");
  finishCommit(failed);
  await Promise.all([saving, duplicateSave]);
  assert.equal(save.disabled, false);
  assert.equal(save.getAttribute("aria-busy"), undefined);
  assert.equal(history.selection().removedRowIndices.join(","), "1", "a failed Save retains removals");
  assert.deepEqual(history.selection().workingCopy.map(item => item.set), [1], "Retry keeps the exact proposal");

  history.startReading("saved");
  await history.beginDelete("saved");
  const deleting = history.deleteSession("saved", history.selection());
  const duplicateDelete = history.deleteSession("saved", history.selection());
  assert.equal(proposals.length, 2, "two Delete taps submit only once");
  assert.equal(confirm.disabled, true);
  assert.equal(confirm.getAttribute("aria-busy"), "true");
  finishCommit(failed);
  await Promise.all([deleting, duplicateDelete]);
  assert.equal(confirm.disabled, false);
  assert.equal(confirm.getAttribute("aria-busy"), undefined);

  history.startReading("saved");
  history.startEditing();
  const originalFingerprint = history.selection().originalFingerprint;
  assert.match(sessions.innerHTML, /data-ed-add-set="0"[^>]*>\+ Add set<\/button>/);
  add.onclick({ stopPropagation: noop });
  assert.equal(history.selection().originalFingerprint, originalFingerprint);
  assert.equal(state.log.length, 2, "adding a row changes only the working copy");
  assert.deepEqual(history.selection().workingCopy[2], { ...state.log[1], set: 3, setIndex: 2 });
  const savingExtra = history.saveSessionEdit("saved");
  assert.deepEqual(proposals.at(-1).log, [...state.log, { ...state.log[1], set: 3, setIndex: 2 }]
    .map(item => ({ ...item, date: "2026-08-11" })), "save proposes the new row in the same session");
  const changed = { ...state, log: [{ ...state.log[0], reps: 6 }, state.log[1]] };
  assert.equal(preflight({ head: changed }).result.code, "history_stale",
    "adding a row still conflicts with a concurrent edit to the original session");
  finishCommit(failed);
  await savingExtra;

  editRows.pop();
  history.startReading("saved");
  history.startEditing();
  add.onclick({ stopPropagation: noop });
  extraButton.onclick({ stopPropagation: noop });
  const savingWithoutExtra = history.saveSessionEdit("saved");
  assert.deepEqual(proposals.at(-1).log.map(item => item.set), [1, 2], "removing the added row excludes it from the proposal");
  finishCommit(failed);
  await savingWithoutExtra;
  passed++;
  console.log("  ✓ search skips unchanged rows, pending writes reject double taps, and added sets can be saved or removed");
}

console.log(`\nhistory-frequency: ${passed} passed, 0 failed`);
