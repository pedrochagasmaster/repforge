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
  "substitutionProgram", "replacementSnapshot", "setActiveWorkoutDraft",
  "MaxSetUi", "sessionExercise", "applyCustomSub", "applyPredefinedSub", "ProfileUi",
  "setFieldVals", "persistUntouchedSuggestions", "engineSetSuggestion", "lastSetCarry",
  "focusCue", "focusCueBlockHtml", "focusExMeta", "TodayUi",
  "focusLedgerRowsHtml", "focusDeckHtml", "syncShelfField",
], {
  beforeApp(win) {
    win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    win.RepForgeI18n = {
      // Key and variables, unless a test asks for the shipped strings (globalThis.__dictionary).
      t: (k, vars = {}) => globalThis.__dictionary
        ? String(globalThis.__dictionary[k]).replace(/\{(\w+)\}/g, (_, name) => vars[name])
        : `${k}:${JSON.stringify(vars)}`,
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
      createdAt: "2026-10-04T00:30:00.000Z",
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

const REP_SEMANTICS = ["reps", "repsPerSide"];
const hasReps = (entry) => (rt.rawMetricDefinitions(entry.id) || []).some((m) => REP_SEMANTICS.includes(m.semantic));
let swapOperation = 0;
function reduceDraft(draft, type, values = {}) {
  const id = `swap-op-${++swapOperation}`;
  return rt.WorkoutDraft.reduce(draft, {
    type, operationId: id, expectedRevision: draft.revision, updatedAt: "2026-10-05T10:00:00.000Z",
    writer: { installationId: "audit-install", tabId: "audit-tab" }, ...values,
  });
}
/** Swaps the slot the way applyCustomSub does, against the draft app.js holds. */
function swapTo(draft, slotId, entry) {
  rt.setActiveWorkoutDraft(draft);
  const replacement = rt.replacementSnapshot(slotId, entry.name, entry.id);
  const replacementProgram = rt.substitutionProgram(slotId, entry.id);
  return reduceDraft(draft, "substituteExercise",
    { exerciseInstanceId: slotId, replacement, replacementProgram, selectedAt: "2026-10-05T10:00:00.000Z" });
}

test("Plan 088 P2: every catalog movement without a rep metric can be swapped in, logged and saved", async () => {
  const exercises = rt.catalogSnapshot.exercises;
  const bench = exercises.find((e) => e.name === "Barbell bench press") || exercises.find(hasReps);
  await seedRuntimeState(rt, buildSeedSnapshot(rt, [
    { id: "slot-swap", day: "Day 1", order: 1, name: bench.name, displayName: bench.name, libraryId: bench.id, sets: 2, min: 6, max: 10, notes: "" },
  ]));
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: "p2-clean" });
  }
  assert.equal((await rt.createWorkoutDraft("Day 1")).status, "ready");
  const base = globalThis.window.__repforgeWorkoutDraft.current();

  const noReps = exercises.filter((entry) => !hasReps(entry));
  // The catalog gives a few movements no metric at all. There is nothing to program for them, and the
  // validator refuses a source_catalog program without metrics: that is not the missing rep target.
  const measured = noReps.filter((entry) => rt.rawMetricDefinitions(entry.id).length > 0);
  assert.ok(measured.length > 0, "the catalog has measured movements without a rep metric");
  for (const entry of noReps.filter((item) => !measured.includes(item))) {
    const refusal = swapTo(base, "slot-swap", entry);
    assert.deepEqual(refusal.issues, ["replacementProgram.source_catalog: expected a metric-bearing raw catalog exercise"], entry.name);
  }
  const refused = [];
  for (const entry of measured) {
    const swapped = swapTo(base, "slot-swap", entry);
    if (rt.WorkoutDraft.isDomainError(swapped)) { refused.push(`${entry.name}: ${JSON.stringify(swapped)}`); continue; }
    let draft = swapped;
    const slot = draft.exercises["slot-swap"], setId = slot.setOrder[0];
    for (const metric of slot.sets[setId].programmed.metrics) {
      draft = reduceDraft(draft, "editMetricValue", { exerciseInstanceId: "slot-swap", setId, metricId: metric.id, value: "20" });
      assert.ok(!rt.WorkoutDraft.isDomainError(draft), `${entry.name}: ${metric.semantic} ${JSON.stringify(draft)}`);
    }
    draft = reduceDraft(draft, "completeSet", { exerciseInstanceId: "slot-swap", setId, completedAt: "2026-10-05T10:05:00.000Z" });
    assert.ok(!rt.WorkoutDraft.isDomainError(draft), `${entry.name}: ${JSON.stringify(draft)}`);
    assert.equal(rt.WorkoutDraft.parse(JSON.stringify(rt.WorkoutDraft.serialize(draft))).kind, "valid", entry.name);
    const finished = reduceDraft(draft, "beginFinish");
    const [row] = rt.WorkoutDraft.toHistoryRows(finished, "2026-10-05T11:00:00.000Z");
    assert.equal(row?.performedLibraryId, entry.id, entry.name);

    // Back the other way: from the movement without reps to the rep movement again.
    const back = swapTo(swapped, "slot-swap", bench);
    assert.ok(!rt.WorkoutDraft.isDomainError(back), `${entry.name} -> ${bench.name}: ${JSON.stringify(back)}`);
  }
  assert.deepEqual(refused, [], `${refused.length} of ${measured.length} movements refused`);
});

test("Plan 088 P2: a slot without a rep metric swaps to reps, to another metric set, and back", async () => {
  const exercises = rt.catalogSnapshot.exercises;
  const named = (name) => exercises.find((entry) => entry.name === name);
  const plank = named("Side plank"), carry = named("Yoke walk"), bench = named("Barbell bench press") || exercises.find(hasReps);
  await seedRuntimeState(rt, buildSeedSnapshot(rt, [
    { id: "slot-timed", day: "Day 1", order: 1, name: plank.name, displayName: plank.name, libraryId: plank.id, sets: 2, min: 6, max: 10, notes: "" },
  ]));
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: "p2-timed-clean" });
  }
  assert.equal((await rt.createWorkoutDraft("Day 1")).status, "ready");
  const base = globalThis.window.__repforgeWorkoutDraft.current();

  for (const entry of [bench, carry]) {
    const swapped = swapTo(base, "slot-timed", entry);
    assert.ok(!rt.WorkoutDraft.isDomainError(swapped), `${entry.name}: ${JSON.stringify(swapped)}`);
    const back = reduceDraft(swapped, "restoreOriginalExercise", { exerciseInstanceId: "slot-timed" });
    assert.ok(!rt.WorkoutDraft.isDomainError(back), `restore from ${entry.name}: ${JSON.stringify(back)}`);
    const slot = back.exercises["slot-timed"];
    assert.deepEqual(slot.sets[slot.setOrder[0]].programmed.metricIds,
      base.exercises["slot-timed"].sets[slot.setOrder[0]].programmed.metricIds, entry.name);
  }
});

