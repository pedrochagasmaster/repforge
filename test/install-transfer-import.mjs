#!/usr/bin/env node
/**
 * Plan 053-P4a: production-backed install-transfer import oracle.
 *
 * The source document is produced by the real app: a generated canonical
 * ProgramDefinition activated through production finalization, a saved
 * metric-schema workout, a committed Review successor (fewer days), a custom
 * exercise, an acknowledged DraftV2, a persisted Build entry candidate, UI preferences, consent, and
 * telemetry identity. The P3
 * RepForgeInstallTransfer/Contract modules build and validate the envelope;
 * this test does not copy their normalizers.
 *
 * The local production slice also has a deliberate P4c red packet below:
 * standalone P3 claim/commit wiring, whole-import cross-tab arbitration,
 * mirrored marker validation, settings-only destination refusal, and
 * post-commit divergence recovery remain independently observable gaps.
 */
import { importInto } from "./fixtures/install-transfer-import.mjs";
import { suiteSections } from "./lib/sections.mjs";
import { finishEarly } from "./fixtures/focus-workout.mjs";
import { webcrypto } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { launchChromium, assertServingApp, openShelfField, waitForAppBoot } from "./browser.mjs";
import { STATE_KEY, UI_KEY, DRAFT_KEY, DB_NAME, STORE_NAME } from "./lib/storage-names.mjs";

const require = createRequire(import.meta.url);
// The envelope is built here with the browser producer's modules. In the app
// they run beside the raw exercise catalog global that DraftV2 validation
// reads for its metric-bearing sets; provide the same catalog.
const RAW_CATALOG = require("../assets/exercise-catalog.json");
globalThis.RepForgeExerciseCatalog = { snapshot: () => RAW_CATALOG };
const Transfer = require("../install-transfer.js");
const Contract = require("../install-transfer-contract.js");

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
// Every section first builds the same source device and envelope; the sections differ in the destinations they import into.
const runs = suiteSections(["import", "protection", "claims"]);
const CONSENT_KEY = "repforge_telemetry_enabled_v1";
const IDENTITY_KEY = "repforge_telemetry_identity_v1";
const ENTRY_KEY = "repforge_program_setup_draft_v1";
const CHECKPOINT_KEY = `${DRAFT_KEY}:v2-checkpoint`;
const INSTALL_MARKER_KEY = "repforge_install_import_v1";
const INBOUND_MARKER_KEY = "repforge_transfer_inbound_v1";
const FREEZE_KEY = "repforge_install_transfer_freeze_v1";
const POSTHOG_SDK_PATH = "/static/1.400.0/array.js";
const CREATED_AT = "2026-10-10T09:00:00.000Z";
const TRANSITION_CONFIRMED_AT = "2026-10-10T09:12:00.000Z";
const PLAN_DATA = new URL("../plans/067/data/", import.meta.url);
const gym = JSON.parse(readFileSync(new URL("gym.json", PLAN_DATA), "utf8"));
const observations = JSON.parse(readFileSync(new URL("programs.json", PLAN_DATA), "utf8"));
const rawCatalog = JSON.parse(readFileSync(new URL("app_file.json", PLAN_DATA), "utf8"));
const observedIds = [...new Set(Object.values(observations).flatMap((program) =>
  program.days.flatMap((day) => day.exercises.map((entry) => entry.exerciseId))))];
// A four-day generated program: the fewer-days change regenerates it on three.
const REQUEST = {
  goal: "hypertrophy", experience: "intermediate", daysPerWeek: 4, timeCeilingMinutes: 90,
  gymProfile: { equipmentIds: gym.equipment.map((entry) => entry.equipmentId) },
  competencyAnswers: {
    pullups10: null, pullups5: null, pushups15: null, inclineBarbell10: null,
    overheadPress10: null, bodyweightDips10: null, benchPress10: null,
  },
  movementConfirmations: Object.fromEntries(observedIds.map((id) =>
    [id, [...rawCatalog.exercises.find((entry) => entry.id === id).preconditions]])),
  emphasisMuscleIds: [], deprioritizedMuscleIds: [], excludedExerciseIds: [], excludedMuscleIds: [],
  preferredExerciseIds: [], split: "auto", periodization: "static", cycles: 7, deloadCycles: [],
};

const POSTHOG_SDK_FIXTURE = `(() => {
  window.__p4cPosthogInitCalls = 0;
  window.posthog = {
    init(_token, config) {
      window.__p4cPosthogInitCalls += 1;
      window.__p4cPosthogConfig = {
        hasBeforeSend: typeof config?.before_send === "function",
        hasBootstrapIdentity: !!config?.bootstrap?.distinctID,
      };
    },
    capture() {},
    has_opted_out_capturing() { return false; },
    opt_in_capturing() {},
    opt_out_capturing() {},
    startSessionRecording() {},
    stopSessionRecording() {},
    _requestQueue: { clear() {} },
  };
})();`;

let passed = 0;
const failures = [];

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

function sameValue(left, right) {
  return JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right));
}

function logicalDurableState(value) {
  const copy = clone(value);
  for (const key of ["_storageRevision", "_storageFollowUp", "_storageDraftTransaction", "_storageSetupActivation"]) {
    delete copy?.[key];
  }
  return copy;
}

function check(condition, message, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
    return true;
  }
  failures.push(message);
  console.error(`  ✗ ${message}`);
  if (detail !== undefined) console.error(`    Detail: ${typeof detail === "string" ? detail : JSON.stringify(detail, null, 2)}`);
  return false;
}

async function readIdb(page) {
  return page.evaluate(async ({ dbName, storeName, key }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.close();
        resolve(null);
        return;
      }
      const get = db.transaction(storeName, "readonly").objectStore(storeName).get(key);
      get.onsuccess = () => { db.close(); resolve(get.result ?? null); };
      get.onerror = () => { db.close(); reject(get.error); };
    };
  }), { dbName: DB_NAME, storeName: STORE_NAME, key: STATE_KEY });
}

async function readIdbValue(page, key) {
  return page.evaluate(async ({ dbName, storeName, key: requestedKey }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.close();
        resolve(null);
        return;
      }
      const get = db.transaction(storeName, "readonly").objectStore(storeName).get(requestedKey);
      get.onsuccess = () => { db.close(); resolve(get.result ?? null); };
      get.onerror = () => { db.close(); reject(get.error); };
    };
  }), { dbName: DB_NAME, storeName: STORE_NAME, key });
}

async function deleteIdbValue(page, key) {
  return page.evaluate(async ({ dbName, storeName, requestedKey }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.close();
        resolve(false);
        return;
      }
      const remove = db.transaction(storeName, "readwrite").objectStore(storeName).delete(requestedKey);
      remove.onsuccess = () => { db.close(); resolve(true); };
      remove.onerror = () => { db.close(); reject(remove.error); };
    };
  }), { dbName: DB_NAME, storeName: STORE_NAME, requestedKey: key });
}

function transferCookieFixture() {
  const segment = Buffer.alloc(32, 7).toString("base64url");
  const token = `v1.k1.${segment}.${segment}.${segment}`;
  const expiresAt = "2099-01-01T00:00:00.000Z";
  const payload = Buffer.from(JSON.stringify({ token, expiresAt }), "utf8").toString("base64url");
  return { token, expiresAt, value: `v1.${payload}` };
}

function parseMarker(raw) {
  if (raw === null) return null;
  try { return JSON.parse(raw); } catch { return { invalidRaw: raw }; }
}

async function readLogical(page, { flushDraft = true } = {}) {
  return page.evaluate(async ({ stateKey, uiKey, consentKey, identityKey, entryKey, draftKey, flushDraft: shouldFlush }) => {
    const parse = (key) => {
      const raw = localStorage.getItem(key);
      try { return raw == null ? null : JSON.parse(raw); } catch { return { invalidRaw: raw }; }
    };
    const draftHook = window.__repforgeWorkoutDraft;
    if (shouldFlush) await draftHook?.flush?.();
    const current = draftHook?.current?.() || null;
    const canonicalRaw = localStorage.getItem(draftKey);
    let persistedDraft = null;
    try {
      const parsed = window.RepForgeWorkoutDraft?.parse?.(canonicalRaw);
      if (parsed?.kind === "valid") persistedDraft = window.RepForgeWorkoutDraft.logicalCloneSection(parsed.draft);
    } catch {}
    const logicalDraft = persistedDraft || (current && window.RepForgeWorkoutDraft?.logicalCloneSection
      ? window.RepForgeWorkoutDraft.logicalCloneSection(current)
      : null);
    const candidateRaw = localStorage.getItem(entryKey);
    let candidate = null;
    try {
      const normalized = window.RepForgeProgramEntry?.normalizeSetupDraftEnvelope?.(candidateRaw);
      candidate = normalized?.ok ? normalized.value.envelope.state : null;
    } catch {}
    return {
      durableState: parse(stateKey),
      uiPreferences: window.__repforgeUi?.loadUiPrefs?.() || parse(uiKey),
      analytics: { enabled: localStorage.getItem(consentKey) !== "false" },
      telemetryIdentity: parse(identityKey),
      candidate,
      candidateRaw,
      draft: {
        current,
        logical: logicalDraft,
        raw: canonicalRaw,
        checkpoint: draftHook?.checkpoint?.() || null,
        read: draftHook?.read?.() || null,
      },
    };
  }, { stateKey: STATE_KEY, uiKey: UI_KEY, consentKey: CONSENT_KEY, identityKey: IDENTITY_KEY, entryKey: ENTRY_KEY, draftKey: DRAFT_KEY, flushDraft });
}

async function readStorageBytes(page) {
  return {
    local: await page.evaluate(() => Object.fromEntries(
      Array.from({ length: localStorage.length }, (_, index) => {
        const key = localStorage.key(index);
        return [key, localStorage.getItem(key)];
      }),
    )),
    idb: await readIdb(page),
  };
}

async function clearProfile(page) {
  await page.evaluate(async (dbName) => {
    localStorage.clear();
    sessionStorage.clear();
    await new Promise((resolve) => {
      const request = indexedDB.deleteDatabase(dbName);
      request.onsuccess = request.onerror = request.onblocked = () => resolve();
    });
    for (const registration of await navigator.serviceWorker?.getRegistrations?.() || []) {
      await registration.unregister();
    }
  }, DB_NAME);
}

async function flush(page) {
  await page.evaluate(async () => {
    await window.__repforgeStorage?.flush?.();
    await window.__repforgeWorkoutDraft?.flush?.();
    await window.__repforgeOnboarding?.flushDraft?.();
  });
}

async function activateProgram(page) {
  return page.evaluate(async (request) => {
    const compiler = window.RepForgeProgramCompiler;
    const catalog = window.RepForgeExerciseCatalog;
    if (!compiler || !catalog || typeof window.__repforgeFinalizeProgramSetup !== "function") {
      return { ok: false, code: "production-entry-finalization-unavailable" };
    }
    const generated = compiler.generateProgram(request, catalog.snapshot());
    if (!generated.ok) return { ok: false, code: "production-generation-failed", generated };
    const finalized = await window.__repforgeFinalizeProgramSetup({
      programDefinition: generated.value,
      name: "Install transfer oracle predecessor",
      answers: {},
      destination: "log",
      origin: "first-run",
      draftConfirmed: true,
      telemetryRoute: "recommend",
      entrySource: { route: "recommend", fingerprint: "install-transfer-oracle" },
    });
    await window.__repforgeStorage.flush();
    return { ok: !!(finalized?.localOk || finalized?.idbOk), finalized };
  }, REQUEST);
}

async function seedValidProfile(page) {
  return page.evaluate(async (profile) => {
    const current = window.__repforgeWorkoutDraft?.state?.();
    if (!current || typeof window.__repforgeCommitProposedState !== "function")
      return { ok: false, code: "production-state-commit-seam-unavailable" };
    const next = JSON.parse(JSON.stringify(current));
    next.profile = profile;
    const result = await window.__repforgeCommitProposedState(next);
    await window.__repforgeStorage?.flush?.();
    const stored = JSON.parse(localStorage.getItem("repforge_v1") || "null")?.profile;
    return { ok: !!(result?.localOk || result?.idbOk), result, stored };
  }, { sex: "female", birthDate: "1990-03-10", heightCm: 180, heightUnit: "cm", weightKg: 83, cardioExperience: "1_to_4y" });
}

async function saveWorkout(page) {
  const day = await page.evaluate(() => window.__repforgeWorkoutDraft.state()?.program?.[0]?.day || "Day 1");
  const entered = await page.evaluate((dayLabel) => window.__repforgeEnterWorkout({ day: dayLabel}), day);
  if (!entered) throw new Error(`production workout entry failed: ${JSON.stringify(entered)}`);
  await page.waitForSelector("#workoutShell:not(.hidden) #workout .exercise.is-current", { timeout: 10000 });
  const active = await page.evaluate(() => {
    const draft = window.__repforgeWorkoutDraft.current();
    const id = draft.session.selectedExerciseId;
    const exercise = draft.exercises[id];
    const setId = exercise.setOrder[0];
    return { id, setId, metrics: exercise.sets[setId].programmed.metrics.map((metric) => ({ id: metric.id, reps: metric.semantic === "reps" })) };
  });
  // Every programmed metric gets a real value through the Focus shelf.
  for (const { id: metricId, reps } of active.metrics) {
    const input = page.locator(`#workout .exercise.is-current .focus-shelf input[data-metric-id="${metricId}"]`);
    await input.waitFor({ state: "attached", timeout: 5000 });
    if (await input.getAttribute("aria-hidden") === "true") {
      await openShelfField(page, `#workout .exercise.is-current .focus-shelf [data-shelf-field="metric_${metricId}"]`);
    }
    await input.fill(String(reps ? 8 : 60));
  }
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  // One logged warm-up beside the sets: it saves as a warm-up row and as the session's learning record (Plan 085).
  await page.evaluate(async ({ id }) => {
    const hook = window.__repforgeWorkoutDraft, draft = hook.current();
    const metrics = draft.exercises[id].sets[draft.exercises[id].setOrder[0]].programmed.metrics;
    const values = Object.fromEntries(metrics.map((metric) => [metric.id, metric.semantic === "reps" ? "5" : "40"]));
    const plan = WarmupUi.warmupPlanOf(WarmupUi.warmupSuggest(sessionExercise(prog.find(id))));
    await hook.dispatch("addWarmupStep", { exerciseInstanceId: id, stepId: "transfer-warm", plan, values });
    await hook.dispatch("completeWarmupStep", { exerciseInstanceId: id, stepId: "transfer-warm", completedAt: new Date().toISOString() });
    await hook.flush();
  }, { id: active.id });
  const shelf = page.locator("#workout .exercise.is-current .focus-shelf");
  await shelf.locator('[data-shelf-field="rir"]').click();
  if (!await shelf.locator('[data-effchip][data-e="0"]').count()) {
    await shelf.locator("[data-effmenu]").click();
    await page.locator('#nativeContextMenu [data-menu-value="c"]').click();
    await page.locator("#nativeContextMenu").waitFor({ state: "detached" });
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    if (await shelf.locator('[data-shelf-field="rir"]').getAttribute("aria-pressed") !== "true") {
      await shelf.locator('[data-shelf-field="rir"]').click();
    }
  }
  await shelf.locator('[data-effchip][data-e="0"]').click();
  await shelf.locator('[data-partial-chip="2"]').click();
  await shelf.locator('[data-partial-chip="2"][aria-pressed="true"]').waitFor();
  await page.locator(`#workout .exercise.is-current [data-save="${active.id}_1"]`).click();
  await page.waitForFunction(({ id, setId }) =>
    typeof window.__repforgeWorkoutDraft.current()?.exercises?.[id]?.sets?.[setId]?.completion === "object",
  active, { timeout: 15000 });
  await finishEarly(page);
  await page.waitForFunction(() => document.querySelector("#sessionSummary")?.hidden === false, undefined, { timeout: 10000 });
  await page.locator("#sumDone").click();
  await page.waitForFunction(() => document.querySelector("#sessionSummary")?.hidden === true, undefined, { timeout: 10000 });
  await flush(page);
  // The session's learning record, named by the rows it was learned from (this lift gets no automatic suggestion, so the
  // record is written the way a lifter's own first warm-up would be).
  const written = await page.evaluate(async () => {
    const proposal = window.__repforgeWorkoutDraft.state();
    const warm = proposal.log.find((row) => row.origin === "suggested-warmup"), work = proposal.log.find((row) => !row.warmup && row.exerciseId === warm?.exerciseId);
    if (!warm || !work) return false;
    proposal.warmupObservations = { [warm.session]: { v: 1, observations: [{ v: 1, liftKey: "transfer-lift", exerciseId: warm.exerciseId,
      performedKey: String(work.performedLibraryId || work.performedMovementId), workingOrdinal: work.set, warmupOrdinals: [warm.warmupOrdinal],
      savedAt: Date.now(), resetGeneration: null, decision: "edited", workLoadKg: 60, barKg: null, earlierLift: null,
      stepGrid: [{ rungKg: 40, belowKg: 2.5, aboveKg: 2.5 }] }] } };
    return (await window.__repforgeCommitProposedState(proposal)).committed === true;
  });
  if (!written) throw new Error("the saved warm-up row was not available to name");
  await flush(page);
}

