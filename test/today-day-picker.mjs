#!/usr/bin/env node
/**
 * Today's day picker: the second control under the start CTA, which starts a day
 * of the program other than the one Today leads with.
 *
 * A split is rarely trained in order, so the picker has to offer every day of
 * the program, say which one Today is already on, start the one it is handed,
 * and answer the discard prompt the way the day tabs do — a declined discard
 * leaves both the draft and the picker exactly as they were.
 *
 * Run: node test/today-day-picker.mjs   (requires the app served over HTTP)
 */
import { pathToFileURL } from "url";
import { launchChromium } from "./browser.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";
import { metricLogRow } from "./fixtures/history-metric-rows.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT } from "./lib/storage-names.mjs";
import { seedDurableState } from "./lib/seed-state.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
/** Catalog metric ids of the seed program's Weight+Reps movements. */
const WEIGHT = "2555c6f170d8805cafa6d16d3fdddbaa";
const REPS = "2555c6f170d88072bbf6d9ad3f16ea86";
const IOS_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

const results = { passed: 0, failed: 0 };

function assert(cond, name, detail) {
  if (cond) {
    results.passed++;
    console.log(`  ✓ ${name}`);
  } else {
    results.failed++;
    console.log(`  ✗ ${name}`);
    if (detail != null) console.log(`    ${detail}`);
  }
}
const phase = (n) => console.log(`\n${n}`);

async function waitForApp(page) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.evaluate(() => {
    const el = document.querySelector("#onboarding");
    window.closeFirstRun?.();
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function") window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function") window.closeTour();
  });
  await page.waitForFunction(
    () => typeof window.__repforgeStorage === "object" && typeof window.__repforgeEnterWorkout === "function",
    { timeout: 15000 }
  );
}

async function clearState(page) {
  await page.evaluate(
    async ({ k, d }) => {
      localStorage.removeItem(k);
      localStorage.removeItem(d);
      await new Promise((res) => {
        const req = indexedDB.deleteDatabase("repforge");
        req.onsuccess = () => res();
        req.onerror = () => res();
        req.onblocked = () => res();
      });
    },
    { k: KEY, d: DRAFT }
  );
}

function ymd(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Log rows for one saved session of `day`, one set per exercise template,
 *  in the metric shape a finished DraftV2 workout commits. */
function sessionRows(state, day, date) {
  const session = `${date}_${day}_seed`;
  return state.program
    .filter((e) => e.day === day)
    .map((ex) => metricLogRow(state.programMeta, ex, { session, date, day, set: 1, load: 60, reps: ex.min || 8, rir: 1 }));
}

async function readState(page) {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), KEY);
}

/** What Today and the picker currently say. */
async function view(page) {
  return page.evaluate(() => {
    const visible = (sel) => {
      const el = document.querySelector(sel);
      return !!el && !el.classList.contains("hidden");
    };
    const sheet = document.querySelector("#dayPickSheet");
    return {
      pickerBtnVisible: visible("#chooseAnotherDay"),
      pickerBtnText: document.querySelector("#chooseAnotherDay")?.textContent?.trim() || "",
      sheetOpen: !!sheet && !sheet.hidden && sheet.classList.contains("is-open"),
      scrimShown: !document.querySelector("#dayPickScrim")?.classList.contains("hidden"),
      locked: document.body.classList.contains("is-sheet-open"),
      rows: [...document.querySelectorAll("#dayPickList [data-daypick]")].map((b) => ({
        day: b.dataset.daypick,
        n: b.querySelector(".daypick__n")?.textContent?.trim() || "",
        title: b.querySelector(".daypick__title")?.textContent?.trim() || "",
        sub: b.querySelector(".daypick__sub")?.textContent?.trim() || "",
        chip: b.querySelector(".daypick__chip")?.textContent?.trim() || "",
        armed: b.classList.contains("is-selected"),
        current: b.getAttribute("aria-current") === "true",
        aria: b.getAttribute("aria-label") || "",
      })),
      // Before a workout the header names the day; once one is open it names the exercise, and the day is the draft's.
      day: document.querySelector("#workoutShell")?.classList.contains("hidden")
        ? (document.querySelector("#woDayTitle")?.textContent || "").trim()
        : (window.__repforgeWorkoutDraft?.current?.()?.program?.dayLabel || ""),
      todayName: document.querySelector("#todaySession .today-session__name")?.textContent?.trim() || "",
      workoutOpen: !document.querySelector("#workoutShell")?.classList.contains("hidden"),
      focus: document.activeElement?.id || document.activeElement?.dataset?.daypick || "",
      i18n: {
        chooseDay: window.RepForgeI18n.t("today.change_day"),
        current: window.RepForgeI18n.t("today.choose_day_current"),
      },
    };
  });
}