test("Plan 088 P2: no test set is offered on a swapped set without reps", async () => {
  const exercises = rt.catalogSnapshot.exercises;
  const curl = exercises.find((entry) => entry.name === "Leg extension");
  const plank = exercises.find((entry) => entry.name === "Side plank");
  await seedRuntimeState(rt, buildSeedSnapshot(rt, [
    { id: "slot-offer", day: "Day 1", order: 1, name: curl.name, displayName: curl.name, libraryId: curl.id, sets: 3, min: 6, max: 10, notes: "" },
  ]));
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: "p2-offer-clean" });
  }
  assert.equal((await rt.createWorkoutDraft("Day 1")).status, "ready");
  let draft = globalThis.window.__repforgeWorkoutDraft.current();
  for (const setId of draft.exercises["slot-offer"].setOrder.slice(0, 2)) {
    for (const metric of draft.exercises["slot-offer"].sets[setId].programmed.metrics) {
      draft = reduceDraft(draft, "editMetricValue", { exerciseInstanceId: "slot-offer", setId, metricId: metric.id, value: metric.semantic === "reps" ? "8" : "60" });
    }
    draft = reduceDraft(draft, "editSetField", { exerciseInstanceId: "slot-offer", setId, field: "rir", value: "2" });
    draft = reduceDraft(draft, "completeSet", { exerciseInstanceId: "slot-offer", setId, completedAt: "2026-10-05T10:05:00.000Z" });
    assert.ok(!rt.WorkoutDraft.isDomainError(draft), JSON.stringify(draft));
  }
  const offerOn = (current) => {
    rt.setActiveWorkoutDraft(current);
    const state = globalThis.window.__repforgeWorkoutDraft.state();
    return rt.MaxSetUi.maxSetOffer(rt.sessionExercise(rt.makeProgram(state.program, null, state.programMeta).find("slot-offer")), 3);
  };
  assert.ok(offerOn(draft), "control: the rep movement gets the offer on its last set");
  assert.equal(offerOn(swapTo(draft, "slot-offer", plank)), null);
});

test("Plan 088 P2: a test set guess does not follow a swap to a movement without reps", async () => {
  const exercises = rt.catalogSnapshot.exercises;
  const curl = exercises.find((entry) => entry.name === "Leg extension");
  const plank = exercises.find((entry) => entry.name === "Side plank");
  await seedRuntimeState(rt, buildSeedSnapshot(rt, [
    { id: "slot-guess", day: "Day 1", order: 1, name: curl.name, displayName: curl.name, libraryId: curl.id, sets: 3, min: 6, max: 10, notes: "" },
  ]));
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: "p2-guess-clean" });
  }
  assert.equal((await rt.createWorkoutDraft("Day 1")).status, "ready");
  const current = () => globalThis.window.__repforgeWorkoutDraft.current();
  const slot = () => current().exercises["slot-guess"];
  const dispatch = async (type, values) => {
    const result = await rt.WorkoutSession.dispatch(type, { exerciseInstanceId: "slot-guess", ...values });
    assert.equal(result.status, "applied", `${type}: ${JSON.stringify(result)}`);
  };
  const [first, , last] = slot().setOrder;
  for (const metric of slot().sets[first].programmed.metrics) {
    await dispatch("editMetricValue", { setId: first, metricId: metric.id, value: metric.semantic === "reps" ? "8" : "60" });
  }
  await dispatch("completeSet", { setId: first, completedAt: "2026-10-05T10:05:00.000Z", prefill: { field: "rir", value: "2" } });
  await dispatch("startMaxSet", { setId: last, calibration: { v: 1, predictedReps: 9, predictionEdited: false, prefillBasis: "reps_rir" } });
  assert.ok(slot().sets[last].calibration, "control: the guess is stored before the swap");

  await rt.applyCustomSub("slot-guess", plank.name, plank.id);
  assert.equal(slot().sets[last].programmed.sourceLibraryId, plank.id, "the swap applied");
  assert.equal(slot().sets[last].calibration, undefined);
});

test("Plan 088 P1: Progress Overview renders with a test-set row that has no reps", async () => {
  const exercises = rt.catalogSnapshot.exercises;
  const curl = exercises.find((entry) => entry.name === "Leg extension");
  const plank = exercises.find((entry) => entry.name === "Side plank");
  const calibration = { v: 1, predictedReps: 9, predictionEdited: false, prefillBasis: "reps_rir" };
  const rows = [{ id: "slot-recent", day: "Day 1", order: 1, name: curl.name, displayName: curl.name, libraryId: curl.id, sets: 2, min: 6, max: 10, notes: "" }];
  await seedRuntimeState(rt, buildSeedSnapshot(rt, rows));
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: "p1-clean" });
  }
  assert.equal((await rt.createWorkoutDraft("Day 1")).status, "ready");
  // A row the app writes for a timed set (no reps), then marked as a test set, as an edited file can.
  let draft = swapTo(globalThis.window.__repforgeWorkoutDraft.current(), "slot-recent", plank);
  const setId = draft.exercises["slot-recent"].setOrder[0];
  const [duration] = draft.exercises["slot-recent"].sets[setId].programmed.metrics;
  draft = reduceDraft(draft, "editMetricValue", { exerciseInstanceId: "slot-recent", setId, metricId: duration.id, value: "30" });
  draft = reduceDraft(draft, "completeSet", { exerciseInstanceId: "slot-recent", setId, completedAt: "2026-10-05T10:05:00.000Z" });
  const [timed] = rt.WorkoutDraft.toHistoryRows(reduceDraft(draft, "beginFinish"), "2026-10-05T11:00:00.000Z");
  assert.equal(timed.reps, null);
  const bare = { ...timed, session: "sess-bare", date: "2026-10-03", performedName: "Bare check", effortSource: "failure", calibration };
  const usable = {
    session: "sess-ok", date: "2026-10-02", day: "Day 1", name: "Usable check", exerciseId: "slot-recent", set: 1,
    load: 40, reps: 10, rir: 0, notes: "", created: "2026-10-02T12:00:00.000Z", primary: "Quads", secondary: "",
    effortSource: "failure", calibration,
  };
  const snapshot = buildSeedSnapshot(rt, rows, {}, [usable, bare]);
  assert.equal(snapshot.log.find((row) => row.session === "sess-bare")?.reps, null, "the row loads as written");
  await seedRuntimeState(rt, snapshot);

  const body = makeElement("overviewProfile");
  domElements.set("#overviewProfile", body);
  assert.doesNotThrow(() => rt.ProfileUi.renderOverviewProfile());
  assert.ok(body.innerHTML.includes("Usable check"), "control: the usable check is listed");
  assert.ok(!body.innerHTML.includes("Bare check"), "a row without reps is not a recent check");
  assert.ok(body.innerHTML.includes("profile.tests_one:{&quot;n&quot;:1}"), "and is not counted as a test set");
});

