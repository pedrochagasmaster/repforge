#!/usr/bin/env node
import { openProgressPage } from "./browser.mjs";
/**
 * RepForge year-of-usage browser simulation.
 * Run: node test/simulation.mjs
 * Requires: python3 -m http.server 8000 serving /workspace
 *
 * Env:
 *   REPFORGE_URL        App base URL (default http://localhost:8000/)
 *   REPFORGE_SIM_WEEKS  Historical weeks to seed (default 52; use 12 for quick runs)
 *   REPFORGE_PROFILE=1  Print per-phase timings at the end
 *   REPFORGE_SIM_SECTION=settings-navigation  Run only the held traversal proof
 *
 * Coverage highlights:
 *   - Bulk-seeded year of history + targeted UI save regressions
 *   - Domain integrity audits (log shape, detectPRs, cross-tab metrics)
 *   - State-driven progression matrix (new / add / add2 / hold)
 *   - Import cancel, CSV e1rm/tonnage, PWA manifest, nav a11y
 *   - Fatigue trim, heat gauge, session notes, effort RIR mapping, attention board
 */

import { launchChromium, waitForAsyncCondition, answerRecommend } from "./browser.mjs";
import { openLoggedSets } from "./fixtures/focus-workout.mjs";
import { SHEET, applyInstalledEditor, cancelInstalledEditor, editorSettled, openExerciseSheet, openInstalledEditor, sheetTap, showEditorDay } from "./fixtures/installed-editor.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";
import { writeFileSync, readFileSync, mkdtempSync, rmSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { tmpdir } from "os";
import { parseServiceWorker } from "../tools/release-inventory.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT } from "./lib/storage-names.mjs";
import { seedDurableState } from "./lib/seed-state.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const SETUP_DRAFT = "repforge_program_setup_draft_v1";
const OPTIONAL_DEPLOYMENT_SHELL_ASSET = "/posthog-config.js";
const SIM_WEEKS = Math.max(1, +(process.env.REPFORGE_SIM_WEEKS || 52));
const PROFILE = process.env.REPFORGE_PROFILE === "1";

const results = { passed: 0, failed: 0, bugs: [] };
const phaseTimings = [];
let phaseClock = 0;
let lastPhase = "";

function pass(name) {
  results.passed++;
  console.log(`  ✓ ${name}`);
}

function fail(name, detail, repro) {
  results.failed++;
  results.bugs.push({ name, detail, repro });
  console.log(`  ✗ ${name}`);
  console.log(`    ${detail}`);
  if (repro) console.log(`    Repro: ${repro}`);
}

function assert(cond, name, detail, repro) {
  if (cond) pass(name);
  else fail(name, detail, repro);
}

async function assertEffortLegend(page) {
  assert(
    await page.locator("#rirEffortLede").isVisible(),
    "the effort scale's legend stands under the RIR logging row in effort mode",
    "the legend is hidden",
    "Settings → RIR logging → legend under the row"
  );
  assert(
    (await page.locator("#rirEffortLede").textContent()).trim() === await page.evaluate(() => window.RepForgeI18n.t("settings.effort_lede")),
    "Settings shows the approved effort legend",
    "Settings effort legend differs from the approved translation",
    "Settings → RIR logging → legend line under the row"
  );
}

function beginPhase(name) {
  if (PROFILE && lastPhase) {
    phaseTimings.push([lastPhase, Date.now() - phaseClock]);
  }
  lastPhase = name;
  phaseClock = Date.now();
  console.log(name.startsWith("\n") ? name : `\n${name}`);
}

async function getState(page) {
  return page.evaluate((k) => {
    const raw = localStorage.getItem(k);
    if (raw) return JSON.parse(raw);
    return null;
  }, KEY);
}

async function dismissOnboardingIfPresent(page) {
  await page.evaluate(() => {
    const el = document.querySelector("#onboarding");
    window.closeFirstRun?.();
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function") window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function") window.closeTour();
  });
}

async function waitForApp(page, { dismissOnboarding = true } = {}) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 10000 });
  if (dismissOnboarding) await dismissOnboardingIfPresent(page);
  await page.waitForFunction(() => typeof window.detectPRs === "function", { timeout: 10000 });
}

async function loadApp(page, url = BASE) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
}

/**
 * A pushed page's Back (ADR 0023): the page closes at once, and the history entry it held is given back with
 * history.go(-1), which the browser runs a moment later. A reload or navigation started before that traversal
 * lands is aborted by it (net::ERR_ABORTED, full lane 2026-10-23), so wait until the entry is gone.
 */
async function settlePushedNavigation(page, navigate) {
  // Closing a pushed page hands its entry back; its popstate must land first.
  await page.evaluate(() => {
    const go = history.go.bind(history);
    // The listener keeps its own record, so a popstate arriving after the cleanup below has somewhere to land.
    const traversal = window.__simBackTraversal = { called: false, landed: false };
    history.go = (delta) => {
      traversal.called = true;
      window.addEventListener("popstate", () => { traversal.landed = true; }, { once: true });
      history.go = go;
      return go(delta);
    };
  });
  await navigate();
  // The app hands the entry back from the next animation frame (syncEdgeSwipe), not in the tap: a first poll
  // before that frame saw no call yet and moved on (full lane 2026-10-24). Let the frame run, then wait.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForFunction(() => !window.__simBackTraversal.called || window.__simBackTraversal.landed, undefined, { timeout: 5000 });
  await page.evaluate(() => { delete history.go; delete window.__simBackTraversal; });
}

async function pressPushedBack(page, selector) {
  await settlePushedNavigation(page, () => page.click(selector));
}

async function reloadApp(page, opts = {}) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page, opts);
}

/** A first run now opens on the setup screen, which offers Create and Import
 *  as equals. Walks that mean to exercise the wizard go through its door. */
async function startFromFirstRun(page) {
  await page.waitForSelector("#firstRun:not(.hidden)", { timeout: 10000 });
  await page.click("#firstRunCreate");
  await page.waitForSelector("#onboarding.active", { timeout: 10000 });
}

/** Drive Generate from the entry hub through activation (Plan 067: goal,
 *  experience, days and session ceiling, environment, priorities, result). */
async function driveRecommendOnboarding(page, {
  desiredResult = "muscle_growth",
  experience = "6_to_24m",
  days = 3,
  minutes = 60,
  environment = "commercial_gym",
  activate = true,
} = {}) {
  await answerRecommend(page, {
    goal: desiredResult, lifting: experience, days, minutes, environment, skipBasics: true,
  });
  await page.waitForSelector("#entryActivate", { timeout: 10000 });
  if (activate) {
    await page.click("#entryActivate");
    await page.waitForFunction(
      () => !document.querySelector("#onboarding")?.classList.contains("active"),
      undefined,
      { timeout: 10000 },
    );
  }
}