/** The day-changed toast (Plan 075 phase 2): a `.review-toast`-shaped notice
 *  with an Undo action, separate from the plain `#toast` live region. */
async function dayToastState(page) {
  return page.evaluate(() => {
    const el = document.querySelector(".daychange-toast");
    return {
      visible: !!el,
      text: el?.querySelector(".review-toast__text")?.textContent?.trim() || "",
      undoText: el?.querySelector(".review-toast__undo")?.textContent?.trim() || "",
    };
  });
}
async function clickDayToastUndo(page) {
  await page.click(".daychange-toast .review-toast__undo");
}

async function waitForSheetMotion(page, selector) {
  await page.waitForFunction((sel) => {
    const sheet = document.querySelector(sel);
    if (!sheet) return false;
    getComputedStyle(sheet).transform;
    return sheet.getAnimations().every((animation) => animation.playState !== "running" && animation.playState !== "pending");
  }, selector, { timeout: 5000 });
}

async function waitForPickerClosed(page) {
  await page.waitForFunction(() => document.querySelector("#dayPickSheet")?.hidden, undefined, { timeout: 5000 });
}

async function nextFrame(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
}

async function openPicker(page) {
  await page.click("#chooseAnotherDay");
  await page.waitForSelector("#dayPickSheet.is-open", { timeout: 5000 });
  await waitForSheetMotion(page, "#dayPickSheet");
}