/* ---- Coaching follows the movement performed after a swap (2026-12-23) ---- */
const catalogNamed = (name) => {
  const entry = rt.catalogSnapshot.exercises.find((item) => item.name === name);
  assert.ok(entry, `catalog movement ${name}`);
  return entry;
};
const repsOf = (semantic) => semantic === "reps" || semantic === "repsPerSide";

/** An adaptive one-slot program (or a manual one), with an open draft on it. */
async function openSwapSession(entry, { manual = false, sets = 3, planned = null, log = [], targets = {}, settings = {} } = {}) {
  const snap = buildSeedSnapshot(rt, [
    { id: "slot-a", day: "Day 1", order: 1, name: entry.name, displayName: entry.name, libraryId: entry.id, sets, min: 6, max: 10, notes: "" },
  ], {}, log);
  Object.assign(snap.settings, settings);
  if (Object.keys(targets).length) {
    for (const slot of snap.programMeta.programDefinition.days.flatMap((day) => day.slots))
      for (const set of slot.prescriptionsByCycle.flatMap((cycle) => cycle.sets)) Object.assign(set.targets, targets);
    snap.program = rt.durableProgramRows(snap.programMeta.programDefinition, [], snap.programMeta);
  }
  if (!manual) {
    for (const slot of snap.programMeta.programDefinition.days.flatMap((day) => day.slots)) {
      const load = slot.metricDefinitions.find((metric) => /load/i.test(metric.semantic));
      for (const set of slot.prescriptionsByCycle.flatMap((cycle) => cycle.sets)) {
        Object.assign(set, { status: "ready", rir: 2 });
        if (planned != null && load) set.targets[load.semantic] = planned;
      }
    }
    snap.program = rt.durableProgramRows(snap.programMeta.programDefinition, [], snap.programMeta);
  }
  await seedRuntimeState(rt, snap);
  rt.resetDraftSessionState();
  if (rt.DraftStore.readRaw()) {
    const cur = JSON.parse(rt.DraftStore.readRaw());
    await rt.DraftStore.removeV2({ expectedDraftId: cur.draftId, expectedRevision: cur.revision, operationId: `swap-clean-${++swapOperation}` });
  }
  assert.equal((await rt.createWorkoutDraft("Day 1")).status, "ready");
}
const liveDraft = () => globalThis.window.__repforgeWorkoutDraft.current();
const liveSlot = () => liveDraft().exercises["slot-a"];
const liveSet = (n) => liveSlot().sets[liveSlot().setOrder[n - 1]];
async function send(type, values) {
  const result = await rt.WorkoutSession.dispatch(type, { exerciseInstanceId: "slot-a", ...values });
  assert.equal(result.status, "applied", `${type}: ${JSON.stringify(result)}`);
}
/** Types the set's metrics (by semantic kind) and logs it. */
async function logSet(n, { load, reps, amount } = {}) {
  const { setId, programmed } = liveSet(n);
  for (const metric of programmed.metrics) {
    const value = /load/i.test(metric.semantic) ? load : repsOf(metric.semantic) ? reps : amount;
    if (value != null) await send("editMetricValue", { setId, metricId: metric.id, value: String(value) });
  }
  await send("completeSet", { setId, completedAt: `2026-10-05T10:0${n}:00.000Z`, prefill: { field: "rir", value: "2" } });
}
/** What the lifter is shown for set `n`: the recommendation, the shelf values by metric semantic, and the draft's. */
function coached(n) {
  const state = globalThis.window.__repforgeWorkoutDraft.state();
  const ex = rt.sessionExercise(rt.makeProgram(state.program, null, state.programMeta).find("slot-a"));
  const rec = rt.recommendation(ex);
  const values = rt.setFieldVals(ex, n, rec, rt.hydrateWorkoutDraft(), rt.last(ex));
  const target = rec.targetSets.find((item) => item.prescription.setIndex === n);
  return { ex, rec, target, load: String(values.kgVal ?? ""), reps: String(values.repsVal ?? ""),
    stored: liveSet(n).edited.metrics };
}
const storedBy = (n, pattern) => {
  const metric = liveSet(n).programmed.metrics.find((item) => pattern.test(item.semantic));
  const value = metric ? liveSet(n).edited.metrics?.[metric.id] : null;
  return value == null ? "" : String(value);
};
async function resume() {
  const parsed = rt.WorkoutDraft.parse(rt.DraftStore.readRaw());
  assert.equal(parsed.kind, "valid");
  rt.setActiveWorkoutDraft(parsed.draft, rt.DraftStore.readRaw());
}
const persist = async () => {
  const result = await rt.persistUntouchedSuggestions("slot-a");
  assert.ok(["applied", "unchanged"].includes(result.status), JSON.stringify(result));
};
/** History rows as the app writes them for one session of `entry`. */
async function historyOf(entry, values) {
  await openSwapSession(entry, { sets: 1 });
  await logSet(1, values);
  const rows = rt.WorkoutDraft.toHistoryRows(reduceDraft(liveDraft(), "beginFinish"), "2026-10-03T11:00:00.000Z");
  return rows.map((row) => ({ ...row, session: "sess-own", date: "2026-10-03", created: "2026-10-03T10:00:00.000Z" }));
}

test("swap control: with nothing swapped, the logged set still coaches the next one", async () => {
  await openSwapSession(catalogNamed("Barbell bench press"));
  await logSet(1, { load: 100, reps: 8 });
  await persist();
  const next = coached(2);
  assert.equal(next.target.status, "recommended");
  assert.equal(Number(next.load), 100);
  assert.equal(Number(storedBy(2, /load/i)), 100);
});

for (const [from, to, first] of [
  ["Barbell bench press", "Barbell floor press", { load: 100, reps: 8 }],
  ["Dumbbell bench press", "Barbell floor press", { load: 40, reps: 8 }],
  ["Barbell bench press", "Yoke walk", { load: 100, reps: 8 }],
  ["Barbell bench press", "Side plank", { load: 100, reps: 8 }],
  ["Yoke walk", "Trap bar farmer’s carry", { load: 90, amount: 20 }],
  ["Side plank", "Forearm plank", { amount: 45 }],
]) {
  test(`swap: ${from} logged, then ${to}, is not coached from ${from}`, async () => {
    await openSwapSession(catalogNamed(from));
    await logSet(1, first);
    await persist();
    const logged = structuredClone(liveSet(1));
    const replacement = catalogNamed(to);
    assert.equal(await rt.applyCustomSub("slot-a", replacement.name, replacement.id), true);
    const check = (label) => {
      const next = coached(2);
      assert.equal(next.rec.prescription?.exerciseId ?? replacement.id, replacement.id, `${label}: recommendation`);
      assert.notEqual(next.target?.status, "recommended", `${label}: no history, no recommendation`);
      assert.equal(next.load, "", `${label}: shown load`);
      assert.equal(storedBy(2, /load/i), "", `${label}: stored load`);
      assert.deepEqual(liveSet(1), logged, `${label}: the logged set is untouched`);
    };
    check("after the swap");
    await persist();
    check("after persisting");
    await resume();
    await persist();
    check("after a resume");
  });
}