async function addCustomExercise(page) {
  return page.evaluate(async () => window.__repforgeSaveCustomExercise({
    id: "custom:install-transfer-oracle",
    name: "Install transfer custom movement",
    equipment: ["cable"],
    primary: "Chest",
    secondary: "Triceps",
    notes: "producer journey sentinel",
  }));
}

async function commitChange(page, { change, transitionId, successorProgramId }) {
  const proposed = await page.evaluate(async (args) => window.__repforgeProgramTransition?.proposeChange?.(args),
    { change, transitionId, successorProgramId, createdAt: CREATED_AT });
  if (!proposed?.ok) return proposed || { ok: false, code: "successor-proposal-seam-unavailable" };
  const confirmed = await page.evaluate(async ({ proposal, confirmedAt }) => window.__repforgeProgramTransition.confirmTransition({
    proposal,
    transitionId: proposal.transitionId,
    successorProgramId: proposal.successor.programId,
    confirmedAt,
    proposalHash: proposal.proposalHash,
    acknowledgedDraftRaw: null,
  }), { proposal: proposed.proposal, confirmedAt: TRANSITION_CONFIRMED_AT });
  await flush(page);
  return { ok: !!(confirmed?.ok && confirmed?.localOk && confirmed?.idbOk), proposed, confirmed };
}

async function createAcknowledgedDraft(page) {
  return page.evaluate(async () => {
    const hook = window.__repforgeWorkoutDraft;
    const day = hook?.state?.()?.program?.[0]?.day;
    if (!hook || typeof window.__repforgeEnterWorkout !== "function" || !day) return { ok: false, code: "draft-producer-seam-unavailable" };
    const entered = await window.__repforgeEnterWorkout({ day});
    const current = hook.current?.();
    const exerciseId = current?.exerciseOrder?.[0];
    const setId = exerciseId && current.exercises?.[exerciseId]?.setOrder?.[0];
    if (!entered || !current || !exerciseId || !setId) return { ok: false, code: "draft-initialization-failed" };
    const metricId = current.exercises[exerciseId].sets[setId].programmed?.metrics?.[0]?.id;
    if (!metricId) return { ok: false, code: "draft-metric-unavailable" };
    const edited = await hook.dispatch("editMetricValue", { exerciseInstanceId: exerciseId, setId, metricId, value: "11" });
    if (edited?.status !== "applied") return { ok: false, code: "draft-metric-edit-refused", edited };
    const repsId = current.exercises[exerciseId].sets[setId].programmed.metrics.find(metric => metric.semantic === "reps")?.id;
    if (!repsId) return { ok: false, code: "draft-reps-unavailable" };
    const target = { exerciseInstanceId: exerciseId, setId };
    await hook.dispatch("editMetricValue", { ...target, metricId: repsId, value: "8" });
    await hook.dispatch("setNumericEffort", { ...target, value: "0", partialReps: 0 });
    const partial = await hook.dispatch("setNumericEffort", { ...target, value: "0", partialReps: 3 });
    if (partial.status !== "applied") return { ok: false, code: "draft-partials-refused", partial };
    // A pending manual warm-up rides in the draft too.
    const metricsOf = current.exercises[exerciseId].sets[setId].programmed.metrics;
    const pendingValues = Object.fromEntries(metricsOf.map((metric) => [metric.id, metric.semantic === "reps" ? "5" : "30"]));
    const added = await hook.dispatch("addWarmupStep", { exerciseInstanceId: exerciseId, stepId: "transfer-pending", values: pendingValues,
      plan: WarmupUi.warmupPlanOf(WarmupUi.warmupSuggest(sessionExercise(prog.find(exerciseId)))) });
    if (added.status !== "applied") return { ok: false, code: "draft-warmup-refused", added };
    await hook.dispatch("setSessionNotes", { value: "install transfer acknowledged draft" });
    await hook.flush();
    const live = hook.current();
    return {
      ok: live?.schemaVersion === 2,
      logical: live && window.RepForgeWorkoutDraft.logicalCloneSection(live),
      raw: hook.raw(),
      checkpoint: hook.checkpoint(),
      read: hook.read(),
    };
  });
}

async function createCandidate(page) {
  return page.evaluate(async () => {
    const Entry = window.RepForgeProgramEntry;
    const services = window.__repforgeOnboarding?.services?.();
    if (!Entry || !services || typeof window.__repforgePersistSetupDraft !== "function") {
      return { ok: false, code: "entry-candidate-producer-seam-unavailable" };
    }
    const answers = { programName: "Install transfer candidate", daysPerWeek: 3 };
    const versions = services.currentVersions();
    const snapshot = window.__repforgeWorkoutDraft.state();
    let state = Entry.createState({
      draftId: "candidate-install-transfer-oracle",
      activeProgramRevisionAtStart: Number.isSafeInteger(snapshot?._storageRevision) ? snapshot._storageRevision : 0,
      now: new Date(Date.now() - 1000).toISOString(),
      versions,
    });
    state = Entry.selectRoute(state, "build");
    state = Entry.setAnswers(state, answers);
    // The app's own Build step: an empty canonical ProgramDefinition preview.
    const built = services.buildEmptyProgram(answers);
    if (!built?.ok) return { ok: false, code: "entry-candidate-build-failed", built };
    state = Entry.setResult(state, {
      fingerprint: built.fingerprint,
      name: built.name,
      selected: { id: "manual_build", source: "manual_build" },
      preview: built.preview,
    });
    state = Entry.advance(state).state;
    const persisted = await window.__repforgePersistSetupDraft(state);
    await window.__repforgeOnboarding.flushDraft();
    return {
      ok: persisted?.ok === true,
      persisted,
      candidate: window.__repforgeEntryState?.(),
      raw: localStorage.getItem("repforge_program_setup_draft_v1"),
    };
  });
}

async function setDeviceSections(page) {
  return page.evaluate(async () => {
    const before = localStorage.getItem("repforge_telemetry_identity_v1");
    await window.__repforgeUi.setTheme("dark");
    await window.__repforgeUi.setPref("effortChosen", true);
    await window.__repforgeUi.setPref("findingsSeen", ["first_check", "first_target"]);
    const consent = window.RepForgeTelemetry?.setEnabled?.(false);
    return {
      consent,
      identityBefore: before,
      identityAfter: localStorage.getItem("repforge_telemetry_identity_v1"),
      prefs: window.__repforgeUi?.loadUiPrefs?.(),
    };
  });
}

function sourceSections(observation) {
  const draft = observation.draft;
  return {
    durableState: { logicalCloneSection: () => clone(observation.durableState) },
    workoutDraft: {
      flush: async () => {},
      current: () => clone(draft.current),
      checkpoint: () => clone(draft.checkpoint),
      read: () => clone(draft.read),
      logicalCloneSection: () => clone(draft.logical),
    },
    programEntryDraft: { logicalCloneSection: () => clone(observation.candidate) },
    uiPreferences: { logicalCloneSection: () => clone(observation.uiPreferences) },
    analytics: { logicalCloneSection: () => clone(observation.analytics) },
    telemetryIdentity: { logicalCloneSection: () => clone(observation.telemetryIdentity) },
  };
}

async function buildEnvelope(observation) {
  const sections = sourceSections(observation);
  const captured = await Transfer.captureLogicalSnapshot(sections);
  check(captured.ok === true, "P3 RepForgeInstallTransfer captures all real producer sections", captured);
  if (!captured.ok) return null;
  const built = await Transfer.buildEnvelope({
    sections,
    source: {
      context: "browser",
      logicalInstallationId: observation.telemetryIdentity.installationId,
      sourceRevision: Number.isSafeInteger(observation.durableState?._storageRevision)
        ? observation.durableState._storageRevision
        : 0,
    },
    contract: Contract,
    crypto: webcrypto,
    createdAt: CREATED_AT,
    logicalSnapshot: captured.value,
  });
  check(built.ok === true, "P3 RepForgeInstallTransfer builds an envelope from the real source journey", built);
  if (!built.ok) return null;
  const validated = await Contract.validateEnvelopeIntegrity(built.value, webcrypto);
  check(validated.ok === true, "shared RepForgeInstallTransferContract validates the built envelope", validated);
  check(built.value.workoutDraft?.schemaVersion === 2 &&
    !Object.hasOwn(built.value.workoutDraft, "writer") &&
    !Object.hasOwn(built.value.workoutDraft, "revision"),
  "envelope carries acknowledged logical DraftV2 without writer/revision metadata");
  check(built.value.programEntryDraft?.schemaVersion === 1 &&
    !Object.hasOwn(built.value.programEntryDraft, "ownerId") &&
    !Object.hasOwn(built.value.programEntryDraft, "revision"),
  "envelope carries the normalized persisted entry candidate without its wrapper");
  return built.value;
}

function assertEnvelopeSourceFields(envelope) {
  check(envelope.uiPreferences?.effortChosen === true, "source envelope retains the explicit effort choice");
  const state = envelope?.durableState;
  check(sameValue(state?.profile, {
    sex: "female", birthDate: "1990-03-10", heightCm: 180, heightUnit: "cm", weightKg: 83, cardioExperience: "1_to_4y",
  }), "source envelope carries the valid profile record exactly", state?.profile);
  check(typeof state?.programMeta?.blockId === "string" && state.programMeta.blockId.length > 0,
    "source envelope retains final Plan 052 programMeta.blockId");
  check(state?.programMeta?.transitionIn?.status === "committed" &&
    typeof state.programMeta.transitionIn?.proposalHash === "string",
  "source envelope retains committed programMeta.transitionIn");
  check(Array.isArray(state?.programHistory) && state.programHistory.some((entry) => entry?.transitionOut?.successorProgramId),
    "source envelope retains programHistory transitionOut");
  check(state?.programMeta?.transitionIn?.transitionId === "transition-install-transfer-oracle" &&
    state.programMeta.id === "program-install-transfer-oracle-successor",
  "source envelope retains the committed fewer-days successor identity",
  { transitionIn: state?.programMeta?.transitionIn, id: state?.programMeta?.id });
  check(Array.isArray(state?.programMeta?.programDefinition?.days) &&
    state.programMeta.programDefinition.days.some((day) => day.kind === "training"),
  "source envelope carries the canonical ProgramDefinition of the active program");
  check(Array.isArray(state?.log) && state.log.length > 0 &&
    state.log.every((row) => Array.isArray(row.metricIds) && Array.isArray(row.metricValues) && row.loadingContext),
  "source envelope log rows are metric-schema rows");
  check(envelope?.programEntryDraft?.result?.preview?.programDefinition &&
    Array.isArray(envelope.programEntryDraft.result.preview.programDefinition.days),
  "source envelope entry candidate carries its Build ProgramDefinition preview");
  check(Array.isArray(state?.log) && state.log.length > 0 &&
    Array.isArray(state?.customExercises) && state.customExercises.some((entry) => entry.id === "custom:install-transfer-oracle"),
  "source envelope retains the real workout log and custom exercise");
}

function assertImportedLogical(actual, idbState, expected, label) {
  check(sameValue(logicalDurableState(actual.durableState), expected.durableState) &&
    sameValue(logicalDurableState(idbState), expected.durableState),
  `${label}: durable state is exact in localStorage and IndexedDB`);
  check(sameValue(actual.durableState?.profile, expected.durableState?.profile) &&
    sameValue(idbState?.profile, expected.durableState?.profile),
  `${label}: valid profile clone is exact in both replicas`, { local: actual.durableState?.profile, idb: idbState?.profile });
  check(sameValue(actual.draft.logical, expected.workoutDraft) &&
    actual.draft.checkpoint?.status === "valid" &&
    actual.draft.checkpoint.value?.kind === "committed" &&
    actual.draft.read?.status === "ok" && actual.draft.read.raw,
  `${label}: DraftV2 logical state and acknowledged checkpoint/current read back exactly`);
  check(sameValue(actual.candidate, expected.programEntryDraft), `${label}: persisted entry candidate reads back exactly`);
  check(sameValue(actual.uiPreferences, expected.uiPreferences) &&
    sameValue(actual.analytics, expected.analytics) &&
    sameValue(actual.telemetryIdentity, expected.telemetryIdentity),
  `${label}: UI preferences, consent, and telemetry identity read back exactly`);
}


async function captureObservedLogical(observation) {
  const captured = await Transfer.captureLogicalSnapshot(sourceSections(observation));
  if (!captured.ok) throw new Error(`logical observation capture failed: ${captured.code}`);
  return captured.value;
}

// Independent spec oracle (mirrors, but does not call, app.js's
// installTransferUiMeaningful): a device that only ever dwelt on the
// automatic landing/chooser can pick up entryLandingSeen and one guide's
// "shown" record purely from boot timing — never from a deliberate choice —
// so two genuine captures of the same underlying clone can differ only in
// this noise across repeated automatic boots. Strip it before comparing.
function normalizeAutomaticUi(prefs) {
  if (!prefs || typeof prefs !== "object") return prefs;
  const next = { ...prefs };
  delete next.__repforgePrefWrites;
  if (next.entryLandingSeen === true) delete next.entryLandingSeen;
  if (next.guideState && typeof next.guideState === "object" && !Array.isArray(next.guideState)) {
    const kept = Object.entries(next.guideState).filter(([id, record]) => {
      if (!record || typeof record !== "object" || Array.isArray(record)) return true;
      const isDefault = record.status === "unseen" && record.lastTransitionAt === null;
      const isAutomaticShown = ["entry", "install", "privacy"].includes(id) && record.status === "shown" &&
        Number.isSafeInteger(record.lastTransitionAt) && record.lastTransitionAt >= 0 && prefs.entryLandingSeen === true;
      return !isDefault && !isAutomaticShown;
    });
    if (kept.length) next.guideState = Object.fromEntries(kept);
    else delete next.guideState;
  }
  return next;
}

