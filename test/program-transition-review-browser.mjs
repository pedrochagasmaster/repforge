#!/usr/bin/env node
import { openProgressPage } from "./browser.mjs";
/**
 * Plan 067 block-end Review transitions through the production UI.
 *
 * A generated program reaches the end of its block; each Review change
 * (reduce volume, fewer days, recovery week) is previewed, confirmed by its
 * proposal hash, and committed as a new block whose ProgramDefinition is the
 * derived successor. A set-count edit made in the installed program editor
 * leaves every later change confirmable (#344), and survives a fewer-days
 * regeneration, named in the preview and present in the committed
 * successor. Each successor's program structure names its own training
 * days, so the installed editor lists them and saves an edit after a
 * fewer-days or shorter-sessions regeneration; an install whose successor
 * already kept a stale day list heals on load (#388). An install whose
 * durable rows already carry the editor's
 * leaked prescription copy still confirms a change without a reset. A
 * proposal made stale by another tab is refused with the
 * program unchanged, and a Build program's schedule repair stages guided
 * editing instead of regenerating. The fewer-days regeneration runs in the
 * program engine's worker (#353).
 */
import { readFileSync } from "node:fs";
import { SHEET, applyInstalledEditor, cancelInstalledEditor, closeEditorSheet, editorSettled, openExerciseSheet, openInstalledEditor, sheetTap, showEditorDay } from "./fixtures/installed-editor.mjs";
import { isWeightRepsSlot, metricLogRow } from "./fixtures/history-metric-rows.mjs";
import { launchChromium, waitForAppBoot } from "./browser.mjs";
import { finishEarly } from "./fixtures/focus-workout.mjs";
import { holdLock } from "./lib/locks.mjs";
import { STATE_WRITE_LOCK } from "./lib/storage-names.mjs";
import { createChecker } from "./lib/check.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const DATA = new URL("../plans/067/data/", import.meta.url);
const gym = JSON.parse(readFileSync(new URL("gym.json", DATA), "utf8"));
const observations = JSON.parse(readFileSync(new URL("programs.json", DATA), "utf8"));
const catalog = JSON.parse(readFileSync(new URL("app_file.json", DATA), "utf8"));
const EN = JSON.parse(readFileSync(new URL("../i18n-en.json", import.meta.url), "utf8"));
const PT = JSON.parse(readFileSync(new URL("../i18n-pt.json", import.meta.url), "utf8"));
const ptDayName = (name) => PT[Object.keys(EN).find((key) => key.startsWith("program.split_day.") && EN[key] === name)];
const observedIds = [...new Set(Object.values(observations).flatMap((program) =>
  program.days.flatMap((day) => day.exercises.map((entry) => entry.exerciseId))))];
const REQUEST = {
  goal: "hypertrophy", experience: "intermediate", daysPerWeek: 4, timeCeilingMinutes: 90,
  gymProfile: { equipmentIds: gym.equipment.map((entry) => entry.equipmentId) },
  competencyAnswers: {
    pullups10: null, pullups5: null, pushups15: null, inclineBarbell10: null,
    overheadPress10: null, bodyweightDips10: null, benchPress10: null,
  },
  movementConfirmations: Object.fromEntries(observedIds.map((id) =>
    [id, [...catalog.exercises.find((entry) => entry.id === id).preconditions]])),
  emphasisMuscleIds: [], deprioritizedMuscleIds: [], excludedExerciseIds: [], excludedMuscleIds: [],
  preferredExerciseIds: [], split: "auto", periodization: "static", cycles: 7, deloadCycles: [],
};
const DAY = 86400000;
let now = Date.parse("2026-03-02T09:00:00.000Z");

const { check, failures, finish } = createChecker("P067 Review result");

const state = (page) => page.evaluate(() => window.__repforgeWorkoutDraft.state());
const flush = (page) => page.evaluate(() => window.__repforgeStorage?.flush?.());
const training = (definition) => definition.days.filter((day) => day.kind === "training");
const slots = (definition) => training(definition).flatMap((day) => day.slots);
const firstCycleSets = (definition) => new Map(slots(definition).map((slot) =>
  [slot.id, { role: slot.role, sets: slot.prescriptionsByCycle[0].sets.length }]));

async function replicas(page) {
  return page.evaluate(async () => {
    const local = JSON.parse(localStorage.getItem("repforge_v1") || "null");
    const idb = await new Promise((resolve) => {
      const open = indexedDB.open("repforge");
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        const read = open.result.transaction("kv").objectStore("kv").get("repforge_v1");
        read.onsuccess = () => { open.result.close(); resolve(read.result ?? null); };
        read.onerror = () => { open.result.close(); resolve(null); };
      };
    });
    return { local, idb: typeof idb === "string" ? JSON.parse(idb) : idb };
  });
}

async function advanceTo(page, time) {
  now = time;
  await page.clock.setFixedTime(new Date(now));
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
}

async function finishBlock(page) {
  const { programMeta } = await state(page);
  await advanceTo(page, Date.parse(`${programMeta.started}T09:00:00.000Z`) + (programMeta.mesocycleLengthWeeks * 7 + 1) * DAY);
}

async function openReview(page) {
  if (await page.locator("#settings.view.active").count()) await page.locator("#settingsBack").click();
  await page.locator('nav button[data-view="stats"]').click();
  await openProgressPage(page, "review");
  await page.locator("#reviewPanel").waitFor({ state: "visible" });
}

// Program → Edit → the first exercise's sheet → Weeks → the current week's
// `+` → Apply, through the production editor (Plan 074). Returns the slot and
// its set count for the week the edit was made in.
async function addSetInEditor(page) {
  if (await page.locator("#settings.view.active").count()) await page.locator("#settingsBack").click();
  await page.locator('nav button[data-view="program"]').click();
  await page.locator("#program.view.active").waitFor({ state: "visible" });
  await openInstalledEditor(page);
  // A regenerated week can list empty days first: use the first day with a row.
  let rowId = null;
  for (const tab of await page.locator('#programEditor [data-role="day-tab"]').all()) {
    await tab.click();
    rowId = await page.locator('#programEditor [data-role="exercise-row"]').first().getAttribute("data-id").catch(() => null);
    if (rowId) break;
  }
  if (!rowId) throw new Error("the installed editor shows no exercise");
  const cycleIndex = await page.evaluate(() => window.__repforgeMesocycleWeek?.()?.current || 1);
  const before = await page.evaluate(({ id, cycle }) => {
    const definition = window.__repforgeWorkoutDraft.state().programMeta.programDefinition;
    const row = window.__repforgeWorkoutDraft.state().program.find((entry) => entry.id === id);
    const slot = definition.days.flatMap((day) => day.slots || []).find((candidate) => candidate.id === (row?.slotId || id));
    return slot?.prescriptionsByCycle.find((entry) => entry.cycleIndex === cycle)?.sets.length;
  }, { id: rowId, cycle: cycleIndex });
  await openExerciseSheet(page, rowId);
  await page.locator(`${SHEET} [data-role="weeks-open"]`).click();
  await page.locator(`${SHEET} [data-role="week-row"][data-cycle-index="${cycleIndex}"]`).click();
  await sheetTap(page, `[data-role="week-sets"][data-cycle-index="${cycleIndex}"][data-delta="1"]`);
  await closeEditorSheet(page);
  await page.locator("#programEditDone").click();
  // Apply either saves and closes the editor or keeps it open with an error.
  await page.waitForFunction(() => document.querySelector("#programEditorWrap")?.classList.contains("is-hidden") ||
    /Fix the highlighted values/.test(document.querySelector("#programEditorWrap")?.innerText || ""));
  if (!await page.evaluate(() => document.querySelector("#programEditorWrap")?.classList.contains("is-hidden")))
    throw new Error("the installed editor refused Apply: Fix the highlighted values before continuing.");
  await flush(page);
  const row = (await state(page)).program.find((entry) => entry.id === rowId);
  return { slotId: row.slotId || row.id, movement: row.name, cycleIndex, sets: before + 1 };
}

// Program → Edit lists exactly the active definition's training days, in
// order, each with its exercises (#388).
async function checkEditorDays(page, label) {
  if (await page.locator("#settings.view.active").count()) await page.locator("#settingsBack").click();
  await page.locator('nav button[data-view="program"]').click();
  await page.locator("#program.view.active").waitFor({ state: "visible" });
  await openInstalledEditor(page);
  const shown = [];
  for (const tab of await page.locator('#programEditor [data-role="day-tab"]').all()) {
    await tab.click();
    shown.push({ day: await tab.getAttribute("data-day"), exercises: await page.locator('#programEditor [data-role="exercise-row"]').count() });
  }
  const want = training((await state(page)).programMeta.programDefinition).map((day) => day.name);
  check(JSON.stringify(shown.map((entry) => entry.day)) === JSON.stringify(want) && shown.every((entry) => entry.exercises > 0),
    `${label}: the installed editor shows the new block's days, each with its exercises`, { want, shown });
  await cancelInstalledEditor(page);
  await page.waitForFunction(() => document.querySelector("#programEditorWrap")?.classList.contains("is-hidden"));
}

// A programStructure, where present, names the definition's training days.
function checkStructure(snapshots, label) {
  const mismatched = snapshots.map((snapshot) => {
    const days = snapshot?.programMeta?.programStructure?.days;
    const want = training(snapshot.programMeta.programDefinition).map((day) => day.name);
    const have = Array.isArray(days) ? days.map((entry) => entry.label || entry.dayId) : want;
    return JSON.stringify(have) === JSON.stringify(want) ? null : { want, have };
  }).filter(Boolean);
  check(mismatched.length === 0, `${label}: the program structure names the definition's training days`, mismatched);
}