test("swap: the replacement's own history coaches the remaining sets", async () => {
  const floor = catalogNamed("Barbell floor press");
  const log = await historyOf(floor, { load: 60, reps: 8 });
  await openSwapSession(catalogNamed("Barbell bench press"), { log });
  await logSet(1, { load: 100, reps: 8 });
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  await persist();
  const next = coached(2);
  assert.equal(next.rec.prescription.exerciseId, floor.id);
  assert.equal(next.target.status, "recommended");
  assert.ok(Number(next.load) > 0 && Number(next.load) < 80, `own history, got ${next.load}`);
  assert.equal(storedBy(2, /load/i), next.load);
});

const PLAIN = { warmupSuggestions: false };
/** The load the lifter is offered for set `n`, everywhere it can reach them: nothing, or `load`. */
function assertOffered(n, load, label) {
  const got = coached(n);
  const planned = load === "" ? null : Number(load);
  assert.equal(got.rec.plannedLoad, planned, `${label}: planned load`);
  assert.equal(got.target.planned?.value ?? null, planned, `${label}: planned suggestion`);
  assert.equal(got.load, load, `${label}: shown and prefilled load`);
  const suggestion = rt.engineSetSuggestion(got.ex, n, got.rec, rt.hydrateWorkoutDraft());
  assert.equal(suggestion.src === "planned", load !== "", `${label}: suggestion source`);
  assert.equal(said("en", n).kind === "planned", load !== "", `${label}: cue`);
  const shelf = rt.focusShelfHtml(got.ex, got.rec, rt.hydrateWorkoutDraft(), rt.last(got.ex), { allDone: false, hasNext: false });
  assert.equal(/class="shelf__val">70</.test(shelf), load === "70", `${label}: shelf`);
}

test("swap: an unswapped lift is offered the program's planned load", async () => {
  await openSwapSession(catalogNamed("Barbell bench press"), { planned: 70, settings: PLAIN });
  await persist();
  assertOffered(1, "70", "unswapped");
  assert.equal(storedBy(1, /load/i), "70");
});

for (const [label, id] of [["a catalog movement", "Barbell floor press"], ["a custom movement", null]]) {
  test(`swap: a planned load does not follow to ${label}, and returns on swapping back`, async () => {
    await openSwapSession(catalogNamed("Barbell bench press"), { planned: 70, settings: PLAIN });
    await persist();
    assert.equal(storedBy(1, /load/i), "70", "control: the planned load was prefilled");
    const entry = id ? catalogNamed(id) : null;
    assert.equal(await rt.applyCustomSub("slot-a", entry?.name ?? "Garage press", entry?.id ?? null), true);
    const none = (when) => {
      assertOffered(1, "", when);
      // What the Log button writes first: the leftover value is cleared, never saved for the replacement.
      const carry = rt.lastSetCarry("slot-a", 1, coached(1).rec);
      for (const metric of liveSet(1).programmed.metrics.filter((item) => /load/i.test(item.semantic)))
        if (liveSet(1).edited.metrics[metric.id]) assert.equal(carry?.metrics[metric.id]?.value, "", `${when}: cleared on log`);
    };
    none("after the swap");
    await persist();
    none("after persisting");
    await resume();
    await persist();
    none("after a resume");

    await rt.applyPredefinedSub("slot-a", "");
    await persist();
    assertOffered(1, "70", "swapped back");
    assert.equal(storedBy(1, /load/i), "70");
  });
}

test("swap: a planned load already saved on a swapped draft is not offered", async () => {
  const floor = catalogNamed("Barbell floor press");
  await openSwapSession(catalogNamed("Barbell bench press"), { planned: 70, settings: PLAIN });
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  // A draft swapped before the fix: the planned load was acknowledged into the replacement's untouched set.
  const metric = liveSet(1).programmed.metrics.find((item) => /load/i.test(item.semantic));
  await rt.WorkoutSession.dispatch("refreshUntouchedSuggestions", { sourceRevision: liveDraft().revision,
    updates: [{ exerciseInstanceId: "slot-a", setId: liveSet(1).setId, fields: { metrics: { [metric.id]: "70" } } }] });
  await resume();
  assert.equal(storedBy(1, /load/i), "70", "control");
  assertOffered(1, "", "old draft");
  assert.equal(rt.lastSetCarry("slot-a", 1, coached(1).rec).metrics[metric.id].value, "");
});

test("swap: with a planned load, the replacement's own history gives its own load", async () => {
  const floor = catalogNamed("Barbell floor press");
  const log = await historyOf(floor, { load: 60, reps: 8 });
  await openSwapSession(catalogNamed("Barbell bench press"), { planned: 70, log, settings: PLAIN });
  await persist();
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  const check = (label) => {
    const got = coached(1);
    assert.equal(got.rec.plannedLoad, null, label);
    assert.equal(got.target.status, "recommended", label);
    assert.ok(Number(got.load) > 0 && Number(got.load) < 70, `${label}: own history, got ${got.load}`);
    return got.load;
  };
  check("before persisting");
  // A planned load already sitting in the replacement's untouched set gives way to its own suggestion.
  const metric = liveSet(1).programmed.metrics.find((item) => /load/i.test(item.semantic));
  await rt.WorkoutSession.dispatch("refreshUntouchedSuggestions", { sourceRevision: liveDraft().revision,
    updates: [{ exerciseInstanceId: "slot-a", setId: liveSet(1).setId, fields: { metrics: { [metric.id]: "70" } } }] });
  const shown = check("with the old value stored");
  assert.equal(Number(rt.lastSetCarry("slot-a", 1, coached(1).rec).metrics[metric.id].value), Number(shown),
    "and it is what Log writes");
  await persist();
  assert.equal(storedBy(1, /load/i), check("after persisting"));
});

test("swap: a value logged on the replacement carries to its next set, and swapping back restores the original", async () => {
  const bench = catalogNamed("Barbell bench press"), floor = catalogNamed("Barbell floor press");
  await openSwapSession(bench, { sets: 4 });
  await logSet(1, { load: 100, reps: 8 });
  await persist();
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  await logSet(2, { load: 55, reps: 9 });
  await persist();
  const third = coached(3);
  assert.equal(Number(third.load), 55);
  assert.equal(Number(storedBy(3, /load/i)), 55);
  assert.equal(rt.engineSetSuggestion(third.ex, 3, third.rec, rt.hydrateWorkoutDraft()).src, "session-hold",
    "the move is read against the replacement's set, not the bench set");

  await rt.applyPredefinedSub("slot-a", "");
  await persist();
  const back = coached(3);
  assert.equal(back.rec.prescription.exerciseId, bench.id);
  assert.equal(Number(back.load), 100, "the original's own logged set coaches it again");
  assert.equal(Number(storedBy(3, /load/i)), 100);
});