function cloneMatch(actual, idbState, expected) {
  const durableState = logicalDurableState(actual?.durableState);
  const expectedDurable = logicalDurableState(expected?.durableState);
  const sections = {
    durable: sameValue(durableState, expectedDurable) && sameValue(logicalDurableState(idbState), expectedDurable),
    draft: sameValue(actual?.draft?.logical, expected?.workoutDraft),
    candidate: sameValue(actual?.candidate, expected?.programEntryDraft),
    device: sameValue(normalizeAutomaticUi(actual?.uiPreferences), normalizeAutomaticUi(expected?.uiPreferences)) &&
      sameValue(actual?.analytics, expected?.analytics) &&
      sameValue(actual?.telemetryIdentity, expected?.telemetryIdentity),
  };
  const draftExpected = expected?.workoutDraft;
  if (draftExpected === null) {
    sections.draft = sections.draft && actual?.draft?.current === null && actual?.draft?.raw === null &&
      (actual?.draft?.checkpoint?.status === "absent" ||
        actual?.draft?.checkpoint?.value?.kind === "tombstone");
  } else {
    sections.draft = sections.draft && actual?.draft?.checkpoint?.status === "valid" &&
      actual.draft.checkpoint.value?.kind === "committed" &&
      actual?.draft?.read?.status === "ok" && typeof actual?.draft?.read?.raw === "string";
  }
  return { ...sections, all: Object.values(sections).every(Boolean) };
}

function assertFaultCloneChoice(actual, idbState, incoming, previous, label, incomingOnly = false) {
  const incomingMatch = cloneMatch(actual, idbState, incoming);
  const previousMatch = incomingOnly ? { all: false } : cloneMatch(actual, idbState, previous);
  check(incomingMatch.all || previousMatch.all,
    `${label}: boot exposes one complete incoming or previous clone, never mixed`,
    { incoming: incomingMatch, previous: previousMatch });
  return { incomingMatch, previousMatch };
}

function assertNoRemoteCommit(result, marker, network, label) {
  const calls = (network || []).filter((request) => request.method !== "GET" &&
    /(?:transfer|commit)/i.test(request.url));
  const unauthorizedFields = ["remoteCommitAuthorized", "remoteCommit", "commitAuthorized", "deleteAuthorized"]
    .some((key) => Object.hasOwn(result || {}, key) || Object.hasOwn(marker || {}, key));
  check(calls.length === 0 && !unauthorizedFields,
    `${label}: no remote-commit authorization or commit request before local proof`,
    { calls, unauthorizedFields, result, marker });
}

async function setImportFault(page, { point, mode = "throw" }) {
  await page.evaluate(({ point: faultPoint, mode: faultMode, uiKey }) => {
    window.__repforgeInstallTransferImportFault = (point) => {
      if (point !== faultPoint) return false;
      if (faultMode === "readback") {
        // The production hook is called after device sections and immediately
        // before logical read-back. This deliberate producer mutation turns
        // that boundary into a deterministic read-back mismatch without
        // copying the import normalizer into the test.
        const raw = localStorage.getItem(uiKey);
        const prefs = raw ? JSON.parse(raw) : {};
        prefs.__installTransferReadbackViolation = true;
        localStorage.setItem(uiKey, JSON.stringify(prefs));
        return false;
      }
      return true;
    };
  }, { point, mode, uiKey: UI_KEY });
}

async function removeImportFault(page) {
  await page.evaluate(() => { delete window.__repforgeInstallTransferImportFault; });
}

async function reloadAndObserveBoot(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  let booted = false;
  try {
    await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 5000 });
    booted = true;
  } catch {}
  return { booted, marker: await page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    try { return raw === null ? null : JSON.parse(raw); } catch { return { invalidRaw: raw }; }
  }, INSTALL_MARKER_KEY) };
}

async function openFreshContext(browser, { guides } = {}) {
  const context = await browser.newContext({ guides });
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
  return { context, page };
}

const P3_EVENT_WAITERS = new WeakMap();

function pushP3Event(events, entry) {
  events.push(entry);
  const waiters = P3_EVENT_WAITERS.get(events);
  if (!waiters) return;
  for (const notify of [...waiters]) notify();
}

async function interceptP3Endpoints(page, envelope, events, { commitFailures = 0, claimGate = null, onClaim = null } = {}) {
  const expiresAt = "2099-01-01T00:00:00.000Z";
  let remainingCommitFailures = commitFailures;
  const handler = async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    let body = null;
    try { body = request.postDataJSON(); } catch {}
    if (request.method() === "POST" && pathname === "/v1/transfers/claims") {
      pushP3Event(events, { kind: "claim", body });
      if (onClaim) onClaim();
      if (claimGate) await claimGate;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ envelope, expiresAt }),
      });
      return;
    }
    if (request.method() === "POST" && pathname === "/v1/transfers/claims/commit") {
      let marker = null;
      let inboundMarker = null;
      try {
        ({ marker, inboundMarker } = await page.evaluate(({ markerKey, inboundKey }) => {
          const parse = (key) => {
            const raw = localStorage.getItem(key);
            try { return raw === null ? null : JSON.parse(raw); } catch { return { invalidRaw: raw }; }
          };
          return { marker: parse(markerKey), inboundMarker: parse(inboundKey) };
        }, { markerKey: INSTALL_MARKER_KEY, inboundKey: INBOUND_MARKER_KEY }));
      } catch {}
      const status = remainingCommitFailures > 0 ? 503 : 200;
      if (remainingCommitFailures > 0) remainingCommitFailures -= 1;
      pushP3Event(events, { kind: "commit", body, markerAtRequest: marker, inboundAtRequest: inboundMarker, status });
      await route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(status === 200 ? { state: "deleted", expiresAt } : { state: "unavailable" }),
      });
      return;
    }
    await route.continue();
  };
  await page.route("**/v1/transfers/**", handler);
  return () => page.unroute("**/v1/transfers/**", handler).catch(() => {});
}

async function waitForTransferSettlement(page) {
  await page.waitForFunction(({ inboundKey, markerKey }) =>
    localStorage.getItem(inboundKey) === null &&
    localStorage.getItem(markerKey) === null,
  { inboundKey: INBOUND_MARKER_KEY, markerKey: INSTALL_MARKER_KEY },
  { timeout: 5000 });
}

async function openStandaloneTransferPage(browser, envelope, events, options = {}) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const cookie = transferCookieFixture();
  if (options.initScript) {
    await context.addInitScript(options.initScript, options.initArg);
  }
  await context.addInitScript(({ inboundKey, installKey }) => {
    window.__repforgeInboundLifecycle = [];
    const record = (kind, key, value) => {
      let parsed = null;
      try { parsed = JSON.parse(value); } catch { parsed = value; }
      window.__repforgeInboundLifecycle.push({ kind, key, value: parsed, timestamp: Date.now() });
    };
    const origSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, v) {
      if (k === inboundKey || k === installKey) record("set", k, v);
      return origSet.call(this, k, v);
    };
    const origRemove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function(k) {
      if (k === inboundKey || k === installKey) record("remove", k, null);
      return origRemove.call(this, k);
    };
  }, { inboundKey: INBOUND_MARKER_KEY, installKey: INSTALL_MARKER_KEY });
  await context.addInitScript(({ cookieValue, seedOnce }) => {
    const originalMatchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const result = originalMatchMedia(query);
      if (query !== "(display-mode: standalone)") return result;
      return { ...result, matches: true, media: query };
    };
    if (seedOnce && sessionStorage.getItem("__p4cStandaloneCookieSeeded") === "1") return;
    document.cookie = `repforge_transfer_v1=${cookieValue}; Path=/index.html; Max-Age=3600; SameSite=Lax`;
    if (seedOnce) sessionStorage.setItem("__p4cStandaloneCookieSeeded", "1");
  }, { cookieValue: cookie.value, seedOnce: options.seedCookieOnce === true });
  const removeRoutes = await interceptP3Endpoints(page, envelope, events, options);
  await page.goto(new URL("index.html", BASE).href, { waitUntil: "domcontentloaded" });
  if (options.waitForBoot !== false) await waitForAppBoot(page, { base: BASE });
  return { context, page, cookie, removeRoutes };
}

async function waitForP3Events(events, predicate, timeoutMs = 5000) {
  if (predicate(events)) return true;
  let waiters = P3_EVENT_WAITERS.get(events);
  if (!waiters) {
    waiters = new Set();
    P3_EVENT_WAITERS.set(events, waiters);
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (matched) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      waiters.delete(onEvent);
      resolve(matched);
    };
    const onEvent = () => {
      if (predicate(events)) finish(true);
    };
    const timer = setTimeout(() => finish(predicate(events)), timeoutMs);
    waiters.add(onEvent);
    onEvent();
  });
}

async function readSealedInboundClaim(page) {
  return page.evaluate(async (key) => {
    const raw = localStorage.getItem(key);
    let marker;
    try { marker = raw === null ? null : JSON.parse(raw); } catch { return { ok: false, code: "inbound-marker-invalid" }; }
    const sealed = marker?.sealedCredentials;
    const vault = window.RepForgeInstallTransfer?.createCredentialVault?.();
    if (!sealed || !vault?.unseal) return { ok: false, code: "sealed-inbound-credential-unavailable" };
    let pair;
    try { pair = await vault.unseal("standalone-inbound", sealed); }
    catch { return { ok: false, code: "sealed-inbound-unseal-failed" }; }
    if (typeof pair?.claimId !== "string") return { ok: false, code: "sealed-inbound-claim-id-missing" };
    const digestBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pair.claimId)));
    const claimIdDigest = [...digestBytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return { ok: true, phase: marker.phase, claimIdDigest, claimIdLength: pair.claimId.length };
  }, INBOUND_MARKER_KEY);
}

async function sha256HexText(value) {
  const bytes = new Uint8Array(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function runPreBootImportCase(browser, envelope) {
  console.log("\nPlan 053-P4b pre-telemetry first-boot import");
  const events = [];
  const initScript = ({ keys }) => {
    if (!window.__repforgePreBootInitialDevice) {
      window.__repforgePreBootInitialDevice = {
        prefs: localStorage.getItem(keys.ui),
        consent: localStorage.getItem(keys.consent),
        identity: localStorage.getItem(keys.identity),
      };
    }
    window.__repforgeTelemetryBoots = [];
    let installed;
    Object.defineProperty(window, "RepForgeTelemetry", {
      configurable: true,
      get: () => installed,
      set: (next) => {
        const originalBoot = next?.boot;
        const wrapped = { ...next };
        wrapped.boot = (...args) => {
          const before = {
            prefs: localStorage.getItem(keys.ui),
            consent: localStorage.getItem(keys.consent),
            identity: localStorage.getItem(keys.identity),
          };
          const status = Reflect.apply(originalBoot, next, args);
          window.__repforgeTelemetryBoots.push({
            before,
            after: {
              prefs: localStorage.getItem(keys.ui),
              consent: localStorage.getItem(keys.consent),
              identity: localStorage.getItem(keys.identity),
            },
            status: {
              enabled: status?.enabled,
              installationId: status?.installationId,
            },
          });
          return status;
        };
        installed = wrapped;
      },
    });
  };
  const { context, page, removeRoutes } = await openStandaloneTransferPage(browser, envelope, events, {
    waitForBoot: false,
    seedCookieOnce: true,
    initScript,
    initArg: { keys: { ui: UI_KEY, consent: CONSENT_KEY, identity: IDENTITY_KEY } },
  });
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
  try {
    let booted = true;
    try {
      await waitForAppBoot(page, { base: BASE });
    } catch (error) {
      booted = false;
      check(false, "pre-telemetry request allows normal first boot to complete", error.message);
    }
    const initial = await page.evaluate(() => window.__repforgePreBootInitialDevice);
    check(booted && initial?.prefs === null && initial?.consent === null && initial?.identity === null,
      "pre-telemetry destination begins without prefs, consent, or identity", initial);
    const boots = await page.evaluate(() => window.__repforgeTelemetryBoots || []);
    const firstBoot = boots[0];
    let beforeIdentity = null;
    try { beforeIdentity = JSON.parse(firstBoot?.before?.identity || "null"); } catch {}
    check(booted && boots.length >= 1 && beforeIdentity?.installationId === envelope.telemetryIdentity?.installationId,
      "RepForgeTelemetry boots only after preboot import binds the incoming identity", firstBoot);
    check(booted && firstBoot?.status?.installationId === envelope.telemetryIdentity?.installationId &&
      firstBoot?.status?.enabled === false && firstBoot?.before?.consent === "false",
    "preboot import preserves incoming installationId and disabled consent at telemetry boot", firstBoot);
    check(events.filter((event) => event.kind === "claim").length === 1 &&
      events.filter((event) => event.kind === "commit").length === 1,
    "pre-telemetry standalone boot performs one real claim and one acknowledged commit", events);
    const logical = await readLogical(page);
    const idb = await readIdb(page);
    if (booted) assertImportedLogical(logical, idb, envelope, "pre-telemetry destination");

    await page.reload({ waitUntil: "domcontentloaded" });
    let reloadBooted = true;
    try {
      await waitForAppBoot(page, { base: BASE });
    } catch (error) {
      reloadBooted = false;
      check(false, "pre-telemetry destination reload completes normally", error.message);
    }
    if (reloadBooted) {
      await flush(page);
      const afterReload = await readLogical(page);
      const afterReloadIdb = await readIdb(page);
      assertImportedLogical(afterReload, afterReloadIdb, envelope, "pre-telemetry destination after reload");
      check(events.filter((event) => event.kind === "claim").length === 1 &&
        events.filter((event) => event.kind === "commit").length === 1,
      "pre-telemetry destination reload does not replay an unclaimed transfer request", events);
    }
  } finally {
    await removeRoutes();
    await context.close();
  }
}

async function seedMeaningfulDestination(page, kind, envelope) {
  return page.evaluate(async ({ kind, draft, candidate, stateKey, draftKey, checkpointKey, entryKey, uiKey, consentKey, identityKey, dbName, storeName }) => {
    const parse = (value) => {
      try { return JSON.parse(value); } catch { return null; }
    };
    if (["effort-choice", "effort-choice-malformed"].includes(kind)) {
      const value = kind === "effort-choice" ? true : "yes";
      await window.__repforgeUi.setPref("effortChosen", value);
      return { ok: window.__repforgeUi.loadUiPrefs().effortChosen === value };
    }
    if (["findings-seen", "findings-unknown", "findings-malformed"].includes(kind)) {
      const prefs = parse(localStorage.getItem(uiKey)) || {};
      prefs.findingsSeen = kind === "findings-seen" ? ["first_check"] : kind === "findings-unknown" ? ["future-finding"] : "first_check";
      localStorage.setItem(uiKey, JSON.stringify(prefs));
      return { ok: true };
    }
    if (kind === "backup-cue-dismissed") {
      // "Not now" on the finish screen's backup cue (Packet E) is the lifter's own choice, kept in device preferences.
      const at = new Date().toISOString();
      await window.__repforgeUi.setPref("backupCueDismissedAt", at);
      return { ok: window.__repforgeUi.loadUiPrefs().backupCueDismissedAt === at };
    }
    if (kind === "invalid-pref-stamps") {
      const prefs = parse(localStorage.getItem(uiKey)) || {};
      localStorage.setItem(uiKey, JSON.stringify({ ...prefs, __repforgePrefWrites: { unknown: 7 } }));
      return { ok: true };
    }
    if (kind === "prefs-only") {
      await window.__repforgeUi.setTheme("dark");
      return { ok: window.__repforgeUi?.loadUiPrefs?.()?.theme === "dark" };
    }
    if (["unknown-guide", "wrong-version-guide", "missing-version-guide", "extra-field-guide", "invalid-timestamp-guide"].includes(kind)) {
      const prefs = parse(localStorage.getItem(uiKey)) || {};
      prefs.guideState = { ...(prefs.guideState || {}) };
      const id = kind === "unknown-guide" ? "future-user-guide" : "entry";
      const record = kind === "invalid-timestamp-guide"
        ? { version: 1, status: "shown", lastTransitionAt: "not-a-timestamp" }
        : { version: kind === "wrong-version-guide" ? 999 : 1, status: "unseen", lastTransitionAt: null };
      if (kind === "missing-version-guide") delete record.version;
      if (kind === "extra-field-guide") record.userDisposition = "keep";
      prefs.guideState[id] = record;
      localStorage.setItem(uiKey, JSON.stringify(prefs));
      return { ok: JSON.stringify(parse(localStorage.getItem(uiKey))?.guideState?.[id]) === JSON.stringify(record) };
    }
    if (kind === "explicit-consent" || kind === "disabled-consent") {
      window.RepForgeTelemetry.setEnabled(kind === "explicit-consent");
      return { ok: localStorage.getItem(consentKey) === String(kind === "explicit-consent") };
    }
    if (kind === "changed-identity") {
      const identity = parse(localStorage.getItem(identityKey));
      localStorage.setItem(identityKey, JSON.stringify({ ...identity, installationId: crypto.randomUUID() }));
      return { ok: true };
    }
    if (kind === "malformed-identity" || kind === "unknown-identity-field") {
      const raw = localStorage.getItem(identityKey);
      const identity = parse(raw);
      localStorage.setItem(identityKey, kind === "malformed-identity" ? "{broken" :
        JSON.stringify({ ...identity, futureField: "keep" }));
      return { ok: raw !== null };
    }
    if (kind === "consent-identity-only") {
      window.RepForgeTelemetry?.setEnabled?.(false);
      const identity = parse(localStorage.getItem(identityKey)) || {
        schemaVersion: 1, installationId: "destination-meaningful-identity", createdAt: "2026-10-10T09:00:00.000Z",
      };
      identity.installationId = "destination-meaningful-identity";
      localStorage.setItem(identityKey, JSON.stringify(identity));
      return { ok: localStorage.getItem(consentKey) === "false" && identity.installationId === "destination-meaningful-identity" };
    }
    if (kind === "draft-only") {
      const value = JSON.parse(JSON.stringify(draft));
      value.revision = 0;
      value.writer = { installationId: "destination-draft-installation", tabId: "destination-draft-tab", operationId: "destination-draft-seed" };
      value.program = { ...value.program, durableRevision: 0 };
      const serialized = window.RepForgeWorkoutDraft.serialize(value);
      if (serialized?.kind === "error") return { ok: false, code: "draft-serialize-failed", serialized };
      const checked = window.RepForgeWorkoutDraft.parse(JSON.stringify(serialized));
      if (checked?.kind !== "valid") return { ok: false, code: "draft-parse-failed", checked };
      const raw = JSON.stringify(serialized);
      localStorage.setItem(draftKey, raw);
      localStorage.setItem(checkpointKey, JSON.stringify({
        version: 1, kind: "committed", draftId: checked.draft.draftId, revision: checked.draft.revision,
        operationId: "destination-draft-seed", programFingerprint: checked.draft.program.programFingerprint, raw,
      }));
      return { ok: window.RepForgeWorkoutDraft.parse(raw)?.kind === "valid" };
    }
    if (kind === "candidate-only") {
      const Entry = window.RepForgeProgramEntry;
      const normalized = Entry?.normalizeSetupDraft?.(candidate);
      if (!normalized?.ok) return { ok: false, code: "candidate-normalize-failed", normalized };
      let persisted;
      try {
        persisted = Entry.advanceSetupDraftEnvelope({
          schemaVersion: Entry.SCHEMA_VERSION, draftId: normalized.value.draftId, revision: 0, ownerId: null,
          state: normalized.value,
        }, normalized.value, "destination-candidate-owner");
      } catch (error) {
        return { ok: false, code: "candidate-envelope-failed", error: error.message };
      }
      localStorage.setItem(entryKey, JSON.stringify(persisted));
      return { ok: Entry.normalizeSetupDraftEnvelope(localStorage.getItem(entryKey))?.ok === true };
    }
    if (kind === "unreadable-state") {
      localStorage.setItem(stateKey, "{unreadable-destination");
      await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.close(); resolve(); return;
          }
          const put = db.transaction(storeName, "readwrite").objectStore(storeName).put({ unreadable: true }, stateKey);
          put.onsuccess = () => { db.close(); resolve(); };
          put.onerror = () => { db.close(); reject(put.error); };
        };
      });
      return { ok: localStorage.getItem(stateKey) === "{unreadable-destination" };
    }
    return { ok: false, code: "unknown-seed" };
  }, {
    kind, draft: envelope.workoutDraft, candidate: envelope.programEntryDraft,
    stateKey: STATE_KEY, draftKey: DRAFT_KEY, checkpointKey: CHECKPOINT_KEY, entryKey: ENTRY_KEY,
    uiKey: UI_KEY, consentKey: CONSENT_KEY, identityKey: IDENTITY_KEY, dbName: DB_NAME, storeName: STORE_NAME,
  });
}