async function freshPage(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await clearState(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  // A cleared device has no program: install the one these cases pick days from.
  await installSeedProgram(page, { key: KEY, waitFor: waitForApp, settings: { rirMode: "numeric" } });
  return { context, page };
}

const browser = await launchChromium();
const errors = [];

// ---------------------------------------------------------------------------
// 1. The picker lists the whole split, arms a day, and starts it on confirm
// ---------------------------------------------------------------------------
phase("Today offers the picker, and a confirmed day starts");
{
  const { context, page } = await freshPage(browser);
  page.on("pageerror", (e) => errors.push(String(e.message)));
  const start = await view(page);
  assert(start.pickerBtnVisible, "Today shows the choose-another-day button under the start CTA");
  assert(start.pickerBtnText === start.i18n.chooseDay, "the button reads from the catalog", start.pickerBtnText);

  await openPicker(page);
  const opened = await view(page);
  const days = await page.evaluate((k) => [
    ...new Set(JSON.parse(localStorage.getItem(k) || "{}").program.map((e) => e.day)),
  ], KEY);
  assert(
    opened.sheetOpen && opened.scrimShown && opened.locked,
    "the button opens the day sheet over the page",
    JSON.stringify(opened)
  );
  assert(
    opened.rows.length === days.length && opened.rows.every((r, i) => r.day === days[i]),
    "the sheet lists every day of the program, in program order",
    JSON.stringify({ rows: opened.rows.map((r) => r.day), days })
  );
  assert(
    opened.rows.every((r, i) => r.n === String(i + 1)),
    "each row is numbered by its place in the split",
    JSON.stringify(opened.rows.map((r) => r.n))
  );
  assert(
    opened.rows.every((r) => r.title && !/^Day \d+$/.test(r.title)),
    "a default-named day leads with what it trains, not with the number its badge already carries",
    JSON.stringify(opened.rows.map((r) => r.title))
  );
  assert(/\d/.test(opened.rows[0].sub), "each row says how much the day holds", opened.rows[0].sub);
  assert(
    opened.rows.filter((r) => r.chip).length === 1 && opened.rows[0].chip === opened.i18n.current,
    "only the day Today leads with carries the Today chip",
    JSON.stringify(opened.rows.map((r) => r.chip))
  );
  assert(
    opened.rows.every((r) => r.aria.includes(r.day)),
    "the row names its day for anyone who cannot see the badge",
    JSON.stringify(opened.rows.map((r) => r.aria))
  );
  assert(
    opened.rows.filter((r) => r.armed).length === 1 && opened.rows[0].armed && opened.rows[0].current,
    "the picker opens armed and aria-current on the day Today is already on",
    JSON.stringify(opened.rows)
  );
  assert(opened.focus === days[0], "focus opens on the armed row", opened.focus);

  // A tap on a row is the commit — there is no separate Confirm. The check
  // lands immediately, and the sheet stays up for the lifter to see it land
  // before it leaves on its own a couple hundred milliseconds later.
  await page.click(`[data-daypick="${days[2]}"]`);
  await page.waitForSelector(`[data-daypick="${days[2]}"].is-selected`, { timeout: 5000 });
  const landing = await view(page);
  assert(
    landing.sheetOpen && !landing.workoutOpen && landing.day === days[0],
    "the check lands on the tapped row while the sheet is still up and Today has not moved yet",
    JSON.stringify({ open: landing.sheetOpen, workout: landing.workoutOpen, day: landing.day })
  );
  assert(
    landing.rows.filter((r) => r.armed).length === 1 && landing.rows[2].armed,
    "the armed row moves to the tapped day, and only that row",
    JSON.stringify(landing.rows.map((r) => ({ day: r.day, armed: r.armed })))
  );
  assert(
    landing.rows[0].chip === landing.i18n.current && !landing.rows[2].chip,
    "the Today chip stays on today's day until the commit actually lands",
    JSON.stringify(landing.rows.map((r) => r.chip))
  );

  await page.waitForSelector(".daychange-toast", { timeout: 5000 });
  const started = await view(page);
  const toast = await dayToastState(page);
  const expectedToast = await page.evaluate(() => window.RepForgeI18n.t("today.day_changed", { n: 3 }));
  const expectedUndo = await page.evaluate(() => window.RepForgeI18n.t("common.undo"));
  assert(!started.sheetOpen && !started.locked, "the sheet leaves on its own once the check has landed", JSON.stringify(started));
  assert(
    !started.workoutOpen && started.day === days[2],
    "Today takes the picked day without starting a workout",
    JSON.stringify(started)
  );
  assert(
    !(await page.evaluate(() => document.body.classList.contains("is-focus-wo"))),
    "it never enters the Focus layout the start CTA would"
  );
  assert(
    toast.visible && toast.text === expectedToast && toast.undoText === expectedUndo,
    "a toast announces the new day and offers Undo",
    JSON.stringify({ toast, expectedToast, expectedUndo })
  );

  await openPicker(page);
  const reopened = await view(page);
  assert(
    reopened.rows[2].chip === reopened.i18n.current && reopened.rows[2].armed && !reopened.rows[0].chip,
    "reopening the picker follows the day Today now leads with",
    JSON.stringify(reopened.rows.map((r) => ({ day: r.day, chip: r.chip, armed: r.armed })))
  );
  await page.keyboard.press("Escape");
  await waitForPickerClosed(page);

  // Undo is the only way back — it runs the same day-change machinery
  // backwards and clears its own toast immediately. Nothing was logged on the
  // new day, so it asks nothing: only logged work brings the discard question.
  await clickDayToastUndo(page);
  const toastAfterUndo = await dayToastState(page);
  assert(!toastAfterUndo.visible, "Undo clears its own toast immediately", JSON.stringify(toastAfterUndo));
  // Clearing the left day's draft and creating the restored one's both land
  // before Today's header catches up; wait for that rather than a fixed sleep.
  await page.waitForFunction(
    (d) => document.querySelector("#woDayTitle")?.textContent?.trim() === d,
    days[0], { timeout: 5000 }
  );
  const undone = await view(page);
  assert(!(await page.evaluate(() => document.querySelector("#draftDiscardSheet")?.classList.contains("is-open"))),
    "with nothing logged, Undo asks no discard question");
  assert(
    !undone.workoutOpen && undone.day === days[0],
    "Undo puts Today back on the day it left, without starting a workout either",
    JSON.stringify(undone)
  );
  await openPicker(page);
  const afterUndo = await view(page);
  assert(
    afterUndo.rows[0].chip === afterUndo.i18n.current && afterUndo.rows[0].armed && !afterUndo.rows[2].chip,
    "the picker reflects the undone day",
    JSON.stringify(afterUndo.rows.map((r) => ({ day: r.day, chip: r.chip, armed: r.armed })))
  );
  await page.keyboard.press("Escape");
  await waitForPickerClosed(page);
  await context.close();
}

// ---------------------------------------------------------------------------
// 2. Escape and Cancel leave Today alone
// ---------------------------------------------------------------------------
phase("dismissing the picker changes nothing it has not already committed");
{
  const { context, page } = await freshPage(browser);
  page.on("pageerror", (e) => errors.push(String(e.message)));
  const before = await view(page);

  await openPicker(page);
  await page.keyboard.press("Escape");
  await waitForPickerClosed(page);
  const escaped = await view(page);
  assert(!escaped.sheetOpen && !escaped.locked, "Escape closes the sheet", JSON.stringify(escaped));
  assert(
    !escaped.workoutOpen && escaped.day === before.day,
    "Escape starts nothing and leaves the day alone",
    JSON.stringify({ day: escaped.day, was: before.day })
  );
  assert(escaped.focus === "chooseAnotherDay", "focus returns to the button that opened it", escaped.focus);

  // There is no Cancel any more: a tap is already the commit. Dismissing right
  // after it — Escape, ×, scrim or a swipe — only closes the sheet sooner; it
  // cannot take back a day that already landed. Undo is the only way back.
  await openPicker(page);
  const days = await page.evaluate((k) => [
    ...new Set(JSON.parse(localStorage.getItem(k) || "{}").program.map((e) => e.day)),
  ], KEY);
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.keyboard.press("Escape");
  await page.waitForSelector(".daychange-toast", { timeout: 5000 });
  const early = await view(page);
  const earlyToast = await dayToastState(page);
  assert(
    !early.sheetOpen && !early.workoutOpen,
    "Escape right after a tap still closes the sheet",
    JSON.stringify(early)
  );
  assert(
    early.day === days[1],
    "but the tapped day still lands — Escape cannot undo a commit already in flight",
    JSON.stringify(early)
  );
  assert(earlyToast.visible, "the Undo toast still appears even though the sheet left early", JSON.stringify(earlyToast));
  await clickDayToastUndo(page);
  await page.waitForFunction(
    (d) => document.querySelector("#woDayTitle")?.textContent?.trim() === d,
    before.day, { timeout: 5000 }
  );
  const revertedEarly = await view(page);
  assert(revertedEarly.day === before.day, "Undo still restores the original day", JSON.stringify(revertedEarly));
  await openPicker(page);
  const rearmed = await view(page);
  assert(
    rearmed.rows[0].armed && !rearmed.rows[1].armed,
    "and the picker now opens armed on today's day again, not on the undone one",
    JSON.stringify(rearmed.rows.map((r) => ({ day: r.day, armed: r.armed })))
  );
  await page.keyboard.press("Escape");
  await waitForPickerClosed(page);

  // The sheet is a list of buttons, so a swipe that ends over one must dismiss
  // rather than arm the day the thumb happens to be resting on.
  await openPicker(page);
  const rail = await page.locator("#dayPickSheet .sheetband").boundingBox();
  const from = { x: Math.round(rail.x + rail.width / 2), y: Math.round(rail.y + rail.height / 2) };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const dy of [24, 90, 180, 260]) {
    await page.mouse.move(from.x, from.y + dy);
    await nextFrame(page);
  }
  await page.mouse.up();
  await waitForPickerClosed(page);
  const swiped = await view(page);
  assert(
    !swiped.sheetOpen && !swiped.locked && !swiped.workoutOpen && swiped.day === before.day,
    "a swipe down dismisses the sheet without arming the day under the thumb",
    JSON.stringify(swiped)
  );
  await openPicker(page);
  const afterSwipe = await view(page);
  assert(
    afterSwipe.rows[0].armed,
    "the swipe left the armed day where it was",
    JSON.stringify(afterSwipe.rows.map((r) => ({ day: r.day, armed: r.armed })))
  );
  await page.keyboard.press("Escape");
  await waitForPickerClosed(page);
  await context.close();
}