test("swap: the move label ignores the swapped-out set", async () => {
  const floor = catalogNamed("Barbell floor press");
  const log = await historyOf(floor, { load: 60, reps: 8 });
  await openSwapSession(catalogNamed("Barbell bench press"), { log });
  await logSet(1, { load: 100, reps: 8 });
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  const next = coached(2);
  assert.equal(rt.engineSetSuggestion(next.ex, 2, next.rec, rt.hydrateWorkoutDraft()).src, "base");
});

test("swap: two swaps in a row use only the last movement", async () => {
  const floor = catalogNamed("Barbell floor press"), dumbbell = catalogNamed("Dumbbell bench press");
  await openSwapSession(catalogNamed("Barbell bench press"), { sets: 4 });
  await logSet(1, { load: 100, reps: 8 });
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  await logSet(2, { load: 55, reps: 9 });
  await persist();
  await rt.applyCustomSub("slot-a", dumbbell.name, dumbbell.id);
  await persist();
  const next = coached(3);
  assert.equal(next.rec.prescription.exerciseId, dumbbell.id);
  assert.equal(next.load, "");
  assert.equal(storedBy(3, /load/i), "");
});

test("swap: a custom movement as replacement, with and without its own metrics", async () => {
  const bench = catalogNamed("Barbell bench press");
  for (const [id, definitions] of [["custom-own", rt.rawMetricDefinitions(bench.id)], ["custom-slot", []]]) {
    await openSwapSession(bench);
    const state = globalThis.window.__repforgeWorkoutDraft.state();
    state.customExercises.push({ id, name: id, namePt: id, custom: true, primary: "Chest", secondary: "",
      metricDefinitions: structuredClone(definitions) });
    await logSet(1, { load: 100, reps: 8 });
    assert.equal(await rt.applyCustomSub("slot-a", id, id), true);
    await persist();
    assert.equal(coached(2).load, "", id);
    assert.equal(storedBy(2, /load/i), "", id);
  }
});

test("swap: a swap with no program of its own keeps the original's composition but not its evidence", async () => {
  await openSwapSession(catalogNamed("Barbell bench press"), { sets: 4 });
  await logSet(1, { load: 100, reps: 8 });
  assert.equal(await rt.applyCustomSub("slot-a", "Garage press", null), true);
  assert.equal(coached(2).load, "");
  await persist();
  assert.equal(storedBy(2, /load/i), "");
  await logSet(2, { load: 30, reps: 8 });
  await persist();
  assert.equal(Number(coached(3).load), 30, "a set logged on it carries");
});

test("swap: a manual program's untyped Save takes nothing from the swapped-out set", async () => {
  const floor = catalogNamed("Barbell floor press");
  await openSwapSession(catalogNamed("Barbell bench press"), { manual: true });
  await logSet(1, { load: 100, reps: 8 });
  assert.equal(coached(2).load, "100", "control: before the swap the set above carries");
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  const next = coached(2);
  assert.equal(next.load, "");
  assert.notEqual(next.reps, "8", "the reps do not carry either");
  assert.equal(rt.lastSetCarry("slot-a", 2, next.rec), null, "an untyped Save has nothing to write");
});

test("swap: ramp sets stay as logged and do not shift the replacement's sets", async () => {
  const floor = catalogNamed("Barbell floor press");
  await openSwapSession(catalogNamed("Barbell bench press"));
  const first = liveSet(1);
  await send("insertSet", { beforeSetId: first.setId, setId: "ramp-a", role: "warmup", origin: "ramp",
    programmed: first.programmed, edited: first.edited });
  await logSet(1, { load: 40, reps: 8 });
  await logSet(2, { load: 100, reps: 8 });
  await persist();
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  await persist();
  const next = coached(3);
  assert.equal(next.rec.prescription.exerciseId, floor.id);
  assert.equal(next.load, "");
});

test("swap: correcting a swapped-out set does not make it the replacement's evidence", async () => {
  const floor = catalogNamed("Barbell floor press");
  await openSwapSession(catalogNamed("Barbell bench press"));
  await logSet(1, { load: 100, reps: 8 });
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  await send("uncommitSet", { setId: liveSet(1).setId, correct: true });
  await logSet(1, { load: 102.5, reps: 8 });
  await persist();
  assert.equal(liveSet(1).performed.displayName, "Barbell bench press");
  assert.equal(coached(2).load, "");
  assert.equal(storedBy(2, /load/i), "");
});

test("swap: after every set is logged, the replacement is coached as itself", async () => {
  const floor = catalogNamed("Barbell floor press");
  await openSwapSession(catalogNamed("Barbell bench press"), { sets: 1 });
  await logSet(1, { load: 100, reps: 8 });
  await rt.applyCustomSub("slot-a", floor.name, floor.id);
  const state = globalThis.window.__repforgeWorkoutDraft.state();
  const rec = rt.recommendation(rt.sessionExercise(rt.makeProgram(state.program, null, state.programMeta).find("slot-a")));
  assert.equal(rec.prescription.exerciseId, floor.id);
  assert.notEqual(rec.targetSets[0].status, "recommended");
});

/* ---- The cue for sets without a rep count (2026-12-23) ---- */
const DICTIONARIES = Object.fromEntries(["en", "pt"].map((lang) =>
  [lang, JSON.parse(readFileSync(join(import.meta.dirname, `../i18n-${lang}.json`), "utf8"))]));

/** The cue, its block, the line under the name and Today's table cell for set `n`, in one language. */
function said(lang, n = 1) {
  const state = globalThis.window.__repforgeWorkoutDraft.state();
  globalThis.__dictionary = DICTIONARIES[lang];
  try {
    const ex = rt.sessionExercise(rt.makeProgram(state.program, null, state.programMeta).find("slot-a"));
    const rec = rt.recommendation(ex), draft = rt.hydrateWorkoutDraft();
    const cue = rt.focusCue(ex, n, rec, draft, rt.last(ex), false);
    return {
      kind: cue.kind, head: cue.headHtml.replace(/<[^>]+>/g, ""), sub: cue.sub,
      block: rt.focusCueBlockHtml(ex, n, rec, cue, { peek: false, name: ex.name, draft }),
      meta: rt.focusExMeta(ex), today: rt.TodayUi.rxTargetText(ex, rec),
      editing: rt.focusCue(ex, n, rec, draft, rt.last(ex), true).kind,
    };
  } finally {
    delete globalThis.__dictionary;
  }
}
/** `rows` are [head, subline, meta] per language. */
function assertCue(n, rows) {
  for (const [lang, [head, sub, meta]] of Object.entries(rows)) {
    const got = said(lang, n);
    assert.deepEqual([got.head, got.sub, got.meta, got.today], [head, sub, meta, meta], lang);
    assert.ok(!got.block.includes("fx-cue__evidence") && !got.block.includes("data-why"), `${lang}: no evidence, no Why link`);
    assert.equal(got.editing, "edit", `${lang}: editing a saved set keeps its cue`);
  }
}