async function runFaultMatrix(browser, envelope) {
  console.log("\nPlan 053-P4b deterministic import fault matrix");
  const faults = [
    { label: "after marker", point: "after-marker" },
    { label: "after durable state", point: "after-durable" },
    { label: "after DraftV2", point: "after-draft" },
    { label: "after candidate", point: "after-candidate" },
    { label: "after device sections", point: "before-readback" },
    { label: "read-back mismatch", point: "before-readback", mode: "readback" },
    { label: "after local committed", point: "after-local-committed", incomingOnly: true },
  ];
  for (const fault of faults) {
    const { context, page } = await openFreshContext(browser);
    const network = [];
    const onRequest = (request) => network.push({ method: request.method(), url: request.url() });
    page.on("request", onRequest);
    try {
      const previousObservation = await readLogical(page);
      const previous = await captureObservedLogical(previousObservation);
      await setImportFault(page, fault);
      let result;
      try { result = await importInto(page, envelope); }
      catch (error) { result = { thrown: error.message }; }
      await removeImportFault(page);
      const markerBefore = await page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        try { return raw === null ? null : JSON.parse(raw); } catch { return { invalidRaw: raw }; }
      }, INSTALL_MARKER_KEY);
      check(result?.ok === false, `${fault.label}: injected fault returns a non-success result`, result);
      check(markerBefore?.phase === (fault.incomingOnly ? "local-committed" : "importing"),
        `${fault.label}: marker records the interrupted import phase`, markerBefore);
      const recovery = await reloadAndObserveBoot(page);
      check(recovery.booted, `${fault.label}: reload/boot settles after the interrupted import`, recovery);
      const actual = await readLogical(page, { flushDraft: false });
      const idb = await readIdb(page);
      assertFaultCloneChoice(actual, idb, envelope, previous, fault.label, fault.incomingOnly === true);
      if (fault.incomingOnly) {
        check(recovery.marker?.phase === "local-committed" &&
          typeof recovery.marker?.transactionId === "string" &&
          typeof recovery.marker?.claimIdDigest === "string",
        "after local committed: reload exposes the retained deletion-retry marker instead of rolling back",
        recovery.marker);
      }
      if (!fault.incomingOnly) assertNoRemoteCommit(result, recovery.marker || markerBefore, network, fault.label);
    } finally {
      page.off("request", onRequest);
      await context.close();
    }
  }
}

async function runFreshDestinationReloads(browser, envelope) {
  for (const reloads of [0, 1, 2]) {
    const context = await browser.newContext({ guides: "live" });
    try {
      const page = await context.newPage();
      page.on("dialog", dialog => dialog.dismiss().catch(() => {}));
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await waitForAppBoot(page, { base: BASE });
      for (let count = 0; count < reloads; count++) {
        await page.reload({ waitUntil: "domcontentloaded" });
        await waitForAppBoot(page, { base: BASE });
      }
      const before = await readStorageBytes(page);
      const result = await importInto(page, envelope);
      check(result?.ok === true, `fresh destination accepts transfer after ${reloads} reloads`, { result, device: { prefs: before.local[UI_KEY], consent: before.local[CONSENT_KEY], identity: before.local[IDENTITY_KEY] } });
      if (result?.ok === true) {
        const actual = await readLogical(page);
        assertImportedLogical(actual, await readIdb(page), envelope, `fresh destination after ${reloads} reloads`);
        if (reloads === 0) {
          check(result?.ok === true, "ordinary first boot stays eligible without initializing findingsSeen", result);
          check(sameValue(actual.uiPreferences.findingsSeen, envelope.uiPreferences.findingsSeen),
            "install transfer carries seen finding ids to the fresh device");
        }
      }
    } finally { await context.close(); }
  }
}

async function runMeaningfulDestinationMatrix(browser, envelope, only = null) {
  console.log("\nPlan 053-P4b meaningful-destination refusal matrix");
  const cases = [
    ["prefs-only", "prefs-only"],
    ["malformed preference stamps", "invalid-pref-stamps"],
    ["effort choice", "effort-choice"],
    ["malformed effort choice", "effort-choice-malformed"],
    ["seen findings only", "findings-seen"],
    ["unknown finding preference", "findings-unknown"],
    ["malformed finding preference", "findings-malformed"],
    ["backup cue dismissal", "backup-cue-dismissed"],
    ["unknown-guide-only", "unknown-guide"],
    ["wrong-version-guide-only", "wrong-version-guide"],
    ["missing-version-guide-only", "missing-version-guide"],
    ["extra-field-guide-only", "extra-field-guide"],
    ["invalid-timestamp-guide-only", "invalid-timestamp-guide"],
    ["explicit enabled consent", "explicit-consent"],
    ["explicit disabled consent", "disabled-consent"],
    ["changed valid identity", "changed-identity"],
    ["malformed identity after reload", "malformed-identity"],
    ["unknown identity field after reload", "unknown-identity-field"],
    ["consent/identity-only", "consent-identity-only"],
    ["DraftV2-only", "draft-only"],
    ["candidate-only", "candidate-only"],
    ["unreadable state", "unreadable-state"],
  ];
  for (const [label, kind] of cases.filter(([, kind]) => !only || kind === only)) {
    const { context, page } = await openFreshContext(browser);
    const network = [];
    const onRequest = (request) => network.push({ method: request.method(), url: request.url() });
    page.on("request", onRequest);
    try {
      const seeded = await seedMeaningfulDestination(page, kind, envelope);
      check(seeded.ok === true, `${label}: deterministic meaningful state is seeded through current APIs`, seeded);
      if (["explicit-consent", "disabled-consent", "malformed-identity", "unknown-identity-field"].includes(kind)) {
        await page.reload({ waitUntil: "domcontentloaded" });
        await waitForAppBoot(page, { base: BASE });
      }
      const before = await readStorageBytes(page);
      let result;
      try { result = await importInto(page, envelope); }
      catch (error) { result = { thrown: error.message }; }
      const after = await readStorageBytes(page);
      check(result?.ok === false, `${label}: import refuses the meaningful destination`, result);
      check(sameValue(after.local, before.local) && sameValue(after.idb, before.idb),
        `${label}: refusal occurs before any local or IndexedDB mutation`, { before, after });
      assertNoRemoteCommit(result, null, network, label);
    } finally {
      page.off("request", onRequest);
      await context.close();
    }
  }
}

/* The device rest record (repforge_rest_v1) is not destination data: a fresh destination that holds only it is still eligible,
   and an accepted transfer replaces the draft, which ends that rest and removes the record. */
async function runRestRecordIsNotDestinationData(browser, envelope) {
  console.log("\nA device rest record alone does not make the destination meaningful");
  const REST_KEY = "repforge_rest_v1";
  const { context, page } = await openFreshContext(browser);
  try {
    await page.evaluate((key) => {
      const now = Date.now();
      localStorage.setItem(key, JSON.stringify({ draftId: "rest-record-only", restId: "rest-record-only",
        rest: { kind: "running", deadlineMs: now + 60000, lengthSec: 60, exerciseId: null, rang: false, expiresAt: now + 3660000 } }));
    }, REST_KEY);
    const result = await importInto(page, envelope);
    check(result?.ok === true, "a fresh destination holding only a rest record accepts the transfer", result);
    const after = await page.evaluate((key) => localStorage.getItem(key), REST_KEY);
    check(after === null, "the accepted transfer removes the device rest record", after);
  } finally {
    await context.close();
  }
}

async function runP4cStandaloneClaimCommit(browser, envelope) {
  console.log("\nPlan 053-P4c A standalone cookie claim/import/commit boundary");
  const events = [];
  const { context, page, cookie, removeRoutes } = await openStandaloneTransferPage(browser, envelope, events);
  try {
    const lifecycle = await page.evaluate(() => window.__repforgeInboundLifecycle || []);
    const claimEvents = events.filter((event) => event.kind === "claim");
    const commitEvents = events.filter((event) => event.kind === "commit");

    const cleanupPendingEntry = lifecycle.find((e) =>
      e.key === INBOUND_MARKER_KEY && e.kind === "set" &&
      e.value?.phase === "cleanup-pending" && e.value?.remoteState === "deleted"
    );
    const cleanupPendingMarker = cleanupPendingEntry?.value || null;
    const inboundCredential = cleanupPendingMarker?.sealedCredentials ||
      commitEvents[0]?.inboundAtRequest?.sealedCredentials;
    const inboundValid = !!inboundCredential &&
      cleanupPendingMarker?.phase === "cleanup-pending" &&
      !JSON.stringify(cleanupPendingMarker).includes(cookie.token);

    const actual = await readLogical(page, { flushDraft: false });
    const idb = await readIdb(page);
    const imported = cloneMatch(actual, idb, envelope).all;

    const commitAfterProof = commitEvents.length === 1 &&
      commitEvents[0]?.markerAtRequest?.phase === "local-committed";

    await waitForTransferSettlement(page);

    const finalInbound = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INBOUND_MARKER_KEY));
    const finalLocalMarker = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const finalIdbMarker = await readIdbValue(page, INSTALL_MARKER_KEY);
    const cleanup = commitEvents.length === 1 &&
      finalInbound === null && finalLocalMarker === null && finalIdbMarker === null;

    check(claimEvents.length === 1 && inboundValid &&
      typeof claimEvents[0]?.body?.claimId === "string" && claimEvents[0].body.claimId.length >= 22 &&
      imported && commitAfterProof && cleanup,
    "P4c-A: standalone cookie claim/import/commit/cleanup is wired through the real app boot",
    {
      claimCount: claimEvents.length,
      inboundPhase: cleanupPendingMarker?.phase || commitEvents[0]?.inboundAtRequest?.phase || null,
      imported,
      durableProgramLength: actual.durableState?.program?.length,
      idbMatches: sameValue(logicalDurableState(idb), envelope.durableState),
      commitCount: commitEvents.length, commitAfterProof,
      finalInboundPhase: finalInbound?.phase || null,
      cleanupSettled: cleanup,
    });
  } finally {
    await removeRoutes();
    await context.close();
  }
}