// The edit is in the activated definition and in both durable replicas.
async function checkEditorEdit(page, { slotId, cycleIndex, sets }, label) {
  const live = await state(page), durable = await replicas(page);
  const setsIn = (snapshot) => slots(snapshot.programMeta.programDefinition).find((slot) => slot.id === slotId)
    ?.prescriptionsByCycle.find((cycle) => cycle.cycleIndex === cycleIndex)?.sets.length;
  check(setsIn(live) === sets && setsIn(durable.local) === sets && setsIn(durable.idb) === sets,
    `${label}: the editor's extra set is in the active definition and both durable replicas`,
    { want: sets, live: setsIn(live), local: setsIn(durable.local), idb: setsIn(durable.idb) });
  check([durable.local, durable.idb].every((snapshot) => snapshot.program.every((row) => !("prescriptionsByCycle" in row))),
    `${label}: the durable program rows keep the canonical row shape`);
  // Plan 069 D3 as the owner amended it (2026-11-03): an edit in the installed editor keeps an adaptive set adaptive.
  const statuses = slots(live.programMeta.programDefinition).find((slot) => slot.id === slotId)
    ?.prescriptionsByCycle.find((cycle) => cycle.cycleIndex === cycleIndex)?.sets.map((set) => set.status) || [];
  check(statuses.length === sets && statuses.every((status) => status === "ready"),
    `${label}: every set of the edited week stays adaptive (ready)`, statuses);
}

async function freshPage(browser, errors, { locale } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...(locale ? { locale } : {}) });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error?.stack || error)));
  now = Date.parse("2026-03-02T09:00:00.000Z");
  await page.clock.setFixedTime(new Date(now));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
  return { context, page };
}

async function seed(page, { manual = false, request = REQUEST, asVersion } = {}) {
  const result = await page.evaluate(async ({ request, manual, asVersion }) => {
    const catalogSnapshot = window.RepForgeExerciseCatalog.snapshot();
    const generated = window.RepForgeProgramCompiler.generateProgram(request, catalogSnapshot, asVersion ? { asVersion } : {});
    if (!generated.ok) return { ok: false, generated };
    const definition = generated.value;
    if (manual) {
      // A Build program records no generator request to regenerate from.
      definition.generatorVersion = "manual@1";
      definition.seed = "manual";
      definition.request = {};
      definition.provenance = { source: "manual", policyVersion: "manual@1" };
    }
    const finalized = await window.__repforgeFinalizeProgramSetup({
      programDefinition: definition, name: manual ? "Review build program" : "Review generated program",
      answers: {}, destination: "log", origin: "first-run", draftConfirmed: true,
      telemetryRoute: manual ? "build" : "recommend",
      entrySource: { route: manual ? "build" : "recommend", fingerprint: "review-browser-067" },
    });
    await window.__repforgeStorage.flush();
    return { ok: !!(finalized?.localOk || finalized?.idbOk), finalized };
  }, { request, manual, asVersion });
  if (!result.ok) throw new Error(`seeding failed: ${JSON.stringify(result).slice(0, 1500)}`);
}

async function failIdbWrites(page) {
  await page.evaluate(() => {
    const io = window.RepForgeDurableState.storageIO;
    const writeIdb = io.writeIdb;
    io.writeIdb = async () => false;
    window.__clearReviewIdbFailure = () => { io.writeIdb = writeIdb; };
  });
}

async function reachVolumePreview(browser, errors) {
  const { context, page } = await freshPage(browser, errors);
  await seed(page);
  await finishBlock(page);
  await openReview(page);
  await page.locator('[data-review-action="reduce-volume"]').click();
  await page.locator("[data-volume-confirm]").click();
  await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
  return { context, page };
}

async function spyTransitionTelemetry(page) {
  await page.evaluate(() => {
    const telemetry = window.RepForgeTelemetry;
    const capture = telemetry.capture;
    window.__reviewTransitionEvents = [];
    const spy = Object.create(telemetry);
    spy.capture = (name, properties) => {
      if (name === "block_transition_chosen") window.__reviewTransitionEvents.push({ name, properties });
      return capture.call(telemetry, name, properties);
    };
    window.RepForgeTelemetry = spy;
  });
}

const transitionArtifacts = (page) => page.evaluate(() => Object.keys(localStorage).filter((key) =>
  key.startsWith("repforge_pending_v1:") || key.startsWith("repforge_draft_v1:closing") ||
  key.startsWith("repforge_draft_v1:pending")));

const reviewScreen = (page) => page.evaluate(() => {
  const panel = document.querySelector("#reviewPanel");
  return {
    stage: window.__repforgeProgressReview.flow()?.stage,
    proposalHash: window.__repforgeProgressReview.flow()?.proposal?.proposalHash,
    copy: panel.querySelector(".review__error")?.textContent,
    events: window.__reviewTransitionEvents?.length,
  };
});

async function tryAgainSettles(page) {
  await page.locator("[data-flow-restart]").click();
  await page.waitForFunction(() => {
    const flow = window.__repforgeProgressReview.flow();
    return flow?.stage !== "error" || document.querySelector("[data-flow-restart]")?.disabled === false;
  }, null, { timeout: 15000 });
  return reviewScreen(page);
}

// The change is durable but its journal cannot be closed. Try again stays on
// the settling path until the fault clears, and a settlement `mismatch` code
// never claims that nothing was modified.
async function checkRetainedRetryWhileFaulted(browser, errors) {
  const { context, page } = await reachVolumePreview(browser, errors);
  await spyTransitionTelemetry(page);
  const proposal = await page.evaluate(() => window.__repforgeProgressReview.flow().proposal);
  await page.evaluate(() => {
    const removeItem = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function(key) {
      if (String(key).startsWith("repforge_pending_v1:")) throw new DOMException("probe", "QuotaExceededError");
      return removeItem.call(this, key);
    };
    window.__clearJournalFault = () => { Storage.prototype.removeItem = removeItem; };
  });
  await page.locator("[data-preview-confirm]").click();
  await page.locator("#reviewPanel .review__error").waitFor({ state: "visible", timeout: 15000 });
  const failed = await reviewScreen(page);
  check(failed.copy === EN["toast.program_save_failed"],
    "a change applied with its journal still open uses the existing save-failure copy", failed);
  const stillFaulted = await tryAgainSettles(page);
  const journalsWhileFaulted = await transitionArtifacts(page);
  check(stillFaulted.stage === "error" && stillFaulted.proposalHash === proposal.proposalHash &&
    stillFaulted.copy === EN["toast.program_save_failed"] && stillFaulted.events === 0 && journalsWhileFaulted.length > 0,
  "Try again stays on the retained proposal while the fault remains", { stillFaulted, journalsWhileFaulted });
  if (stillFaulted.stage !== "error") { await context.close(); return; }

  await page.evaluate(() => {
    const durable = window.RepForgeDurableState;
    const settle = durable.settleProgramTransitionAlreadyCommitted;
    durable.settleProgramTransitionAlreadyCommitted = async (options) => ({
      ...await settle(options), committed: false, settled: false, code: "transition_settlement_journal_mismatch",
    });
    window.__restoreSettlement = () => { durable.settleProgramTransitionAlreadyCommitted = settle; };
  });
  const mismatched = await tryAgainSettles(page);
  check(mismatched.copy === EN["toast.program_save_failed"] && !/nothing was modified/i.test(mismatched.copy || ""),
    "a settlement mismatch code does not select the stale copy once the change is applied", mismatched);

  await page.evaluate(() => { window.__restoreSettlement(); window.__clearJournalFault(); });
  await page.locator("[data-flow-restart]").click();
  await page.locator("#reviewPanel .review__staged").waitFor({ state: "visible", timeout: 15000 });
  const settled = await reviewScreen(page);
  const durable = await replicas(page);
  const artifacts = await transitionArtifacts(page);
  check(settled.stage === "done" && settled.events === 1 && artifacts.length === 0 &&
    JSON.stringify(durable.local.programMeta.programDefinition) === JSON.stringify(proposal.successor.programDefinition) &&
    JSON.stringify(durable.idb.programMeta.programDefinition) === JSON.stringify(proposal.successor.programDefinition) &&
    durable.local.programHistory.length === 1,
  "Try again settles once the fault clears, with one archive and one success event", { settled, artifacts });
  await context.close();
}