test("cue: a timed set with no target asks for the time", async () => {
  await openSwapSession(catalogNamed("Side plank"));
  assertCue(1, { en: ["Log your time", "", "3 sets"], pt: ["Registre seu tempo", "", "3 séries"] });
});

test("cue: real targets are listed with their labels and units, in the lifter's unit", async () => {
  await openSwapSession(catalogNamed("Forearm plank"), { targets: { durationSeconds: 45 } });
  assertCue(1, { en: ["Your targets", "Time 45 s", "3 sets · Time 45 s"], pt: ["Suas metas", "Tempo 45 s", "3 séries · Tempo 45 s"] });
  // Today draws the same cell before any workout is open.
  rt.setActiveWorkoutDraft(null);
  const state = globalThis.window.__repforgeWorkoutDraft.state();
  const ex = rt.makeProgram(state.program, null, state.programMeta).find("slot-a");
  assert.ok(rt.TodayUi.rxTargetText(ex, rt.recommendation(ex)).includes("focus.metric.duration_seconds"));
  const loaded = { loadKg: 100, distanceShortMeters: 20 };
  await openSwapSession(catalogNamed("Goblet carry"), { targets: loaded });
  assertCue(1, {
    en: ["Your targets", "Load 100 kg · Distance 20 m", "3 sets · Load 100 kg · Distance 20 m"],
    pt: ["Suas metas", "Carga 100 kg · Distância 20 m", "3 séries · Carga 100 kg · Distância 20 m"],
  });
  for (const [lang, rows] of [
    ["en", ["Your targets", "Load 220.46 lb · Distance 20 m", "3 sets · Load 220.46 lb · Distance 20 m"]],
    ["pt", ["Suas metas", "Carga 220,46 lb · Distância 20 m", "3 séries · Carga 220,46 lb · Distância 20 m"]],
  ]) {
    await openSwapSession(catalogNamed("Goblet carry"), { targets: loaded, settings: { unit: "lb", lang } });
    assertCue(1, { [lang]: rows });
  }
});

test("cue: a set with a load and no target asks for the load, whatever was lifted before", async () => {
  const carry = catalogNamed("Goblet carry");
  const log = await historyOf(carry, { load: 40, amount: 20 });
  await openSwapSession(carry, { log });
  assertCue(1, { en: ["Pick your load", "", "3 sets"], pt: ["Escolha sua carga", "", "3 séries"] });
});

test("cue: after a logged set and a swap to a movement without reps, the old range and load are gone", async () => {
  await openSwapSession(catalogNamed("Barbell bench press"), { planned: 100 });
  await logSet(1, { load: 100, reps: 8 });
  const plank = catalogNamed("Side plank");
  await rt.applyCustomSub("slot-a", plank.name, plank.id);
  assertCue(2, { en: ["Log your time", "", "3 sets"], pt: ["Registre seu tempo", "", "3 séries"] });
  const carry = catalogNamed("Goblet carry");
  await rt.applyCustomSub("slot-a", carry.name, carry.id);
  assertCue(2, { en: ["Pick your load", "", "3 sets"], pt: ["Escolha sua carga", "", "3 séries"] });
});

test("cue: a rep movement in a slot without a rep range", async () => {
  await openSwapSession(catalogNamed("Side plank"));
  await logSet(1, { amount: 45 });
  const bench = catalogNamed("Barbell bench press");
  await rt.applyCustomSub("slot-a", bench.name, bench.id);
  assertCue(2, { en: ["Pick your load", "", "3 sets"], pt: ["Escolha sua carga", "", "3 séries"] });
  const bare = rt.catalogSnapshot.exercises.find((entry) =>
    (rt.rawMetricDefinitions(entry.id) || []).map((metric) => metric.semantic).join() === "reps");
  await rt.applyCustomSub("slot-a", bare.name, bare.id);
  assertCue(2, { en: ["Log your reps", "", "3 sets"], pt: ["Registre suas repetições", "", "3 séries"] });
});

test("cue: a movement with a rep range keeps its cue and line", async () => {
  await openSwapSession(catalogNamed("Barbell bench press"));
  const got = said("en", 1);
  assert.notEqual(got.kind, "norep");
  assert.ok(got.meta.includes("6–10"), got.meta);
  assert.ok(got.today.includes("×"), got.today);
});

test("cue: every catalog movement without reps and without a load records time", () => {
  const bare = [];
  for (const entry of rt.catalogSnapshot.exercises) {
    const semantics = (rt.rawMetricDefinitions(entry.id) || []).map((metric) => metric.semantic);
    if (!semantics.length || semantics.some((semantic) => repsOf(semantic) || /load|assistance/i.test(semantic))) continue;
    bare.push({ name: entry.name, timed: semantics.some((semantic) => /^duration/.test(semantic)) });
  }
  assert.ok(bare.length > 0);
  assert.deepEqual(bare.filter((item) => !item.timed), []);
});

/* ---- Time and Distance in the set table (2026-12-24) ---- */
const AMOUNT_SEMANTIC = /^(duration|distance)/;
const semanticsOf = (entry) => (rt.rawMetricDefinitions(entry.id) || []).map((metric) => metric.semantic);
const compositionOf = (entry) => semanticsOf(entry).join("+");
/** The table's two value columns, worked out from the catalog's semantic names alone. */
function expectedColumns(semantics) {
  const has = (pattern) => semantics.some((semantic) => pattern.test(semantic));
  const time = has(/^duration/), distance = has(/^distance/);
  if (has(/^reps/) || !(time || distance)) return ["load", "reps"];
  if (time && distance) return ["time", "distance"];
  return [has(/load|assistance/i) ? "load" : null, time ? "time" : "distance"];
}
/** The live card's ledger in one language: its header markup and its rows' markup. */
function ledger(lang = "en") {
  const state = globalThis.window.__repforgeWorkoutDraft.state();
  globalThis.__dictionary = DICTIONARIES[lang];
  try {
    const ex = rt.sessionExercise(rt.makeProgram(state.program, null, state.programMeta).find("slot-a"));
    const rec = rt.recommendation(ex), draft = rt.hydrateWorkoutDraft(), prev = rt.last(ex);
    const rows = rt.focusLedgerRowsHtml(ex, rec, draft, prev, { peek: false });
    const deck = rt.focusDeckHtml(ex, rec, draft, prev, { fl: [ex], at: 0 });
    return { head: deck.match(/<div class="ledgerline__head">.*?<\/span><\/div>/)[0], rows };
  } finally {
    delete globalThis.__dictionary;
  }
}
/** Row `n` (1-based) of the rows markup, whether it is a logged button or an open row. */
const rowOf = (rows, n) => rows.split(/(?=<(?:button type="button"|div) class="ledgerline(?: |"))/).filter(Boolean)[n - 1];
/** The first catalog movement made of exactly these metric semantics, in any order. */
const catalogWith = (...semantics) => {
  const wanted = [...semantics].sort().join();
  const entry = rt.catalogSnapshot.exercises.find((item) => semanticsOf(item).sort().join() === wanted);
  assert.ok(entry, `a catalog movement with ${wanted}`);
  return entry;
};
/** A movement covered for both time and distance. */
const rowing = () => catalogWith("durationSeconds", "distanceLongMeters");
/** Types a rep set's load (or assistance) and reps, then logs it. */
async function logRepSet(n) {
  const { setId, programmed } = liveSet(n);
  for (const metric of programmed.metrics)
    await send("editMetricValue", { setId, metricId: metric.id, value: repsOf(metric.semantic) ? "8" : "40" });
  await send("completeSet", { setId, completedAt: `2026-10-05T10:0${n}:00.000Z`, prefill: { field: "rir", value: "2" } });
}
const textOf = (html) => html.replace(/<span class="visually-hidden">.*?<\/span>/g, "").replace(/<[^>]+>/g, "|")
  .split("|").map((part) => part.replace(/ /g, " ")).filter((part) => part.trim()).join("");