/** Shift every logged row back `days` days, so today reads as untrained. */
async function backdateLog(page, days) {
  // This helper is used only to establish a clean Today fixture. Remove the
  // active draft and all V2 sidecars before rewriting durable history, so a
  // reload cannot reopen a stale workout shell over the Today dashboard.
  await clearDraftFixture(page);
  await page.evaluate(() => window.__repforgeLeaveWorkout?.());
  const state = await getState(page);
  const shift = (iso) => {
    const d = new Date(`${iso}T12:00:00`);
    d.setDate(d.getDate() - days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  await seedDurableState(page, { ...state, log: (state.log || []).map((r) => ({ ...r, date: shift(String(r.date)) })) });
  await reloadApp(page);
  await page.waitForSelector("#todayDash:not(.hidden)", { timeout: 5000 });
}

function readServiceWorkerMeta() {
  const { cacheName: cache, assets } = parseServiceWorker(readFileSync(join(ROOT, "sw.js"), "utf8"));
  if (!cache) throw new Error("sw.js CACHE string not found");
  const normalized = assets.map(({ path, required }) => ({ path, required })).filter(({ path }) => path === "/" || /\.(?:html?|css|m?js|webmanifest)$/i.test(path));
  const requiredByPath = new Map();
  for (const { path, required } of normalized) requiredByPath.set(path, requiredByPath.get(path) === true || required);
  const shell = [...requiredByPath.keys()];
  if (!shell.length) throw new Error("sw.js ASSETS contains no document/code shell resources");
  const optionalShell = shell.filter((path) => requiredByPath.get(path) === false);
  return { cache, shell, optionalShell };
}

function pwaOriginFromBase() {
  const u = new URL(BASE);
  return `http://127.0.0.1:${u.port || "80"}/`;
}

function stableStringify(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const keys = Object.keys(v).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(",")}}`;
}

function canonicalDomain(snapshot) {
  if (snapshot == null) return { revision: null, domain: null };
  const copy = JSON.parse(JSON.stringify(snapshot));
  const revision = Object.prototype.hasOwnProperty.call(copy, "_storageRevision") ? copy._storageRevision : 0;
  delete copy._storageRevision;
  delete copy._storageFollowUp;
  return { revision, domain: stableStringify(copy) };
}

async function readReplicasAndDraft(page) {
  return page.evaluate(async ({ k, d }) => {
    const localRaw = localStorage.getItem(k);
    let local = null;
    try {
      local = localRaw ? JSON.parse(localRaw) : null;
    } catch {
      local = { __parseError: true, raw: localRaw };
    }
    const draft = localStorage.getItem(d);
    let idb = null;
    try {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open("repforge", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      idb = await new Promise((res, rej) => {
        const tx = db.transaction("kv", "readonly").objectStore("kv").get(k);
        tx.onsuccess = () => res(tx.result === undefined ? null : tx.result);
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    } catch {
      idb = { __readError: true };
    }
    return { local, idb, draft };
  }, { k: KEY, d: DRAFT });
}

function replicasAgree(bundle) {
  const a = canonicalDomain(bundle.local);
  const b = canonicalDomain(bundle.idb);
  return a.domain === b.domain && a.domain != null;
}

async function wipePwaOrigin(page, context) {
  await waitForAsyncCondition(page, async () => !!(await navigator.serviceWorker.getRegistration()), null, { timeout: 5000 });
  await page.evaluate(async ({ k, d }) => {
    // Let the initial install finish before unregistering and clearing its caches.
    const boot = await navigator.serviceWorker.getRegistration();
    const pending = boot?.installing || null;
    if (pending) {
      await new Promise((res) => {
        const settled = () => ["installed", "activated", "redundant"].includes(pending.state);
        if (settled()) return res();
        pending.addEventListener("statechange", () => { if (settled()) res(); });
      });
    }
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((c) => caches.delete(c)));
    localStorage.removeItem(k);
    localStorage.removeItem(d);
    sessionStorage.clear();
    await new Promise((res) => {
      const req = indexedDB.deleteDatabase("repforge");
      req.onsuccess = req.onerror = req.onblocked = () => res();
    });
  }, { k: KEY, d: DRAFT });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.clearBrowserCache");
}

/**
 * Clear the device and reload onto a known program.
 *
 * A device that has not been through onboarding holds no program, so the walk
 * below — which logs, substitutes, and reads recommendations against Day 1..3 —
 * installs one rather than inheriting whatever first run leaves behind.
 */
async function resetWithSeedProgram(page) {
  await clearState(page);
  await reloadApp(page);
  // `clearState` leaves device-only UI prefs alone. Give the long-running walk
  // a device that has already handled Plan 054's wired contextual guides so a
  // later Settings visit cannot change the scenario's intended surface.
  await page.evaluate(() => {
    const k = "repforge_ui_v1";
    const prefs = JSON.parse(localStorage.getItem(k) || "{}");
    prefs.guideState = Object.fromEntries(["entry", "install", "privacy"].map((id) => [id, {
      version: 1,
      status: "completed",
      lastTransitionAt: Date.now(),
    }]));
    localStorage.setItem(k, JSON.stringify(prefs));
  });
  await installSeedProgram(page, { key: KEY, waitFor: waitForApp, settings: { rirMode: "numeric" } });
}

/** Bulk-inject a year of training history (fast path for stats/history coverage). */
async function seedHistoricalLog(page, { weeks = SIM_WEEKS, days = ["Day 1", "Day 2", "Day 3"] } = {}) {
  const state = await getState(page);
  if (!state?.program?.length) throw new Error("seedHistoricalLog: no program in state");

  const byDay = {};
  for (const ex of state.program) {
    if (!byDay[ex.day]) byDay[ex.day] = [];
    byDay[ex.day].push(ex);
  }
  for (const day of Object.keys(byDay)) {
    byDay[day].sort((a, b) => a.order - b.order);
  }

  const log = [];
  let sessions = 0;
  for (let week = 0; week < weeks; week++) {
    const day = days[week % days.length];
    const date = isoDateFromWeeksAgo(weeks - 1 - week);
    const loadBase = Math.round((60 + week * 1.25) * 2) / 2;
    const reps = 6 + (week % 3);
    const rir = week % 4 === 0 ? 2 : 1;
    const session = `${date}_${day}_seed_${week}`;
    const created = new Date(`${date}T12:00:00Z`).toISOString();
    const exs = byDay[day] || [];

    for (let i = 0; i < Math.min(2, exs.length); i++) {
      const ex = exs[i];
      const load = loadBase + i * 5;
      for (let n = 1; n <= ex.sets; n++) {
        const row = {
          session,
          date,
          day,
          name: ex.name,
          exerciseId: ex.id,
          set: n,
          load,
          reps,
          rir,
          notes: week % 13 === 0 ? `seed-week-${week}` : "",
          created,
          primary: ex.primary,
          secondary: ex.secondary,
        };
        if (week % 17 === 0 && i === 0 && n === 1) row.bodyweight = 82.5;
        log.push(row);
      }
    }
    sessions++;
  }

  await seedDurableState(page, { ...state, log });
  await reloadApp(page);
  return { sessions, rows: log.length };
}

async function getProgramExercises(page, day) {
  await selectDay(page, day);
  return page.evaluate((d) => {
    const p = window.__repforgeFocus ? window.__repforgeFocus.list() : [];
    if (p.length) return p.map(ex => ({ id: ex.id, sets: ex.sets || 2 }));
    const raw = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
    const prog = (raw.program || []).filter(ex => ex.day === d);
    if (prog.length) return prog.map(ex => ({ id: ex.id, sets: ex.sets || 2 }));
    const map = new Map();
    document.querySelectorAll("#workout input[data-k]").forEach((inp) => {
      const m = inp.dataset.k.match(/^(.+)_(\d+)_(load|reps|rir)$/);
      if (!m) return;
      const [, id, setNum] = m;
      if (!map.has(id)) map.set(id, { id, sets: 0 });
      map.get(id).sets = Math.max(map.get(id).sets, +setNum);
    });
    return [...map.values()];
  }, day);
}

async function clearState(page) {
  await page.evaluate(async ({ k, d, setup, ui }) => {
    localStorage.removeItem(k);
    // Clean-fixture reset: a canonical remove alone leaves the V2 checkpoint,
    // recovery copy, tombstone and transaction sidecars behind. Those belong
    // to the same draft namespace and must not leak into the next program.
    for (const key of Object.keys(localStorage)) {
      if (key === d || key.startsWith(`${d}:`)) localStorage.removeItem(key);
    }
    localStorage.removeItem(setup);
    localStorage.removeItem(ui);
    await new Promise((res) => {
      const req = indexedDB.deleteDatabase("repforge");
      req.onsuccess = () => res();
      req.onerror = () => res();
      req.onblocked = () => res();
    });
  }, { k: KEY, d: DRAFT, setup: SETUP_DRAFT, ui: "repforge_ui_v1" });
}

async function clearDraftFixture(page) {
  await page.evaluate((d) => {
    // Clean scenario boundary. Fault, race and legacy scenarios seed their
    // own raw/sidecar state explicitly and do not call this helper.
    for (const key of Object.keys(localStorage)) {
      if (key === d || key.startsWith(`${d}:`)) localStorage.removeItem(key);
    }
  }, DRAFT);
}

async function flushDraftWork(page) {
  await page.evaluate(async () => {
    if (typeof window.__repforgeWorkoutDraft?.flush !== "function") {
      throw new Error("DraftV2 flush hook is unavailable");
    }
    await window.__repforgeWorkoutDraft.flush();
  });
}

async function waitForSetDone(page, exerciseId, ordinal = 1) {
  await flushDraftWork(page);
  await page.waitForFunction(({ exerciseId: id, ordinal: setOrdinal }) => {
    const draft = window.__repforgeWorkoutDraft?.current?.();
    const exercise = draft?.exercises?.[id];
    const set = exercise && Object.values(exercise.sets || {}).find((candidate) => candidate.ordinal === setOrdinal);
    // The render has taken the set: its row reads back, or (layout D) the table's disclosure holds it.
    return !!set && set.completion !== "pending" &&
      !!document.querySelector(`#workout .exercise.is-current [data-editex="${id}"][data-editn="${setOrdinal}"], #workout .exercise.is-current[data-ex="${id}"] [data-ledgermore]`);
  }, { exerciseId, ordinal }, { timeout: 5000 });
}

async function waitForFocusSettled(page) {
  await page.waitForFunction(() => !document.querySelector("#focusTrack.is-settling, #focusDeck.is-swiping"), undefined, { timeout: 5000 });
}

async function readDraftRaw(page) {
  await flushDraftWork(page);
  return page.evaluate(() => window.__repforgeWorkoutDraft?.read?.().raw ?? null);
}

async function readDraft(page) {
  await flushDraftWork(page);
  return page.evaluate(() => window.__repforgeWorkoutDraft?.current?.() ?? null);
}

