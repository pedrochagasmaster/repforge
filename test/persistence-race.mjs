#!/usr/bin/env node
import { seedProgramMeta } from "./fixtures/seed-program.mjs";
/** Deterministic repro for an accepted workout racing an ordinary Settings persist. */
import { chooseRepsLeft, launchChromium } from "./browser.mjs";
import {
  clearPersistenceArtifacts,
  inventoryPersistenceArtifacts,
} from "./persistence-artifacts.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT, PENDING_PREFIX, DB_NAME as DB, STORE_NAME as STORE, STATE_WRITE_LOCK as STORAGE_LOCK } from "./lib/storage-names.mjs";
import { seedDurableState } from "./lib/seed-state.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const failures = [];

function check(condition, message, detail) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    return;
  }
  failures.push(message);
  console.error(`  ✗ ${message}`);
  if (detail !== undefined) console.error(`    ${JSON.stringify(detail)}`);
}

function seededState() {
  return {
    settings: {
      jumpPct: 3.5,
      minJump: 2.5,
      rirHigh: 2,
      hardRir: 4,
      restSec: 0,
      lastExport: "",
      unit: "kg",
      lang: "en",
      rirMode: "numeric",
      voiceInputEnabled: false,
      notify: { enabled: false, timer: true, session: true, unfinished: true, missed: true },
    },
    programMeta: {
      id: "race-program",
      name: "Race fixture",
      started: "2026-08-01",
      created: "2026-08-01T00:00:00.000Z",
      updated: "2026-08-01T00:00:00.000Z",
      onboarded: true,
      mesocycleStatus: "active",
      mesocycleLengthWeeks: 6,
      goal: null,
      experience: null,
      daysPerWeek: 1,
      splitType: "full_body",
      equipment: ["machines"],
      priorityMuscles: [],
      sessionLength: "45",
      completedAt: null,
    },
    program: [
      {
        id: "race-press",
        name: "Race press",
        day: "Day 1",
        order: 0,
        sets: 1,
        min: 8,
        max: 12,
        primary: "Chest",
        secondary: "",
      },
    ],
    log: [],
    programHistory: [],
    _storageRevision: 7,
  };
}

function loggedState(revision = 30) {
  const snapshot = seededState();
  snapshot._storageRevision = revision;
  snapshot.log = [
    {
      session: "old-session",
      date: "2026-08-12",
      day: "Day 1",
      name: "Race press",
      exerciseId: "race-press",
      set: 1,
      load: 55,
      reps: 10,
      rir: 1,
      notes: "",
      created: "2026-08-12T12:00:00.000Z",
      primary: "Chest",
      secondary: "",
    },
  ];
  return snapshot;
}

/** 60 sessions of 18 sets, about 1.4 million characters: the pending journal's three copies no longer fit beside it. */
function heavyState() {
  const snapshot = seededState();
  snapshot._storageRevision = 40;
  const row = loggedState().log[0];
  for (let k = 0; k < 60; k++) {
    const date = new Date(Date.UTC(2026, 3, 1 + k * 2, 12)).toISOString();
    for (let set = 1; set <= 18; set++) {
      snapshot.log.push({ ...row, session: `heavy-${k}`, date: date.slice(0, 10), created: date, set, notes: "x".repeat(1040) });
    }
  }
  return snapshot;
}

async function enterAndCompleteOnlySet(page) {
  await page.evaluate(() => window.__repforgeEnterWorkout({}));
  await page.locator('[data-k="race-press_1_load"]').fill("60");
  await page.locator('[data-k="race-press_1_reps"]').fill("10");
  await chooseRepsLeft(page, "1");
  await completeOnlySet(page);
}

async function waitForApp(page) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.waitForFunction(
    () =>
      typeof window.__repforgeStorage?.flush === "function" &&
      typeof window.__repforgeSaveWorkout === "function" &&
      typeof window.__repforgeShowSettings === "function" &&
      typeof window.__repforgeFinalizeProgramSetup === "function",
    { timeout: 15000 }
  );
  await waitForWorkerToClaim(page);
}

/** The app's boot registers the service worker, and that worker claims the page
 *  it was registered from. On a context that has never seen it, Chromium serves
 *  the document again through the new controller, which throws away the
 *  execution context — including the one an evaluate is sitting in. A storage
 *  test that reads a replica right after boot was racing that, so the first
 *  evaluate after a fresh load could die as "execution context was destroyed".
 *  Waiting for the claim puts the rest of the test after that one-time
 *  re-fetch. A page with no worker to register returns at once, and a worker
 *  that never claims gives the wait up rather than hang. */