async function runP4cConcurrentImport(browser, envelope) {
  console.log("\nPlan 053-P4c B concurrent same-storage import arbitration");
  const context = await browser.newContext();
  await context.addInitScript(({ markerKey }) => {
    window.__repforgeTransferLockNames = [];
    window.__repforgeTransferStorageSignals = [];
    try {
      const original = navigator.locks?.request?.bind(navigator.locks);
      if (original) {
        navigator.locks.request = (name, ...args) => {
          window.__repforgeTransferLockNames.push(String(name));
          return original(name, ...args);
        };
      }
    } catch {}
    window.addEventListener("storage", (event) => {
      if (event.key === markerKey || event.key === "repforge_transfer_inbound_v1") {
        window.__repforgeTransferStorageSignals.push({ key: event.key, value: event.newValue });
      }
    });
  }, { markerKey: INSTALL_MARKER_KEY });
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  try {
    await Promise.all([pageA.goto(BASE, { waitUntil: "domcontentloaded" }), pageB.goto(BASE, { waitUntil: "domcontentloaded" })]);
    await Promise.all([waitForAppBoot(pageA, { base: BASE }), waitForAppBoot(pageB, { base: BASE })]);
    const results = await Promise.all([
      importInto(pageA, envelope, { retainCredentials: true }),
      importInto(pageB, envelope, { retainCredentials: true }),
    ]);
    const markerA = parseMarker(await pageA.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const markerB = parseMarker(await pageB.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const observations = await Promise.all([pageA, pageB].map(async (page) => ({
      logical: await readLogical(page, { flushDraft: false }),
      idb: await readIdb(page),
      locks: await page.evaluate(() => window.__repforgeTransferLockNames || []),
      signals: await page.evaluate(() => window.__repforgeTransferStorageSignals || []),
    })));
    const oneSuccessfulTransaction = results.filter((result) => result?.ok === true).length === 1 &&
      sameValue(markerA, markerB) && typeof markerA?.transactionId === "string";
    const noMixedSections = observations.every(({ logical, idb }) => cloneMatch(logical, idb, envelope).all);
    const freezeSignal = observations.some(({ locks, signals }) =>
      locks.includes("install-transfer") || signals.some((signal) => signal.key === INBOUND_MARKER_KEY));
    check(oneSuccessfulTransaction && noMixedSections && freezeSignal,
      "P4c-B: one cross-tab import transaction owns the marker, freezes the sibling, and exposes no mixed clone",
      {
        results: results.map((result) => ({ ok: result?.ok, code: result?.code, phase: result?.phase })),
        markerIds: [markerA?.transactionId, markerB?.transactionId],
        lockNames: observations.map((observation) => observation.locks),
        storageSignalCounts: observations.map((observation) => observation.signals.length),
        oneSuccessfulTransaction, noMixedSections, freezeSignal,
      });
  } finally {
    await context.close();
  }
}

async function runP4cMarkerContract(browser, envelope) {
  console.log("\nPlan 053-P4c C mirrored marker and fail-closed validation");
  const initialEvents = [];
  const initial = await openStandaloneTransferPage(browser, envelope, initialEvents, { commitFailures: 1 });
  let markerMirror = false;
  let claimBinding = false;
  let localMarker = null;
  let idbMarker = null;
  try {
    await waitForP3Events(initialEvents, (events) =>
      events.filter((event) => event.kind === "claim").length === 1 &&
      events.filter((event) => event.kind === "commit").length === 1);
    localMarker = parseMarker(await initial.page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    idbMarker = await readIdbValue(initial.page, INSTALL_MARKER_KEY);
    const inboundClaim = await readSealedInboundClaim(initial.page);
    const claimEvent = initialEvents.find((event) => event.kind === "claim");
    const claimEventDigest = typeof claimEvent?.body?.claimId === "string"
      ? await sha256HexText(claimEvent.body.claimId)
      : null;
    markerMirror = localMarker !== null && sameValue(localMarker, idbMarker);
    claimBinding = inboundClaim.ok && inboundClaim.phase === "local-committed" &&
      localMarker?.claimIdDigest === inboundClaim.claimIdDigest &&
      claimEventDigest === inboundClaim.claimIdDigest;
  } finally {
    await initial.removeRoutes();
    await initial.context.close();
  }

  const mutations = [
    ["version", (marker) => ({ ...marker, version: 2 })],
    ["claim-id-digest", (marker) => ({ ...marker, claimIdDigest: "0".repeat(64) })],
    ["created-at", (marker) => ({ ...marker, createdAt: "not-a-timestamp" })],
    ["expected-local-revision", (marker) => ({ ...marker, expectedLocalRevision: -1 })],
    ["canonical-hash", (marker) => ({
      ...marker,
      incoming: { ...marker.incoming, integrity: { canonicalPayloadHash: "0".repeat(64) } },
    })],
  ];
  const outcomes = [];
  for (const [label, mutate] of mutations) {
    const events = [];
    const fresh = await openStandaloneTransferPage(browser, envelope, events, { commitFailures: 1 });
    try {
      await waitForP3Events(events, (observed) =>
        observed.filter((event) => event.kind === "claim").length === 1 &&
        observed.filter((event) => event.kind === "commit").length === 1);
      const marker = parseMarker(await fresh.page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
      await fresh.page.evaluate(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), {
        key: INSTALL_MARKER_KEY, value: mutate(marker),
      });
      const recovery = await reloadAndObserveBoot(fresh.page);
      outcomes.push({ label, booted: recovery.booted, marker: recovery.marker });
    } finally {
      await fresh.removeRoutes();
      await fresh.context.close();
    }
  }
  const failClosed = outcomes.every((outcome) => outcome.booted === false && outcome.marker !== null);
  check(markerMirror && claimBinding && failClosed,
    "P4c-C: a real claimed transfer mirrors its claim-bound marker and every divergent version/digest/timestamp/revision/hash fails closed without clearing it",
    {
      markerMirror, claimBinding,
      localPhase: localMarker?.phase,
      localTransactionId: localMarker?.transactionId,
      idbMarker,
      outcomes: outcomes.map((outcome) => ({ label: outcome.label, booted: outcome.booted, markerPhase: outcome.marker?.phase })),
    });
}

async function seedSettingsOnlyDestination(page) {
  return page.evaluate(async () => {
    const current = window.__repforgeWorkoutDraft?.state?.();
    if (!current || typeof window.__repforgeCommitProposedState !== "function") {
      return { ok: false, code: "production-state-commit-seam-unavailable" };
    }
    const next = JSON.parse(JSON.stringify(current));
    next.settings = { ...next.settings, jumpPct: 7.5 };
    const result = await window.__repforgeCommitProposedState(next);
    await window.__repforgeStorage?.flush?.();
    return {
      ok: !!(result?.localOk || result?.idbOk),
      result,
      settings: JSON.parse(localStorage.getItem("repforge_v1") || "null")?.settings,
      program: JSON.parse(localStorage.getItem("repforge_v1") || "null")?.program,
      log: JSON.parse(localStorage.getItem("repforge_v1") || "null")?.log,
    };
  });
}

async function seedProfileOnlyDestination(page, profile) {
  return page.evaluate(async ({ profile, stateKey, dbName, storeName }) => {
    let state;
    try { state = JSON.parse(localStorage.getItem(stateKey) || "null"); }
    catch { return { ok: false, code: "destination-state-unreadable" }; }
    if (!state || typeof state !== "object") return { ok: false, code: "destination-state-missing" };
    const seeded = { ...state, profile };
    localStorage.setItem(stateKey, JSON.stringify(seeded));
    await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.close(); reject(new Error("destination-state-store-missing")); return;
        }
        const transaction = db.transaction(storeName, "readwrite");
        transaction.objectStore(storeName).put(seeded, stateKey);
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = () => { db.close(); reject(transaction.error); };
        transaction.onabort = () => { db.close(); reject(transaction.error || new Error("destination-state-write-aborted")); };
      };
    });
    return { ok: true, seededProfile: seeded.profile };
  }, { profile, stateKey: STATE_KEY, dbName: DB_NAME, storeName: STORE_NAME });
}

async function runProfileDestinationProtection(browser, envelope) {
  console.log("\nPlan 072 OD-4 profile-only destination protection after boot and reload");
  const profiles = [
    ["valid explicit profile", { sex: "female", birthDate: "1990-03-10", heightCm: 180, heightUnit: "cm", weightKg: 83 }],
    ["unknown profile record", { sex: "female", futureAnswer: "retain-me" }],
    ["malformed profile record", { sex: "female", weightKg: 0 }],
    ["object birth date", { sex: "female", birthDate: { raw: "retain-me" }, weightKg: 83 }],
    ["invalid birth date", { sex: "female", birthDate: "not-a-date", weightKg: 83 }],
    ["string weight", { sex: "female", birthDate: "1990-03-10", weightKg: "83" }],
  ];
  for (const [label, profile] of profiles) {
    const { context, page } = await openFreshContext(browser);
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    try {
      const seeded = await seedProfileOnlyDestination(page, profile);
      await page.reload({ waitUntil: "domcontentloaded" });
      let booted = false;
      let bootError = null;
      try {
        await waitForAppBoot(page, { base: BASE, timeout: 10000 });
        booted = true;
        await flush(page);
      } catch (error) {
        bootError = error.message;
      }
      const observed = await page.evaluate(({ stateKey }) => {
        try { return JSON.parse(localStorage.getItem(stateKey) || "null")?.profile ?? null; }
        catch { return null; }
      }, { stateKey: STATE_KEY });
      check(seeded.ok && booted && sameValue(observed, profile),
        `${label}: profile record survives ordinary boot and reload unchanged`, { seeded, booted, bootError, pageErrors, observed, profile });

      if (label === "valid explicit profile" && booted) {
        const initialBodyweight = await page.locator("#sessionBodyweight").inputValue();
        check(initialBodyweight === "83",
          "valid profile weight still prefills the production session field", { initialBodyweight });
      }

      const before = await readStorageBytes(page);
      let result;
      try { result = await importInto(page, envelope); }
      catch (error) { result = { thrown: error.message }; }
      const after = await readStorageBytes(page);
      check(result?.ok === false && result?.code === "destination-meaningful",
        `${label}: the explicit profile makes production transfer import refuse before overwrite`, result);
      check(sameValue(after.local, before.local) && sameValue(after.idb, before.idb),
        `${label}: refused import preserves profile and all destination storage bytes`, { before, after });
    } finally {
      await context.close();
    }
  }
}

async function runMalformedProfileSettings(browser) {
  console.log("\nPlan 072 OD-4 malformed profile values stay out of Settings consumers");
  const profiles = [
    ["malformed birth date only", { birthDate: { raw: "retain-me" } }, 0, ["retain-me"]],
    ["unknown-only profile", { futureAnswer: "retain-me" }, 0, ["retain-me"]],
    ["object birth date", { sex: "female", birthDate: { raw: "retain-me" }, weightKg: 83 }, 2, ["retain-me"]],
    ["invalid birth date", { sex: "female", birthDate: "not-a-date", weightKg: 83 }, 2, ["Invalid Date", "not-a-date"]],
    ["string weight", { sex: "female", birthDate: "1990-03-10", weightKg: "83" }, 2, ["83"]],
  ];
  const { context, page } = await openFreshContext(browser, { guides: "read" });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  try {
    const activated = await activateProgram(page);
    check(activated.ok, "Settings fixture has a production-activated program", activated);
    for (const [label, profile, expectedRows, excludedText] of profiles) {
      const errorCount = pageErrors.length;
      const seeded = await seedProfileOnlyDestination(page, profile);
      await page.reload({ waitUntil: "domcontentloaded" });
      let booted = false;
      let bootError = null;
      try {
        await waitForAppBoot(page, { base: BASE, timeout: 10000 });
        booted = true;
        await flush(page);
      } catch (error) {
        bootError = error.message;
      }
      const observed = await page.evaluate(({ stateKey }) => {
        try { return JSON.parse(localStorage.getItem(stateKey) || "null")?.profile ?? null; }
        catch { return null; }
      }, { stateKey: STATE_KEY });
      check(seeded.ok && booted && sameValue(observed, profile),
        `${label}: malformed raw record survives ordinary boot and reload`, { seeded, booted, bootError, observed, profile, pageErrors });

      if (label === "string weight" && booted) {
        const initialBodyweight = await page.locator("#sessionBodyweight").inputValue();
        check(initialBodyweight === "",
          "invalid raw profile weight does not prefill the production session field at boot", { initialBodyweight });
      }

      if (booted) {
        await page.click("#openSettings");
        await page.waitForSelector("#restSecRow", { timeout: 10000 });
      }
      const settings = booted ? await page.evaluate(() => ({
        visible: document.querySelector("#settings")?.classList.contains("active") ?? false,
        profileRowHidden: document.querySelector("#profileRow")?.hidden ?? true,
        values: [...(document.querySelector("#profileList")?.querySelectorAll("dd") || [])].map((node) => node.textContent),
        profileText: document.querySelector("#profileList")?.textContent || "",
      })) : null;
      let clearActionVisible = false;
      let profileDeletedAndStillDeletedAfterReload = false;
      if ((label === "malformed birth date only" || label === "unknown-only profile") &&
        booted && settings?.visible && !settings.profileRowHidden) {
        await page.click("#profileRow");
        await page.waitForFunction(() => document.querySelector("#profileRow")?.getAttribute("aria-expanded") === "true");
        clearActionVisible = await page.locator("#profileClear").isVisible();
        if (clearActionVisible) {
          page.removeAllListeners("dialog");
          page.once("dialog", (dialog) => dialog.accept());
          await page.click("#profileClear");
          page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
          await page.waitForFunction(({ stateKey }) => {
            try {
              const state = JSON.parse(localStorage.getItem(stateKey) || "null");
              return state && !Object.prototype.hasOwnProperty.call(state, "profile");
            } catch { return false; }
          }, { stateKey: STATE_KEY });
          await page.reload({ waitUntil: "domcontentloaded" });
          let deleteReloadBooted = false;
          try {
            await waitForAppBoot(page, { base: BASE, timeout: 10000 });
            deleteReloadBooted = true;
            await flush(page);
          } catch {}
          profileDeletedAndStillDeletedAfterReload = deleteReloadBooted && await page.evaluate(({ stateKey }) => {
            try {
              const state = JSON.parse(localStorage.getItem(stateKey) || "null");
              return !!state && !Object.prototype.hasOwnProperty.call(state, "profile");
            } catch { return false; }
          }, { stateKey: STATE_KEY });
        }
      }
      const currentErrors = pageErrors.slice(errorCount);
      check(booted && settings?.visible && !settings.profileRowHidden && settings.values.length === expectedRows &&
        excludedText.every((value) => !settings.profileText.includes(value)) && currentErrors.length === 0 &&
        ((label !== "malformed birth date only" && label !== "unknown-only profile") ||
          (clearActionVisible && profileDeletedAndStillDeletedAfterReload)),
      `${label}: Settings displays only valid values and its explicit Delete action removes the raw record through reload`,
      { settings, clearActionVisible, profileDeletedAndStillDeletedAfterReload, currentErrors, bootError });

    }
  } finally {
    await context.close();
  }
}