async function nav(page, view) {
  if (await page.locator("#sessionSummary:not(.hidden)").isVisible()) {
    await page.locator("#sumDone").click();
    await page.locator("#sessionSummary").waitFor({state:"hidden"});
  }
  if (view === "settings") {
    // Profile control lives on Today (hidden during active workout / other tabs).
    // Closing a pushed page also releases its browser entry. The active DOM
    // precedes popstate; saving or reloading must wait for that acknowledgement.
    await settlePushedNavigation(page, async () => {
      await page.evaluate(() => window.__repforgeShowSettings?.());
      await page.waitForSelector(`#settings.view.active`, { timeout: 5000 });
    });
    return;
  }
  // Tab bar is display:none on settings/exercise/onboarding — click via DOM.
  await page.evaluate((v) => {
    document.body.classList.remove("is-settings", "is-exercise", "is-onboarding");
    const b = document.querySelector(`nav button[data-view="${v}"]`);
    if (b) b.click();
  }, view);
  await page.waitForSelector(`#${view}.view.active`, { timeout: 5000 });
  if (view === "program") {
    // Editor is behind the Edit toggle (overview is the default read view).
    const hidden = await page.locator("#programEditorWrap.is-hidden").count();
    if (hidden) await openInstalledEditor(page);
  }
  if (view === "log") {
    // Enter the sole workout route for the simulation.
    const shell = page.locator("#workoutShell:not(.hidden)");
    if (!(await shell.count())) {
      const entered = await page.evaluate(async () => window.__repforgeEnterWorkout?.({}));
      if (entered === false) {
        console.log("    Log navigation diagnostic", await page.evaluate(() => ({
          draft: window.__repforgeWorkoutDraft?.read?.(),
          checkpoint: window.__repforgeWorkoutDraft?.checkpoint?.(),
          recovery: window.__repforgeWorkoutDraft?.recovery?.(),
          day: document.querySelector("#dayTabs button.active")?.dataset.day,
        })));
      }
      await page.waitForSelector("#workoutShell:not(.hidden), #workout", { timeout: 5000 });
    }
  }
}

/** Rename a day from its head; a refused name leaves the sheet open with its reason, and the sheet is closed. */
async function renameEditorDay(page, day, name) {
  await showEditorDay(page, day);
  await page.locator(`#programEditor [data-role="day-name-edit"][data-day="${day}"]`).click();
  await page.locator(`${SHEET}.is-open [data-role="rename-input"]`).fill(name);
  await page.locator(`${SHEET} [data-role="rename-save"]`).click();
  await page.waitForFunction((sheet) => document.querySelector(sheet)?.hidden ||
    !!document.querySelector(`${sheet} #programEditorRenameError`), SHEET, { timeout: 5000 });
  await editorSettled(page);
  if (await page.locator(`${SHEET} #programEditorRenameError`).count()) {
    await page.locator(`${SHEET} [data-review-sheet-close]`).click();
    await page.waitForSelector(SHEET, { state: "hidden", timeout: 5000 });
  }
}

async function applyProgramEditor(page) {
  if (!(await page.locator("#programEditorWrap:not(.is-hidden)").count())) return;
  await applyInstalledEditor(page);
  await page.evaluate(() => {
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden")) window.closeTour?.();
  });
  await page.waitForSelector("#tour", { state: "hidden", timeout: 5000 });
  await page.evaluate(() => window.__repforgeStorage?.flush?.());
}

async function selectDay(page,dayName){
  await page.evaluate(day=>window.__repforgeEnterWorkout({day}),dayName);
  await page.waitForFunction(day=>window.__repforgeWorkoutDraft.current()?.program.dayLabel===day,dayName,{timeout:5000});
}

/** The day-change question is a sheet (OG-6 `today/draft-resume`): "keep" is Cancel, "discard" is Discard unfinished session.
 *  A step that wants to see the question marks the page manual first; this answers it and hands the page back. */
async function answerDiscardQuestion(page,answer){
  try{
    await page.waitForSelector("#draftDiscardSheet.is-open",{timeout:5000});
    await page.locator(answer==="keep"?"#draftDiscardKeep":"#draftDiscardDrop").click();
    if(answer==="keep")await page.locator("#draftDiscardSheet").waitFor({state:"hidden"});
  }finally{page.__manualDiscard=false}
}

async function requestVisibleDay(page,day){
  page.__manualDiscard=true;
  if(await page.locator("#workoutShell").isVisible())await page.locator("#leaveWorkout").click();
  if(!await page.locator("#dayPickSheet").isVisible())await page.locator("#chooseAnotherDay").click();
  // Plan 075 phase 2: the tap on the row is the commit — Confirm is retired.
  await page.locator(`[data-daypick="${day}"]`).click();
}

/** Bulk session-date setup uses the production Session field handler. */
async function setLogDate(page, value) {
  await page.evaluate((v) => {
    const el = document.querySelector("#sessionDate");
    if (!el) throw new Error("#date missing");
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}


async function completeDraftSets(page) {
  await page.evaluate(async () => {
    const draft = window.__repforgeWorkoutDraft?.current?.();
    if (!draft) return;
    for (const exId of draft.exerciseOrder || []) {
      const ex = draft.exercises?.[exId];
      if (!ex) continue;
      for (const setId of ex.setOrder || []) {
        const s = ex.sets?.[setId];
        if (s && (s.completion === 'pending' || typeof s.completion === 'string')) {
          await window.__repforgeWorkoutDraft.dispatch('completeSet', {
            exerciseInstanceId: exId,
            setId,
            completedAt: new Date().toISOString()
          });
        }
      }
    }
  });
}

async function firstDayName(page) {
  return page.locator("#dayTabs button").first().getAttribute("data-day");
}

/* DraftV2 sets are metric-backed: weight and reps are catalog metrics, keyed
   `<exId>_<n>_metric_<metricId>`; RIR stays a set field. */
const WEIGHT_METRIC = "2555c6f170d8805cafa6d16d3fdddbaa";
const REPS_METRIC = "2555c6f170d88072bbf6d9ad3f16ea86";
const SIM_FIELD_METRIC = { load: WEIGHT_METRIC, reps: REPS_METRIC };
/** `<exId>_<n>_load|reps` → the metric field key the workout renders. */
function simFieldKey(key) {
  const match = String(key).match(/^(.+_\d+)_(load|reps)$/);
  return match ? `${match[1]}_metric_${SIM_FIELD_METRIC[match[2]]}` : key;
}

/** Choose the language in Settings' pull-down and wait for the choice itself: the menu closed, the document in that
 *  language and every write flushed (a bare click raced the settings commit and the next draft edit: rule 13). */
async function chooseLang(page, lang) {
  await page.click("#langRow");
  await page.click(`#nativeContextMenu [data-menu-value="${lang}"]`);
  await page.waitForFunction((code) => !document.querySelector("#nativeContextMenu") && document.documentElement.lang.toLowerCase().startsWith(code), lang, { timeout: 10000 });
  await page.evaluate(async () => { await window.__repforgeStorage?.flush?.(); });
}

/** Choose how effort is logged in Settings' pull-down and wait for the row to show it. The choice is saved only after
 *  the menu's closing animation, so a flush straight after the click could run before that save was queued, and the save
 *  then made the next program replacement stale (#797). */
async function chooseEffortLogging(page, mode) {
  const before = await page.textContent("#rirModeDisplay");
  await page.click("#rirModeRow");
  await page.click(`#nativeContextMenu [data-menu-value="${mode}"]`);
  await page.waitForFunction((shown) => !document.querySelector("#nativeContextMenu")
    && document.querySelector("#rirModeDisplay")?.textContent !== shown, before, { timeout: 10000 });
}

async function fillExerciseSets(page, exId, sets, load, reps, rir) {
  await page.evaluate(
    async ({ exId, sets, load, reps, rir, weight, repsMetric }) => {
      const W = window.__repforgeWorkoutDraft;
      // page.evaluate has no deadline of its own: a draft step that never settles once held the whole suite until the
      // runner's 900 s cap (full lane, 2026-10-24, PR ledger). Each step now fails by name after 20 s instead.
      const settle = (promise, step) => Promise.race([promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(`fillExerciseSets: ${step} did not settle in 20 s`)), 20000))]);
      const ex = W?.current?.()?.exercises?.[exId];
      for (let n = 1; n <= sets; n++) {
        const setId = ex?.setOrder?.find((id) => ex.sets[id].ordinal === n);
        if (!setId) continue;
        for (const [metricId, val] of [[weight, load], [repsMetric, reps]]) {
          const result = await settle(W.dispatch("editMetricValue", { exerciseInstanceId: exId, setId, metricId, value: String(val) }), `editMetricValue ${exId}/${setId}`);
          if (result.status !== "applied") throw new Error(`metric edit ${exId}/${setId}: ${result.status}`);
        }
        const effort = await settle(W.dispatch("editSetField", { exerciseInstanceId: exId, setId, field: "rir", value: String(rir) }), `editSetField rir ${exId}/${setId}`);
        if (effort.status !== "applied") throw new Error(`rir edit ${exId}/${setId}: ${effort.status}`);
      }
      await settle(Promise.resolve(W.flush?.()), "flush");
      if (typeof renderWorkout === "function") renderWorkout();
    },
    { exId, sets, load, reps, rir, weight: WEIGHT_METRIC, repsMetric: REPS_METRIC }
  );
  await page.waitForFunction(
    ({ d, id, n, expected, weight, repsMetric }) => {
      try {
        const draft = JSON.parse(localStorage.getItem(d) || "null");
        const exercise = draft?.schemaVersion === 2 ? draft.exercises?.[id] : null;
        const setId = exercise?.setOrder?.find((sid) => exercise.sets[sid].ordinal === n);
        const edited = exercise?.sets?.[setId]?.edited;
        return edited?.metrics?.[weight] === expected.load && edited?.metrics?.[repsMetric] === expected.reps &&
          (edited?.rir != null || edited?.effort != null);
      } catch {
        return false;
      }
    },
    {
      d: DRAFT,
      id: exId,
      n: sets,
      expected: { load: String(load), reps: String(reps), rir: String(rir) },
      weight: WEIGHT_METRIC,
      repsMetric: REPS_METRIC,
    },
    { timeout: 5000 }
  );
}