async function waitForWorkerToClaim(page) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      if (
        await page.evaluate(async () => {
          if (!navigator.serviceWorker) return true;
          if (navigator.serviceWorker.controller) return true;
          const orTimeout = (promise, ms) =>
            Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve("timeout"), ms))]);
          // `register` is fired and not awaited during boot, so asking for the
          // registration here can come back empty on a page that is about to
          // have one. `ready` waits for the active worker instead.
          if ((await orTimeout(navigator.serviceWorker.ready, 5000)) === "timeout") return true;
          if (navigator.serviceWorker.controller) return true;
          await orTimeout(
            new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true })),
            5000
          );
          return true;
        })
      ) {
        return;
      }
    } catch {
      // The re-fetch landed mid-evaluate. Wait for the document that replaced
      // the old one, then ask the page it became.
      await page.waitForFunction(() => typeof window.__repforgeStorage?.flush === "function", { timeout: 15000 });
    }
  }
}

async function flushStorage(page) {
  await page.evaluate(async () => {
    await window.__repforgeStorage.flush();
  });
}

async function flushFieldBearingDraft(page, expectedFields) {
  await page.waitForFunction(
    (expected) => {
      const draft = window.__repforgeWorkoutDraft?.current?.();
      const exerciseId = draft?.exerciseOrder?.[0];
      const exercise = exerciseId ? draft.exercises?.[exerciseId] : null;
      const setId = exercise?.setOrder?.[0];
      const set = setId ? exercise.sets?.[setId] : null;
      return set?.edited?.load === expected.load &&
        set?.edited?.reps === expected.reps && set?.edited?.rir === expected.rir;
    },
    expectedFields,
    { timeout: 5000 }
  );
  return page.evaluate(
    async ({ expected }) => {
      const hook = window.__repforgeWorkoutDraft;
      if (typeof hook?.flush !== "function") throw new Error("DraftV2 flush seam is unavailable");
      await hook.flush();
      const raw = hook.raw?.();
      if (typeof raw !== "string") throw new Error("DraftV2 bytes were not published after flush");
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error("DraftV2 bytes are not JSON after flush");
      }
      const exerciseId = parsed?.exerciseOrder?.[0];
      const exercise = exerciseId ? parsed?.exercises?.[exerciseId] : null;
      const setId = exercise?.setOrder?.[0];
      const set = setId ? exercise?.sets?.[setId] : null;
      const actual = {
        load: set?.edited?.load,
        reps: set?.edited?.reps,
        rir: set?.edited?.rir,
      };
      if (actual.load !== expected.load || actual.reps !== expected.reps || actual.rir !== expected.rir) {
        throw new Error(`DraftV2 entered fields were not serialized: ${JSON.stringify({ actual, expected })}`);
      }
      return raw;
    },
    { expected: expectedFields }
  );
}

async function completeOnlySet(page) {
  const button = page.locator('.saveset[data-save="race-press_1"]');
  await button.click();
  await page.waitForFunction(() => {
    const draft = window.__repforgeWorkoutDraft?.current?.();
    const exerciseId = draft?.exerciseOrder?.[0];
    const exercise = exerciseId ? draft.exercises?.[exerciseId] : null;
    const setId = exercise?.setOrder?.[0];
    return setId ? exercise.sets?.[setId]?.completion !== "pending" : false;
  });
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
}

async function readAcknowledgedDraft(page) {
  return page.evaluate((draftKey) => {
    const hook = window.__repforgeWorkoutDraft;
    const raw = typeof hook?.raw === "function" ? hook.raw() : null;
    const checkpointRaw = localStorage.getItem(`${draftKey}:v2-checkpoint`);
    let checkpoint = null;
    try {
      checkpoint = checkpointRaw == null ? null : JSON.parse(checkpointRaw);
    } catch {}
    return {
      raw,
      checkpointRaw,
      checkpoint,
      recovery: localStorage.getItem(`${draftKey}:recovery`),
    };
  }, DRAFT);
}

function validCommittedDraftCheckpoint(draft) {
  if (typeof draft?.raw !== "string" || typeof draft?.checkpointRaw !== "string") return false;
  let parsed;
  try {
    parsed = JSON.parse(draft.raw);
  } catch {
    return false;
  }
  const checkpoint = draft.checkpoint;
  return checkpoint?.version === 1 &&
    checkpoint.kind === "committed" &&
    checkpoint.raw === draft.raw &&
    checkpoint.draftId === parsed?.draftId &&
    checkpoint.revision === parsed?.revision &&
    checkpoint.programFingerprint === parsed?.program?.programFingerprint &&
    draft.recovery === null;
}