async function runP4cSettingsOnlyDestination(browser, envelope) {
  console.log("\nPlan 053-P4c D non-default durable-settings destination refusal");
  const { context, page } = await openFreshContext(browser);
  const network = [];
  const onRequest = (request) => network.push({ method: request.method(), url: request.url() });
  page.on("request", onRequest);
  try {
    const seeded = await seedSettingsOnlyDestination(page);
    const before = await readStorageBytes(page);
    let result;
    try { result = await importInto(page, envelope); }
    catch (error) { result = { thrown: error.message }; }
    const after = await readStorageBytes(page);
    const transferRequests = network.filter((request) => request.method !== "GET" && /\/v1\/transfers\//.test(request.url()));
    check(seeded.ok && result?.ok === false && sameValue(before.local, after.local) && sameValue(before.idb, after.idb) &&
      transferRequests.length === 0,
    "P4c-D: a destination with only non-default durable settings refuses before claim or mutation",
    {
      seeded: { ok: seeded.ok, jumpPct: seeded.settings?.jumpPct, programLength: seeded.program?.length, logLength: seeded.log?.length },
      result: { ok: result?.ok, code: result?.code, state: result?.state },
      unchanged: sameValue(before.local, after.local) && sameValue(before.idb, after.idb), transferRequests,
    });
  } finally {
    page.off("request", onRequest);
    await context.close();
  }
}

async function runP4cCommittedMutationRecovery(browser, envelope) {
  console.log("\nPlan 053-P4c E local-committed mutation and remote-delete retry");
  const events = [];
  const { context, page, cookie, removeRoutes } = await openStandaloneTransferPage(browser, envelope, events, { commitFailures: 1 });
  try {
    await waitForP3Events(events, (observed) =>
      observed.filter((event) => event.kind === "claim").length === 1 &&
      observed.filter((event) => event.kind === "commit").length === 1);
    const claimEvent = events.find((event) => event.kind === "claim");
    const firstCommit = events.find((event) => event.kind === "commit");
    const markerBefore = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const inboundBefore = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INBOUND_MARKER_KEY));
    const sealedClaim = await readSealedInboundClaim(page);
    await page.evaluate((key) => {
      if (typeof window.__repforgeUi?.setTheme === "function") {
        window.__repforgeUi.setTheme("light");
        return;
      }
      const prefs = JSON.parse(localStorage.getItem(key) || "{}");
      prefs.theme = "light";
      localStorage.setItem(key, JSON.stringify(prefs));
    }, UI_KEY);
    let booted = true;
    try { await waitForAppBoot(page, { base: BASE }); }
    catch {}
    await page.reload({ waitUntil: "domcontentloaded" });
    try { await waitForAppBoot(page, { base: BASE }); }
    catch { booted = false; }
    await waitForP3Events(events, (observed) => observed.filter((event) => event.kind === "commit").length >= 2);
    const ui = parseMarker(await page.evaluate((key) => localStorage.getItem(key), UI_KEY));
    const durable = parseMarker(await page.evaluate((key) => localStorage.getItem(key), STATE_KEY));
    const markerAfter = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const inboundAfter = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INBOUND_MARKER_KEY));
    const commitEvents = events.filter((event) => event.kind === "commit");
    const retryCommit = commitEvents[1];
    const boundCommit = typeof claimEvent?.body?.claimId === "string" &&
      commitEvents.every((event) => event.body?.claimId === claimEvent.body.claimId && event.body?.token === cookie.token);
    check(claimEvent && firstCommit?.status === 503 && firstCommit.inboundAtRequest?.phase === "local-committed" &&
      markerBefore?.phase === "local-committed" && inboundBefore?.phase === "local-committed" && sealedClaim.ok &&
      sealedClaim.claimIdDigest === markerBefore.claimIdDigest && booted && ui?.theme === "light" &&
      sameValue(logicalDurableState(durable), envelope.durableState) && commitEvents.length === 2 &&
      retryCommit?.status === 200 && retryCommit.inboundAtRequest?.phase === "local-committed" && boundCommit && inboundAfter === null,
    "P4c-E: a genuine local-committed claim survives a post-commit UI/state mutation, boots without rollback, and retries its bound remote deletion",
    {
      claimCount: events.filter((event) => event.kind === "claim").length,
      firstCommitStatus: firstCommit?.status || null, retryCommitStatus: retryCommit?.status || null,
      sealedClaim: { ok: sealedClaim.ok, phase: sealedClaim.phase || null }, booted, uiTheme: ui?.theme,
      durableMatchesIncoming: sameValue(logicalDurableState(durable), envelope.durableState),
      markerBeforePhase: markerBefore?.phase, markerAfterPhase: markerAfter?.phase,
      inboundBeforePhase: inboundBefore?.phase, inboundPresent: inboundAfter !== null,
      commitCount: commitEvents.length, boundCommit,
    });
  } finally {
    await removeRoutes();
    await context.close();
  }
}

async function runP4cPostMarkerBootOrdering(browser, envelope) {
  console.log("\nPlan 053-P4c F post-marker failure blocks boot until recovery");
  const events = [];
  const initScript = ({ markerKey, inboundKey, stateKey }) => {
    const trace = { telemetryBoots: [], initMarkers: [], booted: false, faulted: false };
    const markerPhase = () => {
      try {
        const raw = localStorage.getItem(markerKey);
        return raw === null ? null : JSON.parse(raw)?.phase || null;
      } catch { return "invalid"; }
    };
    window.__p4cBootTrace = trace;
    // The head script's 12 s stall timer runs at 300 ms, once app.js has defined its
    // failure hook. A probe on the same delay counts the deadline, so the test can
    // wait for it to pass without sleeping.
    const realSetTimeout = window.setTimeout.bind(window);
    window.__bootDeadlinePasses = 0;
    window.setTimeout = (fn, ms, ...rest) => {
      if (ms !== 12000) return realSetTimeout(fn, ms, ...rest);
      realSetTimeout(() => { window.__bootDeadlinePasses += 1; }, 300);
      const run = () => {
        if (typeof window.__repforgeShowBootFailure !== "function") return void realSetTimeout(run, 20);
        fn();
      };
      return realSetTimeout(run, 300);
    };
    let booted = false;
    Object.defineProperty(window, "__repforgeBooted", {
      configurable: true,
      get: () => booted,
      set: (value) => {
        booted = value === true;
        trace.booted = booted;
        trace.initMarkers.push({ markerPhase: markerPhase(), statePresent: localStorage.getItem(stateKey) !== null });
      },
    });
    let installed;
    Object.defineProperty(window, "RepForgeTelemetry", {
      configurable: true,
      get: () => installed,
      set: (next) => {
        const originalBoot = next?.boot;
        if (typeof originalBoot !== "function") {
          installed = next;
          return;
        }
        const wrapped = { ...next };
        wrapped.boot = (...args) => {
          const before = {
            markerPhase: markerPhase(),
            inboundPhase: (() => {
              try {
                const raw = localStorage.getItem(inboundKey);
                return raw === null ? null : JSON.parse(raw)?.phase || null;
              } catch { return "invalid"; }
            })(),
          };
          const result = Reflect.apply(originalBoot, next, args);
          trace.telemetryBoots.push({ before, enabled: result?.enabled, installationId: result?.installationId });
          return result;
        };
        installed = wrapped;
      },
    });
    window.__repforgeInstallTransferImportFault = (point) => {
      if (point !== "after-marker") return false;
      trace.faulted = true;
      return true;
    };
  };
  const { context, page, removeRoutes } = await openStandaloneTransferPage(browser, envelope, events, {
    waitForBoot: false,
    initScript,
    initArg: { markerKey: INSTALL_MARKER_KEY, inboundKey: INBOUND_MARKER_KEY, stateKey: STATE_KEY },
  });
  try {
    await page.waitForFunction(() => window.__p4cBootTrace?.faulted === true,
      undefined, { timeout: 10000 });
    const trace = await page.evaluate(() => window.__p4cBootTrace);
    const localMarker = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const idbMarker = await readIdbValue(page, INSTALL_MARKER_KEY);
    const telemetryAfterMarker = (trace.telemetryBoots || []).filter((entry) => entry.before?.markerPhase === "importing");
    const initAfterMarker = (trace.initMarkers || []).filter((entry) => entry.markerPhase === "importing");
    const recoveryUi = await page.evaluate(() => ({
      state: document.querySelector("#iosInstallSheet")?.dataset.transferState || null,
      visible: document.querySelector("#iosInstallSheet")?.hidden === false,
      retryVisible: !document.querySelector("#installTransferRetry")?.classList.contains("hidden"),
    }));
    // Occlusion, not visibility: the splash is inert once the sheet opens, so hit-testing skips it.
    // The check reads the splash's own box and opacity at the Retry's centre.
    await page.waitForFunction(() => window.__bootDeadlinePasses >= 1 &&
      document.querySelector("#iosInstallSheet")?.dataset.transferState === "interrupted" &&
      document.getAnimations().every((animation) => animation.playState !== "running"), undefined, { timeout: 10000 });
    const occlusion = await page.evaluate(() => {
      const retry = document.getElementById("installTransferRetry");
      const splash = document.getElementById("bootSplash");
      const box = retry.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const splashBox = splash?.getBoundingClientRect();
      const style = splash ? getComputedStyle(splash) : null;
      const covers = !!splash && style.display !== "none" && style.visibility !== "hidden" && parseFloat(style.opacity) > 0.5 &&
        !!splashBox && x >= splashBox.left && x <= splashBox.right && y >= splashBox.top && y <= splashBox.bottom;
      const hit = document.elementFromPoint(x, y);
      return { covers, retryHit: !!hit?.closest("#installTransferRetry"), failed: document.documentElement.classList.contains("is-boot-failed") };
    });
    // The launch cover stays beneath a transfer sheet, so the claim is judged by the sheet being above it.
    check(occlusion.retryHit,
      "P4c-F: the interrupted-transfer sheet is above the launch cover, and its Retry is the control under the pointer",
      { occlusion });
    check(!occlusion.failed,
      "P4c-F: no 'didn't start' panel once the stall deadline has passed while the transfer sheet is the surface",
      { occlusion });
    check(trace.faulted === true && trace.booted === false && localMarker?.phase === "importing" &&
      idbMarker?.phase === "importing" && telemetryAfterMarker.length === 0 && initAfterMarker.length === 0 &&
      recoveryUi.state === "interrupted" && recoveryUi.visible && recoveryUi.retryVisible,
    "P4c-F: a post-marker standalone failure blocks unsafe app boot but renders retry UI over mirrored importing markers",
    { trace, localPhase: localMarker?.phase, idbPhase: idbMarker?.phase, telemetryAfterMarker, initAfterMarker, recoveryUi, events });
  } finally {
    await removeRoutes();
    await context.close();
  }
}

/* The claim is held past the 12 s stall deadline with its sheet up, then released, and the transfer runs to
   completion. With failAfterImport, draft initialization throws once the import has committed: a real boot error,
   which must show the failure panel with a working Reload above the sheet. Without it, a successful claim renders
   the real app and the launch cover is gone. */
function slowClaimBootInit({ failAfterImport, markerKey }) {
  const realSetTimeout = window.setTimeout.bind(window);
  window.__holdBootDeadline = true;
  window.__bootDeadlinePasses = 0;
  window.setTimeout = (fn, ms, ...rest) => {
    if (ms !== 12000) return realSetTimeout(fn, ms, ...rest);
    const held = () => window.__holdBootDeadline === true;
    const run = () => (held() || typeof window.__repforgeShowBootFailure !== "function" ? realSetTimeout(run, 20) : fn());
    const probe = () => (held() ? realSetTimeout(probe, 20) : void (window.__bootDeadlinePasses += 1));
    const id = realSetTimeout(run, 300);
    realSetTimeout(probe, 300);
    return id;
  };
  if (!failAfterImport) return;
  // The shipped API object is frozen, so the fault is a frozen wrapper with the same members.
  let api = null;
  Object.defineProperty(window, "RepForgeWorkoutDraft", {
    configurable: true,
    get: () => api,
    set: (next) => {
      if (next && typeof next.parse === "function") {
        const parse = next.parse;
        api = Object.freeze({
          ...next,
          parse(...args) {
            // Once the claim has started (its sheet is up) and the import marker is gone, the import has committed.
            const phase = document.getElementById("iosInstallSheet")?.dataset.transferState;
            if (localStorage.getItem(markerKey) === null && ["importing", "success", "cleanup"].includes(phase)) {
              window.__draftFault = true;
              throw new Error("fault: draft initialization after the import committed");
            }
            return parse.apply(next, args);
          },
        });
        return;
      }
      api = next;
    },
  });
}

async function runP4cSlowClaimBoot(browser, envelope, { failAfterImport }) {
  console.log(`\nPlan 053-P4c G slow claim, ${failAfterImport ? "then a boot error after the import committed" : "then a successful claim"}`);
  const events = [];
  let claimSeen;
  const claimRequested = new Promise((resolve) => { claimSeen = resolve; });
  let releaseClaim;
  const claimGate = new Promise((resolve) => { releaseClaim = resolve; });
  const { context, page, removeRoutes } = await openStandaloneTransferPage(browser, envelope, events, {
    waitForBoot: false,
    initScript: slowClaimBootInit,
    initArg: { failAfterImport, markerKey: INSTALL_MARKER_KEY },
    claimGate,
    onClaim: () => claimSeen(),
  });
  try {
    await claimRequested;
    await page.evaluate(() => { window.__holdBootDeadline = false; });
    await page.waitForFunction(() => window.__bootDeadlinePasses > 0 &&
      document.getAnimations().every((animation) => animation.playState !== "running"), undefined, { timeout: 15000 });
    const during = await page.evaluate(() => ({
      sheetState: document.getElementById("iosInstallSheet")?.dataset.transferState ?? null,
      panel: document.documentElement.classList.contains("is-boot-failed"),
    }));
    check(during.sheetState === "claiming" && during.panel === false,
      "P4c-G: a claim running past the stall deadline shows no failure panel, and the claiming sheet is the surface", during);
    releaseClaim();
    if (failAfterImport) {
      await page.waitForFunction(() => window.__draftFault === true
        && document.documentElement.classList.contains("is-boot-failed")
        && (document.getElementById("bootReload")?.getBoundingClientRect().width || 0) > 0, undefined, { timeout: 30000 }).catch(() => {});
    } else {
      await page.waitForFunction(() => window.__repforgeBooted === true
        && !document.getElementById("bootSplash")
        && ["success", "cleanup"].includes(document.getElementById("iosInstallSheet")?.dataset.transferState ?? ""), undefined, { timeout: 30000 }).catch(() => {});
    }
    if (failAfterImport) {
      const outcome = await page.evaluate(() => {
        const reload = document.getElementById("bootReload");
        const box = reload?.getBoundingClientRect();
        const hit = box && box.width > 0 ? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) : null;
        return {
          fault: window.__draftFault === true,
          booted: window.__repforgeBooted === true,
          panel: document.documentElement.classList.contains("is-boot-failed"),
          reloadAboveSheet: !!hit?.closest("#bootReload"),
          sheetState: document.getElementById("iosInstallSheet")?.dataset.transferState ?? null,
        };
      });
      check(outcome.fault && !outcome.booted && outcome.panel && outcome.reloadAboveSheet,
        "P4c-G: a boot error after the claim's import shows the failure panel, with a working Reload above the sheet", outcome);
    } else {
      const outcome = await page.evaluate(() => ({
        booted: window.__repforgeBooted === true,
        splash: !!document.getElementById("bootSplash"),
        panel: document.documentElement.classList.contains("is-boot-failed"),
        sheetState: document.getElementById("iosInstallSheet")?.dataset.transferState ?? null,
      }));
      check(outcome.booted && !outcome.splash && !outcome.panel && ["success", "cleanup"].includes(outcome.sheetState),
        "P4c-G: a successful claim renders the real app, and the launch cover is gone", outcome);
    }
  } finally {
    await removeRoutes();
    await context.close();
  }
}

