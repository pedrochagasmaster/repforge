/**
 * Drive the non-onboarding surfaces.
 *
 * Every scenario is self-contained: it starts from the seeded catalog program
 * and navigates to its own subject. The previous tool walked one long-lived
 * page through all 35 screens in order, so a single broken step silently
 * poisoned every frame after it.
 */
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildProgramLab } from "../build-programlab.mjs";
import { maybeStartLocalPreview } from "../local-preview.mjs";
import { catalogState, directionDState, emptyEntryState, lifterExerciseNote, localeState, pastZeroState, portugueseLifterState } from "./fixtures.mjs";
import { CAPTURE_NOW, dismissChrome, LOG_DRAFT, replayGuide, seed, settle, settled, sleep } from "./session.mjs";
import { definitionSlot, installGeneratedProgram, isWeightRepsSlot, metricLogRow } from "../../test/fixtures/history-metric-rows.mjs";
import { finishEarly } from "../../test/fixtures/focus-workout.mjs";
import { fakeRelay, sealHandoff } from "../../test/fixtures/relay-handoff.mjs";
import { savedAfterLeadSessions, savedWarmupSession } from "../../test/fixtures/prelude-sessions.mjs";
import { openShelfField } from "../../test/browser.mjs";
import { DIRECTION_D_CANONICAL_ID_BY_LEGACY_ID } from "./direction-d-canonical-fixture.generated.mjs";

const WHY_DATA = new URL("../../plans/067/data/", import.meta.url);
const WHY_GYM = JSON.parse(readFileSync(new URL("gym.json", WHY_DATA), "utf8"));
const WHY_OBSERVATIONS = JSON.parse(readFileSync(new URL("programs.json", WHY_DATA), "utf8"));
const WHY_CATALOG = JSON.parse(readFileSync(new URL("app_file.json", WHY_DATA), "utf8"));
const WHY_OBSERVED_IDS = [...new Set(Object.values(WHY_OBSERVATIONS).flatMap((program) =>
  program.days.flatMap((day) => day.exercises.map((entry) => entry.exerciseId))))];
const WHY_REQUEST = {
  goal: "hypertrophy", experience: "intermediate", daysPerWeek: 4, timeCeilingMinutes: 90,
  gymProfile: { equipmentIds: WHY_GYM.equipment.map((entry) => entry.equipmentId) },
  competencyAnswers: {
    pullups10: null, pullups5: null, pushups15: null, inclineBarbell10: null,
    overheadPress10: null, bodyweightDips10: null, benchPress10: null,
  },
  movementConfirmations: Object.fromEntries(WHY_OBSERVED_IDS.map((id) =>
    [id, [...WHY_CATALOG.exercises.find((entry) => entry.id === id).preconditions]])),
  emphasisMuscleIds: [], deprioritizedMuscleIds: [], excludedExerciseIds: [], excludedMuscleIds: [],
  preferredExerciseIds: [], split: "auto", periodization: "static", cycles: 7, deloadCycles: [],
};

export function stabilizeShareUrlForCapture(value) {
  const url = new URL(String(value));
  if (/^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(url.hostname)) {
    url.protocol = "http:";
    url.host = "localhost:8765";
  }
  return url.href;
}

async function stabilizeShareLink(page) {
  await page.waitForFunction(() => {
    const link = document.querySelector("#shareSetupLink");
    return ("value" in (link || {}) ? link.value : link?.textContent || "").startsWith("http");
  }, undefined, { timeout: 20000 });
  const link = page.locator("#shareSetupLink");
  const value = await link.evaluate(node => "value" in node ? node.value : node.textContent);
  const stable = stabilizeShareUrlForCapture(value);
  await link.evaluate((node, next) => {
    if ("value" in node) node.value = next;
    else node.textContent = next;
  }, stable);
}

function isoDaysAgo(n) {
  const date = new Date(Date.parse(CAPTURE_NOW));
  date.setUTCDate(date.getUTCDate() - n);
  return date.toISOString().slice(0, 10);
}

async function assertGlossaryViewport(page, label) {
  const bounds = await page.locator("#glossary").evaluate(node => {
    const rect = node.getBoundingClientRect();
    const close = node.querySelector(".glossary__close").getBoundingClientRect();
    return {
      left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
      closeLeft: close.left, closeRight: close.right, closeTop: close.top, closeBottom: close.bottom,
      viewportWidth: document.documentElement.clientWidth,
      viewportHeight: document.documentElement.clientHeight,
    };
  });
  if (bounds.left < 0 || bounds.right > bounds.viewportWidth || bounds.top < 0 || bounds.bottom > bounds.viewportHeight
    || bounds.closeLeft < 0 || bounds.closeRight > bounds.viewportWidth
    || bounds.closeTop < 0 || bounds.closeBottom > bounds.viewportHeight) {
    throw new Error(`${label} glossary or close control escapes the viewport: ${JSON.stringify(bounds)}`);
  }
}