async function waitForDraftSetCompletion(page, exId, ordinal = 1) {
  await page.waitForFunction(
    ({ d, id, n }) => {
      try {
        const draft = JSON.parse(localStorage.getItem(d) || "null");
        const exercise = draft?.schemaVersion === 2 ? draft.exercises?.[id] : null;
        const setId = exercise?.setOrder?.[n - 1];
        return exercise?.sets?.[setId]?.completion !== "pending";
      } catch {
        return false;
      }
    },
    { d: DRAFT, id: exId, n: ordinal },
    { timeout: 5000 }
  );
}

async function toggleWarmup(page, exId, setNum = 1) {
  await selectFocusExercise(page, exId);
  await page.locator("#workout [data-ex-actions]").click();
  await page.locator("#exActionsWarmupList [data-warm-toggle-set]").nth(setNum-1).click();
  await flushDraftWork(page);
  await page.locator("#exActionsClose").click();
}

async function clickSaveSet(page, key) {
  const [, exId, n] = key.match(/^(.+)_(\d+)$/);
  await selectFocusExercise(page, exId);
  const well = page.locator(`#workout .exercise.is-current [data-save="${key}"]`);
  if (!await well.count()) {
    await openLoggedSets(page);
    await page.locator(`#workout .exercise.is-current [data-editn="${n}"]`).click();
  }
  await well.click();
  await flushDraftWork(page);
}
async function commitDraftSet(page, selector, exId, ordinal = 1) {
  await clickSaveSet(page, `${exId}_${ordinal}`);
  await waitForDraftSetCompletion(page, exId, ordinal);
}

/**
 * Close the session summary a finished workout opens over the app, returning
 * the text it showed. Every save has to go through this: while the summary is
 * up the app underneath is inert, so the next interaction would never land.
 *
 * Closing it ends the session and steps the shell back to Today — which is the
 * point of the screen. This harness logs one session after another on the same
 * day, so it re-opens the workout the way a lifter starting the next one would.
 */
async function dismissSessionSummary(page) {
  // Finish is asynchronous.  Wait for the form's owner to settle before
  // inspecting the overlay; otherwise a summary that is still being built can
  // open over the next action after this helper has already returned.
  await page.waitForFunction(() => {
    const form = document.querySelector("#logForm");
    return !form || form.getAttribute("aria-busy") !== "true";
  }, null, { timeout: 5000 });
  const seen = await page.evaluate(() => {
    const el = document.querySelector("#sessionSummary");
    if (!el || el.classList.contains("hidden")) return null;
    return document.querySelector("#sessionSummaryBody")?.innerText || "";
  });
  if (seen == null) return null;
  await page.evaluate(() => window.__repforgeSessionSummary?.close());
  await page.waitForSelector("#sessionSummary.hidden", { state: "attached", timeout: 5000 });
  await page.evaluate(async () => { await window.__repforgeEnterWorkout({}); });
  await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
  return seen;
}

async function saveWorkout(page, { expectNewRows = true, earlyFinish = false } = {}) {
  const beforeLen = (await getState(page))?.log?.length ?? 0;
  if (earlyFinish) {
    await page.locator("#sessionSheetBtn").click();
    await page.locator("#sessionEarlyFinish").click();
    await page.locator("#sessionEarlyConfirm").click();
    await page.waitForSelector("#sessionSummary:not(.hidden)", { timeout: 8000 });
    return await dismissSessionSummary(page);
  }
  await page.evaluate(async () => {
    if (typeof window.__repforgeSaveWorkout === "function") {
      await window.__repforgeSaveWorkout();
      return;
    }
    document.querySelector("#logForm")?.requestSubmit();
    if (window.__repforgeStorage?.flush) await window.__repforgeStorage.flush();
  });
  if (!expectNewRows) {
    await page.waitForFunction(() => {
      const toast = document.querySelector("#toast");
      return toast && !toast.classList.contains("hidden") && Boolean(toast.textContent?.trim());
    }, undefined, { timeout: 5000 }).catch(() => {});
    return await dismissSessionSummary(page);
  }
  await page.waitForFunction(
    ({ k, len }) => {
      try {
        const s = JSON.parse(localStorage.getItem(k) || "{}");
        if ((s.log?.length ?? 0) > len) return true;
      } catch {
        /* ignore */
      }
      const toast = document.querySelector("#toast:not(.hidden)")?.textContent || "";
      return /saved|salvo|Enter weight/i.test(toast);
    },
    { k: KEY, len: beforeLen },
    { timeout: 8000 }
  );
  return await dismissSessionSummary(page);
}

/** Finish early and report whether the session saved or Finish was refused
 *  (a refused Finish leaves its toast and keeps the workout open). */
async function finishEarlyOrRefused(page) {
  await page.locator("#sessionSheetBtn").click();
  await page.locator("#sessionEarlyFinish").click();
  await page.locator("#sessionEarlyConfirm").click();
  await page.waitForFunction(() => {
    const toast = document.querySelector("#toast");
    return (toast && !toast.classList.contains("hidden") && Boolean(toast.textContent?.trim())) ||
      !document.querySelector("#sessionSummary")?.classList.contains("hidden");
  }, undefined, { timeout: 8000 });
  // The wait above has settled which one it was; a saved session shows no toast, so a second wait would only run out.
  const { saved, toast } = await page.evaluate(() => ({
    saved: !document.querySelector("#sessionSummary")?.classList.contains("hidden"),
    toast: document.querySelector("#toast:not(.hidden)")?.textContent?.trim() || "",
  }));
  if (saved) await dismissSessionSummary(page);
  return { saved, toast };
}

async function finishEarlyWithStorageOutcome(page, { localOk, idbOk }) {
  await page.evaluate(({ localOk, idbOk }) => {
    const adapter = window.RepForgeDurableState?.storageIO;
    if (!adapter || typeof adapter.writeLocal !== "function" || typeof adapter.writeIdb !== "function") {
      throw new Error("durable storage adapter unavailable");
    }
    const writeLocal = adapter.writeLocal.bind(adapter);
    const writeIdb = adapter.writeIdb.bind(adapter);
    adapter.writeLocal = async (...args) => localOk ? writeLocal(...args) : false;
    adapter.writeIdb = async (...args) => idbOk ? writeIdb(...args) : false;
    window.__restoreFinishAdapter = () => {
      adapter.writeLocal = writeLocal;
      adapter.writeIdb = writeIdb;
      delete window.__restoreFinishAdapter;
    };
    window.__repforgeLastWorkoutFinish = null;
  }, { localOk, idbOk });
  await page.locator("#sessionSheetBtn").click();
  await page.locator("#sessionEarlyFinish").click();
  await page.waitForSelector("#sessionEarlyPrompt:not(.hidden)");
  await page.locator("#sessionEarlyConfirm").click();
  await page.waitForFunction(() => window.__repforgeLastWorkoutFinish != null, undefined, { timeout: 15000 });
  return page.evaluate(async () => {
    try {
      return await window.__repforgeLastWorkoutFinish;
    } finally {
      window.__restoreFinishAdapter?.();
    }
  });
}

async function flushStorage(page) {
  await page.evaluate(async () => {
    if (window.__repforgeStorage?.flush) await window.__repforgeStorage.flush();
  });
}

async function saveSettingsAndFlush(page) {
  await nav(page, "settings");
  await page.evaluate(() => document.querySelector("#saveSettings")?.click());
  await flushStorage(page);
}

async function stopRestIfRunning(page) {
  await page.evaluate(() => { if (window.__repforgeRest.state().active) RestDialUi.stopRest(); });
}

async function setWorkoutField(page, selector, value) {
  await page.evaluate(
    ({ selector, value }) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`missing ${selector}`);
      el.value = String(value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    { selector, value }
  );
}