// A transfer freeze refuses settlement before reading a durable head. It is
// no evidence that the already-applied reduction was rolled back.
async function checkFrozenRetainedRetry(browser, errors) {
  const { context, page } = await reachVolumePreview(browser, errors);
  await spyTransitionTelemetry(page);
  const proposal = await page.evaluate(() => window.__repforgeProgressReview.flow().proposal);
  const countSets = (definition) => slots(definition).reduce((sum, slot) =>
    sum + slot.prescriptionsByCycle[0].sets.length, 0);
  check(countSets((await state(page)).programMeta.programDefinition) === 91 &&
    countSets(proposal.successor.programDefinition) === 69,
  "the frozen-retry fixture reduces 91 sets to 69");
  await failIdbWrites(page);
  await page.locator("[data-preview-confirm]").click();
  await page.locator("#reviewPanel .review__error").waitFor({ state: "visible", timeout: 15000 });
  const partial = await replicas(page);
  check(partial.local.programHistory.length === 1 && partial.idb.programHistory.length === 0 &&
    JSON.stringify(partial.local.programMeta.programDefinition) === JSON.stringify(proposal.successor.programDefinition),
  "before the freeze the reduction applied locally and remains unsettled");
  await page.evaluate(() => {
    window.__clearReviewIdbFailure();
    localStorage.setItem("repforge_install_transfer_freeze_v1", JSON.stringify({
      version: 1, owner: "review-other-tab", createdAt: new Date().toISOString(),
    }));
  });
  await tryAgainSettles(page);
  const frozen = await page.evaluate(() => ({
    flow: window.__repforgeProgressReview.flow(),
    copy: document.querySelector("#reviewPanel .review__error")?.textContent,
    events: window.__reviewTransitionEvents.length,
  }));
  check(frozen.flow?.code === "install-transfer-frozen" && frozen.flow.applied === true &&
    frozen.flow.proposal?.proposalHash === proposal.proposalHash && frozen.events === 0,
  "a frozen settlement retry retains the applied fact and original proposal", {
    code: frozen.flow?.code, applied: frozen.flow?.applied,
    proposalHash: frozen.flow?.proposal?.proposalHash, events: frozen.events,
  });
  check(frozen.copy === EN["toast.program_save_failed"],
    "a frozen retry never claims nothing was modified", frozen.copy);
  check(JSON.stringify(await replicas(page)) === JSON.stringify(partial),
    "the frozen retry leaves both whole durable replicas unchanged");
  await page.evaluate(() => localStorage.removeItem("repforge_install_transfer_freeze_v1"));
  const final = await tryAgainSettles(page);
  if (final.stage === "volume-question") {
    await page.locator("[data-volume-confirm]").click();
    await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    await page.locator("[data-preview-confirm]").click();
    await page.locator("#reviewPanel .review__staged").waitFor({ state: "visible", timeout: 15000 });
  }
  const durable = await replicas(page);
  check(final.stage === "done" && [durable.local, durable.idb].every(snapshot =>
    snapshot.programHistory.length === 1 && countSets(snapshot.programMeta.programDefinition) === 69 &&
    snapshot._storageRevision === partial.local._storageRevision &&
    JSON.stringify(snapshot.programMeta.programDefinition) === JSON.stringify(proposal.successor.programDefinition)),
  "after the freeze clears Try again settles once with one archive and 69 sets", {
    stage: final.stage, archives: durable.local.programHistory.length,
    sets: countSets(durable.local.programMeta.programDefinition),
  });
  check(JSON.stringify(durable.local) === JSON.stringify(durable.idb) &&
    (await transitionArtifacts(page)).length === 0 && (await reviewScreen(page)).events === 1,
  "the unfrozen retry heals both replicas, closes its artifacts and emits one success event");
  await context.close();
}

// Returning to Review while the commit waits for the storage lock re-renders the
// preview for the same proposal. Its Confirm stays disabled, so the proposal is
// submitted once.
async function checkConfirmStaysDisabledInFlight(browser, errors, { journalFault }) {
  const { context, page } = await reachVolumePreview(browser, errors);
  await spyTransitionTelemetry(page);
  const proposal = await page.evaluate(() => window.__repforgeProgressReview.flow().proposal);
  const holder = await context.newPage();
  await holder.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(holder, { base: BASE });
  const stateWriteHold = await holdLock(holder, STATE_WRITE_LOCK);
  if (journalFault) {
    await page.evaluate(() => {
      const removeItem = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function(key) {
        if (String(key).startsWith("repforge_pending_v1:")) throw new DOMException("probe", "QuotaExceededError");
        return removeItem.call(this, key);
      };
      window.__clearJournalFault = () => { Storage.prototype.removeItem = removeItem; };
    });
  }
  const label = journalFault ? "with a journal fault" : "without a fault";
  await page.locator("[data-preview-confirm]").click();
  await page.locator('nav button[data-view="program"]').click();
  await openReview(page);
  const confirm = page.locator("[data-preview-confirm]");
  await confirm.waitFor({ state: "visible", timeout: 15000 });
  const reenabled = await confirm.isEnabled();
  check(!reenabled, `Confirm stays disabled across a re-render while the commit is in flight ${label}`);
  if (reenabled) await confirm.click();
  await stateWriteHold.release();
  await holder.close();
  await page.locator("#reviewPanel .review__error, #reviewPanel .review__staged").first().waitFor({ state: "visible", timeout: 15000 });
  await flush(page);
  let screen = await reviewScreen(page);
  if (journalFault) {
    check(screen.stage === "error" && screen.copy === EN["toast.program_save_failed"] && screen.events === 0,
      "the one attempt reports the failed save and sends no success telemetry", screen);
    await page.evaluate(() => window.__clearJournalFault());
    await page.locator("[data-flow-restart]").click();
    await page.locator("#reviewPanel .review__staged").waitFor({ state: "visible", timeout: 15000 });
    screen = await reviewScreen(page);
  }
  const durable = await replicas(page);
  const artifacts = await transitionArtifacts(page);
  check(screen.stage === "done" && screen.events === 1 && artifacts.length === 0 && durable.local.programHistory.length === 1 &&
    JSON.stringify(durable.local.programMeta.programDefinition) === JSON.stringify(proposal.successor.programDefinition) &&
    JSON.stringify(durable.idb.programMeta.programDefinition) === JSON.stringify(proposal.successor.programDefinition),
  `the proposal commits once with one success event ${label}`, { screen, artifacts, archives: durable.local.programHistory.length });
  await context.close();
}

// Neither replica took the write: nothing changed, so the existing copy is
// still true and Try again still starts a new flow.
async function checkNothingChangedFailure(browser, errors) {
  const { context, page } = await reachVolumePreview(browser, errors);
  const before = await replicas(page);
  await page.evaluate(() => {
    const io = window.RepForgeDurableState.storageIO;
    io.writeLocal = async () => false;
    io.writeIdb = async () => false;
  });
  await page.locator("[data-preview-confirm]").click();
  await page.locator("#reviewPanel .review__error").waitFor({ state: "visible", timeout: 15000 });
  const failed = await reviewScreen(page);
  const after = await replicas(page);
  check(failed.copy === EN["review.error.failed"] && JSON.stringify(after.local) === JSON.stringify(before.local),
    "a write that changed nothing keeps the nothing-was-modified copy", failed);
  await page.locator("[data-flow-restart]").click();
  await page.locator("[data-volume-confirm]").waitFor({ state: "visible", timeout: 15000 });
  check(true, "Try again after nothing changed starts a new flow");
  await context.close();
}

async function confirmPreview(page, { title }) {
  await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
  const text = await page.locator("#reviewPanel").innerText();
  check(text.toLowerCase().includes(title.toLowerCase()), `the preview is titled "${title}"`, text);
  const before = await state(page);
  await page.locator("[data-preview-confirm]").click();
  await page.waitForFunction((id) => window.__repforgeWorkoutDraft.state()?.programMeta?.id !== id ||
    document.querySelector("#reviewPanel .review__error"), before.programMeta.id, { timeout: 30000 });
  const failed = await page.locator("#reviewPanel .review__error").count();
  if (failed) throw new Error(`confirmation failed: ${await page.evaluate(() =>
    JSON.stringify(window.__repforgeProgressReview?.flow?.()))}`);
  await flush(page);
  return before;
}

function checkCommitted(before, after, durable, label) {
  const record = after.programMeta.transitionIn;
  check(record?.status === "committed" && record.predecessor?.programId === before.programMeta.id &&
    record.successor?.programId === after.programMeta.id,
  `${label}: the successor carries its committed transition record`, record);
  const archive = (after.programHistory || []).find((entry) => entry.id === before.programMeta.id);
  check(archive?.transitionOut?.transitionId === record?.transitionId,
    `${label}: the predecessor is archived with the matching transition-out link`, archive?.transitionOut);
  check(after.programMeta.blockId !== before.programMeta.blockId && after.programMeta.mesocycleStatus === "active",
    `${label}: the change starts a new active block`);
  check(after.programMeta.mesocycleLengthWeeks === after.programMeta.programDefinition.cycles,
    `${label}: the block length follows the successor's cycles`);
  check(JSON.stringify(durable.local?.programMeta?.programDefinition) === JSON.stringify(after.programMeta.programDefinition) &&
    JSON.stringify(durable.idb?.programMeta?.programDefinition) === JSON.stringify(after.programMeta.programDefinition),
  `${label}: both durable replicas hold the successor definition`);
  checkStructure([after, durable.local, durable.idb], label);
}