async function runP4cRollbackPhasePersistence(browser, envelope) {
  console.log("\nPlan 053-P4c J rollback phase is mirrored before rollback work and resumes after crash");
  const { context, page } = await openFreshContext(browser);
  try {
    await setImportFault(page, { point: "after-durable" });
    try { await importInto(page, envelope); } catch {}
    await removeImportFault(page);
    const importingMarker = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const importingIdbMarker = await readIdbValue(page, INSTALL_MARKER_KEY);
    await context.addInitScript(({ stateKey, markerKey, faultPoint, disabledKey }) => {
      const events = [];
      const phase = () => {
        try {
          const raw = localStorage.getItem(markerKey);
          return raw === null ? null : JSON.parse(raw)?.phase || null;
        } catch { return "invalid"; }
      };
      const markerPhase = (value) => {
        if (typeof value === "string") {
          try { return JSON.parse(value)?.phase || null; } catch { return "invalid"; }
        }
        return value && typeof value === "object" ? value.phase || null : null;
      };
      const record = (kind, key, value) => {
        let observedPhase = phase();
        if (key === markerKey) observedPhase = markerPhase(value);
        events.push({ kind, key: String(key), markerPhase: observedPhase });
      };
      try {
        const originalSet = Storage.prototype.setItem;
        Storage.prototype.setItem = function setItem(key, value) {
          if (key === stateKey || key === markerKey) record("local-write", key, value);
          return originalSet.call(this, key, value);
        };
      } catch {}
      try {
        const originalPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function put(value, key) {
          if (key === stateKey || key === markerKey) record("idb-put", key, value);
          return originalPut.call(this, value, key);
        };
      } catch {}
      window.__p4cRollbackEvents = events;
      window.__repforgeInstallTransferImportFault = (point) =>
        point === faultPoint && sessionStorage.getItem(disabledKey) !== "1";
    }, {
      stateKey: STATE_KEY,
      markerKey: INSTALL_MARKER_KEY,
      faultPoint: "after-rollback-durable",
      disabledKey: "__p4cRollbackFaultDisabled",
    });
    await page.evaluate(({ stateKey, inboundKey, incoming }) => {
      const current = JSON.parse(localStorage.getItem(stateKey) || "null");
      const next = JSON.parse(JSON.stringify(incoming));
      next._storageRevision = Number.isSafeInteger(current?._storageRevision) ? current._storageRevision : 1;
      localStorage.setItem(stateKey, JSON.stringify(next));
      localStorage.removeItem(inboundKey);
    }, { stateKey: STATE_KEY, inboundKey: INBOUND_MARKER_KEY, incoming: envelope.durableState });
    await deleteIdbValue(page, STATE_KEY);
    const firstBoot = await reloadAndObserveBoot(page);
    const afterEvents = await page.evaluate(() => window.__p4cRollbackEvents || []);
    const markerAfterCrash = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const idbMarkerAfterCrash = await readIdbValue(page, INSTALL_MARKER_KEY);
    await page.evaluate((disabledKey) => sessionStorage.setItem(disabledKey, "1"), "__p4cRollbackFaultDisabled");
    const secondBoot = await reloadAndObserveBoot(page);
    const finalMarker = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const finalIdbMarker = await readIdbValue(page, INSTALL_MARKER_KEY);
    const logical = await readLogical(page, { flushDraft: false });
    const previousDurable = importingMarker?.previous?.durableState;
    const rollbackMarkerEvents = afterEvents.filter((event) =>
      event.key === INSTALL_MARKER_KEY && event.markerPhase === "rolling-back");
    const stateWriteIndex = afterEvents.findIndex((event) => event.key === STATE_KEY);
    const rollbackMarkerLastIndex = afterEvents.reduce((index, event, currentIndex) =>
      event.key === INSTALL_MARKER_KEY && event.markerPhase === "rolling-back" ? currentIndex : index, -1);
    check(importingMarker?.phase === "importing" && importingIdbMarker?.phase === "importing" &&
      !firstBoot.booted && rollbackMarkerEvents.length >= 2 && stateWriteIndex >= 0 &&
      rollbackMarkerLastIndex < stateWriteIndex && markerAfterCrash?.phase === "rolling-back" &&
      idbMarkerAfterCrash?.phase === "rolling-back" && secondBoot.booted && finalMarker === null &&
      finalIdbMarker === null &&
      sameValue(logicalDurableState(logical.durableState), logicalDurableState(previousDurable)),
    "P4c-J: rollback mirrors rolling-back before any rollback write, blocks the crashed boot, and resumes to the previous durable state",
    { importingPhase: importingMarker?.phase, importingIdbPhase: importingIdbMarker?.phase, firstBoot,
      events: afterEvents, rollbackMarkerEvents, stateWriteIndex, rollbackMarkerLastIndex,
      markerAfterCrash, idbMarkerAfterCrash, secondBoot, finalMarker, finalIdbMarker,
      durableMatchesPrevious: sameValue(logicalDurableState(logical.durableState), logicalDurableState(previousDurable)) });
  } finally {
    await context.close();
  }
}

async function runP4cSiblingFreezeBoundary(browser, envelope) {
  console.log("\nPlan 053-P4c H sibling UI/consent writes are blocked during import freeze");
  const context = await browser.newContext();
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  try {
    await pageA.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(pageA, { base: BASE });
    await clearProfile(pageA);
    await pageA.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(pageA, { base: BASE });
    await pageB.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(pageB, { base: BASE });
    await pageA.evaluate(() => {
      window.__repforgeInstallTransferImportFault = (point) => {
        if (point !== "after-marker") return false;
        alert("install-transfer-freeze-barrier");
        return true;
      };
    });
    const dialogPromise = pageA.waitForEvent("dialog", { timeout: 10000 });
    const importPromise = importInto(pageA, envelope, { retainCredentials: true });
    const dialog = await dialogPromise;
    // localStorage reaches a sibling tab asynchronously, and a landing that is playing keeps that tab busy: the
    // boundary under test is "while the sibling can see the freeze", so wait until it can before trying to write.
    await pageB.waitForFunction((freezeKey) => localStorage.getItem(freezeKey) !== null, FREEZE_KEY, { timeout: 5000 }).catch(() => {});
    const observed = await pageB.evaluate(({ freezeKey, uiKey, consentKey }) => {
      const parse = (key) => {
        const raw = localStorage.getItem(key);
        try { return raw === null ? null : JSON.parse(raw); } catch { return { invalidRaw: raw }; }
      };
      const before = { freeze: parse(freezeKey), ui: parse(uiKey), consent: localStorage.getItem(consentKey) };
      const themeResult = window.__repforgeUi?.setTheme?.("dark");
      const consentResult = window.RepForgeTelemetry?.setEnabled?.(false);
      const after = { freeze: parse(freezeKey), ui: parse(uiKey), consent: localStorage.getItem(consentKey) };
      return { before, after, themeResult, consentResult };
    }, { freezeKey: FREEZE_KEY, uiKey: UI_KEY, consentKey: CONSENT_KEY });
    await dialog.dismiss();
    const result = await importPromise;
    const frozen = observed.before?.freeze && observed.before.freeze.owner;
    const writesBlocked = sameValue(observed.before?.ui, observed.after?.ui) &&
      observed.before?.consent === observed.after?.consent;
    check(!!frozen && writesBlocked,
      "P4c-H: a sibling tab cannot mutate UI preferences or telemetry consent while import owns the freeze",
      { observed, result });
  } finally {
    await context.close();
  }
}

async function runP4cForeignFreezeDraftBoundary(browser) {
  console.log("\nPlan 053-P4c L foreign transfer freeze blocks DraftV2 create and clear");
  const { context, page } = await openFreshContext(browser);
  const freeze = { version: 1, owner: "foreign-c4-draft-boundary", createdAt: "2026-10-10T09:00:00.000Z" };
  const readDraftBytes = () => page.evaluate(({ draftKey, checkpointKey }) => ({
    draft: localStorage.getItem(draftKey),
    checkpoint: localStorage.getItem(checkpointKey),
  }), { draftKey: DRAFT_KEY, checkpointKey: CHECKPOINT_KEY });
  const sameDraftBytes = (before, after) => before.draft === after.draft && before.checkpoint === after.checkpoint;
  try {
    const activation = await activateProgram(page);
    if (!activation.ok) throw new Error(`L fixture activation failed: ${activation.code || "unknown"}`);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await page.evaluate(({ draftKey, checkpointKey }) => {
      localStorage.removeItem(draftKey);
      localStorage.removeItem(checkpointKey);
    }, { draftKey: DRAFT_KEY, checkpointKey: CHECKPOINT_KEY });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });

    const beforeCreate = await readDraftBytes();
    await page.evaluate(({ freezeKey, value }) => localStorage.setItem(freezeKey, JSON.stringify(value)),
      { freezeKey: FREEZE_KEY, value: freeze });
    let createResult;
    try { createResult = await page.evaluate(() => window.__repforgeEnterWorkout({})); }
    catch (error) { createResult = { thrown: error.message }; }
    const afterCreate = await readDraftBytes();

    await page.evaluate((freezeKey) => localStorage.removeItem(freezeKey), FREEZE_KEY);
    const clearFixture = await page.evaluate(() => window.__repforgeEnterWorkout({}));
    if (clearFixture !== true) throw new Error(`L clear fixture creation failed: ${JSON.stringify(clearFixture)}`);
    await flush(page);
    const beforeClear = await readDraftBytes();
    if (typeof beforeClear.draft !== "string" || typeof beforeClear.checkpoint !== "string") {
      throw new Error("L clear fixture did not produce canonical DraftV2/checkpoint bytes");
    }
    await page.evaluate(({ freezeKey, value }) => localStorage.setItem(freezeKey, JSON.stringify(value)),
      { freezeKey: FREEZE_KEY, value: freeze });
    let clearResult;
    try { clearResult = await page.evaluate(() => window.__repforgeWorkoutDraft.clear()); }
    catch (error) { clearResult = { thrown: error.message }; }
    const afterClear = await readDraftBytes();
    const createUnchanged = sameDraftBytes(beforeCreate, afterCreate);
    const clearUnchanged = sameDraftBytes(beforeClear, afterClear);
    check(createResult === false && createUnchanged && clearResult === false && clearUnchanged,
      "P4c-L: a foreign transfer freeze blocks production DraftV2 create/enter and clear without changing canonical bytes",
      {
        create: { result: createResult, unchanged: createUnchanged,
          beforeLengths: [beforeCreate.draft?.length || 0, beforeCreate.checkpoint?.length || 0],
          afterLengths: [afterCreate.draft?.length || 0, afterCreate.checkpoint?.length || 0] },
        clear: { result: clearResult, unchanged: clearUnchanged,
          beforeLengths: [beforeClear.draft?.length || 0, beforeClear.checkpoint?.length || 0],
          afterLengths: [afterClear.draft?.length || 0, afterClear.checkpoint?.length || 0] },
      });
  } finally {
    await page.evaluate((freezeKey) => localStorage.removeItem(freezeKey), FREEZE_KEY).catch(() => {});
    await context.close();
  }
}

async function runP4cMalformedMarkerPreTelemetryBoundary(browser) {
  console.log("\nPlan 053-P4c N malformed import marker blocks PostHog and app boot before identity minting");
  const context = await browser.newContext({ serviceWorkers: "block" });
  const sdkRequests = [];
  await context.route(`**${POSTHOG_SDK_PATH}`, async (route) => {
    sdkRequests.push(true);
    await route.fulfill({ status: 200, contentType: "application/javascript", body: POSTHOG_SDK_FIXTURE });
  });
  await context.addInitScript(({ markerKey, identityKey, consentKey }) => {
    localStorage.setItem(markerKey, "{malformed-import-marker");
    localStorage.removeItem(identityKey);
    localStorage.removeItem(consentKey);
    window.__p4cTelemetryBootCalls = [];
    let telemetry;
    Object.defineProperty(window, "RepForgeTelemetry", {
      configurable: true,
      get: () => telemetry,
      set: (next) => {
        if (!next || typeof next.boot !== "function") {
          telemetry = next;
          return;
        }
        const originalBoot = next.boot;
        telemetry = { ...next, boot(...args) {
          window.__p4cTelemetryBootCalls.push({ argCount: args.length });
          return Reflect.apply(originalBoot, next, args);
        } };
      },
    });
    window.__POSTHOG_CONFIG__ = {
      appVersion: "c4-malformed-marker",
      host: location.origin,
      projectToken: "fixture-project-token",
      releaseChannel: "preview",
      sdkVersion: "1.400.0",
    };
  }, { markerKey: INSTALL_MARKER_KEY, identityKey: IDENTITY_KEY, consentKey: CONSENT_KEY });
  const page = await context.newPage();
  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    let failedClosed = true;
    try {
      await page.waitForFunction(() => !!window.__repforgeBootFailure, undefined, { timeout: 10000 });
    } catch { failedClosed = false; }
    const observed = await page.evaluate(({ markerKey, identityKey, consentKey }) => ({
      failureCode: window.__repforgeBootFailure?.code || null,
      booted: window.__repforgeBooted === true,
      telemetryBootCalls: window.__p4cTelemetryBootCalls?.length || 0,
      posthogInitCalls: window.__p4cPosthogInitCalls || 0,
      posthogConfigObserved: window.__p4cPosthogConfig || null,
      identityRaw: localStorage.getItem(identityKey),
      consentRaw: localStorage.getItem(consentKey),
      markerRaw: localStorage.getItem(markerKey),
    }), { markerKey: INSTALL_MARKER_KEY, identityKey: IDENTITY_KEY, consentKey: CONSENT_KEY });
    check(failedClosed && observed.failureCode && !observed.booted && observed.telemetryBootCalls === 0 &&
      observed.posthogInitCalls === 0 && observed.posthogConfigObserved === null &&
      observed.identityRaw === null && observed.consentRaw === null &&
      observed.markerRaw === "{malformed-import-marker" && sdkRequests.length === 0,
    "P4c-N: malformed import-marker recovery stops before PostHog/app boot, identity or consent mutation, and client initialization",
    { failedClosed, failureCode: observed.failureCode, booted: observed.booted,
      telemetryBootCalls: observed.telemetryBootCalls, posthogInitCalls: observed.posthogInitCalls,
      posthogConfigObserved: observed.posthogConfigObserved, identityPresent: observed.identityRaw !== null,
      consentPresent: observed.consentRaw !== null, markerPreserved: observed.markerRaw === "{malformed-import-marker",
      sdkRequests: sdkRequests.length });
  } finally {
    await context.close();
  }
}

async function runP4cDirectSeamRequiresClaim(browser, envelope) {
  console.log("\nPlan 053-P4c I direct/preboot import requires a real claimed credential");
  const { context, page } = await openFreshContext(browser);
  const network = [];
  const onRequest = (request) => network.push({ method: request.method(), url: request.url() });
  page.on("request", onRequest);
  try {
    const before = await readStorageBytes(page);
    let result;
    try {
      result = await page.evaluate(async (value) => {
        try { return await window.__repforgeInstallTransferImport(value); }
        catch (error) { return { thrown: error.message }; }
      }, envelope);
    } catch (error) { result = { thrown: error.message }; }
    const after = await readStorageBytes(page);
    const localMarker = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const idbMarker = await readIdbValue(page, INSTALL_MARKER_KEY);
    const transferRequests = network.filter((request) => request.method !== "GET" && /\/v1\/transfers\//.test(request.url()));
    check(result?.ok === false && sameValue(before.local, after.local) && sameValue(before.idb, after.idb) &&
      localMarker === null && idbMarker === null && transferRequests.length === 0,
    "P4c-I: the production-exposed direct import seam cannot mint a digest or import without cookie/client claim credentials",
    { result, unchanged: sameValue(before.local, after.local) && sameValue(before.idb, after.idb), localMarker, idbMarker, transferRequests });
  } finally {
    page.off("request", onRequest);
    await context.close();
  }
}

async function runP4cRemoteDeletionClearsMirrors(browser, envelope) {
  console.log("\nPlan 053-P4c K acknowledged remote deletion clears both import-marker replicas");
  const events = [];
  const { context, page, removeRoutes } = await openStandaloneTransferPage(browser, envelope, events);
  try {
    const commit = events.find((event) => event.kind === "commit");

    await waitForTransferSettlement(page);

    const localMarker = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const idbMarker = await readIdbValue(page, INSTALL_MARKER_KEY);
    const finalInbound = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INBOUND_MARKER_KEY));
    check(commit?.status === 200 && commit.markerAtRequest?.phase === "local-committed" &&
      commit.inboundAtRequest?.phase === "local-committed" && localMarker === null && idbMarker === null,
    "P4c-K: acknowledged remote deletion clears the full import marker from localStorage and IndexedDB",
    { commitStatus: commit?.status || null, markerAtRequestPhase: commit?.markerAtRequest?.phase || null,
      inboundAtRequestPhase: commit?.inboundAtRequest?.phase || null,
      localMarkerPhase: localMarker?.phase || null, idbMarkerPhase: idbMarker?.phase || null,
      claimCount: events.filter((event) => event.kind === "claim").length,
      commitCount: events.filter((event) => event.kind === "commit").length });
    check(finalInbound === null,
      "P4c-M: acknowledged remote deletion also clears the inbound credential marker",
      { finalInboundPhase: finalInbound?.phase || null, finalInboundPresent: finalInbound !== null });
  } finally {
    await removeRoutes();
    await context.close();
  }
}

