#!/usr/bin/env node
/**
 * Focused pure-Node regression tests for the five app.js audit findings:
 *   #3:  Focus load pads and wheel respect per-exercise loadStepKg (and preserve dumbbell ladder precedence)
 *   #4:  Block transitions derive started local calendar date from confirmedAt
 *   #7:  Restore (#importReplace), merge (#importMerge), and deleteTrainingLog require committed === true && settled === true
 *   #8:  CSV export neutralizes spreadsheet formula cells while preserving finite numbers
 *   #11: Installed editor harmless edits rebind active DraftV2 fingerprints; double day-renames resolve to final day name
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { loadAppRuntime } from "../tools/app-runtime-harness.mjs";

function makeElement(id = "") {
  const classes = new Set();
  const attrs = new Map();
  return {
    id,
    tagName: id === "#importChoice" || id === "#wheelSheet" ? "DIALOG" : "DIV",
    open: false,
    hidden: false,
    disabled: false,
    value: "",
    textContent: "",
    innerHTML: "",
    options: [],
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : Boolean(force);
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
      },
      contains: (name) => classes.has(name),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) ?? null,
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    addEventListener() {},
    removeEventListener() {},
    contains: () => false,
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: (sel) => sel === ".wheel__item"
      ? (String(attrs.get("__html") || "").match(/wheel__item/g) || []).map(() => makeElement("wheelItem"))
      : [],
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    getClientRects: () => [],
    scrollIntoView() {},
    append() {},
    appendChild() {},
    remove() {},
    click() {},
    focus() {},
    select() {},
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
}

function buildSeedSnapshot(rt, rows, metaOverrides = {}, log = []) {
  const dayNames = [...new Set(rows.map((r) => r.day))];
  const definition = rt.manualProgramDefinitionFromRows(rows, dayNames, []);
  assert.ok(definition, "manualProgramDefinitionFromRows should accept fixture rows");
  const programMeta = {
    id: "audit-program",
    blockId: "block-audit-1",
    name: "Audit Fix Block",
    started: "2026-10-01",
    created: "2026-10-01T00:00:00.000Z",
    updated: "2026-10-01T00:00:00.000Z",
    goal: null,
    experience: null,
    daysPerWeek: dayNames.length,
    splitType: null,
    equipment: [],
    priorityMuscles: [],
    sessionLength: null,
    mesocycleLengthWeeks: definition.cycles,
    mesocycleStatus: "active",
    completedAt: null,
    onboarded: true,
    progressionRelations: [],
    progressionModifiers: [],
    progressionIncompatibilities: [],
    programStructure: null,
    entrySource: null,
    programDefinition: definition,
    ...metaOverrides,
  };
  const program = rt.durableProgramRows(definition, [], programMeta);
  return rt.normalizeLoaded({
    settings: { unit: "kg", lang: "en", minJump: 2.5, jumpPct: 2.5, rirHigh: 2, hardRir: 4, restSec: 120, rirMode: "numeric" },
    programMeta,
    program,
    log,
    programHistory: [],
    customExercises: [],
  });
}

async function seedRuntimeState(rt, snap) {
  const copy = structuredClone(snap);
  const currentRev = globalThis.window.__repforgeWorkoutDraft?.state?.()?._storageRevision ?? 0;
  copy._storageRevision = Math.max(copy._storageRevision ?? 1, currentRev + 1);
  const writeRes = await rt.writeSnapshot(copy, rt.storageIO);
  assert.equal(writeRes.localOk && writeRes.idbOk, true, JSON.stringify(writeRes));
  const decision = await rt.resolveBootReplicas();
  await rt.applyBootDecision(decision);
}

const domElements = new Map();
const toasts = [];
let lastToast = "";

const rt = await loadAppRuntime([
  "makeProgram", "shelfLoadStep", "focusShelfHtml", "shelfSelect", "stepFocusPad", "openWheelSheet",
  "recommendation", "hydrateWorkoutDraft", "last",
  "preludeShelfHtml", "stepWarmupPad", "loadStepKg", "rawMetricDefinitions",
  "WorkoutSession", "WorkoutDraft", "DraftStore", "initializeWorkoutDraft",
  "createWorkoutDraft", "manualProgramDefinitionFromRows", "durableProgramRows", "normalizeLoaded",
  "writeSnapshot", "storageIO", "resolveBootReplicas", "applyBootDecision",
  "deleteTrainingLog", "openImportChoice", "historyEditDraftStorage",
  "csvCell", "exportCsv", "composedDayRenames", "installedEditorImpact",
  "createInstalledProgramEditorAdapter", "workoutProgramFingerprint",
  "resetDraftSessionState",
], {
  beforeApp(win) {
    win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    win.RepForgeI18n = {
      t: (k, vars = {}) => `${k}:${JSON.stringify(vars)}`,
      tp: (n, word) => `${word}${n === 1 ? "" : "s"}`,
      tOne: (k, n, vars = {}) => `${k}:${n}:${JSON.stringify(vars)}`,
      detectLang: () => "en",
      setLang() {},
      applyDom() {},
      normalizeLang: (v) => (v === "pt" ? "pt" : "en"),
      getLang: () => "en",
    };
    const lockChains = new Map();
    globalThis.navigator.locks = {
      request(name, optionsOrCallback, maybeCallback) {
        const cb = typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback;
        const prev = lockChains.get(name) || Promise.resolve();
        const next = prev.then(() => cb({ name }));
        lockChains.set(name, next.catch(() => {}));
        return next;
      },
    };
  },
});

const toastEl = makeElement("toast");
Object.defineProperty(toastEl, "textContent", {
  get: () => lastToast,
  set: (v) => { lastToast = String(v); toasts.push(lastToast); },
});
domElements.set("#toast", toastEl);
for (const id of [
  "#wheelCol", "#wheelSheet", "#wheelSheetTitle", "#wheelDone", "#wheelKeyboard", "#wheelScrim",
  "#importChoice", "#importChoiceBody", "#importMerge", "#importReplace",
  "#importProgramOnly", "#importCancel", "#importJson", "#dataImportRow",
  "#dayTabs", "#programEditor", "#settings",
]) {
  domElements.set(id, makeElement(id));
}
globalThis.document.querySelector = (sel) => domElements.get(sel) || null;
globalThis.document.querySelectorAll = () => [];
globalThis.document.getElementById = (id) => domElements.get(`#${id}`) || null;
globalThis.document.removeEventListener = () => {};
globalThis.document.body.dataset = {};
globalThis.document.body.children = [];
globalThis.document.body.append = () => {};
globalThis.document.body.classList = makeElement("body").classList;
globalThis.document.scripts = [];
globalThis.Element = class Element {};
globalThis.HTMLElement = class HTMLElement extends globalThis.Element {};
globalThis.CSS = { escape: (s) => String(s) };
globalThis.window.__repforgeHistory.render = () => {};

test("Finding #3: Focus load pads, wheel, and warmups respect per-exercise loadStepKg and dumbbell ladder precedence", async () => {
  const byName = new Map(rt.catalogSnapshot.exercises.map((e) => [e.name, e]));
  const bench = byName.get("Barbell bench press") || byName.get("Hack squat") || rt.catalogSnapshot.exercises[0];
  const dumbbell = rt.catalogSnapshot.exercises.find((e) =>
    globalThis.window.RepForgeStartingLoads?.isDumbbell?.({
      exercise: e,
      lookup: (id) => rt.catalogSnapshot.uuidIndex?.[id] ?? null,
    }) && (rt.rawMetricDefinitions(e.id) || []).some((m) => ["loadKg", "loadPerSideKg"].includes(m.semantic))
  );
  assert.ok(bench, "non-dumbbell bench/barbell exercise found");
  assert.ok(dumbbell, "dumbbell exercise found");

  const benchMetrics = rt.rawMetricDefinitions(bench.id) || [];
  const dbMetrics = rt.rawMetricDefinitions(dumbbell.id) || [];
  const benchLoadMetric = benchMetrics.find((m) => ["loadKg", "loadPerSideKg", "assistanceKg"].includes(m.semantic));
  const dbLoadMetric = dbMetrics.find((m) => ["loadKg", "loadPerSideKg", "assistanceKg"].includes(m.semantic));
  assert.ok(benchLoadMetric, "bench has load metric");
  assert.ok(dbLoadMetric, "dumbbell has load metric");

  const snap = buildSeedSnapshot(rt, [
    { id: "slot-bench", day: "Day 1", order: 1, name: bench.name, displayName: bench.name, libraryId: bench.id, sets: 2, min: 6, max: 10, notes: "" },
    { id: "slot-db", day: "Day 1", order: 2, name: dumbbell.name, displayName: dumbbell.name, libraryId: dumbbell.id, sets: 2, min: 8, max: 12, notes: "" },
  ], {
    loadingConfiguration: {
      byExerciseId: {
        [bench.id]: { loadStepKg: 1.25 },
      },
    },
  });
  snap.settings.warmupSuggestions = false;
  await seedRuntimeState(rt, snap);
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: "f3-clean" });
  }

  const created = await rt.createWorkoutDraft("Day 1");
  assert.equal(created.status, "ready", JSON.stringify(created));

  // shelfLoadStep resolves per-exercise step (1.25 kg -> "1.25", NOT rounded to 1.3!) and fallback (2.5 kg).
  assert.equal(rt.shelfLoadStep(bench.id), "1.25");
  assert.equal(rt.shelfLoadStep("nonexistent"), "2.5");

  // Both pads for the selected bench load metric render the exact 1.25 kg step.
  const curState = globalThis.window.__repforgeWorkoutDraft.state();
  const benchEx = rt.makeProgram(curState.program, null, curState.programMeta).find("slot-bench");
  const benchField = `metric_${benchLoadMetric.id}`;
  const benchKey = `slot-bench_1_${benchField}`;
  rt.shelfSelect("slot-bench_1", benchField);
  const shelfHtml = rt.focusShelfHtml(
    benchEx, rt.recommendation(benchEx), rt.hydrateWorkoutDraft(), rt.last(benchEx),
    { allDone: false, hasNext: true },
  );
  const pads = shelfHtml.match(/<button type="button" class="stepbtn shelf__pad"[^>]*>[^<]*<\/button>/g) ?? [];
  assert.deepEqual(pads.map((pad) => pad.match(/data-dir="([^"]+)"/)?.[1]), ["-1", "1"]);
  for (const pad of pads) {
    assert.ok(pad.includes(`data-step="${benchKey}"`), `expected bench load pad, got ${pad}`);
    assert.ok(pad.includes('&quot;step&quot;:&quot;1.25&quot;'), `expected 1.25 step in pad, got ${pad}`);
  }

  const benchInput = { value: "20", dataset: { k: benchKey }, oninput: async () => {} };
  domElements.set(`[data-k="${benchKey}"]`, benchInput);

  const steppedUp = await rt.stepFocusPad({ dataset: { step: benchKey, dir: "1" } });
  assert.equal(steppedUp, true);
  assert.equal(benchInput.value, "21.25", "per-exercise 1.25 kg step adds 1.25 instead of 2.5 or 1.3");

  // Wheel picker for bench uses 1.25 kg step grid.
  const wheelCol = domElements.get("#wheelCol");
  Object.defineProperty(wheelCol, "innerHTML", {
    get: () => wheelCol.getAttribute("__html") || "",
    set: (v) => wheelCol.setAttribute("__html", v),
  });
  rt.openWheelSheet("slot-bench_1", benchField, "load");
  const wheelState = globalThis.window.__repforgeWheel.state();
  assert.deepEqual(wheelState.values.slice(0, 5), [0, 1.25, 2.5, 3.75, 5]);
  await domElements.get("#wheelDone")?.onclick?.();
  await new Promise((resolve) => queueMicrotask(resolve));

  // Dumbbell without custom loadStepKg still uses the dumbbell ladder (9 -> 10 -> 12).
  const dbKey = `slot-db_1_metric_${dbLoadMetric.id}`;
  const dbInput = { value: "9", dataset: { k: dbKey }, oninput: async () => {} };
  domElements.set(`[data-k="${dbKey}"]`, dbInput);
  await rt.stepFocusPad({ dataset: { step: dbKey, dir: "1" } });
  assert.equal(dbInput.value, "10");
  await rt.stepFocusPad({ dataset: { step: dbKey, dir: "1" } });
  assert.equal(dbInput.value, "12", "dumbbell ladder steps 10 -> 12 when no per-exercise loadStepKg overrides it");

  // Explicit per-exercise loadStepKg (0.5 kg) on a dumbbell overrides the ladder.
  const latestState = globalThis.window.__repforgeWorkoutDraft.state();
  const overrideRes = await globalThis.window.__repforgeCommitProposedState({
    ...latestState,
    programMeta: {
      ...latestState.programMeta,
      loadingConfiguration: {
        byExerciseId: {
          ...latestState.programMeta.loadingConfiguration.byExerciseId,
          [dumbbell.id]: { loadStepKg: 0.5 },
        },
      },
    },
  });
  assert.equal(overrideRes.committed, true, JSON.stringify(overrideRes));
  dbInput.value = "10";
  await rt.stepFocusPad({ dataset: { step: dbKey, dir: "1" } });
  assert.equal(dbInput.value, "10.5", "explicit per-exercise loadStepKg overrides dumbbell ladder as documented");

  // Warm-up pads & stepper use per-exercise loadStepKg too.
  const wuPads = rt.preludeShelfHtml({
    ex: benchEx,
    de: globalThis.window.__repforgeWorkoutDraft.current().exercises["slot-bench"],
    current: 0,
    steps: [{ loadMetric: benchLoadMetric, repsMetric: null, loadKg: 20, reps: 5 }],
  }, { peek: false });
  assert.ok(wuPads.includes('&quot;step&quot;:&quot;1.25&quot;'), `warmup pad uses 1.25 kg step: ${wuPads}`);

  const wuInput = {
    value: "20",
    dataset: { wk: `slot-bench:${benchLoadMetric.id}`, wuKind: "load" },
    closest: () => null,
  };
  domElements.set(`input[data-wk="slot-bench:${benchLoadMetric.id}"]`, wuInput);
  const wuStepped = rt.stepWarmupPad({
    dataset: { wuStep: `slot-bench:${benchLoadMetric.id}`, wuKind: "load", dir: "1" },
  });
  assert.equal(wuStepped, true);
  assert.equal(wuInput.value, "21.25");

  // Non-metric ± stepper fallback path in stepFocusPad uses loadStepKg(exerciseId).
  const flatKey = "slot-bench_1_load";
  const flatInput = { value: "50", dataset: { k: flatKey }, oninput: async () => {} };
  domElements.set(`[data-k="${flatKey}"]`, flatInput);
  const flatStepped = await rt.stepFocusPad({ dataset: { step: flatKey, dir: "1" } });
  assert.equal(flatStepped, true);
  assert.equal(flatInput.value, "51.25", "non-metric ± stepper uses per-exercise 1.25 kg loadStepKg instead of global 2.5 kg");
});

test("Finding #4: localIsoDateFromTimestamp and block transition successorMeta.started use local date", async () => {
  const rootDir = new URL("..", import.meta.url);
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import { loadAppRuntime } from "./tools/app-runtime-harness.mjs";
    const rt = await loadAppRuntime(["localIsoDateFromTimestamp", "today"]);
    const lateNightUtc = "2026-10-04T01:30:00.000Z"; // 22:30 on 2026-10-03 in UTC-3
    if (rt.localIsoDateFromTimestamp(lateNightUtc) !== "2026-10-03") {
      throw new Error("Expected 2026-10-03, got " + rt.localIsoDateFromTimestamp(lateNightUtc));
    }
    if (rt.localIsoDateFromTimestamp("2026-10-04") !== "2026-10-04") {
      throw new Error("Expected bare date preserved");
    }
    if (rt.localIsoDateFromTimestamp("not-a-date") !== rt.today()) {
      throw new Error("Expected invalid date fallback to today()");
    }
    console.log("TZ-OK");
  `], {
    cwd: rootDir,
    env: { ...process.env, TZ: "America/Sao_Paulo" },
    encoding: "utf8",
  });
  assert.match(out, /TZ-OK/);

  const transitionOut = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    import { loadAppRuntime } from "./tools/app-runtime-harness.mjs";
    const rt = await loadAppRuntime([
      "durableProgramRows", "normalizeLoaded", "writeSnapshot",
      "storageIO", "resolveBootReplicas", "applyBootDecision",
    ]);
    globalThis.document.scripts = [];
    const fixture = JSON.parse(readFileSync("services/install-transfer/test/fixtures/program-definition-plan067-worker.json", "utf8"));
    const request = structuredClone(fixture.request);
    delete request.seed;
    request.cycles = 8;
    request.deloadCycles = [8];
    request.split = "auto";
    request.daysPerWeek = 4;
    request.timeCeilingMinutes = 150;
    request.gymProfile.equipmentIds = Object.keys(rt.catalogSnapshot.uuidIndex).filter((id) => rt.catalogSnapshot.uuidIndex[id]?.type === "equipment");
    const generated = rt.Compiler.generateProgram(request, rt.catalogSnapshot);
    assert.equal(generated.ok, true, JSON.stringify(generated.conflicts));
    const meta = {
      id: "prog-f4-pred",
      blockId: "block-f4-pred",
      name: "Pred Block",
      started: "2026-08-01",
      created: "2026-08-01T00:00:00.000Z",
      updated: "2026-08-01T00:00:00.000Z",
      onboarded: true,
      mesocycleStatus: "active",
      mesocycleLengthWeeks: generated.value.cycles,
      daysPerWeek: generated.value.days.filter((d) => d.kind === "training").length,
      programDefinition: generated.value,
      progressionRelations: [],
      progressionModifiers: [],
      progressionIncompatibilities: [],
    };
    const program = rt.durableProgramRows(generated.value, [], meta);
    const normalized = rt.normalizeLoaded({ settings: {}, programMeta: meta, program, log: [], programHistory: [], customExercises: [] });
    normalized._storageRevision = 1;
    const writeRes = await rt.writeSnapshot(normalized, rt.storageIO);
    assert.equal(writeRes.localOk && writeRes.idbOk, true);
    await rt.applyBootDecision(await rt.resolveBootReplicas());

    const proposed = await globalThis.window.__repforgeProgramTransition.proposeChange({
      change: { kind: "reduce_volume" },
      now: "2026-10-04T00:30:00.000Z",
    });
    assert.equal(proposed.ok, true, JSON.stringify(proposed));
    const confirmed = await globalThis.window.__repforgeProgramTransition.confirmTransition({
      proposal: proposed.proposal,
      proposalHash: proposed.proposal.proposalHash,
      transitionId: proposed.proposal.transitionId,
      successorProgramId: proposed.proposal.successor.programId,
      confirmedAt: "2027-01-02T01:30:00.000Z", // 22:30 local on 2027-01-01 in UTC-3
      acknowledgedDraftRaw: null,
    });
    assert.equal(confirmed.committed, true, JSON.stringify(confirmed));
    assert.equal(confirmed.settled, true);
    const stored = JSON.parse(rt.localStorage.getItem("repforge_v1"));
    assert.equal(stored.programMeta.started, "2027-01-01");
    console.log("TRANSITION-TZ-OK");
  `], {
    cwd: rootDir,
    env: { ...process.env, TZ: "America/Sao_Paulo" },
    encoding: "utf8",
  });
  assert.match(transitionOut, /TRANSITION-TZ-OK/);
});

test("Finding #7: deleteTrainingLog, #importReplace, and #importMerge require committed === true && settled === true", async () => {
  const bench = rt.catalogSnapshot.exercises[0];
  const baseSeed = buildSeedSnapshot(rt, [
    { id: "ex-1", day: "Day 1", order: 1, name: bench.name, displayName: bench.name, libraryId: bench.id, sets: 2, min: 6, max: 10, notes: "" },
  ], {}, [{
    session: "sess-1", date: "2026-10-02", day: "Day 1", name: bench.name, exerciseId: "ex-1",
    set: 1, load: 100, reps: 8, rir: 2, notes: "", created: "2026-10-02T12:00:00.000Z",
    primary: "Chest", secondary: "",
  }]);
  await seedRuntimeState(rt, baseSeed);
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: "f7-clean" });
  }
  await rt.createWorkoutDraft("Day 1");
  const draftBefore = rt.DraftStore.readRaw();
  assert.ok(draftBefore, "active draft exists before tests");
  rt.historyEditDraftStorage.write({ session: "sess-1", draft: true });
  assert.ok(rt.historyEditDraftStorage.read(), "history edit draft exists");

  // 1) deleteTrainingLog with partial write (localOk: true, idbOk: false => committed: false, settled: false)
  toasts.length = 0;
  const partialIo = {
    async writeLocal(snap) { rt.localStorage.setItem("repforge_v1", JSON.stringify(snap)); return true; },
    async writeIdb() { return false; },
  };
  const delPartial = await rt.deleteTrainingLog(partialIo, { discardDraftRaw: draftBefore });
  assert.equal(delPartial.localOk, true);
  assert.equal(delPartial.idbOk, false);
  assert.equal(delPartial.committed, false);
  assert.equal(delPartial.settled, false);
  assert.ok(!toasts.some((msg) => msg.includes("toast.log_deleted")), "deleteTrainingLog must not announce log_deleted on partial write");
  assert.ok(toasts.some((msg) => msg.includes("review.error.failed")), "deleteTrainingLog surfaces failure on partial write");
  assert.ok(rt.historyEditDraftStorage.read(), "historyEditDraftStorage is preserved when deleteTrainingLog does not settle");

  // Restore both replicas cleanly.
  await seedRuntimeState(rt, baseSeed);
  if (!rt.DraftStore.readRaw()) await rt.createWorkoutDraft("Day 1");
  await rt.initializeWorkoutDraft();

  const incomingBackup = buildSeedSnapshot(rt, [
    { id: "ex-1", day: "Day 1", order: 1, name: bench.name, displayName: bench.name, libraryId: bench.id, sets: 2, min: 6, max: 10, notes: "" },
  ], { id: "prog-f7-in", blockId: "block-f7-in", name: "Imported" }, [
    { ...baseSeed.log[0], session: "sess-in-1", date: "2026-10-03" },
    { ...baseSeed.log[0], session: "sess-in-2", date: "2026-10-04" },
  ]);

  // 2) #importReplace with partial write (localOk: true, idbOk: false)
  const modal = domElements.get("#importChoice");
  toasts.length = 0;
  rt.openImportChoice({
    s: incomingBackup,
    io: partialIo,
    curSessions: 1,
    curSets: 1,
    inSessions: 2,
    inSets: 2,
    newSessions: 2,
  });
  assert.equal(modal.open, true);
  await domElements.get("#importReplace").onclick();
  assert.equal(modal.open, true, "#importReplace keeps modal open on partial/unsettled write");
  assert.ok(!toasts.some((msg) => msg.includes("toast.imported_sessions")), "#importReplace must not announce imported_sessions on partial write");
  assert.ok(toasts.some((msg) => msg.includes("review.error.failed")), "#importReplace surfaces failure on partial write");
  assert.ok(globalThis.window.__repforgeWorkoutDraft.current(), "activeWorkoutDraft is NOT wiped when #importReplace fails to settle");

  // 3) #importMerge with partial write
  await seedRuntimeState(rt, baseSeed);
  toasts.length = 0;
  rt.openImportChoice({
    s: incomingBackup,
    io: partialIo,
    curSessions: 1,
    curSets: 1,
    inSessions: 2,
    inSets: 2,
    newSessions: 2,
  });
  await domElements.get("#importMerge").onclick();
  assert.equal(modal.open, true, "#importMerge keeps modal open on partial/unsettled write");
  assert.ok(!toasts.some((msg) => msg.includes("toast.merged_sessions")), "#importMerge must not announce merged_sessions on partial write");
  assert.ok(toasts.some((msg) => msg.includes("review.error.failed")), "#importMerge surfaces failure on partial write");

  // 3b) #importReplace with deferred transaction (localOk: true, idbOk: true, committed: false, settled: false)
  // Simulate pendingJournalCleanup by throwing on removeItem for repforge_pending_v1:* during storageIO commit.
  await seedRuntimeState(rt, baseSeed);
  if (!rt.DraftStore.readRaw()) await rt.createWorkoutDraft("Day 1");
  await rt.initializeWorkoutDraft();
  const origRemoveItem = rt.localStorage.removeItem.bind(rt.localStorage);
  rt.localStorage.removeItem = (key) => {
    if (String(key).startsWith("repforge_pending_v1:")) throw new Error("simulated journal cleanup failure");
    return origRemoveItem(key);
  };
  try {
    toasts.length = 0; lastToast = "";
    rt.openImportChoice({
      s: incomingBackup,
      io: rt.storageIO,
      curSessions: 1,
      curSets: 1,
      inSessions: 2,
      inSets: 2,
      newSessions: 2,
    });
    await domElements.get("#importReplace").onclick();
    assert.equal(modal.open, true, "#importReplace keeps modal open on deferred write even when localOk && idbOk");
    assert.ok(!toasts.some((msg) => msg.includes("toast.imported_sessions")), "#importReplace must not announce imported_sessions on deferred write");
    assert.ok(toasts.some((msg) => msg.includes("review.error.failed")), `#importReplace surfaces failure on deferred write, got: ${JSON.stringify(toasts)}`);
    assert.ok(globalThis.window.__repforgeWorkoutDraft.current(), "activeWorkoutDraft is NOT reset when #importReplace is deferred");
  } finally {
    rt.localStorage.removeItem = origRemoveItem;
    for (let i = rt.localStorage.length - 1; i >= 0; i--) {
      const k = rt.localStorage.key(i);
      if (k && (k.startsWith("repforge_pending_v1:") || k.startsWith("repforge_draft_close_v1:"))) origRemoveItem(k);
    }
  }

  // 4) #importMerge and #importReplace succeed when both replicas commit & settle
  await seedRuntimeState(rt, baseSeed);
  if (!rt.DraftStore.readRaw()) await rt.createWorkoutDraft("Day 1");
  await rt.initializeWorkoutDraft();
  const fullIo = {
    async writeLocal(snap) { rt.localStorage.setItem("repforge_v1", JSON.stringify(snap)); return true; },
    async writeIdb() { return true; },
  };
  toasts.length = 0; lastToast = "";
  rt.openImportChoice({
    s: incomingBackup,
    io: fullIo,
    curSessions: 1,
    curSets: 1,
    inSessions: 2,
    inSets: 2,
    newSessions: 2,
  });
  await domElements.get("#importMerge").onclick();
  assert.equal(modal.open, false, "#importMerge closes dialog when committed && settled");
  assert.ok(toasts.some((msg) => msg.includes("toast.merged_sessions")), "#importMerge announces merged_sessions when committed && settled");

  toasts.length = 0; lastToast = "";
  rt.openImportChoice({
    s: incomingBackup,
    io: fullIo,
    curSessions: 3,
    curSets: 3,
    inSessions: 2,
    inSets: 2,
    newSessions: 0,
  });
  await domElements.get("#importReplace").onclick();
  assert.equal(modal.open, false, "#importReplace closes dialog when committed && settled");
  assert.ok(toasts.some((msg) => msg.includes("toast.imported_sessions")), "#importReplace announces imported_sessions when committed && settled");
  assert.equal(globalThis.window.__repforgeWorkoutDraft.current(), null, "#importReplace resets live draft only after committed && settled");

  // 5) deleteTrainingLog succeeds cleanly when committed && settled
  await seedRuntimeState(rt, baseSeed);
  rt.historyEditDraftStorage.write({ session: "sess-1", draft: true });
  toasts.length = 0; lastToast = "";
  const delFull = await rt.deleteTrainingLog(fullIo, { discardDraftRaw: null });
  assert.equal(delFull.committed, true);
  assert.equal(delFull.settled, true);
  assert.equal(rt.historyEditDraftStorage.read(), null, "historyEditDraftStorage cleared when deleteTrainingLog commits & settles");
  assert.ok(toasts.some((msg) => msg.includes("toast.log_deleted")), "deleteTrainingLog announces log_deleted when committed && settled");
});

test("Finding #8: csvCell and exportCsv neutralize formula-leading text without corrupting finite numbers", async () => {
  const capturedDownloads = [];
  const origURL = globalThis.URL;
  const origBlob = globalThis.Blob;
  const origCreateElement = globalThis.document.createElement;
  try {
    globalThis.URL = {
      createObjectURL(blob) {
        capturedDownloads.push(blob);
        return "blob:test";
      },
      revokeObjectURL() {},
    };
    globalThis.Blob = class FakeBlob {
      constructor(parts, opts) {
        this.textContent = parts.join("");
        this.type = opts?.type;
      }
    };
    globalThis.document.createElement = () => ({
      href: "",
      download: "",
      click() {},
      remove() {},
      style: {},
      setAttribute() {},
      appendChild() {},
      classList: { add() {}, remove() {} },
      addEventListener() {},
    });

    // Unit assertions on csvCell
    assert.equal(rt.csvCell("=CMD('calc')"), `"'=CMD('calc')"`);
    assert.equal(rt.csvCell("+1+1"), `"'+1+1"`);
    assert.equal(rt.csvCell("-1+1"), `"'-1+1"`);
    assert.equal(rt.csvCell("@SUM(1,1)"), `"'@SUM(1,1)"`);
    assert.equal(rt.csvCell("\t=1+1"), `"'\t=1+1"`);
    assert.equal(rt.csvCell("\r=1+1"), `"'\r=1+1"`);
    assert.equal(rt.csvCell("  =1+1"), `"'  =1+1"`);
    assert.equal(rt.csvCell("\n=1+1"), `"'\n=1+1"`);
    assert.equal(rt.csvCell('He said "hi"'), `"He said ""hi"""`);
    assert.equal(rt.csvCell("Bench Press"), `"Bench Press"`);
    assert.equal(rt.csvCell("  Bench Press"), `"  Bench Press"`);
    assert.equal(rt.csvCell(0), `"0"`);
    assert.equal(rt.csvCell(100), `"100"`);
    assert.equal(rt.csvCell(-5), `"-5"`);
    assert.equal(rt.csvCell(82.5), `"82.5"`);
    assert.equal(rt.csvCell(null), `""`);

    // End-to-end exportCsv check with formula payloads in day, name, performedName, notes, and exNote.
    const bench = rt.catalogSnapshot.exercises[0];
    const snap = buildSeedSnapshot(rt, [
      { id: "ex-csv", day: "Day 1", order: 1, name: bench.name, displayName: bench.name, libraryId: bench.id, sets: 1, min: 8, max: 12, notes: "" },
    ], { id: "prog-f8", blockId: "block-f8", name: "F8" }, [{
      session: "sess-csv",
      date: "2026-10-05",
      day: "=1+1",
      name: "@EvilName",
      performedName: "+2+2",
      exerciseId: "ex-csv",
      set: 1,
      load: 80,
      reps: 10,
      rir: 2,
      notes: "-cmd|' /C calc'!A0",
      exNote: "\t=HYPERLINK(\"http://evil\",\"click\")",
      created: "2026-10-05T12:00:00.000Z",
      primary: "Chest",
      secondary: "",
    }]);
    await seedRuntimeState(rt, snap);

    rt.exportCsv();
    assert.equal(capturedDownloads.length, 1);
    const csv = capturedDownloads[0].textContent;
    const lines = csv.split("\n");
    assert.equal(lines.length, 2);
    assert.ok(lines[1].includes(`"'=1+1"`));
    assert.ok(lines[1].includes(`"'@EvilName"`));
    assert.ok(lines[1].includes(`"'+2+2"`));
    assert.ok(lines[1].includes(`"'-cmd|' /C calc'!A0"`));
    assert.ok(lines[1].includes(`"'\t=HYPERLINK(""http://evil"",""click"")"`));
    assert.ok(lines[1].includes(`"80","10"`), "numeric load and reps remain plain numbers");
  } finally {
    globalThis.URL = origURL;
    globalThis.Blob = origBlob;
    globalThis.document.createElement = origCreateElement;
  }
});

test("Finding #11: harmless program edits rebind active DraftV2 fingerprints and double day-renames resolve to final day name", async () => {
  // 1) Unit tests for composedDayRenames
  assert.deepEqual(
    [...rt.composedDayRenames([
      { kind: "day_name", before: "Day 1", after: "Push A" },
      { kind: "day_name", before: "Push A", after: "Push B" },
    ])],
    [["Day 1", "Push B"]],
  );
  assert.deepEqual(
    [...rt.composedDayRenames([
      { kind: "day_name", before: "Day 1", after: "Push A" },
      { kind: "day_name", before: "Push A", after: "Day 1" },
    ])],
    [],
  );
  assert.deepEqual(
    [...rt.composedDayRenames([
      { kind: "day_name", before: "Day 1", after: "Push A" },
      { kind: "day_remove", targetDay: "Push A" },
    ])],
    [],
  );

  // 2) Integration test: harmless edit during active workout with progress rebinds DraftV2 programFingerprint.
  const workerFixture = JSON.parse(readFileSync(
    join(new URL("..", import.meta.url).pathname, "services/install-transfer/test/fixtures/program-definition-plan067-worker.json"),
    "utf8",
  ));
  const request = structuredClone(workerFixture.request);
  delete request.seed;
  request.cycles = 8;
  request.deloadCycles = [8];
  request.split = "auto";
  request.daysPerWeek = 4;
  request.timeCeilingMinutes = 150;
  request.gymProfile.equipmentIds = Object.keys(rt.catalogSnapshot.uuidIndex).filter((id) => rt.catalogSnapshot.uuidIndex[id]?.type === "equipment");
  const generated = rt.Compiler.generateProgram(request, rt.catalogSnapshot);
  assert.equal(generated.ok, true, JSON.stringify(generated.conflicts));

  const def = generated.value;
  const trainingDays = def.days.filter((d) => d.kind === "training");
  const day1Name = trainingDays[0].name;
  const day2Name = trainingDays[1].name;
  const day1Slot = trainingDays[0].slots[0];
  const day1LoadMetric = day1Slot.metricDefinitions.find((m) => ["loadKg", "loadPerSideKg", "assistanceKg"].includes(m.semantic));
  const day1RepsMetric = day1Slot.metricDefinitions.find((m) => m.semantic === "reps" || m.semantic === "repsPerSide");

  const meta = {
    id: "prog-f11",
    blockId: "block-f11",
    name: "F11",
    started: "2026-10-01",
    created: "2026-10-01T00:00:00.000Z",
    updated: "2026-10-01T00:00:00.000Z",
    onboarded: true,
    mesocycleStatus: "active",
    mesocycleLengthWeeks: def.cycles,
    daysPerWeek: trainingDays.length,
    programDefinition: def,
    progressionRelations: [],
    progressionModifiers: [],
    progressionIncompatibilities: [],
  };
  const program = rt.durableProgramRows(def, [], meta);
  const seedState = rt.normalizeLoaded({
    settings: {},
    programMeta: meta,
    program,
    log: [{
      session: "hist-day1",
      date: "2026-10-01",
      day: day1Name,
      name: day1Slot.displayName || day1Slot.exerciseId,
      exerciseId: day1Slot.id,
      set: 1,
      load: 60,
      reps: 8,
      rir: 2,
      notes: "",
      created: "2026-10-01T10:00:00.000Z",
      primary: "Chest",
      secondary: "",
    }],
    programHistory: [],
    customExercises: [],
  });
  await seedRuntimeState(rt, seedState);
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: "f11-clean" });
  }

  // Start workout on Day 1 and record progress so draftHasProgress() is true.
  const created = await rt.createWorkoutDraft(day1Name);
  assert.equal(created.status, "ready");
  const draft = globalThis.window.__repforgeWorkoutDraft.current();
  const exDraft = draft.exercises[day1Slot.id];
  const firstSetId = exDraft.setOrder[0];
  if (day1LoadMetric) {
    const r = await rt.WorkoutSession.dispatch("editMetricValue", {
      exerciseInstanceId: day1Slot.id, setId: firstSetId, metricId: day1LoadMetric.id, value: "75",
    });
    assert.equal(r.status, "applied", JSON.stringify(r));
  }
  if (day1RepsMetric) {
    const r = await rt.WorkoutSession.dispatch("editMetricValue", {
      exerciseInstanceId: day1Slot.id, setId: firstSetId, metricId: day1RepsMetric.id, value: "8",
    });
    assert.equal(r.status, "applied", JSON.stringify(r));
  }
  const comp = await rt.WorkoutSession.dispatch("completeSet", {
    exerciseInstanceId: day1Slot.id, setId: firstSetId, completedAt: "2026-10-02T10:05:00.000Z",
  });
  assert.equal(comp.status, "applied", JSON.stringify(comp));
  await rt.WorkoutSession.flush();

  const adapter = rt.createInstalledProgramEditorAdapter();
  const initialRead = adapter.read();

  const renameInDoc = (doc, before, after) => {
    const next = structuredClone(doc);
    for (const row of next.program || []) if (row.day === before) row.day = after;
    for (const d of next.programMeta?.programStructure?.days || []) if (d.label === before) d.label = after;
    return next;
  };
  const removeInDoc = (doc, dayName) => {
    const next = structuredClone(doc);
    next.program = (next.program || []).filter((row) => row.day !== dayName);
    if (next.programMeta?.programStructure?.days) {
      next.programMeta.programStructure.days = next.programMeta.programStructure.days.filter((d) => d.label !== dayName);
    }
    return next;
  };

  // Stage a harmless edit on Day 2 (e.g., rename Day 2 -> "Day 2 Edited"), leaving Day 1 untouched.
  const docAfterDay2Rename = renameInDoc(initialRead.document, day2Name, "Day 2 Edited");
  const renameDay2Intent = { kind: "day_name", before: day2Name, after: "Day 2 Edited" };
  const staged = await adapter.commit({ expectedToken: initialRead.token, nextDocument: docAfterDay2Rename, intent: renameDay2Intent });
  assert.equal(staged.ok, true, JSON.stringify(staged));
  assert.equal(staged.staged, true);

  // Verify installedEditorImpact returns harmless + valid replace-draft rebind effect!
  const impactHarmless = rt.installedEditorImpact(staged.document, globalThis.window.__repforgeWorkoutDraft.state(), [renameDay2Intent]);
  assert.equal(impactHarmless.active, true);
  assert.equal(impactHarmless.incompatible, false);
  assert.equal(impactHarmless.harmless, true);
  assert.equal(impactHarmless.effect?.status, "valid");
  assert.equal(impactHarmless.effect?.effect?.kind, "replace-draft");
  assert.equal(impactHarmless.effect?.effect?.precondition, "abort-changed");

  // Commit the harmless edit and verify boot/initializeWorkoutDraft does NOT strand the draft in recovery!
  const commitHarmless = await adapter.commit({ expectedToken: initialRead.token, nextDocument: staged.document, intent: { kind: "apply" } });
  assert.equal(commitHarmless.ok, true, JSON.stringify(commitHarmless));
  assert.equal(commitHarmless.committed, true);
  assert.equal(commitHarmless.settled, true);

  const reloadedAfterHarmless = await rt.initializeWorkoutDraft({ restoreDay: true });
  assert.equal(reloadedAfterHarmless.status, "ready", "harmless program edit must not strand active workout in recovery");
  assert.equal(
    reloadedAfterHarmless.draft.program.programFingerprint,
    rt.workoutProgramFingerprint(globalThis.window.__repforgeWorkoutDraft.state()),
  );

  // 3) Double day-rename on the active day (Day 1 -> Push A -> Push B) before Apply!
  const secondRead = adapter.read();
  const docRename1 = renameInDoc(secondRead.document, day1Name, "Push A");
  const rename1 = { kind: "day_name", before: day1Name, after: "Push A" };
  const stage1 = await adapter.commit({ expectedToken: secondRead.token, nextDocument: docRename1, intent: rename1 });
  assert.equal(stage1.ok, true, JSON.stringify(stage1));

  const docRename2 = renameInDoc(stage1.document, "Push A", "Push B");
  const rename2 = { kind: "day_name", before: "Push A", after: "Push B" };
  const stage2 = await adapter.commit({ expectedToken: secondRead.token, nextDocument: docRename2, intent: rename2 });
  assert.equal(stage2.ok, true, JSON.stringify(stage2));

  const impactDoubleRename = rt.installedEditorImpact(stage2.document, globalThis.window.__repforgeWorkoutDraft.state(), [rename1, rename2]);
  assert.equal(impactDoubleRename.active, true);
  assert.equal(impactDoubleRename.incompatible, false);
  assert.equal(impactDoubleRename.effect?.status, "valid");
  assert.equal(impactDoubleRename.effect?.effect?.kind, "replace-draft");
  assert.equal(impactDoubleRename.effect?.effect?.precondition, "abort-same-day");
  const expectedDraftAfterDouble = JSON.parse(impactDoubleRename.effect.effect.replacementRaw);
  assert.equal(expectedDraftAfterDouble.program.dayLabel, "Push B", "double rename resolves directly to final day name 'Push B'");

  const commitDouble = await adapter.commit({ expectedToken: secondRead.token, nextDocument: stage2.document, intent: { kind: "apply" } });
  assert.equal(commitDouble.ok, true, JSON.stringify(commitDouble));
  assert.equal(commitDouble.committed, true);
  assert.equal(commitDouble.settled, true);

  const reloadedAfterDouble = await rt.initializeWorkoutDraft({ restoreDay: true });
  assert.equal(reloadedAfterDouble.status, "ready", "double day-rename must not strand active workout in recovery");
  assert.equal(reloadedAfterDouble.draft.program.dayLabel, "Push B");
  assert.equal(
    reloadedAfterDouble.draft.program.programFingerprint,
    rt.workoutProgramFingerprint(globalThis.window.__repforgeWorkoutDraft.state()),
  );
  const persistedState = globalThis.window.__repforgeWorkoutDraft.state();
  assert.equal(persistedState.log[0].day, "Push B", "historical log day reconciles to final day name 'Push B', not intermediate 'Push A'");

  // 4) Rename active day -> Temp -> remove Temp => must detect incompatibility!
  const thirdRead = adapter.read();
  const docRenameRemove = renameInDoc(thirdRead.document, "Push B", "Temp Day");
  const renameToTemp = { kind: "day_name", before: "Push B", after: "Temp Day" };
  const stageTemp = await adapter.commit({ expectedToken: thirdRead.token, nextDocument: docRenameRemove, intent: renameToTemp });
  assert.equal(stageTemp.ok, true, JSON.stringify(stageTemp));
  const removeTemp = { kind: "day_remove", targetDay: "Temp Day" };
  const stageRemove = await adapter.commit({ expectedToken: thirdRead.token, nextDocument: removeInDoc(stageTemp.document, "Temp Day"), intent: removeTemp });
  assert.equal(stageRemove.ok, true, JSON.stringify(stageRemove));
  const impactRemoved = rt.installedEditorImpact(stageRemove.document, globalThis.window.__repforgeWorkoutDraft.state(), [renameToTemp, removeTemp]);
  assert.equal(impactRemoved.active, true);
  assert.equal(impactRemoved.incompatible, true, "renaming active day and then removing the renamed day is incompatible");

  // Discard staged session before finishing test.
  await adapter.commit({ expectedToken: thirdRead.token, nextDocument: thirdRead.document, intent: { kind: "apply_discard_workout" } }).catch(() => {});
});