async function setLogDateRaw(page, value) {
  await page.evaluate((v) => {
    const el = document.querySelector("#sessionDate");
    if (!el) throw new Error("#date missing");
    el.setAttribute("type", "text");
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

async function openSessionEditor(page, sid) {
  await nav(page, "history");
  // Re-tapping History on a session page returns to the list (ADR 0023); its page rides out as a moving copy, so
  // read the History surface once that push has ended.
  await page.waitForFunction(() => !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  if (await page.locator(`.session--edit[data-editing="${sid}"]`).count()) return;
  const selectedEdit = page.locator(`[data-history-edit="${sid}"]`);
  if (await selectedEdit.count()) {
    await selectedEdit.click();
    await page.waitForSelector(`.session--edit[data-editing="${sid}"]`, { timeout: 5000 });
    return;
  }
  const back = page.locator("[data-history-back]");
  if (await back.count()) {
    await pressPushedBack(page, "[data-history-back]");
    await page.waitForSelector("#historyCalBtn", { timeout: 5000 });
  }
  const editBtn = page.locator(`[data-edit="${sid}"]`);
  if (!(await editBtn.count())) {
    const day = await page.evaluate((id) => {
      const state = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
      return state.log?.find((row) => String(row.session) === String(id))?.day || "";
    }, sid);
    await page.click("#historySearchBtn");
    await page.fill("#historySearch", day);
  }
  const visibleEdit = page.locator(`[data-edit="${sid}"]`);
  await visibleEdit.waitFor({ state: "visible", timeout: 5000 });
  await visibleEdit.click();
  await page.waitForSelector(`.session--read[data-reading="${sid}"]`, { timeout: 5000 });
  await page.click(`[data-history-edit="${sid}"]`);
  await page.waitForSelector(`.session--edit[data-editing="${sid}"]`, { timeout: 5000 });
}

async function waitForSetting(page, path, value) {
  await page.waitForFunction(
    ({ k, path: p, value: v }) => {
      const s = JSON.parse(localStorage.getItem(k) || "{}");
      return p.split(".").reduce((o, key) => o?.[key], s) === v;
    },
    { k: KEY, path, value },
    { timeout: 5000 }
  );
}

async function getExerciseMeta(page, day) {
  const needSelect = await page.evaluate((d) => {
    if (!document.body.classList.contains("is-workout")) return true;
    const tab = document.querySelector(`#dayTabs button[data-day="${CSS.escape(d)}"]`);
    return !(tab && tab.classList.contains("active"));
  }, day);
  if (needSelect) await selectDay(page, day);
  return page.evaluate((d) => {
    const fl = window.__repforgeFocus?.list?.();
    if (fl && fl.length) {
      return fl.map(ex => ({
        id: ex.id,
        name: ex.name,
        sets: ex.sets || 2,
        min: ex.min != null ? ex.min : 4,
        max: ex.max != null ? ex.max : 8,
      }));
    }
    const raw = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
    const prog = (raw.program || []).filter(ex => ex.day === d);
    if (prog.length) {
      return prog.map(ex => ({
        id: ex.id,
        name: ex.name,
        sets: ex.sets || 2,
        min: ex.min != null ? ex.min : 4,
        max: ex.max != null ? ex.max : 8,
      }));
    }
    return [...document.querySelectorAll("#workout .exercise")].map((article) => {
      let id = article.getAttribute("data-ex");
      return {
        id,
        sets: 2,
        min: 4,
        max: 8,
      };
    });
  }, day);
}


/* A metric-backed set's Finish validation names the load metric's own rule for
   an empty and a non-positive load alike. */
const METRIC_LOAD_TOAST = {
  en: "Enter a valid load: zero or more, within the 1,000 kg limit.",
  pt: "Informe uma carga válida: zero ou mais, dentro do limite de 1.000 kg.",
};
const LOAD_TOAST = {
  en: {
    empty: "Enter a weight before saving the set.",
    invalid: "That isn't a valid weight.",
  },
  pt: {
    empty: "Digite uma carga antes de salvar a série.",
    invalid: "Essa carga não é válida.",
  },
};
const LB_CONV = 2.2046226218;
/** Next representable float above n. Used so near-over-limit cases cannot
 *  round back onto the 1000 kg / 1000*LB boundary. */
function nextAfter(n) {
  const f64 = new Float64Array(1);
  const u64 = new BigUint64Array(f64.buffer);
  f64[0] = n;
  u64[0] += 1n;
  return f64[0];
}
const EXACT_LIMIT_LB = String(1000 * LB_CONV);
const NEAR_OVER_KG = String(nextAfter(1000));
const NEAR_OVER_LB = String(nextAfter(1000 * LB_CONV));

function loadMatches(c, stored) {
  if (stored == null || !Number.isFinite(+stored)) return false;
  if (c.name === "exact-limit") return +stored === 1000;
  return Math.abs(+stored - c.kg) < 1e-6;
}

// Metric-path outcomes that differ from the flat History-edit rules: kg saved.
const METRIC_ACCEPTS = new Map([["non-positive", 0], ["near-over-limit", 1000]]);

function loadCases(unit) {
  return [
    { name: "empty", raw: "", reject: true, empty: true },
    { name: "malformed", raw: "abc", reject: true },
    { name: "malformed-dots", raw: "12.5.5", reject: true },
    { name: "non-positive", raw: "0", reject: true },
    { name: "non-positive-neg", raw: "-50", reject: true },
    { name: "exponent", raw: "1e5", reject: true },
    { name: "comma-decimal", raw: "12,5", reject: false, kg: unit === "lb" ? 12.5 / LB_CONV : 12.5 },
    { name: "exact-limit", raw: unit === "lb" ? EXACT_LIMIT_LB : "1000", reject: false, kg: 1000 },
    { name: "near-over-limit", raw: unit === "lb" ? NEAR_OVER_LB : NEAR_OVER_KG, reject: true },
    { name: "over-limit", raw: unit === "lb" ? "2205" : "1000.01", reject: true },
  ];
}

// test/exercise-catalog.mjs owns the parser's full input table. The browser keeps every input once in en/kg, and in
// pt/lb only the inputs whose limit or conversion depends on the unit, plus one refusal for the Portuguese copy.
const F7_RUNS = [
  { lang: "en", unit: "kg", names: null },
  { lang: "pt", unit: "lb", names: new Set(["malformed", "comma-decimal", "exact-limit", "near-over-limit", "over-limit"]) },
];
// Finish applies the same rule as Save set, so it needs one refusal of each kind and one value that persists.
const F7_FINISH = new Set(["malformed", "over-limit", "comma-decimal"]);

async function hideToast(page) {
  await page.evaluate(() => {
    const el = document.querySelector("#toast");
    if (el) {
      el.classList.add("hidden");
      el.textContent = "";
    }
  });
}

async function readToast(page) {
  await page.waitForFunction(() => {
    const el = document.querySelector("#toast");
    return el && !el.classList.contains("hidden") && (el.textContent || "").trim();
  }, undefined, { timeout: 8000 }).catch(() => {});
  return page.evaluate(() => document.querySelector("#toast:not(.hidden)")?.textContent?.trim() || "");
}

/** The reason a History edit keeps under its row (Plan 064 R3j2); it replaced a toast that faded. */
async function readHistoryReason(page) {
  await page.waitForSelector(".session--edit [data-histedit-error]", { timeout: 2500 }).catch(() => {});
  return page.evaluate(() => document.querySelector(".session--edit [data-histedit-error]")?.textContent?.trim() || "");
}

async function logJson(page) {
  return page.evaluate((k) => {
    try {
      return JSON.stringify(JSON.parse(localStorage.getItem(k) || "{}").log || []);
    } catch {
      return "[]";
    }
  }, KEY);
}

async function resetWorkoutDraft(page) {
  await clearDraftFixture(page);
  await page.evaluate(() => window.__repforgeEnterWorkout?.({}));
}

async function setLangUnit(page, lang, unit) {
  const state = await getState(page);
  state.settings = { ...(state.settings || {}), lang, unit };
  await seedDurableState(page, state);
  await reloadApp(page);
}

async function fillNamed(page, selector, raw) {
  await page.evaluate(({ selector, raw }) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error("missing " + selector);
    el.value = raw;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, { selector, raw });
}

async function seedF7History(page, loadKg = 80) {
  const state = await getState(page);
  const ex = state.program[0];
  const row = {
    session: "f7-edit-seed",
    date: "2026-08-01",
    day: ex.day,
    name: ex.name,
    exerciseId: ex.id,
    set: 1,
    load: loadKg,
    reps: 5,
    rir: 1,
    notes: "",
    created: "2026-08-01T12:00:00.000Z",
    primary: ex.primary,
    secondary: ex.secondary,
  };
  state.log = (state.log || []).filter((r) => r.session !== "f7-edit-seed").concat(row);
  await seedDurableState(page, state);
  await reloadApp(page);
}

async function openF7HistoryEdit(page) {
  await nav(page, "history");
  const editor = page.locator('.session--edit[data-editing="f7-edit-seed"]');
  if (await editor.count()) return;
  const editBtn = page.locator('#sessions [data-edit="f7-edit-seed"]');
  await editBtn.waitFor({ state: "visible", timeout: 5000 });
  await editBtn.click();
  await page.locator('[data-history-edit="f7-edit-seed"]').waitFor({ state: "visible", timeout: 5000 });
  await page.click('[data-history-edit="f7-edit-seed"]');
  await editor.waitFor({ state: "visible", timeout: 5000 });
}

async function cardInfo(page, idx) {
  const id = await page.evaluate(index => window.__repforgeFocus.list()[index]?.id, idx);
  if (!id) throw new Error(`Missing exercise index ${idx}`);
  return cardInfoById(page, id);
}

function isoDateFromWeeksAgo(weeksAgo) {
  const d = new Date();
  d.setDate(d.getDate() - weeksAgo * 7);
  return d.toISOString().slice(0, 10);
}

/** Epley formula — must match app.js e1rm(). */
function e1rm(load, reps) {
  return load > 0 && reps > 0 ? load * (1 + reps / 30) : 0;
}

/** Structural checks on persisted training state. */
function auditLogIntegrity(state) {
  const issues = [];
  if (!state?.program?.length) issues.push("program is empty");
  if (!Array.isArray(state.log)) issues.push("log is not an array");
  const programIds = new Set((state.program || []).map((e) => e.id));
  const seen = new Set();
  for (const row of state.log || []) {
    if (!row.session) issues.push("row missing session id");
    if (!row.date || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) issues.push(`bad date on ${row.session}`);
    if (+row.set < 1) issues.push(`invalid set number on ${row.session}`);
    // Plan 067: zero external load is a valid metric value (a bodyweight or
    // banded-assistance set logs 0 kg of external load); only a negative load
    // is a structural defect.
    if (+row.load < 0 && !row.warmup) issues.push(`non-warmup row with load<0 (${row.session} set ${row.set})`);
    if (row.exerciseId && !programIds.has(row.exerciseId) && !row.name) {
      issues.push(`orphan row without name: ${row.exerciseId}`);
    }
    const key = `${row.session}|${row.exerciseId || row.name}|${row.set}`;
    if (seen.has(key)) issues.push(`duplicate set in session: ${key}`);
    seen.add(key);
  }
  return issues;
}

async function whyInfo(page, id) {
  await selectFocusExercise(page,id);
  await page.locator("#workout .exercise.is-current [data-why]").click();
  const info={rec:await page.locator("#whyTarget").textContent(),body:await page.locator("#whyBody").textContent()};
  await page.locator("#whyClose").click();
  await page.locator("#whySheet").waitFor({state:"hidden"});
  return info;
}

async function cardInfoById(page, exId) {
  await selectFocusExercise(page, exId);
  const card = page.locator("#workout .exercise.is-current");
  const info = await card.evaluate(a => ({
    status: [...a.classList].find(c => /^is-(add|add2|hold|reduce|new|manual)$/.test(c)) || "",
    cue: a.querySelector(".fx-cue")?.textContent || "",
  }));
  if(await card.locator("[data-why]").count())Object.assign(info,await whyInfo(page,exId));
  await page.locator("#workout [data-ex-actions]").click();
  await page.locator("#exActionsSheet.is-open").waitFor({ state: "visible" });
  info.setup = await page.locator("#exActionsSetupText").textContent();
  await page.locator("#exActionsClose").click();
  await page.locator("#exActionsSheet").waitFor({state: "hidden"});
  return info;
}

/** Inject log rows for one exercise, reload, return recommendation card for that exercise. */
async function scenarioRecommendation(page, { day, exId, rows, settingsPatch } = {}) {
  const state = await getState(page);
  // Every recommendation case owns its draft lifecycle. A prior scenario can
  // leave an active DraftV2 with touched suggestions; reloading that draft
  // would make this history-only fixture depend on the previous case.
  await clearDraftFixture(page);
  const merged = {
    ...state,
    settings: { ...state.settings, ...(settingsPatch || {}) },
    log: [...(state.log || []), ...rows],
  };
  await seedDurableState(page, merged);
  await reloadApp(page);
  await nav(page, "log");
  await selectDay(page, day);
  return cardInfoById(page, exId);
}

function scenarioRows({ day, ex, sessions }) {
  return sessions.flatMap(({ date, load, reps, rir, notes = "" }) => {
    const session = `${date}_${day}_scenario_${ex.id}_${load}_${reps}`;
    const created = new Date(`${date}T12:00:00Z`).toISOString();
    return Array.from({ length: ex.sets }, (_, i) => ({
      session,
      date,
      day,
      name: ex.name,
      exerciseId: ex.id,
      set: i + 1,
      load,
      reps,
      rir,
      notes,
      created,
      ...(typeof ex.primary === "string" ? { primary: ex.primary } : {}),
      ...(typeof ex.secondary === "string" ? { secondary: ex.secondary } : {}),
    }));
  });
}

/* Decides every row still awaiting review, stages the candidate, then uses the
   same explicit activation transaction as every other entry route. Each
   decision re-renders the list, so rows are handled one at a time. */
async function reviewAndCommitImport(page) {
  await page.evaluate(() => {
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden")) window.closeTour?.();
  });
  for (let guard = 0; guard < 40; guard++) {
    const acted = await page.evaluate(() => {
      const row = [...document.querySelectorAll("#importRows .improw")].find((r) => r.classList.contains("is-open"));
      if (!row) return false;
      (row.querySelector('[data-imp-act="link"]') || row.querySelector('[data-imp-act="raw"]'))?.click();
      return true;
    });
    if (!acted) break;
  }
  await page.click("#importCommit");
  await page.waitForSelector("#entryActivate", { timeout: 10000 });
  await page.click("#entryActivate");
  // Replacing an active program asks first; the dialog stands where the native confirm did.
  const replace = page.locator("#entryReplaceConfirm");
  if (await replace.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) await replace.click();
  // Activation hands off to its destination view; wait for that, so a later
  // navigation is not overtaken by it.
  await page.waitForFunction(() => !document.querySelector("#onboarding")?.classList.contains("active") &&
    !!document.querySelector("#log.view.active"), undefined, { timeout: 10000 });
}

async function selectFocusExercise(page, exId) {
  const current = await page.locator("#workout .exercise.is-current").getAttribute("data-ex");
  if (current === exId) return;
  await page.locator("#sessionSheetBtn").click();
  await page.locator(`[data-session-map-jump="${exId}"]`).click();
  await page.locator(`#workout .exercise.is-current[data-ex="${exId}"]`).waitFor({ state: "visible" });
}

async function draftSetState(page, key) {
  await flushDraftWork(page);
  return page.evaluate(key => {
    const target = window.__repforgeWorkoutDraft.target(key);
    const draft = window.__repforgeWorkoutDraft.current();
    const set = draft?.exercises[target?.exerciseInstanceId]?.sets[target?.setId];
    if (!set) throw new Error(`Missing draft set ${key}`);
    return { done: set.completion !== "pending", suggested: !Object.values(set.touched).some(Boolean) };
  }, key);
}

// Bulk simulation setup uses the production draft command boundary explicitly.
// Visible input and keyboard behavior is covered by the Focus journeys below.
async function readSimField(page, key) {
  await flushDraftWork(page);
  return page.evaluate(key => {
    const target = window.__repforgeWorkoutDraft.target(key);
    if (!target?.field) throw new Error(`Missing draft field ${key}`);
    const set = window.__repforgeWorkoutDraft.current().exercises[target.exerciseInstanceId].sets[target.setId];
    const value = target.field === "metric" ? set.edited.metrics?.[target.metricId] : set.edited[target.field];
    return String(value ?? "");
  }, simFieldKey(key));
}
async function editSimField(page, key, value) {
  await page.evaluate(async ({key, value}) => {
    const target = window.__repforgeWorkoutDraft.target(key);
    if (!target?.field) throw new Error(`Missing draft target ${key}`);
    const metric = target.field === "metric";
    const metricField = metric && target.metricId === "2555c6f170d8805cafa6d16d3fdddbaa" ? "load" : "reps";
    const result = await window.__repforgeWorkoutDraft.dispatch(metric ? "editMetricValue" : "editSetField", metric
      ? { exerciseInstanceId: target.exerciseInstanceId, setId: target.setId, metricId: target.metricId,
          value: canonicalDraftField(metricField, String(value)) }
      : { exerciseInstanceId: target.exerciseInstanceId, setId: target.setId,
          field: target.field, value: canonicalDraftField(target.field, String(value)) });
    if (result.status !== "applied") throw new Error(`Draft edit failed: ${result.status}`);
    await refreshSuggestions(target.exerciseInstanceId);
    renderWorkout();
  }, {key: simFieldKey(key), value});
}
async function exerciseAction(page, exId, button) {
  await selectFocusExercise(page, exId);
  await page.locator("#workout [data-ex-actions]").click();
  await page.locator("#exActionsSheet.is-open").waitFor({ state: "visible" });
  const willSkip=button==="#exActionSkipBtn"&&await page.evaluate(id=>window.__repforgeWorkoutDraft.current()?.exercises?.[id]?.status!=="skipped",exId);
  await page.locator(button).click();
  if(willSkip){await page.locator('[data-skip-reason="other"]').click();await page.locator("#skipReasonSheet").waitFor({state:"hidden"})}
  await page.locator("#exActionsSheet").waitFor({state: "hidden"});
  await flushDraftWork(page);
}
async function selectEffort(page, key, effort) {
  const [, exId] = key.match(/^(.+)_(\d+)$/);
  await selectFocusExercise(page, exId);
  await page.locator(`#workout .exercise.is-current [data-effspin="${key}"]`).focus();
  await page.keyboard.press("Home");
  await flushDraftWork(page);
  for(let n=0;n<["easy","hard","max"].indexOf(effort);n++) {
    await page.keyboard.press("ArrowRight");await flushDraftWork(page);
  }
}

async function proveRejectedFinishSettings(page, valEx) {
  const valKey = `${valEx.id}_1`;
  await nav(page, "log");
  await selectDay(page, "Day 1");
  await setLogDate(page, "2024-02-29");
  await fillExerciseSets(page, valEx.id, 1, 80, 8, 1);
  await setWorkoutField(page, "#sessionBodyweight", "");
  await setWorkoutField(page, `[data-k="${valKey}_metric_2555c6f170d8805cafa6d16d3fdddbaa"]`, "-9");
  const surviveLog = JSON.stringify((await getState(page)).log);
  const surviveDraft = await readDraftRaw(page);
  await stopRestIfRunning(page);
  await saveWorkout(page, { expectNewRows: false });
  await saveSettingsAndFlush(page);
  await reloadApp(page);
  assert(
    JSON.stringify((await getState(page)).log) === surviveLog,
    "Failed Finish log is unchanged after Settings save, flush, and reload",
    "log drifted after unrelated Settings save",
    "Invalid Finish → Settings save → flush → reload"
  );
  const surviveDraftAfter = await readDraft(page);
  assert(
    surviveDraftAfter?.exercises?.[valEx.id]?.sets?.[surviveDraftAfter.exercises[valEx.id].setOrder[0]]?.edited?.metrics?.["2555c6f170d8805cafa6d16d3fdddbaa"] === "-9",
    "Failed Finish draft survives Settings save, flush, and reload",
    `draft=${JSON.stringify(surviveDraftAfter)}`,
    "Invalid Finish → Settings save → flush → reload → draft still has -9 load"
  );
  void surviveDraft;
}

async function proveSettingsNavigation(page) {
  await nav(page, "log");
  await selectDay(page, "Day 1");
  await page.click("#woDayTitle [data-exopen]");
  await page.waitForSelector("#exercise.view.active");
  await page.waitForFunction(() => history.state?.tauriferRoute?.view === "exercise");
  await page.evaluate(() => {
    const go = history.go.bind(history);
    window.__simHeldTraversal = { requested: false, saved: false, landed: false };
    history.go = delta => {
      window.__simHeldTraversal.requested = true;
      window.__simHeldTraversal.release = () => go(delta);
    };
    addEventListener("popstate", () => { window.__simHeldTraversal.landed = true; }, { once: true });
    document.querySelector("#saveSettings").addEventListener("click", () => {
      window.__simHeldTraversal.saved = true;
    }, { once: true });
  });
  const saving = saveSettingsAndFlush(page);
  await page.waitForFunction(() => window.__simHeldTraversal.requested);
  await page.evaluate(async () => {
    await window.__repforgeStorage.flush();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const savedBeforeArrival = await page.evaluate(() => window.__simHeldTraversal.saved);
  await page.evaluate(() => window.__simHeldTraversal.release());
  await page.waitForFunction(() => window.__simHeldTraversal.landed);
  await saving;
  await page.evaluate(() => { delete history.go; delete window.__simHeldTraversal; });
  assert(!savedBeforeArrival, "Settings save waits for the pushed-page traversal acknowledgement",
    "Save settings ran while history.go was still held", "Exercise → Settings with the browser traversal held");
}

// ---- Bench only (10wh-bench/activate-*): the step of simulation.mjs:7100-7180, repeated. Lines are copied, not rewritten.
const WANT = Number(process.env.BENCH_COUNT || 1), TREE = process.env.BENCH_TREE || "?", TOUCH = process.env.BENCH_TOUCH === "1", SEED = Number(process.env.BENCH_SEED || 0);
const OUT = process.env.BENCH_OUT;
const emit = (row) => console.log("BENCH " + JSON.stringify({ tree: TREE, ...row }));

async function snapshot(page) {
  return page.evaluate(async () => {
    const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return "unreadable"; } };
    const brief = (s) => s && typeof s === "object" ? { rev: s._storageRevision ?? null, onboarded: s.programMeta?.onboarded ?? null, program: s.programMeta?.id ?? null, rows: s.program?.length ?? null, receipt: !!s._storageSetupActivation } : s;
    const idb = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve("open timed out"), 4000), done = (v) => { clearTimeout(timer); resolve(v); };
      try {
        const req = indexedDB.open("repforge");
        req.onerror = () => done("open failed"); req.onblocked = () => done("open blocked");
        req.onsuccess = () => {
          const db = req.result, stores = [...db.objectStoreNames], found = {};
          if (!stores.length) { db.close(); done({ stores }); return; }
          const tx = db.transaction(stores, "readonly");
          for (const name of stores) { const all = tx.objectStore(name).getAll(); all.onsuccess = () => { found[name] = all.result.slice(0, 4).map(brief); }; }
          tx.oncomplete = () => { db.close(); done(found); }; tx.onerror = () => { db.close(); done("read failed"); };
        };
      } catch (error) { done(String(error)); }
    });
    const button = document.querySelector("#entryActivate"), box = button?.getBoundingClientRect();
    const hit = box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    const setup = read("repforge_program_setup_draft_v1");
    return {
      act: window.__act?.slice(-60) ?? null,
      screen: {
        view: document.querySelector(".view.active")?.id ?? null, body: document.body.className,
        step: window.__repforgeEntryState?.()?.step ?? null, heading: document.querySelector("#entryHeading")?.textContent ?? null,
        notices: [...document.querySelectorAll("#onboarding [role=alert], #onboarding [role=status], #onboarding .entry__notice")].map((el) => el.textContent.trim().slice(0, 160)).filter(Boolean).slice(0, 6),
        toast: document.querySelector("#toast:not(.hidden)")?.textContent?.trim() ?? null,
        open: [...document.querySelectorAll(".is-open[id]")].map((el) => el.id),
        button: button ? { disabled: button.disabled, blocked: button.dataset.entryBlocked, box: [box.x, box.y, box.width, box.height].map(Math.round), covered: hit && !button.contains(hit) ? (hit.id || hit.className || hit.tagName) : null } : null,
        reviewBusy: document.querySelector("#entryCandidateReview")?.getAttribute("aria-busy") ?? null,
      },
      storage: { local: brief(read("repforge_v1")), idb, pending: Object.keys(localStorage).filter((k) => k.startsWith("repforge_pending")), setup: setup && { step: setup.state?.step, revision: setup.revision, raw: localStorage.getItem("repforge_program_setup_draft_v1")?.length }, keys: Object.keys(localStorage) },
    };
  });
}
const onboarded = () => JSON.parse(localStorage.getItem("repforge_v1") || "{}").programMeta?.onboarded === true;

async function bench() {

  const browser = await launchChromium();
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
    ...(TOUCH ? { hasTouch: true } : {}),
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype;
    const origFillText = proto.fillText;
    const origStroke = proto.stroke;
    const origFill = proto.fill;
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (type === "2d") this.__rfPaint = { fillText: [], stroke: [], fill: [] };
      return origGetContext.call(this, type, ...rest);
    };
    const bucket = (ctx) => (ctx.canvas.__rfPaint ||= { fillText: [], stroke: [], fill: [] });
    proto.fillText = function (text, x, y, ...rest) {
      bucket(this).fillText.push({ text: String(text), fillStyle: String(this.fillStyle), font: String(this.font) });
      return origFillText.call(this, text, x, y, ...rest);
    };
    proto.stroke = function (...args) {
      bucket(this).stroke.push({ strokeStyle: String(this.strokeStyle) });
      return origStroke.apply(this, args);
    };
    proto.fill = function (...args) {
      bucket(this).fill.push({ fillStyle: String(this.fillStyle) });
      return origFill.apply(this, args);
    };
  });

  let dialogMode = "accept";
  page.on("dialog", async (dialog) => {
    try {
      if (dialogMode === "dismiss") await dialog.dismiss();
      else await dialog.accept();
    } catch {
      /* already handled */
    }
  });
  // The day-change question is a sheet now (OG-6 `today/draft-resume`), not a native confirm. The same mode answers it:
  // "accept" is Discard unfinished session, "dismiss" is Cancel. Where a step needs to look at the question, it answers
  // it itself with answerDiscardQuestion, which holds this watcher off (page.__manualDiscard) until it has answered.
  // The answer is one atomic step in the page: the sheet element is reused, so a waiting locator click aimed at a
  // question that is closing could land on the next question, after a step has taken it over with __manualDiscard.
  const discardWatcher = setInterval(async () => {
    if (page.__manualDiscard) return;
    try {
      await page.evaluate((id) => {
        const sheet = document.querySelector("#draftDiscardSheet.is-open");
        if (sheet && !sheet.hidden) sheet.querySelector(id)?.click();
      }, dialogMode === "dismiss" ? "#draftDiscardKeep" : "#draftDiscardDrop");
    } catch {
      /* the page moved on, or the sheet was already answered */
    }
  }, 60);
  discardWatcher.unref();

  const consoleErrors = [];
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 400)); });
  page.on("pageerror", (err) => consoleErrors.push(String(err).slice(0, 400)));
  page.on("dialog", (dialog) => { page.evaluate((m) => window.__why?.("dialog", m), dialog.message().slice(0, 120)).catch(() => {}); });
  await page.addInitScript(() => {
    window.__act = [];
    window.__why = (reason, detail) => { if (window.__act.length < 400) window.__act.push([Math.round(performance.now()), reason, detail ?? null]); };
    for (const type of ["pointerdown", "pointerup", "click"]) window.addEventListener(type, (event) => {
      const el = event.target;
      window.__why(type, (el?.id ? "#" + el.id : (el?.tagName || "?") + "." + String(el?.className || "").slice(0, 40)) + " < " + (el?.closest?.("button,[role=button],a")?.id || "-"));
    }, { capture: true, passive: true });
  });

  const cdp = TOUCH ? await context.newCDPSession(page) : null;
  let attempts = 0, phase = "boot";
  try {
    await loadApp(page);
    await resetWithSeedProgram(page);
    while (attempts < WANT) {
            try {
        phase = "earlier-scenario";
        if ((await getState(page))?.programMeta?.programDefinition) {
  // Explicit legacy-fixture case for the rejected settings transition.
  await clearDraftFixture(page);
  const setupDraftRaw = await page.evaluate((k) => {
    const raw = JSON.stringify({
      __sessionNotes: "settings onboarding transition draft",
      __contextTouched: { sessionNotes: true },
    });
    localStorage.setItem(k, raw);
    return raw;
  }, DRAFT);
  const setupBeforeFailure = await getState(page);
  const setupFailure = await page.evaluate(async (program) => {
    const io = {
      async writeLocal() { throw new Error("ls fail"); },
      async writeIdb() { throw new Error("idb fail"); },
    };
    return window.__repforgeFinalizeProgramSetup({
      programDefinition: program,
      name: "Rejected replacement",
      answers: { goal: "hypertrophy" },
      destination: "log",
      origin: "settings",
      draftConfirmed: true,
    }, io);
  }, setupBeforeFailure.programMeta.programDefinition);
  const setupAfterFailure = await getState(page);
  const setupDraftAfterFailure = await page.evaluate((k) => localStorage.getItem(k), DRAFT);
  assert(
    !setupFailure.localOk &&
      !setupFailure.idbOk &&
      setupAfterFailure.programMeta.id === setupBeforeFailure.programMeta.id &&
      setupDraftAfterFailure === setupDraftRaw,
    "Rejected Settings onboarding replacement preserves live state and exact draft",
    JSON.stringify({ setupFailure, sameId: setupAfterFailure.programMeta.id === setupBeforeFailure.programMeta.id }),
    "finalizeProgramSetup false/false with active draft"
  );
  const setupAccepted = await page.evaluate((program) => window.__repforgeFinalizeProgramSetup({
    programDefinition: program,
    name: "Accepted replacement",
    answers: { goal: "hypertrophy" },
    destination: "log",
    origin: "settings",
    draftConfirmed: true,
  }), setupBeforeFailure.programMeta.programDefinition);
  await page.evaluate(() => window.__repforgeStorage?.flush?.());
  const setupAfterAccepted = await getState(page);
  assert(
    (setupAccepted.localOk || setupAccepted.idbOk) &&
      setupAfterAccepted.programMeta.id !== setupBeforeFailure.programMeta.id &&
      (await page.evaluate((k) => localStorage.getItem(k), DRAFT)) == null,
    "Accepted Settings onboarding replacement clears the confirmed draft",
    JSON.stringify({ setupAccepted, newId: setupAfterAccepted.programMeta.id }),
    "finalizeProgramSetup accepted with active draft"
  );

        }
        phase = "setup";
  await page.evaluate(() => localStorage.removeItem("repforge_ui_v1"));
  await clearState(page);
  await reloadApp(page, { dismissOnboarding: false });
  await startFromFirstRun(page);
  await driveRecommendOnboarding(page, { days: 3, experience: "first", activate: false });
  const activeBeforeCandidateEdit = await page.evaluate(() => localStorage.getItem("repforge_v1"));
  // Plan 070: the result screen is the review editor; one adjustment there is a
  // candidate edit, and it must land only in the durable setup draft.
  const firstSlot = await page.evaluate(() => window.__repforgeEntryState().result.preview.programDefinition.days
    .find((day) => day.kind === "training").slots[0]);
  const editedSets = firstSlot.prescriptionsByCycle[0].sets.length + 1;
  await page.locator(`#entryReview [data-review-slot="${firstSlot.id}"]`).click();
  await page.waitForSelector("#reviewSheet.is-open [data-review-sets]", { timeout: 8000 });
  await page.locator('#reviewSheet [data-review-sets="1"]').click();
  const setsOf = (definition, slotId) => definition?.days?.flatMap((day) => day.slots || []).find((slot) => slot.id === slotId)
    ?.prescriptionsByCycle?.[0]?.sets?.length;
  // The durable setup draft persists asynchronously behind the storage lock;
  // wait for the durable read the assert below performs, or slow runners
  // observe a stale draft and fail without any product defect.
  await page.waitForFunction(({ k, slotId, want }) => {
    try {
      const slots = JSON.parse(localStorage.getItem(k) || "{}").state?.result?.preview?.programDefinition?.days?.flatMap((day) => day.slots || []);
      return slots?.find((slot) => slot.id === slotId)?.prescriptionsByCycle?.[0]?.sets?.length === want;
    } catch {
      return false;
    }
  }, { k: SETUP_DRAFT, slotId: firstSlot.id, want: editedSets }, { timeout: 10000 });
  await page.locator("#reviewSheet [data-review-done]").click();
  const editState = await page.evaluate(() => ({
    activeRaw: localStorage.getItem("repforge_v1"),
    draft: JSON.parse(localStorage.getItem("repforge_program_setup_draft_v1") || "{}"),
    reviewVisible: !!document.querySelector("#entryReview [data-review-slot]"),
  }));
  assert(
    editState.activeRaw === activeBeforeCandidateEdit &&
      setsOf(editState.draft.state?.result?.preview?.programDefinition, firstSlot.id) === editedSets &&
      editState.reviewVisible,
    "Onboarding review changes only the durable candidate draft",
    JSON.stringify({ sameActive: editState.activeRaw === activeBeforeCandidateEdit, reviewVisible: editState.reviewVisible }),
    "First-run onboarding → review and adjust"
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof window.__repforgeStorage?.flush === "function", { timeout: 10000 });
  // Owner decision on #295 (landing until onboarding), and 2026-10-31 (the
  // landing never changes): a retained setup draft brings the same landing back;
  // the chooser with its resume card is one step from it, never opened by itself.
  await page.waitForSelector("#firstRun:not(.hidden)", { timeout: 10000 });
  const returningLanding = await page.evaluate(() => ({
    build: document.querySelector("#firstRunCreateLabel")?.dataset.i18n || null,
    resume: document.querySelector("#firstRunCreate")?.dataset.entryResume ?? null,
    chooser: !!document.querySelector("#onboarding")?.classList.contains("active"),
  }));
  assert(
    returningLanding.build === "landing.build" && returningLanding.resume === null && !returningLanding.chooser,
    "A retained setup draft returns to the same landing, which does not open the chooser by itself",
    JSON.stringify(returningLanding),
    "Reload with a setup draft and no program"
  );
  await page.click("#firstRunCreate");
  await page.waitForSelector("#onboarding.active", { timeout: 10000 });
  await page.waitForSelector("#entryResumeContinue", { timeout: 10000 });
  await page.click("#entryResumeContinue");
  await page.waitForSelector("#entryActivate", { timeout: 10000 });
  const resumedEdit = await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem("repforge_program_setup_draft_v1") || "{}");
    return {
      activeRaw: localStorage.getItem("repforge_v1"),
      definition: draft.state?.result?.preview?.programDefinition,
      reviewVisible: document.querySelector("#onboarding")?.classList.contains("active"),
    };
  });
  assert(
    resumedEdit.activeRaw === activeBeforeCandidateEdit &&
      setsOf(resumedEdit.definition, firstSlot.id) === editedSets &&
      resumedEdit.reviewVisible,
    "Reload resumes the edited candidate for review without activating it",
    JSON.stringify({ sameActive: resumedEdit.activeRaw === activeBeforeCandidateEdit, reviewVisible: resumedEdit.reviewVisible }),
    "First-run onboarding → review and adjust → reload"
  );
        phase = "press";
        // First of each block: the press lasts until the footer has been replaced. The others: 100 ms, as a finger, at a moment both trees share.
        const held = attempts === 0, delay = held ? 0 : [0, 80, 160, 260, 380, 520, 700][(SEED * 3 + attempts) % 7];
        const button = page.locator("#entryActivate");
        if (delay) await page.waitForTimeout(delay);
        if (TOUCH) await button.click({ trial: true }); else await button.hover();
        const box = await button.boundingBox(), at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const { from, down } = await page.evaluate(() => ({ from: window.__act.length, down: performance.now() }));
        if (TOUCH) await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] }); else await page.mouse.down();
        if (held) await page.waitForFunction((n) => window.__act.slice(n).some((a) => a[1] === "footer"), from, { timeout: 1500 }).catch(() => {});
        else await page.waitForTimeout(100);
        const up = await page.evaluate(() => performance.now());
        if (TOUCH) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); else await page.mouse.up();
        phase = "wait";
        const entered = await page.waitForFunction((n) => window.__act.slice(n).some((a) => a[1] === "enter"), from, { timeout: 2000 }).then(() => true, () => false);
        const act = (await page.evaluate(() => window.__act)).slice(Math.max(0, from - 8));
        const footers = act.filter((a) => a[1] === "footer").map((a) => a[0]);
        const row = { ok: true, touch: TOUCH, held, fromResume: Math.round(down - (act.findLast((a) => a[1] === "render" && a[0] < down)?.[0] ?? NaN)), delay, press: Math.round(up - down), replacedDuringPress: footers.some((f) => f >= down && f <= up), replacedBefore: footers.some((f) => f < down), ignored: !entered, click: act.find((a) => a[1] === "click" && a[0] >= down)?.[2] ?? null };
        if (!entered) {
          row.act = act.slice(0, 16);
          const seen = await snapshot(page);
          row.screen = seen.screen; row.stored = seen.storage.local?.onboarded ?? null;
          await page.click("#entryActivate", { timeout: 5000 });
        }
        await page.waitForFunction(onboarded, undefined, { timeout: 30000 });
        row.secondTap = entered ? null : "stored";
        attempts++;
        emit(row);
        phase = "after";
        await page.evaluate(() => window.__repforgeStorage?.flush?.());
      } catch (error) {
        attempts++;
        const row = { ok: false, touch: TOUCH, phase, error: String(error?.message || error).split("\n")[0], consoleErrors: consoleErrors.slice(-8) };
        try { row.at = await snapshot(page); } catch (e) { row.at = String(e); }
        emit(row);
        break;
      }
    }
  } catch (error) { emit({ ok: false, stalled: false, phase, error: String(error?.stack || error).slice(0, 500) }); }
  clearInterval(discardWatcher);
  emit({ done: true, attempts });
  await browser.close();
}
bench().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