async function putBoth(page, snapshot) {
  await flushStorage(page);
  await clearPersistenceArtifacts(page);
  await seedDurableState(page, snapshot, { removeKeys: [DRAFT] });
  const seeded = await readBoth(page);
  const artifacts = await inventoryPersistenceArtifacts(page);
  if (
    JSON.stringify(seeded.local) !== JSON.stringify(snapshot) ||
    JSON.stringify(seeded.idb) !== JSON.stringify(snapshot) ||
    seeded.draft !== null ||
    artifacts.keys.length !== 0
  ) {
    throw new Error(
      `persistence-race baseline seed failed: ${JSON.stringify({ seeded, artifacts })}`
    );
  }
}

async function readBoth(page) {
  return page.evaluate(
    async ({ key, draftKey, dbName, storeName }) => {
      const local = JSON.parse(localStorage.getItem(key) || "null");
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(storeName);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const idb = await new Promise((resolve, reject) => {
        const req = db.transaction(storeName, "readonly").objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return { local, idb, draft: localStorage.getItem(draftKey) };
    },
    { key: KEY, draftKey: DRAFT, dbName: DB, storeName: STORE }
  );
}

/** A program installed by the real setup activation. The setup draft it consumes is a stand-in string. */
async function activateFromSetup(page) {
  return page.evaluate(async (definition) => {
    const draftKey = "repforge_program_setup_draft_v1";
    const raw = JSON.stringify({ draftId: "replay-setup-draft" });
    localStorage.setItem(draftKey, raw);
    const result = await window.__repforgeFinalizeProgramSetup({
      programDefinition: definition,
      name: "From setup",
      answers: {},
      destination: "log",
      origin: "settings",
      draftConfirmed: true,
      telemetryRoute: "custom",
      expectedSetupDraftRaw: raw,
    });
    // The app removes its draft once the activation is committed.
    localStorage.removeItem(draftKey);
    await window.__repforgeStorage.flush();
    return result;
  }, seedProgramMeta().programDefinition);
}

async function openRestField(page) {
  await page.click("#openSettings");
  await page.click("#restSecRow");
  await page.waitForFunction(() => {
    const panel = document.querySelector("#restSecPanel");
    return panel.classList.contains("is-open") && panel.style.height === "" && panel.style.overflow === "";
  });
}

/** Changes the rest default with its field and reloads once the save has its journal and nothing else. */
async function reloadBeforeFirstReplicaWrite(page, label) {
  await openRestField(page);
  await flushStorage(page);
  await page.evaluate(() => {
    window.__saveHeld = false;
    // Never settles: the reload is what ends this save.
    window.RepForgeDurableState.storageIO.writeLocal = () => {
      window.__saveHeld = true;
      return new Promise(() => {});
    };
  });
  await page.locator("#restSec").fill("15");
  await page.locator("#restSec").blur();
  await page.waitForFunction(() => window.__saveHeld === true);
  const stored = await readBoth(page);
  const journaled = await page.evaluate(
    (prefix) =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith(prefix))
        .map((key) => JSON.parse(localStorage.getItem(key)).proposal.settings.restSec),
    PENDING_PREFIX
  );
  check(
    journaled.length === 1 && journaled[0] === 15 &&
      stored.local?.settings?.restSec === 30 && stored.idb?.settings?.restSec === 30,
    `${label}: the save has its journal and neither replica has the new value`,
    { journaled, local: stored.local?.settings?.restSec, idb: stored.idb?.settings?.restSec }
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await flushStorage(page);
}

/** Boot tells an activation from an ordinary save by its receipt: only a save that inherited the receipt has it in its
 *  base too. That holds because every activation, a repeated one as well, makes a new program id (issue #1069). */
async function checkSecondActivationIsNew(page) {
  const written = await page.evaluate(async ({ definition, prefix }) => {
    const receipt = JSON.parse(localStorage.getItem("repforge_v1"))._storageSetupActivation;
    localStorage.setItem("repforge_program_setup_draft_v1", receipt.raw);
    // Never settles: this activation is only asked for, and the page is closed after the check.
    window.RepForgeDurableState.storageIO.writeLocal = () => new Promise(() => {});
    // The hook skips the app's own check for a finished activation. The journal is written before the call returns.
    void window.__repforgeFinalizeProgramSetup({
      programDefinition: definition, name: "From setup", answers: {}, destination: "log", origin: "settings",
      draftConfirmed: true, telemetryRoute: "custom", expectedSetupDraftRaw: receipt.raw,
    });
    return Object.keys(localStorage).filter((key) => key.startsWith(prefix)).map((key) => {
      const { base, proposal } = JSON.parse(localStorage.getItem(key));
      return { base: base._storageSetupActivation, proposal: proposal._storageSetupActivation, programId: proposal.programMeta.id };
    });
  }, { definition: seedProgramMeta().programDefinition, prefix: PENDING_PREFIX });
  const [second] = written;
  check(
    written.length === 1 && !!second.base?.programId && second.proposal?.raw === second.base.raw &&
      second.proposal.programId === second.programId && second.programId !== second.base.programId,
    "a second activation of the same setup carries a receipt that is not the one in its base",
    written
  );
}

/** A save made after setup survives a reload that comes before its first replica write (issue #1069). */
async function checkReplayAfterSetup(browser) {
  console.log("\na reload before the first replica write, after setup");
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const baseline = seededState();
    baseline._storageRevision = 80;
    baseline.settings.restSec = 30;
    await putBoth(page, baseline);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);

    const activation = await activateFromSetup(page);
    const installed = await readBoth(page);
    const receipt = installed.local?._storageSetupActivation;
    check(
      activation?.committed === true && !!receipt &&
        receipt.programId === installed.local.programMeta.id &&
        installed.idb?._storageSetupActivation?.programId === receipt.programId,
      "a real setup activation leaves its receipt in both replicas",
      { activation, receipt }
    );

    const withoutReceipt = { ...installed.local };
    delete withoutReceipt._storageSetupActivation;
    for (const [label, snapshot] of [
      ["with the setup receipt", installed.local],
      ["without the receipt", withoutReceipt],
    ]) {
      await putBoth(page, snapshot);
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForApp(page);
      await reloadBeforeFirstReplicaWrite(page, label);
      const stored = await readBoth(page);
      const live = await page.evaluate(() => window.__repforgeWorkoutDraft.state().settings.restSec);
      await openRestField(page);
      const field = await page.locator("#restSec").inputValue();
      check(
        stored.local?.settings?.restSec === 15 && stored.idb?.settings?.restSec === 15 && live === 15 && field === "15",
        `${label}: the reload keeps the new rest default`,
        { local: stored.local?.settings?.restSec, idb: stored.idb?.settings?.restSec, live, field }
      );
    }

    await putBoth(page, installed.local);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await checkSecondActivationIsNew(page);
  } finally {
    await context.close();
  }
}