// ---------------------------------------------------------------------------
// 3. A session in progress is not discarded behind the lifter's back
// ---------------------------------------------------------------------------
phase("an in-progress session is protected by the discard question");
{
  const { context, page } = await freshPage(browser);
  page.on("pageerror", (e) => errors.push(String(e.message)));
  // The question is a sheet (OG-6 `today/draft-resume`), never the browser's confirm: any native dialog is a failure.
  let dialogs = 0;
  page.on("dialog", (d) => {
    dialogs++;
    d.dismiss();
  });
  const asking = () => page.evaluate(() => {
    const sheet = document.querySelector("#draftDiscardSheet");
    const picker = document.querySelector("#dayPickSheet");
    return {
      open: !!sheet && !sheet.hidden && sheet.classList.contains("is-open"),
      focus: document.activeElement?.id || "",
      title: document.querySelector("#draftDiscardTitle")?.textContent.trim() || "",
      body: document.querySelector("#draftDiscardBody")?.textContent.trim() || "",
      keep: document.querySelector("#draftDiscardKeep")?.textContent.trim() || "",
      drop: document.querySelector("#draftDiscardDrop")?.textContent.trim() || "",
      pickerGivenWay: !!picker && (picker.hidden || !picker.classList.contains("is-open")),
      i18n: { title: window.RepForgeI18n.t("draft.recovery.discard"), body: window.RepForgeI18n.t("confirm.discard_draft"), keep: window.RepForgeI18n.t("dialog.cancel") },
    };
  });

  const days = await page.evaluate((k) => [
    ...new Set(JSON.parse(localStorage.getItem(k) || "{}").program.map((e) => e.day)),
  ], KEY);
  await page.evaluate(() => window.__repforgeEnterWorkout({}));
  await page.waitForSelector("#workoutShell:not(.hidden) #workout .exercise.is-current .focus-shelf", { timeout: 5000 });
  await page.evaluate(({ weight, reps }) => {
    const state = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
    const ex = (state.program || []).find((e) => e.day === state.program[0].day);
    for (const [suffix, val] of [[`metric_${weight}`, 42], [`metric_${reps}`, 8], ["rir", 1]]) {
      const el = document.querySelector(`[data-k="${ex.id}_1_${suffix}"]`);
      el.value = String(val);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }, { weight: WEIGHT, reps: REPS });
  await page.evaluate(() => window.__repforgeLeaveWorkout?.());
  await page.waitForSelector("#todayDash:not(.hidden)", { timeout: 5000 });
  const draftBefore = await page.evaluate((d) => localStorage.getItem(d), DRAFT);

  // The tap is both the arm and the ask now: with sets already logged, tapping
  // the other day's row asks the discard question in place before anything
  // commits — there is no separate Confirm to tap first.
  await openPicker(page);
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.waitForSelector("#draftDiscardSheet.is-open", { timeout: 5000 });
  await waitForSheetMotion(page, "#draftDiscardSheet");
  const question = await asking();
  assert(question.open && dialogs === 0, "tapping another day with sets logged asks in a sheet before discarding", JSON.stringify({ ...question, dialogs }));
  assert(question.title === question.i18n.title && question.body === question.i18n.body && question.keep === question.i18n.keep && question.drop === question.i18n.title,
    "the question reads from the catalog: the discard title and sentence over Cancel and the discard action", JSON.stringify(question));
  assert(question.focus === "draftDiscardKeep" && question.pickerGivenWay, "focus starts on Cancel and the picker gives way to the question", JSON.stringify(question));
  await page.click("#draftDiscardKeep");
  await page.waitForSelector("#dayPickSheet.is-open", { timeout: 5000 });
  await waitForSheetMotion(page, "#dayPickSheet");
  const declined = await view(page);
  const draftAfter = await page.evaluate((d) => localStorage.getItem(d), DRAFT);
  assert(declined.sheetOpen, "declining leaves the picker open", JSON.stringify(declined));
  assert(
    !declined.workoutOpen && declined.day === days[0],
    "declining starts nothing and keeps the day the draft belongs to",
    JSON.stringify(declined)
  );
  assert(
    declined.rows[1].armed,
    "declining leaves the choice armed, so tapping the row again can answer it",
    JSON.stringify(declined.rows.map((r) => ({ day: r.day, armed: r.armed })))
  );
  assert(draftAfter === draftBefore, "declining keeps the draft byte for byte", `${draftBefore} → ${draftAfter}`);

  // Escape is Keep too, and the picker comes back each time. Retrying is
  // re-tapping the still-armed row, not a separate Confirm.
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.waitForSelector("#draftDiscardSheet.is-open", { timeout: 5000 });
  await page.keyboard.press("Escape");
  await page.waitForSelector("#dayPickSheet.is-open", { timeout: 5000 });
  assert(!(await asking()).open && (await page.evaluate((d) => localStorage.getItem(d), DRAFT)) === draftBefore,
    "Escape on the question keeps the draft and returns to the picker", "");
  await waitForSheetMotion(page, "#dayPickSheet");
  // The scrim is Keep as well.
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.waitForSelector("#draftDiscardSheet.is-open", { timeout: 5000 });
  await waitForSheetMotion(page, "#draftDiscardSheet");
  await page.locator("#draftDiscardScrim").click({ position: { x: 8, y: 8 } });
  await page.waitForSelector("#dayPickSheet.is-open", { timeout: 5000 });
  assert(!(await asking()).open && (await page.evaluate((d) => localStorage.getItem(d), DRAFT)) === draftBefore,
    "a tap on the scrim keeps the draft and returns to the picker", "");
  await waitForSheetMotion(page, "#dayPickSheet");
  // And so is a downward swipe on the sheet.
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.waitForSelector("#draftDiscardSheet.is-open", { timeout: 5000 });
  await waitForSheetMotion(page, "#draftDiscardSheet");
  const grip = await page.locator("#draftDiscardTitle").boundingBox();
  await page.mouse.move(grip.x + 20, grip.y + grip.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(grip.x + 20, grip.y + grip.height / 2 + i * 30);
    await nextFrame(page);
  }
  await page.mouse.up();
  await page.waitForSelector("#dayPickSheet.is-open", { timeout: 5000 });
  assert(!(await asking()).open && (await page.evaluate((d) => localStorage.getItem(d), DRAFT)) === draftBefore,
    "a downward swipe on the question keeps the draft and returns to the picker", "");
  await waitForSheetMotion(page, "#dayPickSheet");
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.waitForSelector("#draftDiscardSheet.is-open", { timeout: 5000 });
  await waitForSheetMotion(page, "#draftDiscardSheet");
  await page.click("#draftDiscardDrop");
  // Accepting clears the old draft and creates the new day's before the
  // commit's own 220ms close delay even starts, so wait for the toast itself
  // (the last thing commitPickerDay does) rather than a fixed sleep.
  await page.waitForSelector(".daychange-toast", { timeout: 5000 });
  await waitForPickerClosed(page);
  const accepted = await view(page);
  const acceptedToast = await dayToastState(page);
  const freshDraft = await page.evaluate(() => window.__repforgeWorkoutDraft?.current?.());
  const carriedOver = Object.values(freshDraft?.exercises || {}).some((ex) =>
    Object.values(ex.sets || {}).some((set) => set.edited?.metrics?.[WEIGHT] === "42")
  );
  assert(dialogs === 0, "no native dialog appeared at any answer", String(dialogs));
  assert(
    !accepted.workoutOpen && accepted.day === days[1] && !accepted.sheetOpen,
    "accepting takes the picked day without starting a workout",
    JSON.stringify(accepted)
  );
  assert(
    !(await page.evaluate(() => document.body.classList.contains("is-focus-wo"))),
    "it never enters Focus either"
  );
  assert(acceptedToast.visible, "the Undo toast still appears after a discard-and-switch", JSON.stringify(acceptedToast));
  assert(
    freshDraft?.program?.dayLabel === days[1] && !carriedOver,
    "the new day's fresh draft carries none of the discarded draft's sets",
    JSON.stringify({ day: freshDraft?.program?.dayLabel, carriedOver })
  );
  await context.close();
}

// ---------------------------------------------------------------------------
// 4. Nothing to choose: a finished day and a one-day split
// ---------------------------------------------------------------------------
phase("the picker is only offered when there is another day to start");
{
  const { context, page } = await freshPage(browser);
  page.on("pageerror", (e) => errors.push(String(e.message)));
  const state = await readState(page);
  const firstDay = [...new Set(state.program.map((e) => e.day))][0];
  await seedDurableState(page, { ...state, log: sessionRows(state, firstDay, ymd(0)) });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  const done = await view(page);
  assert(
    !done.pickerBtnVisible,
    "a day already saved for today hides the picker with the rest of the start controls",
    JSON.stringify(done)
  );

  // A one-day program: the canonical week keeps one training day and rests on
  // the other six, and the row projection keeps that day's exercises.
  const single = await readState(page);
  const definition = structuredClone(single.programMeta.programDefinition);
  definition.days = definition.days.map((d) => d.kind !== "training" || d.name === firstDay ? d
    : { ...d, name: `Rest ${d.order}`, kind: "rest", slots: [] });
  await seedDurableState(page, {
    ...single,
    log: [],
    programMeta: { ...single.programMeta, programDefinition: definition },
    program: single.program.filter((e) => e.day === firstDay),
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  const oneDay = await view(page);
  assert(!oneDay.pickerBtnVisible, "a one-day program has nothing to pick, so the button stays away", JSON.stringify(oneDay));
  await context.close();
}

// ---------------------------------------------------------------------------
// 5. A day the lifter named leads with that name
// ---------------------------------------------------------------------------
phase("named days keep their names");
{
  const { context, page } = await freshPage(browser);
  page.on("pageerror", (e) => errors.push(String(e.message)));
  const state = await readState(page);
  const second = [...new Set(state.program.map((e) => e.day))][1];
  const NAME = "Back and biceps";
  const definition = structuredClone(state.programMeta.programDefinition);
  for (const d of definition.days) if (d.name === second) d.name = NAME;
  await seedDurableState(page, {
    ...state,
    programMeta: { ...state.programMeta, programDefinition: definition },
    program: state.program.map((e) => (e.day === second ? { ...e, day: NAME } : e)),
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);

  await openPicker(page);
  const rows = (await view(page)).rows;
  const named = rows.find((r) => r.day === NAME);
  assert(named?.title === NAME, "the row leads with the name the day was given", JSON.stringify(named));
  assert(
    named && /[A-Za-z]/.test(named.sub.replace(/\d/g, "")) && /\d/.test(named.sub),
    "the muscles it trains move to the line below, with the count",
    named?.sub
  );
  assert(
    rows.every((r, i) => r.n === String(i + 1)),
    "the badges still number the split in order",
    JSON.stringify(rows.map((r) => r.n))
  );
  await page.keyboard.press("Escape");
  await waitForPickerClosed(page);
  await context.close();
}

// ---------------------------------------------------------------------------
// 5b. A Day Undo belongs to the day change that showed its toast (N12)
// ---------------------------------------------------------------------------
/** Synchronisation only: the Undo handler calls `undoDayChange`, so report when that call's work has settled. */
async function trackDayUndo(page) {
  await page.evaluate(() => {
    const original = window.undoDayChange;
    window.undoDayChange = (...args) => {
      window.__undoSettled = false;
      const work = original(...args);
      work.then(() => { window.__undoSettled = true; }, () => { window.__undoSettled = true; });
      return work;
    };
  });
}
const draftIdentity = (page) => page.evaluate(() => {
  const d = window.__repforgeWorkoutDraft.current();
  return { draftId: d?.draftId ?? null, day: d?.program?.dayLabel ?? null };
});

phase("a stale Day Undo leaves the session that replaced its own");
{
  const { context, page } = await freshPage(browser);
  page.on("pageerror", (e) => errors.push(String(e.message)));
  let dialogs = 0;
  page.on("dialog", (d) => {
    dialogs++;
    d.dismiss();
  });
  const days = await page.evaluate((k) => [
    ...new Set(JSON.parse(localStorage.getItem(k) || "{}").program.map((e) => e.day)),
  ], KEY);
  await openPicker(page);
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.waitForSelector(".daychange-toast", { timeout: 5000 });
  // The toast leaves when its session is replaced, so keep its Undo button to press after the replacement.
  await page.evaluate(() => { window.__staleDayUndo = document.querySelector(".daychange-toast .review-toast__undo"); });
  // The session is replaced while the toast is up: cleared, then started again on the same day with nothing logged.
  await page.evaluate(async (d) => {
    await clearDraft();
    await window.__repforgeEnterWorkout({ day: d });
    await window.__repforgeWorkoutDraft.flush();
  }, days[1]);
  await trackDayUndo(page);
  const before = await draftIdentity(page);
  await page.evaluate(() => window.__staleDayUndo.click());
  await page.waitForFunction(() => window.__undoSettled === true, undefined, { timeout: 5000 });
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  const after = await draftIdentity(page);
  assert(after.draftId === before.draftId && after.day === days[1] && dialogs === 0,
    "Undo leaves the replacement session and its day alone, and asks nothing",
    JSON.stringify({ before, after, dialogs }));
  await context.close();
}

phase("a stale Day Undo for a day the program no longer has does nothing");
{
  const { context, page } = await freshPage(browser);
  page.on("pageerror", (e) => errors.push(String(e.message)));
  const days = await page.evaluate((k) => [
    ...new Set(JSON.parse(localStorage.getItem(k) || "{}").program.map((e) => e.day)),
  ], KEY);
  await openPicker(page);
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.waitForSelector(".daychange-toast", { timeout: 5000 });
  // The program no longer has the day the lifter came from: the app's day list (days()) leaves it out.
  await page.evaluate((gone) => {
    const real = window.days;
    window.days = () => real().filter((d) => d !== gone);
  }, days[0]);
  await trackDayUndo(page);
  const before = await draftIdentity(page);
  await clickDayToastUndo(page);
  await page.waitForFunction(() => window.__undoSettled === true, undefined, { timeout: 5000 });
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  const after = await draftIdentity(page);
  const recovery = await page.evaluate(() => !document.querySelector("#draftRecovery")?.classList.contains("hidden"));
  assert(after.draftId === before.draftId && after.day === days[1] && !recovery,
    "Undo to a missing day changes nothing: the draft stays, and no recovery opens",
    JSON.stringify({ before, after, recovery }));
  await context.close();
}

// ---------------------------------------------------------------------------
// 6. Page furniture stays behind the sheet it would otherwise cover
// ---------------------------------------------------------------------------
phase("A Day toast leaves when its session ends or is replaced, and stays for ordinary edits in the same session");
{
  const { context, page } = await freshPage(browser);
  page.on("pageerror", (e) => errors.push(String(e.message)));
  const days = await page.evaluate((k) => [
    ...new Set(JSON.parse(localStorage.getItem(k) || "{}").program.map((e) => e.day)),
  ], KEY);
  const dayToastUp = () => page.evaluate(() => !!document.querySelector(".daychange-toast"));
  await openPicker(page);
  await page.click(`[data-daypick="${days[1]}"]`);
  await page.waitForSelector(".daychange-toast", { timeout: 5000 });
  await page.evaluate(async () => {
    const d = window.__repforgeWorkoutDraft.current();
    const other = d.exerciseOrder.find((id) => id !== d.session.selectedExerciseId);
    await window.__repforgeWorkoutDraft.dispatch("selectExercise", { exerciseInstanceId: other });
    await window.__repforgeWorkoutDraft.flush();
  });
  assert(await dayToastUp(), "an ordinary edit in the same session keeps the Day toast up", "toast gone");
  await page.evaluate(async () => { await clearDraft(); });
  assert(!(await dayToastUp()), "ending the session (discard) removes the Day toast at once", "toast still up");
  await openPicker(page);
  await page.click(`[data-daypick="${days[0]}"]`);
  await page.waitForSelector(".daychange-toast", { timeout: 5000 });
  await page.evaluate(async (d) => {
    await clearDraft();
    await window.__repforgeEnterWorkout({ day: d });
    await window.__repforgeWorkoutDraft.flush();
  }, days[0]);
  assert(!(await dayToastUp()), "starting a replacement session removes the Day toast at once", "toast still up");
  await context.close();
}

phase("nothing floats over the open sheet");
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: IOS_SAFARI_UA });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await clearState(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  // A cleared device has no program: install the one these cases pick days from.
  await installSeedProgram(page, { key: KEY, waitFor: waitForApp, settings: { rirMode: "numeric" } });
  // The install banner is a fixed card above the nav, and iOS Safari is where it
  // is offered; it used to be drawn over the sheet, hiding the first day rows.
  await page.evaluate(() => window.__repforgeUi.showInstallBanner(true));
  await page.waitForSelector("#installBanner:not(.hidden)", { timeout: 5000 });
  await openPicker(page);

  const covered = await page.evaluate(() =>
    [...document.querySelectorAll("#dayPickList [data-daypick]")]
      .map((row) => {
        const r = row.getBoundingClientRect();
        const hit = document.elementFromPoint(Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2));
        if (hit && row.contains(hit)) return null;
        return { day: row.dataset.daypick, over: hit?.closest("[id]")?.id || hit?.tagName || "nothing" };
      })
      .filter(Boolean)
  );
  assert(!covered.length, "every day row is the topmost thing at its own centre", JSON.stringify(covered));

  const banner = await page.evaluate(() => {
    const el = document.querySelector("#installBanner");
    return { dismissed: el.classList.contains("hidden"), drawn: getComputedStyle(el).display !== "none" };
  });
  assert(!banner.drawn && !banner.dismissed, "the sheet hides the banner without dismissing it", JSON.stringify(banner));

  await page.keyboard.press("Escape");
  await waitForPickerClosed(page);
  const after = await page.evaluate(() => getComputedStyle(document.querySelector("#installBanner")).display !== "none");
  assert(after, "and it comes back with the page", String(after));
  await context.close();
}

assert(!errors.length, "no uncaught page errors", errors.slice(0, 3).join(" | "));

await browser.close();

console.log(`\nToday day picker: ${results.passed} passed, ${results.failed} failed`);
if (pathToFileURL(process.argv[1]).href === import.meta.url) process.exit(results.failed > 0 ? 1 : 0);