// Issue #1106: History-aware next-block proposal, sparse-data limitation,
// recovery priority restraint, inline edit + cancel, idempotent confirm on
// retry, and direct "Create a new program" from Review in pt-BR and English.
async function seedComparableBlockLog(page, mode = "mixed") {
  const current = await state(page);
  const meta = current.programMeta;
  const def = meta.programDefinition;
  const trainingDays = def.days.filter((d) => d.kind === "training");
  const patternNames = await page.evaluate(() => {
    const index = window.RepForgeExerciseCatalog?.snapshot?.()?.uuidIndex || {};
    const map = {};
    for (const [id, obj] of Object.entries(index)) if (obj?.type === "movementPattern") map[id] = String(obj.name || "").trim().toLowerCase();
    return map;
  });
  const canonicalPrimary = (slot) => {
    const canon = { squat: "knee-dominant", "horizontal push": "horizontal press", "horizontal press": "horizontal press", "incline press": "horizontal press", "hip hinge": "hip/hinge" };
    for (const id of slot.movementPatternIds || []) {
      const name = patternNames[id];
      if (canon[name]) return canon[name];
    }
    return null;
  };
  const daySlots = trainingDays.flatMap((d) => d.slots.map((slot) => ({
    day: d.name,
    slot,
    canonicalPattern: canonicalPrimary(slot),
    programRow: current.program.find((r) => (r.slotId || r.id) === slot.id),
  }))).filter((item) => item.programRow && isWeightRepsSlot(item.slot));
  if (daySlots.length < 2) throw new Error(`expected >= 2 Weight+Reps slots, got ${daySlots.length}`);
  const primaryPool = daySlots.filter((item) => item.canonicalPattern);
  const first = mode === "recovery" && primaryPool.length ? primaryPool[0] : daySlots[0];
  const second = (mode === "recovery"
    ? primaryPool.find((item) => item.slot.id !== first.slot.id && item.canonicalPattern !== first.canonicalPattern)
    : null) ||
    daySlots.find((item) => item.slot.id !== first.slot.id && item.slot.exerciseId !== first.slot.exerciseId &&
      item.programRow.primary !== first.programRow.primary) ||
    daySlots.find((item) => item.slot.id !== first.slot.id && item.slot.exerciseId !== first.slot.exerciseId) ||
    daySlots[1];
  const third = daySlots.find((item) => item.slot.id !== first.slot.id && item.slot.id !== second.slot.id &&
    item.programRow.primary !== first.programRow.primary && item.programRow.primary !== second.programRow.primary) ||
    daySlots.find((item) => item.slot.id !== first.slot.id && item.slot.id !== second.slot.id) ||
    null;
  const rows = [];
  const baseMs = Date.parse(`${meta.started}T12:00:00.000Z`);
  const iso = (daysOffset) => new Date(baseMs + daysOffset * 86400000).toISOString().slice(0, 10);
  const weeks = mode === "missed" ? [0, 14] : [0, 7, 14, 21];
  const pushSet = (item, session, date, set, load, reps, rir) => {
    rows.push(metricLogRow(meta, item.programRow, {
      session, date, day: item.day, set, load, reps, rir,
      extra: { rirMeasured: true, effortSource: "reps_left" },
    }));
  };
  weeks.forEach((offset, idx) => {
    const s1 = `nb-s-${idx}-a`;
    const load1 = mode === "recovery" ? 60 : 60 + idx * 5;
    const reps1 = mode === "recovery" ? (idx === weeks.length - 1 ? 8 : 10) : 10;
    const rir1 = mode === "recovery" ? 0 : 2;
    pushSet(first, s1, iso(offset), 1, load1, reps1, rir1);
    pushSet(first, s1, iso(offset), 2, load1, reps1, rir1);

    const s2 = `nb-s-${idx}-b`;
    // Regression at equal load (reps drop from 10 to 8) produces an authoritative "declined" outcome
    // rather than "changed_load" (which is intentionally treated as not comparable).
    const load2 = mode === "broad" ? 50 + idx * 5 : 50;
    const reps2 = mode === "broad" ? 10 : (idx === weeks.length - 1 ? 8 : 10);
    const rir2 = mode === "broad" ? 2 : 0;
    pushSet(second, s2, iso(offset + 1), 1, load2, reps2, rir2);
    pushSet(second, s2, iso(offset + 1), 2, load2, reps2, rir2);

    // Keep third exercise maintained (2 sessions, not stalled across 3+) in mixed mode so only
    // one movement pattern declines and generate-next-block stays the primary first path.
    if (third && mode !== "missed" && (mode === "broad" || idx === 0 || idx === weeks.length - 1)) {
      const s3 = `nb-s-${idx}-c`;
      pushSet(third, s3, iso(offset + 2), 1, 40, 10, 2);
    }
  });
  const committed = await page.evaluate(async (seededRows) => {
    const live = window.__repforgeWorkoutDraft.state();
    const next = JSON.parse(JSON.stringify(live));
    next.log = seededRows;
    const result = await window.__repforgeCommitProposedState(next);
    await window.__repforgeStorage.flush();
    return { result, logCount: window.__repforgeWorkoutDraft.state().log.length };
  }, rows);
  if (committed.logCount !== rows.length) {
    throw new Error(`seedComparableBlockLog(${mode}) failed to commit ${rows.length} rows: ${JSON.stringify(committed)}`);
  }
  return { loggedCount: rows.length, secondSlotId: second.slot.id };
}