async function runP4cMarkerRecoveryBeforeHealing(browser, envelope) {
  console.log("\nPlan 053-P4c G import-marker recovery precedes ordinary replica healing");
  const { context, page } = await openFreshContext(browser);
  try {
    await setImportFault(page, { point: "after-local-committed" });
    try { await importInto(page, envelope); } catch {}
    await removeImportFault(page);
    const committedMarker = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    if (!committedMarker || committedMarker.phase !== "local-committed") {
      throw new Error(`G fixture did not produce a complete local-committed clone: ${JSON.stringify(committedMarker)}`);
    }
    await page.evaluate(async ({ markerKey, inboundKey, marker, dbName, storeName }) => {
      const importing = { ...marker, phase: "importing" };
      localStorage.setItem(markerKey, JSON.stringify(importing));
      localStorage.removeItem(inboundKey);
      await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            reject(new Error("G fixture IndexedDB store unavailable"));
            return;
          }
          const put = db.transaction(storeName, "readwrite").objectStore(storeName).put(importing, markerKey);
          put.onsuccess = () => { db.close(); resolve(); };
          put.onerror = () => { db.close(); reject(put.error); };
        };
      });
    }, { markerKey: INSTALL_MARKER_KEY, inboundKey: INBOUND_MARKER_KEY, marker: committedMarker,
      dbName: DB_NAME, storeName: STORE_NAME });
    await deleteIdbValue(page, STATE_KEY);
    await page.addInitScript(({ stateKey, markerKey }) => {
      const events = [];
      const phase = () => {
        try {
          const raw = localStorage.getItem(markerKey);
          return raw === null ? null : JSON.parse(raw)?.phase || null;
        } catch { return "invalid"; }
      };
      const markerPhase = (value) => {
        if (typeof value === "string") {
          try { return JSON.parse(value)?.phase || null; } catch { return "invalid"; }
        }
        return value && typeof value === "object" ? value.phase || null : null;
      };
      const record = (kind, key, value) => {
        let observedPhase = phase();
        if (key === markerKey) observedPhase = markerPhase(value);
        events.push({ kind, key: String(key), markerPhase: observedPhase });
      };
      try {
        const originalSet = Storage.prototype.setItem;
        Storage.prototype.setItem = function setItem(key, value) {
          if (key === stateKey || key === markerKey) record("local-write", key, value);
          return originalSet.call(this, key, value);
        };
      } catch {}
      try {
        const originalPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function put(value, key) {
          if (key === stateKey || key === markerKey) record("idb-put", key, value);
          return originalPut.call(this, value, key);
        };
      } catch {}
      window.__p4cReplicaOrder = events;
    }, { stateKey: STATE_KEY, markerKey: INSTALL_MARKER_KEY });
    const firstBoot = await reloadAndObserveBoot(page);
    const afterEvents = await page.evaluate(() => window.__p4cReplicaOrder || []);
    const markerAfterCrash = parseMarker(await page.evaluate((key) => localStorage.getItem(key), INSTALL_MARKER_KEY));
    const idbMarkerAfterCrash = await readIdbValue(page, INSTALL_MARKER_KEY);
    const stateWriteIndex = afterEvents.findIndex((event) => event.key === STATE_KEY);
    const markerPromotionIndex = afterEvents.findIndex((event) =>
      event.key === INSTALL_MARKER_KEY && event.markerPhase === "local-committed");
    check(firstBoot.booted && markerPromotionIndex >= 0 && stateWriteIndex >= 0 &&
      markerPromotionIndex < stateWriteIndex &&
      markerAfterCrash?.phase === "local-committed" && idbMarkerAfterCrash?.phase === "local-committed",
    "P4c-G: marker recovery completes before ordinary replica healing when one replica is incomplete",
    { firstBoot, events: afterEvents, markerAfterCrash, idbMarkerAfterCrash, stateWriteIndex, markerPromotionIndex });
  } finally {
    await context.close();
  }
}

async function runCanonicalPreferenceImport(browser, envelope) {
  console.log("\nCanonical device preferences follow transfer replacement or rollback");
  for (const rollback of [false, true]) {
    const { context, page } = await openFreshContext(browser);
    try {
      await flush(page);
      const seeded = await page.evaluate(() => {
        window.__repforgeUi.setPref("entryLandingSeen", true);
        return { logical: JSON.parse(localStorage.getItem("repforge_ui_v1")) };
      });
      check(seeded.logical.entryLandingSeen === true,
        `${rollback ? "rollback" : "replace"}: automatic destination metadata is canonical before import`, seeded);
      if (rollback) await setImportFault(page, { point: "before-readback", mode: "readback" });
      const result = await importInto(page, envelope);
      if (rollback) {
        await removeImportFault(page);
        check(result?.ok === false, "preference rollback: the held import interrupts before commit", result);
      } else check(result?.ok === true, "automatic metadata does not make a fresh destination ineligible", result);
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForAppBoot(page, { base: BASE });
      await flush(page);
      const actual = await readLogical(page);
      const expected = rollback ? seeded.logical : envelope.uiPreferences;
      check(sameValue(normalizeAutomaticUi(actual.uiPreferences), normalizeAutomaticUi(expected)),
        `${rollback ? "rollback" : "replace"}: after reload preferences match the intended clone without stale local replay`,
        { actual: actual.uiPreferences, expected });
      check(await page.evaluate(() => !Object.keys(localStorage).some(key => key.startsWith("repforge_ui_v1:pending:"))),
        `${rollback ? "rollback" : "replace"}: import creates no auxiliary preference records`);
    } finally { await context.close(); }
  }
}

async function runFreshAndMeaningfulDestinations(browser, envelope) {
  let destinationContext;
  let refusalContext;
  try {
    destinationContext = await browser.newContext();
    const destination = await destinationContext.newPage();
    destination.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
    await destination.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(destination, { base: BASE });
    await clearProfile(destination);
    await destination.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(destination, { base: BASE });

    const freshDestinationPrefs = await destination.evaluate((key) => {
      try { return JSON.parse(localStorage.getItem(key) || "null"); }
      catch { return null; }
    }, UI_KEY);
    const freshGuideRecords = Object.entries(freshDestinationPrefs?.guideState || {});
    // Owner-audit relocation: the "entry" guide now anchors at the chooser's
    // Recommend card, not the generic landing, so a device that only ever
    // booted through the landing never shows it automatically. "privacy"
    // remains anchored to the landing's always-present Privacy link and is
    // the one guide a plain boot-and-land dwell can still show automatically.
    const automaticGuideState = freshGuideRecords.length > 0 && freshGuideRecords.every(([id, record]) =>
      record?.status === "unseen" || id === "privacy" && record?.status === "shown");
    check(freshDestinationPrefs?.entryLandingSeen === true &&
      freshDestinationPrefs?.theme === undefined && freshDestinationPrefs?.effortChosen === undefined && freshDestinationPrefs?.findingsSeen === undefined && automaticGuideState &&
      freshDestinationPrefs?.installLastOfferedMilestone === null &&
      freshDestinationPrefs?.installLastOfferedAt === null &&
      freshDestinationPrefs?.installDismissedMilestone === null &&
      freshDestinationPrefs?.installDismissedAt === null,
    "fresh destination contains only automatic landing/install/guide metadata before install transfer",
    freshDestinationPrefs);

    const importHook = await destination.evaluate(() => typeof window.__repforgeInstallTransferImport === "function");
    if (!check(importHook, "destination exposes window.__repforgeInstallTransferImport")) {
      console.error("    Blocked before destination mutation: the production import/resume consumer is not present on this head.");
    } else {
      const imported = await importInto(destination, envelope);
      check(imported?.ok !== false, "fresh destination accepts the production import result", imported);
      const beforeReload = await readLogical(destination);
      const beforeReloadIdb = await readIdb(destination);
      assertImportedLogical(beforeReload, beforeReloadIdb, envelope, "fresh destination");

      await destination.reload({ waitUntil: "domcontentloaded" });
      await waitForAppBoot(destination, { base: BASE });
      await flush(destination);
      const afterReload = await readLogical(destination);
      const afterReloadIdb = await readIdb(destination);
      assertImportedLogical(afterReload, afterReloadIdb, envelope, "after reload");

      refusalContext = await browser.newContext();
      const refusal = await refusalContext.newPage();
      refusal.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
      await refusal.goto(BASE, { waitUntil: "domcontentloaded" });
      await waitForAppBoot(refusal, { base: BASE });
      await clearProfile(refusal);
      await refusal.reload({ waitUntil: "domcontentloaded" });
      await waitForAppBoot(refusal, { base: BASE });
      const refusalActivation = await activateProgram(refusal);
      check(refusalActivation.ok, "meaningful destination has real production state before import", refusalActivation);
      const refusalBefore = await readStorageBytes(refusal);
      let refusalResult;
      try {
        refusalResult = await importInto(refusal, envelope);
      } catch (error) {
        refusalResult = { thrown: error.message };
      }
      const refusalAfter = await readStorageBytes(refusal);
      check(refusalResult?.ok === false, "meaningful destination refuses before mutation", refusalResult);
      check(sameValue(refusalAfter.local, refusalBefore.local) && sameValue(refusalAfter.idb, refusalBefore.idb),
        "meaningful-destination refusal leaves storage bytes/logical state unchanged");
      await refusal.close();
    }
  } finally {
    await refusalContext?.close().catch(() => {});
    await destinationContext?.close().catch(() => {});
  }
}

async function main() {
  console.log("Plan 053-P4a/P4b: production-backed install-transfer import oracle");
  await assertServingApp(BASE);

  // Destinations are fresh devices, and a dismissed guide is the lifter's own state: guides stay as the app leaves
  // them everywhere but on the source device.
  const browser = await launchChromium({ guides: "live" });
  let sourceContext;
  try {
    // The source is a lifter who has trained here, past the first-use guides.
    sourceContext = await browser.newContext({ guides: "read" });
    const source = await sourceContext.newPage();
    source.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
    await source.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(source, { base: BASE });
    await clearProfile(source);
    await source.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(source, { base: BASE });

    const activation = await activateProgram(source);
    check(activation.ok, "source program is activated through production compiler/finalization", activation);
    if (!activation.ok) throw new Error(JSON.stringify(activation));
    await source.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(source, { base: BASE });
    const profile = await seedValidProfile(source);
    const expectedProfile = {
      sex: "female", birthDate: "1990-03-10", heightCm: 180, heightUnit: "cm", weightKg: 83, cardioExperience: "1_to_4y",
    };
    check(profile.ok && sameValue(profile.stored, expectedProfile),
      "source stores an explicit valid profile through the production state commit", profile);

    const custom = await addCustomExercise(source);
    check(custom?.result?.localOk || custom?.result?.idbOk, "custom exercise is saved through the production custom-exercise API", custom);
    await saveWorkout(source);
    const transition = await commitChange(source, {
      change: { kind: "fewer_days", daysPerWeek: 3 },
      transitionId: "transition-install-transfer-oracle",
      successorProgramId: "program-install-transfer-oracle-successor",
    });
    check(transition.ok, "fewer-days successor is committed through the production transition adapter", transition);
    if (!transition.ok) throw new Error(JSON.stringify(transition));
    await source.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(source, { base: BASE });

    const draft = await createAcknowledgedDraft(source);
    check(draft.ok && draft.logical?.schemaVersion === 2 && draft.checkpoint?.value?.kind === "committed",
      "source creates an acknowledged DraftV2 through the production browser seam", draft);
    if (!draft.ok) throw new Error(JSON.stringify(draft));
    const candidate = await createCandidate(source);
    check(candidate.ok && candidate.candidate?.schemaVersion === 1,
      "source persists a current program-entry candidate through __repforgePersistSetupDraft", candidate);
    if (!candidate.ok) throw new Error(JSON.stringify(candidate));
    const device = await setDeviceSections(source);
    check(device.consent === false && device.identityBefore === device.identityAfter && device.prefs?.theme === "dark" && sameValue(device.prefs?.findingsSeen, ["first_check", "first_target"]),
      "source sets non-default UI preference, disabled consent, and preserves stable identity", device);
    await flush(source);

    const sourceObservation = await readLogical(source);
    const envelope = await buildEnvelope(sourceObservation);
    if (!envelope) throw new Error("P3 envelope build was unavailable");
    assertEnvelopeSourceFields(envelope);
    check(sourceObservation.durableState.log.some(row => row.partialReps === 2 && row.reps === 8),
      "the source's saved partials remain separate from the full reps",
      sourceObservation.durableState.log.map(({ exerciseId, set, setIndex, load, reps, rir, effortSource, partialReps, metricIds }) =>
        ({ exerciseId, set, setIndex, load, reps, rir, effortSource, partialReps, metricIds })));
    check(sourceObservation.durableState.log.some(row => row.origin === "suggested-warmup" && row.warmupOrdinal === 1) &&
      Object.keys(sourceObservation.durableState.warmupObservations || {}).length === 1,
      "the source's saved warm-up row and its learning record are part of the transfer",
      sourceObservation.durableState.warmupObservations);
    check(Object.values(envelope.workoutDraft.exercises).some(exercise => exercise.warmupPrelude?.steps?.some(step => step.completion === "pending")),
      "a pending Prelude step rides in the envelope's DraftV2");
    check(sameValue(envelope.workoutDraft, sourceObservation.draft.logical), "envelope DraftV2 equals the real production logical clone");
    check(sameValue(envelope.programEntryDraft, sourceObservation.candidate), "envelope candidate equals the production persisted candidate");

    if (runs("import")) {
      await runFreshDestinationReloads(browser, envelope);
      await runCanonicalPreferenceImport(browser, envelope);
      await runPreBootImportCase(browser, envelope);
      await runFreshAndMeaningfulDestinations(browser, envelope);
      await runFaultMatrix(browser, envelope);
    }
    if (runs("protection")) {
      await runProfileDestinationProtection(browser, envelope);
      await runMalformedProfileSettings(browser);
      await runMeaningfulDestinationMatrix(browser, envelope);
      await runRestRecordIsNotDestinationData(browser, envelope);
    }
    if (runs("claims")) {
      await runP4cStandaloneClaimCommit(browser, envelope);
      await runP4cConcurrentImport(browser, envelope);
      await runP4cMarkerContract(browser, envelope);
      await runP4cSettingsOnlyDestination(browser, envelope);
      await runP4cCommittedMutationRecovery(browser, envelope);
      await runP4cPostMarkerBootOrdering(browser, envelope);
      await runP4cSlowClaimBoot(browser, envelope, { failAfterImport: true });
      await runP4cSlowClaimBoot(browser, envelope, { failAfterImport: false });
      await runP4cMarkerRecoveryBeforeHealing(browser, envelope);
      await runP4cSiblingFreezeBoundary(browser, envelope);
      await runP4cForeignFreezeDraftBoundary(browser);
      await runP4cDirectSeamRequiresClaim(browser, envelope);
      await runP4cRollbackPhasePersistence(browser, envelope);
      await runP4cRemoteDeletionClearsMirrors(browser, envelope);
      await runP4cMalformedMarkerPreTelemetryBoundary(browser);
    }
  } finally {
    await sourceContext?.close().catch(() => {});
    await browser.close().catch(() => {});
  }

  console.log(`\nResult: ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.error("Current blocker: one or more atomic import/recovery contracts failed; no production code was added by this oracle.");
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Test error:", error.stack || error);
  process.exitCode = 1;
});