async function withExternalTextScale(page, verify) {
  const inlineFontSize = await page.evaluate(() => {
    const root = document.documentElement;
    const value = root.style.fontSize;
    root.style.removeProperty("font-size");
    const style = document.createElement("style");
    style.id = "plan058-external-text-scale-proof";
    style.textContent = "html { font-size: 32px !important; }";
    document.head.append(style);
    return value;
  });
  try {
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const rootScale = await page.evaluate(() => ({
      fontSize: getComputedStyle(document.documentElement).fontSize,
      inlineFontSize: document.documentElement.style.fontSize,
    }));
    if (rootScale.fontSize !== "32px" || rootScale.inlineFontSize !== "") {
      throw new Error(`External text-scale fixture did not produce a 32px root without inline sizing: ${JSON.stringify(rootScale)}`);
    }
    await verify();
  } finally {
    await page.evaluate((fontSize) => {
      document.getElementById("plan058-external-text-scale-proof")?.remove();
      if (fontSize) document.documentElement.style.fontSize = fontSize;
    }, inlineFontSize);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
}

async function assertDockFitsExternalTextScale(page) {
  await withExternalTextScale(page, async () => {
    const layout = await page.evaluate(() => {
      const root = document.documentElement;
      const nav = document.querySelector("nav");
      if (!nav) return { error: "the production dock is missing" };
      const navRect = nav.getBoundingClientRect();
      const labels = [...nav.querySelectorAll(":scope > button")].map((button) => {
        const label = button.querySelector("[data-i18n]");
        const buttonRect = button.getBoundingClientRect();
        const labelRect = label?.getBoundingClientRect();
        const range = document.createRange();
        if (label) range.selectNodeContents(label);
        const textRects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
        return {
          view: button.dataset.view,
          text: label?.textContent.trim() || "",
          size: label ? parseFloat(getComputedStyle(label).fontSize) : 0,
          visible: buttonRect.width > 0 && buttonRect.height > 0 && getComputedStyle(button).display !== "none",
          fits: !!label && label.scrollWidth <= label.clientWidth + 1
            && textRects.length > 0 && textRects.every((rect) => rect.left >= labelRect.left - 1
              && rect.right <= labelRect.right + 1 && rect.top >= buttonRect.top - 1 && rect.bottom <= buttonRect.bottom + 1),
          rect: { left: buttonRect.left, right: buttonRect.right, top: buttonRect.top, bottom: buttonRect.bottom },
        };
      });
      const columns = getComputedStyle(nav).gridTemplateColumns.trim().split(/\s+/).length;
      const overlap = labels.some((label, index) => labels.slice(index + 1).some((other) =>
        label.rect.left < other.rect.right - 1 && other.rect.left < label.rect.right - 1
        && label.rect.top < other.rect.bottom - 1 && other.rect.top < label.rect.bottom - 1));
      const lang = root.lang.toLowerCase();
      const expectedLabels = lang.startsWith("pt")
        ? ["Hoje", "Progresso", "Histórico", "Treino"]
        : ["Today", "Progress", "History", "Program"];
      return {
        rootFontSize: getComputedStyle(root).fontSize,
        rootInlineFontSize: root.style.fontSize,
        columns,
        rows: new Set(labels.map((label) => Math.round(label.rect.top))).size,
        height: navRect.height,
        expectedLabels,
        labels,
        overlap,
        dockInViewport: navRect.left >= 0 && navRect.right <= root.clientWidth
          && navRect.top >= 0 && navRect.bottom <= root.clientHeight,
      };
    });
    if (layout.error || layout.rootFontSize !== "32px" || layout.rootInlineFontSize !== ""
      || layout.columns !== 4 || layout.rows !== 1 || Math.abs(layout.height - 62) > 0.5 || layout.labels.length !== 4
      || layout.labels.some((label, index) => !label.visible || !label.fits || label.size > 14.3 || label.text !== layout.expectedLabels[index])
      || layout.overlap || !layout.dockInViewport) {
      throw new Error(`The production dock does not keep one row of capped labels for an external 32px root font: ${JSON.stringify(layout)}`);
    }
  });
}

async function assertTodayExerciseFitsExternalTextScale(page) {
  await withExternalTextScale(page, async () => {
    await page.evaluate(() => {
      const row = document.querySelector(".rxrow");
      const dock = document.querySelector("nav");
      if (!row || !dock) throw new Error("Today external-scale proof is missing the exercise row or dock");
      const rowBottom = row.getBoundingClientRect().bottom;
      const dockTop = dock.getBoundingClientRect().top;
      window.scrollTo({ top: window.scrollY + Math.max(0, Math.ceil(rowBottom - dockTop + 8)), behavior: "instant" });
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const clearance = await page.evaluate(() => {
      const root = document.documentElement;
      const row = document.querySelector(".rxrow");
      const name = row?.querySelector(".rxrow__name");
      const value = row?.querySelector(".rxrow__target");
      const dock = document.querySelector("nav");
      if (!row || !name || !value || !dock) return { error: "Today row, value, or dock is missing" };
      const style = getComputedStyle(name);
      const nameRect = name.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(name);
      const textRects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
      const rowRect = row.getBoundingClientRect();
      const valueRect = value.getBoundingClientRect();
      const dockRect = dock.getBoundingClientRect();
      return {
        rootFontSize: getComputedStyle(root).fontSize,
        rootInlineFontSize: root.style.fontSize,
        name: name.textContent.trim(),
        whiteSpace: style.whiteSpace,
        textOverflow: style.textOverflow,
        nameFits: name.scrollWidth <= name.clientWidth + 1 && textRects.length > 0
          && textRects.every((rect) => rect.left >= nameRect.left - 1 && rect.right <= nameRect.right + 1
            && rect.top >= nameRect.top - 1 && rect.bottom <= nameRect.bottom + 1),
        rowTop: rowRect.top,
        rowBottom: rowRect.bottom,
        valueBottom: valueRect.bottom,
        dockTop: dockRect.top,
      };
    });
    if (clearance.error || clearance.rootFontSize !== "32px" || clearance.rootInlineFontSize !== ""
      || !clearance.name || clearance.whiteSpace !== "normal" || clearance.textOverflow === "ellipsis"
      || !clearance.nameFits || clearance.rowTop < 0 || clearance.rowBottom > clearance.dockTop - 8
      || clearance.valueBottom > clearance.dockTop - 8) {
      throw new Error(`The Today exercise row does not reflow for an external 32px root font: ${JSON.stringify(clearance)}`);
    }
  });
}

async function assertLibraryTabsFitExternalTextScale(page) {
  await withExternalTextScale(page, async () => {
    const layout = await page.evaluate(() => {
      const bar = document.querySelector("#library #libTabs");
      const header = document.querySelector("#library .exview-head");
      if (!bar || !header) return { error: "the production library tabs or header are missing" };
      const barRect = bar.getBoundingClientRect();
      const headerItems = ["#libBack", "#libTitle", "#libClose"].map((selector) => {
        const element = document.querySelector(selector);
        const rect = element?.getBoundingClientRect();
        const range = document.createRange();
        if (element) range.selectNodeContents(element);
        const textRects = [...range.getClientRects()].filter((item) => item.width > 0 && item.height > 0);
        return {
          selector,
          visible: !!element && rect.width > 0 && rect.height > 0,
          fits: !!element && element.scrollWidth <= element.clientWidth + 1 && textRects.length > 0
            && textRects.every((item) => item.left >= rect.left - 1 && item.right <= rect.right + 1
              && item.top >= rect.top - 1 && item.bottom <= rect.bottom + 1),
          rect: rect && { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
        };
      });
      const headerOverlap = headerItems.some((item, index) => headerItems.slice(index + 1).some((other) =>
        item.rect && other.rect && item.rect.left < other.rect.right - 1 && item.rect.right > other.rect.left + 1
        && item.rect.top < other.rect.bottom - 1 && item.rect.bottom > other.rect.top + 1));
      const tabs = [...bar.querySelectorAll(".picktab")].map((tab) => {
        const rect = tab.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(tab);
        const textRects = [...range.getClientRects()].filter((item) => item.width > 0 && item.height > 0);
        return {
          text: tab.textContent.trim(),
          rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
          fits: tab.scrollWidth <= tab.clientWidth + 1 && textRects.length > 0
            && textRects.every((item) => item.left >= rect.left - 1 && item.right <= rect.right + 1
              && item.top >= rect.top - 1 && item.bottom <= rect.bottom + 1),
        };
      });
      const rows = [...new Set(tabs.map((tab) => Math.round(tab.rect.top)))];
      const overlap = tabs.some((tab, index) => tabs.slice(index + 1).some((other) =>
        tab.rect.left < other.rect.right - 1 && other.rect.left < tab.rect.right - 1
        && tab.rect.top < other.rect.bottom - 1 && other.rect.top < tab.rect.bottom - 1));
      return {
        rootFontSize: getComputedStyle(document.documentElement).fontSize,
        rootInlineFontSize: document.documentElement.style.fontSize,
        headerDisplay: getComputedStyle(header).display,
        headerItems,
        headerOverlap,
        flexWrap: getComputedStyle(bar).flexWrap,
        barInViewport: barRect.left >= 0 && barRect.right <= document.documentElement.clientWidth,
        tabs,
        rows,
        overlap,
      };
    });
    if (layout.error || layout.rootFontSize !== "32px" || layout.rootInlineFontSize !== ""
      || layout.headerDisplay !== "grid" || layout.headerItems.some((item) => !item.visible || !item.fits)
      || layout.headerOverlap
      || layout.flexWrap !== "wrap" || layout.tabs.length !== 3 || layout.rows.length < 2
      || layout.tabs.some((tab) => !tab.fits) || layout.overlap || !layout.barInViewport) {
      throw new Error(`The library tabs do not reflow for an external 32px root font: ${JSON.stringify(layout)}`);
    }
  });
}

/** #317: a squat slot's chosen alternates, 45° leg press then hack squat. */
const SQUAT_ALTERNATES = Object.freeze(["1a25c6f170d88079a926dde776766181", "1a25c6f170d88008a9adde9f71881c36"]);
/** Catalog states built on the Direction D fixture; each R3 sub-slice adds its own. */
const D_FIXTURE_STATES = new Set([
  "workout/focus", "workout/focus-glossary", "workout/correction", // R3c
  "workout/focus-timed-hold", "workout/focus-carry", "workout/focus-time-distance", "workout/focus-mixed-swap", // time and distance columns
  "library/exercise-detail-suggested", // refinement A1: an Adaptive lift, so the detail has a weight and its Why link
  "workout/logged-sets", // #517: the logged sets shown in place, the rest running
  "workout/logged-sets-folded", // #517: a banner shortens the window and the oldest logged set folds
  "workout/deload-week", // Plan 072 S4: the deload cue in Focus
  "workout/session", "workout/early-finish", "workout/rest-overrun-finish", "workout/exercise-note", "workout/warmup-actions", // R3d
  "workout/exercise-note-line", // the exercise note on the card (owner, 2026-11-05)
  "workout/max-set-prompt", "workout/max-set-recheck", "workout/max-set-guess", "workout/max-set-active", "workout/max-set-result", // Plan 077 PR 3
  "workout/effort-stage-a", "workout/effort-stage-b", "workout/effort-menu", "workout/stage-tip", // Plan 077 PR 2
  "workout/reorder", "workout/skipped-actions", "workout/substituted-actions", // R3d
  "workout/exercise-actions", // R3x: the redrawn sheet, on the lifter the drawing shows
  "workout/swap-alternates", // #317: the swap picker leads with the squat slot's alternates
  "workout/abandon", "workout/swap-reason", // Plan 071 §10: end-without-saving and the swap reason chips
  "history/list", "history/list-scrolled", "history/session", "history/session-share", "history/edit-dirty", "history/edit-invalid", // R3j, R3j2
  "program/overview", // R3k
  "today/estimate-info",
  "today/done", // R3x: the finished day, on the lifter whose Monday session is in the log
  "today/deload-week", // Plan 072 S4: the deload cue in Today
  "today/draft-resume", // R3b2: the unfinished-session band, on the same lifter as Today
  "today/in-progress", // Option A (owner, 2026-10-23): the live card and each lift's state, on the same lifter
  "progress/minibar", "history/minibar-rest", "program/minibar-rest-done", // the mini bar (owner addendum, 2026-10-23)
  "progress/overview", "progress/overview-baseline", "progress/overview-action", "progress/exercise-chart", // R3i
  "progress/strength", "progress/strength-current-block", "progress/strength-all-history", // R3i
  "progress/strength-comparison", "progress/strength-sparse", // R3i
]);
/**
 * Direction D states that show the lifter before the day's session is saved.
 * The review page's "today" session is part of the fixture log (the summary
 * states draw it), so Today's states read the log as it stood that morning.
 */
const DIRECTION_D_BEFORE_SESSION = new Set([
  "today/skipped", "today/context-menu", "today/ready", "today/dock-viewer", "today/ready-scrolled", "today/day-picker", "today/rest-bar", "today/draft-resume",
  "today/in-progress", "progress/minibar", "history/minibar-rest", "program/minibar-rest-done",
  // Plan 086 slice 3: a trainer's program update over the same Today.
  "today/relay-update", "today/relay-update-new", "today/relay-update-length", "today/relay-update-deload", "today/relay-update-no-deload", "today/relay-update-shorter", "today/relay-update-draft", "today/relay-update-unavailable", "today/relay-update-expired", "today/relay-update-newer",
  // Plan 086 slice 4: the same lifter, whose program came from a trainer, sending their sessions.
  "today/relay-send-card", "today/relay-send", "today/relay-send-ready", "today/relay-send-too-many", "today/relay-send-unavailable", "today/relay-send-nothing",
  "workout/why-this-weight", "workout/why-in-session",
  "workout/fatigue", // owner, 2026-11-06: the fatigue banner on the day two lifts did worse than the session before
  "workout/rest-running", "workout/rest-done", "workout/rest-sheet", "workout/rest-sheet-idle",
]);
function directionDBeforeSession() {
  const state = directionDState();
  const today = CAPTURE_NOW.slice(0, 10);
  state.log = state.log.filter((row) => String(row.date) < today);
  return state;
}

/**
 * The Direction D summary states each show one session of the fixture lifter. The log is cut at that
 * session's date, so the summary reads the evidence the lifter had when it was saved, and the scenario
 * opens the summary through the same build/open seam the finish path uses.
 */
export const DIRECTION_D_SUMMARY_SESSION = Object.freeze({
  "session/summary": "dd-2026-08-31-day1",
  "session/summary-finding": "dd-2026-08-31-day1",
  "session/summary-profile": "dd-2026-08-31-day1",
  "session/summary-maintained": "dd-2026-08-26-day2",
  "session/summary-declined": "dd-2026-08-28-day3",
  "session/summary-first": "dd-2026-08-12-day2-mixed",
  "session/summary-lifts": "dd-2026-08-31-day1",
  "session/summary-share": "dd-2026-08-31-day1",
  "session/summary-share-photo": "dd-2026-08-31-day1",
  "session/summary-share-edit": "dd-2026-08-31-day1",
  "session/summary-share-line": "dd-2026-08-31-day1",
  "session/summary-backup": "dd-2026-08-31-day1",
});
/* The lifter backed up that morning, so the finish screen offers no backup copy (Packet E); only
   session/summary-backup draws the screen with a copy due. */
function directionDThroughSession(sessionId, { backupDue = false } = {}) {
  const state = directionDState();
  const date = state.log.find((row) => row.session === sessionId)?.date;
  if (!date) throw new Error(`The Direction D fixture has no session ${sessionId}`);
  state.log = state.log.filter((row) => String(row.date) <= date);
  state.settings.lastExport = backupDue ? "" : `${date}T00:00:00.000Z`;
  return state;
}

/**
 * States the review page draws on an earlier day of the same block (OG-6 round
 * 2): the lifter has fewer sessions then, so Progress shows its baseline,
 * snapshot and comparison shapes. The drawing's days shift by -21 like the
 * rest of the fixture: end of week 1 (Sun 16 Aug), the Monday after it (17
 * Aug, week 2) and Wednesday 19 Aug. `APP_CLOCK` is the capture clock for the
 * state; `APP_ASOF` is the last day of the log the lifter has by then.
 */
export const APP_CLOCK = {
  "today/deload-week": CAPTURE_NOW,
  "workout/deload-week": CAPTURE_NOW,
  "progress/overview-baseline": "2026-08-17T12:00:00.000Z",
  "progress/strength-comparison": "2026-08-19T12:00:00.000Z",
  "progress/strength-sparse": "2026-08-16T12:00:00.000Z",
};
const APP_ASOF = {
  "progress/overview-baseline": "2026-08-16",
  "progress/strength-comparison": "2026-08-19",
  "progress/strength-sparse": "2026-08-16",
};

/** Plan 077 PR 2: the effort stage each state is drawn in (OD-4), and for the stage tip a lifter whose last workouts
 *  were logged with words they chose (OD-6). */
const EFFORT_STAGE_STATES = Object.freeze({
  "workout/focus-glossary": { rirMode: "effort" },
  "workout/effort-stage-a": { rirMode: "effort" },
  "workout/effort-stage-b": { rirMode: "numeric" },
  "workout/effort-menu": { rirMode: "effort" },
  "workout/stage-tip": { rirMode: "effort" },
  // Profile and last-rep question on a lifter who logged numbers and took test sets.
  "progress/overview-profile": { rirMode: "numeric" },
  "progress/overview-profile-first": { rirMode: "numeric" },
  "workout/last-rep-slow": { rirMode: "numeric" },
});
/** Two test sets on the lifter's newest session, on its first two exercises: the guess beside a set to failure. */
function withTestSets(log) {
  const work = log.filter((row) => !row.warmup);
  const newest = [...work].sort((a, b) => String(b.created).localeCompare(String(a.created)))[0];
  const session = work.filter((row) => row.session === newest.session);
  // Test sets are never offered on the big barbell lifts (OD-11), so the fixture takes them on the others.
  const lifts = [...new Map(session.filter((row) => !/squat|bench|deadlift/i.test(row.name || "")).map((row) => [row.name, row])).values()].slice(0, 2);
  const tests = lifts.map((row, i) => ({ ...row, set: Math.max(...session.filter((x) => x.name === row.name).map((x) => Number(x.set) || 0)) + 1,
    ...(Number.isInteger(row.setIndex) ? { setIndex: Math.max(...session.filter((x) => x.name === row.name).map((x) => x.setIndex)) + 1 } : {}),
    rir: 0, effortSource: "failure",
    calibration: { v: 1, predictedReps: Math.max(1, (Number(row.reps) || 10) + (i ? 1 : -2)), predictionEdited: false, prefillBasis: "reps_rir" } }));
  // A lifter's RIR moves from set to set and session to session, so the sets that agree are not a trivial 100 %.
  const sessions = [...new Set(log.map((row) => row.session))];
  const varied = (row) => ({ ...row, effortSource: "rir", rir: (sessions.indexOf(row.session) + (Number(row.set) || 0) * 2) % 3 });
  return [...log.map((row) => row.warmup ? row : varied(row)), ...tests];
}
function effortStageState(key, lang) {
  // Today's states read the log as it stood that morning (DIRECTION_D_BEFORE_SESSION's rule).
  const drawn = localeState(key.startsWith("today/") ? directionDBeforeSession() : directionDState(), lang);
  drawn.settings = { ...drawn.settings, ...EFFORT_STAGE_STATES[key] };
  if (key === "workout/stage-tip") drawn.log = drawn.log.map((row) => row.warmup ? row : { ...row, effortSource: "effort" });
  if (key === "workout/last-rep-slow") drawn.log = withTestSets(drawn.log);
  if (key === "progress/overview-profile" || key === "progress/overview-profile-first") {
    // Two exposures in one ISO week: a real history-backed target, before a
    // week pair or a month exists. The full profile also has an opening record.
    const sessions = [...new Set(drawn.log.map(row => row.session))].slice(0, 2);
    drawn.log = drawn.log.filter(row => sessions.includes(row.session)).map(row => {
      const date=sessions.indexOf(row.session)===0?"2026-08-10":"2026-08-13";
      return {...row,date,created:`${date}T12:00:00.000Z`};
    });
    if(key === "progress/overview-profile")drawn.log[0].startingLoad={v:1,openingKg:80,basis:"typed",ramps:0,version:"priors@079.1"};
  }
  return drawn;
}

function wellTailoredProfileState(lang) {
  const drawn=localeState(directionDState(),lang);
  const day=drawn.programMeta.programDefinition.days.find(day=>day.name==="Day 2");
  const chosen=day.slots.filter(slot=>!/Romanian deadlift/i.test(slot.displayName||""))
    .map((slot,index)=>({...slot,order:index+1}));
  const ids=new Set(chosen.map(slot=>slot.id));
  drawn.program=drawn.program.filter(row=>ids.has(row.id)).map((row,index)=>({...row,order:index+1}));
  drawn.customExercises=[];
  if(drawn.program.length!==4)throw new Error("well-tailored profile needs four supported lifts");
  // One authored workout, repeated at the lifter's pace. Keep its canonical
  // slots and prescriptions; other days become rest instead of hidden lifts.
  drawn.programMeta.programDefinition.days=drawn.programMeta.programDefinition.days.map(item=>
    item.id===day.id?{...item,slots:chosen}:{...item,kind:"rest",slots:[]});
  drawn.programMeta.daysPerWeek=1;
  drawn.programMeta.started=isoDaysAgo(95);
  const loads=drawn.program.map(ex=>drawn.log.find(row=>row.exerciseId===ex.id&&row.load>0)?.load);
  if(loads.some(load=>!Number.isFinite(load)))throw new Error("well-tailored profile lacks a saved working load");
  drawn.log=Array.from({length:48},(_,i)=>drawn.program.flatMap((ex,index)=>{
    const date=isoDaysAgo(95-i*2),session=`profile-tailored-${i}`;
    const rows=[1,2,3].map(set=>metricLogRow(drawn.programMeta,ex,{
      session,date,set,load:loads[index],reps:12-set,rir:2,extra:{effortSource:"rir"}}));
    // Two checks per workout, separated by weeks, on these eligible lifts.
    if([8,24,40].map(n=>n+(index<2?0:4)).includes(i))rows.push(metricLogRow(drawn.programMeta,ex,{
      session,date,set:4,load:loads[index],reps:8,rir:0,
      extra:{effortSource:"failure",calibration:{v:1,predictedReps:8,predictionEdited:true,prefillBasis:"reps"}}}));
    return rows;
  })).flat();
  return drawn;
}

function profileFinishState(event,lang){
  const state=localeState(directionDState(),lang);
  const candidates=state.program.filter(ex=>isWeightRepsSlot(definitionSlot(state.programMeta,ex)));
  const day=candidates[0].day;
  state.program=candidates.filter(ex=>ex.day===day).slice(0,4);
  if(state.program.length!==4)throw new Error("profile finish requires four comparable lifts");
  state.program=[state.program[1],state.program[2],state.program[3],state.program[0]];
  state.log=[];
  // Backed up at the capture moment, so the finish screen offers no backup copy (Packet E).
  state.settings.lastExport=CAPTURE_NOW;
  const date=age=>new Date(Date.parse(CAPTURE_NOW)-age*864e5).toISOString().slice(0,10);
  for(const [index,ex] of state.program.entries()){
    const featured=index===2,ages=featured&&event==="solid"?[3]:Array.from({length:15},(_,i)=>45-i*3);
    for(const age of [...ages,0]){
      const session=age?`profile-finish-${age}`:"profile-finish-saved";
      for(let set=1;set<=(age?5:3);set++)state.log.push(metricLogRow(state.programMeta,ex,{session,date:date(age),set,load:35+index*5,reps:11,rir:2,extra:{effortSource:"rir"}}));
      const check=(!featured&&event!=="agreeing"&&[45,30,15].includes(age))||(!featured&&event==="agreeing"&&age===30)||(featured&&((event==="checked"&&age===0)||(event==="agreeing"&&[30,15,0].includes(age))));
      if(check){if(!age)state.log.pop();state.log.push(metricLogRow(state.programMeta,ex,{session,date:date(age),set:age?6:3,load:35+index*5,reps:age===15?11:12,rir:0,
        extra:{effortSource:"failure",calibration:{v:1,predictedReps:age===15?10:12,predictionEdited:false,prefillBasis:"reps_rir"}}}));}
    }
  }
  return state;
}
/** A Portuguese frame draws what a Portuguese lifter's device holds (see portugueseLifterState). */
export function appState(key, lang) {
  const state = appStateFor(key, lang);
  return relaySendFixture(key, lang === "pt" ? portugueseLifterState(state) : state);
}
/**
 * Plan 086 slice 4. The catalog lifter's program came from a trainer, Rafael Lima, and this block's sessions carry
 * its block id, as every program started from a handoff does. About ten sessions are waiting since the last send. The
 * "too many" state is a first send with 134 waiting (short older sessions fill the count), and "nothing" has the
 * newest session already sent, in a link created the day the catalog draws.
 */
const RELAY_SEND_STATES = new Set(["today/relay-send-card", "program/relay-send-row", "today/relay-send", "today/relay-send-ready",
  "today/relay-send-too-many", "today/relay-send-unavailable", "today/relay-send-nothing"]);
function relaySendFixture(key, state) {
  if (!RELAY_SEND_STATES.has(key)) return state;
  const meta = state.programMeta, blockId = "block_catalog-trainer-program";
  meta.blockId = blockId;
  meta.trainer = { displayName: "Rafael Lima", registration: "CREF 012345-G/SP" };
  const first = new Map();
  for (const row of state.log) {
    if (String(row.date) < meta.started) continue;
    row.blockId = blockId;
    if (!first.has(row.session)) first.set(row.session, row.created);
  }
  const completed = [...first.values()].sort((left, right) => Date.parse(left) - Date.parse(right));
  if (key === "today/relay-send-too-many") {
    const template = state.log.filter((row) => row.blockId === blockId).slice(0, 2);
    const start = Date.parse(`${meta.started}T09:00:00.000Z`);
    for (let index = 0; first.size + index < 134; index++) {
      // Short morning sessions through the block, each at its own minute, so every one counts once.
      const at = new Date(start + (index % 20) * 864e5 + Math.floor(index / 20) * 6e4);
      for (const row of template) state.log.push({ ...structuredClone(row), session: `catalog-send-${index + 1}`, created: at.toISOString(), date: at.toISOString().slice(0, 10) });
    }
    return state;
  }
  // The newest session already sent: the latest one that leaves ten waiting (two of this lifter's sessions share a time).
  const waitingAfter = (time) => completed.filter((other) => Date.parse(other) > Date.parse(time)).length;
  const sent = key === "today/relay-send-nothing" ? completed.at(-1) : completed.findLast((time) => waitingAfter(time) >= 10);
  if (sent) meta.trainerSend = { blockId, lastSentAt: sent, linkCreatedAt: key === "today/relay-send-nothing" ? CAPTURE_NOW : sent, snoozedAt: null };
  return state;
}
function appStateFor(key, lang) {
  if (key.includes("/past-zero")) return pastZeroState(lang, !key.startsWith("workout/"));
  if (key.startsWith("workout/prelude")) return pastZeroState(lang, false);
  if(key.startsWith("session/profile-finish-"))return profileFinishState(key.slice("session/profile-finish-".length),lang);
  if(key==="today/profile")return wellTailoredProfileState(lang);
  if (["today/profile-first", "today/profile-scope", "progress/profile-reader", "progress/profile-scope"].includes(key)) {
    const drawn=localeState(directionDState(),lang);
    drawn.log=key==="today/profile-first"?[]:withTestSets(drawn.log);
    if(key==="progress/profile-reader"){
      // Keep one genuinely older observation without invented provenance so
      // the registered EN/PT reader states also show weighted history.
      const checked=drawn.log.find(row=>row.effortSource==="failure");
      const oldest=drawn.log.find(row=>row.performedLibraryId===checked.performedLibraryId);
      drawn.log=drawn.log.map(row=>{
        if(row.performedLibraryId!==checked.performedLibraryId||row.date!==oldest.date)return row;
        const {effortSource,...older}=row;return older;
      });
    }
    return drawn;
  }
  if (EFFORT_STAGE_STATES[key]) return effortStageState(key, lang);
  if (key === "today/no-program" || key === "program/no-program") {
    return emptyEntryState(lang);
  }
  if (key === "history/empty") {
    // The lifter's program and block are in place, but nothing has been saved yet.
    const drawn = localeState(directionDState(), lang);
    drawn.log = [];
    return drawn;
  }
  if (key === "history/metric-overflow") {
    const drawn=directionDState(),exercise=drawn.program.find(row=>isWeightRepsSlot(definitionSlot(drawn.programMeta,row)));
    drawn.log=[metricLogRow(drawn.programMeta,exercise,{session:"history-metric-overflow",date:CAPTURE_NOW.slice(0,10),set:1,load:999.5,reps:999999999,rir:2})];
    return localeState(drawn,lang);
  }
  if (key === "history/per-side-session" || key === "workout/focus-per-side") return emptyEntryState(lang);
  if (["workout/focus-ramp","workout/focus-ramp-ratio","workout/focus-ramp-substitution","workout/focus-ramp-changed-movement","workout/focus-ramp-floor","workout/focus-ramp-easy","history/ramp-rows"].includes(key)) return emptyEntryState(lang);
  if (key === "workout/why-setup") return emptyEntryState(lang);
  if (DIRECTION_D_BEFORE_SESSION.has(key)) return localeState(directionDBeforeSession(), lang);
  if (["session/summary-finding", "session/summary-profile"].includes(key)) {
    const state = directionDThroughSession(DIRECTION_D_SUMMARY_SESSION[key]);
    state.log = withTestSets(state.log);
    return localeState(state, lang);
  }
  if (DIRECTION_D_SUMMARY_SESSION[key]) return localeState(directionDThroughSession(DIRECTION_D_SUMMARY_SESSION[key], { backupDue: key === "session/summary-backup" }), lang);
  if (key.startsWith("progress/sibling-") || key === "progress/volume-reduction-preview" ||
      ["progress/recovery-ineligible","progress/recovery-questions","progress/recovery-preview","progress/recovery-active","progress/recovery-reassessment"].includes(key)) {
    return emptyEntryState(lang);
  }
  // Direction D owns these states (spec section 11): they render the one lifter
  // the review page draws. Every other state keeps catalogState().
  if (D_FIXTURE_STATES.has(key)) {
    const drawn = localeState(directionDState(), lang);
    if (key === "history/session" || key === "history/session-share") {
      // #515: the session the page opens (the newest) has a recorded duration.
      const newest = [...drawn.log].sort((a, b) => String(b.created).localeCompare(String(a.created)))[0];
      const completedAt = new Date(Date.parse(newest.created)).toISOString();
      drawn.sessionTiming = { [String(newest.session)]: { startedAt: new Date(Date.parse(completedAt) - 3120000).toISOString(),
        completedAt, durationSeconds: 3120 } };
    }
    if (key === "workout/swap-alternates") {
      const slot = drawn.programMeta.programDefinition.days.flatMap((day) => day.slots).find((entry) => entry.id === "ex-sq");
      slot.alternates = [...SQUAT_ALTERNATES];
    }
    if (key === "today/deload-week" || key === "workout/deload-week") {
      const cycles = drawn.programMeta.programDefinition.cycles;
      drawn.programMeta.programDefinition.deloadCycles = [cycles];
      drawn.programMeta.mesocycleLengthWeeks = cycles;
      drawn.programMeta.started = isoDaysAgo((cycles - 1) * 7);
      drawn.programMeta.mesocycleStatus = "active";
      drawn.log = drawn.log.filter(row => String(row.date) < CAPTURE_NOW.slice(0, 10));
    }
    if (APP_ASOF[key]) drawn.log = drawn.log.filter((row) => row.date <= APP_ASOF[key]);
    return drawn;
  }
  // catalogState()'s program rows already carry distinct real catalog
  // movements (tools/build-seed-program-fixture.mjs), so program/share-*
  // no longer needs to fabricate varied libraryIds onto a flat-row fixture.
  const state = catalogState();
  if (key === "workout/pain-swap") {
    const exercise=state.program[0],date=isoDaysAgo(3),session="pain-path-prior";
    const slot=state.programMeta.programDefinition.days.flatMap(day=>day.slots).find(slot=>slot.id===exercise.id);
    slot.alternates=["1a25c6f170d88079a926dde776766181","1a25c6f170d880708256e9a8bf6337bf"];
    state.log=[metricLogRow(state.programMeta,exercise,{session,date,day:exercise.day,set:1,load:40,reps:8,rir:2,created:`${date}T12:00:00.000Z`})];
    state.sessionEvents={[session]:{v:1,skips:[],pain:[{exerciseId:exercise.libraryId,slotId:exercise.id,name:exercise.name,kind:"pain",swapped:false}]}};
  }
  if (["progress/review-active","progress/review-proposal","progress/review-evaluated","today/week-card"].includes(key)) {
    const [up,stall,skipped]=state.program.filter(exercise=>exercise.day==="Day 1");
    const dates=[isoDaysAgo(19),isoDaysAgo(12),isoDaysAgo(5)];
    state.log=dates.flatMap((date,index)=>[up,stall].map((exercise,i)=>metricLogRow(state.programMeta,exercise,{
      session:`weekly-${index}`,date,day:index===2?"Day 2":"Day 1",set:1,load:i===0?50+index*2.5:40,reps:10,rir:2,created:`${date}T12:00:00.000Z`
    })));
    const date=isoDaysAgo(4);
    state.log.push(metricLogRow(state.programMeta,up,{session:"weekly-second",date,day:"Day 1",set:1,load:55,reps:11,rir:2,created:`${date}T12:00:00.000Z`}));
    state.sessionEvents={"weekly-2":{v:1,skips:[{exerciseId:skipped.libraryId,name:skipped.name,slotId:skipped.id,reason:"time"}],pain:[{exerciseId:stall.libraryId,name:stall.name,slotId:stall.id,kind:"discomfort",swapped:false}]}};
  }

  if (["progress/review-proposal","progress/review-evaluated"].includes(key)) {
    state.programMeta.blockId="catalog-weekly-adaptation-block";
    state.log=state.log.map(row=>({...row,blockId:state.programMeta.blockId}));
    const stalled=state.program.filter(exercise=>exercise.day==="Day 1")[1];
    for(const row of state.log)if(row.exerciseId===stalled.id)row.rir=1;
    const stallDate=isoDaysAgo(10);
    state.log.push(metricLogRow(state.programMeta,stalled,{session:"weekly-stall",date:stallDate,day:"Day 1",set:1,load:40,reps:10,rir:1,created:`${stallDate}T12:00:00.000Z`}));
    const skipped=state.program.filter(exercise=>exercise.day==="Day 1")[2];
    const slot=state.programMeta.programDefinition.days.flatMap(day=>day.slots).find(slot=>slot.id===skipped.id);
    slot.alternates=[state.program[0].libraryId];
    state.sessionEvents["weekly-1"]={v:1,skips:[{exerciseId:skipped.libraryId,slotId:slot.id,name:skipped.name,reason:"equipment"}],pain:[]};
    if(key==="progress/review-evaluated"){
      const monday=isoDaysAgo(7),instant=`${monday}T12:00:00.000Z`;
      state.programMeta.adaptations=[{id:"adaptation-catalog",v:1,blockId:state.programMeta.blockId||state.programMeta.id,
        week:monday,pattern:"recurring_skip",cause:"equipment",kind:"drop_exercise",target:{slotId:slot.id,exerciseId:slot.exerciseId},
        proposedAt:instant,decision:"accepted",decidedAt:instant,
        appliedEdit:{expectedToken:{revision:1,programId:state.programMeta.id,blockId:state.programMeta.blockId||state.programMeta.id,fingerprint:"catalog-before-change"},intent:"adaptation_apply"},
        evaluation:{week:isoDaysAgo(0),outcome:"pattern_stopped"}}];
      state.program=state.program.filter(row=>row.id!==slot.id);
      for(const day of new Set(state.program.map(row=>row.day)))state.program.filter(row=>row.day===day).forEach((row,index)=>{row.order=index+1});
      for(const day of state.programMeta.programDefinition.days)day.slots=day.slots.filter(item=>item.id!==slot.id).map((slot,index)=>({...slot,order:index+1}));
    }
  }

  if (key === "progress/overview-baseline" || key === "progress/review-insufficient") {
    const seen = new Set();
    state.log = state.log.filter((row) => {
      const id = row.exerciseId || row.name;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  if ((key.startsWith("progress/review-") && !["progress/review-active","progress/review-proposal","progress/review-evaluated"].includes(key)) || key.startsWith("progress/schedule-") ||
      key.startsWith("progress/sibling-") || key.startsWith("progress/guided-") ||
      key.startsWith("progress/volume-reduction") || key.startsWith("progress/recovery-")) {
    state.programMeta.mesocycleStatus = "completed";
  }
  // The editor reference is intentionally a compact two-exercise day, matching
  // the canonical installed-editor mockup. Other catalog surfaces keep the
  // richer fixture so their progress and volume evidence remains meaningful.
  // The editor reads the canonical ProgramDefinition, not the flat `program`
  // projection, so both have to be narrowed together to the same two slots.
  if (["program/progression-editor","program/editor-context-menu"].includes(key) || ["program/editor-alternates","program/editor-alternate-context-menu"].includes(key) || ["program/editor-suggest-loads","program/editor-issues","program/editor-issue-field"].includes(key)) {
    const kept = new Set(["seed-ex-1", "seed-ex-2"]);
    state.program = state.program.filter((exercise) => exercise.day !== "Day 1" || kept.has(exercise.id));
    for (const day of state.programMeta.programDefinition.days) {
      if (day.name === "Day 1") day.slots = day.slots.filter((slot) => kept.has(slot.id));
    }
  }
  // A manual exercise with no RIR: switching Suggest loads on leaves the opt-in incomplete.
  if (["program/editor-issues","program/editor-issue-field"].includes(key)) {
    const slot = state.programMeta.programDefinition.days.flatMap((day) => day.slots).find((entry) => entry.id === "seed-ex-1");
    for (const set of slot.prescriptionsByCycle.flatMap((cycle) => cycle.sets)) {
      set.status = "manual"; set.rir = null;
      set.provenance = { ...(set.provenance || {}), source: "manual", policyVersion: "manual@1" };
    }
  }
  if (["program/editor-alternates","program/editor-alternate-context-menu"].includes(key)) {
    const slot = state.programMeta.programDefinition.days.flatMap((day) => day.slots).find((entry) => entry.id === "seed-ex-1");
    // The seed slot is itself a hack squat, so its list is leg press then a split squat.
    slot.alternates = [SQUAT_ALTERNATES[0], "1a25c6f170d8809eb8a5e76ff245649d"];
  }
  return localeState(state, lang);
}

/* Plan 074: the installed editor (candidate A) and its exercise sheet. */
/** Suggest loads switched on for the first exercise with no RIR, then Done: the refusal's modal is open. */
async function refuseEditorApplyA(page) {
  await openProgram(page);
  await openEditorA(page);
  await openEditorSheetA(page, "seed-ex-1");
  await page.locator('#reviewSheet [data-role="suggest-loads"]').click();
  await editorIdleA(page);
  await page.locator('#reviewSheet [data-role="sheet-done"]').click();
  await page.waitForSelector("#reviewSheet", { state: "hidden", timeout: 20000 });
  await page.waitForFunction(() => document.querySelector("#toast")?.classList.contains("hidden") !== false, undefined, { timeout: 20000 });
  await page.click("#programEditDone");
  await page.waitForSelector("#programEditorIssues[open]", { timeout: 20000 });
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running" || animation.effect?.getTiming().iterations === Infinity), undefined, { timeout: 20000 });
}
async function editorIdleA(page) {
  await page.waitForSelector('#programEditor [data-role="editor"][data-layout="review"]:not([aria-busy="true"])', { timeout: 20000 });
}
/** The editor's page sheet, open and at rest. A row clicked while the sheet is still sliding up can look out of view,
 *  so the click scrolls the sheet first; at rest it does not. Clicking only once the sheet is in place keeps the
 *  sheet's scroll offset the same in every run (the strict catalog verify saw it move under the exercise sheet). */
async function openEditorA(page) {
  await page.click("#programEditToggle");
  await editorIdleA(page);
  await editorSheetAtRest(page);
}
async function editorSheetAtRest(page) {
  await page.waitForFunction(() => {
    const sheet = document.querySelector('#program.sheet.is-open');
    if (!sheet) return false;
    const style = getComputedStyle(sheet), position = new DOMMatrixReadOnly(style.transform);
    return position.m41 === 0 && position.m42 === 0 && style.opacity === '1'
      && sheet.getAnimations().every(animation => animation.playState !== 'running');
  });
}
async function editorRowMenuForCapture(page, selector) {
  await page.waitForFunction(() => document.fonts.status === 'loaded');
  const button = page.locator(selector).first();
  await button.evaluate(element => {
    element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  });
  // A row whose ⋯ is shown only to keyboard focus opens through its context gesture, as a person would.
  if (await button.evaluate(element => element.classList.contains('visually-hidden'))) {
    await page.locator(selector).first().locator('xpath=ancestor::*[@data-context-row][1]').click({ button: 'right' });
  } else await button.click();
  await page.waitForSelector('#nativeContextMenu[open]');
}
/** The exercise sheet over the editor, at rest: the sheet in place with no animation running, and every scroller
 *  under it (the editor's page sheet among them) unchanged for three frames. Opening the row can scroll the page
 *  sheet behind it, and a fixed wait let that scroll land at a different offset from run to run, so the strict catalog
 *  verify saw the underlay move (program/editor-suggest-loads, editor-alternates). */
async function openEditorSheetA(page, id) {
  await page.locator(`#programEditor [data-role="exercise-row"][data-id="${id}"]`).click();
  await page.waitForSelector(`#reviewSheet.is-open [data-pe-sheet="exercise"][data-id="${id}"]`, { timeout: 20000 });
  await page.waitForFunction(() => {
    const sheet = document.querySelector("#reviewSheet.is-open");
    if (!sheet) return false;
    const position = new DOMMatrixReadOnly(getComputedStyle(sheet).transform);
    return position.m42 === 0 && document.getAnimations().every((animation) => animation.playState !== "running" || animation.effect?.getTiming().iterations === Infinity);
  }, undefined, { timeout: 20000 });
  await page.evaluate(() => new Promise((resolve) => {
    const offsets = () => [document.scrollingElement, ...document.querySelectorAll("*")]
      .filter((el) => el && el.scrollHeight > el.clientHeight).map((el) => `${el.scrollTop},${el.scrollLeft}`).join("|");
    let last = offsets(), still = 0;
    const tick = () => {
      const now = offsets();
      still = now === last ? still + 1 : 0; last = now;
      if (still >= 3) resolve(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
}

const view = async (page, name) => {
  await page.click(`nav [data-view="${name}"]`);
  await sleep(page, 500);
};

async function reloadWithUnavailableExerciseCatalog(page) {
  await page.route("**/assets/exercise-catalog.json*", route => route.abort("failed"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#exerciseCatalogRecovery[open]", { timeout: 20000 });
  await page.waitForFunction(() => window.__repforgeBooted !== true);
}

async function enterWorkout(page, options = {}) {
  await page.evaluate((opts) => window.__repforgeEnterWorkout(opts), options);
  await sleep(page, 600);
}

/** Focus on the program's first day. Boot now defaults to the day after the last one trained (#528), so a state that
 *  depicts the first lift of a session names its day instead of inheriting whichever day the fixture's history implies. */
async function focusLearning(page){
  const state=await page.evaluate(()=>JSON.parse(localStorage.getItem("repforge_v1")));
  const row=state.program[0],slot=definitionSlot(state.programMeta,row);
  const rows=state.log.filter(item=>item.performedLibraryId===slot.exerciseId||item.exerciseId===row.id);
  const latest=rows.at(-1)?.session;
  if(!latest)throw new Error("standing Focus fixture needs a prior session");
  state.log=state.log.filter(item=>!rows.includes(item)||item.session===latest);
  await seed(page,state);
  await focusMode(page);
  await page.waitForSelector("#workout .exercise.is-current .fx-cue__standing");
}
async function focusMode(page) {
  const first = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}").program?.[0]?.day || null);
  await enterWorkout(page, first ? { day: first } : {});
}

/** The Focus card scrolls its open set into view after a shelf change. At large text that can leave the card itself
 *  (which does not scroll by design; its context does) a sub-pixel 0 or 1 px down, so the same state lands 2 px
 *  apart between runs. Return the card to 0 and wait until the context scroll stops. */
async function focusScrollSettled(page) {
  await page.evaluate(() => {
    const card = document.querySelector("#workout .exercise.is-current:not(.is-peek)");
    if (card) card.scrollTop = 0;
  });
  await page.waitForFunction(() => {
    const box = document.querySelector("#workout .exercise.is-current:not(.is-peek) .fcard__context");
    const top = box ? box.scrollTop : -1, now = performance.now();
    const memo = window.__catalogFocusScroll;
    if (!memo || memo.top !== top) { window.__catalogFocusScroll = { top, since: now }; return false; }
    return now - memo.since >= 250;
  }, undefined, { polling: "raf", timeout: 10000 });
  await page.evaluate(() => { delete window.__catalogFocusScroll; });
}

async function pastZeroFocus(page, state) {
  await focusMode(page);
  await fillAdaptiveShelf(page, ADAPTIVE_WEIGHT_METRIC_ID, 105);
  await fillAdaptiveShelf(page, ADAPTIVE_REPS_METRIC_ID, 6);
  const active = page.locator("#workout .exercise.is-current:not(.is-peek)");
  await active.locator('[data-shelf-field="rir"]').click();
  await active.locator('[data-effchip][data-e="0"]').click();
  const chips = active.locator("[data-partial-chip]");
  await chips.first().waitFor();
  if (state === "zero") return focusScrollSettled(page);
  await active.locator('[data-partial-chip="3"]').click();
  await active.locator('[data-partial-chip="3"][aria-pressed="true"]').waitFor();
  if (state === "selected") return focusScrollSettled(page);
  await active.locator(".saveset").click();
  const logged = active.locator('[data-editn="1"] .partial-reps').first();
  await logged.waitFor({ state: "attached", timeout: 7500 });
  if (state === "ledger") {
    await openFoldedSets(page);
    await logged.scrollIntoViewIfNeeded();
  }
  if (state === "why") {
    await active.locator(".fx-cue__why").click();
    await page.locator("#whySheet.is-open").waitFor();
  }
}

/* Plan 085 Prelude: the same squat the Past zero states use, with the history each warm-up state reads. */
async function preludeFocus(page, state) {
  await focusMode(page);
  const active = page.locator("#workout .exercise.is-current:not(.is-peek)");
  const exId = await active.getAttribute("data-ex");
  const history = {
    learned: [[[20, 10], [50, 5], [70, 3], [90, 1]], [[20, 10], [50, 5], [70, 3], [90, 1]]],
    suppressed: [null, null, null],
  }[state];
  const otherId = await page.evaluate(() => window.__repforgeWorkoutDraft.current().exerciseOrder[1]);
  for (const [index, steps] of (history || []).entries()) {
    await savedWarmupSession(page, { exId, id: `prelude-${state}-${index}`, daysAgo: 6 - index, steps: steps || [], skip: !steps });
  }
  if (state === "warm") {
    for (const index of [0, 1]) await savedAfterLeadSessions(page, { exId, otherId, replacementName: "45° leg press", id: `prelude-warm-${index}`, daysAgo: 6 - index, feeler: [70, 3] });
  }
  if (history || state === "warm") {
    // A fresh workout, so today's suggestions come from the history just saved (the first set and the hero agree).
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1")));
    await seed(page, saved);
    await focusMode(page);
  }
  if (state === "warm") {
    // The lead lift is done first today: a leg press set, ten minutes before the squat.
    await page.evaluate(async ({ otherId, exId }) => {
      const api = window.__repforgeWorkoutDraft, replacement = window.RepForgeExerciseCatalog.snapshot().exercises.find((entry) => entry.name === "45° leg press");
      const squat = api.current().exercises[exId];
      await api.dispatch("substituteExercise", { exerciseInstanceId: otherId, selectedAt: new Date().toISOString(),
        replacement: { exerciseInstanceId: otherId, sourceExerciseId: api.current().exercises[otherId].sourceExerciseId, displayName: replacement.name, libraryId: replacement.id, primary: squat.programmed.primary, secondary: "" } });
      const setId = api.current().exercises[otherId].setOrder[0], at = { exerciseInstanceId: otherId, setId };
      for (const metric of api.current().exercises[otherId].sets[setId].programmed.metrics) await api.dispatch("editMetricValue", { ...at, metricId: metric.id, value: metric.semantic === "reps" ? "10" : "120" });
      await api.dispatch("editSetField", { ...at, field: "rir", value: "1" });
      await api.dispatch("completeSet", { ...at, completedAt: new Date(Date.now() - 10 * 60000).toISOString() });
      await api.flush();
      renderWorkout();
    }, { otherId, exId });
  }
  const cue = active.locator(".fx-cue--warm");
  if (state === "suppressed") {
    await active.locator(".fx-prelude-none").waitFor();
    return;
  }
  await cue.waitFor({ timeout: 8000 }).catch(async (error) => {
    const why = await page.evaluate((id) => { const s = WarmupUi.warmupSuggest(sessionExercise(prog.find(id))); return s && { reason: s.result.reason, evidence: s.result.evidence, work: s.workLoadKg, kind: s.equipmentKind }; }, exId);
    throw new Error(`no warm-up cue: ${JSON.stringify(why)} ${error.message}`);
  });
  if (state === "why") {
    await cue.locator(".fx-cue__why").click();
    await page.locator("#whySheet.is-open").waitFor();
    return;
  }
  const log = async () => {
    const cta = active.locator("[data-wu-log]");
    const step = await cta.getAttribute("data-wu-step");
    await cta.click();
    await page.waitForFunction((previous) => document.querySelector(
      "#workout .exercise.is-current:not(.is-peek) [data-wu-log]"
    )?.getAttribute("data-wu-step") !== previous, step);
  };
  if (state === "rest" || state === "summary" || state === "tie") {
    await log();
    await page.locator("#restTab").waitFor();
  }
  if (state === "summary" || state === "tie") {
    while (await active.locator("[data-wu-log]").count()) await log();
    await active.locator(".ledgerline--warmup").waitFor();
  }
  if (state === "tie") {
    await active.locator('[data-shelf-field="rir"]').click();
    await active.locator('[data-effchip][data-e="0"]').click();
    await active.locator('[data-partial-chip="3"]').click();
    await active.locator(".saveset").click();
    await active.locator('[data-editn="1"] .partial-reps').first().waitFor({ state: "attached", timeout: 7500 });
  }
}

async function openTransferState(page, state) {
  await page.evaluate((name) => window.__repforgeUi.openInstallTransferState(name), state);
  await page.waitForSelector(`#iosInstallSheet[data-transfer-state="${state}"].is-open`, { timeout: 10000 });
  await sleep(page, 300);
}

/** Today's open session for the live card and the mini bar: one lift done, one part done, one skipped and the next
 *  selected, made with the draft's own commands. Leaves the lifter in Focus. */
async function openSessionShape(page) {
  await focusMode(page);
  await page.evaluate(async () => {
    const api = window.__repforgeWorkoutDraft, ids = api.current().exerciseOrder.slice();
    const working = (id) => api.current().exercises[id].setOrder.filter((setId) => api.current().exercises[id].sets[setId].role !== "warmup");
    const complete = async (id, setId) => {
      const set = api.current().exercises[id].sets[setId];
      if (Array.isArray(set.programmed.metrics)) {
        for (const metric of set.programmed.metrics) {
          const value = /rep/i.test(metric.semantic || "") ? "8" : /time|duration|second/i.test(metric.semantic || "") ? "45" : "60";
          await api.dispatch("editMetricValue", { exerciseInstanceId: id, setId, metricId: metric.id, value });
        }
      } else {
        await api.dispatch("editSetField", { exerciseInstanceId: id, setId, field: "load", value: "60" });
        await api.dispatch("editSetField", { exerciseInstanceId: id, setId, field: "reps", value: "8" });
      }
      await api.dispatch("completeSet", { exerciseInstanceId: id, setId, completedAt: new Date().toISOString() });
    };
    for (const setId of working(ids[0])) await complete(ids[0], setId);
    await complete(ids[1], working(ids[1])[0]);
    await api.dispatch("skipExercise", { exerciseInstanceId: ids[2] });
    await api.dispatch("selectExercise", { exerciseInstanceId: ids[3] });
    await api.flush();
  });
}

/** The open session, then a root tab other than Today, where the mini bar stands above the dock. */
async function miniBarOn(page, view) {
  await openSessionShape(page);
  await page.click("#leaveWorkout");
  await page.waitForSelector("#todayLive .today-live", { timeout: 20000 });
  await page.click(`nav button[data-view="${view}"]`);
  await page.waitForSelector("#miniBar:not(.hidden)", { timeout: 20000 });
}

/** Fill the current focus card and save the set, which starts the rest timer. */
/** #517: the table folds its oldest logged rows only when they do not fit; open the disclosure when it folds any. */
async function openFoldedSets(page) {
  const more = page.locator("#workout .exercise.is-current [data-ledgermore][aria-expanded='false']:not([hidden])");
  if (await more.count()) await more.click();
  await page.waitForFunction(() => {
    const card = document.querySelector("#workout .exercise.is-current");
    return !!card?.querySelector("[data-editn]:not([hidden])") && !card.querySelector(".ledger__rows")?.style.height;
  }, undefined, { timeout: 5000 });
}
async function logCurrentSet(page, values = { load: "100", reps: "6", rir: "1" }) {
  // What a logged set changes: the shelf's action names the next set, or the card's logged rows grow. A second log
  // must wait for the first to land, not for a fixed time: on a slow runner the render outlived 600 ms and the next
  // tap went to a button that was being replaced.
  const mark = () => page.evaluate(() => {
    const card = document.querySelector("#workout .exercise.is-current") || document.querySelector("#workout .exercise");
    return `${card?.querySelector(".saveset")?.textContent || ""}|${document.querySelectorAll("#workout [data-editn]").length}`;
  });
  await page.waitForFunction(() => {
    const card = document.querySelector("#workout .exercise.is-current") || document.querySelector("#workout .exercise");
    const button = card?.querySelector(".saveset");
    return !button || (!button.disabled && button.isConnected);
  }, undefined, { timeout: 10000 }).catch(() => {});
  const before = await mark();
  await page.evaluate((values) => {
    const card = document.querySelector("#workout .exercise.is-current")
      || document.querySelector("#workout .exercise");
    card?.querySelectorAll("input").forEach((el) => {
      const key = el.dataset.k || "";
      if (key.endsWith("_load")) el.value = values.load;
      else if (key.endsWith("_reps")) el.value = values.reps;
      else if (key.endsWith("_rir")) el.value = values.rir;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    card?.querySelector(".saveset")?.click();
  }, values);
  await page.waitForFunction((was) => {
    const card = document.querySelector("#workout .exercise.is-current") || document.querySelector("#workout .exercise");
    return `${card?.querySelector(".saveset")?.textContent || ""}|${document.querySelectorAll("#workout [data-editn]").length}` !== was;
  }, before, { timeout: 10000 }).catch(() => {});
  await sleep(page, 300);
}

/** Open the session summary for a session already in the log, through the seam the finish path uses. */
async function openFixtureSummary(page, sessionId) {
  await page.evaluate((id) => {
    const log = JSON.parse(localStorage.getItem("repforge_v1")).log;
    const rows = log.filter((row) => row.session === id);
    const prevLog = log.filter((row) => row.session !== id);
    const summary = window.__repforgeSessionSummary.build({ rows, prevLog, session: id, date: rows[0].date, day: rows[0].day, startedAt: 0 });
    window.__repforgeSessionSummary.open(summary);
  }, sessionId);
  await page.waitForSelector("#sessionSummary:not(.hidden)", { timeout: 20000 });
  await sleep(page, 900);
}

async function openProfileFinish(page){
  await openFixtureSummary(page,"profile-finish-saved");
  await page.evaluate(()=>{
    const change=window.__repforgeSessionSummary.current().profileChange;
    if(change.stages!==1||change.dates!==4||change.after.units-change.before.units!==11)
      throw new Error("finish fixture must add four real lift dates and one stage");
    if(change.changes.some(item=>item.stages.some(stage=>stage.stage==="calibrated"))&&!document.querySelector('#sumFinding[data-finding="effort_read"]'))
      throw new Error("agreeing finish must show the producer-released finding without duplicate credit");
    const sheet=document.querySelector("#sessionSummary"),profile=document.querySelector("#sumProfile");
    sheet.scrollTop=Math.max(0,profile.getBoundingClientRect().top-sheet.getBoundingClientRect().top+sheet.scrollTop-24);
  });
}

async function saveWholeSession(page) {
  await enterWorkout(page, { day: "Day 1" });
  await page.evaluate(() => {
    const set = (suffix, value) => {
      document.querySelectorAll(`#workout [data-k$="${suffix}"]`).forEach((el, index) => {
        el.value = typeof value === "function" ? value(index) : value;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    set("_1_load", (i) => String(80 + i * 5));
    set("_1_reps", "6");
    set("_1_rir", "1");
  });
  // The fixture fills one set per exercise, so the normal finish boundary
  // correctly rejects it as incomplete. Use the same visible confirmation
  // path a lifter must use for an intentional partial session.
  await page.click("#sessionSheetBtn");
  await page.waitForSelector("#sessionSheet.is-open", { timeout: 15000 });
  await page.click("#sessionEarlyFinish");
  await page.click("#sessionEarlyConfirm");
  await page.waitForFunction(() => {
    const el = document.querySelector("#sessionSummary");
    return el && !el.hidden && !el.classList.contains("hidden");
  }, undefined, { timeout: 15000 });
  await sleep(page, 900);
}

async function openLibrary(page) {
  await page.evaluate(() => window.__repforgeOpenLibrary({}));
  await sleep(page, 600);
}

async function openProgram(page) {
  await view(page, "program");
}

/** Filling a field scrolls it into view. On a slow runner a fixed wait could end while that scroll was still
 *  moving, so the same state landed about 2 px apart between CI runs (history/edit-dirty, PT at 200% text). Wait
 *  until the document and every scrolled ancestor of the editor have kept the same position for 250 ms. */
async function historyEditScrollSettled(page) {
  await page.waitForFunction(() => {
    const editor = document.querySelector(".session--edit");
    const boxes = [document.scrollingElement];
    for (let node = editor; node; node = node.parentElement) if (node.scrollHeight > node.clientHeight) boxes.push(node);
    const key = boxes.map((box) => box ? box.scrollTop : -1).join(","), now = performance.now();
    const memo = window.__catalogHistoryScroll;
    if (!memo || memo.key !== key) { window.__catalogHistoryScroll = { key, since: now }; return false; }
    return now - memo.since >= 250;
  }, undefined, { polling: "raf", timeout: 10000 });
  await page.evaluate(() => { delete window.__catalogHistoryScroll; });
}

async function openHistoryEditor(page) {
  await view(page, "history");
  await page.waitForSelector("#sessions .session__open", { timeout: 20000 });
  await page.locator("#sessions .session__open").first().click();
  await page.waitForSelector(".session--read", { timeout: 20000 });
  await page.locator("[data-history-edit]").click();
  await page.waitForSelector(".session--edit", { timeout: 20000 });
}

export const PER_SIDE_READING_EXERCISES = Object.freeze({
  unilateral: "1a55c6f170d88031b658c6e278a82a88",
  bilateral: "1a05c6f170d8803ba48ec1443eab5978",
});
const PER_SIDE_LOAD_METRIC = "25a5c6f170d880e2990fc88146f7de56";
const PER_SIDE_MODE_MISSING_EXERCISE = "3895c6f170d88002b51fdf96c7dc50e1";

async function startExerciseChartViewportTracking(page) {
  await page.evaluate(() => {
    const events = [];
    const active = new Map();
    const seen = new WeakSet();
    const round = value => Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
    const rect = element => {
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { x: round(box.x), y: round(box.y), top: round(box.top), right: round(box.right),
        bottom: round(box.bottom), left: round(box.left), width: round(box.width), height: round(box.height) };
    };
    const ownerFor = event => event.target === document || event.target === window
      || event.target === document.scrollingElement ? "document" : event.target?.id || event.target?.tagName || "unknown";
    const record = (kind, event) => {
      if (seen.has(event)) return;
      seen.add(event);
      const owner = ownerFor(event);
      if (kind === "scroll") active.set(owner, true);
      else active.delete(owner);
      events.push({ kind, owner, at: round(performance.now()), windowY: round(window.scrollY),
        documentY: round(document.scrollingElement?.scrollTop || 0) });
    };
    const onScroll = event => record("scroll", event);
    const onScrollEnd = event => record("scrollend", event);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("scrollend", onScrollEnd, { capture: true, passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", onScrollEnd, { passive: true });

    const snapshot = () => {
      const metric = document.querySelector('#exDetail [data-metric="e1rm"]');
      const metricGroup = metric?.closest(".segpill");
      const plot = document.querySelector("#exDetail .exchart__plot");
      const readout = document.querySelector("#exDetail .exchart__readout");
      const viewport = { width: round(document.documentElement.clientWidth), height: round(document.documentElement.clientHeight) };
      const metricRect = rect(metricGroup), plotRect = rect(plot), readoutRect = rect(readout);
      return {
        route: { activeView: document.querySelector(".view.active")?.id || null,
          exercise: document.querySelector("#exercise")?.classList.contains("exview--chart") || false,
          pushing: document.body.classList.contains("is-pushing") },
        scroll: { windowY: round(window.scrollY), documentY: round(document.scrollingElement?.scrollTop || 0) },
        metricSelected: metric?.getAttribute("aria-pressed") === "true",
        viewport,
        geometry: { metricGroup: metricRect, plot: plotRect, readout: readoutRect,
          plotWithinViewport: !!(plotRect && plotRect.top >= -1 && plotRect.bottom <= viewport.height + 1),
          readoutWithinViewport: !!(readoutRect && readoutRect.top >= -1 && readoutRect.bottom <= viewport.height + 1) },
      };
    };
    const tracker = {
      events, active, snapshot, routeSettled: null, metricSettled: null, viewportDecision: null, settled: null, captured: null,
      report: () => ({ routeSettled: tracker.routeSettled, metricSettled: tracker.metricSettled, viewportDecision: tracker.viewportDecision,
        settled: tracker.settled, captured: tracker.captured || snapshot(),
        pendingScrollOwners: [...active.keys()], scrollEventCount: events.length, scrollEvents: events }),
      stop: () => {
        document.removeEventListener("scroll", onScroll, true);
        document.removeEventListener("scrollend", onScrollEnd, true);
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("scrollend", onScrollEnd);
        delete window.__exerciseChartViewport;
      },
    };
    window.__exerciseChartViewport = tracker;
  });
}

async function waitForExerciseChartRoute(page) {
  const result = await page.evaluate(() => new Promise(resolve => {
    const tracker = window.__exerciseChartViewport;
    const started = performance.now();
    const timeoutMs = 10000;
    let prior = "";
    let stableFrames = 0;
    let last = null;
    const tick = () => {
      last = tracker?.snapshot();
      const routeReady = last?.route.activeView === "exercise" && last.route.exercise && !last.route.pushing;
      const plotReady = !!last?.geometry.plot?.width && !!last.geometry.plot?.height;
      const ready = !!tracker && routeReady && plotReady && tracker.active.size === 0;
      const signature = ready ? JSON.stringify(last) : "";
      stableFrames = ready && signature === prior ? stableFrames + 1 : ready ? 1 : 0;
      prior = signature;
      if (ready && stableFrames >= 3) {
        tracker.routeSettled = { ...last, stableFrames, scrollEventCount: tracker.events.length,
          scrollCompletion: tracker.events.length ? "scrollend" : "no-scroll" };
        resolve({ ok: true, ...tracker.routeSettled });
        return;
      }
      if (performance.now() - started >= timeoutMs) {
        resolve({ ok: false, timeoutMs, snapshot: last,
          activeOwners: [...(tracker?.active?.keys() || [])], scrollEvents: tracker?.events || [] });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  if (!result?.ok) throw new Error(`Exercise route viewport did not settle: ${JSON.stringify(result)}`);
  return result;
}

async function waitForExerciseChartMetric(page) {
  const result = await page.evaluate(() => new Promise(resolve => {
    const tracker = window.__exerciseChartViewport;
    const started = performance.now();
    const timeoutMs = 10000;
    let prior = "";
    let stableFrames = 0;
    let last = null;
    const tick = () => {
      last = tracker?.snapshot();
      const routeReady = last?.route.activeView === "exercise" && last.route.exercise && !last.route.pushing;
      const metricReady = last?.metricSelected && !!last.geometry.plot?.width && !!last.geometry.readout?.width;
      const ready = !!tracker && routeReady && metricReady && tracker.active.size === 0;
      const signature = ready ? JSON.stringify(last) : "";
      stableFrames = ready && signature === prior ? stableFrames + 1 : ready ? 1 : 0;
      prior = signature;
      if (ready && stableFrames >= 3) {
        tracker.metricSettled = { ...last, stableFrames, scrollEventCount: tracker.events.length,
          scrollCompletion: tracker.events.length ? "scrollend" : "no-scroll" };
        resolve({ ok: true, ...tracker.metricSettled });
        return;
      }
      if (performance.now() - started >= timeoutMs) {
        resolve({ ok: false, timeoutMs, snapshot: last,
          activeOwners: [...(tracker?.active?.keys() || [])], scrollEvents: tracker?.events || [] });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  if (!result?.ok) throw new Error(`Exercise chart metric did not settle: ${JSON.stringify(result)}`);
  return result;
}

async function waitForExerciseChartViewport(page, { chartFocused }) {
  const result = await page.evaluate(({ chartFocused: expectFocusedChart }) => new Promise(resolve => {
    const tracker = window.__exerciseChartViewport;
    const started = performance.now();
    const timeoutMs = 10000;
    let prior = "";
    let stableFrames = 0;
    let last = null;
    const tick = () => {
      last = tracker?.snapshot();
      const routeReady = last?.route.activeView === "exercise" && last.route.exercise && !last.route.pushing;
      const groupReady = expectFocusedChart
        ? Math.abs(last?.geometry.metricGroup?.top ?? Infinity) <= 1
        : Math.abs(last?.scroll.windowY ?? Infinity) <= 1;
      const chartReady = last?.metricSelected && !!last.geometry.plot?.width && !!last.geometry.plot?.height
        && (!expectFocusedChart || (last.geometry.plotWithinViewport && last.geometry.readoutWithinViewport));
      const ready = !!tracker && routeReady && groupReady && chartReady && tracker.active.size === 0;
      const signature = ready ? JSON.stringify(last) : "";
      stableFrames = ready && signature === prior ? stableFrames + 1 : ready ? 1 : 0;
      prior = signature;
      if (ready && stableFrames >= 3) {
        tracker.settled = { ...last, stableFrames, scrollEventCount: tracker.events.length,
          scrollCompletion: tracker.events.length ? "scrollend" : "no-scroll" };
        resolve({ ok: true, ...tracker.settled });
        return;
      }
      if (performance.now() - started >= timeoutMs) {
        resolve({ ok: false, timeoutMs, snapshot: last,
          activeOwners: [...(tracker?.active?.keys() || [])], scrollEvents: tracker?.events || [] });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { chartFocused });
  if (!result?.ok) throw new Error(`Exercise chart viewport did not settle: ${JSON.stringify(result)}`);
  return result;
}

export async function installPerSideHistory(page, { bodyweightAssumption = false } = {}) {
  await page.waitForFunction(() => !!window.RepForgeExerciseCatalog?.snapshot?.() &&
    typeof window.__repforgeFinalizeProgramSetup === "function", undefined, { timeout: 15000 });
  const state = await page.evaluate(async ({ rowId, pressId }) => {
    const catalog = window.RepForgeExerciseCatalog.snapshot();
    const mapped = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
      desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek: 2,
      sessionMinutes: 90, environment: { kind: "commercial_gym" }, mustHaveExercises: [rowId, pressId],
    }, catalog);
    if (!mapped.ok) throw new Error(`Per-side catalog program request failed: ${JSON.stringify(mapped.conflicts)}`);
    const generated = window.RepForgeProgramCompiler.generateProgram(mapped.value, catalog);
    if (!generated.ok) throw new Error(`Per-side catalog program generation failed: ${JSON.stringify(generated.conflicts)}`);
    await window.__repforgeFinalizeProgramSetup({
      programDefinition: generated.value, name: "Per-side history", answers: {}, destination: "log",
      origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend",
      entrySource: { route: "recommend", fingerprint: "p069-s2-per-side-reading" },
    });
    await window.__repforgeStorage.flush();
    return JSON.parse(localStorage.getItem("repforge_v1") || "{}");
  }, { rowId: PER_SIDE_READING_EXERCISES.unilateral, pressId: PER_SIDE_READING_EXERCISES.bilateral });

  const rows = state.program.filter(row => Object.values(PER_SIDE_READING_EXERCISES).includes(row.libraryId));
  if (rows.length !== 2 || rows[0].day !== rows[1].day) {
    throw new Error("Per-side catalog program did not place both readings on one day");
  }
  const rowFor = (programRow, session, date, values) => {
    const slot = definitionSlot(state.programMeta, programRow);
    const definitions = structuredClone(slot.metricDefinitions);
    const useBodyweight = bodyweightAssumption && programRow.libraryId === PER_SIDE_READING_EXERCISES.bilateral;
    const loadingConvention = slot.loadingModel?.loadingConvention ||
      (definitions.some(metric => metric.semantic === "loadPerSideKg" || metric.semantic === "persistentLoadPerSideKg")
        ? "per_side" : "external");
    const externalLoadMultiplier = loadingConvention === "per_side" ? (useBodyweight ? 2 : null)
      : loadingConvention === "bodyweight" ? 0 : 1;
    return {
      session, date, day: programRow.day, name: programRow.name, exerciseId: programRow.id,
      slotId: programRow.slotId || programRow.id, set: 1, setIndex: 0,
      load: values.loadKg ?? null, reps: values.reps ?? null, rir: 1,
      notes: "", created: `${date}T12:00:00.000Z`, primary: programRow.primary, secondary: programRow.secondary,
      performedName: programRow.name, performedPrimary: programRow.primary, performedSecondary: programRow.secondary,
      metricIds: [...slot.metricIds], metricDefinitions: definitions, metricOrigin: slot.metricOrigin || "source_catalog",
      metricValues: definitions.map(metric => ({ metricId: metric.id, value: values[metric.semantic], unit: metric.unit })),
      equipmentId: null, ...(slot.loadingModel ? { loadingModel: structuredClone(slot.loadingModel) } : {}),
      loadingConvention, ...(useBodyweight ? { bodyweight: 80 } : {}), loadingContext: {
        bodyweightContributionEnabled: useBodyweight, externalLoadMultiplier,
        bodyweightCoefficient: slot.loadingModel?.bodyweightCoefficient ?? null,
        loadingConvention, bodyweightKg: useBodyweight ? 80 : null,
      }, metricType: "source_metrics@1", restSeconds: null,
      performedLibraryId: slot.exerciseId, sourceLibraryId: slot.exerciseId,
      ...(state.programMeta.blockId ? { blockId: state.programMeta.blockId } : {}),
    };
  };
  const earlierDate = isoDaysAgo(7), latestDate = isoDaysAgo(1);
  const unilateral = rows.find(row => row.libraryId === PER_SIDE_READING_EXERCISES.unilateral);
  const bilateral = rows.find(row => row.libraryId === PER_SIDE_READING_EXERCISES.bilateral);
  state.programMeta.started = isoDaysAgo(21);
  state.log = [
    rowFor(unilateral, "per-side-history-earlier", earlierDate, { loadKg: 20, repsPerSide: 8 }),
    rowFor(bilateral, "per-side-history-earlier", earlierDate, { loadPerSideKg: 25, repsPerSide: 8 }),
    rowFor(unilateral, "per-side-history-latest", latestDate, { loadKg: 20, repsPerSide: 8 }),
    rowFor(bilateral, "per-side-history-latest", latestDate, { loadPerSideKg: 27.5, repsPerSide: 8 }),
  ];
  const valid = await page.evaluate(snapshot => window.__repforgeValidateStateShape(snapshot), state);
  if (!valid) {
    const diagnostics = await page.evaluate(snapshot => snapshot.log.map(row => {
      const definitions = window.RepForgeExerciseMetrics.validateDefinitions(row.metricIds, row.metricDefinitions);
      const values = window.RepForgeExerciseMetrics.validateMetricValues(row.metricIds, row.metricValues);
      const sourceBinding = window.RepForgeExerciseMetrics.validateExerciseSourceBinding({
        metricOrigin: row.metricOrigin, metricIds: row.metricIds, metricDefinitions: row.metricDefinitions,
        sourceId: row.sourceLibraryId, sourceExercise: window.RepForgeExerciseCatalog.snapshot().exercises.find(entry => entry.id === row.sourceLibraryId),
        bodyweightCoefficient: row.loadingModel?.bodyweightCoefficient ?? null,
      });
      const loading = window.RepForgeWorkoutDraft.validateLoadingContext(row.loadingContext);
      const load = row.metricDefinitions.find(metric => metric.semantic === "loadKg");
      const reps = row.metricDefinitions.find(metric => metric.semantic === "reps");
      return {
        session: row.session,
        definitionIssues: definitions.issues,
        valueIssues: values.issues,
        sourceIssues: sourceBinding.issues,
        loadingIssues: loading.issues,
        loadField: { actual: row.load, expected: load ? row.metricValues.find(value => value.metricId === load.id)?.value : null },
        repsField: { actual: row.reps, expected: reps ? row.metricValues.find(value => value.metricId === reps.id)?.value : null },
      };
    }), state);
    throw new Error(`Per-side history fixture fails the production state validator before seed: ${JSON.stringify(diagnostics)}`);
  }
  await seed(page, state);
}

async function openShare(page) {
  await openProgram(page);
  await page.click("#shareProgramSetup");
  await page.waitForSelector("#shareSetupSheet.is-open", { timeout: 20000 });
}

/** Plan 086 slice 2: Share through a fake relay with a fixed record id, expiry and key, so the QR code is stable. */
/** Plan 086 slice 3: a trainer's update to this lifter's program, opened over Today. The trainer swaps the first
 *  exercise of day 1 for one from day 2, gives the first exercise left on day 2 a new rep range, and drops the one it
 *  moved. "unavailable", "expired" and "newer" draw the relay's errors in the same sheet. */
async function relayUpdateTo(page, step) {
  const relay = fakeRelay();
  await page.route("https://relay.taurifer.com/**", relay.handler);
  const portuguese = await page.evaluate(() => { window.__repforgeLocalRelay = true; return document.documentElement.lang === "pt-BR"; });
  const revised = await page.evaluate((step) => {
    const state = JSON.parse(localStorage.getItem("repforge_v1"));
    const payload = window.__repforgeSharedSetup.buildPayload();
    const next = JSON.parse(JSON.stringify(payload.program.definition));
    const [first, second] = next.days.filter((day) => day.kind === "training");
    const moved = second.slots.find((slot) => !first.slots.some((other) => other.exerciseId === slot.exerciseId));
    const copy = JSON.parse(JSON.stringify(moved));
    for (const cycle of copy.prescriptionsByCycle) for (const set of cycle.sets) set.id = `${set.id}t`;
    first.slots[0] = { ...copy, id: first.slots[0].id, order: first.slots[0].order };
    second.slots = second.slots.filter((slot) => slot !== moved).map((slot, index) => ({ ...slot, order: index + 1 }));
    for (const cycle of second.slots[0].prescriptionsByCycle) for (const set of cycle.sets) set.targets.reps = { min: 10, max: 12 };
    // The catalog client is in week 4 of 6, as Today shows, with no deload. These steps change the block itself: its length or its deload.
    const resize = (cycles) => {
      for (const day of next.days) for (const slot of day.slots || []) {
        const list = slot.prescriptionsByCycle.slice(0, cycles);
        while (list.length < cycles) {
          const index = list.length + 1, copied = JSON.parse(JSON.stringify(list.at(-1)));
          copied.cycleIndex = index;
          for (const set of copied.sets) { set.id = `${set.id}-w${index}`; set.cycleIndex = index; }
          list.push(copied);
        }
        slot.prescriptionsByCycle = list;
      }
      next.cycles = cycles;
      if (next.request) next.request.cycles = cycles;
    };
    if (step === "length") resize(9);
    if (step === "shorter") resize(3);
    if (step === "deload") next.deloadCycles = [6];
    if (step === "no-deload") next.deloadCycles = [2];
    if (next.request) next.request.deloadCycles = next.deloadCycles;
    return { definition: next, customExercises: payload.program.customExercises || [], name: state.programMeta.name, now: Date.now() };
  }, step);
  if (step === "new") {
    // A program that shares no slot with the current one: a three-day full body the trainer generated.
    Object.assign(revised, await page.evaluate(() => {
      const catalog = window.RepForgeExerciseCatalog.snapshot();
      const mapped = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
        desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek: 3, sessionMinutes: 60,
        environment: { kind: "commercial_gym" },
      }, catalog);
      return { definition: window.RepForgeProgramCompiler.generateProgram(mapped.value, catalog).value, customExercises: [] };
    }));
    revised.name = (await page.evaluate(() => document.documentElement.lang === "pt-BR")) ? "Corpo inteiro" : "Full body";
  }
  const expiresAt = new Date(revised.now + 5 * 864e5).toISOString();
  const hash = step === "newer"
    ? await sealHandoff(page, relay, { document: { kind: "taurifer-program-handoff", version: 2 }, expiresAt })
    : await sealHandoff(page, relay, { name: revised.name, definition: revised.definition, customExercises: revised.customExercises, language: portuguese ? "pt" : "en", expiresAt,
      trainer: { displayName: "Rafael Lima", registration: "CREF 012345-G/SP" },
      message: portuguese ? "Mudei alguns exercícios neste bloco. Me conta como foi a primeira semana."
        : "Changed a few exercises for this block. Tell me how the first week feels." });
  if (step === "unavailable") relay.mode = "down";
  if (step === "expired") relay.records.clear();
  await page.evaluate((value) => { location.hash = value; }, hash);
  const expected = ["update", "draft", "new", "length", "deload", "no-deload", "shorter"].includes(step) ? "ready" : `error-${step}`;
  await page.waitForFunction((value) => document.getElementById("relayUpdateSheet")?.dataset.relayUpdate === value, expected, { timeout: 20000 });
  await page.waitForFunction(() => {
    const toast = document.querySelector("#toast");
    return !toast || toast.classList.contains("hidden");
  }, undefined, { timeout: 10000 });
  await sleep(page, 400);
}

/** Plan 086 slice 4: the send sheet over Today, against a fake relay with a fixed record id, expiry and key. */
async function relaySendTo(page, step) {
  const relay = fakeRelay({ fixedId: "BwcHBwcHBwcHBwcHBwcHBw", fixedExpiresAt: "2026-09-07T12:00:00.000Z" });
  await page.route("https://relay.taurifer.com/**", relay.handler);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: async () => {} });
    window.__repforgeLocalRelay = true;
    crypto.getRandomValues = (array) => { for (let i = 0; i < array.length; i++) array[i] = (i * 37 + 11) & 255; return array; };
  });
  if (step === "nothing") {
    // Nothing is waiting, so there is no card: the sheet opens from the Program row.
    await openProgram(page);
    await page.locator("#sendProgramSessions").evaluate((row) => row.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.click("#sendProgramSessions");
  } else {
    await page.locator("#todaySendCard:not(.hidden)").waitFor({ timeout: 20000 });
    await page.click("#sendCardSend");
  }
  const opened = step === "nothing" ? "nothing" : step === "too-many" ? "too-many" : "review";
  await page.waitForFunction((value) => {
    const sheet = document.getElementById("relaySendSheet");
    return sheet?.dataset.relaySend === value && sheet.classList.contains("is-open");
  }, opened, { timeout: 20000 });
  if (step === "unavailable") relay.mode = "down";
  if (step === "ready" || step === "unavailable") {
    await page.click("#relaySendSend");
    await page.waitForFunction((value) => document.getElementById("relaySendSheet")?.dataset.relaySend === value, step, { timeout: 20000 });
  }
  await page.evaluate(() => { document.activeElement?.blur(); document.querySelector("#relaySendSheet .sheet__body").scrollTop = 0; document.querySelector("#relaySendSheet").scrollTop = 0; });
  await sleep(page, 400);
}

async function relayShareTo(page, step) {
  const relay = fakeRelay({ fixedId: "BwcHBwcHBwcHBwcHBwcHBw", fixedExpiresAt: "2026-09-07T12:00:00.000Z" });
  await page.route("https://relay.taurifer.com/**", relay.handler);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: async () => {} });
    window.__repforgeLocalRelay = true;
    crypto.getRandomValues = (array) => { for (let i = 0; i < array.length; i++) array[i] = (i * 37 + 11) & 255; return array; };
  });
  if (step === "fallback") relay.mode = "down";
  await openShare(page);
  await page.waitForSelector('#shareSetupSheet[data-relay="start"]', { timeout: 20000 });
  if (step === "who") {
    await page.click("#shareSetupWho");
    const portuguese = await page.evaluate(() => document.documentElement.lang === "pt-BR");
    await page.fill("#shareSetupName", "Rafael Lima");
    await page.fill("#shareSetupMessage", portuguese
      ? "Começa leve na semana 1. Me conta como ficou o agachamento depois da segunda sessão."
      : "Start light in week 1. Tell me how the squat feels after the second session.");
    await page.evaluate(() => { document.activeElement?.blur(); document.querySelector("#shareSetupSheet .sheet__body").scrollTop = 0; document.querySelector("#shareSetupSheet").scrollTop = 0; });
  }
  if (step === "ready" || step === "fallback") {
    await page.click("#shareSetupCreate");
    await page.waitForFunction((fallback) => fallback
      ? !document.querySelector("#shareSetupWarn").classList.contains("hidden")
      : document.querySelector("#shareSetupSheet").dataset.relay === "ready", step === "fallback", { timeout: 20000 });
    // The local preview's port changes between runs: draw the link, and the code that encodes it, at the catalog origin.
    await stabilizeShareLink(page);
    await page.evaluate(() => {
      const qr = document.querySelector("#shareSetupQr");
      if (qr && qr.innerHTML) qr.innerHTML = window.RepForgeQrCode.toSvg(document.querySelector("#shareSetupLink").textContent);
    });
  }
  await sleep(page, 300);
}

async function progressSegment(page, segment) {
  await view(page, "stats");
  // Progress opens its pages from the Summary (a section's link, or the block card's Review row).
  const link = page.locator(`#segOverview [data-open-page="${segment}"]`).first();
  if (await link.isVisible().catch(() => false)) await link.click();
  else await page.evaluate((to) => window.__repforgeStatsNav.openStatsPage(to), segment);
  await sleep(page, 500);
  await statsBarSettled(page);
}

async function completeCompiledProgram(page, { days = 4, minutes = 90, edits = [] } = {}) {
  await page.waitForFunction(() => !!window.RepForgeExerciseCatalog?.snapshot?.() &&
    typeof window.__repforgeFinalizeProgramSetup === "function", undefined, { timeout: 15000 });
  await page.evaluate(async ({ days, minutes, edits }) => {
    // Plan 067: the legacy services.compile()/programStructure/compilerContext path is
    // retired. A canonical ProgramDefinition now comes from the same generator the
    // Recommend route itself drives, finalized the same way `__repforgeFinalizeProgramSetup` expects.
    const catalog = window.RepForgeExerciseCatalog.snapshot();
    const request = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
      desiredResult: "balanced", structuredExperience: "6_to_24m", daysPerWeek: days, sessionMinutes: minutes,
      environment: { kind: "commercial_gym" },
    }, catalog).value;
    const generated = window.RepForgeProgramCompiler.generateProgram(request, catalog);
    if (!generated.ok) throw new Error(`catalog compiler failed: ${JSON.stringify(generated.conflicts || generated)}`);
    // Block edits shaped as the installed editor writes them, so a Review
    // regeneration has something to carry, clamp or drop.
    const slots = generated.value.days.flatMap((day) => day.slots);
    for (const edit of edits) {
      const slot = slots.find((candidate) => new RegExp(edit.role).test(candidate.role));
      const cycle = slot.prescriptionsByCycle.find((item) => item.cycleIndex === edit.week);
      for (let added = 0; added < (edit.addSets || 0); added++) {
        cycle.sets.push({ ...structuredClone(cycle.sets.at(-1)), id: `catalog-edit-${slot.id}-${cycle.sets.length + 1}`,
          setIndex: cycle.sets.length + 1, rir: null, status: "manual", provenance: { source: "manual", policyVersion: "manual@1" } });
      }
      if (edit.restSeconds) for (const set of cycle.sets) { set.restSeconds = edit.restSeconds; set.status = "manual"; }
    }
    const finalized = await window.__repforgeFinalizeProgramSetup({
      programDefinition: generated.value, name: "Catalog transition program",
      answers: {}, destination: "log", origin: "first-run",
      draftConfirmed: true, telemetryRoute: "recommend",
      entrySource: { route: "recommend", fingerprint: "catalog-transition" },
    });
    if (!(finalized?.localOk || finalized?.idbOk)) throw new Error("catalog finalize failed");
    const state = JSON.parse(localStorage.getItem("repforge_v1"));
    state.programMeta.mesocycleStatus = "completed";
    // The production shell keeps the detailed Progress panels out of the
    // first-run empty state. Give transition frames one real session so they
    // exercise the completed-block Review surface without pretending that the
    // empty-device shell has evidence. Recovery scenarios replace this with
    // their own dated rows below.
    state.log = state.program.slice(0, 2).map((exercise, index) => ({
      session: "catalog-transition-session", date: state.programMeta.started,
      day: exercise.day, name: exercise.name, exerciseId: exercise.id, set: 1,
      load: 60 + index * 5, reps: 8, rir: 2, work: true,
      blockId: state.programMeta.blockId || undefined,
      created: state.programMeta.started + "T12:00:00.000Z",
      primary: exercise.primary, secondary: exercise.secondary,
      performedLibraryId: exercise.libraryId || undefined,
    }));
    const committed = await window.__repforgeCommitProposedState(state);
    if (!(committed?.localOk || committed?.idbOk)) throw new Error("catalog completion failed");
    await window.__repforgeStorage.flush();
  }, { days, minutes, edits });
  // The direct commit seam updates durable state and the in-memory owner,
  // but the capture is proving the post-boot surface. Reload so the
  // transition frames cannot depend on which view happened to be active
  // while the fixture was assembled.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 20000 });
  await sleep(page, 300);
}

async function openCompletedReview(page) {
  await progressSegment(page, "review");
}

async function openScheduleDiagnosis(page) {
  await openCompletedReview(page);
  await page.click('[data-review-action="schedule-repair"]');
  await page.waitForSelector("[data-diag-continue]");
  await statsBarSettled(page);
}

/**
 * A click scrolls its target into view, and Progress's scroll-edge bar follows the page title through an
 * IntersectionObserver that reports asynchronously: the frame waits until the bar agrees with where the title is.
 */
async function statsBarSettled(page) {
  await page.waitForFunction(() => {
    const bar = document.querySelector("#statsTopbar"), title = document.querySelector("#stats .pagehead .page-title");
    if (!bar || !title) return true;
    const cutoff = Math.ceil(document.querySelector("#logTopbar")?.getBoundingClientRect().bottom || 44) || 44;
    const box = title.getBoundingClientRect();
    const hidden = box.height > 0 && (box.bottom <= cutoff || box.top >= innerHeight);
    return bar.classList.contains("is-scrolled") === hidden;
  }, undefined, { polling: "raf", timeout: 10000 });
  await sleep(page, 300);
}

async function openSiblingPreview(page, kind) {
  await completeCompiledProgram(page, { edits: kind === "sessions_too_long"
    ? [{ role: "Accessory$", week: 1, addSets: 20 }, { role: "PrimaryCompound$", week: 1, restSeconds: 3600 }]
    : [{ role: "PrimaryCompound$", week: 2, addSets: 1 }] });
  await openScheduleDiagnosis(page);
  if (kind === "sessions_too_long") await page.click('[data-diag="sessions_too_long"]');
  if (kind === "sessions_too_long") await page.fill("[data-diag-target]", "60");
  else await page.click('[data-diag-days="3"]');
  await page.click("[data-diag-continue]");
  await page.waitForSelector("[data-preview-confirm]", { timeout: 20000 });
  // The state's subject is the proposed plan and its confirm: end with the confirm in view above the dock.
  await page.evaluate(() => document.querySelector("[data-preview-confirm]")?.scrollIntoView({ block: "center" }));
  await statsBarSettled(page);
}

async function openRecoveryPreview(page) {
  await completeCompiledProgram(page);
  await page.evaluate(async () => {
    const state = JSON.parse(localStorage.getItem("repforge_v1"));
    const start = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    state.programMeta.started = start;
    state.programMeta.mesocycleStatus = "completed";
    state.log = [];
    const blockId = state.programMeta.blockId || undefined;
    for (const [index, exercise] of state.program.entries()) for (const [offset, load] of [[7, 50 + index], [1, 50 + index]]) {
      const date = new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
      state.log.push({ session: `recovery-${offset}-${index}`, date, day: exercise.day, name: exercise.name,
        exerciseId: exercise.id, set: 1, load, reps: 8, rir: 2, work: true,
        blockId,
        primary: exercise.primary, secondary: exercise.secondary,
        performedLibraryId: exercise.libraryId || undefined,
        created: `${date}T12:00:00.000Z` });
    }
    // The completed-program seed contributes one ordinary exposure. Add a
    // current, lower-rep exposure so the real paired-session comparison
    // produces maintained/declined pattern evidence for the recovery gate.
    const currentDate = new Date(Date.now()).toISOString().slice(0, 10);
    for (const [index, exercise] of state.program.entries()) {
      state.log.push({
        session: "recovery-current-" + index, date: currentDate, day: exercise.day,
        name: exercise.name, exerciseId: exercise.id, set: 1, load: 40,
        reps: 6, rir: 2, work: true, primary: exercise.primary,
        blockId,
        secondary: exercise.secondary, performedLibraryId: exercise.libraryId || undefined,
        created: currentDate + "T13:00:00.000Z",
      });
    }
    const committed = await window.__repforgeCommitProposedState(state);
    if (!(committed?.localOk || committed?.idbOk)) throw new Error("catalog evidence commit failed");
    await window.__repforgeStorage.flush();
  });
  await openCompletedReview(page);
  await page.click('[data-review-action="recovery-week"]');
  await statsBarSettled(page);
}

async function recoveryPreview(page) {
  await openRecoveryPreview(page);
  await page.click('[data-recovery-answer="Yes"]');
  await page.waitForSelector("[data-preview-confirm]", { timeout: 20000 });
  await statsBarSettled(page);
}

async function confirmRecovery(page) {
  await recoveryPreview(page);
  await page.click("[data-preview-confirm]");
  await page.waitForSelector(".review__staged", { timeout: 20000 });
  // The commit toast is written through two animation frames so repeated
  // captures do not announce the same message without a DOM change. Wait for
  // that final text before closing the staged flow; otherwise a busy runner
  // can photograph the toast shell and an intermediate review layout.
  const waitForRecoveryToast = () => page.waitForFunction(() => {
    const toast = document.querySelector("#toast");
    return toast && !toast.classList.contains("hidden") && toast.textContent.trim();
  }, undefined, { timeout: 5000 });
  await waitForRecoveryToast();
  await page.click("[data-flow-cancel]");
  await waitForRecoveryToast();
  await page.waitForFunction(() => {
    const toast = document.querySelector("#toast");
    return !toast || toast.classList.contains("hidden");
  }, undefined, { timeout: 5000 });
  await sleep(page, 400);
  await statsBarSettled(page);
}

/** A Settings disclosure animates its height; the frame is placed once it has its final size. */
async function disclosureSettled(page) {
  await page.waitForFunction(() => {
    if (document.querySelector(".is-collapsing")) return false;
    for (const el of document.querySelectorAll('[style*="will-change"]')) {
      if (el.style.willChange && el.style.willChange !== "auto") return false;
    }
    for (const panel of document.querySelectorAll('[id$="Panel"]')) {
      if (panel.style.height || panel.style.overflow === "hidden") return false;
    }
    return true;
  }, undefined, { timeout: 5000 }).catch(() => {});
  await settled(page);
}

async function openSettings(page, anchor) {
  await page.evaluate(() => window.__repforgeShowSettings());
  await sleep(page, 500);
  if (!anchor) return;
  await page.evaluate((sel) => {
    document.querySelector(sel)?.closest("label, .settings-row, .settings-group")
      ?.scrollIntoView({ block: "center" });
  }, anchor);
  await sleep(page, 250);
}

/** Both axes: a click Playwright retries can scroll the sheet sideways, and at 200% text some rows are wider than it. */
export async function resetSheetScroll(page, selector) {
  await page.locator(selector).evaluate((element) => { element.scrollTop = 0; element.scrollLeft = 0; });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/**
 * Pin a sheet's scroll to its end rather than its start: a frame that must
 * show an element near the bottom (the busy delete/archive button) needs a
 * fixed *maximum* scrollTop, not zero. Wait for web fonts first — the form's
 * scrollHeight shifts as chip rows and labels finish laying out, and reading
 * scrollHeight before that settles reproduces the same race this is fixing.
 */
async function pinSheetScrollToEnd(page, selector) {
  await page.evaluate(() => document.fonts.ready);
  await page.locator(selector).evaluate((element) => { element.scrollTop = element.scrollHeight - element.clientHeight; });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function createInUseCustomExercise(page) {
  const result = await page.evaluate(async () => {
    const created = await window.__repforgeSaveCustomExercise({
      name: "Paused cable row",
      equipment: ["machine"],
      primary: "Mid/upper back",
      secondary: "Biceps",
      notes: "Seat 4, handles at chest height",
    });
    if (created?.result?.committed !== true || created?.result?.settled !== true || !created.entry?.id)
      throw new Error("The archive evidence custom definition did not settle");
    const proposal = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
    const row = proposal.program?.[0];
    if (!row) throw new Error("The archive evidence fixture has no program row");
    proposal.log = Array.isArray(proposal.log) ? proposal.log : [];
    proposal.log.push({
      session: "ui-screen-custom-archive-history",
      date: "2026-01-03",
      day: row.day,
      exerciseId: "ui-screen-custom-archive-slot",
      name: created.entry.name,
      performedName: created.entry.name,
      performedMovementId: `library:${created.entry.id}`,
      set: 1,
      load: 10,
      reps: 8,
      rir: 2,
      created: "2026-01-03T12:00:00.000Z",
    });
    const linked = await window.__repforgeCommitProposedState(proposal);
    if (linked?.committed !== true || linked?.settled !== true)
      throw new Error("The archive evidence log identity did not settle");
    return created.entry.id;
  });
  await page.evaluate(id => window.__repforgeEditCustom(id), result);
  await page.waitForSelector("#exCustomSheet.is-open", { timeout: 20000 });
  return result;
}

/**
 * Set 1 of the squat logged at 102.5 x 8 with RIR 1, which starts the rest. The catalog pins `Date`, so the
 * clock stands where the rest started: 2:00 of 2:00 until the scenario moves it through the rest controls.
 */
async function startInlineRest(page) {
  await focusMode(page);
  await logCurrentSet(page, { load: "102.5", reps: "8", rir: "1" });
  // The rest timer redesign: the rest rises as a tab out of the shelf's top edge (no clock in the card).
  await page.waitForSelector("#workout .exercise.is-current .focus-shelf #restTab", { timeout: 20000 });
}

/** Plan 077 PR 3: Focus on the first lift that can take a max set, every working set but its last logged at 45 × 12 with
 *  2 left, and the rest running, so the prompt is up. */
async function maxSetRest(page, { exerciseId = null } = {}) {
  await focusMode(page);
  await page.evaluate(() => { state.settings.maxSetPrompts = true; });
  const at = await page.evaluate((exerciseId) => {
    const draft = window.__repforgeWorkoutDraft.current();
    return focusList().findIndex((ex) => {
      if (exerciseId && ex.id !== exerciseId) return false;
      const de = draft.exercises[ex.id];
      const working = de ? de.setOrder.map((id) => de.sets[id]).filter((set) => set.role === "working") : [];
      return working.length >= 2 && MaxSetUi.maxSetEligibility(de, working.at(-1)).eligible;
    });
  }, exerciseId);
  if (at < 0) throw new Error("No lift in the fixture can take a max set");
  await page.evaluate((i) => window.__repforgeFocus.to(i), at);
  await page.waitForFunction((i) => focusIndex === i, at, { timeout: 20000 });
  for (let guard = 0; guard < 12; guard++) {
    const left = await page.evaluate(() => {
      const draft = window.__repforgeWorkoutDraft.current(), ex = focusList()[focusIndex], de = draft.exercises[ex.id];
      return de.setOrder.map((id) => de.sets[id]).filter((set) => set.role === "working" && set.completion === "pending").length;
    });
    if (left <= 1) break;
    await logFixtureSet(page, { load: "45", reps: "12", rir: "2" });
  }
  await page.waitForSelector('#workout .exercise.is-current .resttip[data-tip="max-set"]', { state: "visible", timeout: 20000 });
}

/** Log the current lift's next set at these values, through the draft's own commands (its fields are metrics, which
 *  logCurrentSet does not type into), then Log set. */
async function logFixtureSet(page, values) {
  const target = await page.evaluate(async (v) => {
    const draft = window.__repforgeWorkoutDraft.current(), ex = focusList()[focusIndex], de = draft.exercises[ex.id];
    const set = de.setOrder.map((id) => de.sets[id]).find((item) => item.completion === "pending");
    const at = { exerciseInstanceId: ex.id, setId: set.setId };
    const bySemantic = { loadKg: v.load, reps: v.reps };
    for (const metric of set.programmed.metrics || []) {
      if (bySemantic[metric.semantic] != null) await window.__repforgeWorkoutDraft.dispatch("editMetricValue", { ...at, metricId: metric.id, value: bySemantic[metric.semantic] });
    }
    if (!set.programmed.metrics) for (const field of ["load", "reps"]) {
      if (v[field] != null) await window.__repforgeWorkoutDraft.dispatch("editSetField", { ...at, field, value: v[field] });
    }
    if (v.rir != null) await window.__repforgeWorkoutDraft.dispatch("editSetField", { ...at, field: "rir", value: v.rir });
    await window.__repforgeWorkoutDraft.flush();
    window.renderWorkout?.();
    return at;
  }, values);
  await page.locator("#workout .exercise.is-current .saveset").click({ timeout: 20000 });
  await page.waitForFunction((at) => window.__repforgeWorkoutDraft.current()?.exercises?.[at.exerciseInstanceId]?.sets?.[at.setId]?.completion !== "pending",
    target, { timeout: 20000 });
  await sleep(page, 300);
}

/** The live Focus lift swapped for a catalog movement, through the production substitution. */
async function swapCurrentExercise(page, name) {
  const swapped = await page.evaluate((wanted) => {
    const entry = window.RepForgeExerciseCatalog.snapshot().exercises.find((item) => item.name === wanted);
    return applyCustomSub(focusList()[focusIndex].id, entry.name, entry.id);
  }, name);
  if (!swapped) throw new Error(`The catalog state could not swap to ${name}`);
}

/** Logs the live set of a lift measured by its units (`kg`, `seconds`, `metres`). */
async function logMetricSet(page, values) {
  await page.evaluate(async (byUnit) => {
    const api = window.__repforgeWorkoutDraft, ex = focusList()[focusIndex], de = api.current().exercises[ex.id];
    const set = de.setOrder.map((id) => de.sets[id]).find((item) => item.completion === "pending");
    const at = { exerciseInstanceId: ex.id, setId: set.setId };
    for (const metric of set.programmed.metrics) {
      if (byUnit[metric.unit] != null) await api.dispatch("editMetricValue", { ...at, metricId: metric.id, value: byUnit[metric.unit] });
    }
    await api.dispatch("editSetField", { ...at, field: "rir", value: "2" });
    await api.flush();
    window.renderWorkout?.();
  }, values);
  await page.locator("#workout .exercise.is-current .saveset").click({ timeout: 20000 });
  await page.locator("#workout .exercise.is-current [data-editn]").first().waitFor({ state: "attached", timeout: 20000 });
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  await focusScrollSettled(page);
}

async function maxSetStarted(page) {
  await maxSetRest(page);
  await page.locator("#workout .exercise.is-current [data-maxset-guess]").click({ timeout: 20000 });
  await page.waitForSelector("#maxSetSheet.is-open", { timeout: 20000 });
  await page.locator("#maxSetStart").click();
  await page.waitForFunction(() => document.querySelector("#maxSetSheet")?.hidden === true, undefined, { timeout: 20000 });
  await page.waitForSelector("#workout .exercise.is-current .shelf__field--failure", { timeout: 20000 });
}

/** The sheet's blocks are the spec 4.3 contract: each carries the lead it opens with. */
async function expectWhyLeads(page, leads) {
  const found = await page.$$eval("#whyBody .whysheet__block", (nodes) => nodes.map((node) => node.dataset.lead));
  for (const lead of leads) {
    if (!found.includes(lead)) throw new Error(`The Why sheet should lead with "${lead}"; it has ${JSON.stringify(found)}`);
  }
}

// Weight+Reps metric ids (plan067-engine-replacement brief), reused by the
// adaptive Why fixture below.
const ADAPTIVE_WEIGHT_METRIC_ID = "2555c6f170d8805cafa6d16d3fdddbaa";
const ADAPTIVE_REPS_METRIC_ID = "2555c6f170d88072bbf6d9ad3f16ea86";

async function fillAdaptiveShelf(page, metricId, value) {
  const input = page.locator(`#workout .exercise.is-current .focus-shelf input[data-metric-id="${metricId}"]`);
  await input.waitFor({ state: "attached", timeout: 10000 });
  if (await input.getAttribute("aria-hidden") === "true") {
    await openShelfField(page, `#workout .exercise.is-current .focus-shelf [data-shelf-field="metric_${metricId}"]`);
  }
  await input.fill(String(value));
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
}

/** Log one set of the current exercise through the real metric shelf (test/why-sheet.mjs's pattern). */
async function logAdaptiveSet(page, slotId, ordinal, { load, reps, rir }) {
  await fillAdaptiveShelf(page, ADAPTIVE_WEIGHT_METRIC_ID, load);
  await fillAdaptiveShelf(page, ADAPTIVE_REPS_METRIC_ID, reps);
  const rirInput = page.locator(`#workout .exercise.is-current input[data-k="${slotId}_${ordinal}_rir"]`);
  if (await rirInput.getAttribute("aria-hidden") === "true") {
    await page.locator('#workout .exercise.is-current .focus-shelf [data-shelf-field="rir"]').click();
  }
  await page.locator('#workout .exercise.is-current .focus-shelf [data-effchip][data-e="' + rir + '"]').click();
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  await page.locator(`#workout .exercise.is-current [data-save="${slotId}_${ordinal}"]`).click();
  await sleep(page, 500);
}

/**
 * A real generated program (muscle growth, 4 days, commercial gym) with one
 * prior logged session on its first day's first Weight+Reps slot, so the
 * adaptive engine has comparable history to recommend from. Plan 067 retired
 * the old range-engine Why leads ("top"/"load"/"reps"/"set1"/"set2"); on a
 * generated program the sheet is built by engineWhyModel/engineWhyRows and
 * always leads with "engine-anchor", "engine-target" and "engine-assumptions".
 */
async function adaptiveWhyFixture(page,{daysAgo=7}={}) {
  const state = await installGeneratedProgram(page, { name: "Why sheet proof" });
  const day = state.program[0]?.day;
  const row = state.program.find((candidate) => candidate.day === day && isWeightRepsSlot(definitionSlot(state.programMeta, candidate)));
  if (!row) throw new Error("adaptive Why fixture: no Weight+Reps slot on the generated program's first day");
  const past = new Date(Date.parse(CAPTURE_NOW));
  past.setUTCDate(past.getUTCDate() - daysAgo);
  const pastDate = past.toISOString().slice(0, 10);
  state.log = [
    metricLogRow(state.programMeta, row, { session: "why-history", date: pastDate, set: 1, load: 40, reps: 8, rir: 2 }),
    metricLogRow(state.programMeta, row, { session: "why-history", date: pastDate, set: 2, load: 40, reps: 7, rir: 1 }),
  ];
  // A plain localStorage overwrite leaves IndexedDB on the finalize's own
  // revision, and recovery against the mismatched replica hangs boot; seed()
  // (the fixture harness's own reset) writes both replicas and reloads.
  await seed(page, state);
  await page.evaluate((d) => window.__repforgeEnterWorkout({ day: d }), day);
  await page.waitForSelector("#workout.is-focus .exercise.is-current", { timeout: 15000 });
  return row;
}

/** The Why sheet for one lift of the Direction D mixed day, opened from its Focus card. */
function whyOnMixedDay(exerciseId, leads) {
  return async (page) => {
    await enterWorkout(page, { day: "Day 2 · mixed" });
    await page.evaluate((id) => window.__repforgeGoToLogExercise(id), exerciseId);
    await sleep(page, 500);
    await page.click(`#workout .exercise.is-current[data-ex="${exerciseId}"] [data-why]`);
    await page.waitForSelector("#whySheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
    await expectWhyLeads(page, leads);
  };
}

async function startWhyViewportTracking(page, exerciseId, index) {
  await page.evaluate(({ id, index }) => {
    const contexts = new Set();
    const events = [];
    const active = new Map();
    const seen = new WeakSet();
    const round = value => Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
    const rect = element => {
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { x: round(box.x), y: round(box.y), top: round(box.top), right: round(box.right),
        bottom: round(box.bottom), left: round(box.left), width: round(box.width), height: round(box.height) };
    };
    const ownerName = owner => {
      if (owner === document || owner === window || owner === document.scrollingElement) return "document";
      if (owner?.classList?.contains("fcard__context")) {
        const article = owner.closest(".exercise");
        return `focus-context:${article?.dataset.ex || article?.dataset.peek || "unknown"}`;
      }
      return owner?.id ? `#${owner.id}` : owner?.tagName?.toLowerCase() || "unknown";
    };
    const ownerOffset = owner => {
      const element = owner === document || owner === window ? document.scrollingElement : owner;
      return { owner: ownerName(owner), top: round(element ? element.scrollTop : window.scrollY),
        left: round(element ? element.scrollLeft : window.scrollX), rect: rect(element) };
    };
    const scrollOwner = event => event.target === document || event.target === window
      ? document.scrollingElement : event.target;
    const record = (kind, event) => {
      if (seen.has(event)) return;
      seen.add(event);
      const owner = scrollOwner(event);
      if (kind === "scroll") active.set(owner, true);
      else active.delete(owner);
      events.push({ kind, at: round(performance.now()), ...ownerOffset(owner),
        activeOwners: [...active.keys()].map(ownerName) });
    };
    const onScroll = event => record("scroll", event);
    const onScrollEnd = event => record("scrollend", event);
    const attachTargetContext = () => {
      for (const context of document.querySelectorAll("#workout .exercise .fcard__context")) {
        const article = context.closest(".exercise");
        if (article?.dataset.ex !== id && article?.dataset.peek !== id) continue;
        if (contexts.has(context)) continue;
        contexts.add(context);
        context.addEventListener("scroll", onScroll, { passive: true });
        context.addEventListener("scrollend", onScrollEnd, { passive: true });
      }
    };
    const observer = new MutationObserver(attachTargetContext);
    observer.observe(document.documentElement, { subtree: true, childList: true });
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("scrollend", onScrollEnd, { capture: true, passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", onScrollEnd, { passive: true });

    const snapshot = () => {
      const current = document.querySelector("#workout.is-focus .exercise.is-current");
      const context = current?.querySelector(".fcard__context");
      const button = current?.querySelector("[data-why]");
      const shell = document.querySelector("#workoutShell");
      const contextRect = rect(context), buttonRect = rect(button);
      return {
        selectedExerciseId: current?.dataset.ex || null,
        focus: document.querySelector("#workout")?.classList.contains("is-focus") || false,
        route: {
          bodyClass: document.body.className,
          activeView: document.querySelector(".view.active")?.id || null,
          shell: rect(shell), shellClass: shell?.className || null,
        },
        scroll: {
          windowY: round(window.scrollY), windowX: round(window.scrollX),
          documentY: round(document.scrollingElement?.scrollTop || 0),
          logY: round(document.querySelector("#log")?.scrollTop || 0),
          shellY: round(document.querySelector("#workoutShell")?.scrollTop || 0),
          workoutY: round(document.querySelector("#workout")?.scrollTop || 0),
          contextY: round(context?.scrollTop || 0),
        },
        geometry: {
          article: rect(current), context: contextRect, heading: rect(current?.querySelector(".fx-head")),
          cue: rect(current?.querySelector(".fx-cue")), why: buttonRect,
          whyInsideContext: !!(buttonRect && contextRect && buttonRect.top >= contextRect.top - 1
            && buttonRect.bottom <= contextRect.bottom + 1 && buttonRect.left >= contextRect.left - 1
            && buttonRect.right <= contextRect.right + 1 && buttonRect.top >= 0
            && buttonRect.bottom <= document.documentElement.clientHeight),
          deckClass: document.querySelector("#focusDeck")?.className || null,
          trackClass: document.querySelector("#focusTrack")?.className || null,
          trackTransform: getComputedStyle(document.querySelector("#focusTrack") || document.body).transform,
          whySheetOpen: document.querySelector("#whySheet")?.classList.contains("is-open") || false,
        },
      };
    };
    const tracker = {
      exerciseId: id, navigationIndex: index, events, active, contexts,
      beforeClick: null, afterSheet: null, captured: null,
      snapshot,
      report: () => ({
        exerciseId: id,
        navigation: index === 0 ? "first-focus-exercise" : "focus-progress-segment",
        navigationIndex: index,
        beforeClick: tracker.beforeClick,
        afterSheet: tracker.afterSheet,
        captured: tracker.captured || snapshot(),
        globalOwners: ["document", "window"],
        pendingScrollOwners: [...active.keys()].map(ownerName),
        scrollEventCount: events.length,
        scrollEvents: events,
        trackedOwners: [...contexts].map(ownerName),
      }),
      stop: () => {
        observer.disconnect();
        document.removeEventListener("scroll", onScroll, true);
        document.removeEventListener("scrollend", onScrollEnd, true);
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("scrollend", onScrollEnd);
        for (const context of contexts) {
          context.removeEventListener("scroll", onScroll);
          context.removeEventListener("scrollend", onScrollEnd);
        }
        delete window.__whyCatalogViewport;
      },
    };
    window.__whyCatalogViewport = tracker;
    attachTargetContext();
  }, { id: exerciseId, index });
}

async function waitForWhyViewport(page, exerciseId, phase) {
  const result = await page.evaluate(({ id, phase: targetPhase }) => new Promise((resolve) => {
    const tracker = window.__whyCatalogViewport;
    const started = performance.now();
    const timeoutMs = 10000;
    const workoutRect = () => {
      const element = document.querySelector("#workout");
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    let prior = "";
    let stableFrames = 0;
    let last = null;
    const tick = () => {
      last = tracker?.snapshot();
      const current = document.querySelector("#workout.is-focus .exercise.is-current");
      const track = document.querySelector("#focusTrack");
      const deck = document.querySelector("#focusDeck");
      const shell = document.querySelector("#workoutShell");
      const workoutBounds = workoutRect();
      const selected = current?.dataset.ex === id;
      const sheetOpen = document.querySelector("#whySheet")?.classList.contains("is-open") || false;
      const viewportVisible = targetPhase !== "beforeClick" || last?.geometry?.whyInsideContext;
      const targetGeometry = last?.geometry?.why?.width > 0 && last?.geometry?.why?.height > 0;
      const routeSettled = !document.body.classList.contains("is-pushing")
        && !shell?.classList.contains("is-push-over") && Math.abs(workoutBounds?.x ?? Infinity) < 1;
      const ready = !!tracker && selected && targetGeometry && routeSettled
        && tracker.active.size === 0 && viewportVisible
        && !track?.classList.contains("is-settling") && !deck?.classList.contains("is-swiping")
        && (targetPhase !== "afterSheet" || sheetOpen);
      const signature = ready ? JSON.stringify(last) : "";
      stableFrames = ready && signature === prior ? stableFrames + 1 : ready ? 1 : 0;
      prior = signature;
      if (ready && stableFrames >= 3) {
        const completion = tracker.events.length ? "scrollend" : "no-scroll";
        const settled = { ...last, scrollCompletion: completion, scrollEventCount: tracker.events.length, stableFrames };
        if (targetPhase === "beforeClick") tracker.beforeClick = settled;
        else if (targetPhase === "afterSheet") tracker.afterSheet = settled;
        resolve({ ok: true, ...settled });
        return;
      }
      if (performance.now() - started >= timeoutMs) {
        resolve({ ok: false, phase: targetPhase, timeoutMs, snapshot: last,
          activeOwners: [...(tracker?.active?.keys() || [])].map(owner => {
            if (owner === document.scrollingElement) return "document";
            const article = owner?.closest?.(".exercise");
            return article ? `focus-context:${article.dataset.ex || article.dataset.peek || "unknown"}` : owner?.id || owner?.tagName || "unknown";
          }), scrollEvents: tracker?.events || [] });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { id: exerciseId, phase });
  if (!result?.ok) throw new Error(`Why capture ${phase} did not settle: ${JSON.stringify(result)}`);
  return result;
}

async function whyViewportOperation(page, label, operation) {
  try {
    return await operation();
  } catch (error) {
    const geometry = await page.evaluate(() => {
      const tracker = window.__whyCatalogViewport;
      if (tracker) return tracker.report();
      const describe = element => {
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { className: element.className, x: box.x, y: box.y, width: box.width, height: box.height };
      };
      return { bodyClass: document.body.className, activeView: document.querySelector(".view.active")?.id || null,
        scroll: { windowY: window.scrollY, documentY: document.scrollingElement?.scrollTop || 0 },
        workout: describe(document.querySelector("#workout")), shell: describe(document.querySelector("#workoutShell")),
        current: describe(document.querySelector("#workout .exercise.is-current")) };
    }).catch(() => ({ unavailable: true }));
    throw new Error(`${label}: ${JSON.stringify(geometry)}`, { cause: error });
  }
}

async function navigateToWhy(page, { exerciseId, day, index = 0 }) {
  await startWhyViewportTracking(page, exerciseId, index);
  await page.evaluate((targetDay) => window.__repforgeEnterWorkout({ day: targetDay }), day);
  await whyViewportOperation(page, "Focus did not mount for Why capture", () =>
    page.waitForSelector("#workout.is-focus .exercise.is-current", { timeout: 10000 }));
  if (index > 0) {
    await whyViewportOperation(page, `Focus progress did not select ${exerciseId}`, () =>
      page.locator(`#woProgress [data-focusgo="${index}"]`).click({ timeout: 10000 }));
  }
  await waitForWhyViewport(page, exerciseId, "selected");
  const why = page.locator(`#workout .exercise.is-current[data-ex="${exerciseId}"] [data-why]`);
  await whyViewportOperation(page, `Why control did not reach the viewport for ${exerciseId}`,
    () => why.scrollIntoViewIfNeeded({ timeout: 10000 }));
  await waitForWhyViewport(page, exerciseId, "beforeClick");
  await whyViewportOperation(page, `Why sheet did not open for ${exerciseId}`, async () => {
    await why.click({ timeout: 10000 });
    await page.waitForSelector("#whySheet.is-open", { timeout: 10000 });
  });
  await waitForWhyViewport(page, exerciseId, "afterSheet");
}

async function whyOnBuildRange(page) {
  const row = catalogState().program[0];
  await navigateToWhy(page, { exerciseId: row.id, day: row.day });
  await expectWhyLeads(page, ["manual"]);
  const text = await page.locator('#whyBody [data-lead="manual"] .whysheet__text').textContent();
  const expected = await page.evaluate(() => window.RepForgeI18n.t("why.manual"));
  if (text?.trim() !== expected) throw new Error(`The Build-backed manual Why sentence was ${JSON.stringify(text)}`);
}

async function whyOnGeneratedPerSide(page) {
  const target = await page.evaluate(async (request) => {
    const catalog = window.RepForgeExerciseCatalog.snapshot();
    const generated = window.RepForgeProgramCompiler.generateProgram(request, catalog);
    if (!generated.ok) throw new Error(`generation failed: ${JSON.stringify(generated.conflicts || generated)}`);
    const definition = generated.value;
    const perSide = definition.days.filter((day) => day.kind === "training").flatMap((day) =>
      day.slots.map((slot) => ({ day, slot }))).find(({ slot }) =>
      slot.metricDefinitions.some((metric) => metric.semantic === "loadPerSideKg") &&
      slot.metricDefinitions.some((metric) => metric.semantic === "repsPerSide"));
    if (!perSide) return null;
    const source = catalog.exercises.find((entry) => entry.id === "3895c6f170d88002b51fdf96c7dc50e1");
    const metrics = window.RepForgeExerciseMetrics.definitionsForIds(source?.exerciseMetrics || []);
    if (!source || !metrics?.ok) throw new Error("The ambiguous per-side catalog source or its canonical metric definitions are unavailable");
    perSide.slot.exerciseId = source.id;
    perSide.slot.sourceExerciseIds = [source.id];
    perSide.slot.exerciseTypeId = source.exerciseType;
    perSide.slot.displayName = source.name;
    perSide.slot.musclePurposeIds = [...source.primaryFeatureMuscle];
    perSide.slot.movementPatternIds = [...source.movementPattern];
    perSide.slot.metricIds = [...source.exerciseMetrics];
    perSide.slot.metricDefinitions = metrics.value;
    perSide.slot.metricOrigin = "source_catalog";
    perSide.slot.lateralityIds = [...source.laterality];
    perSide.slot.executionMode = null;
    perSide.slot.loadingModel = { ...perSide.slot.loadingModel, bodyweightCoefficient: source.bodyweight };
    for (const cycle of perSide.slot.prescriptionsByCycle) {
      for (const set of cycle.sets) {
        set.targets = { repsPerSide: { min: 6, max: 10 }, loadPerSideKg: { min: 20, max: 35 } };
      }
    }
    const valid = window.RepForgeProgramCompiler.validateProgramDefinition(definition, catalog, []);
    if (!valid.ok) throw new Error(`The unknown-mode generated slot is invalid: ${JSON.stringify(valid.issues)}`);
    await window.__repforgeFinalizeProgramSetup({
      programDefinition: definition, name: "Why setup proof", answers: {}, destination: "log", origin: "first-run",
      draftConfirmed: true, telemetryRoute: "recommend", entrySource: { route: "recommend", fingerprint: "why-sheet-067" },
    });
    await window.__repforgeStorage.flush();
    const program = JSON.parse(localStorage.getItem("repforge_v1") || "{}").program || [];
    const row = program.find((candidate) => candidate.slotId === perSide.slot.id);
    const dayRows = program.filter((candidate) => candidate.day === perSide.day.name);
    return row && { id: row.id, day: perSide.day.name, mode: perSide.slot.executionMode,
      sourceId: source.id,
      index: dayRows.findIndex((candidate) => candidate.id === row.id) };
  }, WHY_REQUEST);
  if (!target || target.mode !== null || target.sourceId !== PER_SIDE_MODE_MISSING_EXERCISE)
    throw new Error(`The generated per-side fixture does not have a genuinely missing mode: ${JSON.stringify(target)}`);
  await page.waitForFunction(() => {
    const toast = document.querySelector("#toast");
    return !toast || toast.classList.contains("hidden");
  }, undefined, { timeout: 10000 });
  await navigateToWhy(page, { exerciseId: target.id, day: target.day, index: target.index });
  const truth = await page.evaluate((id) => {
    const ex = window.__repforgeProgression.programSlot(id);
    const rec = window.__repforgeProgression.recommendation(ex);
    return { status: rec.status, reasonCodes: rec.reasonCodes, load: rec.load };
  }, target.id);
  if (truth.status !== "configuration_required" || !truth.reasonCodes?.includes("execution_context_required") || truth.load != null)
    throw new Error(`The ambiguous generated slot lost its execution-mode requirement or acquired a load: ${JSON.stringify(truth)}`);
  await expectWhyLeads(page, ["setup"]);
  const text = await page.locator('#whyBody [data-lead="setup"] .whysheet__text').textContent();
  const expected = await page.evaluate(() => window.RepForgeI18n.t("why.setup.execution_mode"));
  if (text?.trim() !== expected) throw new Error(`The generated per-side Why sentence was ${JSON.stringify(text)}`);
}

async function focusPerSideTarget(page) {
  await installPerSideHistory(page, { bodyweightAssumption: true });
  const row = await page.evaluate((libraryId) => {
    const state = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
    return state.program?.find((entry) => entry.libraryId === libraryId) || null;
  }, PER_SIDE_READING_EXERCISES.bilateral);
  if (!row) throw new Error("The generated program has no bilateral per-side press row");
  await page.evaluate((id) => window.__repforgeGoToLogExercise(id), row.id);
  await page.waitForSelector("#workout.is-focus .exercise.is-current", { timeout: 15000 });
  await page.waitForFunction((id) => document.querySelector("#workout .exercise.is-current")?.dataset.ex === id,
    row.id, { timeout: 15000 });
  const result = await page.evaluate(({ id, loadMetricId }) => {
    const exercise = window.__repforgeProgression.programSlot(id);
    const recommendation = window.__repforgeProgression.recommendation(exercise);
    const target = recommendation.targetSets?.find(item => item.prescription?.setIndex === 1)?.result;
    const input = document.querySelector(`#workout .exercise.is-current input[data-metric-id="${loadMetricId}"]`);
    return {
      engineStatus: recommendation.engineStatus,
      targetLoad: target?.targets?.loadPerSideKg,
      prefillsPerSide: Number(input?.value) === target?.targets?.loadPerSideKg,
      assumptions: target?.loadingAssumptions,
      slotMode: exercise.executionMode,
    };
  }, { id: row.id, loadMetricId: PER_SIDE_LOAD_METRIC });
  if (result.engineStatus !== "recommended" || !(result.targetLoad > 0) || !result.prefillsPerSide
    // The press moves 0.038 of the body, below the material threshold (owner rule, 2026-11-05): it counts no bodyweight.
    || result.assumptions?.externalLoadMultiplier !== 2 || result.assumptions?.bodyweightContributionKg !== 0) {
    throw new Error(`The generated Focus fixture does not show its per-side target with no bodyweight share: ${JSON.stringify(result)}`);
  }
  const presentation = await page.evaluate((metricId) => {
    const field = document.querySelector(`#workout .exercise.is-current [data-metric="${metricId}"]`);
    const label = field?.querySelector(".shelf__lab")?.textContent?.trim() || "";
    return {
      fieldText: field?.textContent?.trim() || "",
      label,
      whyOpen: document.querySelector("#whySheet")?.classList.contains("is-open") || false,
    };
  }, PER_SIDE_LOAD_METRIC);
  const expectedLabel = await page.evaluate(() => window.RepForgeI18n.t("focus.metric.load_per_side_kg"));
  if (!presentation.fieldText.includes(String(result.targetLoad)) || !presentation.label.startsWith(expectedLabel) || presentation.whyOpen) {
    throw new Error(`The ordinary Focus state does not show its per-side prefill and label without opening Why: ${JSON.stringify({ result, presentation, expectedLabel })}`);
  }
}

/**
 * Opens the Why sheet from a Focus card with the page in one place every run. The sheet rests at its medium detent
 * (ADR 0023), so the Focus page under it shows in the frame; a locator tap scrolls the link in only "if needed", by
 * an amount that depends on when layout settles. So the page is scrolled to put the link at a fixed height first,
 * and then a real tap lands on it there (a tap, so the sheet's close takes a quiet focus, as on a phone).
 */
async function clickWhy(page, selector) {
  // The route's push into the workout (`body.is-pushing`, driven by script, so `getAnimations` does not see it) must be
  // over first: while it runs, Today still lays out under the shell, and when it ends the shell grows and Focus re-places
  // its window for the new height, carrying the link away from a spot measured before (#586: at 320 px PT 200% the tap
  // then landed on the header's exercise name and opened the exercise page).
  await page.waitForFunction(() => !document.body.classList.contains("is-pushing")
    && !document.querySelector("#workoutShell")?.classList.contains("is-push-over"), undefined, { timeout: 15000 });
  // Measure a settled card: the card's finite motion finished, and Focus's fit at rest (the window's scroll, its
  // height and the floor it was placed for unchanged for six frames), so nothing moves the link between measure and tap.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => animation.effect?.getTiming?.().iterations !== Infinity).map((animation) => animation.finished.catch(() => {}))));
  await page.evaluate(() => { window.__catalogWhyRest = null; });
  await page.waitForFunction(() => {
    const card = document.querySelector("#workout .exercise--focus.is-current"), context = card?.querySelector(".fcard__context");
    const at = context ? `${Math.round(context.scrollTop)}|${context.clientHeight}|${card.dataset.floorPlaced || ""}` : "-";
    const seen = window.__catalogWhyRest ||= { at: null, still: 0 };
    if (seen.at === at) seen.still++; else { seen.at = at; seen.still = 0; }
    return seen.still >= 6;
  }, undefined, { polling: "raf", timeout: 10000 });
  // The link may sit in Focus's own scroller, so the browser places it (whichever scroller holds it), centred first;
  // the first placement where nothing (a tall header at 200% text, the shelf) covers it is the same every run.
  // Focus answers a scroll of its own window by settling it again (the open set is kept in view), so a placement can
  // move after it is made. Each placement is read only once the link has held its place for three frames, and the
  // link is queried afresh each time.
  const place = () => page.evaluate(async (sel) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const settled = async () => {
      let last = null, still = 0;
      for (let tries = 0; tries < 120 && still < 3; tries++) {
        await frame();
        const top = Math.round(document.querySelector(sel)?.getBoundingClientRect().top ?? NaN);
        still = top === last ? still + 1 : 0;
        last = top;
      }
      return document.querySelector(sel)?.getBoundingClientRect();
    };
    for (const block of ["center", "start", "end"]) {
      const link = document.querySelector(sel);
      if (!link) return null;
      window.scrollTo({ top: 0, behavior: "instant" });
      link.scrollIntoView({ block, behavior: "instant" });
      const r = await settled();
      if (!r || !r.width || !r.height) continue;
      // The middle of the link's box: an edge spot is lost to a one-pixel settle (a 44 px target tapped 12 px in).
      const p = { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 };
      if (p.y > 0 && p.y < innerHeight && document.elementFromPoint(p.x, p.y)?.closest(sel)) return p;
    }
    return null;
  }, selector);
  // Focus can re-place its window a little after a placement has looked still (a refit on a late resize), so the tap
  // goes only to a spot the link, queried afresh, still holds after a quiet spell. A spot it has left is never tapped:
  // the link is placed again, and a link that holds no spot fails here with what covered it.
  let spot = await place(), held = null;
  for (let attempt = 0; attempt < 6 && spot; attempt++) {
    await sleep(page);
    held = await page.evaluate(({ sel, p }) => {
      const link = document.querySelector(sel), r = link?.getBoundingClientRect();
      const hit = document.elementFromPoint(p.x, p.y);
      return { held: !!r && r.width > 0 && !!hit?.closest(sel) && p.y > r.top + 4 && p.y < r.bottom - 4, hit: hit ? `${hit.tagName}.${hit.className}` : null };
    }, { sel: selector, p: spot });
    if (held.held) break;
    spot = await place();
  }
  if (!spot || !held?.held) throw new Error(`no spot ${selector} holds to tap: ${JSON.stringify({ spot, held })}`);
  await page.mouse.click(spot.x, spot.y);
  // A tap that opens nothing names what it hit, so a failure carries its own evidence.
  const opened = await page.waitForSelector("#whySheet.is-open", { timeout: 15000 }).then(() => true, () => false);
  if (!opened) {
    const seen = await page.evaluate(({ sel, point }) => {
      const hit = document.elementFromPoint(point.x, point.y), link = document.querySelector(sel);
      const context = document.querySelector("#workout .exercise--focus.is-current .fcard__context");
      return { point, hit: hit ? `${hit.tagName}.${hit.className}` : null, onLink: !!hit?.closest(sel),
        link: link ? JSON.stringify(link.getBoundingClientRect()) : null, scrollTop: context?.scrollTop ?? null,
        sheet: document.querySelector("#whySheet")?.className || null, lang: document.documentElement.lang };
    }, { sel: selector, point: spot });
    throw new Error(`tapping ${selector} did not open the Why sheet: ${JSON.stringify(seen)}`);
  }
}

async function whyPerSideAssumption(page) {
  await focusPerSideTarget(page);
  await clickWhy(page, "#workout .exercise.is-current [data-why]");
  await page.waitForSelector("#whySheet.is-open", { timeout: 10000 });
  const text = await page.locator("#whyBody").innerText();
  const lang = await page.locator("html").getAttribute("lang");
  const localizedAssumption = lang.toLowerCase().startsWith("pt")
    ? "por lado × 2" : "per side × 2";
  const localizedAnchor = lang.toLowerCase().startsWith("pt")
    ? "mais recentemente 27,5 kg por lado" : "most recently 27.5 kg per side";
  // The press moves 0.038 of the body, below the material threshold (owner rule, 2026-11-05): its Why explains the
  // per-side multiplier and counts no bodyweight.
  if (!text.includes(localizedAssumption) || /3[,.]04/.test(text)
    || !text.includes(localizedAnchor)
    || (lang.toLowerCase().startsWith("pt") ? text.includes("peso corporal") : /bodyweight/i.test(text))) {
    throw new Error(`The rendered Why sheet omits the approved per-side anchor or multiplier, or counts bodyweight: ${JSON.stringify({ text, lang })}`);
  }
  await expectWhyLeads(page, ["engine-anchor", "engine-target", "engine-assumptions", "engine-standing"]);
}

let programLabPreview;
export async function cleanupProgramLabCapture() {
  if (programLabPreview) { const preview = await programLabPreview; preview.cleanup(); programLabPreview = null; }
}
async function captureProgramLab(page, result = false) {
  const language = await page.evaluate(() => navigator.language.startsWith('pt') ? 'pt' : 'en');
  if (!programLabPreview) programLabPreview = (async () => {
    const outDir = join(await mkdtemp(join(tmpdir(), 'taurifer-lab-catalog-')), 'artifact');
    await buildProgramLab({ outDir });
    // A browser lane makes the owner start a preview; #460 retired `visual`, which left this null.
    const preview = await maybeStartLocalPreview([{ lane: 'state' }], { cwd: outDir, prepareApp: false, env: { ...process.env, REPFORGE_URL: '' } });
    if (!preview) throw new Error('Program Lab capture needs an isolated artifact preview');
    return preview;
  })();
  const preview = await programLabPreview;
  await page.goto(preview.env.REPFORGE_URL);
  await page.locator('html[data-lab-ready="true"]').waitFor();
  await page.locator('#language').selectOption(language);
  await page.locator(`html[lang="${language}"]`).waitFor();
  await page.locator('#fixture').selectOption('anchor-4day');
  await page.locator('#preset').selectOption('two_sets_low_rir@1');
  await page.locator('#applyPreset').click();
  if (result) {
    await page.locator('#run').click();
    await page.locator('#runStatus').filter({ hasText: /completed|concluído/i }).waitFor({ timeout: 120000 });
    await page.locator('#candidateHeading').evaluate(element => element.scrollIntoView({ block: 'start' }));
  } else {
    // Frame the stable editor subject; source identity remains visible in the
    // normal header and is verified separately by the packaged journey.
    await page.locator('#scenarioHeading').evaluate(element => element.scrollIntoView({ block: 'start' }));
  }
}
async function rampFixture(page,{bodyweight=true,ratio=false,substitute=false}={}){
  const state=await installGeneratedProgram(page,{name:"Session zero"});
  state.profile=bodyweight?{weightKg:80}:{};state.programMeta.experience="beginner";state.settings.rirMode="effort";
  delete state.settings.effortScale;
  const target=state.program.find(row=>isWeightRepsSlot(definitionSlot(state.programMeta,row))&&row.sets>=3);
  if(!target)throw new Error("ramp fixture requires a generated Weight+Reps slot");
  if(ratio){
    const source=await page.evaluate(()=>window.RepForgeExerciseCatalog.snapshot().exercises.find(ex=>ex.name==="Pendulum squat"));
    const squats=await page.evaluate(()=>window.RepForgeExerciseCatalog.snapshot().exercises.filter(ex=>ex.movementPattern?.some(id=>window.RepForgeExerciseCatalog.getObject(id)?.name==="Squat")).map(ex=>ex.id));
    const squat=state.program.find(row=>squats.includes(row.libraryId)&&isWeightRepsSlot(definitionSlot(state.programMeta,row))&&row.sets>=3);
    if(!squat)throw new Error("ratio fixture requires a weighted squat");
    state.log=[metricLogRow(state.programMeta,squat,{session:"opening-anchor",date:"2026-08-30",set:1,load:35,reps:8,
      extra:{performedLibraryId:substitute?squat.libraryId:source.id,sourceLibraryId:substitute?squat.libraryId:source.id,performedName:substitute?squat.name:source.name,
        loadingModel:substitute?definitionSlot(state.programMeta,squat).loadingModel:{bodyweightCoefficient:source.bodyweight??null}}})];
    state.log[0].loadingContext.bodyweightCoefficient=state.log[0].loadingModel.bodyweightCoefficient;
    await seed(page,state);
    await page.evaluate(id=>window.__repforgeGoToLogExercise(id),squat.id);
    if(substitute){
      await page.locator("#workout [data-ex-actions]").click();
      await page.locator("#exActionSubstBtn").click();await page.locator("#exPickSearch").fill("Pendulum squat");
      await page.locator(`#exPickList [data-pick="${source.id}"]`).click();
      await page.locator('[data-pick-reason="equipment"]').click();
      await page.waitForFunction(id=>!!window.__repforgeWorkoutDraft.current()?.exercises[id]?.substitution,squat.id);
    }
  }else{
    await seed(page,state);
    await page.evaluate(id=>window.__repforgeGoToLogExercise(id),target.id);
  }
  await page.locator("#workout .exercise.is-current [data-ramp-start]").waitFor();
  return target;
}
async function rampAnswer(page,word,count){
  const card="#workout .exercise.is-current";
  await page.locator(`${card} [data-shelf-field="rir"]`).click();
  await page.locator(`${card} [data-effchip][data-e="${word}"]`).click();
  await page.evaluate(()=>window.__repforgeWorkoutDraft.flush());
  await page.locator(`${card} .saveset`).click();
  if(word==="easy"){
    await page.locator(`${card} .saveset[data-save$="_${count+1}"]`).waitFor();
    await page.waitForFunction(()=>window.__repforgeRest.state().active);
    await page.evaluate(()=>RestDialUi.stopRest());
    await page.waitForFunction(()=>!window.__repforgeRest.state().active);
    await page.locator(`${card} [data-ramp-start][data-ramp-n="${count+1}"]`).waitFor();
  }
  else {
    await page.waitForFunction(()=>window.__repforgeRest.state().active);
    await page.evaluate(()=>RestDialUi.stopRest());
    await page.waitForFunction(()=>!window.__repforgeRest.state().active);
    await page.locator(`${card} .fx-cue.is-now`).waitFor();
  }
}

/** The share sheet with the Photo background under a drawn stand-in for a gym photo (bright window, warm wall, dark
 *  racks), chosen through the system picker and made in the page so the frame is the same on every run. */
async function shareOverPhoto(page, key) {
  await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION[key]);
  await page.click("#sumShare");
  await page.waitForFunction(() => window.__repforgeShareSheet?.state()?.file, undefined, { timeout: 20000 });
  await page.waitForSelector("#shareCardSheet.is-open", { timeout: 20000 });
  const photo = Buffer.from(await page.evaluate(async () => {
    const w = 1512, h = 2016, c = new OffscreenCanvas(w, h), x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#E9E4DA"); g.addColorStop(0.35, "#B49A7C"); g.addColorStop(0.7, "#4A3D33"); g.addColorStop(1, "#1D1915");
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = "#FBFAF5"; x.fillRect(w * 0.55, h * 0.05, w * 0.35, h * 0.22);
    x.fillStyle = "#26221F"; for (let i = 0; i < 4; i++) x.fillRect(w * (0.1 + i * 0.22), h * 0.3, w * 0.05, h * 0.55);
    x.fillStyle = "#9A9A9A"; x.fillRect(w * 0.05, h * 0.52, w * 0.9, h * 0.025);
    x.fillStyle = "#B03030"; x.beginPath(); x.arc(w * 0.2, h * 0.53, h * 0.09, 0, Math.PI * 2); x.fill();
    return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
  }));
  const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 20000 }),
    page.locator('#shareGrounds [data-ground="photo"]').click()]);
  await chooser.setFiles({ name: "gym.png", mimeType: "image/png", buffer: photo });
  await page.waitForFunction(() => window.__repforgeShareSheet?.state()?.drawn?.photo, undefined, { timeout: 20000 });
  await page.waitForFunction(() => { const s = window.__repforgeShareSheet.state(); return s.fileTemplate === s.template && !s.shareDisabled; }, undefined, { timeout: 20000 });
  await page.waitForFunction(() => document.querySelectorAll("#shareRail .sharesheet__slide canvas").length >= 5, undefined, { timeout: 20000 });
  // A scripted click scrolls the chosen swatch into view and a tap does not: the frame is the sheet from its top.
  await page.evaluate(() => { const body = document.querySelector("#shareCardSheet .sharesheet"); if (body) body.scrollTop = 0; });
}
/** Brings a template's card into view in the sheet's row and waits until its file is the one Share would send. */
async function showShareTemplate(page, template) {
  await page.evaluate((name) => {
    const st = window.__repforgeShareSheet.state(), rail = document.querySelector("#shareRail");
    const slide = rail.querySelector(".sharesheet__slide");
    rail.scrollLeft = st.templates.indexOf(name) * (slide.offsetWidth + 16);
  }, template);
  await page.waitForFunction((name) => { const s = window.__repforgeShareSheet.state(); return s?.template === name && s.fileTemplate === name; }, template, { timeout: 20000 });
}
export const APP_SCENARIOS = {
  "today/estimate-info": async page=>{
    await view(page,"log");
    await page.click("#todayEstimateInfo");
    await page.waitForSelector("#todayEstimateSheet.is-open");
  },
  "today/profile-first": page=>view(page,"log"),
  "today/profile": page=>view(page,"log"),
  "today/profile-scope": async page=>{
    await page.evaluate(()=>{
      const scope=window.__repforgeProgressEvidence.profile().scope;
      window.__repforgeUi.setPref('profileScope',{v:1,scope:scope.slice(0,-2),acknowledged:true});
      render();
    });
    await view(page,"log");
  },
  "progress/profile-reader": async page=>{
    await progressSegment(page,"profile");
    const name=await page.evaluate(()=>{
      const lifts=window.__repforgeProgressEvidence.profile().lifts.filter(lift=>lift.active);
      return (lifts.find(lift=>lift.checks.length)||lifts[0]).name;
    });
    await page.locator('#overviewProfile [data-profile-lift]').filter({hasText:name}).first().click();
    await page.waitForSelector('#profilePage.active .profile-stage-list');
  },
  "progress/profile-scope": async page=>{
    await page.evaluate(()=>{
      const scope=window.__repforgeProgressEvidence.profile().scope;
      if(scope.length<3)throw new Error('scope catalog requires three comparable lifts');
      window.__repforgeUi.setPref('profileScope',{v:1,scope:scope.slice(0,-2),acknowledged:true});
    });
    await progressSegment(page,"profile");await page.waitForSelector('#overviewProfile .profile-scope-rings');
    // The state's subject is the scope change and its Continue, so the frame ends with Continue in view above the dock.
    await page.evaluate(()=>{const go=document.querySelector("#profileScopeContinue");if(go)go.scrollIntoView({block:"center"})});
    await statsBarSettled(page);
  },
  "workout/focus-ramp": async page=>{await rampFixture(page)},
  "workout/focus-ramp-ratio": async page=>{await rampFixture(page,{ratio:true})},
  "workout/focus-ramp-substitution": async page=>{await rampFixture(page,{ratio:true,substitute:true})},
  "workout/focus-ramp-changed-movement": async page=>{
    await rampFixture(page,{ratio:true});
    await page.locator("#workout .exercise.is-current [data-ramp-start]").click();await rampAnswer(page,"easy",1);
    const id=await page.evaluate(()=>window.RepForgeExerciseCatalog.snapshot().exercises.find(ex=>ex.name==="Barbell bench press").id);
    await page.locator("#workout [data-ex-actions]").click();
    await page.locator("#exActionSubstBtn").click();await page.locator("#exPickSearch").fill("Barbell bench press");
    await page.locator(`#exPickList [data-pick="${id}"]`).click();await page.locator('[data-pick-reason="equipment"]').click();
    await page.locator('#workout .exercise.is-current [data-ramp-start][data-ramp-load="22.5"][data-ramp-basis="prior"]').waitFor();
  },
  "workout/focus-ramp-floor": async page=>{await rampFixture(page,{bodyweight:false})},
  "workout/focus-ramp-easy": async page=>{
    await rampFixture(page);await page.locator("#workout .exercise.is-current [data-ramp-start]").click();
    await rampAnswer(page,"easy",1);
  },
  "history/ramp-rows": async page=>{
    await rampFixture(page);await page.locator("#workout .exercise.is-current [data-ramp-start]").click();
    await rampAnswer(page,"easy",1);await rampAnswer(page,"easy",2);await rampAnswer(page,"hard",2);
    await finishEarly(page);await page.locator("#sumDone").click();
    await view(page,"history");await page.locator("#sessions .session__open").first().click();
    await page.locator(".session--read").waitFor();
    await page.waitForFunction(()=>!document.body.classList.contains("is-pushing"));
    await page.evaluate(async()=>{await document.fonts.ready;window.scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"})});
  },
  "programlab/editor": page => captureProgramLab(page),
  "programlab/comparison": page => captureProgramLab(page, true),
  "catalog-recovery/unavailable": reloadWithUnavailableExerciseCatalog,
  "catalog-recovery/retry-failed": async page => {
    await reloadWithUnavailableExerciseCatalog(page);
    await page.click("#retryExerciseCatalog");
    // The click first disables the button and shows a transient "retrying…"
    // status (non-empty text) before the retry resolves; waiting on mere
    // non-empty status text raced that transient state. Wait for the retry
    // to actually conclude (the button re-enabled) before reading the outcome.
    await page.waitForFunction(() => document.querySelector("#retryExerciseCatalog")?.disabled === false, undefined, { timeout: 10000 });
    const state = await page.evaluate(() => ({
      open: document.querySelector("#exerciseCatalogRecovery")?.open === true,
      retryEnabled: document.querySelector("#retryExerciseCatalog")?.disabled === false,
      booted: window.__repforgeBooted === true,
    }));
    if (!state.open || !state.retryEnabled || state.booted) throw new Error(`Failed retry lost its recovery path: ${JSON.stringify(state)}`);
  },
  "today/no-program": async (page) => { await dismissChrome(page); await sleep(page, 300); },
  "today/deload-week": async page => {
    const note = page.locator("#todayProgram .today-prog__deload");
    await note.waitFor({ state: "visible", timeout: 20000 });
    const copy = await page.evaluate(() => window.RepForgeI18n.t("today.deload_week"));
    if ((await note.innerText()).trim() !== copy) throw new Error("Today shows the wrong deload recovery note");
  },
  "today/ready": async (page) => {
    await dismissChrome(page);
    const rows = page.locator("#todayExList .rxrow");
    await rows.first().waitFor({ state: "visible", timeout: 20000 });
    if ((await rows.count()) < 5) throw new Error("Today shows every exercise of the day, not a preview of three");
    await sleep(page, 300);
    if (await page.evaluate(() => document.documentElement.style.fontSize === "200%")) {
      await page.evaluate(() => {
        const row = document.querySelector(".rxrow");
        const dock = document.querySelector("nav");
        if (!row || !dock) throw new Error("Today 200% exercise row or dock is missing");
        const rowBottom = row.getBoundingClientRect().bottom;
        const dockTop = dock.getBoundingClientRect().top;
        window.scrollTo({ top: window.scrollY + Math.max(0, Math.ceil(rowBottom - dockTop + 8)), behavior: "instant" });
      });
      const clearance = await page.evaluate(() => {
        const row = document.querySelector(".rxrow");
        const name = row?.querySelector(".rxrow__name");
        const value = row?.querySelector(".rxrow__target");
        const dock = document.querySelector("nav");
        if (!row || !name || !value || !dock) return { error: "Today row, value, or dock is missing" };
        const nameStyle = getComputedStyle(name);
        const rowRect = row.getBoundingClientRect();
        const valueRect = value.getBoundingClientRect();
        const dockRect = dock.getBoundingClientRect();
        return {
          fontSize: nameStyle.fontSize,
          whiteSpace: nameStyle.whiteSpace,
          textOverflow: nameStyle.textOverflow,
          nameFits: name.scrollWidth <= name.clientWidth,
          rowTop: rowRect.top,
          rowBottom: rowRect.bottom,
          valueBottom: valueRect.bottom,
          dockTop: dockRect.top,
        };
      });
      if (clearance.error || clearance.fontSize !== "32px" || clearance.whiteSpace !== "normal"
        || clearance.textOverflow === "ellipsis" || !clearance.nameFits || clearance.rowTop < 0
        || clearance.rowBottom > clearance.dockTop - 8 || clearance.valueBottom > clearance.dockTop - 8) {
        throw new Error(`200% Today exercise row does not fit above the floating dock: ${JSON.stringify(clearance)}`);
      }
      await assertDockFitsExternalTextScale(page);
      await assertTodayExerciseFitsExternalTextScale(page);
    }
  },
  // Plan 075 phase 5 (ADR 0023 choice 10): a finger held on the dock's Progress tab. The touch stays down while the frame
  // is taken. At 200% text the viewer is what the capture shows; at the usual size the labels are whole, the viewer is
  // not offered, and the frame is the press alone.
  "today/dock-viewer": async (page) => {
    await dismissChrome(page);
    await page.locator("#todayExList .rxrow").first().waitFor({ state: "visible", timeout: 20000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    const tab = await page.locator('nav button[data-view="stats"]').boundingBox();
    if (!tab) throw new Error("The dock's Progress tab is not on screen");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: tab.x + tab.width / 2, y: tab.y + tab.height / 2 }] });
    if (await page.evaluate(() => document.documentElement.style.fontSize === "200%")) {
      await page.waitForFunction(() => document.querySelector(".dock-viewer .dock-viewer__label")?.textContent.trim().length > 0, undefined, { timeout: 20000 });
    } else {
      await page.waitForFunction(() => document.querySelector('nav button[data-view="stats"]')?.classList.contains("is-pressed"), undefined, { timeout: 20000 });
    }
  },
  // Plan 075 phase 3 (ADR 0023): the scroll-edge bar once the large title has
  // scrolled under it. Same fixture and the same ready state as "today/ready",
  // scrolled all the way down so the title is fully behind the bar.
  "today/ready-scrolled": async (page) => {
    await dismissChrome(page);
    const rows = page.locator("#todayExList .rxrow");
    await rows.first().waitFor({ state: "visible", timeout: 20000 });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => document.querySelector("#logTopbar")?.classList.contains("is-scrolled"), undefined, { timeout: 20000 });
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector("#logTopbar .topbar__title")).opacity) === 1, undefined, { timeout: 20000 });
    await sleep(page, 300);
  },
  "today/day-picker": async (page) => {
    await page.click("#chooseAnotherDay");
    await page.waitForSelector("#dayPickSheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
    if (await page.evaluate(() => document.documentElement.style.fontSize === "200%")) {
      await withExternalTextScale(page, async () => {
        const layout = await page.evaluate(() => {
          const textFits = (node) => {
            const box = node.getBoundingClientRect(), range = document.createRange();
            range.selectNodeContents(node);
            return [...range.getClientRects()].filter((rect) => rect.width && rect.height).every((rect) =>
              rect.left >= box.left - 1 && rect.right <= box.right + 1
                && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1);
          };
          const clippedLabels = [...document.querySelectorAll("#dayPickList .daypick__title, #dayPickList .daypick__sub")]
            .filter((label) => {
              const style = getComputedStyle(label);
              return style.whiteSpace !== "normal" || style.textOverflow === "ellipsis"
                || label.scrollWidth > label.clientWidth + 1
                || !textFits(label);
            }).map((label) => ({ selector: label.className, text: label.textContent.trim() }));
          // Plan 075 phase 2 retired Confirm/Cancel: tapping a row commits, and the
          // band's × (data-daypick-close) is the sheet's one remaining action.
          const actions = ["[data-daypick-close]"].map((selector) => {
            const button = document.querySelector(selector);
            if (!button) return { selector, visible: false, labelFits: false, inViewport: false };
            const box = button.getBoundingClientRect();
            const style = getComputedStyle(button);
            return { selector, visible: style.display !== "none" && style.visibility !== "hidden" && box.width > 0 && box.height > 0,
              labelFits: textFits(button), inViewport: box.top >= -1 && box.bottom <= innerHeight + 1 };
          });
          const list = document.querySelector("#dayPickList");
          const rows = [...(list?.querySelectorAll(".daypick__row") || [])];
          // Scrolling to the bottom is a no-op when the list already fits —
          // that still makes the last row reachable, so this does not require
          // scrollHeight to exceed clientHeight (Plan 075 phase 2 dropped the
          // sheet's footer, and a short split can now fit without scrolling).
          let lastChoiceReachable = false;
          if (list && rows.length && ["auto", "scroll", "overlay"].includes(getComputedStyle(list).overflowY)) {
            const originalTop = list.scrollTop;
            list.scrollTop = list.scrollHeight;
            const listBox = list.getBoundingClientRect(), lastBox = rows.at(-1).getBoundingClientRect();
            lastChoiceReachable = lastBox.top >= listBox.top - 1 && lastBox.bottom <= listBox.bottom + 1;
            list.scrollTop = originalTop;
          }
          return { clippedLabels, actions, lastChoiceReachable };
        });
        if (layout.clippedLabels.length || layout.actions.some((action) => !action.visible || !action.labelFits || !action.inViewport)
          || !layout.lastChoiceReachable) {
          throw new Error(`200% day-picker labels/actions do not fit and remain reachable: ${JSON.stringify(layout)}`);
        }
      });
    }
  },
  "today/done": async (page) => {
    // The Direction D lifter's Monday session is already in the log (the drawing's finished day): Today recaps it.
    await dismissChrome(page);
    await page.locator("#todayDash .today-done__lifts .sum-grp").first().waitFor({ state: "visible", timeout: 20000 });
    await sleep(page, 300);
    if (await page.evaluate(() => document.documentElement.style.fontSize === "200%")) {
      const clearance = await page.evaluate(() => {
        const dock = document.querySelector("nav");
        const label = document.querySelector("#todaySessionLabel");
        const review = document.querySelector("#reviewTodaySession");
        const another = document.querySelector("#logAnotherSession");
        if (!dock || !label || !review || !another) return { error: "Today recap heading, actions, or dock are missing" };
        // The finished day lists every lift's outcome and target, so at 200% the actions sit far below the heading:
        // scroll to where they end and check that they, not the heading, clear the floating dock.
        const dockTop = dock.getBoundingClientRect().top;
        window.scrollBy({ top: Math.max(0, another.getBoundingClientRect().bottom - (dockTop - 16)), behavior: "instant" });
        const dockRect = dock.getBoundingClientRect();
        const lifts = [...document.querySelectorAll("#todayDash .today-done__lifts .sum-grp")];
        const clippedLifts = lifts.filter((group) => [...group.querySelectorAll("*")].some((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible")).length;
        const reviewRect = review.getBoundingClientRect();
        const anotherRect = another.getBoundingClientRect();
        const labelFits = (button) => {
          const range = document.createRange();
          range.selectNodeContents(button);
          return [...range.getClientRects()].filter((rect) => rect.width && rect.height).every((rect) =>
            rect.left >= button.getBoundingClientRect().left - 1
            && rect.right <= button.getBoundingClientRect().right + 1
            && rect.top >= button.getBoundingClientRect().top - 1
            && rect.bottom <= button.getBoundingClientRect().bottom + 1);
        };
        return {
          reviewTop: reviewRect.top,
          clippedLifts,
          lifts: lifts.length,
          dockTop: dockRect.top,
          reviewBottom: reviewRect.bottom,
          anotherBottom: anotherRect.bottom,
          reviewLabelFits: labelFits(review),
          anotherLabelFits: labelFits(another),
        };
      });
      if (clearance.error || clearance.reviewTop < 0 || clearance.lifts < 1 || clearance.clippedLifts > 0 || clearance.reviewBottom > clearance.dockTop - 8
        || clearance.anotherBottom > clearance.dockTop - 8
        || !clearance.reviewLabelFits || !clearance.anotherLabelFits) {
        throw new Error(`200% Today recap actions do not clear the floating dock: ${JSON.stringify(clearance)}`);
      }
    }
  },

  "workout/prelude": page => preludeFocus(page, "baseline"),
  "workout/prelude-rest": page => preludeFocus(page, "rest"),
  "workout/prelude-summary": page => preludeFocus(page, "summary"),
  "workout/prelude-learned": page => preludeFocus(page, "learned"),
  "workout/prelude-suppressed": page => preludeFocus(page, "suppressed"),
  "workout/prelude-warm": page => preludeFocus(page, "warm"),
  "workout/prelude-why": page => preludeFocus(page, "why"),
  "workout/prelude-tie": page => preludeFocus(page, "tie"),
  "workout/past-zero": page => pastZeroFocus(page, "zero"),
  "workout/past-zero-selected": page => pastZeroFocus(page, "selected"),
  "workout/past-zero-ledger": page => pastZeroFocus(page, "ledger"),
  "workout/past-zero-why": page => pastZeroFocus(page, "why"),
  "history/past-zero": async page => {
    await view(page, "history");
    await page.locator('#sessions .session__open').first().click();
    await page.locator(".session--read .partial-reps").first().scrollIntoViewIfNeeded();
  },
  "progress/past-zero": async page => {
    await progressSegment(page, "strength");
    const row = page.locator('#strengthDash [data-evkey="library:1a25c6f170d8803d8231d083fdd65458"]');
    await row.click();
    await page.locator("#strengthDash .evrow__detail:not([hidden]) .partial-reps").first().scrollIntoViewIfNeeded();
  },
  "session/past-zero": async page => {
    await openFixtureSummary(page, "past-zero-saved");
    await page.locator("#sessionSummary .sum-grp__sets .partial-reps").first().scrollIntoViewIfNeeded();
  },
  "workout/focus": focusLearning,
  "workout/first-set-guide": async (page) => {
    // Replayed away from Focus, the guide waits for its anchor; in Focus it waits for the first tap on the shelf.
    await page.evaluate(() => window.__repforgeUi.replayGuide("first-set"));
    await page.waitForFunction(() => window.__repforgeUi.guideState()["first-set"]?.status === "deferred", undefined, { timeout: 20000 });
    await focusMode(page);
    await page.locator('.focus-shelf .shelf__fieldbtn[data-shelf-field][aria-pressed="false"]').first().click();
    await page.waitForFunction(() => !!document.querySelector('dialog#guideDialog[open][data-guide="first-set"]'), undefined, { timeout: 20000 });
    await sleep(page, 300);
  },
  "workout/focus-utilities-guide": async (page) => { await focusMode(page); await replayGuide(page, "focus-utilities"); },
  "workout/focus-per-side": focusPerSideTarget,
  "workout/why-per-side": whyPerSideAssumption,
  "workout/deload-week": async page => {
    await page.click("#startWorkout");
    await page.locator("#workoutShell").waitFor({ state: "visible", timeout: 20000 });
    const cue = await page.locator("#woDaySub").evaluate(node => ({
      visible: getComputedStyle(node).display !== "none" && getComputedStyle(node).visibility !== "hidden",
      text: node.textContent.trim(),
    }));
    const copy = await page.evaluate(() => window.RepForgeI18n.t("today.deload_week"));
    if (!cue.visible || cue.text !== copy) throw new Error(`Focus deload note is missing: ${JSON.stringify(cue)}`);
  },
  // Owner, 2026-11-06: "Possible fatigue" counts a lift only when it did worse than the session before at the same or a
  // harder effort. The fixture lifter's Day 3 has two such lifts, so its session raises the banner.
  "workout/fatigue": async (page) => {
    await enterWorkout(page, { day: "Day 3" });
    await page.locator("#fatigue:not(.hidden) .fatigue__trim").waitFor({ state: "visible", timeout: 20000 });
    await page.locator("#workout .exercise.is-current").waitFor({ state: "attached", timeout: 20000 });
  },
  "workout/focus-glossary": async (page) => {
    await focusMode(page);
    const term = page.locator('#workout .exercise.is-current [data-term="Effort"]');
    await term.waitFor({ state: "visible", timeout: 20000 });
    // The popover's top is read from the term's position at the click and then held. A click while
    // Focus is still moving into place pinned it a few pixels off (#707 CI), so click once it rests.
    const motionSettled = () => document.getAnimations().every((animation) => animation.playState !== "running");
    await page.waitForFunction(motionSettled, undefined, { timeout: 10000 });
    await term.click();
    await page.waitForSelector("#glossary:not(.hidden)", { timeout: 10000 });
    await assertGlossaryViewport(page, "Focus");
    await page.waitForFunction(motionSettled, undefined, { timeout: 10000 });
  },
  "workout/session": async page => { await focusMode(page); await page.click("#sessionSheetBtn"); await resetSheetScroll(page, ".session-sheet__body"); },
  // #522: the confirmation opens at the end of the scroll, so the frame shows the scroll pinned to its end.
  "workout/early-finish": async page => { await focusMode(page); await logCurrentSet(page); await page.click("#sessionSheetBtn"); await page.click("#sessionEarlyFinish"); await pinSheetScrollToEnd(page, ".session-sheet__body"); },
  // The live count-up carried past the one-hour cap ends the rest and offers the question with its reason line (owner, 2026-11-07).
  "workout/rest-overrun-finish": async page => {
    await focusMode(page); await logCurrentSet(page);
    // The catalog clock is pinned, so the count-up is carried to the cap the way the app carries it: the rest runs down to one
    // second short of the cap, the clock moves on one second, and the production tick finds the cap. The offer is for the
    // count-up reaching the cap, so the rest is never set past it directly.
    await page.evaluate(() => {
      RestDialUi.startRest(120);
      window.__repforgeRest.setLeft(-3599 * 1000);
      const pinned = Date.now();
      Date.now = () => pinned + 1000;
      RestDialUi.tickRest();
    });
    await page.waitForSelector("#sessionEarlyReason:not(.hidden)", { timeout: 8000 });
    await pinSheetScrollToEnd(page, ".session-sheet__body");
  },
  "workout/abandon": async page => {
    await focusMode(page);
    await logCurrentSet(page);
    await page.click("#sessionSheetBtn");
    await page.click("#sessionAbandon");
    await page.locator('#sessionAbandonReasons [data-abandon-reason="time"]').click();
    await pinSheetScrollToEnd(page, ".session-sheet__body");
  },
  "workout/exercise-actions": async page => { await focusMode(page); await page.locator("#workout [data-ex-actions]").click(); await resetSheetScroll(page, "#exActionsSheet .exactions-sheet__body"); },
  "workout/skipped-actions": async page => {
    await focusMode(page);
    const id=await page.locator("#workout .exercise.is-current").getAttribute("data-ex");
    await page.locator("#workout [data-ex-actions]").click();
    await page.locator("#exActionSkipBtn").click();
    await page.locator('[data-skip-reason="other"]').click();
    await page.locator("#skipReasonSheet").waitFor({state:"hidden"});
    await page.locator("#exActionsSheet").waitFor({state:"hidden"});
    await page.locator("#sessionSheetBtn").click();
    await page.locator(`[data-session-map-jump="${id}"]`).click();
    await page.locator("#exActionsSheet.is-open").waitFor();
    await resetSheetScroll(page, "#exActionsSheet .exactions-sheet__body");
  },
  "workout/substituted-actions": async page => {
    await focusMode(page);
    await page.locator("#workout [data-ex-actions]").click();
    await page.locator("#exActionSubstBtn").click();
    await page.locator("#exPickList .pickrow").first().click();
    await page.locator("#exPickSheet.is-reason-step").waitFor();
    await page.locator("#exPickReasonSkip").click();
    await page.locator("#exPickSheet").waitFor({state:"hidden"});
    await page.locator("#workout [data-ex-actions]").click();
    // The reopened sheet keeps its body's last scroll until it has opened; a reset before then was undone, and the frame
    // showed the body scrolled past its first heading (full lane, 2026-10-24). Reset once it has settled.
    await page.locator("#exActionsSheet.is-open").waitFor();
    await page.evaluate(() => Promise.all(document.getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    await resetSheetScroll(page, "#exActionsSheet .exactions-sheet__body");
  },
  "workout/swap-alternates": async page => {
    await focusMode(page);
    await page.locator("#workout [data-ex-actions]").click();
    await page.locator("#exActionSubstBtn").click();
    await page.locator("#exPickSheet.is-open .pick__section").first().waitFor();
    await sleep(page, 400);
  },
  "workout/swap-reason": async page => {
    await focusMode(page);
    await page.locator("#workout [data-ex-actions]").click();
    await page.locator("#exActionSubstBtn").click();
    await page.locator("#exPickSheet.is-open .pick__section").first().waitFor();
    // The reason is asked after the pick (refinement audit A4): pick the first alternate, then the sheet asks why.
    await page.locator("#exPickList .pickrow").first().click();
    await page.locator("#exPickSheet.is-reason-step .pick__followup").waitFor();
    await sleep(page, 400);
  },
  "workout/prelude-add-limit": async page => {
    await APP_SCENARIOS["workout/prelude"](page);
    await page.locator("[data-wu-skip]").click();
    for(let n=0;n<6;n++){
      await page.locator("[data-ex-actions]").click();
      await page.locator("#exActionAddWarmup").click();
      await page.locator("#exActionsSheet").waitFor({state:"hidden"});
      await page.waitForFunction(()=>Object.values(window.__repforgeWorkoutDraft.current().exercises).some(ex=>ex.warmupPrelude?.steps.some(step=>step.completion==="pending")));
      await page.evaluate(async()=>{
        const hook=window.__repforgeWorkoutDraft,draft=hook.current();
        const id=draft.exerciseOrder.find(id=>draft.exercises[id].warmupPrelude?.steps.some(step=>step.completion==="pending"));
        const step=draft.exercises[id].warmupPrelude.steps.find(step=>step.completion==="pending");
        const result=await hook.dispatch("completeWarmupStep",{exerciseInstanceId:id,stepId:step.stepId,completedAt:new Date().toISOString()});
        if(result.status!=="applied")throw Error("warm-up completion failed");
        renderWorkout();
      });
    }
    await page.locator("[data-ex-actions]").click();
    await page.locator("#toast").waitFor({state:"hidden"});
    await resetSheetScroll(page,"#exActionsSheet .exactions-sheet__body");
  },
  // The Voice input row shows only with the setting on, in a browser that has speech recognition.
  "workout/session-voice": async page => {
    await focusMode(page);
    await page.evaluate(() => { state.settings.voiceInputEnabled = true; updateVoiceBtn(); });
    await page.click("#sessionSheetBtn");
    await page.locator("#voiceBtn").waitFor();
    // The row sits under Details, below the first screenful: the frame shows the end of the list.
    await page.evaluate(() => { const body = document.querySelector(".session-sheet__body"); body.scrollTop = body.scrollHeight; });
  },
  "workout/prelude-add-disabled": async page => { await APP_SCENARIOS["workout/prelude"](page); await page.locator("#workout [data-ex-actions]").click(); await resetSheetScroll(page, "#exActionsSheet .exactions-sheet__body"); },
  "workout/warmup-actions": async page => { await focusMode(page); await page.locator("#workout [data-ex-actions]").click(); await page.locator("#exActionsWarmupList [data-warm-toggle-set]").first().click(); await page.evaluate(() => window.__repforgeWorkoutDraft.flush()); await resetSheetScroll(page, "#exActionsSheet .exactions-sheet__body"); },
  // The session map reorders as the editor does: the row's menu (long-press, or its button for the keyboard) moves it.
  "workout/reorder": async page => {
    await focusMode(page);
    await page.click("#sessionSheetBtn");
    const before = await page.evaluate(() => {
      const draft = window.__repforgeWorkoutDraft.current();
      const exerciseId = document.querySelector("#sessionMap [data-session-row-menu]")?.dataset.sessionRowMenu;
      return {
        exerciseId,
        beforeRevision: draft?.revision ?? -1,
        expectedIndex: exerciseId ? (draft?.exerciseOrder || []).indexOf(exerciseId) + 1 : -1,
      };
    });
    await page.locator("#sessionMap [data-session-row-menu]").first().evaluate((button) => button.click());
    await page.locator('#nativeContextMenu [data-menu-value="down"]').click();
    await page.waitForFunction(({ exerciseId, beforeRevision, expectedIndex }) => {
      const draft = window.__repforgeWorkoutDraft?.current?.();
      return exerciseId && draft?.revision > beforeRevision && draft.exerciseOrder?.[expectedIndex] === exerciseId
        && !document.querySelector("#nativeContextMenu") && document.activeElement?.dataset?.sessionRowMenu === exerciseId;
    }, before, { timeout: 15000 });
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    // Prove the production announcement was emitted, then let its ordinary
    // lifetime finish before the frame is captured. Otherwise the transient
    // toast races the catalog settle pass and makes the same screen alternate
    // between a toast-covered and uncovered frame.
    await page.waitForFunction(() => {
      const toast = document.querySelector("#toast");
      return toast && !toast.classList.contains("hidden") && toast.textContent.trim();
    }, undefined, { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector("#toast")?.classList.contains("hidden"), undefined, { timeout: 15000 });
    await resetSheetScroll(page, ".session-sheet__body");
  },
  // Time and distance in the set table: the first lift swapped for each composition, one set logged.
  "workout/focus-timed-hold": async (page) => {
    await focusMode(page);
    await swapCurrentExercise(page, "Forearm plank");
    await logMetricSet(page, { seconds: "45" });
  },
  "workout/focus-carry": async (page) => {
    await focusMode(page);
    await swapCurrentExercise(page, "Goblet carry");
    await logMetricSet(page, { kg: "24", metres: "40" });
  },
  "workout/focus-time-distance": async (page) => {
    await focusMode(page);
    await swapCurrentExercise(page, "Rowing");
    await logMetricSet(page, { seconds: "1800", metres: "5000" });
  },
  // A set logged as a load and reps lift, then a swap to a timed hold: that row keeps its own words and names its lift.
  "workout/focus-mixed-swap": async (page) => {
    await focusMode(page);
    await logCurrentSet(page);
    await swapCurrentExercise(page, "Forearm plank");
    await openFoldedSets(page);
    await focusScrollSettled(page);
  },
  "workout/correction": async page => { await focusMode(page); await logCurrentSet(page); await openFoldedSets(page); await page.locator("#workout .exercise.is-current [data-editn]").first().click(); await page.evaluate(() => window.__repforgeWorkoutDraft.flush()); },
  // #517: two logged sets shown in place above the open one while the rest runs, because they fit.
  "workout/logged-sets": async page => { await focusMode(page); await logCurrentSet(page); await logCurrentSet(page); await page.waitForSelector("#workout .exercise.is-current [data-editn]", { state: "attached" }); await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    // The logged set starts the rest; the tab rises out of the shelf once that render has run.
    await page.waitForSelector("#restTab", { timeout: 20000 });
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))));
    // The card then brings its open row into view; the frame is taken once that scroll has come to rest.
    await page.waitForFunction(() => {
      const context = document.querySelector("#workout .exercise--focus.is-current .fcard__context");
      const at = context ? Math.round(context.scrollTop) : -1, seen = window.__catalogScrollRest ||= { at: null, still: 0 };
      if (seen.at === at) seen.still++; else { seen.at = at; seen.still = 0; }
      return seen.still >= 5;
    }, undefined, { polling: 100, timeout: 20000 });
    await sleep(page, 200); },
  "today/draft-resume": async page => { await focusMode(page); await fillAdaptiveShelf(page, ADAPTIVE_WEIGHT_METRIC_ID, "80"); await page.click("#leaveWorkout"); },
  // Option A: one lift done, one part done, one skipped and the next selected, made with the draft's own commands.
  "today/in-progress": async page => {
    await openSessionShape(page);
    await page.click("#leaveWorkout");
    await page.waitForSelector("#todayLive .today-live", { timeout: 20000 });
  },
  // The mini bar (owner addendum, 2026-10-23): the same open session, seen from the other tabs.
  "progress/minibar": async page => { await miniBarOn(page, "stats"); },
  "history/minibar-rest": async page => {
    await miniBarOn(page, "history");
    await page.evaluate(() => { RestDialUi.startRest(84); });
    await page.waitForFunction(() => document.querySelector("#miniBar.is-rest #miniBarPlus:not([hidden])"), undefined, { timeout: 20000 });
  },
  "program/minibar-rest-done": async page => {
    await miniBarOn(page, "program");
    await page.evaluate(() => { RestDialUi.startRest(90); window.__repforgeRest.expire(2); RestDialUi.syncRest(); });
    await page.waitForFunction(() => document.querySelector("#miniBar.is-rest") && document.querySelector("#miniBarPlus")?.hidden, undefined, { timeout: 20000 });
  },

  "workout/stale-draft": async (page) => {
    await focusMode(page);
    await page.evaluate(async () => {
      const hook = window.__repforgeWorkoutDraft;
      const draft = hook.current();
      const exerciseInstanceId = draft.session.selectedExerciseId;
      const setId = draft.exercises[exerciseInstanceId].setOrder[0];
      const operationId = "catalog-stale-winner";
      const next = window.RepForgeWorkoutDraft.reduce(draft, {
        type: "editSetField", exerciseInstanceId, setId, field: "load", value: "75",
        operationId, expectedRevision: draft.revision,
        updatedAt: new Date(Date.parse(draft.session.updatedAt) + 1000).toISOString(),
        writer: { ...draft.writer, operationId },
      });
      await hook.cas({
        expectedDraftId: draft.draftId,
        expectedRevision: draft.revision,
        operationId,
        nextRaw: JSON.stringify(window.RepForgeWorkoutDraft.serialize(next)),
      });
    });
    await fillAdaptiveShelf(page, ADAPTIVE_WEIGHT_METRIC_ID, "82.5");
    await page.waitForFunction(() => window.__repforgeWorkoutDraft.recovery()?.kind === "stale");
    await page.waitForFunction(() => {
      const box = document.querySelector("#draftRecovery")?.getBoundingClientRect();
      return box && box.top >= 0 && box.bottom <= innerHeight;
    });
    await sleep(page, 400);
  },
  "workout/persist-retry": async (page) => {
    await focusMode(page);
    await page.evaluate(() => { window.__repforgeDraftFault = "before-canonical-write"; });
    await fillAdaptiveShelf(page, ADAPTIVE_WEIGHT_METRIC_ID, "82.5");
    await page.waitForFunction(() => window.__repforgeWorkoutDraft.recovery()?.kind === "persist");
    await page.waitForFunction(() => {
      const box = document.querySelector("#draftRecovery")?.getBoundingClientRect();
      return box && box.top >= 0 && box.bottom <= innerHeight;
    });
    await sleep(page, 400);
  },
  // #517: a banner above the deck shortens the window, so the oldest logged set folds behind the disclosure that counts it.
  "workout/logged-sets-folded": async (page) => {
    await focusMode(page);
    await logCurrentSet(page);
    await logCurrentSet(page);
    await page.evaluate(() => { window.__repforgeDraftFault = "before-canonical-write"; });
    await fillAdaptiveShelf(page, ADAPTIVE_WEIGHT_METRIC_ID, "82.5");
    await page.waitForFunction(() => window.__repforgeWorkoutDraft.recovery()?.kind === "persist");
    await page.waitForFunction(() => {
      const box = document.querySelector("#draftRecovery")?.getBoundingClientRect();
      return box && box.top >= 0 && box.bottom <= innerHeight;
    });
    // At 390 the window is too short for the logged rows; a wider phone may still have room for them.
    await page.waitForSelector("#workout .exercise.is-current .ledger__more:not([hidden])", { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming?.().iterations !== Infinity)
      .map((animation) => animation.finished.catch(() => {}))));
    await sleep(page, 400);
  },
  "workout/invalid-draft": async (page) => {
    await page.evaluate((draftKey) => localStorage.setItem(draftKey, '{"schemaVersion":2,"truncated":'), LOG_DRAFT);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__repforgeWorkoutDraft?.recovery()?.kind === "invalid");
    // Capture only the settled layout: web fonts loaded, the document height unchanged across two frames, and no running
    // animation. The app's scroll clamps to the document height at the moment it runs, so a later height change would move
    // the panel; waiting for the height to settle first keeps the scroll position the same on every run.
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise((resolve) => {
      let last = -1;
      let stableFrames = 0;
      const step = () => {
        const height = document.documentElement.scrollHeight;
        stableFrames = height === last ? stableFrames + 1 : 0;
        last = height;
        if (stableFrames >= 2) resolve();
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }));
    await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming?.().iterations !== Infinity)
      .map((animation) => animation.finished.catch(() => {}))));
    // The app's own move to the panel (focusDraftRecovery): scroll it to the top, clamped by the document's height, and
    // focus it without scrolling again. The target is the same clamp, read before the scroll runs.
    const target = await page.evaluate(() => {
      const root = document.querySelector("#draftRecovery");
      const top = root.getBoundingClientRect().top + window.scrollY;
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const expected = Math.min(top, max);
      root.scrollIntoView({ block: "start" });
      root.focus({ preventScroll: true });
      return expected;
    });
    await page.waitForFunction((y) => Math.abs(window.scrollY - y) < 1, target);
    await page.waitForFunction(() => {
      const box = document.querySelector("#draftRecovery")?.getBoundingClientRect();
      return box && box.top >= 0 && box.bottom <= innerHeight;
    });
  },
  // The rest timer redesign: the pinned clock moved to 1:30 of 2:00, read from the tab over the shelf, whose ring and
  // the shelf's top edge show the quarter gone.
  "workout/rest-running": async (page) => {
    await startInlineRest(page);
    await page.evaluate(() => RestDialUi.nudgeRest(-30));
    await page.waitForFunction(() => document.querySelector("#restTab .resttab__time")?.textContent === "1:30");
    await sleep(page, 400);
  },
  // The tab opens the sheet: the dial at 1:24 of 2:00, the next set, Pause between ±30 s, the presets and the links.
  "workout/rest-sheet": async (page) => {
    await startInlineRest(page);
    await page.evaluate(() => RestDialUi.nudgeRest(-36));
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector("#restDialTime")?.textContent === "1:24");
    await sleep(page, 500);
  },
  // With no rest running there is no tab; the ⋯ sheet's Rest timer row opens the sheet idle, on Start.
  "workout/rest-sheet-idle": async (page) => {
    await focusMode(page);
    await page.locator("#workoutRestBtn").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 20000 });
    await sleep(page, 500);
  },
  // The bell, fifteen seconds ago: the same seam the accessibility suite uses to run the clock out.
  "workout/rest-done": async (page) => {
    await startInlineRest(page);
    await page.evaluate(() => {
      window.__repforgeRest.expire(15);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForSelector("#restTab.is-done", { timeout: 20000 });
    await sleep(page, 400);
  },
  "today/rest-bar": async (page) => {
    await focusMode(page);
    await logCurrentSet(page);
    await page.click("#leaveWorkout");
    // The session is open, so the live card's tag carries the rest and no pill floats (owner addendum, 2026-10-23).
    await page.waitForFunction(() => {
      const tag = document.querySelector('#todayLive [data-live="elapsed"]')?.textContent || "";
      return !document.body.classList.contains("is-focus-wo") && window.__repforgeRest.state().active
        && /\d:\d\d$/.test(tag) && !document.querySelector("#restBar")
        && !document.querySelector("#restSheet.is-open");
    }, undefined, { timeout: 20000 });
    await sleep(page, 400);
  },
  "workout/exercise-note": async (page) => {
    await focusMode(page);
    // The header's ⋯ has Exercise note directly (owner, 2026-11-05).
    await page.locator("#workout .is-current [data-fnote]").click();
    await page.waitForSelector("#exNoteSheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
  },
  // The exercise note on the card (owner, 2026-11-05): written through the ⋯ menu's Exercise note, it shows as one quiet
  // line under the prescription, cut with an ellipsis, in place of the note icon.
  "workout/exercise-note-line": async (page) => {
    await focusMode(page);
    await page.locator("#workout .is-current [data-fnote]").click();
    await page.waitForSelector("#exNoteSheet.is-open", { timeout: 20000 });
    const lang = await page.evaluate(() => document.documentElement.lang);
    await page.fill("#exNoteText", lifterExerciseNote(/^pt/i.test(lang) ? "pt" : "en"));
    await page.locator("#exNoteSave").click();
    await page.waitForSelector("#workout .exercise.is-current .fx-note", { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector("#exNoteSheet")?.hidden === true, undefined, { timeout: 20000 });
    await sleep(page, 400);
  },
  // Plan 077 PR 3, the max set: during the rest before a lift's last set, the prompt; the guess sheet; the set itself;
  // and the logged row with the guess beside the reps. The fixture's first lift is a barbell squat, which never takes
  // one, so the states move to the first lift that can.
  "workout/max-set-prompt": async (page) => {
    await maxSetRest(page);
    await sleep(page, 400);
  },
  "workout/max-set-recheck": async (page) => {
    const state = await installGeneratedProgram(page, {name:"Test set re-check"});
    const eligibleIds = await page.evaluate(rows => rows.filter(row =>
      RepForgeEffortCalibration.eligibility({exercise:rawExercise(row.libraryId),lookup:rawCatalogObject}).eligible
    ).map(row => row.id), state.program);
    const row = state.program.find(row => row.day === state.program[0].day && eligibleIds.includes(row.id) &&
      isWeightRepsSlot(definitionSlot(state.programMeta,row)));
    if (!row) throw new Error("No eligible generated Weight+Reps lift for re-check");
    state.log = [];
    for (const days of [88,74,60,35,28,21,14,7]) {
      const date = new Date(Date.parse(CAPTURE_NOW)-days*864e5).toISOString().slice(0,10);
      for (let set = 1; set <= 3; set++) state.log.push(metricLogRow(state.programMeta,row,{
        session:`recheck-${days}`,date,set,load:40,reps:12-set,rir:days>=60&&set===3?0:2,
        extra:{effortSource:days>=60&&set===3?"failure":"reps_left",
          ...(days>=60&&set===3?{calibration:{v:1,predictedReps:9,predictionEdited:false,prefillBasis:"reps"}}:{})}}));
    }
    await seed(page,state);
    await maxSetRest(page,{exerciseId:row.id});
  },
  "workout/max-set-guess": async (page) => {
    await maxSetRest(page);
    await page.locator("#workout .exercise.is-current [data-maxset-guess]").click({ timeout: 20000 });
    await page.waitForSelector("#maxSetSheet.is-open", { timeout: 20000 });
    await sleep(page, 500);
  },
  "workout/max-set-active": async (page) => {
    await maxSetStarted(page);
    await sleep(page, 400);
  },
  "workout/max-set-result": async (page) => {
    await maxSetStarted(page);
    await logFixtureSet(page, { reps: "16" });
    await page.waitForSelector("#workout .exercise.is-current .ledgerline__result", { timeout: 20000 });
    await sleep(page, 400);
  },
  // Plan 077 PR 2: stage A sets the word with one tap on a chip; before the lifter chooses, the offered word is marked.
  "workout/effort-stage-a": async (page) => {
    await focusMode(page);
    await page.locator("#workout .exercise.is-current .focus-shelf [data-shelf-field='rir']").click({ timeout: 20000 });
    await sleep(page, 400);
  },
  // Numeric reps left: 0 · 1 · 2 · 3 · 4 · 5+, here with 2 chosen.
  "workout/effort-stage-b": async (page) => {
    await focusMode(page);
    const shelf = "#workout .exercise.is-current .focus-shelf";
    await page.locator(`${shelf} [data-shelf-field='rir']`).click({ timeout: 20000 });
    await page.locator(`${shelf} [data-effchip][data-e='2']`).click({ timeout: 20000 });
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    await sleep(page, 400);
  },
  // The effort field's arrow: the two ways to log effort, the current one checked, and Not sure for this set.
  "workout/effort-menu": async (page) => {
    await focusMode(page);
    await page.locator("#workout .exercise.is-current .focus-shelf [data-effmenu]").click({ timeout: 20000 });
    await page.waitForSelector('#nativeContextMenu[open] [role="menuitemradio"][aria-checked="true"]', { timeout: 20000 });
    await sleep(page, 400);
  },
  // The stage tip, during the rest after a set, over the shelf with Log set live under it (OD-6).
  // Plan 077 PR 4: the question under the exercise's last logged set, during its rest.
  "workout/last-rep-slow": async (page) => {
    await focusMode(page);
    for (let i = 0; i < 8 && !(await page.locator("#workout .exercise.is-current .ledgerslow").count()); i++) {
      await logCurrentSet(page, { load: "102.5", reps: "8", rir: "1" });
    }
    await page.waitForSelector("#workout .exercise.is-current .ledgerslow [data-slow]", { timeout: 20000 });
    await sleep(page, 400);
  },
  "workout/stage-tip": async (page) => {
    await startInlineRest(page);
    await page.waitForSelector("#workout .exercise.is-current .focus-shelf .resttip", { timeout: 20000 });
    await sleep(page, 400);
  },
  // Plan 075 phase 2W: a second tap on the selected Load or Reps field opens the
  // wheel. Load is the default-selected field, so the dance moves through Reps
  // and back so the final tap is a genuine second one, the way the test suite does.
  "workout/wheel-load": async (page) => {
    await focusMode(page);
    const shelf = "#workout .exercise.is-current .focus-shelf";
    await page.locator(`${shelf} [data-shelf-field="metric_${ADAPTIVE_REPS_METRIC_ID}"]`).click({ timeout: 20000 });
    await page.locator(`${shelf} [data-shelf-field="metric_${ADAPTIVE_WEIGHT_METRIC_ID}"]`).click({ timeout: 20000 });
    await page.locator(`${shelf} [data-shelf-field="metric_${ADAPTIVE_WEIGHT_METRIC_ID}"]`).click({ timeout: 20000 });
    await page.waitForSelector("#wheelSheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
  },
  "workout/wheel-reps": async (page) => {
    await focusMode(page);
    const shelf = "#workout .exercise.is-current .focus-shelf";
    await page.locator(`${shelf} [data-shelf-field="metric_${ADAPTIVE_REPS_METRIC_ID}"]`).click({ timeout: 20000 });
    await page.locator(`${shelf} [data-shelf-field="metric_${ADAPTIVE_WEIGHT_METRIC_ID}"]`).click({ timeout: 20000 });
    await page.locator(`${shelf} [data-shelf-field="metric_${ADAPTIVE_REPS_METRIC_ID}"]`).click({ timeout: 20000 });
    await page.locator(`${shelf} [data-shelf-field="metric_${ADAPTIVE_REPS_METRIC_ID}"]`).click({ timeout: 20000 });
    await page.waitForSelector("#wheelSheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
  },
  "workout/why-this-weight": async (page) => {
    await adaptiveWhyFixture(page);
    await clickWhy(page, "#workout .exercise.is-current [data-why]");
    await page.waitForSelector("#whySheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
    await expectWhyLeads(page, ["engine-anchor", "engine-target", "engine-assumptions", "engine-standing"]);
  },
  // Plan 077 PR 5: a lift with three on-target test sets: the Why sheet's effort-estimate line says so.
  "workout/why-standing": async (page) => {
    await adaptiveWhyFixture(page,{daysAgo:50});
    await clickWhy(page,"#workout .exercise.is-current [data-why]");
    await page.waitForSelector("#whySheet.is-open");
    await expectWhyLeads(page,["engine-standing"]);
    await page.evaluate(()=>{document.querySelector("#whySheet").dataset.detent="large"});
    await page.locator('[data-lead="engine-standing"]').scrollIntoViewIfNeeded();
  },
  "workout/why-calibration": async (page) => {
    const state = await installGeneratedProgram(page, { name: "Why sheet proof" });
    const day = state.program[0]?.day;
    const row = state.program.find((candidate) => candidate.day === day && isWeightRepsSlot(definitionSlot(state.programMeta, candidate)));
    if (!row) throw new Error("calibration Why fixture: no Weight+Reps slot on the generated program's first day");
    const daysAgo = (days) => new Date(Date.parse(CAPTURE_NOW) - days * 864e5).toISOString().slice(0, 10);
    state.log = [21, 14, 7].flatMap((days) => [
      metricLogRow(state.programMeta, row, { session: `cal-${days}`, date: daysAgo(days), set: 1, load: 40, reps: 8, rir: 2 }),
      { ...metricLogRow(state.programMeta, row, { session: `cal-${days}`, date: daysAgo(days), set: 2, load: 40, reps: 10, rir: 0 }),
        effortSource: "failure", calibration: { v: 1, predictedReps: 10, predictionEdited: false, prefillBasis: "reps_rir" } },
    ]);
    await seed(page, state);
    await page.evaluate((d) => window.__repforgeEnterWorkout({ day: d }), day);
    await page.waitForSelector("#workout.is-focus .exercise.is-current", { timeout: 15000 });
    await clickWhy(page, "#workout .exercise.is-current [data-why]");
    await page.waitForSelector("#whySheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
    await expectWhyLeads(page, ["engine-anchor", "engine-target", "engine-standing", "engine-calibration"]);
    // The line is the sheet's last block: the sheet raised to its large detent and read to its end, as the lifter would.
    await page.evaluate(() => { document.querySelector("#whySheet").dataset.detent = "large"; });
    await sleep(page, 400);
    await pinSheetScrollToEnd(page, "#whySheet .whysheet");
    await sleep(page, 300);
  },
  "workout/why-in-session": async (page) => {
    const row = await adaptiveWhyFixture(page);
    await logAdaptiveSet(page, row.slotId || row.id, 1, { load: 45, reps: 8, rir: 2 });
    await clickWhy(page, "#workout .exercise.is-current [data-why]");
    await page.waitForSelector("#whySheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
    await expectWhyLeads(page, ["engine-anchor", "engine-target", "engine-assumptions", "engine-standing"]);
  },
  "workout/why-manual": whyOnBuildRange,
  "workout/why-setup": whyOnGeneratedPerSide,

  "session/summary-finding": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-finding"]);
    await page.waitForSelector('#sumFinding[data-finding="first_check"]');
    await page.evaluate(() => {
      const sheet = document.querySelector("#sessionSummary"), finding = document.querySelector("#sumFinding");
      sheet.scrollTop = Math.max(0, finding.getBoundingClientRect().top - sheet.getBoundingClientRect().top + sheet.scrollTop - 24);
    });
  },
  "session/profile-finish-solid": openProfileFinish,
  "session/profile-finish-checked": openProfileFinish,
  "session/profile-finish-agreeing": openProfileFinish,
  "session/summary-profile": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-profile"]);
    await page.click("#sumFinding");
    await page.waitForSelector("#summaryProfileBack");
    await page.waitForFunction(() => document.activeElement === document.querySelector("#overviewProfile"));
  },
  "session/summary": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary"]);
    await page.waitForSelector('.sum-outcome[data-outcome="improved"]', { timeout: 20000 });
  },
  // The same finish screen scrolled past its card row and numbers, to every lift.
  "session/summary-lifts": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-lifts"]);
    await page.evaluate(() => {
      const sheet = document.querySelector("#sessionSummary"), head = sheet.querySelector(".sum-grps").previousElementSibling;
      sheet.scrollTop = Math.max(0, head.getBoundingClientRect().top - sheet.getBoundingClientRect().top + sheet.scrollTop - 24);
    });
    await sleep(page, 400);
  },
  // Share on the finish screen (share templates, 2026-11-11): the sheet on the Highlight, Story, dark, every card in its row.
  "session/summary-share": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-share"]);
    await page.click("#sumShare");
    await page.waitForFunction(() => window.__repforgeShareSheet?.state()?.file, undefined, { timeout: 20000 });
    await page.waitForSelector("#shareCardSheet.is-open", { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll("#shareRail .sharesheet__slide canvas").length >= 5, undefined, { timeout: 20000 });
    await sleep(page, 700);
  },
  // The Photo background under a picture chosen in the system picker. The picture is a drawn stand-in for a gym photo
  // (bright window, warm wall, dark racks), made in the page so the frame is the same on every run.
  "session/summary-share-photo": async (page) => {
    await shareOverPhoto(page, "session/summary-share-photo");
    await sleep(page, 700);
  },
  // The editor open on the Sticker over the same photo: drag and pinch on the frame, size, Reset, Cancel and Done.
  "session/summary-share-edit": async (page) => {
    await shareOverPhoto(page, "session/summary-share-edit");
    await showShareTemplate(page, "badge");
    await page.click("#shareCardEdit");
    await page.waitForFunction(() => document.querySelector("#shareEditor.is-open") && document.querySelector("#shareEditFrame canvas"), undefined, { timeout: 20000 });
    await sleep(page, 700);
  },
  // The Line sticker on the clear ground: a transparent card for layering in a Story, shown on the preview's check.
  "session/summary-share-line": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-share-line"]);
    await page.click("#sumShare");
    await page.waitForSelector("#shareCardSheet.is-open", { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll("#shareRail .sharesheet__slide canvas").length >= 5, undefined, { timeout: 20000 });
    await showShareTemplate(page, "sticker");
    await page.locator('#shareGrounds [data-ground="clear"]').click();
    await page.waitForFunction(() => { const s = window.__repforgeShareSheet.state(); return s.ground === "clear" && s.fileTemplate === "sticker" && !s.shareDisabled; }, undefined, { timeout: 20000 });
    // At 200% text Clear sits below the fold and the click scrolls the sheet to it; the frame is the sheet at rest, from
    // its top, so it is the same on every machine.
    await page.evaluate(() => { const body = document.querySelector("#shareCardSheet .sharesheet"); if (body) body.scrollTop = 0; });
    await sleep(page, 700);
  },
  "session/summary-maintained": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-maintained"]);
    await page.waitForSelector('.sum-outcome[data-outcome="maintained"]', { timeout: 20000 });
  },
  "session/summary-declined": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-declined"]);
    await page.waitForSelector('.sum-outcome[data-outcome="declined"]', { timeout: 20000 });
  },
  // A backup is due (Packet E): the finish screen scrolled to the quiet cue above Share and Done.
  "session/summary-backup": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-backup"]);
    await page.waitForSelector("#sumBackup", { timeout: 20000 });
    await page.evaluate(() => {
      const sheet = document.querySelector("#sessionSummary"), cue = document.querySelector("#sumBackup");
      sheet.scrollTop = Math.max(0, cue.getBoundingClientRect().top - sheet.getBoundingClientRect().top + sheet.scrollTop - 240);
    });
    await sleep(page, 400);
  },
  "session/summary-first": async (page) => {
    await openFixtureSummary(page, DIRECTION_D_SUMMARY_SESSION["session/summary-first"]);
    await page.waitForSelector(".sum-baseline", { timeout: 20000 });
  },

  "progress/overview": (page) => view(page, "stats"),
  // The profile is its own Progress page, so the state opens at that page's title.
  "progress/overview-profile": async (page) => {
    await progressSegment(page, "profile");
    await page.waitForSelector("#overviewProfile [data-finding=weights_found]");
    await page.waitForFunction(()=>document.querySelectorAll("#overviewProfile [data-finding]").length===2);
  },
  "progress/overview-profile-first": async page => {
    await progressSegment(page, "profile");
    await page.waitForSelector("#overviewProfile [data-finding=first_target]");
    await page.waitForFunction(()=>document.querySelectorAll("#overviewProfile [data-finding]").length===1);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().filter(animation=>animation.effect?.getTiming().iterations!==Infinity)
        .map(animation=>animation.finished.catch(()=>{})));
    });
  },
  "progress/overview-guide": async (page) => { await view(page, "stats"); await replayGuide(page, "progress"); },
  "progress/overview-baseline": (page) => view(page, "stats"),
  "progress/overview-action": (page) => view(page, "stats"),
  "progress/exercise-chart": async (page) => {
    await installPerSideHistory(page);
    await view(page, "stats");
    await startExerciseChartViewportTracking(page);
    const evkey = `library:${PER_SIDE_READING_EXERCISES.bilateral}`;
    await page.evaluate((key) => window.openExerciseView(key, "stats"), evkey);
    await page.waitForSelector("#exercise.view.active .exchart__plot", { timeout: 20000 });
    await waitForExerciseChartRoute(page);
    await page.locator('#exDetail [data-metric="e1rm"]').click();
    await page.waitForSelector("#exDetail .exchart__readout", { timeout: 20000 });
    await waitForExerciseChartMetric(page);
    const chartFocused = await page.evaluate(() => {
      const tracker = window.__exerciseChartViewport;
      if (!tracker) throw new Error("The chart viewport tracker was not installed");
      const snapshot = tracker.snapshot();
      const textScale = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const groupTop = snapshot.geometry.metricGroup?.top ?? null;
      const shifted = rect => rect && groupTop != null
        ? { top: rect.top - groupTop, bottom: rect.bottom - groupTop } : null;
      const plot = shifted(snapshot.geometry.plot), readout = shifted(snapshot.geometry.readout);
      const alignedChartFits = !!plot && !!readout
        && plot.top >= -1 && plot.bottom <= snapshot.viewport.height + 1
        && readout.top >= -1 && readout.bottom <= snapshot.viewport.height + 1;
      const chartFits = textScale >= 32 && alignedChartFits;
      tracker.viewportDecision = { textScale, viewportHeight: snapshot.viewport.height, metricGroupTop: groupTop,
        chartAfterAlignment: { plot, readout }, focusChart: chartFits,
        reason: chartFits ? "aligned chart and readout fit"
          : textScale < 32 ? "keep the established route-top framing at this text scale"
            : "alignment would clip chart or readout" };
      return chartFits;
    });
    if (chartFocused) {
      await page.locator('#exDetail [data-metric="e1rm"]').evaluate(button => {
        const group = button.closest(".segpill");
        if (!group) throw new Error("The e1RM metric has no chart toggle group");
        window.scrollTo({ top: window.scrollY + group.getBoundingClientRect().top, behavior: "instant" });
      });
    } else {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    }
    await waitForExerciseChartViewport(page, { chartFocused });
  },
  "progress/strength": (page) => progressSegment(page, "strength"),
  "progress/strength-current-block": (page) => progressSegment(page, "strength"),
  "progress/strength-all-history": async (page) => { await progressSegment(page, "strength"); await page.click('#strengthScopeSeg [data-scope="all-history"]'); await statsBarSettled(page); },
  "progress/strength-comparison": async (page) => {
    await installPerSideHistory(page);
    await progressSegment(page, "strength");
    const row = page.locator(`#strengthDash [data-evkey="library:${PER_SIDE_READING_EXERCISES.bilateral}"]`);
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await page.waitForSelector(`[data-evdetail="library:${PER_SIDE_READING_EXERCISES.bilateral}"]`, { timeout: 20000 });
    await statsBarSettled(page);
  },
  "progress/strength-sparse": async (page) => { await progressSegment(page, "strength"); const row = page.locator(`#strengthDash [data-evkey="library:${DIRECTION_D_CANONICAL_ID_BY_LEGACY_ID.sqk_mc}"]`); await row.scrollIntoViewIfNeeded(); await row.click(); await statsBarSettled(page); },
  "progress/volume": (page) => progressSegment(page, "volume"),
  "progress/volume-block": async (page) => { await progressSegment(page, "volume"); await page.click('#volumeScopeSeg [data-vscope="block-to-date"]'); await statsBarSettled(page); },
  "progress/volume-drill-in": async (page) => { await progressSegment(page, "volume"); await page.locator("#volumeDash [data-volume-muscle]").first().click(); await statsBarSettled(page); },
  "progress/prs": (page) => progressSegment(page, "prs"),
  "progress/prs-drill-in": async (page) => { await progressSegment(page, "prs"); await page.locator("#prTimeline .prtl__row").first().click(); await statsBarSettled(page); },
  "progress/review": (page) => progressSegment(page, "review"),
  "progress/review-guide": async (page) => { await progressSegment(page, "review"); await replayGuide(page, "block-transition"); },
  "progress/review-active": (page) => progressSegment(page, "review"),
  "progress/review-proposal": async page => {
    await progressSegment(page,"review");
    await page.locator('[data-adaptation-cause="equipment"]').click();
    await page.locator('.week-proposal__actions').evaluate(element=>element.scrollIntoView({block:"center",behavior:"instant"}));
    await statsBarSettled(page);
  },
  "progress/review-evaluated": async page => {
    await progressSegment(page,"review");
    await page.locator('[data-adaptation-evaluation]').evaluate(element=>element.scrollIntoView({block:"center",behavior:"instant"}));
    await statsBarSettled(page);
  },
  "today/week-card": async page => {await page.locator("#todayWeekCard:not(.hidden)").waitFor();},
  "workout/pain-swap": async page => {
    await focusMode(page);await page.locator("#workout [data-ex-actions]").click();
    await page.locator("#exActionDiscomfortBtn").click();
    await page.locator("#exPickSheet.is-open .pick__section").first().waitFor();
  },
  "workout/discomfort-mark": async page => {
    await focusMode(page);await page.locator("#workout [data-ex-actions]").click();
    await page.locator("#exActionDiscomfortBtn").click();
    const status = page.locator("#exActionDiscomfortStatus:not(.hidden)");
    await status.waitFor();
    await settle(page);
    await status.evaluate((element) => {
      const body = element.closest(".exactions-sheet__body");
      const bottomPadding = parseFloat(getComputedStyle(body).paddingBottom);
      body.scrollTop += element.getBoundingClientRect().bottom - body.getBoundingClientRect().bottom + bottomPadding;
    });
  },
  "workout/skip-reason": async page => {
    await focusMode(page);await page.locator("#workout [data-ex-actions]").click();
    await page.locator("#exActionSkipBtn").click();
    await page.locator("#skipReasonSheet:not([hidden])").waitFor();
  },
  "progress/review-complete": openCompletedReview,
  "progress/review-insufficient": openCompletedReview,
  "progress/schedule-diagnosis": openScheduleDiagnosis,
  "progress/sibling-lower-frequency": (page) => openSiblingPreview(page, "fewer_days"),
  "progress/sibling-shorter-session": (page) => openSiblingPreview(page, "sessions_too_long"),
  "progress/guided-repair": async (page) => { await openCompletedReview(page);await page.click('[data-review-action="guided-edit"]');await page.click('[data-diag-days="3"]');await page.click("[data-diag-continue]");await page.waitForSelector(".review__staged",{timeout:20000});await statsBarSettled(page); },
  "progress/volume-reduction-preview": async (page) => { await completeCompiledProgram(page);await openCompletedReview(page);await page.click('[data-review-action="reduce-volume"]');await page.click("[data-volume-confirm]");await page.waitForSelector("[data-preview-confirm]",{timeout:20000});
    // The state's subject is the preview and its confirm: end with the confirm in view above the dock.
    await page.evaluate(()=>document.querySelector("[data-preview-confirm]")?.scrollIntoView({block:"center"}));await statsBarSettled(page); },
  "progress/recovery-ineligible": async (page) => { await openRecoveryPreview(page);await page.click('[data-recovery-answer="Not sure"]'); await statsBarSettled(page); },
  "progress/recovery-questions": openRecoveryPreview,
  "progress/recovery-preview": recoveryPreview,
  "progress/recovery-active": confirmRecovery,
  "progress/recovery-reassessment": async (page) => { await confirmRecovery(page);await page.evaluate(async()=>{const state=window.__repforgeWorkoutDraft.state();const date=new Date(`${state.programMeta.started}T12:00:00`);date.setDate(date.getDate()-8);state.programMeta.started=date.toISOString().slice(0,10);await window.__repforgeCommitProposedState(state);await window.__repforgeStorage.flush();});await page.reload({waitUntil:"domcontentloaded"});await page.waitForFunction(()=>window.__repforgeBooted===true,undefined,{timeout:20000});await progressSegment(page,"review"); },

  "history/list": (page) => view(page, "history"),
  "history/empty": async (page) => {
    await view(page, "history");
    await page.waitForSelector('#sessions [data-hist-empty="none"]', { timeout: 20000 });
  },
  // Plan 075 phase 3 (ADR 0023): the scroll-edge bar once History's own large
  // title has scrolled under it, scrolled all the way down from the list.
  "history/list-scrolled": async (page) => {
    await view(page, "history");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => document.querySelector("#historyTopbar")?.classList.contains("is-scrolled"), undefined, { timeout: 20000 });
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector("#historyTopbar .topbar__title")).opacity) === 1, undefined, { timeout: 20000 });
    await sleep(page, 300);
  },
  "history/metric-overflow": async page=>{
    await view(page,"history");
    await page.locator('#sessions [data-sess="history-metric-overflow"] .session__open').click();
    await page.locator('.session--read .histlift__ledger').waitFor();
    await page.waitForFunction(()=>!document.body.classList.contains("is-pushing"));
    await page.locator('.histlift__ledger-frame').evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
    // Centering the ledger can scroll a wrapped summary out of frame at large text.
    // Keep that placement when it fits, otherwise bring the entire summary back.
    await page.locator('.histpage__totals').evaluate(el=>el.scrollIntoView({block:"nearest",behavior:"instant"}));
  },
  "history/per-side-session": async (page) => {
    await installPerSideHistory(page);
    await view(page, "history");
    const session = page.locator('#sessions .hist-row[data-sess="per-side-history-latest"] .session__open');
    await session.waitFor({ state: "visible", timeout: 20000 });
    await session.click();
    await page.waitForSelector('.session--read[data-reading="per-side-history-latest"] .histpage__totals', { timeout: 20000 });
    await page.waitForSelector('.session--read[data-reading="per-side-history-latest"] .verdictmark--record', { timeout: 20000 });
    await page.waitForFunction(() => !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  },
  "history/session": async (page) => {
    await view(page, "history");
    // One auto-waiting click, not a scroll followed by a click: the session
    // list re-renders after its first paint, and a separate scroll step gives
    // that re-render a second chance to detach the element mid-operation.
    await page.waitForSelector("#sessions .session__open", { timeout: 20000 });
    await sleep(page, 500);
    await page.locator("#sessions .session__open").first().click({ timeout: 30000 });
    await page.waitForSelector(".session--read", { timeout: 20000 });
    await page.waitForSelector("[data-history-edit]", { timeout: 20000 });
    // The session page rides in on a push (N4); the frame is its resting state, and the scroll below
    // belongs to the page, not to the layer it is riding in.
    await page.waitForFunction(() => !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
    // The session toolbar is the reading page's navigation and action boundary.
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(page, 400);
  },
  // Share from a past session's page (finish-share PR 4): the same sheet, on that session's Highlight.
  "history/session-share": async (page) => {
    await APP_SCENARIOS["history/session"](page);
    await page.click("[data-history-share]");
    await page.waitForFunction(() => window.__repforgeShareSheet?.state()?.file, undefined, { timeout: 20000 });
    await page.waitForSelector("#shareCardSheet.is-open", { timeout: 20000 });
    await page.waitForFunction(() => document.querySelectorAll("#shareRail .sharesheet__slide canvas").length >= 5, undefined, { timeout: 20000 });
    await sleep(page, 700);
  },
  "history/edit-dirty": async (page) => {
    await openHistoryEditor(page);
    // The drawing: the first set's load changed to 105 and a later set removed (struck through,
    // with Undo). The load is filled last so the changed field keeps the ink ring. Every logged
    // row is a source-metric row now, so the weight field is addressed by its metric id, not by
    // the retired flat "load|" key.
    await page.locator('.session--edit [data-edrm="2"]').click();
    await page.locator(`.session--edit input[data-ek$="|${ADAPTIVE_WEIGHT_METRIC_ID}"]`).first().fill("105");
    await sleep(page, 200);
    await historyEditScrollSettled(page);
  },
  "history/edit-invalid": async (page) => {
    await openHistoryEditor(page);
    await page.locator(`.session--edit input[data-ek$="|${ADAPTIVE_WEIGHT_METRIC_ID}"]`).first().fill("x");
    await page.locator("[data-edsave]").click();
    await page.waitForSelector('.session--edit input[aria-invalid="true"]', { timeout: 20000 });
    // The reason stays under the row until the value is fixed, so the frame needs no toast timing.
    await page.waitForSelector(".session--edit [data-histedit-error]", { timeout: 10000 });
    await sleep(page, 400);
    await historyEditScrollSettled(page);
  },
  "history/delete-confirm": async (page) => {
    await view(page, "history");
    await page.waitForSelector("#sessions .session__open", { timeout: 20000 });
    await page.locator("#sessions .session__open").first().click();
    await page.waitForSelector(".session--read", { timeout: 20000 });
    await page.locator("[data-del]").click();
    await page.waitForSelector("[data-history-delete-confirm]", { timeout: 20000 });
    await sleep(page, 400);
  },
  "history/conflict": async (page) => {
    await openHistoryEditor(page);
    await page.locator(`.session--edit input[data-ek$="|${ADAPTIVE_WEIGHT_METRIC_ID}"]`).first().fill("175");
    await page.evaluate(async () => {
      const next = structuredClone(JSON.parse(localStorage.getItem("repforge_v1") || "{}"));
      const session = document.querySelector(".session--edit")?.dataset.editing;
      const target = next.log?.find((row) => row.session === session);
      if (!target) throw new Error("history conflict fixture has no log row");
      // Another tab's edit to a metric-schema row moves its weight metric and
      // its load projection together; a row whose two disagree is refused as damaged.
      target.load = Number(target.load) + 7.5;
      const weight = (target.metricValues || []).find((entry) => entry.metricId === "2555c6f170d8805cafa6d16d3fdddbaa");
      if (weight) weight.value = Number(weight.value) + 7.5;
      const result = await window.__repforgeCommitProposedState(next);
      if (!(result?.committed === true && result?.settled === true)) throw new Error("history conflict commit failed");
      await window.__repforgeStorage.flush();
    });
    await page.locator("[data-edsave]").click();
    await page.waitForSelector('[data-history-operation="conflict"]', { timeout: 20000 });
    await sleep(page, 400);
    await historyEditScrollSettled(page);
  },

  "library/list": async (page) => {
    await openLibrary(page);
    if (await page.evaluate(() => document.documentElement.style.fontSize === "200%")) {
      await assertLibraryTabsFitExternalTextScale(page);
    }
  },
  "library/list-selected": async (page) => {
    await openLibrary(page);
    const choice = page.locator("#libList [data-lib-toggle]").first();
    await choice.waitFor({ state: "visible", timeout: 20000 });
    await choice.click();
    if (await page.evaluate(() => document.documentElement.style.fontSize === "200%")) {
      await assertLibraryTabsFitExternalTextScale(page);
    }
    await page.waitForFunction(() => {
      const bar = document.querySelector("#libBar");
      const rect = bar?.getBoundingClientRect();
      return rect?.width > 1 && rect?.height > 1 && getComputedStyle(bar).display !== "none";
    }, undefined, { timeout: 10000 });
    const header = await page.evaluate(() => {
      const selectors = ["#libBack", "#libTitle", "#libClose"];
      const items = selectors.map(selector => {
        const element = document.querySelector(selector);
        const rect = element?.getBoundingClientRect();
        return { selector, left: rect?.left, top: rect?.top, right: rect?.right, bottom: rect?.bottom };
      });
      const overlaps = [];
      for (let i = 0; i < items.length; i += 1) for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i], b = items[j];
        if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
          overlaps.push([a.selector, b.selector]);
        }
      }
      const viewport = document.documentElement.clientWidth;
      const outside = items.filter(item => item.left < 0 || item.right > viewport).map(item => item.selector);
      return { items, overlaps, outside };
    });
    if (header.overlaps.length || header.outside.length) {
      throw new Error(`Selected library header overlaps or escapes the viewport: ${JSON.stringify(header)}`);
    }
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await sleep(page, 100);
    const clearance = await page.evaluate(() => {
      const end = document.querySelector("#libCustom").getBoundingClientRect();
      const bar = document.querySelector("#libBar").getBoundingClientRect();
      return { contentBottom: end.bottom, actionTop: bar.top, gap: bar.top - end.bottom };
    });
    if (clearance.gap < 8) {
      throw new Error(`Selected library content is hidden behind its persistent action: ${JSON.stringify(clearance)}`);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(page, 400);
  },
  "library/exercise-preview": async (page) => {
    await openLibrary(page);
    // A movement with a licensed illustration (Barbell back squat), so the
    // preview shows the artwork it reserves room for.
    await page.fill("#libSearch", "Barbell back squat");
    const preview = page.locator('#libList [data-lib-preview="1a25c6f170d8803d8231d083fdd65458"]');
    await preview.waitFor({ timeout: 20000 });
    await preview.click();
    await sleep(page, 600);
  },
  "library/exercise-detail": async (page) => {
    // Workout rows carry per-session generated ids, not the program's fixture
    // ids, so address the first row rather than naming one.
    // Day 3 opens on Leg extension, a movement with a licensed illustration.
    await enterWorkout(page, { day: "Day 3" });
    const row = page.locator("#woDayTitle [data-exopen]").first();
    await row.scrollIntoViewIfNeeded({ timeout: 20000 });
    await row.click({ timeout: 20000 });
    await sleep(page, 800);
  },
  "library/exercise-detail-suggested": async (page) => {
    // The Direction D lifter's session opens on an Adaptive lift (Barbell Romanian deadlift, "Hold 82.5 kg"), so the
    // block carries its weight and both of its links (refinement A1: "Why this weight?" shows only with a weight).
    await enterWorkout(page);
    const row = page.locator("#woDayTitle [data-exopen]").first();
    await row.scrollIntoViewIfNeeded({ timeout: 20000 });
    await row.click({ timeout: 20000 });
    await page.waitForSelector("#exDetail .recblock .recblock__why", { timeout: 20000 });
    await page.waitForSelector("#exDetail .exercise-profile");
    await page.evaluate(() => {
      const rec=document.querySelector("#exDetail .recblock"),head=document.querySelector("#exercise .exview-head");
      window.scrollBy(0,rec.getBoundingClientRect().top-head.getBoundingClientRect().bottom-16);
    });
  },
  "library/exercise-detail-glossary": async (page) => {
    // Day 3 opens on Leg extension, a movement with a licensed illustration.
    await enterWorkout(page, { day: "Day 3" });
    const row = page.locator("#woDayTitle [data-exopen]").first();
    await row.scrollIntoViewIfNeeded({ timeout: 20000 });
    await row.click({ timeout: 20000 });
    await page.waitForSelector("#exDetail:not(.hidden)", { timeout: 20000 });
    const term = page.locator("#exDetail [data-term]").first();
    await term.waitFor({ state: "visible", timeout: 20000 });
    await term.click();
    await page.waitForSelector("#glossary:not(.hidden)", { timeout: 10000 });
    await assertGlossaryViewport(page, "Exercise detail");
    await sleep(page, 400);
  },

  "program/no-program": async (page) => { await dismissChrome(page); await openProgram(page); },
  "program/overview": openProgram,
  "program/progression-editor": async (page) => {
    await openProgram(page);
    await openEditorA(page);
    // The installed editor is the canonical program-editing surface (Plan 074,
    // candidate A). Keep the historical catalog key so existing links and
    // committed frame paths stay stable while the scenario follows the editor.
    await sleep(page, 400);
  },
  "program/editor-alternates": async (page) => {
    await openProgram(page);
    await openEditorA(page);
    await openEditorSheetA(page, "seed-ex-1");
    const alternates = page.locator('#reviewSheet [data-role="alternates"][data-id="seed-ex-1"]');
    await alternates.waitFor({ timeout: 20000 });
    await alternates.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await sleep(page, 400);
  },
  "program/editor-suggest-loads": async (page) => {
    await openProgram(page);
    await openEditorA(page);
    // The slot becomes a movement that asks how it is done, through Swap → Search.
    await openEditorSheetA(page, "seed-ex-1");
    await page.locator('#reviewSheet [data-role="swap-open"]').click();
    await page.locator('#reviewSheet [data-role="swap-search"]').click();
    await page.waitForSelector("#exPickSheet.is-open", { timeout: 20000 });
    await page.fill("#exPickSearch", "Dumbbell renegade row");
    await page.locator('#exPickList [data-pick="3065c6f170d880d2bc77cba9edbf8ce9"]').click({ timeout: 20000 });
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 20000 });
    await editorIdleA(page);
    await openEditorSheetA(page, "seed-ex-1");
    await page.locator('#reviewSheet [data-role="suggest-loads"]').click();
    await editorIdleA(page);
    // From an empty RIR the stepper starts at 2: up then down lands on 2.
    await page.locator('#reviewSheet [data-role="suggest-loads-rir-step"][data-delta="1"]').click();
    await editorIdleA(page);
    await page.locator('#reviewSheet [data-role="suggest-loads-rir-step"][data-delta="-1"]').click();
    await editorIdleA(page);
    await page.waitForFunction(() => document.querySelector("#toast")?.classList.contains("hidden") !== false, undefined, { timeout: 20000 });
    const section = page.locator('#reviewSheet [data-role="loads"]');
    await section.locator('[data-role="execution-mode"]').first().waitFor({ timeout: 20000 });
    await section.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await sleep(page, 400);
  },
  // The opt-in is left without an RIR, so Done is refused and lists why.
  "program/editor-issues": async (page) => {
    await refuseEditorApplyA(page);
    await sleep(page, 400);
  },
  "program/editor-issue-field": async (page) => {
    await refuseEditorApplyA(page);
    await page.locator('#programEditorIssues [data-issue-index="0"]').click();
    await page.waitForSelector("#programEditorIssues", { state: "hidden", timeout: 20000 });
    await page.waitForSelector('#reviewSheet.is-open [data-role="suggest-loads-rir-step-value"][aria-invalid="true"]', { timeout: 20000 });
    await page.locator('#reviewSheet [data-role="suggest-loads-rir-line"]').evaluate((node) => node.scrollIntoView({ block: "center" }));
    await sleep(page, 400);
  },
  "program/editor-day-name-refused": async (page) => {
    await openProgram(page);
    await openEditorA(page);
    const days = await page.locator('#programEditor [data-role="day-tab"]').evaluateAll((tabs) => tabs.map((tab) => tab.dataset.day));
    const firstName = await page.locator('#programEditor [data-role="day-tab"]').first().textContent();
    await page.locator(`#programEditor [data-role="day-tab"][data-day="${days[1]}"]`).click();
    await page.locator(`#programEditor [data-role="day-name-edit"][data-day="${days[1]}"]`).click();
    const input = page.locator('#reviewSheet.is-open [data-role="rename-input"]');
    await input.fill(firstName.trim());
    await input.press("Enter");
    await page.waitForSelector('#reviewSheet [data-role="rename-input"][aria-invalid="true"]', { timeout: 20000 });
    await sleep(page, 400);
  },
  "program/exercise-picker": async (page) => {
    await page.evaluate(() => window.__repforgeOpenPicker({ title: "Add exercise", mode: "multi" }));
    await page.waitForSelector("#exPickSheet.is-open", { timeout: 20000 });
    await sleep(page, 500);
  },
  "program/custom-exercise": async (page) => {
    await page.evaluate(() => window.__repforgeOpenPicker({ title: "Add exercise", mode: "single" }));
    await page.waitForSelector("#exPickSheet.is-open", { timeout: 20000 });
    await page.locator("#exPickSheet [data-act='custom'], #exPickSheet button")
      .filter({ hasText: /custom|personalizad/i }).first().click({ timeout: 20000 });
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
  },
  "program/custom-exercise-saving": async (page) => {
    await page.evaluate(() => window.__repforgeOpenPicker({ title: "Add exercise", mode: "single" }));
    await page.waitForSelector("#exPickSheet.is-open", { timeout: 20000 });
    await page.locator("#exPickSheet [data-act='custom'], #exPickSheet button")
      .filter({ hasText: /custom|personalizad/i }).first().click({ timeout: 20000 });
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 20000 });
    await page.locator("#exCustomName").fill("Paused cable row");
    await page.locator('#exCustomEquip .pchip[aria-pressed="false"]').first().click();
    await page.locator('#exCustomPrimary .pchip[aria-pressed="false"]').first().click();
    await page.evaluate(() => {
      const io = window.RepForgeDurableState.storageIO;
      io.writeIdb = () => new Promise(() => {});
    });
    await page.locator("#exCustomSave").click();
    await page.waitForFunction(() => {
      const sheet = document.querySelector("#exCustomSheet");
      return sheet?.getAttribute("aria-busy") === "true" &&
        document.querySelector("#exCustomSave")?.disabled;
    });
    await page.locator("#exCustomSheet .custom__form").evaluate(form => { form.scrollTop = 0; });
    await sleep(page, 350);
  },
  "program/custom-exercise-deleting": async (page) => {
    await page.evaluate(() => window.__repforgeOpenLibrary({}));
    await page.waitForSelector("#library.active", { timeout: 20000 });
    await page.locator("#libCustom").click();
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 20000 });
    await page.locator("#exCustomName").fill("Paused cable row");
    await page.locator('#exCustomEquip .pchip[aria-pressed="false"]').first().click();
    await page.locator('#exCustomPrimary .pchip[aria-pressed="false"]').first().click();
    await page.locator("#exCustomSave").click();
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 20000 });
    const customId = await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
      return state.customExercises?.find(entry => entry.name === "Paused cable row")?.id || null;
    });
    if (!customId) throw new Error("The custom deletion fixture was not created through the UI");
    await page.evaluate(id => window.__repforgeEditCustom(id), customId);
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 20000 });
    await page.evaluate(() => {
      const io = window.RepForgeDurableState.storageIO;
      const writeIdb = io.writeIdb;
      io.writeIdb = snapshot => new Promise(resolve => {
        window.__releaseCustomDeleteWrite = () => resolve(writeIdb.call(io, snapshot));
      });
    });
    await page.locator("#exCustomDelete").click();
    await page.waitForFunction(() => document.querySelector("#exCustomSheet")?.getAttribute("aria-busy") === "true" &&
      document.querySelector("#exCustomDelete")?.dataset.i18n === "custom.deleting");
    // The reopened sheet's form inherited whatever scrollTop the create pass
    // left behind, and that value tracked a focus-driven scrollIntoView raced
    // against web-font layout settling: the frame needs the "Deleting…"
    // button visible near the bottom, so pin the scroll to its true maximum
    // (after fonts settle) rather than resetting it to the top.
    await pinSheetScrollToEnd(page, "#exCustomSheet .custom__form");
    await sleep(page, 350);
  },
  "program/custom-exercise-archiving": async (page) => {
    await createInUseCustomExercise(page);
    await page.evaluate(() => {
      const io = window.RepForgeDurableState.storageIO;
      io.writeIdb = () => new Promise(() => {});
    });
    await page.locator("#exCustomDelete").click();
    await page.waitForFunction(() => document.querySelector("#exCustomSheet")?.getAttribute("aria-busy") === "true" &&
      document.querySelector("#exCustomDelete")?.dataset.i18n === "custom.archiving");
    await sleep(page, 350);
  },
  "program/custom-exercise-recovery": async (page) => {
    await createInUseCustomExercise(page);
    await page.evaluate(() => {
      const io = window.RepForgeDurableState.storageIO;
      const writeIdb = io.writeIdb;
      let calls = 0;
      io.writeIdb = snapshot => ++calls <= 2
        ? Promise.resolve(false)
        : writeIdb.call(io, snapshot);
    });
    await page.locator("#exCustomDelete").click();
    await page.waitForFunction(() => {
      const recovery = document.querySelector("#exCustomRecovery");
      return recovery?.hidden === false &&
        document.querySelector("#exCustomRecoveryRetry")?.hidden === false &&
        document.querySelector("#exCustomRecoveryStatus")?.textContent?.trim();
    }, undefined, { timeout: 20000 });
    await page.waitForFunction(() => {
      const toast = document.querySelector("#toast");
      return !toast || toast.classList.contains("hidden");
    }, undefined, { timeout: 10000 });
    await resetSheetScroll(page, "#exCustomSheet .custom__form");
    await sleep(page, 350);
  },
  "program/share-setup": async (page) => {
    await openProgram(page);
    await page.click("#shareProgramSetup");
    await page.waitForSelector("#shareSetupSheet.is-open", { timeout: 10000 });
    await stabilizeShareLink(page);
    await sleep(page, 500);
  },
  "program/share-ready": async (page) => {
    await page.evaluate(() => Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async () => {},
    }));
    await openShare(page);
    await page.waitForSelector("#shareSetupShare:not(.hidden):not(:disabled)", { timeout: 20000 });
    await stabilizeShareLink(page);
    await sleep(page, 400);
  },
  "program/share-relay": (page) => relayShareTo(page, "start"),
  "program/share-relay-who": (page) => relayShareTo(page, "who"),
  "program/share-relay-ready": (page) => relayShareTo(page, "ready"),
  "program/share-relay-fallback": (page) => relayShareTo(page, "fallback"),
  "today/relay-send-card": async (page) => { await APP_SCENARIOS["today/ready"](page); await page.locator("#todaySendCard:not(.hidden)").waitFor({ timeout: 20000 });
    // As in the approved mock: the card just under the page bar, so large text shows it whole.
    await page.evaluate(() => { document.getElementById("todaySendCard").scrollIntoView({ block: "start", behavior: "instant" }); window.scrollBy({ top: -72, behavior: "instant" }); });
    await sleep(page, 300);
  },
  "program/relay-send-row": async (page) => {
    await openProgram(page);
    await page.locator("#sendProgramSessions").evaluate((row) => row.scrollIntoView({ block: "center", behavior: "instant" }));
    await sleep(page, 300);
  },
  "today/relay-send": async (page) => { await APP_SCENARIOS["today/ready"](page); await relaySendTo(page, "sheet"); },
  "today/relay-send-ready": async (page) => { await APP_SCENARIOS["today/ready"](page); await relaySendTo(page, "ready"); },
  "today/relay-send-too-many": async (page) => { await APP_SCENARIOS["today/ready"](page); await relaySendTo(page, "too-many"); },
  "today/relay-send-unavailable": async (page) => { await APP_SCENARIOS["today/ready"](page); await relaySendTo(page, "unavailable"); },
  "today/relay-send-nothing": async (page) => { await APP_SCENARIOS["today/ready"](page); await relaySendTo(page, "nothing"); },
  "today/relay-update": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "update"); },
  "today/relay-update-new": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "new"); },
  "today/relay-update-length": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "length"); },
  "today/relay-update-deload": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "deload"); },
  "today/relay-update-no-deload": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "no-deload"); },
  "today/relay-update-shorter": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "shorter"); },
  "today/relay-update-draft": async (page) => { await APP_SCENARIOS["today/in-progress"](page); await relayUpdateTo(page, "draft"); },
  "today/relay-update-unavailable": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "unavailable"); },
  "today/relay-update-expired": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "expired"); },
  "today/relay-update-newer": async (page) => { await APP_SCENARIOS["today/ready"](page); await relayUpdateTo(page, "newer"); },
  "program/share-too-large": async (page) => {
    // An edited program generated before the last generator bump (073.4): its
    // recipe no longer regenerates, so neither the recipe nor recipe-plus-edits
    // (#527) can carry it, and its full definition exceeds the link cap, so the
    // sheet offers the file.
    await page.waitForFunction(() => !!window.RepForgeExerciseCatalog?.snapshot?.() &&
      typeof window.__repforgeFinalizeProgramSetup === "function", undefined, { timeout: 15000 });
    await page.evaluate(async () => {
      const catalog = window.RepForgeExerciseCatalog.snapshot();
      const request = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
        desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek: 4, sessionMinutes: 60,
        environment: { kind: "commercial_gym" },
      }, catalog).value;
      const definition = window.RepForgeProgramCompiler.generateProgram(request, catalog, { asVersion: "073.4" }).value;
      definition.days.find((day) => day.kind === "training").slots[0].setupNotes = "Rack at 7";
      const finalized = await window.__repforgeFinalizeProgramSetup({
        programDefinition: definition, name: "Edited generated block", answers: {}, destination: "log",
        origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend",
        entrySource: { route: "recommend", fingerprint: "catalog-share-too-large" },
      });
      if (!(finalized?.localOk || finalized?.idbOk)) throw new Error("share-too-large finalize failed");
      await window.__repforgeStorage.flush();
    });
    await openShare(page);
    await page.waitForSelector("#shareSetupFile:not(.hidden):not(:disabled)", { timeout: 20000 });
    await page.waitForFunction(() => {
      const toast = document.querySelector("#toast");
      return !toast || toast.classList.contains("hidden");
    }, undefined, { timeout: 10000 });
    await sleep(page, 400);
  },
  // #525: See audit explains the overview's planned weekly total, read-only; the first muscle is open.
  "program/volume-audit": async (page) => {
    await openProgram(page);
    await page.click("#seeVolumeAudit");
    await page.waitForSelector("#volumeAuditSheet.is-open", { timeout: 20000 });
    await page.locator("#volumeAuditBody .volaudit__row").first().click();
    await page.waitForSelector("#volumeAuditBody .volaudit__muscle[open]", { timeout: 20000 });
    await page.evaluate(() => { document.querySelector("#volumeAuditBody").scrollTop = 0; });
    await sleep(page, 400);
  },
  "program/text-export": async (page) => {
    await openProgram(page);
    await page.click("#exportProgramText");
    await page.waitForSelector("#programTextSheet.is-open", { timeout: 20000 });
    await sleep(page, 400);
  },

  "today/skipped": async page => {
    await dismissChrome(page); await page.locator('#todayExList [data-context-row]').first().click({ button: 'right' });
    await page.locator('#nativeContextMenu [data-menu-value="skip"]').click();
    await page.locator('[data-skip-reason="other"]').click();
    await page.locator("#skipReasonSheet").waitFor({state:"hidden"});
    await page.waitForSelector('#todayExList .is-skipped');
  },
  "today/context-menu": async page => {
    await dismissChrome(page);
    await page.locator('#todayExList [data-context-row]').first().click({ button: 'right' });
    await page.waitForSelector('#nativeContextMenu[open]');
  },
  "program/editor-context-menu": async page => {
    await openProgram(page); await openEditorA(page); await editorSheetAtRest(page);
    await editorRowMenuForCapture(page, '#programEditor [data-row-menu]');
  },
  "program/editor-alternate-context-menu": async page => {
    await openProgram(page); await openEditorA(page); await editorSheetAtRest(page); await openEditorSheetA(page, "seed-ex-1");
    await editorRowMenuForCapture(page, '#reviewSheet [data-role="alternate"] [data-row-menu]');
  },
  "settings/rest-controls": async page => {
    await openSettings(page); await page.click('#restSecRow');
    await page.locator('#restSecPanel').scrollIntoViewIfNeeded();
  },
  // The Progression row opens a disclosure that animates its height. Scrolling while it grows placed the frame a few
  // pixels differently run to run (CI, 2026-11-01), so the scroll waits for the final height and the fonts, and centres
  // the row outright rather than "if needed", which depends on where the page happened to be.
  "settings/load-controls": async page => {
    await openSettings(page); await page.click('#progressionRow');
    await disclosureSettled(page);
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#minJumpRow').evaluate((row) => row.scrollIntoView({ block: "center" }));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  },
  "settings/main": (page) => openSettings(page),
  // Language as a native pull-down anchored to its row (the prototype, owner 2026-10-28), the current one checked.
  "settings/language-menu": async (page) => {
    await openSettings(page, "#langRow");
    await page.click("#langRow");
    await page.waitForSelector('#nativeContextMenu[open] [role="menuitemradio"][aria-checked="true"]');
    await sleep(page, 400);
  },
  // Plan 077 PR 2: Effort logging as a pull-down, the two stages, the current one checked.
  "settings/effort-menu": async (page) => {
    await openSettings(page, "#rirModeRow");
    await page.click("#rirModeRow");
    await page.waitForSelector('#nativeContextMenu[open] [role="menuitemradio"][aria-checked="true"]');
    await sleep(page, 400);
  },
  "settings/appearance": (page) => openSettings(page, "#themeSegments"),
  "settings/guides": async (page) => {
    await openSettings(page, "#guideReplayToggle");
    await page.click("#guideReplayToggle");
    await page.waitForSelector("#guideReplayPanel.is-open");
    await sleep(page, 300);
  },
  "settings/guides-replay": async (page) => {
    await openSettings(page);
    await page.click("#guideReplayToggle");
    await page.waitForSelector("#guideReplayPanel.is-open", { timeout: 20000 });
    await disclosureSettled(page);
    // The click that opened the panel may auto-scroll. Put the replayed guide's Privacy action at the centre of the
    // frame, so the dialog is placed on it the same way every run.
    await page.locator("#privacyDetails").evaluate((element) => {
      element.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
    });
    await page.locator('#guideReplayList [data-guide-replay="privacy"]').click();
    await page.waitForFunction(() => !!document.querySelector('dialog#guideDialog[open][data-guide="privacy"]'), undefined, { timeout: 20000 });
    await sleep(page, 400);
  },
  "settings/backup-guide": async (page) => {
    await openSettings(page, "#dataBackupRow");
    await page.click("#dataBackupRow");
    await page.waitForSelector("#dataBackupPanel.is-open", { timeout: 20000 });
    await disclosureSettled(page);
    await page.locator("#exportJson").evaluate((element) => {
      element.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
    });
    await sleep(page, 300);
    await replayGuide(page, "backup");
  },
  "settings/install-guide": async (page) => {
    // Settings offers Install on iOS Safari (APP_USER_AGENT), which is where its guide is met.
    await openSettings(page);
    await page.locator("#installApp").evaluate((element) => {
      element.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
    });
    await sleep(page, 300);
    await replayGuide(page, "install");
  },
  "settings/privacy": (page) => openSettings(page, "#telemetryToggle"),
  "settings/privacy-disclosure": async (page) => {
    await openSettings(page, "#privacyDetails");
    await page.click("#privacyDetails");
    await page.waitForSelector("#privacySheet.is-open", { timeout: 10000 });
    await sleep(page, 300);
  },

  "install/banner": async (page) => {
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt");
      event.prompt = () => {};
      event.userChoice = Promise.resolve({ outcome: "dismissed" });
      window.dispatchEvent(event);
      window.__repforgeUi.showInstallBanner(false);
    });
    await sleep(page, 500);
    const shown = await page.evaluate(() => {
      const banner = document.querySelector(".installbanner");
      return banner && !banner.classList.contains("hidden");
    });
    if (!shown) throw new Error("install banner did not open");
  },
  "install/ios-sheet": async (page) => {
    await openTransferState(page, "manual");
  },
  "install/transfer-eligible": (page) => openTransferState(page, "eligible"),
  "install/transfer-creating": (page) => openTransferState(page, "creating"),
  "install/transfer-ready": (page) => openTransferState(page, "ready"),
  "install/transfer-retryable": (page) => openTransferState(page, "retryable"),
  "install/transfer-claiming": (page) => openTransferState(page, "claiming"),
  "install/transfer-importing": (page) => openTransferState(page, "importing"),
  "install/transfer-success": (page) => openTransferState(page, "success"),
  "install/transfer-cleanup": (page) => openTransferState(page, "cleanup"),
  "install/transfer-terminal": (page) => openTransferState(page, "terminal"),
  "install/transfer-destination": (page) => openTransferState(page, "destination"),
  "install/transfer-interrupted": (page) => openTransferState(page, "interrupted"),
  "install/transfer-unknown": (page) => openTransferState(page, "unknown"),
  "install/transfer-claimed-expired": (page) => openTransferState(page, "claimed-expired"),
};

/** Transfer surfaces only render under a Safari user agent. The promotion
 * banner stays on Chromium so its catalog state exercises the native install
 * capability and earned-value milestone. */
const IOS_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
export const APP_USER_AGENT = Object.fromEntries([
  "ios-sheet", "transfer-eligible", "transfer-creating", "transfer-ready", "transfer-retryable",
  "transfer-claiming", "transfer-importing", "transfer-success", "transfer-cleanup", "transfer-terminal",
  "transfer-destination", "transfer-interrupted", "transfer-unknown", "transfer-claimed-expired",
].map((id) => [`install/${id}`, IOS_SAFARI]).concat([["settings/install-guide", IOS_SAFARI]]));
