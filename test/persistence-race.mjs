#!/usr/bin/env node
import { seedProgramMeta } from "./fixtures/seed-program.mjs";
/** Deterministic repro for an accepted workout racing an ordinary Settings persist. */
import { chooseRepsLeft, launchChromium, waitForAsyncCondition } from "./browser.mjs";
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

  console.log("\na second change before the first save ends");
  {
    const lateContext = await browser.newContext();
    const late = await lateContext.newPage();
    // A start whose saves are all refused, as with a full disk, until the test accepts them again.
    await late.addInitScript((stateKey) => {
      if (sessionStorage.getItem("refuse-saves") === null) return;
      sessionStorage.removeItem("refuse-saves");
      const { setItem } = Storage.prototype, { put } = IDBObjectStore.prototype;
      const full = () => new DOMException("refused by the test", "QuotaExceededError");
      Storage.prototype.setItem = function (key, value) {
        if (key === stateKey) throw full();
        return setItem.call(this, key, value);
      };
      IDBObjectStore.prototype.put = () => { throw full(); };
      window.__acceptSaves = () => {
        Storage.prototype.setItem = setItem;
        IDBObjectStore.prototype.put = put;
      };
    }, KEY);
    try {
      await late.goto(BASE, { waitUntil: "domcontentloaded" });
      await waitForApp(late);

      /** Saves drained, both replicas holding one known state, the app booted from it. */
      const startFromKnownState = async () => {
        const known = seededState();
        known._storageRevision = 70;
        known.settings.restSec = 30;
        known.settings.keepAwake = true;
        known.settings.restAutoStart = true;
        known.settings.restChime = true;
        known.programMeta.name = "Alpha";
        await putBoth(late, known);
        await late.reload({ waitUntil: "domcontentloaded" });
        await waitForApp(late);
        await flushStorage(late);
      };
      /** The next save stops after its localStorage write and before its IndexedDB write. Later writes pass. */
      const holdNextSave = () =>
        late.evaluate(() => {
          const io = window.RepForgeDurableState.storageIO;
          const writeIdb = io.writeIdb;
          let release;
          const gate = new Promise((resolve) => {
            release = resolve;
          });
          window.__saveHeld = false;
          window.__releaseHeldSave = release;
          io.writeIdb = async (snapshot) => {
            io.writeIdb = writeIdb;
            window.__saveHeld = true;
            await gate;
            return writeIdb(snapshot);
          };
        });
      /** The next save is held the same way and then refused by both replicas. Later writes pass. */
      const holdAndRefuseNextSave = () =>
        late.evaluate(() => {
          const durable = window.RepForgeDurableState;
          const io = durable.storageIO;
          const { writeLocal, writeIdb } = io;
          let release;
          const gate = new Promise((resolve) => {
            release = resolve;
          });
          window.__saveHeld = false;
          window.__releaseHeldSave = release;
          window.__writeResults = [];
          durable.addStorageHealthListener((result) => window.__writeResults.push(result));
          io.writeLocal = async () => {
            io.writeLocal = writeLocal;
            return false;
          };
          io.writeIdb = async () => {
            io.writeIdb = writeIdb;
            window.__saveHeld = true;
            await gate;
            throw new Error("refused by the test");
          };
        });
      /** Ends the held save and holds the one waiting behind it, so that one save is open all the time. */
      const letNextSaveIn = async () => {
        await late.evaluate(() => { window.__releaseFirst = window.__releaseHeldSave; });
        await holdNextSave();
        await late.evaluate(() => window.__releaseFirst());
        await late.waitForFunction(() => window.__saveHeld === true);
      };
      const releaseAndDrain = async () => {
        await late.evaluate(() => window.__releaseHeldSave());
        await flushStorage(late);
      };
      const observe = async (pick) => {
        const stored = await readBoth(late);
        const live = await late.evaluate(() => window.__repforgeWorkoutDraft.state());
        return { local: pick(stored.local), idb: pick(stored.idb), live: pick(live) };
      };
      /** Without this the second change could come after the first save ended, and the scenario would prove nothing. */
      const checkFirstSaveHeld = async (label, pick, first, old) => {
        await late.waitForFunction(() => window.__saveHeld === true);
        const seen = await observe(pick);
        check(
          seen.local === first && seen.live === old,
          `${label}: the first save is held, written to localStorage and not yet in live state`,
          seen
        );
      };
      const checkFirstSaveRefused = async (label) => {
        const first = await late.evaluate(() => window.__writeResults[0]);
        check(first?.localOk === false && first?.idbOk === false, `${label}: the first save was refused`, first);
      };
      const scenario = async (label, run) => {
        try {
          await startFromKnownState();
          await run();
        } catch (error) {
          check(false, `${label}: the scenario ran to its end`, String(error?.message || error));
        } finally {
          // A save left held would block the next scenario's drain.
          await late.evaluate(() => window.__releaseHeldSave?.());
        }
      };

      const restOf = (snapshot) => snapshot?.settings?.restSec;
      const awakeOf = (snapshot) => snapshot?.settings?.keepAwake;
      const nameOf = (snapshot) => snapshot?.programMeta?.name;

      const openPanel = async (row, panel, page = late) => {
        await page.click(row);
        await page.waitForFunction((selector) => {
          const el = document.querySelector(selector);
          return el.classList.contains("is-open") && el.style.height === "" && el.style.overflow === "";
        }, panel);
      };
      const openRestField = async (page = late) => {
        await page.click("#openSettings");
        await openPanel("#restSecRow", "#restSecPanel", page);
      };
      const enter = async (selector, value, page = late) => {
        await page.locator(selector).fill(value);
        await page.locator(selector).blur();
      };
      const openProgram = () => late.click('nav button[data-view="program"]');

      await scenario("rest 30 → 15 → 30", async () => {
        await openRestField();
        await holdNextSave();
        await enter("#restSec", "15");
        await checkFirstSaveHeld("rest 30 → 15 → 30", restOf, 15, 30);
        await enter("#restSec", "30");
        await releaseAndDrain();
        const seen = { ...(await observe(restOf)), field: await late.locator("#restSec").inputValue() };
        check(
          seen.local === 30 && seen.idb === 30 && seen.live === 30 && seen.field === "30",
          "a rest default changed and changed back keeps the last value",
          seen
        );
      });

      await scenario("switch off → on", async () => {
        await late.click("#openSettings");
        await holdNextSave();
        await late.click("#keepAwakeToggle");
        await checkFirstSaveHeld("switch off → on", awakeOf, false, true);
        await late.click("#keepAwakeToggle");
        await releaseAndDrain();
        const seen = {
          ...(await observe(awakeOf)),
          field: await late.locator("#keepAwake").isChecked(),
          pressed: await late.locator("#keepAwakeToggle").getAttribute("aria-pressed"),
        };
        check(
          seen.local === true && seen.idb === true && seen.live === true && seen.field === true && seen.pressed === "true",
          "a switch tapped twice ends where it started",
          seen
        );
      });

      await scenario("name Alpha → Beta → Alpha", async () => {
        await openProgram();
        await holdNextSave();
        await enter("#programName", "Beta");
        await checkFirstSaveHeld("name Alpha → Beta → Alpha", nameOf, "Beta", "Alpha");
        await enter("#programName", "Alpha");
        await releaseAndDrain();
        const seen = { ...(await observe(nameOf)), field: await late.locator("#programName").inputValue() };
        check(
          seen.local === "Alpha" && seen.idb === "Alpha" && seen.live === "Alpha" && seen.field === "Alpha",
          "a program name changed and changed back keeps the last value",
          seen
        );
      });

      await scenario("name Alpha → Beta → Gamma", async () => {
        await openProgram();
        await holdNextSave();
        await enter("#programName", "Beta");
        await checkFirstSaveHeld("name Alpha → Beta → Gamma", nameOf, "Beta", "Alpha");
        await enter("#programName", "Gamma");
        await releaseAndDrain();
        const beforeNextSave = await observe(nameOf);
        await late.click('nav button[data-view="log"]');
        await late.click("#openSettings");
        await late.click("#restAutoStartToggle");
        await flushStorage(late);
        const unrelated = await observe((snapshot) => snapshot?.settings?.restAutoStart);
        const seen = await observe(nameOf);
        check(
          unrelated.local === false && unrelated.idb === false &&
            seen.local === "Gamma" && seen.idb === "Gamma" && seen.live === "Gamma",
          "a later unrelated save keeps the last program name",
          { beforeNextSave, afterNextSave: seen, unrelatedSave: unrelated }
        );
      });

      await scenario("rest 30 → 15 → 30, then reload", async () => {
        await openRestField();
        await holdNextSave();
        await enter("#restSec", "15");
        await checkFirstSaveHeld("rest 30 → 15 → 30, then reload", restOf, 15, 30);
        await enter("#restSec", "30");
        await late.reload({ waitUntil: "domcontentloaded" });
        await waitForApp(late);
        await flushStorage(late);
        const seen = await observe(restOf);
        check(
          seen.local === 30 && seen.idb === 30,
          "the last rest default survives a reload that comes before the first save ends",
          seen
        );
      });

      const programNames = async () => ({
        ...(await observe(nameOf)),
        field: await late.locator("#programName").inputValue(),
      });
      const allNamed = (seen, name) => [seen.local, seen.idb, seen.live, seen.field].every((value) => value === name);
      /** `local` still reads "Alpha" while the refused save is held: its localStorage write failed. */
      const renameOverRefusedSave = async (label, names) => {
        await openProgram();
        await holdAndRefuseNextSave();
        await enter("#programName", names[0]);
        await late.waitForFunction(() => window.__saveHeld === true);
        const held = await observe(nameOf);
        check(
          held.local === "Alpha" && held.live === "Alpha",
          `${label}: the first save is held, not in localStorage and not in live state`,
          held
        );
        for (const name of names.slice(1)) await enter("#programName", name);
        await releaseAndDrain();
        await checkFirstSaveRefused(label);
      };

      await scenario("refused name Alpha → Beta → Gamma", async () => {
        await renameOverRefusedSave("refused name Alpha → Beta → Gamma", ["Beta", "Gamma"]);
        const beforeNextSave = await programNames();
        await late.click('nav button[data-view="log"]');
        await late.click("#openSettings");
        await late.click("#restAutoStartToggle");
        await flushStorage(late);
        const unrelated = await observe((snapshot) => snapshot?.settings?.restAutoStart);
        const seen = await programNames();
        check(
          unrelated.local === false && unrelated.idb === false &&
            allNamed(beforeNextSave, "Gamma") && allNamed(seen, "Gamma"),
          "a name entered while a refused save was open is kept",
          { beforeNextSave, afterNextSave: seen, unrelatedSave: unrelated }
        );
      });

      await scenario("refused name Alpha → Beta, then Beta again", async () => {
        await renameOverRefusedSave("refused name Alpha → Beta, then Beta again", ["Beta"]);
        const refused = await programNames();
        await enter("#programName", "Beta");
        await flushStorage(late);
        const seen = await programNames();
        check(
          allNamed(refused, "Alpha") && allNamed(seen, "Beta"),
          "a refused name leaves the field, and is stored when it is entered again",
          { refused, seen }
        );
      });

      await scenario("switch off, repaint, another switch", async () => {
        await late.click("#openSettings");
        await holdNextSave();
        await late.click("#keepAwakeToggle");
        await checkFirstSaveHeld("switch off, repaint, another switch", awakeOf, false, true);
        // The analytics switch repaints Settings at once, from a state that does not hold the first change yet.
        await late.click("#telemetryToggle");
        await late.click("#restChimeToggle");
        await releaseAndDrain();
        const awake = await observe(awakeOf);
        const chime = await observe((snapshot) => snapshot?.settings?.restChime);
        const fields = {
          awake: await late.locator("#keepAwake").isChecked(),
          chime: await late.locator("#restChime").isChecked(),
        };
        check(
          [awake.local, awake.idb, awake.live, fields.awake].every((value) => value === false) &&
            [chime.local, chime.idb, chime.live, fields.chime].every((value) => value === false),
          "a save made after a repaint does not bring back the old switch",
          { awake, chime, fields }
        );
      });

      /** The saves asked for and not ended, as their journals hold them. */
      const openJournals = async (pick) => {
        const journals = await late.evaluate(
          (prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)).map((key) => JSON.parse(localStorage.getItem(key))),
          PENDING_PREFIX
        );
        return journals.map(pick);
      };
      const startSetup = (raw = null) =>
        late.evaluate(
          ({ definition, setupDraft }) => {
            if (setupDraft !== null) localStorage.setItem("repforge_program_setup_draft_v1", setupDraft);
            void window.__repforgeFinalizeProgramSetup({
              programDefinition: definition,
              name: "From setup",
              answers: {},
              destination: "log",
              origin: "settings",
              draftConfirmed: true,
              telemetryRoute: "custom",
              expectedSetupDraftRaw: setupDraft ?? undefined,
            });
          },
          { definition: seedProgramMeta().programDefinition, setupDraft: raw }
        );

      await scenario("a setting changed while a setup is being stored", async () => {
        const label = "a setting changed while a setup is being stored";
        await openRestField();
        await holdNextSave();
        await startSetup(JSON.stringify({ draftId: "late-setup-draft" }));
        await late.waitForFunction(() => window.__saveHeld === true);
        await enter("#restSec", "15");
        const journals = await openJournals(({ base, proposal }) => ({
          rest: proposal.settings.restSec,
          inBase: base._storageSetupActivation?.programId ?? null,
          inProposal: proposal._storageSetupActivation?.programId ?? null,
        }));
        const setup = journals.find(({ rest }) => rest === 30);
        const setting = journals.find(({ rest }) => rest === 15);
        check(
          journals.length === 2 && !!setup?.inProposal && !!setting && setting.inBase === null && setting.inProposal === null,
          `${label}: only the setup's own journal carries the setup receipt`,
          journals
        );
        await releaseAndDrain();
        // The app removes its draft once the setup is stored.
        await late.evaluate(() => localStorage.removeItem("repforge_program_setup_draft_v1"));
        const both = await readBoth(late);
        const seen = [both.local, both.idb].map((snapshot) => ({
          rest: restOf(snapshot),
          name: nameOf(snapshot),
          receiptIsThePrograms: snapshot?._storageSetupActivation?.programId === snapshot?.programMeta?.id,
        }));
        check(
          seen.every(({ rest, name, receiptIsThePrograms }) => rest === 15 && name === "From setup" && receiptIsThePrograms),
          `${label}: both are stored, with the setup's receipt`,
          seen
        );
      });

      const chimeOf = (snapshot) => snapshot?.settings?.restChime;
      const pickLanguage = async (value) => {
        await late.click("#langRow");
        await late.click(`#nativeContextMenu [data-menu-value="${value}"]`);
        await late.waitForFunction(
          (lang) => !document.querySelector("#nativeContextMenu") && document.querySelector("#lang").value === lang, value
        );
      };

      const langOf = (snapshot) => snapshot?.settings?.lang;
      const languages = async () => ({
        ...(await observe(langOf)),
        field: await late.locator("#lang").inputValue(),
        // The page says "pt-BR" where the setting says "pt".
        drawn: await late.evaluate(() => document.documentElement.lang.slice(0, 2)),
      });

      await scenario("language en → pt → en", async () => {
        await late.click("#openSettings");
        await holdNextSave();
        await pickLanguage("pt");
        await checkFirstSaveHeld("language en → pt → en", langOf, "pt", "en");
        await pickLanguage("en");
        await releaseAndDrain();
        const seen = await languages();
        check(Object.values(seen).every((lang) => lang === "en"), "a language changed and changed back keeps the last one", seen);
      });

      await scenario("start date changed and changed back", async () => {
        const startedOf = (snapshot) => snapshot?.programMeta?.started;
        // Filling a date field also sends its change event.
        const enterDate = (value) => late.locator("#programStarted").fill(value);
        await openProgram();
        await holdNextSave();
        await enterDate("2026-08-15");
        await checkFirstSaveHeld("start date changed and changed back", startedOf, "2026-08-15", "2026-08-01");
        await enterDate("2026-08-01");
        await releaseAndDrain();
        const seen = { ...(await observe(startedOf)), field: await late.locator("#programStarted").inputValue() };
        check(Object.values(seen).every((date) => date === "2026-08-01"), "a start date changed and changed back keeps the last one", seen);
      });

      await scenario("smallest jump in lb changed and changed back", async () => {
        const jumpOf = (snapshot) => snapshot?.settings?.minJump;
        await late.click("#openSettings");
        await late.click('#unitSegments [data-value="lb"]');
        await flushStorage(late);
        await late.waitForFunction(() => document.querySelector("#minJumpUnit").textContent === "lb");
        await openPanel("#progressionRow", "#progressionDetails");
        await openPanel("#minJumpRow", "#minJumpPanel");
        const before = await observe(jumpOf);
        const shown = await late.locator("#minJump").inputValue();
        await holdNextSave();
        await enter("#minJump", "10");
        await late.waitForFunction(() => window.__saveHeld === true);
        const first = await observe(jumpOf);
        await enter("#minJump", shown);
        await releaseAndDrain();
        const after = { ...(await observe(jumpOf)), field: await late.locator("#minJump").inputValue() };
        // Typed back in lb, the value is stored again from what the field shows, so it may move by a rounding.
        check(
          first.local > 4 && first.live === before.live &&
            [after.local, after.idb, after.live].every((kg) => Math.abs(kg - before.live) < 0.15) && after.field === shown,
          "a smallest jump typed in lb and typed back keeps the last value",
          { before, shown, first, after }
        );
      });

      await scenario("a notification type off → on", async () => {
        const timerOf = (snapshot) => snapshot?.settings?.notify?.timer;
        // The switch is greyed out until the browser allows notifications, which this run does not depend on.
        const flip = () =>
          late.evaluate(() => {
            const box = document.querySelector("#notifyTimer");
            box.checked = !box.checked;
            box.dispatchEvent(new Event("change", { bubbles: true }));
          });
        await late.click("#openSettings");
        await holdNextSave();
        await flip();
        await checkFirstSaveHeld("a notification type off → on", timerOf, false, true);
        await flip();
        await releaseAndDrain();
        const seen = { ...(await observe(timerOf)), field: await late.locator("#notifyTimer").isChecked() };
        check(Object.values(seen).every((on) => on === true), "a notification type turned off and on again stays on", seen);
      });

      // From here on: what already held before, and must not break.
      const restoreBackup = () => {
        const backup = seededState();
        backup.programMeta.name = "Backup";
        backup.settings.restSec = 45;
        return late.evaluate((incoming) => {
          window.__restore = window.__repforgeStorage.replaceImport(incoming, window.RepForgeDurableState.storageIO);
        }, backup);
      };
      const restoreResult = () => late.evaluate(() => window.__restore.then(({ localOk, idbOk }) => !!(localOk && idbOk)));

      await scenario("a switch while a backup is being restored", async () => {
        await late.click("#openSettings");
        await holdNextSave();
        await restoreBackup();
        await checkFirstSaveHeld("a switch while a backup is being restored", nameOf, "Backup", "Alpha");
        await late.click("#restChimeToggle");
        await releaseAndDrain();
        const restored = await restoreResult();
        const seen = { name: await observe(nameOf), rest: await observe(restOf), chime: await observe(chimeOf) };
        check(
          restored && Object.values(seen.name).every((value) => value === "Backup") &&
            Object.values(seen.rest).every((value) => value === 45) && Object.values(seen.chime).every((value) => value === false),
          "the backup and the switch are both kept",
          { restored, seen }
        );
      });

      await scenario("a backup restored while a name is being stored", async () => {
        const label = "a backup restored while a name is being stored";
        await openProgram();
        await holdNextSave();
        await enter("#programName", "Beta");
        await checkFirstSaveHeld(label, nameOf, "Beta", "Alpha");
        await restoreBackup();
        await releaseAndDrain();
        const restored = await restoreResult();
        const seen = { name: await observe(nameOf), rest: await observe(restOf) };
        check(
          !restored && Object.values(seen.name).every((value) => value === "Beta") &&
            Object.values(seen.rest).every((value) => value === 30),
          `${label}: the backup is refused, because the program changed under it`,
          { restored, seen }
        );
      });

      await scenario("a refused language, then a switch while it is open", async () => {
        const label = "a refused language, then a switch while it is open";
        await late.click("#openSettings");
        await holdAndRefuseNextSave();
        await pickLanguage("pt");
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.click("#restChimeToggle");
        await releaseAndDrain();
        await checkFirstSaveRefused(label);
        const seen = await languages();
        const chime = await observe(chimeOf);
        check(
          Object.values(seen).every((lang) => lang === "en") && Object.values(chime).every((value) => value === false),
          `${label}: the refused language is nowhere, and the switch is kept`,
          { language: seen, chime }
        );
      });

      await scenario("another tab's rest, then three switches here", async () => {
        const label = "another tab's rest, then three switches here";
        const other = await lateContext.newPage();
        try {
          await other.goto(BASE, { waitUntil: "domcontentloaded" });
          await waitForApp(other);
          await openRestField(other);
          await enter("#restSec", "60", other);
          await flushStorage(other);
        } finally {
          await other.close();
        }
        const before = await observe(restOf);
        check(before.local === 60 && before.live === 30, `${label}: this tab has not seen the other tab's value`, before);
        await late.click("#openSettings");
        await holdNextSave();
        await late.click("#restChimeToggle");
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.click("#keepAwakeToggle");
        await letNextSaveIn();
        await late.click("#telemetryToggle");
        const repainted = await late.locator("#restSec").inputValue();
        await late.click("#restAutoStartToggle");
        await releaseAndDrain();
        const rest = { ...(await observe(restOf)), field: +(await late.locator("#restSec").inputValue()) };
        const switches = await observe(({ settings }) => [settings.restChime, settings.keepAwake, settings.restAutoStart]);
        check(
          repainted === "60" && Object.values(rest).every((value) => value === 60) &&
            Object.values(switches).flat().every((value) => value === false),
          `${label}: the other tab's rest stays, and all three switches are kept`,
          { repainted, rest, switches }
        );
      });

      await scenario("rest set here, then in another tab", async () => {
        const label = "rest set here, then in another tab";
        const other = await lateContext.newPage();
        try {
          await other.goto(BASE, { waitUntil: "domcontentloaded" });
          await waitForApp(other);
          await openRestField(other);
          await openRestField();
          await holdNextSave();
          await enter("#restSec", "15");
          await checkFirstSaveHeld(label, restOf, 15, 30);
          await late.click("#restChimeToggle");
          await letNextSaveIn();
          await enter("#restSec", "60", other);
          await waitForAsyncCondition(late, async (lock) =>
            (await navigator.locks.query()).pending.some(({ name }) => name === lock), STORAGE_LOCK);
          await late.click("#keepAwakeToggle");
          // The other tab's save comes before the one held now.
          await letNextSaveIn();
          await late.click("#restAutoStartToggle");
          await letNextSaveIn();
          const learned = await observe(restOf);
          await late.click("#telemetryToggle");
          const repainted = await late.locator("#restSec").inputValue();
          await late.click("#restChimeToggle");
          await releaseAndDrain();
          const rest = { ...(await observe(restOf)), field: +(await late.locator("#restSec").inputValue()) };
          check(
            learned.live === 60 && repainted === "60" && Object.values(rest).every((value) => value === 60),
            `${label}: the other tab's later value is shown and stays`,
            { learned, repainted, rest }
          );
        } finally {
          await other.close();
        }
      });

      await scenario("a stored state without settings, and its upgrade refused", async () => {
        const label = "a stored state without settings, and its upgrade refused";
        const known = seededState();
        known._storageRevision = 71;
        delete known.settings;
        await putBoth(late, known);
        await late.evaluate(() => sessionStorage.setItem("refuse-saves", "1"));
        await late.reload({ waitUntil: "domcontentloaded" });
        await waitForApp(late);
        await late.evaluate(() => window.__acceptSaves());
        const before = await observe((snapshot) => snapshot?.settings?.unit ?? null);
        await openRestField();
        await enter("#restSec", "45");
        await flushStorage(late);
        const rest = await observe(restOf);
        check(
          before.local === null && before.idb === null && before.live === "kg" && Object.values(rest).every((value) => value === 45),
          `${label}: a setting changed later is stored`,
          { before, rest }
        );
      });

      await scenario("a name redrawn while it is stored, then the app is left from its field", async () => {
        const label = "a name redrawn while it is stored, then the app is left from its field";
        await openProgram();
        await holdNextSave();
        await enter("#programName", "Beta");
        await checkFirstSaveHeld(label, nameOf, "Beta", "Alpha");
        await late.click('nav button[data-view="log"]');
        await openProgram();
        const redrawn = await late.locator("#programName").inputValue();
        await releaseAndDrain();
        await late.locator("#programName").focus();
        await late.evaluate(() => {
          Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
          document.dispatchEvent(new Event("visibilitychange"));
          delete document.visibilityState;
        });
        await flushStorage(late);
        const name = await observe(nameOf);
        check(
          redrawn === "Alpha" && Object.values(name).every((value) => value === "Beta"),
          `${label}: the new name stays`,
          { redrawn, name }
        );
      });

      await scenario("three saves, the middle one refused", async () => {
        const label = "three saves, the middle one refused";
        await openRestField();
        await holdNextSave();
        await enter("#restSec", "15");
        await checkFirstSaveHeld(label, restOf, 15, 30);
        await late.evaluate(() => {
          const durable = window.RepForgeDurableState;
          const io = durable.storageIO;
          const { writeLocal, writeIdb } = io;
          window.__writeResults = [];
          durable.addStorageHealthListener((result) => window.__writeResults.push(!!(result.localOk || result.idbOk)));
          io.writeLocal = async () => {
            io.writeLocal = writeLocal;
            return false;
          };
          io.writeIdb = async () => {
            io.writeIdb = writeIdb;
            throw new Error("refused by the test");
          };
        });
        await enter("#restSec", "45");
        await late.click("#restChimeToggle");
        await releaseAndDrain();
        const results = await late.evaluate(() => window.__writeResults);
        const rest = { ...(await observe(restOf)), field: +(await late.locator("#restSec").inputValue()) };
        const chime = await observe(chimeOf);
        check(JSON.stringify(results) === "[true,false,true]", `${label}: only the middle one was refused`, results);
        check(
          Object.values(rest).every((value) => value === 15) && Object.values(chime).every((value) => value === false),
          `${label}: storage, memory and the field have the first value, and the third change is kept`,
          { rest, chime }
        );
      });

      await scenario("a rest refused under a switch, then another switch", async () => {
        const label = "a rest refused under a switch, then another switch";
        await openRestField();
        await holdAndRefuseNextSave();
        await enter("#restSec", "15");
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.click("#restChimeToggle");
        await letNextSaveIn();
        await checkFirstSaveRefused(label);
        await late.click("#keepAwakeToggle");
        await releaseAndDrain();
        const rest = { ...(await observe(restOf)), field: +(await late.locator("#restSec").inputValue()) };
        const switches = [await observe(chimeOf), await observe(awakeOf)];
        check(
          Object.values(rest).every((value) => value === 30) &&
            switches.every((seen) => Object.values(seen).every((value) => value === false)),
          `${label}: the refused rest is nowhere, and both switches are kept`,
          { rest, switches }
        );
      });

      await scenario("a unit refused under a switch", async () => {
        const label = "a unit refused under a switch";
        await late.click("#openSettings");
        await holdAndRefuseNextSave();
        await late.click('#unitSegments [data-value="lb"]');
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.click("#restChimeToggle");
        await releaseAndDrain();
        await checkFirstSaveRefused(label);
        const unit = { ...(await observe((snapshot) => snapshot?.settings?.unit)), field: await late.locator("#unit").inputValue() };
        const chime = await observe(chimeOf);
        check(
          Object.values(unit).every((value) => value === "kg") && Object.values(chime).every((value) => value === false),
          `${label}: the refused unit is nowhere, and the switch is kept`,
          { unit, chime }
        );
      });

      await scenario("a number typed, then Save settings", async () => {
        const label = "a number typed, then Save settings";
        await late.click("#openSettings");
        await openPanel("#progressionRow", "#progressionDetails");
        const hardOf = (snapshot) => snapshot?.settings?.hardRir;
        const before = await observe(hardOf);
        await holdAndRefuseNextSave();
        await late.locator("#hardRir").fill("3");
        await late.click("#saveSettings");
        await late.waitForFunction(() => window.__saveHeld === true);
        await releaseAndDrain();
        await checkFirstSaveRefused(label);
        const seen = { ...(await observe(hardOf)), field: +(await late.locator("#hardRir").inputValue()) };
        check(
          before.local !== 3 && Object.values(seen).every((value) => value === 3),
          `${label}: the button saves the number, though the save before it was refused`,
          { before, seen }
        );
      });

      const unitOf = (snapshot) => snapshot?.settings?.unit;
      const pickUnit = (unit) => late.click(`#unitSegments [data-value="${unit}"]`);
      /** A finger lands on a control whether the control takes the tap or not. */
      const tap = (selector) => late.locator(selector).click({ force: true });
      const LOCKABLE = ['#unitSegments [data-value="kg"]', '#unitSegments [data-value="lb"]', "#rirModeRow", "#saveSettings"];
      const unitControls = () => late.evaluate((selectors) => ({
        field: document.querySelector("#unit").value,
        drawn: document.querySelector('#unitSegments [aria-checked="true"]').dataset.value,
        usable: selectors.filter((selector) => !document.querySelector(selector).disabled).length,
      }), LOCKABLE);
      const openUnitControls = async () => {
        await late.click("#openSettings");
        await openPanel("#progressionRow", "#progressionDetails");
      };
      const holdUnitChange = async (unit) => {
        await holdNextSave();
        await pickUnit(unit);
        await late.waitForFunction(() => window.__saveHeld === true);
      };
      const everywhere = (seen, value) => Object.values(seen).every((one) => one === value);

      for (const pressSave of [false, true]) {
        const label = pressSave ? "unit kg → lb → kg, then Save settings" : "unit kg → lb → kg";
        await scenario(label, async () => {
          await openUnitControls();
          await holdUnitChange("lb");
          await tap('#unitSegments [data-value="kg"]');
          if (pressSave) await tap("#saveSettings");
          const during = await unitControls();
          await releaseAndDrain();
          const after = await unitControls();
          const unit = { ...(await observe(unitOf)), field: after.field, drawn: after.drawn };
          check(during.usable === 0, `${label}: unit, effort and Save hold still while the unit is being saved`, during);
          check(
            everywhere(unit, during.field) && during.drawn === during.field,
            `${label}: what the control showed last is stored`,
            { during, unit }
          );
          await pickUnit("kg");
          await flushStorage(late);
          const back = { ...(await observe(unitOf)), field: (await unitControls()).field };
          check(after.usable === LOCKABLE.length && everywhere(back, "kg"), `${label}: after it, kg can be picked again`, { after, back });
        });
      }

      await scenario("unit dragged to lb and back", async () => {
        const label = "unit dragged to lb and back";
        const moveTo = async (unit) => {
          const box = await late.locator(`#unitSegments [data-value="${unit}"]`).boundingBox();
          await late.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
        };
        await late.click("#openSettings");
        await late.locator("#unitSegments").scrollIntoViewIfNeeded();
        await holdNextSave();
        await moveTo("kg");
        await late.mouse.down();
        await moveTo("lb");
        await late.waitForFunction(() => window.__saveHeld === true);
        await moveTo("kg");
        await late.mouse.up();
        const during = await unitControls();
        await releaseAndDrain();
        const after = await unitControls();
        const unit = { ...(await observe(unitOf)), field: after.field, drawn: after.drawn };
        check(
          everywhere(unit, during.field) && during.drawn === during.field && after.usable === LOCKABLE.length,
          `${label}: what the control showed last is stored`,
          { during, after, unit }
        );
      });

      await scenario("unit changed with the arrow keys", async () => {
        const label = "unit changed with the arrow keys";
        await late.click("#openSettings");
        await late.locator('#unitSegments [data-value="kg"]').focus();
        await holdNextSave();
        await late.keyboard.press("ArrowRight");
        await late.waitForFunction(() => window.__saveHeld === true);
        await releaseAndDrain();
        const focused = await late.evaluate(() => document.activeElement?.dataset?.value ?? document.activeElement?.tagName);
        check(everywhere(await observe(unitOf), "lb") && focused === "lb", `${label}: the control still has focus after the save`, { focused });
      });

      await scenario("a bodyweight filled in, then a unit change and Save settings", async () => {
        const label = "a bodyweight filled in, then a unit change and Save settings";
        await openUnitControls();
        await late.evaluate(() => { document.querySelector("#sessionBodyweight").value = "80"; });
        await holdUnitChange("lb");
        await tap("#saveSettings");
        await releaseAndDrain();
        const shown = await late.evaluate(() => Number(document.querySelector("#sessionBodyweight").value));
        check(Math.abs(shown - 176.37) < 0.01, `${label}: the bodyweight is converted once`, { shown });
      });

      for (const [from, to] of [["kg", "lb"], ["lb", "kg"]]) {
        const label = `unit ${from} → ${to} while a rest is typed`;
        await scenario(label, async () => {
          const jumpOf = (snapshot) => snapshot?.settings?.minJump;
          await openRestField();
          if (from === "lb") {
            await pickUnit("lb");
            await flushStorage(late);
            await late.waitForFunction(() => document.querySelector("#minJumpUnit").textContent === "lb");
          }
          const before = await observe(jumpOf);
          await holdUnitChange(to);
          await late.locator("#restSec").fill("9");
          await releaseAndDrain();
          await late.locator("#restSec").pressSequentially("0");
          await late.locator("#restSec").blur();
          await flushStorage(late);
          const jump = await observe(jumpOf);
          const rest = await observe(restOf);
          const unit = await observe(unitOf);
          check(
            before.live === 2.5 && everywhere(jump, 2.5) && everywhere(rest, 90) && everywhere(unit, to),
            `${label}: the smallest jump keeps its weight`,
            { before, jump, rest, unit }
          );
        });
      }

      await scenario("a unit change, a repaint, then a rest typed", async () => {
        const label = "a unit change, a repaint, then a rest typed";
        await openRestField();
        await holdUnitChange("lb");
        await late.click("#telemetryToggle");
        const repainted = await unitControls();
        await late.locator("#restSec").fill("9");
        await releaseAndDrain();
        const after = await unitControls();
        await late.locator("#restSec").pressSequentially("0");
        await late.locator("#restSec").blur();
        await flushStorage(late);
        const unit = { ...(await observe(unitOf)), field: (await unitControls()).field };
        check(
          repainted.field === "lb" && repainted.usable === 0 && after.usable === LOCKABLE.length && everywhere(unit, "lb"),
          `${label}: the unit is kept, and its control can be used again`,
          { repainted, after, unit }
        );
      });

      for (const stay of [false, true]) {
        const label = `Settings closed during a unit save, ${stay ? "opened again before it ends" : "opened again later"}`;
        await scenario(label, async () => {
          await late.click("#openSettings");
          await holdUnitChange("lb");
          await late.click("#settingsBack");
          let during = null;
          if (stay) {
            await late.click("#openSettings");
            during = await unitControls();
          }
          await releaseAndDrain();
          if (!stay) await late.click("#openSettings");
          const after = await unitControls();
          const unit = { ...(await observe(unitOf)), field: after.field, drawn: after.drawn };
          check(
            (!during || (during.usable === 0 && during.field === "lb")) && after.usable === LOCKABLE.length && everywhere(unit, "lb"),
            `${label}: the unit is kept, and its control can be used again`,
            { during, after, unit }
          );
        });
      }

      for (const typing of [false, true]) {
        const label = typing ? "a unit refused while a rest is typed" : "a unit refused";
        await scenario(label, async () => {
          await openRestField();
          await holdAndRefuseNextSave();
          await pickUnit("lb");
          await late.waitForFunction(() => window.__saveHeld === true);
          if (typing) await late.locator("#restSec").fill("9");
          await releaseAndDrain();
          await checkFirstSaveRefused(label);
          const after = await unitControls();
          check(
            after.field === "kg" && after.drawn === "kg" && after.usable === LOCKABLE.length,
            `${label}: the control is back on the stored unit and can be used again`,
            after
          );
          await pickUnit("lb");
          await flushStorage(late);
          const unit = await observe(unitOf);
          check(everywhere(unit, "lb"), `${label}: picked again, it is stored`, unit);
        });
      }

      await scenario("a unit save that throws", async () => {
        const label = "a unit save that throws";
        await late.click("#openSettings");
        await late.evaluate(() => {
          navigator.locks.request = () => {
            delete navigator.locks.request;
            window.__lockThrew = true;
            return Promise.reject(new Error("no lock, by the test"));
          };
        });
        await pickUnit("lb");
        await late.waitForFunction(() => window.__lockThrew === true && !document.querySelector("#saveSettings").disabled);
        const after = await unitControls();
        check(
          after.field === "kg" && after.drawn === "kg" && after.usable === LOCKABLE.length,
          `${label}: the control is back on the stored unit and can be used again`,
          after
        );
      });

      await scenario("the effort changed while its save is open", async () => {
        const label = "the effort changed while its save is open";
        const modeOf = (snapshot) => snapshot?.settings?.rirMode;
        const effort = () => late.evaluate(() => document.querySelector('input[name="rirMode"]:checked').value);
        await openUnitControls();
        await holdNextSave();
        await late.click("#rirModeRow");
        await late.click('#nativeContextMenu [data-menu-value="effort"]');
        await late.waitForSelector("#nativeContextMenu", { state: "detached" });
        await late.waitForFunction(() => window.__saveHeld === true);
        await tap("#rirModeRow");
        const during = { ...(await unitControls()), effort: await effort(), menus: await late.locator("#nativeContextMenu").count() };
        if (during.menus) await late.keyboard.press("Escape");
        await releaseAndDrain();
        const after = { ...(await unitControls()), effort: await effort() };
        check(
          during.menus === 0 && during.usable === 0 && during.effort === "effort" &&
            after.usable === LOCKABLE.length && after.effort === "effort" && everywhere(await observe(modeOf), "effort"),
          `${label}: no second menu opens, and the choice is kept`,
          { during, after }
        );
      });

      await scenario("a rest refused while a unit change is open", async () => {
        const label = "a rest refused while a unit change is open";
        await openRestField();
        await holdAndRefuseNextSave();
        await enter("#restSec", "15");
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.click('#unitSegments [data-value="lb"]');
        await letNextSaveIn();
        await checkFirstSaveRefused(label);
        await late.click("#restChimeToggle");
        await releaseAndDrain();
        await late.click("#keepAwakeToggle");
        await flushStorage(late);
        const unit = { ...(await observe((snapshot) => snapshot?.settings?.unit)), field: await late.locator("#unit").inputValue() };
        const rest = await observe(restOf);
        check(
          Object.values(unit).every((value) => value === "lb") && Object.values(rest).every((value) => value === 30),
          `${label}: the unit is kept, and the refused rest is nowhere`,
          { unit, rest }
        );
      });

      await scenario("a switch refused while a rest is typed", async () => {
        const label = "a switch refused while a rest is typed";
        await openRestField();
        await holdAndRefuseNextSave();
        await late.click("#restChimeToggle");
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.locator("#restSec").fill("9");
        await releaseAndDrain();
        await checkFirstSaveRefused(label);
        await late.locator("#restSec").pressSequentially("0");
        await late.locator("#restSec").blur();
        await flushStorage(late);
        const rest = await observe(restOf);
        const chime = await observe(chimeOf);
        check(
          Object.values(rest).every((value) => value === 90) && Object.values(chime).every((value) => value === true),
          `${label}: the field keeps what was typed, and the refused switch is nowhere`,
          { rest, chime }
        );
      });

      await scenario("notifications on → off → on", async () => {
        const enabledOf = (snapshot) => snapshot?.settings?.notify?.enabled;
        const twoTaps = async (first) => {
          await holdNextSave();
          await late.click("#notifyToggle");
          await checkFirstSaveHeld(`notifications ${first ? "off → on → off" : "on → off → on"}`, enabledOf, first, !first);
          const shown = (await late.getAttribute("#notifyToggle", "aria-pressed")) === "true";
          check(shown === first, `the notifications switch shows ${first ? "on" : "off"} while that save is open`, { shown });
          await late.click("#notifyToggle");
          await releaseAndDrain();
          await late.waitForFunction(() => document.querySelector("#notifyToggle").getAttribute("aria-busy") === "false");
          await flushStorage(late);
          return { ...(await observe(enabledOf)), shown: (await late.getAttribute("#notifyToggle", "aria-pressed")) === "true" };
        };
        await late.evaluate(() => {
          window.__repforgeNotifyAdapter = { permission: () => "granted", request: async () => "granted" };
        });
        await late.click("#openSettings");
        const off = await twoTaps(true);
        await late.click("#notifyToggle");
        await waitForAsyncCondition(late, () => window.__repforgeStorage.flush()
          .then(() => window.__repforgeWorkoutDraft.state().settings.notify.enabled === true));
        const on = await twoTaps(false);
        check(
          Object.values(off).every((value) => value === false) && Object.values(on).every((value) => value === true),
          "the notifications switch ends where the second tap put it",
          { off, on }
        );
      });

      await scenario("name Beta refused, then Gamma, then Beta", async () => {
        const label = "name Beta refused, then Gamma, then Beta";
        await renameOverRefusedSave(label, ["Beta", "Gamma", "Beta"]);
        const seen = await programNames();
        check(allNamed(seen, "Beta"), `${label}: the field shows the stored name`, seen);
      });

      await scenario("a first save refused, the page gone before the second is written", async () => {
        const label = "a first save refused, the page gone before the second is written";
        await openRestField();
        await holdAndRefuseNextSave();
        await enter("#restSec", "15");
        await late.waitForFunction(() => window.__saveHeld === true);
        await enter("#restSec", "30");
        await late.click("#restChimeToggle");
        await late.evaluate(() => {
          const io = window.RepForgeDurableState.storageIO;
          const releaseFirst = window.__releaseHeldSave;
          window.__saveHeld = false;
          io.writeLocal = async () => {
            window.__saveHeld = true;
            return new Promise(() => {});
          };
          releaseFirst();
        });
        await late.waitForFunction(() => window.__saveHeld === true);
        await checkFirstSaveRefused(label);
        const waiting = await openJournals(({ proposal }) => [proposal.settings.restSec, proposal.settings.restChime]);
        check(waiting.length === 2 && waiting.every(([rest]) => rest === 30), `${label}: the two later saves are waiting`, waiting);
        await late.reload({ waitUntil: "domcontentloaded" });
        await waitForApp(late);
        await flushStorage(late);
        const seen = { rest: await observe(restOf), chime: await observe(chimeOf) };
        check(
          Object.values(seen.rest).every((value) => value === 30) && Object.values(seen.chime).every((value) => value === false),
          `${label}: the next start stores both, and not the refused value`,
          seen
        );
      });

      /** The first save (rest 15) loses its journal, every stored state is deleted, and the second save is all that waits. */
      const startFromOneWaitingSave = (label, saveAgain, expected) => scenario(label, async () => {
        await openRestField();
        await holdNextSave();
        await enter("#restSec", "15");
        await checkFirstSaveHeld(label, restOf, 15, 30);
        await saveAgain();
        const waiting = await openJournals(({ proposal }) => [proposal.settings.restSec, proposal.programMeta.name]);
        check(waiting.length === 2, `${label}: both saves are waiting`, waiting);
        await late.evaluate(
          ({ prefix, stateKey }) => {
            for (const key of Object.keys(localStorage)) {
              if (key.startsWith(prefix) && JSON.parse(localStorage.getItem(key)).proposal.settings.restSec === 15) localStorage.removeItem(key);
            }
            localStorage.removeItem(stateKey);
          },
          { prefix: PENDING_PREFIX, stateKey: KEY }
        );
        await late.evaluate(
          ({ db, store, key }) =>
            new Promise((resolve, reject) => {
              const open = indexedDB.open(db, 1);
              open.onerror = () => reject(open.error);
              open.onsuccess = () => {
                const tx = open.result.transaction(store, "readwrite");
                tx.objectStore(store).delete(key);
                tx.oncomplete = () => { open.result.close(); resolve(); };
                tx.onerror = () => reject(tx.error);
              };
            }),
          { db: DB, store: STORE, key: KEY }
        );
        await late.reload({ waitUntil: "domcontentloaded" });
        await waitForApp(late);
        await flushStorage(late);
        const seen = { rest: await observe(restOf), name: await observe(nameOf) };
        check(
          Object.values(seen.rest).every((value) => value === expected.rest) &&
            Object.values(seen.name).every((value) => value === expected.name),
          `${label}: only that save's own change is stored`,
          seen
        );
      });
      await startFromOneWaitingSave("a start with no stored state and one waiting name", () =>
        late.evaluate(() => {
          const proposal = structuredClone(window.__repforgeWorkoutDraft.state());
          proposal.programMeta.name = "Beta";
          void window.__repforgeCommitProposedState(proposal);
        }), { rest: 30, name: "Beta" });
      await startFromOneWaitingSave("a start with no stored state and one waiting rest put back", () =>
        enter("#restSec", "30"), { rest: 30, name: "Alpha" });

      // Last: these leave a workout in progress.
      await scenario("the effort menu used twice in a workout", async () => {
        const label = "the effort menu used twice in a workout";
        const modeOf = (snapshot) => snapshot?.settings?.rirMode;
        const arrow = "#workout .exercise.is-current .focus-shelf [data-effmenu]";
        const pick = async (stage) => {
          await late.click(arrow);
          await late.click(`#nativeContextMenu [data-menu-value="${stage}"]`);
          await late.waitForSelector("#nativeContextMenu", { state: "detached" });
        };
        await late.evaluate(() => window.__repforgeEnterWorkout({}));
        await late.locator('[data-k="race-press_1_load"]').fill("60");
        await late.evaluate(() => window.__repforgeWorkoutDraft.flush());
        await holdNextSave();
        await pick("a");
        await checkFirstSaveHeld(label, modeOf, "effort", "numeric");
        await late.click(arrow);
        const menus = await late.locator("#nativeContextMenu").count();
        check(menus === 0, `${label}: the arrow does nothing while the first choice is being saved`, { menus });
        if (menus) await late.keyboard.press("Escape");
        await late.waitForSelector("#nativeContextMenu", { state: "detached" });
        await late.evaluate(() => window.__releaseHeldSave());
        await waitForAsyncCondition(late, () => window.__repforgeStorage.flush().then(() =>
          window.__repforgeWorkoutDraft.current()?.program.rirMode === "effort"), null, { timeout: 10000 });
        await pick("c");
        const settled = await waitForAsyncCondition(late, (key) => window.__repforgeStorage.flush().then(() =>
          JSON.parse(localStorage.getItem(key)).settings.rirMode === "numeric" &&
          window.__repforgeWorkoutDraft.state().settings.rirMode === "numeric" &&
          window.__repforgeWorkoutDraft.current()?.program.rirMode === "numeric"), KEY, { timeout: 10000 }).then(() => true, () => false);
        const draft = JSON.parse((await readBoth(late)).draft);
        check(
          settled,
          `${label}: the setting and the workout in progress take the second choice`,
          { mode: await observe(modeOf), draft: draft?.program.rirMode }
        );
      });

      await scenario("unit changed in a workout, then Save settings", async () => {
        const label = "unit changed in a workout, then Save settings";
        await late.evaluate(() => window.__repforgeEnterWorkout({}));
        await late.locator('[data-k="race-press_1_load"]').fill("60");
        await late.evaluate(() => window.__repforgeWorkoutDraft.flush());
        await late.evaluate(() => window.__repforgeShowSettings());
        await openPanel("#progressionRow", "#progressionDetails");
        await holdUnitChange("lb");
        await tap("#saveSettings");
        await releaseAndDrain();
        const refused = await late.evaluate(() => document.querySelector("#toast").textContent === window.RepForgeI18n.t("toast.draft_conflict_retry"));
        const draft = JSON.parse((await readBoth(late)).draft);
        const unit = { ...(await observe(unitOf)), field: (await unitControls()).field, draft: draft?.program.unit };
        check(!refused && everywhere(unit, "lb"), `${label}: no second save is refused, and the workout has the new unit`, { refused, unit });
      });

      await scenario("unit changed in a workout, then a repaint and a switch", async () => {
        const label = "unit changed in a workout, then a repaint and a switch";
        await late.evaluate(() => window.__repforgeEnterWorkout({}));
        await late.locator('[data-k="race-press_1_load"]').fill("60");
        await late.locator('[data-k="race-press_1_reps"]').fill("10");
        await chooseRepsLeft(late, "1");
        await flushFieldBearingDraft(late, { load: "60", reps: "10", rir: "1" });
        await late.evaluate(() => window.__repforgeShowSettings());
        await holdNextSave();
        await late.click('#unitSegments [data-value="lb"]');
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.click("#telemetryToggle");
        await late.click("#restChimeToggle");
        await releaseAndDrain();
        const unit = await observe(unitOf);
        const chime = await observe(chimeOf);
        const draft = JSON.parse((await readBoth(late)).draft);
        check(
          Object.values(unit).every((value) => value === "lb") && draft?.program.unit === "lb" &&
            Object.values(chime).every((value) => value === false),
          `${label}: the setting and the workout in progress keep the new unit`,
          { unit, chime, draft: draft?.program.unit }
        );
      });
    } finally {
      await lateContext.close();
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
