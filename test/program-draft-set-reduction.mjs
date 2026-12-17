#!/usr/bin/env node
/**
 * Focused regression for reducing planned sets while a workout draft is active.
 * Requires the repository root at REPFORGE_URL (default http://localhost:8000/).
 */
import { finishEarly, openLoggedSets } from "./fixtures/focus-workout.mjs";
import { SHEET, applyInstalledEditor, cancelInstalledEditor, closeEditorSheet, openExerciseSheet, openInstalledEditor, sheetTap } from "./fixtures/installed-editor.mjs";
import { launchChromium } from "./browser.mjs";
import {
  clearPersistenceArtifacts,
  inventoryPersistenceArtifacts,
} from "./persistence-artifacts.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT, DB_NAME as DB, STORE_NAME as STORE, STATE_WRITE_LOCK as STORAGE_LOCK } from "./lib/storage-names.mjs";
import { seedDurableState } from "./lib/seed-state.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const EXERCISE_ID = "draft-guard-press";
const failures = [];
let passed = 0;

function check(condition, message, detail) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${message}`);
    return;
  }
  failures.push(message);
  console.error(`  ✗ ${message}`);
  if (detail !== undefined) console.error(`    ${JSON.stringify(detail)}`);
}

function fixture() {
  return {
    settings: {
      jumpPct: 2.5,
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
      id: "draft-guard-program",
      name: "Draft guard fixture",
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
      sessionLength: "short",
      completedAt: null,
    },
    program: [
      {
        id: EXERCISE_ID,
        name: "Draft guard press",
        day: "Day 1",
        order: 1,
        sets: 2,
        min: 8,
        max: 12,
        primary: "Chest",
        secondary: "Triceps",
        notes: "",
        alternates: [],
      },
    ],
    log: [],
    programHistory: [],
    _storageRevision: 1,
  };
}

async function waitForApp(page) {
  await page.waitForFunction(
    () =>
      typeof window.__repforgeStorage?.flush === "function" &&
      typeof window.__repforgeEnterWorkout === "function",
    { timeout: 15000 }
  );
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.evaluate(() => {
    const onboarding = document.querySelector("#onboarding");
    window.closeFirstRun?.();
    if (onboarding?.classList.contains("active")) window.closeOnboarding?.();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden")) window.closeTour?.();
  });
}

async function reloadApp(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
}

async function writeFixture(page, state) {
  await page.evaluate(() => window.__repforgeStorage.flush());
  await clearPersistenceArtifacts(page);
  await seedDurableState(page, state, { removeKeys: [DRAFT, `${DRAFT}:v2-checkpoint`, `${DRAFT}:recovery`] });
  const seeded = await readRuntime(page);
  if (
    seeded.local?._storageRevision !== state._storageRevision ||
    seeded.idb?._storageRevision !== state._storageRevision ||
    seeded.local?.programMeta?.id !== state.programMeta.id ||
    seeded.idb?.programMeta?.id !== state.programMeta.id ||
    seeded.draftRaw !== null ||
    seeded.persistenceArtifacts.length !== 0
  ) {
    throw new Error(`isolated set-reduction seed failed: ${JSON.stringify(seeded)}`);
  }
}

async function readRuntime(page) {
  const runtime = await page.evaluate(
    async ({ key, draftKey, dbName, storeName }) => {
      const localRaw = localStorage.getItem(key);
      const draftRaw = localStorage.getItem(draftKey);
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(storeName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const idb = await new Promise((resolve, reject) => {
        const request = db.transaction(storeName, "readonly").objectStore(storeName).get(key);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return {
        local: localRaw == null ? null : JSON.parse(localRaw),
        idb,
        draftRaw,
        draft: draftRaw == null ? null : JSON.parse(draftRaw),
      };
    },
    {
      key: KEY,
      draftKey: DRAFT,
      dbName: DB,
      storeName: STORE,
    }
  );
  const artifacts = await inventoryPersistenceArtifacts(page);
  return {
    ...runtime,
    pendingEntries: artifacts.pendingEntries,
    draftPendingEntries: artifacts.draftPendingEntries,
    closingMarkerEntries: artifacts.closingMarkerEntries,
    draftArtifacts: artifacts.draftArtifacts.map((entry) => entry.key),
    persistenceArtifactEntries: artifacts.entries,
    persistenceArtifacts: artifacts.keys,
  };
}

function programSets(snapshot) {
  return snapshot?.program?.find((exercise) => exercise.id === EXERCISE_ID)?.sets ?? null;
}

function draftSet(draft, ordinal) {
  if (draft?.schemaVersion !== 2) return {
    load: draft?.[`${EXERCISE_ID}_${ordinal}_load`],
    reps: draft?.[`${EXERCISE_ID}_${ordinal}_reps`],
    rir: draft?.[`${EXERCISE_ID}_${ordinal}_rir`],
    touched: draft?.__touched?.includes(`${EXERCISE_ID}_${ordinal}`) || false,
    done: draft?.__done?.includes(`${EXERCISE_ID}_${ordinal}`) || false,
    warmup: draft?.__warm?.includes(`${EXERCISE_ID}_${ordinal}`) || false,
  };
  const exercise = draft.exercises?.[EXERCISE_ID];
  const setId = exercise?.setOrder?.find((id) => exercise.sets?.[id]?.ordinal === ordinal);
  const set = setId ? exercise.sets[setId] : null;
  return { load: set?.edited?.load, reps: set?.edited?.reps, rir: set?.edited?.rir,
    touched: !!set && Object.values(set.touched).some(Boolean),
    done: !!set && set.completion !== "pending", warmup: set?.role === "warmup" };
}

/** The staged set count in the exercise's sheet, as a number. */
async function stagedSets(page) {
  const text = await page.locator(`${SHEET} [data-role="sets-step-value"]`).textContent();
  return Number(text?.match(/\d+/)?.[0]);
}

async function reduceSets(page) {
  if (!(await page.locator(`${SHEET}.is-open [data-pe-sheet="exercise"][data-id="${EXERCISE_ID}"]`).count()))
    await openExerciseSheet(page, EXERCISE_ID);
  await sheetTap(page, '[data-role="sets-step"][data-delta="-1"]');
}

/** Apply from the pinned bar without waiting for the editor to close: a refusal keeps it open. */
async function pressApply(page) {
  await closeEditorSheet(page);
  await page.locator("#programEditDone").click();
}

async function fillSet(page, set, load, reps, rir, { beforeRir } = {}) {
  if(!await page.locator(`[data-k="${EXERCISE_ID}_${set}_load"]`).count()) {
    await openLoggedSets(page);
    const correction=page.locator(`[data-editex="${EXERCISE_ID}"][data-editn="${set}"]`);
    if(await correction.count())await correction.click();
    else {
      await page.locator("#workout .exercise.is-current .saveset").click();
      await page.locator(`[data-k="${EXERCISE_ID}_${set}_load"]`).waitFor();
    }
  }
  for (const [field, value] of [["load", load], ["reps", reps], ["rir", rir]]) {
    if (field === "rir") await beforeRir?.();
    const key = `${EXERCISE_ID}_${set}_${field}`;
    await page.locator(`[data-k="${key}"]`).fill(String(value));
    await page.waitForFunction(({ key, field, value }) => {
      const hook = window.__repforgeWorkoutDraft;
      const draft = hook.current(), target = hook.target(key);
      return target && draft?.exercises?.[target.exerciseInstanceId]?.sets?.[target.setId]?.edited?.[field] === value;
    }, { key, field, value: String(value) });
  }
  // A suggested value can already match while its input command is still queued.
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
}

async function waitForDraftValue(page, loadKey, expected, timeout = 5000) {
  const ordinal = Number(loadKey.match(/_(\d+)_load$/)?.[1]);
  try {
    await page.waitForFunction(({ draftKey, exerciseId, loadKey, ordinal, expected }) => {
      const raws = [localStorage.getItem(draftKey)];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith("repforge_draft_v1:pending:")) continue;
        try { raws.push(JSON.parse(localStorage.getItem(key) || "null")?.raw ?? null); } catch {}
      }
      return raws.some((raw) => {
        try {
          const draft = JSON.parse(raw || "null");
          if (!draft) return false;
          if (draft.schemaVersion !== 2) return draft[loadKey] === expected;
          const exercise = draft.exercises?.[exerciseId];
          const setId = exercise?.setOrder?.find((id) => exercise.sets?.[id]?.ordinal === ordinal);
          return setId ? exercise.sets[setId]?.edited?.load === expected : false;
        } catch {
          return false;
        }
      });
    }, { draftKey: DRAFT, exerciseId: EXERCISE_ID, loadKey, ordinal, expected }, { timeout });
  } catch (error) {
    const [canonicalRaw, artifacts] = await Promise.all([
      page.evaluate((draftKey) => localStorage.getItem(draftKey), DRAFT),
      inventoryPersistenceArtifacts(page),
    ]);
    const raws = [canonicalRaw, ...artifacts.draftSidecarEntries.map((entry) => entry.value?.raw ?? null)];
    const observed = raws.map((raw) => {
      try {
        const draft = JSON.parse(raw || "null");
        return { schemaVersion: draft?.schemaVersion, value: draftSet(draft, ordinal).load };
      } catch {
        return { invalid: true };
      }
    });
    throw new Error(`timed out waiting for draft value ${loadKey}=${expected}; observed=${JSON.stringify(observed)}`, { cause: error });
  }
}

async function openProgramEditor(page) {
  await page.evaluate(() => window.__repforgeLeaveWorkout?.());
  await page.click('nav button[data-view="program"]');
  await page.waitForSelector("#program.view.active", { timeout: 5000 });
  if (await page.locator("#programEditorWrap").evaluate((element) =>
    element.classList.contains("is-hidden")
  )) {
    await openInstalledEditor(page);
  }
  await page.waitForSelector("#programEditorWrap:not(.is-hidden)", { timeout: 5000 });
}

async function holdStorageLock(page) {
  await page.evaluate((lockName) => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    window.__setReductionReleaseLock = release;
    window.__setReductionLockHeld = false;
    window.__setReductionLockDone = navigator.locks.request(lockName, async () => {
      window.__setReductionLockHeld = true;
      await gate;
    });
  }, STORAGE_LOCK);
  await page.waitForFunction(() => window.__setReductionLockHeld === true, {
    timeout: 10000,
  });
}

async function settleBootStorage(page) {
  await page.evaluate(async () => {
    await window.__repforgeStorage?.flush?.();
    await window.__repforgeWorkoutDraft?.flush?.();
  });
  await page.waitForFunction(() =>
    Object.keys(localStorage).every((key) => !key.startsWith("repforge_pending_v1:")),
    undefined,
    { timeout: 10000 }
  );
}

async function waitForQueuedReductionJournal(page) {
  try {
    await page.waitForFunction(
      (exerciseId) => Object.keys(localStorage)
        .filter((key) => key.startsWith("repforge_pending_v1:"))
        .some((key) => {
          try {
            const journal = JSON.parse(localStorage.getItem(key) || "null");
            const exercise = journal?.proposal?.program?.find((entry) => entry?.id === exerciseId);
            return journal?.version === 2 && exercise?.sets === 1;
          } catch {
            return false;
          }
        }),
      EXERCISE_ID,
      { timeout: 10000 }
    );
  } catch (error) {
    const detail = await page.evaluate(async () => ({
      pending: Object.keys(localStorage).filter((key) => key.startsWith("repforge_pending_v1:")),
      editorOpen: !document.querySelector("#programEditorWrap")?.classList.contains("is-hidden"),
      editorStatus: document.querySelector('#programEditor [data-role="editor-status"]')?.textContent || "",
      leaveDialog: document.querySelector("#programEditorLeave")?.hasAttribute("open") || false,
      programSets: JSON.parse(localStorage.getItem("repforge_v1") || "{}").program?.find((entry) => entry.id === "draft-guard-press")?.sets,
      locks: await navigator.locks.query(),
    }));
    throw new Error(`timed out waiting for queued reduction journal: ${JSON.stringify(detail)}`, { cause: error });
  }
}

async function releaseStorageLock(page) {
  await page.evaluate(async () => {
    window.__setReductionReleaseLock?.();
    await window.__setReductionLockDone;
  });
}

async function main() {
  console.log("Program set-reduction active-draft regression");
  console.log(`Target: ${BASE}\n`);

  const browser = await launchChromium();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const dialogs = [];
  page.on("dialog", async (dialog) => {
    dialogs.push({ type: dialog.type(), message: dialog.message() });
    // A reload while an installed editor holds unsaved work asks before unloading (#659). The races below reload
    // that way on purpose, so the lifter's answer is to leave; every other dialog is still refused.
    if (dialog.type() === "beforeunload") await dialog.accept();
    else await dialog.dismiss();
  });

  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await page.evaluate(() => window.__repforgeStorage.flush());
    await writeFixture(page, fixture());
    await reloadApp(page);

    // Start, or with the session already open, the live card's Resume (option A).
    await page.locator("#todayLiveResume, #startWorkout:not(.hidden)").first().click();
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    await fillSet(page, 1, 100, 8, 1);
    await fillSet(page, 2, 90, 10, 2);

    const drafted = await readRuntime(page);
    const setKeys = [`${EXERCISE_ID}_1`, `${EXERCISE_ID}_2`];
    const completeDraft = setKeys.every((_, index) => {
      const set = draftSet(drafted.draft, index + 1);
      return set.load && set.reps && set.rir != null && set.touched;
    });
    check(completeDraft, "precondition: draft contains touched sets 1 and 2", {
      draft: drafted.draft,
    });

    await page.click("#leaveWorkout");
    await page.waitForSelector("#todayDash:not(.hidden)", { timeout: 5000 });
    await page.click('nav button[data-view="program"]');
    await page.waitForSelector("#program.view.active", { timeout: 5000 });
    await openInstalledEditor(page);

    const beforeReduction = await readRuntime(page);

    await reduceSets(page);
    await pressApply(page);
    await page.waitForSelector("#programEditorLeave[open]", { timeout: 5000 });
    await page.evaluate(() => window.__repforgeStorage.flush());

    const afterReduction = await readRuntime(page);
    const reductionGuarded =
      programSets(afterReduction.local) === 2 &&
      programSets(afterReduction.idb) === 2 &&
      afterReduction.persistenceArtifacts.length === 0;
    const replicasUnchanged =
      JSON.stringify(afterReduction.local) === JSON.stringify(beforeReduction.local) &&
      JSON.stringify(afterReduction.idb) === JSON.stringify(beforeReduction.idb);
    check(
      reductionGuarded,
      "set-count reduction is rejected when a removed set has draft progress",
      {
        dialogs,
        durableProgramSets: {
          local: programSets(afterReduction.local),
          indexedDb: programSets(afterReduction.idb),
        },
        draftStillContainsSet2: afterReduction.draft?.[`${EXERCISE_ID}_2_load`] != null,
        artifacts: afterReduction.persistenceArtifacts,
      }
    );
    const stagedRows = await page.locator(`#programEditor [data-role="exercise-row"][data-id="${EXERCISE_ID}"] [data-role="set-line"]`).count();
    check(stagedRows === 1, "rejected staged reduction remains visible until discarded", { stagedRows });
    check(replicasUnchanged, "rejection leaves both durable replicas unchanged", {
      localBefore: beforeReduction.local,
      localAfter: afterReduction.local,
      idbBefore: beforeReduction.idb,
      idbAfter: afterReduction.idb,
    });
    check(
      afterReduction.draftRaw === beforeReduction.draftRaw,
      "rejection leaves the exact workout draft unchanged",
      {
        before: beforeReduction.draftRaw,
        after: afterReduction.draftRaw,
      }
    );
    const conflictBody = await page.locator("#programEditorLeaveBody").textContent();
    check(
      conflictBody === "These changes affect your unfinished workout. Apply them and discard that workout, or keep editing.",
      "rejection shows guidance to finish or discard the workout",
      { conflictBody }
    );

    await page.click("#programEditorKeep");
    await cancelInstalledEditor(page);
    await page.waitForSelector("#programEditorLeave[open]", { timeout: 5000 });
    await page.click("#programEditorDiscard");
    await page.waitForFunction(() => document.querySelector("#programEditorWrap")?.classList.contains("is-hidden"), undefined, { timeout: 5000 });
    await page.click('nav button[data-view="log"]');
    await page.waitForSelector("#log.view.active", { timeout: 5000 });
    // Start, or with the session already open, the live card's Resume (option A).
    await page.locator("#todayLiveResume, #startWorkout:not(.hidden)").first().click();
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });

    const set2Reachable =
      (await page.locator(`[data-k="${EXERCISE_ID}_2_load"]`).count()) === 1;
    check(set2Reachable, "draft set 2 remains reachable before Finish", {
      plannedSets: programSets(afterReduction.local),
      set2DraftValue: afterReduction.draft?.[`${EXERCISE_ID}_2_load`],
    });

    await finishEarly(page);
    await page.waitForFunction(
      (key) => JSON.parse(localStorage.getItem(key) || "{}").log?.length > 0,
      KEY,
      { timeout: 8000 }
    );
    await page.evaluate(() => window.__repforgeStorage.flush());

    const finished = await readRuntime(page);
    const savedRows = (finished.local?.log ?? [])
      .filter((row) => row.exerciseId === EXERCISE_ID)
      .sort((a, b) => a.set - b.set);
    const savedSets = savedRows.map((row) => row.set);
    const draftCleared = finished.draftRaw == null;
    check(
      savedSets.length === 2 &&
        savedSets[0] === 1 &&
        savedSets[1] === 2 &&
        draftCleared &&
        finished.persistenceArtifacts.length === 0,
      "Finish persists both drafted sets before clearing the draft",
      {
        savedSets,
        savedLoads: savedRows.map((row) => row.load),
        draftCleared,
        lostDraftSet2: draftCleared && !savedSets.includes(2),
        artifacts: finished.persistenceArtifacts,
      }
    );

    await writeFixture(page, fixture());
    await reloadApp(page);
    // Start, or with the session already open, the live card's Resume (option A).
    await page.locator("#todayLiveResume, #startWorkout:not(.hidden)").first().click();
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    await fillSet(page, 1, 100, 8, 1);

    const allowedDraft = await readRuntime(page);
    const allowedSet1Key = `${EXERCISE_ID}_1`;
    const allowedSet2Key = `${EXERCISE_ID}_2`;
    const retainedSet=draftSet(allowedDraft.draft,1),removedSet=draftSet(allowedDraft.draft,2);
    const removedSetHasNoProgress = retainedSet.touched && !removedSet.done && !removedSet.touched &&
      !removedSet.warmup && !(Number(removedSet.load) > 0);
    check(removedSetHasNoProgress, "precondition: only retained set 1 has draft progress", {
      draft: allowedDraft.draft,
    });

    await page.click("#leaveWorkout");
    await page.waitForSelector("#todayDash:not(.hidden)", { timeout: 5000 });
    await page.click('nav button[data-view="program"]');
    await page.waitForSelector("#program.view.active", { timeout: 5000 });
    await openInstalledEditor(page);

    const dialogsBeforeAllowed = dialogs.length;
    await reduceSets(page);
    check(await stagedSets(page) === 1, "allowed reduction updates the staged count", {
      staged: await stagedSets(page),
    });
    await applyInstalledEditor(page, { timeout: 5000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    const afterAllowedReduction = await readRuntime(page);
    const allowed =
      programSets(afterAllowedReduction.local) === 1 &&
      programSets(afterAllowedReduction.idb) === 1 &&
      afterAllowedReduction.persistenceArtifacts.length === 0;
    check(allowed, "set-count reduction remains allowed when removed sets have no draft progress", {
      localSets: programSets(afterAllowedReduction.local),
      idbSets: programSets(afterAllowedReduction.idb),
      artifacts: afterAllowedReduction.persistenceArtifacts,
    });
    check(
      dialogs.length === dialogsBeforeAllowed,
      "allowed reduction does not open a confirmation dialog",
      dialogs.slice(dialogsBeforeAllowed)
    );
    check(programSets(afterAllowedReduction.local) === 1, "allowed reduction keeps the requested count", {
      durableSets: programSets(afterAllowedReduction.local),
    });
    check(
      afterAllowedReduction.draft?.draftId === allowedDraft.draft?.draftId &&
        JSON.stringify(afterAllowedReduction.draft?.exercises) === JSON.stringify(allowedDraft.draft?.exercises) &&
        afterAllowedReduction.draft?.program?.programFingerprint !== allowedDraft.draft?.program?.programFingerprint,
      "allowed reduction preserves the active draft's entries and rebinds its program fingerprint",
      {
        before: allowedDraft.draft,
        after: afterAllowedReduction.draft,
      }
    );

    await writeFixture(page, fixture());
    await reloadApp(page);
    await page.evaluate(() => window.__repforgeEnterWorkout({}));
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    await fillSet(page, 1, 100, 8, 1);
    await fillSet(page, 2, 92.5, 10, 2);

    const beforeBlockReduction = await readRuntime(page);
    const oldProgramId = beforeBlockReduction.local?.programMeta?.id;
    const blockResult = await page.evaluate(
      (capturedId) => window.__repforgeCommitNextBlock("reduce_volume", undefined, capturedId),
      oldProgramId
    );
    await page.evaluate(() => window.__repforgeStorage.flush());
    const afterBlockReduction = await readRuntime(page);

    check(
      blockResult?.committed === false &&
        !blockResult?.localOk &&
        !blockResult?.idbOk &&
        programSets(afterBlockReduction.local) === 2 &&
        programSets(afterBlockReduction.idb) === 2 &&
        afterBlockReduction.persistenceArtifacts.length === 0,
      "reduce_volume cannot commit a successor that removes a drafted set",
      {
        blockResult,
        localSets: programSets(afterBlockReduction.local),
        idbSets: programSets(afterBlockReduction.idb),
        artifacts: afterBlockReduction.persistenceArtifacts,
      }
    );
    check(
      JSON.stringify(afterBlockReduction.local) === JSON.stringify(beforeBlockReduction.local) &&
        JSON.stringify(afterBlockReduction.idb) === JSON.stringify(beforeBlockReduction.idb),
      "rejected reduce_volume leaves both durable replicas unchanged",
      {
        localBefore: beforeBlockReduction.local,
        localAfter: afterBlockReduction.local,
        idbBefore: beforeBlockReduction.idb,
        idbAfter: afterBlockReduction.idb,
      }
    );
    check(
      afterBlockReduction.draftRaw === beforeBlockReduction.draftRaw,
      "rejected reduce_volume preserves the exact active draft",
      {
        before: beforeBlockReduction.draftRaw,
        after: afterBlockReduction.draftRaw,
      }
    );
    check(
      (await page.locator(`[data-k="${EXERCISE_ID}_2_load"]`).count()) === 1,
      "drafted set 2 remains reachable after rejected reduce_volume"
    );

    await finishEarly(page);
    await page.evaluate(() => window.__repforgeStorage.flush());
    const afterBlockFinish = await readRuntime(page);
    const blockRows = (afterBlockFinish.local?.log ?? [])
      .filter((row) => row.exerciseId === EXERCISE_ID)
      .sort((a, b) => a.set - b.set);
    check(
      blockRows.length === 2 &&
        blockRows[0]?.set === 1 &&
        blockRows[1]?.set === 2 &&
        blockRows[1]?.load === 92.5 &&
        afterBlockFinish.draftRaw == null &&
        afterBlockFinish.persistenceArtifacts.length === 0,
      "Finish saves both sets after rejected reduce_volume before clearing the draft",
      {
        savedSets: blockRows.map((row) => row.set),
        savedLoads: blockRows.map((row) => row.load),
        draftPresent: afterBlockFinish.draftRaw != null,
        artifacts: afterBlockFinish.persistenceArtifacts,
      }
    );

    await writeFixture(page, fixture());
    await reloadApp(page);
    await page.evaluate(() => window.__repforgeEnterWorkout({}));
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    await fillSet(page, 1, 105, 8, 1, { beforeRir: async () => {
      await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
      await holdStorageLock(page);
      // Hold the same-valued RIR edit until the next acknowledged draft drain.
      // The real drain releases our Web Lock and then awaits the real writer.
      await page.evaluate(() => {
        const hook = window.__repforgeWorkoutDraft;
        const flush = hook.flush;
        hook.flush = async () => {
          hook.flush = flush;
          window.__setReductionReleaseLock();
          await window.__setReductionLockDone;
          return flush();
        };
      });
    } });

    const beforeSafeBlock = await readRuntime(page);
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    const safeOldProgramId = beforeSafeBlock.local?.programMeta?.id;
    const safeBlockResult = await page.evaluate(
      (capturedId) => window.__repforgeCommitNextBlock("reduce_volume", undefined, capturedId),
      safeOldProgramId
    );
    await page.evaluate(() => window.__repforgeStorage.flush());
    const afterSafeBlock = await readRuntime(page);

    check(
      safeBlockResult?.draftConflict === true &&
        safeBlockResult?.code === "live_draft_blocks_next_block" &&
        safeBlockResult?.committed === false &&
        programSets(afterSafeBlock.local) === 2 &&
        programSets(afterSafeBlock.idb) === 2 &&
        afterSafeBlock.persistenceArtifacts.length === 0,
      "reduce_volume block start is refused while any valid DraftV2 is live",
      {
        safeBlockResult,
        localSets: programSets(afterSafeBlock.local),
        idbSets: programSets(afterSafeBlock.idb),
        artifacts: afterSafeBlock.persistenceArtifacts,
      }
    );
    check(
      afterSafeBlock.draftRaw === beforeSafeBlock.draftRaw &&
        (await page.locator(`[data-k="${EXERCISE_ID}_1_load"]`).inputValue()) === "105",
      "refused reduce_volume preserves the exact compatible draft and both sets",
      {
        before: beforeSafeBlock.draftRaw,
        after: afterSafeBlock.draftRaw,
      }
    );

    await finishEarly(page);
    await page.evaluate(() => window.__repforgeStorage.flush());
    const afterSafeFinish = await readRuntime(page);
    const safeRows = (afterSafeFinish.local?.log ?? []).filter(
      (row) => row.exerciseId === EXERCISE_ID
    );
    check(
      safeRows.length === 1 &&
        safeRows[0]?.set === 1 &&
        safeRows[0]?.load === 105 &&
        afterSafeFinish.draftRaw == null &&
        afterSafeFinish.persistenceArtifacts.length === 0,
      "Finish saves the progressed set after refused reduce_volume",
      {
        savedSets: safeRows.map((row) => row.set),
        savedLoads: safeRows.map((row) => row.load),
        draftPresent: afterSafeFinish.draftRaw != null,
        artifacts: afterSafeFinish.persistenceArtifacts,
      }
    );

    await writeFixture(page, fixture());
    await reloadApp(page);
    const workout = await context.newPage();
    const locker = await context.newPage();
    try {
      await workout.goto(BASE, { waitUntil: "domcontentloaded" });
      await waitForApp(workout);
      await locker.goto(BASE, { waitUntil: "domcontentloaded" });
      await waitForApp(locker);
      await openProgramEditor(page);
      await workout.evaluate(() => window.__repforgeEnterWorkout({}));
      await workout.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
      await settleBootStorage(page);
      await settleBootStorage(workout);
      await settleBootStorage(locker);
      await fillSet(workout,1,100,8,1);
      await workout.locator("#workout .exercise.is-current .saveset").click();
      await workout.locator(`[data-k="${EXERCISE_ID}_2_load"]`).waitFor();
      await workout.evaluate(()=>window.__repforgeWorkoutDraft.flush());
      await holdStorageLock(locker);

      await reduceSets(page);
      await pressApply(page);
      await waitForQueuedReductionJournal(page);
      await workout.locator(`[data-k="${EXERCISE_ID}_2_load"]`).fill("97.5");
      await waitForDraftValue(workout, `${EXERCISE_ID}_2_load`, "97.5");

      await releaseStorageLock(locker);
      await page.waitForFunction(() => Object.keys(localStorage).every((key) =>
        !key.startsWith("repforge_pending_v1:") && !key.startsWith("repforge_draft_v1:pending:") && !key.startsWith("repforge_draft_v1:closing:")
      ), undefined, { timeout: 10000 });
      await page.evaluate(() => window.__repforgeStorage.flush());
      const raced = await readRuntime(page);
      await reloadApp(page);
      await page.evaluate(() => window.__repforgeEnterWorkout({}));
      await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
      check(
        programSets(raced.local) === 2 &&
          programSets(raced.idb) === 2 &&
          draftSet(raced.draft,2).load === "97.5" &&
          raced.persistenceArtifacts.length === 0 &&
          (await page.locator(`[data-k="${EXERCISE_ID}_2_load"]`).count()) === 1,
        "queued set reduction aborts when set progress is published before its lock",
        {
          localSets: programSets(raced.local),
          idbSets: programSets(raced.idb),
          draftSet2: draftSet(raced.draft,2).load,
          artifacts: raced.persistenceArtifacts,
        }
      );
    } finally {
      await workout.close();
      await locker.close();
    }
  } finally {
    await browser.close();
  }

  console.log(`\nPASSED: ${passed}`);
  console.log(`FAILED: ${failures.length}`);
  if (failures.length) {
    console.error(
      "\nObserved defect: a 2→1 Program edit can remove a drafted set, or an over-broad guard can block a safe reduction."
    );
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Regression crashed:", error);
  process.exit(2);
});