async function checkNextBlockReviewJourneys(browser, errors) {
  // 1. Active block read-only + sparse data + pt-BR mixed results + edit + cancel + retry confirm + Create new program.
  {
    const { context, page } = await freshPage(browser, errors, { locale: "pt-BR" });
    await seed(page);
    await openReview(page);
    check(await page.locator("#reviewPanel [data-review-action]").count() === 0,
      "pt-BR active-block Review stays read-only with zero structural actions");

    // Finish block with zero logs -> sparse data limitation, repeat first, recovery NOT first, Create new program present.
    await finishBlock(page);
    await openReview(page);
    const sparseInfo = await page.evaluate(() => ({
      limitation: document.querySelector("#reviewPanel [data-review-limitation]")?.getAttribute("data-review-limitation") || null,
      actions: [...document.querySelectorAll("#reviewPanel [data-review-action]")].map((b) => ({
        kind: b.dataset.reviewAction,
        text: b.textContent.trim(),
      })),
    }));
    check(sparseInfo.limitation === "no-sessions", "sparse pt-BR Review explains the data limitation", sparseInfo);
    check(sparseInfo.actions[0]?.kind === "repeat", "sparse pt-BR Review puts literal repeat first, not recovery", sparseInfo.actions);
    check(!sparseInfo.actions.some((a) => a.kind === "generate-next-block"),
      "sparse pt-BR Review does not offer generate-next-block", sparseInfo.actions);
    check(sparseInfo.actions.some((a) => a.kind === "new-program" && /Criar novo treino/.test(a.text)),
      "pt-BR Review offers Criar novo treino directly", sparseInfo.actions);
    check(sparseInfo.actions.some((a) => a.kind === "recovery-week"),
      "recovery remains choosable even when not prioritized", sparseInfo.actions);

    // Seed mixed results in the completed block and reload Review.
    const beforeLog = await seedComparableBlockLog(page, "mixed");
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await openReview(page);
    const mixedInfo = await page.evaluate(() => ({
      primary: document.querySelector("#reviewPanel [data-review-primary]")?.getAttribute("data-review-primary") || null,
      actions: [...document.querySelectorAll("#reviewPanel [data-review-action]")].map((b) => ({
        kind: b.dataset.reviewAction,
        text: b.textContent.trim(),
      })),
    }));
    check(mixedInfo.primary === "generate-next-block" && mixedInfo.actions[0]?.kind === "generate-next-block" &&
      /Gerar meu próximo bloco/.test(mixedInfo.actions[0].text),
      "pt-BR mixed results make Gerar meu próximo bloco the primary first path", mixedInfo);
    check(mixedInfo.actions.some((a) => a.kind === "new-program" && /Criar novo treino/.test(a.text)),
      "pt-BR mixed results also offer Criar novo treino distinctly", mixedInfo);

    // Test Criar novo treino opens onboarding and cancelling leaves active program untouched.
    const snapshotBeforeFresh = await state(page);
    await page.locator('[data-review-action="new-program"]').click();
    await page.locator("#onboarding.view.active").waitFor({ state: "visible", timeout: 10000 });
    await page.evaluate(() => window.closeOnboarding?.());
    const snapshotAfterFreshCancel = await state(page);
    check(snapshotAfterFreshCancel.programMeta.id === snapshotBeforeFresh.programMeta.id &&
      (snapshotAfterFreshCancel.programHistory || []).length === 0,
      "cancelling Criar novo treino leaves the active program untouched and unarchived");

    // Open Gerar meu próximo bloco -> preview -> edit -> return to preview -> cancel (no mutation/archive).
    await openReview(page);
    await page.locator('[data-review-action="generate-next-block"]').click();
    await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const previewText = await page.locator("#reviewPanel").innerText();
    check(/Proposta para o próximo bloco/i.test(previewText) && /Sinalizados para sua revisão/i.test(previewText),
      "pt-BR next-block preview shows proposal, flagged lifts, and assessment", previewText.slice(0, 400));

    await page.locator("[data-next-block-edit]").click();
    await page.locator('#reviewProposalEditor [data-role="editor"][data-layout="review"]').waitFor({ state: "visible", timeout: 10000 });
    const firstRowId = await page.locator('#reviewProposalEditor [data-role="exercise-row"]').first().getAttribute("data-id");
    await page.locator(`#reviewProposalEditor [data-role="exercise-row"][data-id="${firstRowId}"]`).click();
    await page.locator(`${SHEET}.is-open [data-pe-sheet="exercise"][data-id="${firstRowId}"]`).waitFor({ state: "visible", timeout: 10000 });
    await page.locator(`${SHEET} [data-role="sets-step"][data-delta="1"]`).click();
    await page.waitForFunction(() => {
      const editor = document.querySelector('#reviewProposalEditor [data-role="editor"][data-layout="review"]');
      return !!editor && editor.getAttribute("aria-busy") !== "true";
    }, undefined, { timeout: 10000 });
    await closeEditorSheet(page);
    await page.locator("[data-next-block-edit-done]").click();
    await page.locator("[data-next-block-edited]").waitFor({ state: "visible", timeout: 15000 });
    const afterEditBeforeConfirm = await state(page);
    check(afterEditBeforeConfirm.programMeta.id === snapshotBeforeFresh.programMeta.id &&
      (afterEditBeforeConfirm.programHistory || []).length === 0,
      "editing the next-block proposal leaves the active program untouched and unarchived");

    // Cancel returns to Review with zero mutation/archive.
    await page.locator("[data-flow-cancel]").click();
    await page.locator('[data-review-action="generate-next-block"]').waitFor({ state: "visible", timeout: 10000 });
    const afterCancel = await state(page);
    check(afterCancel.programMeta.id === snapshotBeforeFresh.programMeta.id &&
      (afterCancel.programHistory || []).length === 0 &&
      JSON.stringify(afterCancel.programMeta.programDefinition) === JSON.stringify(snapshotBeforeFresh.programMeta.programDefinition),
      "cancelling the next-block preview leaves active program and history untouched");

    // Re-open, confirm with transient IDB fault, retry -> settles with 1 archive, 1 new block, history intact, 1 telemetry event.
    await spyTransitionTelemetry(page);
    await page.locator('[data-review-action="generate-next-block"]').click();
    await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const nextBlockProposal = await page.evaluate(() => window.__repforgeProgressReview.flow().proposal);
    await failIdbWrites(page);
    await page.locator("[data-preview-confirm]").click();
    await page.locator("#reviewPanel .review__error").waitFor({ state: "visible", timeout: 15000 });
    await page.evaluate(() => window.__clearReviewIdbFailure());
    await page.locator("[data-flow-restart]").click();
    await page.locator("#reviewPanel .review__staged").waitFor({ state: "visible", timeout: 15000 });
    await flush(page);
    const afterConfirm = await state(page);
    const confirmEvents = await page.evaluate(() => window.__reviewTransitionEvents);
    check(afterConfirm.programMeta.id === nextBlockProposal.successor.programId &&
      afterConfirm.programMeta.blockId !== snapshotBeforeFresh.programMeta.blockId &&
      afterConfirm.programHistory.length === 1 &&
      afterConfirm.log.length === beforeLog.loggedCount,
      "confirming (with retry) preserves history and starts exactly one new block",
      { archives: afterConfirm.programHistory.length, logs: afterConfirm.log.length, expectedLogs: beforeLog.loggedCount });
    check(JSON.stringify(confirmEvents) === JSON.stringify([{ name: "block_transition_chosen", properties: { action: "next_block" } }]),
      "next-block confirmation emits block_transition_chosen(next_block) once", confirmEvents);
    await context.close();
  }

  // 2. English mobile + manual/imported program + missed sessions: no auto-swap/deload, confirms cleanly.
  {
    const { context, page } = await freshPage(browser, errors, { locale: "en-US" });
    await seed(page, { manual: true });
    await finishBlock(page);
    const logged = await seedComparableBlockLog(page, "missed");
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await openReview(page);
    const enActions = await page.evaluate(() =>
      [...document.querySelectorAll("#reviewPanel [data-review-action]")].map((b) => ({ kind: b.dataset.reviewAction, text: b.textContent.trim() })));
    check(enActions[0]?.kind === "generate-next-block" && /Generate my next block/.test(enActions[0].text),
      "English manual program with comparable sessions shows Generate my next block first", enActions);
    check(enActions.some((a) => a.kind === "new-program" && /Create a new program/.test(a.text)),
      "English Review offers Create a new program", enActions);
    const beforeManual = await state(page);
    await page.locator('[data-review-action="generate-next-block"]').click();
    await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const manualPreview = await page.locator("#reviewPanel").innerText();
    check(/missed sessions/i.test(manualPreview) && /No automatic deload or swap/i.test(manualPreview),
      "English missed-sessions preview explains adherence restraint without auto-deload or auto-swap", manualPreview);
    await page.locator("[data-preview-confirm]").click();
    await page.locator("#reviewPanel .review__staged").waitFor({ state: "visible", timeout: 15000 });
    await flush(page);
    const afterManual = await state(page);
    check(afterManual.programMeta.id !== beforeManual.programMeta.id &&
      afterManual.programHistory.length === 1 &&
      afterManual.log.length === logged.loggedCount &&
      JSON.stringify(afterManual.programMeta.programDefinition.deloadCycles) === JSON.stringify(beforeManual.programMeta.programDefinition.deloadCycles),
      "manual program confirms one new block preserving history and without auto-deload");
    await context.close();
  }

  // 3. Genuine multi-pattern decline prioritizes recovery while keeping next-block and fresh program accessible.
  {
    const { context, page } = await freshPage(browser, errors, { locale: "en-US" });
    await seed(page);
    await finishBlock(page);
    await seedComparableBlockLog(page, "recovery");
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await openReview(page);
    const recInfo = await page.evaluate(() => ({
      primary: document.querySelector("#reviewPanel [data-review-primary]")?.getAttribute("data-review-primary") || null,
      actions: [...document.querySelectorAll("#reviewPanel [data-review-action]")].map((b) => ({
        kind: b.dataset.reviewAction,
        text: b.textContent.trim(),
      })),
    }));
    check(recInfo.primary === "recovery-week" && recInfo.actions[0]?.kind === "recovery-week",
      "multi-pattern decline prioritizes recovery week as the first path", recInfo);
    check(recInfo.actions.some((a) => a.kind === "generate-next-block") &&
      recInfo.actions.some((a) => a.kind === "new-program"),
      "recovery-priority Review still keeps generate-next-block and Create a new program accessible", recInfo);
    await context.close();
  }
}