const browser = await launchChromium();
const context = await browser.newContext();
const page = await context.newPage();

try {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await putBoth(page, seededState());
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);

  await page.evaluate(() => window.__repforgeEnterWorkout({}));
  await page.locator('[data-k="race-press_1_load"]').fill("60");
  await page.locator('[data-k="race-press_1_reps"]').fill("10");
  await chooseRepsLeft(page, "1");
  await flushFieldBearingDraft(page, { load: "60", reps: "10", rir: "1" });
  await completeOnlySet(page);

  await page.evaluate(
    ({ key }) => {
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      window.__raceReleaseWorkoutWrite = release;
      window.__raceWorkoutWriteEntered = false;
      const adapter = window.RepForgeDurableState?.storageIO;
      if (!adapter || typeof adapter.writeLocal !== "function" || typeof adapter.writeIdb !== "function") {
        throw new Error("durable storage adapter unavailable");
      }
      const writeLocal = adapter.writeLocal.bind(adapter);
      const writeIdbOriginal = adapter.writeIdb.bind(adapter);
      const restoreAdapter = () => {
        adapter.writeLocal = writeLocal;
        adapter.writeIdb = writeIdbOriginal;
        delete window.__restoreRaceWorkoutAdapter;
      };
      window.__restoreRaceWorkoutAdapter = restoreAdapter;
      adapter.writeLocal = async (snapshot) => {
        window.__raceWorkoutWriteEntered = true;
        window.__raceSession = snapshot.log.at(-1)?.session || null;
        // Restore the production adapter as soon as the workout reaches its
        // gated local write. The concurrent Settings mutation must use the
        // real adapter; only this already-started normal completion remains
        // held behind the race gate.
        restoreAdapter();
        await gate;
        await writeLocal(snapshot);
      };
      window.__raceSaveResult = window.__repforgeSaveWorkout();
    },
    { key: KEY }
  );
  await page.waitForFunction(() => window.__raceWorkoutWriteEntered === true);

  await page.evaluate(() => {
    window.__repforgeShowSettings();
    const effort = document.querySelector("#rirHigh");
    effort.value = "3.75";
    document.querySelector("#saveSettings").click();
  });

  await page.evaluate(() => window.__raceReleaseWorkoutWrite());
  const accepted = await page.evaluate(async () => {
    const result = await window.__raceSaveResult;
    window.__restoreRaceWorkoutAdapter?.();
    return {
      result,
      session: window.__raceSession,
    };
  });
  await flushStorage(page);
  const beforeReload = await readBoth(page);

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  const afterReload = await readBoth(page);
  const session = accepted.session;
  const summary = {
    accepted: !!(accepted.result?.localOk || accepted.result?.idbOk),
    revision: accepted.result?.revision ?? null,
    localRowsBeforeReload: beforeReload.local?.log?.length ?? null,
    idbRowsBeforeReload: beforeReload.idb?.log?.length ?? null,
    localRowsAfterReload: afterReload.local?.log?.length ?? null,
    idbRowsAfterReload: afterReload.idb?.log?.length ?? null,
    localHasSession: !!afterReload.local?.log?.some((row) => row.session === session),
    idbHasSession: !!afterReload.idb?.log?.some((row) => row.session === session),
    settingsMutationSurvived: afterReload.local?.settings?.rirHigh === 3.75 && afterReload.idb?.settings?.rirHigh === 3.75,
    setupLinkSettingKept: afterReload.local?.settings?.jumpPct === 3.5 && afterReload.idb?.settings?.jumpPct === 3.5,
    draftPresent: afterReload.draft !== null,
  };
  console.log(JSON.stringify(summary, null, 2));

  check(summary.accepted, "same-page precondition: workout write was accepted", summary);
  check(
    summary.localHasSession && summary.idbHasSession,
    "same-page accepted workout survives a concurrent Settings save",
    summary
  );
  check(summary.settingsMutationSurvived, "same-page Settings mutation survives with the workout", summary);
  check(summary.setupLinkSettingKept, "a Settings save keeps the stored jumpPct, which has no control but travels in setup links", summary);

  console.log("\ncross-tab stale-base workout + Settings");
  const crossSeed = seededState();
  crossSeed._storageRevision = 20;
  await putBoth(page, crossSeed);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  const peer = await context.newPage();
  try {
    await peer.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForApp(peer);

    await page.evaluate(() => window.__repforgeEnterWorkout({}));
    await page.locator('[data-k="race-press_1_load"]').fill("62.5");
    await page.locator('[data-k="race-press_1_reps"]').fill("9");
    await chooseRepsLeft(page, "1");
    await completeOnlySet(page);
    const crossAccepted = await page.evaluate(() => window.__repforgeSaveWorkout());
    await flushStorage(page);

    await peer.evaluate(() => {
      window.__repforgeShowSettings();
      const effort = document.querySelector("#rirHigh");
      effort.value = "4.25";
      document.querySelector("#saveSettings").click();
    });
    await flushStorage(peer);

    const cross = await readBoth(page);
    const crossSummary = {
      accepted: !!(crossAccepted?.localOk || crossAccepted?.idbOk),
      localRows: cross.local?.log?.length ?? null,
      idbRows: cross.idb?.log?.length ?? null,
      localRirHigh: cross.local?.settings?.rirHigh ?? null,
      idbRirHigh: cross.idb?.settings?.rirHigh ?? null,
      localRevision: cross.local?._storageRevision ?? null,
      idbRevision: cross.idb?._storageRevision ?? null,
    };
    check(crossSummary.accepted, "cross-tab precondition: workout write was accepted", crossSummary);
    check(
      crossSummary.localRows === 1 &&
        crossSummary.idbRows === 1 &&
        crossSummary.localRirHigh === 4.25 &&
        crossSummary.idbRirHigh === 4.25,
      "stale tab rebases its Settings mutation without overwriting the accepted workout",
      crossSummary
    );
  } finally {
    await peer.close();
  }

  console.log("\ndestructive reset rejects total write failure");
  await putBoth(page, loggedState(30));
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await page.evaluate(() => window.__repforgeEnterWorkout({}));
  await page.locator('[data-k="race-press_1_load"]').fill("65");
  await page.locator('[data-k="race-press_1_reps"]').fill("8");
  await chooseRepsLeft(page, "1");
  const resetDraftBefore = await flushFieldBearingDraft(page, { load: "65", reps: "8", rir: "1" });
  await page.evaluate((key) => {
    const originalSet = Storage.prototype.setItem;
    const originalPut = IDBObjectStore.prototype.put;
    window.__restoreResetFailure = () => {
      Storage.prototype.setItem = originalSet;
      IDBObjectStore.prototype.put = originalPut;
      delete window.__restoreResetFailure;
    };
    Storage.prototype.setItem = function (candidate, value) {
      if (candidate === key) throw new Error("forced localStorage write failure");
      return originalSet.call(this, candidate, value);
    };
    IDBObjectStore.prototype.put = function (value, candidate) {
      if (candidate === key) throw new Error("forced IndexedDB write failure");
      return originalPut.call(this, value, candidate);
    };
    window.__repforgeShowSettings();
  }, KEY);
  page.once("dialog", (dialog) => dialog.accept());
  await page.click("#reset");
  await page.evaluate(() => window.__repforgeStorage.flush());
  await page.waitForFunction(() => {
    const result = window.__repforgeStorage.health()?.lastResult;
    return result?.localOk === false && result?.idbOk === false;
  });
  await page.evaluate(() => window.__restoreResetFailure?.());
  const resetFailure = await readBoth(page);
  const resetDraftAfter = await readAcknowledgedDraft(page);
  const resetArtifactsAfter = await inventoryPersistenceArtifacts(page);
  await page.evaluate(() => document.querySelector('nav button[data-view="history"]')?.click());
  const resetLiveSession = await page.locator('[data-sess="old-session"]').count();
  const resetFailureSummary = {
    localRows: resetFailure.local?.log?.length ?? null,
    idbRows: resetFailure.idb?.log?.length ?? null,
    draftByteEquivalent: resetDraftAfter.raw === resetDraftBefore,
    draftCheckpointValid: validCommittedDraftCheckpoint(resetDraftAfter),
    draftArtifactsClean: resetArtifactsAfter.draftArtifacts.length === 0,
    liveSessionPresent: resetLiveSession === 1,
  };
  check(
    resetFailureSummary.localRows === 1 &&
      resetFailureSummary.idbRows === 1 &&
      resetFailureSummary.draftByteEquivalent &&
      resetFailureSummary.draftCheckpointValid &&
      resetFailureSummary.draftArtifactsClean &&
      resetFailureSummary.liveSessionPresent,
    "Delete log changes live state and draft only after an accepted replica",
    resetFailureSummary
  );

  console.log("\ndestructive reset racing an accepted workout");
  const resetRaceSeed = loggedState(40);
  await putBoth(page, resetRaceSeed);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await page.evaluate(() => window.__repforgeEnterWorkout({}));
  await page.locator('[data-k="race-press_1_load"]').fill("67.5");
  await page.locator('[data-k="race-press_1_reps"]').fill("8");
  await chooseRepsLeft(page, "1");
  await completeOnlySet(page);
  await page.evaluate(
    ({ key }) => {
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      window.__resetRaceRelease = release;
      window.__resetRaceEntered = false;
      const adapter = window.RepForgeDurableState?.storageIO;
      if (!adapter || typeof adapter.writeLocal !== "function" || typeof adapter.writeIdb !== "function") {
        throw new Error("durable storage adapter unavailable");
      }
      const writeLocal = adapter.writeLocal.bind(adapter);
      const writeIdbOriginal = adapter.writeIdb.bind(adapter);
      const restoreAdapter = () => {
        adapter.writeLocal = writeLocal;
        adapter.writeIdb = writeIdbOriginal;
        delete window.__restoreResetRaceAdapter;
      };
      window.__restoreResetRaceAdapter = restoreAdapter;
      adapter.writeLocal = async (snapshot) => {
        window.__resetRaceEntered = true;
        window.__resetRaceSession = snapshot.log.at(-1)?.session || null;
        restoreAdapter();
        await gate;
        await writeLocal(snapshot);
      };
      window.__resetRaceSave = window.__repforgeSaveWorkout();
    },
    { key: KEY }
  );
  await page.waitForFunction(() => window.__resetRaceEntered === true);
  await page.evaluate(() => window.__repforgeShowSettings());
  page.once("dialog", (dialog) => dialog.accept());
  await page.click("#reset");
  await page.evaluate(() => window.__resetRaceRelease());
  const resetRaceAccepted = await page.evaluate(async () => {
    const result = await window.__resetRaceSave;
    window.__restoreResetRaceAdapter?.();
    return { result, session: window.__resetRaceSession };
  });
  await flushStorage(page);
  const resetRace = await readBoth(page);
  const resetRaceSummary = {
    accepted: !!(resetRaceAccepted.result?.localOk || resetRaceAccepted.result?.idbOk),
    localSessions: resetRace.local?.log?.map((row) => row.session) || [],
    idbSessions: resetRace.idb?.log?.map((row) => row.session) || [],
    newSession: resetRaceAccepted.session,
  };
  check(
    resetRaceSummary.accepted &&
      resetRaceSummary.localSessions.length === 1 &&
      resetRaceSummary.idbSessions.length === 1 &&
      resetRaceSummary.localSessions[0] === resetRaceSummary.newSession &&
      resetRaceSummary.idbSessions[0] === resetRaceSummary.newSession,
    "Delete log removes the seen log without erasing a concurrently accepted workout",
    resetRaceSummary
  );

  await checkReplayAfterSetup(browser);

  console.log("\nsynchronous journal failure");
  {
    const quotaContext = await browser.newContext();
    const writer = await quotaContext.newPage();
    try {
      await writer.goto(BASE, { waitUntil: "domcontentloaded" });
      await waitForApp(writer);
      const baseline = seededState();
      baseline._storageRevision = 60;
      await putBoth(writer, baseline);
      await writer.reload({ waitUntil: "domcontentloaded" });
      await waitForApp(writer);

      await writer.evaluate((pendingPrefix) => {
        const originalSetItem = Storage.prototype.setItem;
        window.__restoreJournalQuotaPatch = () => {
          Storage.prototype.setItem = originalSetItem;
          delete window.__restoreJournalQuotaPatch;
        };
        Storage.prototype.setItem = function (candidate) {
          if (typeof candidate === "string" && candidate.startsWith(pendingPrefix)) {
            throw new DOMException("forced journal quota failure", "QuotaExceededError");
          }
          return originalSetItem.apply(this, arguments);
        };
      }, PENDING_PREFIX);

      await writer.evaluate(async () => {
        window.__repforgeShowSettings();
        document.querySelector("#rirHigh").value = "7.75";
        document.querySelector("#saveSettings").click();
        await window.__repforgeStorage.flush();
      });
      const ordinary = await readBoth(writer);
      const ordinaryUi = await writer.evaluate(() => ({
        rirHigh: Number(document.querySelector("#rirHigh")?.value),
        toast: document.querySelector("#toast")?.textContent || "",
        health: window.__repforgeStorage.health(),
      }));
      const ordinaryArtifacts = await inventoryPersistenceArtifacts(writer);
      check(
        ordinary.local?.settings?.rirHigh === 2 &&
          ordinary.idb?.settings?.rirHigh === 2 &&
          ordinaryUi.rirHigh === 2 &&
          !/settings saved/i.test(ordinaryUi.toast) &&
          ordinaryUi.health.lastResult?.journalFailed === true &&
          ordinaryArtifacts.keys.length === 0,
        "ordinary mutation fails before optimistic state when its journal cannot be written",
        { ordinaryUi, ordinaryArtifacts }
      );

      // A real canonical definition, so activation reaches the journal write
      // this case is about rather than refusing the legacy flat fixture.
      const requiredResult = await writer.evaluate(async ({ key, definition }) => {
        const current = JSON.parse(localStorage.getItem(key));
        return window.__repforgeFinalizeProgramSetup({
          programDefinition: definition,
          name: current.programMeta.name,
          answers: { goal: current.programMeta.goal },
          destination: "log",
          origin: "settings",
          draftConfirmed: true,
          telemetryRoute: "custom",
        });
      }, { key: KEY, definition: seedProgramMeta().programDefinition });
      await writer.waitForFunction(() => {
        const toast = document.querySelector("#toast")?.textContent || "";
        const storageFull = window.RepForgeI18n?.t("toast.storage_full") || "";
        return toast.trim() === storageFull.trim();
      });
      const required = await readBoth(writer);
      // The toast copy is asked of the catalog, not spelled out here: a reword
      // should not fail a check about which of the two toasts was raised.
      const requiredUi = await writer.evaluate(() => ({
        toast: document.querySelector("#toast")?.textContent || "",
        health: window.__repforgeStorage.health(),
        storageFullCopy: window.RepForgeI18n?.t("toast.storage_full") || "",
        draftConflictCopy: window.RepForgeI18n?.t("toast.draft_conflict_retry") || "",
      }));
      const requiredArtifacts = await inventoryPersistenceArtifacts(writer);
      check(
        requiredResult?.journalFailed === true &&
          requiredResult?.localOk === false &&
          requiredResult?.idbOk === false &&
          requiredUi.health.lastResult?.journalFailed === true &&
          requiredUi.toast.trim() === requiredUi.storageFullCopy.trim() &&
          requiredUi.toast.trim() !== requiredUi.draftConflictCopy.trim() &&
          required.local?.programMeta?.id === baseline.programMeta.id &&
          required.idb?.programMeta?.id === baseline.programMeta.id &&
          requiredArtifacts.keys.length === 0,
        "required-effect mutation also fails closed without an unload journal",
        { requiredResult, requiredUi, requiredArtifacts }
      );
      await writer.evaluate(() => window.__restoreJournalQuotaPatch?.());
    } finally {
      await quotaContext.close();
    }
  }

  console.log("\nlarge saved state");
  {
    const heavyContext = await browser.newContext();
    const lifter = await heavyContext.newPage();
    const warnings = [];
    lifter.on("console", (message) => { if (message.type() === "warning") warnings.push(message.text()); });
    const added = (snapshot) => [...new Set((snapshot?.log || []).map((row) => row.session))].filter((id) => !id.startsWith("heavy-"));
    const openSeeded = async () => {
      await putBoth(lifter, heavyState());
      await lifter.reload({ waitUntil: "domcontentloaded" });
      await waitForApp(lifter);
    };
    try {
      await lifter.goto(BASE, { waitUntil: "domcontentloaded" });
      await waitForApp(lifter);
      await openSeeded();
      await enterAndCompleteOnlySet(lifter);
      const saved = await lifter.evaluate(async () => {
        const result = await window.__repforgeSaveWorkout();
        await window.__repforgeStorage.flush();
        const toast = document.querySelector("#toast")?.textContent.trim() || "";
        return {
          committed: result?.committed, localOk: result?.localOk, idbOk: result?.idbOk,
          degraded: window.__repforgeStorage.health().degraded,
          banner: document.querySelector("#storageDegraded")?.textContent || "",
          warned: ["toast.storage_full", "toast.storage_degraded"].some((key) => toast === window.RepForgeI18n.t(key)),
        };
      });
      check(warnings.some((text) => text.startsWith("pending state journal failed")),
        "large state precondition: the pending journal did not fit", warnings);
      check(saved.committed === true && saved.localOk && saved.idbOk && !saved.degraded && !saved.banner && !saved.warned,
        "a finish on a large saved state commits to both replicas with no storage warning", saved);
      await lifter.reload({ waitUntil: "domcontentloaded" });
      await waitForApp(lifter);
      const after = await readBoth(lifter);
      const [session] = added(after.local);
      await lifter.evaluate(() => document.querySelector('nav button[data-view="history"]').click());
      await lifter.locator(`#sessions article.session[data-sess="${session}"]`).waitFor({ state: "visible", timeout: 15000 });
      check(added(after.local).length === 1 && added(after.idb)[0] === session && after.draft === null,
        "the saved workout is in history after a reload, in both replicas", { local: added(after.local), idb: added(after.idb) });

      await openSeeded();
      await enterAndCompleteOnlySet(lifter);
      const refused = await lifter.evaluate(async () => {
        let ballast = 0;
        for (let size = 1 << 22; size >= 1;) {
          try { localStorage.setItem(`ballast_${ballast}`, "x".repeat(size)); ballast++; }
          catch { size >>= 1; }
        }
        const result = await window.__repforgeSaveWorkout();
        return { journalFailed: result?.journalFailed, committed: result?.committed };
      });
      await lifter.locator("#draftRecovery").waitFor({ state: "visible", timeout: 15000 });
      const recovery = await lifter.evaluate(() => ({
        title: document.querySelector("#draftRecoveryTitle").textContent,
        body: document.querySelector("#draftRecoveryBody").textContent,
        wantTitle: window.RepForgeI18n.t("draft.recovery.persist.title"),
        wantBody: window.RepForgeI18n.t("draft.recovery.persist.body"),
      }));
      const untouched = await readBoth(lifter);
      check(refused.journalFailed === true && refused.committed === false && recovery.title === recovery.wantTitle &&
        recovery.body === recovery.wantBody && await lifter.locator("#draftRecoveryRetry").isVisible() &&
        !(await lifter.locator("#draftRecoveryReload").isVisible()) &&
        added(untouched.local).length === 0 && added(untouched.idb).length === 0 && untouched.draft !== null,
        "with storage full, the finish is refused as not saved yet, with Retry", { refused, recovery });

      await lifter.evaluate(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith("ballast_")) localStorage.removeItem(key);
      });
      await lifter.locator("#draftRecoveryRetry").click();
      await lifter.locator("#draftRecovery").waitFor({ state: "hidden", timeout: 15000 });
      await flushStorage(lifter);
      const retried = await readBoth(lifter);
      check(added(retried.local).length === 1 && added(retried.idb).length === 1 && retried.draft === null,
        "Retry saves the workout once storage has room again", { local: added(retried.local), idb: added(retried.idb) });
    } finally {
      await heavyContext.close();
    }
  }
} finally {
  await context.close();
  await browser.close();
}

if (failures.length) {
  throw new Error(`persistence race regressions: ${failures.length} failed`);
}
console.log("\nPASS: persistence race regressions");
