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

  console.log("\na second change before the first save ends");
  {
    const lateContext = await browser.newContext();
    const late = await lateContext.newPage();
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

      const openRestField = async () => {
        await late.click("#openSettings");
        await late.click("#restSecRow");
        await late.waitForFunction(() => {
          const panel = document.querySelector("#restSecPanel");
          return panel.classList.contains("is-open") && panel.style.height === "" && panel.style.overflow === "";
        });
      };
      const enter = async (selector, value) => {
        await late.locator(selector).fill(value);
        await late.locator(selector).blur();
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

      await scenario("refused name Alpha → Beta → Gamma → Beta", async () => {
        await renameOverRefusedSave("refused name Alpha → Beta → Gamma → Beta", ["Beta", "Gamma", "Beta"]);
        const seen = await programNames();
        check(allNamed(seen, "Beta"), "the last name wins over a refused save of the same name", seen);
      });

      // A phone keyboard adds a space after a suggested word; the header is drawn again with the trimmed name.
      for (const typed of ["Beta", "Beta "]) {
        const label = `refused name ${JSON.stringify(typed)}, header drawn again`;
        await scenario(label, async () => {
          await openProgram();
          await holdAndRefuseNextSave();
          await enter("#programName", typed);
          await late.waitForFunction(() => window.__saveHeld === true);
          await late.click('nav button[data-view="log"]');
          await openProgram();
          const redrawn = await late.locator("#programName").inputValue();
          check(redrawn === "Beta", `${label}: the header shows the name being saved`, redrawn);
          await releaseAndDrain();
          await checkFirstSaveRefused(label);
          const seen = await programNames();
          check(allNamed(seen, "Alpha"), `${label}: the refused name does not stay on screen`, seen);
        });
      }

      await scenario("a name typed on while its save is refused", async () => {
        const label = "a name typed on while its save is refused";
        await openProgram();
        await holdAndRefuseNextSave();
        await enter("#programName", "Beta");
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.locator("#programName").press("End");
        await late.locator("#programName").pressSequentially(" ");
        await releaseAndDrain();
        await checkFirstSaveRefused(label);
        const field = await late.locator("#programName").inputValue();
        check(field === "Beta ", `${label}: the field is left to the person typing`, field);
      });

      await scenario("rest refused, a switch while it was open", async () => {
        await openRestField();
        await holdAndRefuseNextSave();
        await enter("#restSec", "15");
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.click("#restChimeToggle");
        await releaseAndDrain();
        await checkFirstSaveRefused("rest refused, a switch while it was open");
        // The switch's save is followed by one that carries the refused rest.
        await flushStorage(late);
        const rest = { ...(await observe(restOf)), field: await late.locator("#restSec").inputValue() };
        const chime = await observe((snapshot) => snapshot?.settings?.restChime);
        check(
          [rest.local, rest.idb, rest.live].every((value) => value === 15) && rest.field === "15" &&
            [chime.local, chime.idb, chime.live].every((value) => value === false),
          "a refused change is not lost to a change made while it was open",
          { rest, chime }
        );
      });

      await scenario("switch refused while a number is typed", async () => {
        await openRestField();
        await holdAndRefuseNextSave();
        await late.click("#keepAwakeToggle");
        await late.waitForFunction(() => window.__saveHeld === true);
        // Typing stops the refused save from repainting, so the switch still shows what the lifter chose.
        await late.locator("#restSec").fill("45");
        await releaseAndDrain();
        await checkFirstSaveRefused("switch refused while a number is typed");
        await late.locator("#restSec").blur();
        await flushStorage(late);
        const awake = { ...(await observe(awakeOf)), field: await late.locator("#keepAwake").isChecked() };
        const rest = { ...(await observe(restOf)), field: await late.locator("#restSec").inputValue() };
        check(
          [awake.local, awake.idb, awake.live, awake.field].every((value) => value === false) &&
            [rest.local, rest.idb, rest.live].every((value) => value === 45) && rest.field === "45",
          "a refused change that still shows is saved with the next one",
          { awake, rest }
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

      /** With one save held: the next save passes, and the one after it is refused by both replicas. */
      const refuseSaveAfterNext = () =>
        late.evaluate(() => {
          const io = window.RepForgeDurableState.storageIO;
          const { writeLocal, writeIdb } = io;
          let localWrites = 0;
          let idbWrites = 0;
          io.writeLocal = async (snapshot) => {
            if (++localWrites === 1) return writeLocal(snapshot);
            io.writeLocal = writeLocal;
            return false;
          };
          io.writeIdb = async (snapshot) => {
            if (++idbWrites === 1) return writeIdb(snapshot);
            io.writeIdb = writeIdb;
            throw new Error("refused by the test");
          };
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

      await scenario("rest refused twice around a change of language", async () => {
        const label = "rest refused twice around a change of language";
        await openRestField();
        await holdAndRefuseNextSave();
        await enter("#restSec", "15");
        await late.waitForFunction(() => window.__saveHeld === true);
        await refuseSaveAfterNext();
        await late.click("#langRow");
        await late.click('#nativeContextMenu [data-menu-value="pt"]');
        await late.waitForFunction(
          () => !document.querySelector("#nativeContextMenu") && document.querySelector("#lang").value === "pt"
        );
        await releaseAndDrain();
        await late.waitForFunction(() => window.__writeResults.length >= 3);
        const results = await late.evaluate(() => window.__writeResults.map(({ localOk, idbOk }) => !!(localOk || idbOk)));
        check(
          JSON.stringify(results) === "[false,true,false]",
          `${label}: the language is stored between two refusals`,
          results
        );
        const lang = await observe((snapshot) => snapshot?.settings?.lang);
        const rest = { ...(await observe(restOf)), field: await late.locator("#restSec").inputValue() };
        const drawn = await late.evaluate(() => ({
          label: document.querySelector("#unitLabel").textContent,
          portuguese: window.RepForgeI18n.t("settings.units"),
          language: document.documentElement.lang,
        }));
        check(
          [lang.local, lang.idb, lang.live].every((value) => value === "pt") && drawn.label === drawn.portuguese &&
            drawn.language.toLowerCase().startsWith("pt"),
          `${label}: the app is drawn in the stored language`,
          { lang, drawn }
        );
        check(
          [rest.local, rest.idb, rest.live].every((value) => value === 30) && rest.field === "30",
          `${label}: the refused rest default does not stay on screen`,
          rest
        );
      });

      // Last: it leaves a workout in progress.
      await scenario("effort changed while a refused setup was open", async () => {
        const label = "effort changed while a refused setup was open";
        await late.evaluate(() => window.__repforgeEnterWorkout({}));
        await late.locator('[data-k="race-press_1_load"]').fill("60");
        await late.locator('[data-k="race-press_1_reps"]').fill("10");
        await chooseRepsLeft(late, "1");
        await flushFieldBearingDraft(late, { load: "60", reps: "10", rir: "1" });
        await late.evaluate(() => window.__repforgeShowSettings());
        await holdAndRefuseNextSave();
        await startSetup();
        await late.waitForFunction(() => window.__saveHeld === true);
        await late.click("#rirModeRow");
        await late.click('#nativeContextMenu [data-menu-value="effort"]');
        await late.waitForFunction(
          () => !document.querySelector("#nativeContextMenu") && document.querySelector('input[name="rirMode"][value="effort"]').checked
        );
        const modes = await openJournals(({ proposal }) => proposal.settings.rirMode);
        check(
          modes.length === 2 && modes.includes("effort"),
          `${label}: the effort change was asked for while the setup was open`,
          modes
        );
        await releaseAndDrain();
        await checkFirstSaveRefused(label);
        const seen = await observe((snapshot) => snapshot?.settings?.rirMode);
        const draft = (await readBoth(late)).draft;
        const draftMode = draft === null ? null : JSON.parse(draft).program.rirMode;
        check(
          draftMode !== null && [seen.local, seen.idb, seen.live].every((mode) => mode === draftMode),
          `${label}: the setting and the workout in progress keep one mode`,
          { ...seen, draftMode }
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