/** The text of each value column (effort last) of a row or header. */
const columnsOf = (html) => html.match(/<span class="ledgerline__vals[^"]*">.*<\/span>/)[0]
  .split(/(?=<span class="fx-col)/).slice(1).map(textOf);
const rowColumns = (rows, n) => columnsOf(rowOf(rows, n).split(/<small|<\/button>/)[0]);
const nameLine = (rows, n) => textOf(rowOf(rows, n).match(/<small class="ledgerline__prev">(.*?)<\/small>/)?.[1] ?? "");

test("ledger: every catalog movement gets the columns its metrics ask for", async () => {
  await openSwapSession(catalogNamed("Barbell bench press"));
  const base = liveDraft();
  const titles = { load: "kg", reps: "reps", time: "Time", distance: "Distance" };
  const groups = { reps: 0, amount: 0, none: 0 };
  for (const entry of rt.catalogSnapshot.exercises) {
    const semantics = semanticsOf(entry);
    if (!semantics.length) { groups.none++; continue; }
    const amount = !semantics.some((semantic) => /^reps/.test(semantic)) && semantics.some((semantic) => AMOUNT_SEMANTIC.test(semantic));
    groups[amount ? "amount" : "reps"]++;
    const swapped = swapTo(base, "slot-a", entry);
    assert.ok(!rt.WorkoutDraft.isDomainError(swapped), entry.name);
    rt.setActiveWorkoutDraft(swapped);
    const { head } = ledger();
    const expected = expectedColumns(semantics).map((kind) => kind ? titles[kind] : "");
    assert.deepEqual(columnsOf(head).slice(0, 2), expected, `${entry.name}: ${semantics.join("+")}`);
    assert.equal(head.includes("ledgerline__vals--metrics"), amount, entry.name);
  }
  assert.deepEqual(groups, { reps: 1275, amount: 67, none: 3 });
});

/* The markup of a rep table, header and first two rows, as it was drawn before time and distance had columns. */
const REP_HEAD = '<div class="ledgerline__head"><span>Set</span><span class="ledgerline__vals"><span class="fx-col">kg</span><span class="fx-col">reps</span><span class="fx-col">Left</span></span></div>';
const LOADED_ROWS = '<button type="button" class="ledgerline" data-ldone data-editex="slot-a" data-editn="1" aria-label="Edit set 1"><span class="ledgerline__idx"><span class="fx-check" aria-hidden="true"></span></span><span class="ledgerline__vals"><span class="fx-col" data-lv="load">40</span><span class="fx-col" data-lv="reps">8</span><span class="fx-col" data-lv="rir">2</span></span></button><div class="ledgerline ledgerline--open" data-lrow="2"><span class="ledgerline__idx" data-state-mark>2</span><span class="ledgerline__vals"><span class="fx-col is-soft" data-lv="load">40</span><span class="fx-col is-soft" data-lv="reps">8</span><span class="fx-col is-soft" data-lv="rir">2</span></span></div>';
const BARE_ROWS = '<button type="button" class="ledgerline" data-ldone data-editex="slot-a" data-editn="1" aria-label="Edit set 1"><span class="ledgerline__idx"><span class="fx-check" aria-hidden="true"></span></span><span class="ledgerline__vals"><span class="fx-col" data-lv="load">—</span><span class="fx-col" data-lv="reps">8</span><span class="fx-col" data-lv="rir">2</span></span></button><div class="ledgerline ledgerline--open" data-lrow="2"><span class="ledgerline__idx" data-state-mark>2</span><span class="ledgerline__vals"><span class="fx-col is-soft" data-lv="load">—</span><span class="fx-col is-soft" data-lv="reps">8</span><span class="fx-col is-soft" data-lv="rir">2</span></span></div>';
const REP_ROWS = {
  "loadKg+reps": LOADED_ROWS,
  "loadKg+repsPerSide": LOADED_ROWS,
  "persistentLoadPerSideKg+repsPerSide": LOADED_ROWS,
  "reps": BARE_ROWS,
  "reps+assistanceKg": LOADED_ROWS,
  "reps+loadPerSideKg": LOADED_ROWS,
  "repsPerSide": BARE_ROWS,
  "repsPerSide+loadPerSideKg": LOADED_ROWS,
};
const repRows = async () => {
  const compositions = new Map();
  for (const entry of rt.catalogSnapshot.exercises)
    if (semanticsOf(entry).some((semantic) => /^reps/.test(semantic)) && !compositions.has(compositionOf(entry)))
      compositions.set(compositionOf(entry), entry);
  const out = {};
  for (const [composition, entry] of compositions) {
    await openSwapSession(entry, { sets: 2 });
    await logRepSet(1);
    out[composition] = ledger();
  }
  return out;
};

test("ledger: rep tables keep their markup", async () => {
  const drawn = await repRows();
  if (process.env.PRINT_REP_LEDGERS) console.log(JSON.stringify(drawn));
  assert.deepEqual(Object.keys(drawn).sort(), Object.keys(REP_ROWS).sort());
  for (const [composition, got] of Object.entries(drawn)) {
    assert.equal(got.head, REP_HEAD, composition);
    assert.equal(got.rows, REP_ROWS[composition], composition);
  }
});

test("ledger: a logged time or distance is in its row, and the open row follows the field", async () => {
  await openSwapSession(catalogNamed("Forearm plank"), { targets: { durationSeconds: 45 } });
  let { rows } = ledger();
  assert.deepEqual(rowColumns(rows, 1).slice(0, 2), ["", "45 s"], "the target stands until a value is given");
  assert.ok(rowOf(rows, 1).includes('<span class="visually-hidden">Time: </span><span data-lv="time">45 s</span>'), rowOf(rows, 1));
  await logSet(1, { amount: 50 });
  ({ rows } = ledger());
  assert.deepEqual(rowColumns(rows, 1).slice(0, 2), ["", "50 s"]);
  assert.deepEqual(rowColumns(rows, 2).slice(0, 2), ["", "50 s"], "carried to the set still to do");

  await openSwapSession(rowing());
  ({ rows } = ledger());
  assert.deepEqual(rowColumns(rows, 1).slice(0, 2), ["—", "—"]);
  await logSet(1, { amount: 1800 });
  assert.deepEqual(rowColumns(ledger().rows, 1).slice(0, 2), ["1800 s", "1800 m"]);

  await openSwapSession(catalogNamed("Goblet carry"));
  const metric = liveSet(1).programmed.metrics.find((item) => item.unit === "metres");
  const removed = [];
  const column = { classList: { remove: (name) => removed.push(name) } };
  const cell = { textContent: "—", classList: { remove() {} }, closest: (selector) => selector === ".fx-col" ? column : null };
  let asked = "";
  const card = { querySelector: (selector) => { asked = selector; return cell; } };
  const field = { dataset: { metric: metric.id, set: "slot-a_1" }, classList: { remove() {}, contains: () => false }, querySelector: () => null };
  const input = { value: "40", closest: (selector) => selector === ".shelf__field" ? field : selector === ".exercise" ? card : null };
  rt.syncShelfField(input);
  assert.equal(asked, '.ledgerline--open [data-lv="distance"]');
  assert.equal(cell.textContent, "40 m");
  assert.deepEqual(removed, ["is-soft"]);
  input.value = "";
  rt.syncShelfField(input);
  assert.equal(cell.textContent, "—");
});

test("ledger: after a swap an earlier set keeps its own words and names its movement", async () => {
  const bench = catalogNamed("Barbell bench press"), plank = catalogNamed("Side plank");
  await openSwapSession(bench);
  await logSet(1, { load: 100, reps: 8 });
  await rt.applyCustomSub("slot-a", plank.name, plank.id);
  let { head, rows } = ledger();
  assert.deepEqual(columnsOf(head).slice(0, 2), ["", "Time"]);
  assert.ok(rowOf(rows, 1).includes('<span class="fx-col fx-col--own"><span data-lv="load">100</span> kg × <span data-lv="reps">8</span></span>'), rowOf(rows, 1));
  assert.equal(nameLine(rows, 1), bench.name);
  assert.equal(nameLine(rows, 2), "");
  await send("uncommitSet", { setId: liveSet(1).setId, correct: true });
  ({ head, rows } = ledger());
  assert.deepEqual(columnsOf(head).slice(0, 2), ["", "Time"], "correcting the old set leaves the header");
  assert.ok(rowOf(rows, 1).includes('<span data-lv="load">100</span> kg × <span data-lv="reps">8</span>'), rowOf(rows, 1));
  assert.equal(nameLine(rows, 1), bench.name);

  await openSwapSession(plank);
  await logSet(1, { amount: 45 });
  await rt.applyCustomSub("slot-a", bench.name, bench.id);
  ({ head, rows } = ledger());
  assert.deepEqual(columnsOf(head).slice(0, 2), ["kg", "reps"]);
  assert.equal(rowColumns(rows, 1)[0], "45 s");
  assert.equal(nameLine(rows, 1), plank.name);

  await openSwapSession(bench, { settings: { unit: "lb" } });
  await send("editMetricValue", { setId: liveSet(1).setId, metricId: liveSet(1).programmed.metrics.find((item) => item.semantic === "loadKg").id, value: "100" });
  await send("editMetricValue", { setId: liveSet(1).setId, metricId: liveSet(1).programmed.metrics.find((item) => item.semantic === "reps").id, value: "7" });
  // Partials go on a zero the lifter gave: the zero first, then the count.
  await send("setNumericEffort", { setId: liveSet(1).setId, value: "0", partialReps: 0 });
  await send("setNumericEffort", { setId: liveSet(1).setId, value: "0", partialReps: 2 });
  await send("completeSet", { setId: liveSet(1).setId, completedAt: "2026-10-05T10:01:00.000Z" });
  await rt.applyCustomSub("slot-a", plank.name, plank.id);
  assert.equal(rowColumns(ledger().rows, 1)[0], "220.46 lb × 7+2");

  for (const [from, first, expected] of [
    ["Goblet carry", { load: 24, amount: 40 }, "24 kg × 40 m"],
    [rowing().name, { amount: 1800 }, "1800 s · 1800 m"],
    [catalogWith("reps").name, { reps: 12 }, "12 reps"],
    [catalogWith("loadKg", "durationSeconds").name, { load: 20, amount: 45 }, "20 kg × 45 s"],
  ]) {
    await openSwapSession(catalogNamed(from));
    await logSet(1, first);
    const to = from === "Goblet carry" || from === rowing().name ? bench : plank;
    await rt.applyCustomSub("slot-a", to.name, to.id);
    assert.equal(rowColumns(ledger().rows, 1)[0], expected, from);
  }
});

test("ledger: the previous-set line states each composition without reps in its own figures", async () => {
  const compositions = new Map();
  for (const entry of rt.catalogSnapshot.exercises) {
    const semantics = semanticsOf(entry);
    if (semantics.some((semantic) => AMOUNT_SEMANTIC.test(semantic)) && !compositions.has(compositionOf(entry)))
      compositions.set(compositionOf(entry), entry);
  }
  for (const [composition, entry] of compositions) {
    const log = await historyOf(entry, { load: 20, amount: 45 });
    await openSwapSession(entry, { log });
    for (const [lang, word] of [["en", "last "], ["pt", "antes "]]) {
      const line = nameLine(ledger(lang).rows, 1);
      assert.ok(line.startsWith(word), `${composition} ${lang}: ${line}`);
      assert.ok(!line.includes("{") && !/(^| )0 /.test(line), `${composition} ${lang}: ${line}`);
      assert.ok(line.includes("45 "), `${composition} ${lang}: ${line}`);
    }
  }
  const lineFor = async (name, values, lang, settings) => {
    const entry = catalogNamed(name);
    const log = await historyOf(entry, values);
    await openSwapSession(entry, { log, settings });
    return nameLine(ledger(lang).rows, 1).replace(/ · [^·]*$/, "");
  };
  // Two figures, or a figure per side, read under the values; one plain figure stays beside them.
  for (const [name, values, long] of [["Side plank", { amount: 45 }, true], ["Forearm plank", { amount: 45 }, false], ["Goblet carry", { load: 24, amount: 40 }, true]]) {
    const entry = catalogNamed(name);
    await openSwapSession(entry, { log: await historyOf(entry, values) });
    assert.equal(ledger().rows.includes("ledgerline__prevset--long"), long, name);
  }
  assert.equal(await lineFor("Side plank", { amount: 45 }, "en"), "last 45 s per side");
  assert.equal(await lineFor("Goblet carry", { load: 95, amount: 40 }, "pt"), "antes 95 kg × 40 m");
  assert.equal(await lineFor(rowing().name, { amount: 1800 }, "en"), "last 1800 s · 1800 m");
  assert.equal(await lineFor("Goblet carry", { load: 100, amount: 100 }, "en", { unit: "lb" }), "last 220.46 lb × 100 m");
});