async function main() {
  console.log("P067 Review transitions: preview, confirm, and refuse through the production UI");
  const browser = await launchChromium();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error?.stack || error)));
  try {
    await page.clock.setFixedTime(new Date(now));
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await seed(page);
    const seeded = await state(page);
    check(training(seeded.programMeta.programDefinition).length === 4, "a generated four-day program is active");

    // Reduce volume after an installed-editor set edit (#344) --------------
    await checkEditorEdit(page, await addSetInEditor(page), "reduce volume");

    // Reduce volume: an open workout's typed value in a removed set blocks it
    await finishBlock(page);
    const accessory = training((await state(page)).programMeta.programDefinition)
      .map((day) => ({ day, slot: day.slots.find((slot) => /Accessory$/.test(slot.role) && slot.prescriptionsByCycle[0].sets.length >= 2) }))
      .find((item) => item.slot);
    if (!await page.evaluate((day) => window.__repforgeEnterWorkout({ day }), accessory.day.name)) throw new Error("could not enter workout");
    const lastSet = accessory.slot.prescriptionsByCycle[0].sets.length;
    const typed = await page.evaluate(async ({ slotId, ordinal }) => {
      const exercise = window.__repforgeWorkoutDraft.current().exercises[slotId];
      const setId = exercise.setOrder.find((id) => exercise.sets[id].ordinal === ordinal);
      const metric = exercise.sets[setId].programmed.metrics[0];
      const result = await window.__repforgeWorkoutDraft.dispatch("editMetricValue",
        { exerciseInstanceId: slotId, setId, metricId: metric.id, value: "12" });
      await window.__repforgeWorkoutDraft.flush();
      return result.status;
    }, { slotId: accessory.slot.id, ordinal: lastSet });
    check(typed === "applied", "the open workout holds a typed value in a set the reduction removes", typed);
    await page.evaluate(() => window.__repforgeLeaveWorkout?.());
    await openReview(page);
    await page.locator('[data-review-action="reduce-volume"]').click();
    await page.locator("[data-volume-confirm]").click();
    const guarded = await replicas(page);
    await page.locator("[data-preview-confirm]").click();
    await page.locator("#reviewPanel .review__error").waitFor({ state: "visible", timeout: 15000 });
    const afterGuard = await replicas(page);
    check(afterGuard.local.programMeta.id === guarded.local.programMeta.id &&
      JSON.stringify(afterGuard.local.programMeta.programDefinition) === JSON.stringify(guarded.local.programMeta.programDefinition),
    "volume reduction refuses to strand the workout's typed value and changes nothing");
    // Discarding the workout through the production clear releases the guard.
    check(await page.evaluate(() => clearDraft()) !== false, "the lifter can discard the open workout");
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await openReview(page);
    await page.locator('[data-review-action="reduce-volume"]').click();
    await page.locator("[data-volume-confirm]").click();
    const beforeVolume = await confirmPreview(page, { title: "Proposed plan" });
    const afterVolume = await state(page);
    checkCommitted(beforeVolume, afterVolume, await replicas(page), "reduce volume");
    const was = firstCycleSets(beforeVolume.programMeta.programDefinition);
    const reducedOk = [...firstCycleSets(afterVolume.programMeta.programDefinition)].every(([id, { role, sets }]) =>
      /Compound$/.test(role) ? sets === was.get(id).sets : sets === Math.max(1, was.get(id).sets - 1));
    check(reducedOk, "accessory slots lose one set and compound slots keep theirs");
    check(afterVolume.program.every((row) => row.sets === firstCycleSets(afterVolume.programMeta.programDefinition).get(row.slotId || row.id)?.sets),
      "the program rows are the successor's first-cycle projection");

    // A set-count edit the lifter made during the block -------------------
    // Through the installed editor, which must leave the later Review
    // confirmation current (#344).
    const daysEdit = await addSetInEditor(page);
    await checkEditorEdit(page, daysEdit, "fewer days");
    const { movement, cycleIndex: editedWeek } = daysEdit;
    const setsBeforeEdit = daysEdit.sets - 1;
    const editedSlot = slots(afterVolume.programMeta.programDefinition).find((slot) => slot.id === daysEdit.slotId);

    // Fewer days ----------------------------------------------------------
    await finishBlock(page);
    await openReview(page);
    await page.locator('[data-review-action="schedule-repair"]').click();
    await page.locator('[data-diag="fewer_days"]').click();
    await page.locator('[data-diag-days="3"]').click();
    await page.locator("[data-diag-continue]").click();
    await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const daysPreview = await page.locator("#reviewPanel").innerText();
    check(daysPreview.includes("Training days: 4 → 3"), "the preview states the training-day change");
    const keptLine = `Kept your edits to ${movement}: week ${editedWeek}: ${setsBeforeEdit + 1} sets`;
    check(daysPreview.split("\n").some((line) => line.trim() === keptLine),
      "the preview names the set-count edit that survives the regeneration", { keptLine, daysPreview });
    check(!/could not be identified/.test(daysPreview), "the block's edits are identified");
    // #353: the regeneration behind the preview ran in the worker.
    const engineRuns = await page.evaluate(() => window.__repforgeProgramEngine?.stats());
    check(engineRuns?.mode === "worker" && engineRuns.worker >= 2 && engineRuns.main === 0,
      "the fewer-days regeneration runs in the worker, not on the main thread", engineRuns);
    const beforeDays = await confirmPreview(page, { title: "Proposed plan" });
    const afterDays = await state(page);
    checkCommitted(beforeDays, afterDays, await replicas(page), "fewer days");
    check(training(afterDays.programMeta.programDefinition).length === 3 &&
      afterDays.programMeta.programDefinition.request.daysPerWeek === 3 && afterDays.programMeta.daysPerWeek === 3,
    "the regenerated successor trains three days a week");
    const carriedSlot = slots(afterDays.programMeta.programDefinition).find((slot) => slot.exerciseId === editedSlot.exerciseId);
    check(carriedSlot?.prescriptionsByCycle[editedWeek - 1].sets.length === setsBeforeEdit + 1,
      "the committed successor holds the set count the preview showed",
      carriedSlot?.prescriptionsByCycle.map((cycle) => cycle.sets.length));
    check(carriedSlot?.prescriptionsByCycle[editedWeek - 1].sets.every((set) => set.status === "ready"),
      "the successor keeps the edited exercise adaptive: the edit and the adaptation both carry (D3, owner 2026-11-03)",
      carriedSlot?.prescriptionsByCycle[editedWeek - 1].sets.map((set) => set.status));
    // The regenerated successor stays editable (#388).
    await checkEditorDays(page, "fewer days successor");
    await checkEditorEdit(page, await addSetInEditor(page), "fewer days successor");

    // Recovery week -------------------------------------------------------
    await finishBlock(page);
    await openReview(page);
    await page.locator('[data-review-action="recovery-week"]').click();
    await page.locator('[data-recovery-answer="No"]').click();
    check((await page.locator("#reviewPanel").innerText()).includes("Nothing changed"),
      "answering No schedules nothing");
    await page.locator('[data-recovery-answer="Yes"]').click();
    const beforeRecovery = await confirmPreview(page, { title: "Recovery week preview" });
    const afterRecovery = await state(page);
    checkCommitted(beforeRecovery, afterRecovery, await replicas(page), "recovery week");
    const recovered = afterRecovery.programMeta.programDefinition;
    check(recovered.cycles === beforeRecovery.programMeta.programDefinition.cycles + 1 && recovered.deloadCycles[0] === 1,
      "the recovery week is a deload cycle inserted at the start of the block");
    const scheduled = await page.evaluate(() => window.__repforgeProgressReview.scheduledProgram());
    const previousSets = firstCycleSets(beforeRecovery.programMeta.programDefinition);
    check(scheduled.length > 0 && scheduled.every((row) => row.sets === Math.ceil(previousSets.get(row.slotId || row.id).sets / 2)),
      "this week's scheduled sessions are the halved recovery prescription", scheduled.map((row) => [row.slotId, row.sets]));

    // A proposal made stale by another tab is refused ---------------------
    await finishBlock(page);
    await openReview(page);
    await page.locator('[data-review-action="reduce-volume"]').click();
    await page.locator("[data-volume-confirm]").click();
    await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const other = await context.newPage();
    await other.clock.setFixedTime(new Date(now));
    await other.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(other, { base: BASE });
    const beforeStale = await replicas(page);
    if (!await other.locator("#log.view.active").count()) await other.locator('nav button[data-view="log"]').click();
    await other.locator("#openSettings").click();
    await other.locator('#unitSegments [data-value="lb"]').click();
    await other.waitForFunction(() => window.__repforgeWorkoutDraft.state()?.settings?.unit === "lb");
    await flush(other);
    await other.close();
    const otherRevision = await replicas(page);
    check(JSON.stringify(otherRevision.local.settings) !== JSON.stringify(beforeStale.local.settings),
      "the other tab committed a durable change while the preview was open");
    await page.locator("[data-preview-confirm]").click();
    await page.locator("#reviewPanel .review__error").waitFor({ state: "visible", timeout: 15000 });
    const afterStale = await replicas(page);
    check(afterStale.local.programMeta.id === beforeStale.local.programMeta.id &&
      JSON.stringify(afterStale.local.programMeta.programDefinition) === JSON.stringify(beforeStale.local.programMeta.programDefinition),
    "the stale proposal leaves the active program unchanged");
    check(/changed|newer|again/i.test(await page.locator("#reviewPanel .review__error").innerText()),
      "the lifter is told the plan changed and can retry");
    await page.locator("[data-flow-restart]").click();
    await page.locator("[data-volume-confirm]").click();
    await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const staleRetryProposal = await page.evaluate(() => window.__repforgeProgressReview.flow()?.proposal);
    check(staleRetryProposal?.predecessor?.durableRevision === otherRevision.local._storageRevision,
      "D5: Try again rebuilds the proposal from the other tab's durable revision", {
        proposed: staleRetryProposal?.predecessor?.durableRevision, durable: otherRevision.local._storageRevision,
      });
    await page.locator("[data-preview-confirm]").click();
    await page.waitForFunction(() => ["done", "error"].includes(window.__repforgeProgressReview.flow()?.stage));
    const staleRetryFlow = await page.evaluate(() => window.__repforgeProgressReview.flow());
    if (staleRetryFlow?.stage !== "done") throw new Error(`D5: Try again repeats the stale error: ${JSON.stringify(staleRetryFlow)}`);
    await flush(page);
    const retriedState = await state(page);
    checkCommitted(otherRevision.local, retriedState, await replicas(page), "D5: retry without reload");
    check(retriedState.settings.unit === "lb", "D5: retry preserves the other tab's setting");

    // Recovery week after an installed-editor set edit (#344) -------------
    // A fresh block: a regenerated successor's editor is out of this proof.
    const { context: recoveryContext, page: recoveryPage } = await freshPage(browser, errors);
    await seed(recoveryPage);
    await checkEditorEdit(recoveryPage, await addSetInEditor(recoveryPage), "recovery week");
    await finishBlock(recoveryPage);
    await openReview(recoveryPage);
    await recoveryPage.locator('[data-review-action="recovery-week"]').click();
    await recoveryPage.locator('[data-recovery-answer="Yes"]').click();
    const beforeEditedRecovery = await confirmPreview(recoveryPage, { title: "Recovery week preview" });
    checkCommitted(beforeEditedRecovery, await state(recoveryPage), await replicas(recoveryPage), "recovery week after an edit");
    await recoveryContext.close();

    // Shorter sessions after an installed-editor set edit (#388) ---------
    const { context: shorterContext, page: shorter } = await freshPage(browser, errors);
    await seed(shorter);
    await checkEditorEdit(shorter, await addSetInEditor(shorter), "shorter sessions");
    await finishBlock(shorter);
    await openReview(shorter);
    await shorter.locator('[data-review-action="schedule-repair"]').click();
    await shorter.locator('[data-diag="sessions_too_long"]').click();
    await shorter.locator("[data-diag-target]").fill("45");
    await shorter.locator("[data-diag-continue]").click();
    const beforeShorter = await confirmPreview(shorter, { title: "Proposed plan" });
    const afterShorter = await state(shorter);
    checkCommitted(beforeShorter, afterShorter, await replicas(shorter), "shorter sessions");
    check(afterShorter.programMeta.programDefinition.request.timeCeilingMinutes <= 45,
      "the regenerated successor fits 45-minute sessions", afterShorter.programMeta.programDefinition.request);
    await checkEditorDays(shorter, "shorter sessions successor");
    await checkEditorEdit(shorter, await addSetInEditor(shorter), "shorter sessions successor");
    await shorterContext.close();

    // An install whose successor already kept a stale structure (#388) ----
    // Before the fix a fewer-days successor kept the predecessor's
    // four-day programStructure beside its three-day definition. Loading
    // heals it, and the next edit saves the healed structure.
    const { context: staleContext, page: stale } = await freshPage(browser, errors);
    await seed(stale, { request: { ...REQUEST, daysPerWeek: 3 } });
    const planted = await stale.evaluate(async () => {
      const plant = (snapshot) => {
        snapshot.programMeta.programStructure = { ...(snapshot.programMeta.programStructure || {}), schemaVersion: 1,
          days: ["Upper A", "Lower A", "Upper B", "Lower B"].map((label, index) =>
            ({ dayId: `manual_d${index + 1}`, label, order: index + 1 })) };
        return snapshot;
      };
      localStorage.setItem("repforge_v1", JSON.stringify(plant(JSON.parse(localStorage.getItem("repforge_v1")))));
      return new Promise((resolve) => {
        const open = indexedDB.open("repforge");
        open.onerror = () => resolve(false);
        open.onsuccess = () => {
          const store = open.result.transaction("kv", "readwrite").objectStore("kv");
          const read = store.get("repforge_v1");
          read.onsuccess = () => {
            const raw = read.result, parsed = plant(typeof raw === "string" ? JSON.parse(raw) : raw);
            const write = store.put(typeof raw === "string" ? JSON.stringify(parsed) : parsed, "repforge_v1");
            write.onsuccess = () => { open.result.close(); resolve(true); };
            write.onerror = () => { open.result.close(); resolve(false); };
          };
          read.onerror = () => { open.result.close(); resolve(false); };
        };
      });
    });
    const staleDurable = await replicas(stale);
    check(planted && [staleDurable.local, staleDurable.idb].every((snapshot) =>
      snapshot.programMeta.programStructure.days.length === 4 && training(snapshot.programMeta.programDefinition).length === 3),
    "stale install: both durable replicas hold a four-day structure beside a three-day definition");
    await stale.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(stale, { base: BASE });
    checkStructure([await state(stale)], "stale install after loading");
    await checkEditorDays(stale, "stale install");
    await checkEditorEdit(stale, await addSetInEditor(stale), "stale install");
    const healed = await replicas(stale);
    checkStructure([healed.local, healed.idb], "stale install after the next edit");
    await staleContext.close();

    // Durable rows that already carry the editor's leaked copy (#344) -----
    // An older build persisted the editor's per-row prescriptionsByCycle;
    // such an install must confirm a Review change without a reset.
    const { context: legacyContext, page: legacy } = await freshPage(browser, errors);
    await seed(legacy);
    const leaked = await legacy.evaluate(async () => {
      const leak = (snapshot) => {
        const byId = new Map(snapshot.programMeta.programDefinition.days.flatMap((day) => day.slots || [])
          .map((slot) => [slot.id, slot]));
        for (const row of snapshot.program)
          row.prescriptionsByCycle = structuredClone(byId.get(row.slotId || row.id)?.prescriptionsByCycle || []);
        return snapshot;
      };
      const local = leak(JSON.parse(localStorage.getItem("repforge_v1")));
      localStorage.setItem("repforge_v1", JSON.stringify(local));
      return new Promise((resolve) => {
        const open = indexedDB.open("repforge");
        open.onerror = () => resolve(false);
        open.onsuccess = () => {
          const store = open.result.transaction("kv", "readwrite").objectStore("kv");
          const read = store.get("repforge_v1");
          read.onsuccess = () => {
            const raw = read.result, parsed = leak(typeof raw === "string" ? JSON.parse(raw) : raw);
            const write = store.put(typeof raw === "string" ? JSON.stringify(parsed) : parsed, "repforge_v1");
            write.onsuccess = () => { open.result.close(); resolve(true); };
            write.onerror = () => { open.result.close(); resolve(false); };
          };
          read.onerror = () => { open.result.close(); resolve(false); };
        };
      });
    });
    await finishBlock(legacy);
    const seededLegacy = await replicas(legacy);
    check(leaked && [seededLegacy.local, seededLegacy.idb].every((snapshot) =>
      snapshot.program.length > 0 && snapshot.program.every((row) => Array.isArray(row.prescriptionsByCycle))),
    "legacy install: both durable replicas carry the leaked per-row prescriptions");
    await openReview(legacy);
    await legacy.locator('[data-review-action="reduce-volume"]').click();
    await legacy.locator("[data-volume-confirm]").click();
    const beforeLegacy = await confirmPreview(legacy, { title: "Proposed plan" });
    const afterLegacy = await state(legacy);
    const legacyDurable = await replicas(legacy);
    checkCommitted(beforeLegacy, afterLegacy, legacyDurable, "legacy install");
    check([legacyDurable.local, legacyDurable.idb].every((snapshot) => snapshot.program.every((row) => !("prescriptionsByCycle" in row))),
      "legacy install: the successor's durable rows keep the canonical row shape");
    await legacyContext.close();

    // Generated day names in the app language (#401) -----------------------
    // A Portuguese device reads the generated day names in Portuguese in the
    // preview, a day the lifter renamed reads exactly as typed, and storage
    // and the confirmed proposal keep the language-independent names.
    const { context: ptContext, page: pt } = await freshPage(browser, errors, { locale: "pt-BR" });
    await seed(pt);
    await pt.locator('nav button[data-view="program"]').click();
    await pt.locator("#program.view.active").waitFor({ state: "visible" });
    await openInstalledEditor(pt);
    const RENAMED = "Meu dia de puxar";
    const secondDay = await pt.locator('#programEditor [data-role="day-tab"]').nth(1).getAttribute("data-day");
    await showEditorDay(pt, secondDay);
    await pt.locator(`#programEditor [data-role="day-name-edit"][data-day="${secondDay}"]`).click();
    const renamedField = pt.locator(`${SHEET}.is-open [data-role="rename-input"]`);
    await renamedField.fill(RENAMED);
    await renamedField.press("Enter");
    await pt.waitForSelector(SHEET, { state: "hidden", timeout: 5000 });
    await editorSettled(pt);
    await applyInstalledEditor(pt);
    await flush(pt);
    const ptBefore = training((await state(pt)).programMeta.programDefinition);
    check(ptBefore[1]?.name === RENAMED && ptBefore.filter((_, index) => index !== 1).every((day) => ptDayName(day.name)),
      "Portuguese install: the renamed day stores the typed name and the other days keep the generated names",
      ptBefore.map((day) => day.name));
    await finishBlock(pt);
    await openReview(pt);
    await pt.locator('[data-review-action="schedule-repair"]').click();
    await pt.locator('[data-diag="fewer_days"]').click();
    await pt.locator('[data-diag-days="3"]').click();
    await pt.locator("[data-diag-continue]").click();
    await pt.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const ptProposal = (await pt.evaluate(() => window.__repforgeProgressReview.flow())).proposal;
    const ptAfter = training(ptProposal.successor.programDefinition);
    check(ptAfter.every((day) => ptDayName(day.name)), "the proposed successor stores the generated English day names",
      ptAfter.map((day) => day.name));
    const shownName = (day) => ptDayName(day.name) || day.name;
    const wantDayLines = [];
    for (let index = 0; index < Math.max(ptBefore.length, ptAfter.length); index++) {
      const was = ptBefore[index], now = ptAfter[index];
      if (was && now && was.name === now.name && was.slots.length === now.slots.length) continue;
      wantDayLines.push(PT["review.preview.day_change"]
        .replace("{before}", was ? `${shownName(was)} · ${was.slots.length}` : "—")
        .replace("{after}", now ? `${shownName(now)} · ${now.slots.length}` : "—"));
    }
    const dayPrefix = PT["review.preview.day_change"].split("{before}")[0];
    const shownDayLines = (await pt.locator("#reviewPanel .review__diff li").allInnerTexts())
      .map((line) => line.trim()).filter((line) => line.startsWith(dayPrefix));
    check(JSON.stringify(shownDayLines) === JSON.stringify(wantDayLines),
      "the Portuguese preview names generated days in Portuguese and the renamed day exactly as typed",
      { want: wantDayLines, shown: shownDayLines });
    check(shownDayLines.some((line) => line.includes(`${RENAMED} · `)) &&
      !shownDayLines.some((line) => ptBefore.concat(ptAfter).some((day) => day.name !== RENAMED && line.includes(day.name))),
    "no preview day line shows a stored English generated name", shownDayLines);
    const ptConfirmed = await confirmPreview(pt, { title: PT["review.preview.title"] });
    const ptCommitted = await state(pt);
    const ptRecord = ptCommitted.programMeta.transitionIn;
    check(ptRecord?.proposalHash === ptProposal.proposalHash &&
      ptRecord?.successor?.definitionFingerprint === ptProposal.successor.definitionFingerprint &&
      ptRecord?.predecessor?.definitionFingerprint === ptProposal.predecessor.definitionFingerprint,
    "the confirmed transition carries the previewed proposal hash and fingerprints unchanged",
    { record: ptRecord, proposal: { hash: ptProposal.proposalHash, successor: ptProposal.successor.definitionFingerprint } });
    check(JSON.stringify(ptCommitted.programMeta.programDefinition) === JSON.stringify(ptProposal.successor.programDefinition) &&
      JSON.stringify(training(ptConfirmed.programMeta.programDefinition).map((day) => day.name)) ===
        JSON.stringify(ptBefore.map((day) => day.name)),
    "the stored day names are the language-independent names the proposal carried");
    await ptContext.close();

    // Plan 076: a block generated before the 073.5 bump carries into a 073.5 block --
    const { context: bumpContext, page: bumped } = await freshPage(browser, errors);
    await seed(bumped, { asVersion: "073.4" });
    const legacyStart = await state(bumped);
    check(legacyStart.programMeta.programDefinition.generatorVersion === "073.4", "an install from before the bump runs a 073.4 block");
    const logged = training(legacyStart.programMeta.programDefinition).flatMap((day) => day.slots.map((slot) => ({ day, slot })))
      .find(({ slot }) => ["loadKg", "reps"].every((semantic) => slot.metricDefinitions.some((metric) => metric.semantic === semantic)));
    if (!await bumped.evaluate((day) => window.__repforgeEnterWorkout({ day }), logged.day.name)) throw new Error("could not enter the 073.4 workout");
    const loggedStatus = await bumped.evaluate(async ({ slotId }) => {
      const api = window.__repforgeWorkoutDraft, exercise = api.current().exercises[slotId];
      const setId = exercise.setOrder.find((id) => exercise.sets[id].ordinal === 1);
      const metrics = exercise.sets[setId].programmed.metrics;
      const statuses = [];
      for (const [semantic, value] of [["loadKg", "60"], ["reps", "10"]])
        statuses.push((await api.dispatch("editMetricValue", { exerciseInstanceId: slotId, setId,
          metricId: metrics.find((metric) => metric.semantic === semantic).id, value })).status);
      statuses.push((await api.dispatch("editSetField", { exerciseInstanceId: slotId, setId, field: "rir", value: "2" })).status);
      statuses.push((await api.dispatch("completeSet", { exerciseInstanceId: slotId, setId })).status);
      await api.flush();
      return statuses;
    }, { slotId: logged.slot.id });
    check(loggedStatus.every((status) => status === "applied"), "a working set is logged under 073.4", loggedStatus);
    await finishEarly(bumped);
    await bumped.locator("#sumDone").click();
    await bumped.waitForSelector("#workoutShell.hidden", { state: "attached", timeout: 10000 });
    const legacyEdit = await addSetInEditor(bumped);
    await finishBlock(bumped);
    await openReview(bumped);
    await bumped.locator('[data-review-action="schedule-repair"]').click();
    await bumped.locator('[data-diag="fewer_days"]').click();
    await bumped.locator('[data-diag-days="3"]').click();
    await bumped.locator("[data-diag-continue]").click();
    await bumped.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const legacyPreview = await bumped.locator("#reviewPanel").innerText();
    check(!/could not be identified/.test(legacyPreview) && legacyPreview.includes(`Kept your edits to ${legacyEdit.movement}`),
      "the 073.4 block's edit is identified against its own generator's output", legacyPreview);
    await confirmPreview(bumped, { title: "Proposed plan" });
    const successor = await state(bumped);
    const successorDefinition = successor.programMeta.programDefinition;
    check(successorDefinition.generatorVersion === "073.5", "the next block is generated by 073.5", successorDefinition.generatorVersion);
    const editedSource = slots(legacyStart.programMeta.programDefinition).find((slot) => slot.id === legacyEdit.slotId);
    const carried = slots(successorDefinition).find((slot) => slot.exerciseId === editedSource.exerciseId);
    check(carried?.prescriptionsByCycle[legacyEdit.cycleIndex - 1].sets.length === legacyEdit.sets,
      "the set-count edit made under 073.4 is carried into the 073.5 block", carried?.prescriptionsByCycle.map((cycle) => cycle.sets.length));
    const next = slots(successorDefinition).find((slot) => slot.exerciseId === logged.slot.exerciseId &&
      JSON.stringify(slot.metricIds) === JSON.stringify(logged.slot.metricIds));
    check(next && next.id !== logged.slot.id, "the logged movement continues in the new block under a new slot", { from: logged.slot.id, to: next?.id });
    const lineage = await bumped.evaluate(({ slotId, exerciseId }) => {
      const progression = window.__repforgeProgression;
      const rec = progression.recommendation(progression.programSlot(slotId));
      const rows = window.__repforgeWorkoutDraft.state().log.filter((row) => row.performedLibraryId === exerciseId || row.exerciseId === exerciseId);
      return { engineStatus: rec?.engineStatus, reason: rec?.reason, rows: rows.length };
    }, { slotId: next?.id, exerciseId: logged.slot.exerciseId });
    check(lineage.rows > 0 && lineage.engineStatus === "recommended",
      "the 073.4 history reaches the 073.5 block's recommendation for the same movement", lineage);
    await bumpContext.close();

    // A Build program's schedule repair stages guided editing -------------
    const { context: manualContext, page: manual } = await freshPage(browser, errors);
    await seed(manual, { manual: true });
    await finishBlock(manual);
    const beforeGuided = await replicas(manual);
    await openReview(manual);
    await manual.locator('[data-review-action="schedule-repair"]').click();
    await manual.locator('[data-diag="fewer_days"]').click();
    await manual.locator('[data-diag-days="3"]').click();
    await manual.locator("[data-diag-continue]").click();
    await manual.locator("[data-flow-editor]").waitFor({ state: "visible", timeout: 15000 });
    const staged = await manual.evaluate(() => JSON.parse(localStorage.getItem("repforge_program_setup_draft_v1") || "null"));
    check(staged?.state?.route === "build" &&
      JSON.stringify(staged.state.result?.preview?.programDefinition) === JSON.stringify(beforeGuided.local.programMeta.programDefinition),
    "a Build program's fewer-days repair stages the live definition for guided editing");
    const afterGuided = await replicas(manual);
    check(JSON.stringify(afterGuided.local.programMeta) === JSON.stringify(beforeGuided.local.programMeta),
      "staging guided editing archives and replaces nothing");
    await manual.locator("[data-flow-editor]").click();
    await manual.locator("#onbProgramEditor").waitFor({ state: "visible", timeout: 15000 });
    check(true, "the staged draft opens in the program editor");
    await manualContext.close();

    // A committed-but-unsettled volume change retries its retained proposal -
    // it must not reduce the successor for a second time.
    const { context: retryContext, page: retry } = await freshPage(browser, errors);
    await seed(retry);
    await finishBlock(retry);
    await openReview(retry);
    await retry.locator('[data-review-action="reduce-volume"]').click();
    await retry.locator("[data-volume-confirm]").click();
    await retry.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    const retryProposal = await retry.evaluate(() => window.__repforgeProgressReview.flow().proposal);
    const retryBefore = await state(retry);
    const retryEvents = await retry.evaluate(() => {
      const telemetry = window.RepForgeTelemetry;
      const capture = telemetry.capture;
      window.__reviewTransitionEvents = [];
      const spy = Object.create(telemetry);
      spy.capture = (name, properties) => {
        if (name === "block_transition_chosen") window.__reviewTransitionEvents.push({ name, properties });
        return capture.call(telemetry, name, properties);
      };
      window.RepForgeTelemetry = spy;
      return true;
    });
    check(retryEvents, "the retry journey records transition telemetry through the production interface");
    await failIdbWrites(retry);
    await retry.locator("[data-preview-confirm]").click();
    await retry.locator("#reviewPanel .review__error").waitFor({ state: "visible", timeout: 15000 });
    const retryFailure = await retry.evaluate(() => ({
      flow: window.__repforgeProgressReview.flow(),
      copy: document.querySelector("#reviewPanel .review__error")?.textContent,
      events: window.__reviewTransitionEvents.length,
    }));
    const partialReplicas = await replicas(retry);
    check(retryFailure.flow?.proposal?.proposalHash === retryProposal.proposalHash,
      "the failed confirmation retains its original proposal");
    check(retryFailure.copy === EN["toast.program_save_failed"] && !/nothing was modified/i.test(retryFailure.copy || ""),
      "a committed-but-unsettled change uses the existing save-failure copy", retryFailure.copy);
    check(retryFailure.events === 0, "an unsettled transition emits no success telemetry", retryFailure.events);
    check(JSON.stringify(partialReplicas.local.programMeta.programDefinition) ===
      JSON.stringify(retryProposal.successor.programDefinition) &&
      JSON.stringify(partialReplicas.idb.programMeta.programDefinition) ===
        JSON.stringify(retryBefore.programMeta.programDefinition),
    "the failed save leaves the proposed successor only in local storage");

    await retry.evaluate(() => window.__clearReviewIdbFailure());
    await retry.locator("[data-flow-restart]").click();
    await retry.waitForFunction(() => {
      const stage = window.__repforgeProgressReview.flow()?.stage;
      return stage === "done" || stage === "volume-question";
    }, null, { timeout: 15000 });
    const retryStage = await retry.evaluate(() => window.__repforgeProgressReview.flow()?.stage);
    if (retryStage === "volume-question") {
      await retry.locator("[data-volume-confirm]").click();
      await retry.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
      await retry.locator("[data-preview-confirm]").click();
      await retry.locator("#reviewPanel .review__staged").waitFor({ state: "visible", timeout: 15000 });
    }
    const retryAfter = await state(retry);
    const settledReplicas = await replicas(retry);
    const settledEvents = await retry.evaluate(() => window.__reviewTransitionEvents.length);
    check(retryStage === "done", "Try again settles the retained proposal without opening a new reduction flow", retryStage);
    check(JSON.stringify(retryAfter.programMeta.programDefinition) ===
      JSON.stringify(retryProposal.successor.programDefinition) && retryAfter.programHistory.length === 1,
    "retry applies the volume reduction once and creates one archive", {
      archives: retryAfter.programHistory.length,
      expectedProgramId: retryProposal.successor.programId,
      actualProgramId: retryAfter.programMeta.id,
    });
    check(JSON.stringify(settledReplicas.local) === JSON.stringify(settledReplicas.idb),
      "retry heals the two durable replicas");
    check(settledEvents === 1, "the settled transition emits success telemetry once", settledEvents);
    await retryContext.close();

    await checkRetainedRetryWhileFaulted(browser, errors);
    await checkFrozenRetainedRetry(browser, errors);
    await checkNothingChangedFailure(browser, errors);
    await checkConfirmStaysDisabledInFlight(browser, errors, { journalFault: false });
    await checkConfirmStaysDisabledInFlight(browser, errors, { journalFault: true });
    await checkNextBlockReviewJourneys(browser, errors);

    check(errors.length === 0, "no page errors during the Review journeys", errors);
  } catch (error) {
    failures.push(String(error?.stack || error));
    console.error(error?.stack || error);
    if (errors.length) console.error(errors.join("\n"));
  } finally {
    await browser.close();
  }
  finish();
}

await main();
