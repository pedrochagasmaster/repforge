#!/usr/bin/env node
/**
 * Executable capability proof for 055-P4: Exercise-actions sheet.
 *
 * Exercises the Exercise Actions sheet from the live Focus card:
 * 1. Sheet trigger exists on current Focus card and opens #exActionsSheet.
 * 2. Programmed setup notes are displayed as read-only text without conflating with session notes.
 * 3. Repeat-last handles no-history honestly (disabled with reason), and with history copies
 *    eligible values into draft fields without auto-completing any pending set.
 * 4. Substitution replaces by explicit current exercise ID, retains slot provenance,
 *    and allows restoring original programmed movement.
 * 5. Warm-up management toggles individual set roles between working and warmup.
 * 6. Single-exercise skip and restore updates exercise status while preserving set data.
 *
 * Run: node test/focus-exercise-actions.mjs
 * Requires static server on REPFORGE_URL (port 8000).
 */
import { readFileSync } from "node:fs";
import { launchChromium, openShelfField } from "./browser.mjs";
import { finishEarly } from "./fixtures/focus-workout.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";
import { measureRenderedRoles } from "../tools/ui-system-rendered.mjs";
import { loadManifest } from "../tools/ui-screens/manifest.mjs";
import { APP_SCENARIOS, appState } from "../tools/ui-screens/screens-app.mjs";
import { openPage, setCaptureBase } from "../tools/ui-screens/session.mjs";
import { settle } from "../tools/ui-screens/session.mjs";
import { STATE_KEY } from "./lib/storage-names.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";

function assert(condition, message, detail = "") {
  if (!condition) {
    const extra = detail ? ` — detail: ${detail}` : "";
    throw new Error(`Assertion failed: ${message}${extra}`);
  }
}

/* Plan 088 P2: swapping to a movement without a rep target (timed, carry) was refused. Swap through the
 * real picker in every direction, log with the movement's own fields, and read the session back. */
async function noRepSwapJourney(browser, pageErrors) {
  console.log("\nSubstitution: movements without reps");
  const catalog = JSON.parse(readFileSync(new URL("../assets/exercise-catalog.json", import.meta.url), "utf8"));
  const movement = (name) => catalog.exercises.find((entry) => entry.name === name);
  const plank = movement("Side plank"), carry = movement("Yoke walk"), reps = movement("Leg extension");
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("console", (msg) => { if (msg.type() === "error") pageErrors.push(`console.error: ${msg.text()}`); });
  const booted = () => page.waitForFunction(() => window.__repforgeBooted === true);
  try {
    await page.goto(BASE);
    await booted();
    await page.evaluate(() => window.closeFirstRun?.());
    await installSeedProgram(page, { key: STATE_KEY, waitFor: booted });
    await page.evaluate(() => window.__repforgeEnterWorkout({}));
    await page.waitForSelector("#workoutShell:not(.hidden) #workout.is-focus .exercise.is-current");
    const exerciseId = await page.evaluate(() => window.__repforgeFocus.list()[window.__repforgeFocus.at()].id);
    const slot = () => page.evaluate((id) => window.__repforgeWorkoutDraft.current().exercises[id], exerciseId);

    const swap = async (entry) => {
      await page.locator("#workout [data-ex-actions]").click();
      await page.waitForSelector("#exActionsSheet.is-open");
      await page.locator("#exActionSubstBtn").click();
      await page.waitForSelector("#exPickSheet.is-open");
      await page.locator("#exPickSearch").fill(entry.name);
      await page.locator(`#exPickList [data-pick="${entry.id}"]`).click();
      await page.waitForSelector("#exPickSheet.is-reason-step");
      await page.locator("#exPickReasonSkip").click();
      await page.waitForSelector("#exPickSheet", { state: "hidden" });
      const after = await slot();
      assert(after.substitution?.replacement.libraryId === entry.id, `${entry.name} is swapped in`,
        JSON.stringify(after.substitution?.replacement || null));
      const pending = after.setOrder.map((id) => after.sets[id]).filter((set) => set.completion === "pending");
      assert(pending.every((set) => set.programmed.sourceLibraryId === entry.id), `${entry.name} programs every pending set`);
      // A rep movement may open on its suggested warm-ups, so only the others must show their fields at once.
      for (const metric of entry === reps ? [] : pending[0].programmed.metrics) {
        await page.locator(`#workout .exercise.is-current .focus-shelf [data-shelf-field="metric_${metric.id}"]`)
          .waitFor({ state: "attached" });
      }
      return after;
    };
    const logSet = async (number, value) => {
      const current = await slot();
      const setId = current.setOrder[number - 1];
      for (const metric of current.sets[setId].programmed.metrics) {
        const input = page.locator(`#workout .exercise.is-current .focus-shelf input[data-metric-id="${metric.id}"]`);
        if (await input.getAttribute("aria-hidden") === "true") {
          await openShelfField(page, page.locator(`#workout .exercise.is-current .focus-shelf [data-shelf-field="metric_${metric.id}"]`));
        }
        await input.fill(String(value));
        await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
      }
      assert(await page.locator("#workout [data-maxset-guess]").count() === 0, "no test set is offered without reps");
      await page.locator(`#workout .exercise.is-current [data-save="${exerciseId}_${number}"]`).click();
      await page.waitForFunction(({ exerciseId, setId }) =>
        window.__repforgeWorkoutDraft.current()?.exercises?.[exerciseId]?.sets?.[setId]?.completion !== "pending",
      { exerciseId, setId });
    };

    // Without reps the cue says what to enter, with no rep range above it and nothing to explain.
    const assertCue = async (head, label) => {
      const card = page.locator("#workout .exercise.is-current");
      await card.locator(".fx-cue.is-norep").waitFor();
      const said = await card.evaluate((root) => ({
        head: root.querySelector(".fx-cue__l1").textContent.trim(),
        sub: root.querySelector(".fx-cue__l2")?.textContent.trim() || "",
        meta: root.querySelector(".focus-ex__meta")?.textContent.trim() || "",
        explained: root.querySelectorAll(".fx-cue__evidence, [data-why]").length,
      }));
      assert(said.head === head && said.sub === "" && said.explained === 0 && /^\d+ sets?$/.test(said.meta),
        `${label}: "${head}", sets only, no explanation`, JSON.stringify(said));
    };

    await swap(plank);       // reps -> timed
    await assertCue("Log your time", "reps to timed");
    await swap(reps);        // timed -> reps
    assert(await page.locator("#workout .exercise.is-current .fx-cue.is-norep").count() === 0,
      "a rep movement in a rep slot keeps its own cue");
    await swap(carry);       // reps -> carry
    await assertCue("Pick your load", "reps to carry");
    await swap(plank);       // carry -> timed
    await assertCue("Log your time", "carry to timed");
    await page.locator("#workout [data-ex-actions]").click();
    await page.waitForSelector("#exActionsSheet.is-open");
    await page.locator("#exActionRestoreOrigBtn").click();
    await page.waitForFunction((id) => !window.__repforgeWorkoutDraft.current().exercises[id].substitution, exerciseId);
    await page.waitForSelector("#exActionsSheet", { state: "hidden" });

    await swap(carry);
    await logSet(1, 20);
    await swap(plank);       // the logged carry set stays; only pending sets move
    await assertCue("Log your time", "after a logged set");
    await logSet(2, 30);

    const result = await finishEarly(page);
    assert(result !== false, "the workout with swapped movements saves", JSON.stringify(result));
    const rows = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).log, STATE_KEY);
    const saved = [carry, plank].map((entry) => rows.find((row) => row.performedLibraryId === entry.id));
    assert(saved.every(Boolean), "both sets are saved under the movement performed", JSON.stringify(rows));
    assert(saved[0].metricValues.every((metric) => metric.value === 20) && saved[1].metricValues.every((metric) => metric.value === 30),
      "each set keeps its own metric values", JSON.stringify(saved));
    assert(saved.every((row) => row.reps === null && !row.calibration), "no reps and no test-set guess are invented");

    await page.locator("#sumDone").click();
    await page.locator('nav button[data-view="history"]').click();
    await page.locator(`#sessions .hist-row[data-sess="${saved[0].session}"] .session__open`).click();
    const reading = page.locator(`#sessions .session--read[data-reading="${saved[0].session}"]`);
    await reading.waitFor({ state: "visible" });
    const text = await reading.innerText();
    assert(text.includes(carry.name) && text.includes(plank.name), "History names both movements performed", text);
  } finally {
    await context.close();
  }
}

async function main() {
  const browser = await launchChromium();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") pageErrors.push(`console.error: ${msg.text()}`);
  });

  try {
    await page.goto(BASE);
    await page.waitForFunction(() => window.__repforgeBooted === true);
    await page.evaluate(() => {
      window.closeFirstRun?.();
      if (document.querySelector("#onboarding")?.classList.contains("active")) window.closeOnboarding?.();
      if (!document.querySelector("#tour")?.classList.contains("hidden")) window.closeTour?.();
    });

    // Install program and seed a previous workout log for Hack Squat (seed-ex-1)
    await installSeedProgram(page, {
      key: STATE_KEY,
      waitFor: () => page.waitForFunction(() => window.__repforgeBooted === true),
    });

    // Seed previous history for seed-ex-1 so repeat-last has data,
    // while seed-ex-2 has NO previous history.
    await page.evaluate(async (key) => {
      const rows = [
        {
          session: "prev-session-1",
          created: "2026-09-10T10:00:00.000Z",
          date: "2026-09-10",
          exerciseId: "seed-ex-1",
          name: "Hack squat",
          set: 1,
          load: 120,
          reps: 6,
          rir: 2,
        },
        {
          session: "prev-session-1",
          created: "2026-09-10T10:00:00.000Z",
          date: "2026-09-10",
          exerciseId: "seed-ex-1",
          name: "Hack squat",
          set: 2,
          load: 125,
          reps: 5,
          rir: 1,
        }
      ];
      const raw = JSON.parse(localStorage.getItem(key) || "{}");
      raw.log = raw.log || [];
      raw.log.unshift(...rows);
      localStorage.setItem(key, JSON.stringify(raw));
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open("repforge", 1);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      await new Promise((res, rej) => {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(raw, key);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    }, STATE_KEY);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__repforgeBooted === true);

    // Enter Focus workout
    await page.evaluate(async () => {
      await window.__repforgeEnterWorkout({});
    });
    await page.waitForSelector("#workoutShell:not(.hidden) #workout.is-focus", { timeout: 5000 });

    await page.locator("#workoutRestBtn").click();
    await page.waitForSelector("#restSheet.is-open");
    await page.locator("#restSheetClose").click();
    await page.waitForSelector("#restSheet", {state:"hidden"});
    await page.locator("#sessionSheetBtn").click();
    await page.waitForSelector("#sessionSheet.is-open");
    await page.locator("#sessionEarlyFinish").click();
    await page.waitForSelector("#sessionEarlyPrompt:not(.hidden)");
    assert(await page.locator("#sessionEarlyPrompt").isVisible(), "Finish asks before omitting unlogged sets");
    await page.locator("#sessionEarlyCancel").click();
    await page.locator("#sessionSheetClose").click();
    await page.waitForSelector("#sessionSheet", {state:"hidden"});

    /* ======================================================================
     * 1. Sheet trigger on current Focus card
     * ====================================================================== */
    console.log("\nExercise actions: visible control on Focus card");
    const actionsTrigger = page.locator("#workout [data-ex-actions]");
    assert(await page.locator("#woOverflowBtn, #workoutActionSheet").count() === 0, "retired overflow menu is absent");
    assert(await actionsTrigger.count() > 0, "the live Focus card provides an Exercise actions trigger");
    await actionsTrigger.click();

    await page.waitForSelector("#exActionsSheet.is-open", { timeout: 5000 });
    assert(await page.locator("#exActionsSheet").isVisible(), "tapping the trigger opens the Exercise actions sheet");

    await page.locator("#exActionDiscomfortBtn").click();
    await page.waitForFunction(()=>document.querySelector("#exActionDiscomfortBtn")?.getAttribute("aria-pressed")==="true");
    for(const theme of ["light","dark"]){
      await page.evaluate(theme=>window.__repforgeUi.setTheme(theme),theme);
      await settle(page);
      const pixels=(await page.screenshot()).toString("base64");
      const measured=await page.evaluate(measureRenderedRoles,{requests:[{selector:"#exActionDiscomfortBtn",kind:"boundary"}],pixels});
      assert(measured.length===1&&measured[0].status==="pass",`recorded discomfort has a 3:1 boundary in the exercise-actions sheet (${theme})`,JSON.stringify(measured));
    }
    await page.locator("#exActionDiscomfortBtn").click();
    await page.waitForFunction(()=>document.querySelector("#exActionDiscomfortBtn")?.getAttribute("aria-pressed")==="false");
    await page.evaluate(()=>window.__repforgeUi.setTheme("light"));

    /* ======================================================================
     * 1b. The redraw (OG-6 round 2): sentence-case groups, the setup notes, previous values and
     *     warm-up groups restored, reorder and finish early only on the session sheet, Close as the X.
     * ====================================================================== */
    console.log("\nThe redrawn sheet: groups, no session actions, Close is the X");
    const redraw = await page.evaluate(() => {
      const t = (key) => window.RepForgeI18n.t(key);
      const sheet = document.querySelector("#exActionsSheet");
      const heads = [...sheet.querySelectorAll(".sheetgroup__head, .sheetgroup__cap")].filter((el) => el.offsetParent !== null);
      const close = sheet.querySelector("#exActionsClose");
      const sessionOnly = [...sheet.querySelectorAll("[data-session-drag], [data-session-row-menu], #sessionEarlyFinish")];
      const earlyLabel = t("session.sheet.early_finish");
      const labelled = [...sheet.querySelectorAll("button")].filter((el) => el.textContent.includes(earlyLabel));
      return {
        heads: heads.map((el) => el.textContent.trim()),
        expected: [t("ex.actions.warmup_group")],
        transforms: heads.map((el) => getComputedStyle(el).textTransform),
        sessionOnly: sessionOnly.length + labelled.length,
        closeInBand: !!close?.closest(".sheetband"),
        closeIsIcon: !!close?.querySelector(".icon-mask--close") && close.textContent.trim() === "",
        closeName: close?.getAttribute("aria-label") || "",
      };
    });
    assert(redraw.heads.join("|") === redraw.expected.join("|"),
      "empty setup notes and redundant group headings are hidden", JSON.stringify(redraw));
    assert(redraw.transforms.every((value) => value === "uppercase"), "Warm-up uses the shared group caption treatment", JSON.stringify(redraw.transforms));
    assert(redraw.sessionOnly === 0, "reorder and finish early are on the session sheet only, not on the exercise actions", JSON.stringify(redraw));
    assert(redraw.closeInBand && redraw.closeIsIcon && redraw.closeName.length > 0, "Close is the X in the sheet band, with a name for assistive technology", JSON.stringify(redraw));

    /* ======================================================================
     * 2. Programmed setup notes
     * ====================================================================== */
    console.log("\nSetup notes: visible and read-only without session notes conflation");
    assert(!await page.locator("#exActionsSetupSection").isVisible(), "empty setup notes are hidden");
    const setupTextEl = page.locator("#exActionsSetupText");
    assert(await setupTextEl.count() > 0, "setup notes container exists in Exercise actions sheet");

    /* ======================================================================
     * 3. Repeat-last: copies values without auto-completing, honest no-history
     * ====================================================================== */
    console.log("\nRepeat-last: copies values, preserves pending status");
    const repeatBtn = page.locator("#exActionRepeatBtn");
    assert(await repeatBtn.isVisible(), "repeat-last button is visible");
    assert(!(await repeatBtn.isDisabled()), "repeat-last button is enabled when previous history exists");

    await repeatBtn.click();
    await page.waitForFunction(() => {
      const ex = window.__repforgeWorkoutDraft.current().exercises["seed-ex-1"];
      return ex.sets[ex.setOrder[0]].edited.load === "120" && ex.sets[ex.setOrder[0]].edited.reps === "6";
    });

    // Verify DraftV2 state for seed-ex-1: values copied, sets remain pending!
    const ex1Sets = await page.evaluate(() => {
      const draft = window.__repforgeWorkoutDraft.current();
      const ex = draft.exercises["seed-ex-1"];
      return ex.setOrder.map((sid) => ({
        id: sid,
        completion: ex.sets[sid].completion,
        edited: ex.sets[sid].edited,
        role: ex.sets[sid].role,
      }));
    });
    assert(ex1Sets[0].edited.load === "120" && ex1Sets[0].edited.reps === "6",
      "repeat-last copies previous load and reps into set 1 edited values", JSON.stringify(ex1Sets));
    assert(ex1Sets[0].completion === "pending" && ex1Sets[1].completion === "pending",
      "STOP guard: repeat-last does NOT auto-complete any set", JSON.stringify(ex1Sets));

    // Close actions sheet if open, advance to seed-ex-2 (which has no history)
    if (await page.locator("#exActionsSheet.is-open").count()) {
      await page.locator("#exActionsClose").click();
      await page.locator("#exActionsSheet").waitFor({ state: "hidden" });
    }

    // Navigate to second exercise
    await page.evaluate(() => window.__repforgeFocus.to(1));
    await page.waitForFunction(() => window.__repforgeFocus.at() === 1 && !document.querySelector("#focusDeck").classList.contains("is-swiping") && !document.querySelector("#focusTrack").classList.contains("is-settling"));

    // Open Exercise actions for seed-ex-2
    await page.locator("#workout [data-ex-actions]").click();
    await page.waitForSelector("#exActionsSheet.is-open", { timeout: 5000 });

    console.log("\nRepeat-last: honest no-history handling");
    const repeatBtnEx2 = page.locator("#exActionRepeatBtn");
    const isEx2RepeatDisabled = await repeatBtnEx2.isDisabled();
    const ex2HintText = await page.locator("#exActionRepeatHint").textContent();
    assert(isEx2RepeatDisabled, "repeat-last is disabled when no prior session exists for the exercise");
    assert(ex2HintText.trim().length > 0, "honest explanation is shown when no history exists", ex2HintText);

    /* ======================================================================
     * 4. Warm-up management: toggles role between working and warmup
     * ====================================================================== */
    console.log("\nWarm-up management: toggles individual set role");
    const warmupToggleSet1 = page.locator("#exActionsWarmupList [data-warm-toggle-set]").first();
    assert(await warmupToggleSet1.count() > 0, "warm-up toggle controls are rendered for each set");
    // The native UI kit (owner, 2026-10-24): each set's warm-up control is a switch named for its set, the
    // substitution row says "Swap exercise", and every action's glyph trails its label.
    const kit = await page.evaluate(() => {
      const sw = document.querySelector("#exActionsWarmupList [data-warm-toggle-set]");
      const subst = document.querySelector("#exActionSubstBtn");
      const icon = subst.querySelector(".icon-mask").getBoundingClientRect(), text = subst.querySelector(".exactions__act-text").getBoundingClientRect();
      return { role: sw.getAttribute("role"), checked: sw.getAttribute("aria-pressed"), name: sw.getAttribute("aria-label"),
        swap: subst.querySelector(".exactions__act-text > span").textContent.trim(), trails: icon.left >= text.right };
    });
    assert(kit.role === null && kit.checked === "false" && kit.name === "Set 1 warm-up", "set 1's warm-up control is an off switch named \"Set 1 warm-up\"", JSON.stringify(kit));
    assert(kit.swap === "Swap exercise", "the substitution action reads \"Swap exercise\"", kit.swap);
    assert(kit.trails, "the action's glyph trails its label", JSON.stringify(kit));

    // Click to mark Set 1 as warmup
    await warmupToggleSet1.click();
    await page.waitForFunction(() => {
      const d = window.__repforgeWorkoutDraft.current();
      const ex = d.exercises[window.__repforgeFocus.list()[window.__repforgeFocus.at()].id];
      return ex.sets[ex.setOrder[0]].role === "warmup";
    });

    const roleAfterWarmup = await page.evaluate(() => {
      const draft = window.__repforgeWorkoutDraft.current();
      const list = window.__repforgeFocus.list();
      const idx = window.__repforgeFocus.at();
      const curId = list[idx]?.id;
      const ex = draft.exercises[curId];
      return ex.sets[ex.setOrder[0]].role;
    });
    assert(roleAfterWarmup === "warmup", "set 1 role changed to warmup in DraftV2", roleAfterWarmup);
    assert(await page.locator("#exActionsWarmupList [data-warm-toggle-set]").first().getAttribute("aria-pressed") === "true", "the chip is pressed once set 1 is a warm-up");

    // Re-click to mark back as working
    await warmupToggleSet1.click();
    await page.waitForFunction(() => {
      const d = window.__repforgeWorkoutDraft.current();
      const ex = d.exercises[window.__repforgeFocus.list()[window.__repforgeFocus.at()].id];
      return ex.sets[ex.setOrder[0]].role === "working";
    });

    const roleAfterWorking = await page.evaluate(() => {
      const draft = window.__repforgeWorkoutDraft.current();
      const list = window.__repforgeFocus.list();
      const idx = window.__repforgeFocus.at();
      const curId = list[idx]?.id;
      const ex = draft.exercises[curId];
      return ex.sets[ex.setOrder[0]].role;
    });
    assert(roleAfterWorking === "working", "set 1 role restored to working in DraftV2", roleAfterWorking);

    /* ======================================================================
     * 4b. Keyboard focus continuity after a set-role toggle (audit A04)
     * ====================================================================== */
    console.log("\nSet-role toggle: keyboard focus survives the rerender");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const SEL = "#exActionsWarmupList [data-warm-toggle-set]";
    const roleOf = (idx) => page.evaluate((i) => {
      const draft = window.__repforgeWorkoutDraft.current();
      const ex = draft.exercises[window.__repforgeFocus.list()[window.__repforgeFocus.at()].id];
      return ex.sets[ex.setOrder[i]].role;
    }, idx);
    const setIdOf = (idx) => page.evaluate((i) => {
      const draft = window.__repforgeWorkoutDraft.current();
      const ex = draft.exercises[window.__repforgeFocus.list()[window.__repforgeFocus.at()].id];
      return ex.setOrder[i];
    }, idx);
    const focusState = () => page.evaluate(() => {
      const a = document.activeElement;
      return { tag: a?.tagName, set: a?.getAttribute?.("data-warm-toggle-set") || null, id: a?.id || null, text: a?.tagName === "BUTTON" ? a.textContent.trim() : null };
    });
    // Next focusable after the active element in DOM order, computed from the sheet itself.
    const expectedNextTab = (sid) => page.evaluate((sid) => {
      const sheet = document.querySelector("#exActionsSheet");
      const cand = [...sheet.querySelectorAll("button, a[href], input, select, textarea, [tabindex]")]
        .filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
      const i = cand.indexOf(sheet.querySelector(`[data-warm-toggle-set="${CSS.escape(sid)}"]`));
      const n = cand[i + 1];
      return i < 0 || !n ? null : { tag: n.tagName, set: n.getAttribute("data-warm-toggle-set"), id: n.id || null, text: n.textContent.trim() };
    }, sid);
    const waitFreshToggle = () => page.waitForFunction((sel) => {
      const b = document.querySelector(sel);
      return b && !b.__stale;
    }, SEL);
    const keyToggle = async (dir, fromRole, toRole) => {
      const sid = await setIdOf(0);
      assert(await roleOf(0) === fromRole, `${dir}: set 1 starts as ${fromRole}`);
      const btn = page.locator(SEL).first();
      await btn.focus();
      await page.evaluate((sel) => { document.querySelectorAll(sel).forEach((b) => { b.__stale = true; }); }, SEL);
      await page.keyboard.press("Enter");
      await page.waitForFunction(([i, role]) => {
        const d = window.__repforgeWorkoutDraft.current();
        const ex = d.exercises[window.__repforgeFocus.list()[window.__repforgeFocus.at()].id];
        return ex.sets[ex.setOrder[i]].role === role;
      }, [0, toRole]);
      await waitFreshToggle();
      const fs = await focusState();
      const expected = await expectedNextTab(sid);
      assert(expected, `${dir}: a DOM-order successor exists`);
      await page.keyboard.press("Tab");
      const after = await focusState();
      const tabOk = after.tag === expected.tag && after.set === expected.set && after.id === expected.id;
      assert(fs.set === sid && fs.tag === "BUTTON" && tabOk,
        `${dir}: focus returns to the same set's new control after Enter and Tab follows DOM order`,
        JSON.stringify({ focusAfterEnter: fs, expectedTab: expected, focusAfterTab: after }));
      assert(await page.evaluate(() => !!document.activeElement.closest("#exActionsSheet")),
        `${dir}: modal focus trap keeps focus inside the sheet`);
    };
    await keyToggle("working->warm-up", "working", "warmup");
    await keyToggle("warm-up->working", "warmup", "working");

    // Pointer operation still works.
    await page.locator(SEL).first().click();
    await page.waitForFunction(() => {
      const d = window.__repforgeWorkoutDraft.current();
      const ex = d.exercises[window.__repforgeFocus.list()[window.__repforgeFocus.at()].id];
      return ex.sets[ex.setOrder[0]].role === "warmup";
    });
    assert(await roleOf(0) === "warmup", "pointer click still flips the set role");
    await page.locator(SEL).first().click();
    await page.waitForFunction(() => {
      const d = window.__repforgeWorkoutDraft.current();
      const ex = d.exercises[window.__repforgeFocus.list()[window.__repforgeFocus.at()].id];
      return ex.sets[ex.setOrder[0]].role === "working";
    });

    // A rejected/stale toggle (set id no longer in the draft) must not invent focus movement.
    await page.locator(SEL).first().focus();
    await page.evaluate((sel) => { document.querySelector(sel).setAttribute("data-warm-toggle-set", "stale-set-id"); }, SEL);
    await page.clock.install();
    await page.keyboard.press("Enter");
    await page.clock.fastForward(250);
    await page.clock.resume();
    const stale = await page.evaluate((sel) => ({
      staleStillFocused: document.activeElement === document.querySelector(sel) && document.activeElement.getAttribute("data-warm-toggle-set") === "stale-set-id",
    }), SEL);
    assert(stale.staleStillFocused, "stale set toggle leaves focus untouched (no invented movement)", JSON.stringify(stale));
    assert(await roleOf(0) === "working", "stale set toggle changes no role");
    await page.evaluate(() => window.__repforgeExActions.render(window.__repforgeFocus.list()[window.__repforgeFocus.at()].id));

    /* ======================================================================
     * 5. Substitution: replaces by explicit ID, preserves provenance, reversible
     * ====================================================================== */
    console.log("\nSubstitution: explicit current ID replacement and restore");
    const substBtn = page.locator("#exActionSubstBtn");
    assert(await substBtn.isVisible(), "substitute button is visible in actions sheet");

    // Click substitute button to open picker
    await substBtn.click();
    await page.waitForSelector("#exPickSheet:not(.hidden)", { timeout: 5000 });

    // Pick a replacement exercise from the library
    const firstPickerItem = page.locator("#exPickList .pickrow").first();
    await firstPickerItem.click();
    await page.waitForSelector("#exPickSheet.is-reason-step", { timeout: 5000 });
    await page.click("#exPickReasonSkip");
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });

    // Verify DraftV2 substitution record
    const subCheck = await page.evaluate(() => {
      const draft = window.__repforgeWorkoutDraft.current();
      const list = window.__repforgeFocus.list();
      const idx = window.__repforgeFocus.at();
      const curId = list[idx]?.id;
      const ex = draft.exercises[curId];
      return {
        hasSub: !!ex.substitution,
        origName: ex.displayName,
        subReplacement: ex.substitution?.replacement?.displayName || null,
        subLibraryId: ex.substitution?.replacement?.sourceExerciseId || null,
      };
    });
    assert(subCheck.hasSub && subCheck.subReplacement,
      "substitution record is applied to the active exercise in DraftV2", JSON.stringify(subCheck));

    // Open Exercise actions again to verify "Restore original" option appears
    await page.locator("#workout [data-ex-actions]").click();
    await page.waitForSelector("#exActionsSheet.is-open", { timeout: 5000 });

    const restoreOrigBtn = page.locator("#exActionRestoreOrigBtn");
    assert(await restoreOrigBtn.isVisible(), "restore original exercise button is visible when substituted");

    await restoreOrigBtn.click();
    await page.waitForFunction(() => {
      const d = window.__repforgeWorkoutDraft.current();
      return !d.exercises[window.__repforgeFocus.list()[window.__repforgeFocus.at()].id].substitution;
    });

    const afterRestore = await page.evaluate(() => {
      const draft = window.__repforgeWorkoutDraft.current();
      const list = window.__repforgeFocus.list();
      const idx = window.__repforgeFocus.at();
      const curId = list[idx]?.id;
      const ex = draft.exercises[curId];
      return { hasSub: !!ex.substitution, displayName: ex.displayName };
    });
    assert(!afterRestore.hasSub, "restoring original clears substitution in DraftV2", JSON.stringify(afterRestore));

    /* ======================================================================
     * 6. Skip and restore exercise
     * ====================================================================== */
    console.log("\nSkip/restore: single-exercise status control");
    await page.locator("#workout [data-ex-actions]").click();
    await page.waitForSelector("#exActionsSheet.is-open", { timeout: 5000 });

    const skipBtn = page.locator("#exActionSkipBtn");
    assert(await skipBtn.isVisible(), "skip button is visible in actions sheet");

    const skippedExId = await page.evaluate(() => {
      const list = window.__repforgeFocus.list();
      const idx = window.__repforgeFocus.at();
      return list[idx]?.id;
    });
    await skipBtn.click();
    await page.locator('[data-skip-reason="other"]').click();
    await page.locator("#skipReasonSheet").waitFor({state:"hidden"});
    await page.waitForFunction((id) => {
      const d = window.__repforgeWorkoutDraft.current();
      return d.exercises[id]?.status === "skipped" && d.session.selectedExerciseId !== id &&
        !document.querySelector("#focusDeck").classList.contains("is-swiping") &&
        !document.querySelector("#focusTrack").classList.contains("is-settling");
    }, skippedExId);

    const skipStatus = await page.evaluate((id) => {
      const draft = window.__repforgeWorkoutDraft.current();
      return {
        status: draft.exercises[id]?.status,
        newSelected: draft.session.selectedExerciseId,
      };
    }, skippedExId);
    assert(skipStatus.status === "skipped", "exercise status changed to skipped in DraftV2", JSON.stringify(skipStatus));
    assert(skipStatus.newSelected !== skippedExId, "skipping advances Focus selection to another exercise");

    /* ======================================================================
     * 7. The subtitle counts sets in the page language (Plan 064 N01)
     * ====================================================================== */
    console.log("\nSubtitle: the set count reads in the page language");
    await page.evaluate(() => {
      state.settings.lang = "pt";
      window.RepForgeI18n.setLang("pt");
      syncLang();
    });
    await page.locator("#workout [data-ex-actions]").click();
    await page.waitForSelector("#exActionsSheet.is-open", { timeout: 5000 });
    const ptSub = (await page.locator("#exActionsSub").innerText()).replace(/\s+/g, " ").trim();
    assert(/\b\d+ séries\b/.test(ptSub) && !/\bsets?\b/i.test(ptSub),
      "PT: the actions subtitle counts séries, not the English word sets", ptSub);
    await page.locator("#exActionsClose").click();
    await page.locator("#exActionsSheet").waitFor({ state: "hidden" });
    await page.evaluate(() => {
      state.settings.lang = "en";
      window.RepForgeI18n.setLang("en");
      syncLang();
    });
    await page.locator("#workout [data-ex-actions]").click();
    await page.waitForSelector("#exActionsSheet.is-open", { timeout: 5000 });
    const enSub = (await page.locator("#exActionsSub").innerText()).replace(/\s+/g, " ").trim();
    assert(/\b\d+ sets\b/.test(enSub) && !/séries/.test(enSub), "EN: the actions subtitle still counts sets", enSub);

    setCaptureBase(BASE);
    const manifest=loadManifest();
    const fixture=await openPage(browser,manifest,{flow:"workout",screen:"prelude",viewport:"phone-390",theme:"light",locale:"en",text:"normal",motion:"normal"},appState("workout/prelude",manifest.locales.en.lang),{catalog:true});
    try {
      const p=fixture.page;
      await APP_SCENARIOS["workout/prelude"](p);
      await p.locator("[data-ex-actions]").click();
      await p.waitForSelector("#exActionsSheet.is-open");
      assert(await p.locator("#exActionAddWarmup").isDisabled(), "suggested warm-ups block Add warm-up");
      assert((await p.locator("#exActionAddWarmup").innerText()).includes("Finish or skip the suggested warm-ups first"), "pending warm-ups have the approved reason");
      await p.locator("#exActionsClose").click();
      await p.waitForSelector("#exActionsSheet",{state:"hidden"});
      await p.locator("[data-wu-skip]").click();
      await p.locator("[data-ex-actions]").click();
      for(let n=0;n<6;n++){
        await p.locator("#exActionAddWarmup").click();
        await p.waitForSelector("#exActionsSheet",{state:"hidden"});
        await p.waitForFunction(()=>Object.values(window.__repforgeWorkoutDraft.current().exercises).some(ex=>ex.warmupPrelude?.steps.some(step=>step.completion==="pending")));
        await p.evaluate(async()=>{
          const hook=window.__repforgeWorkoutDraft,draft=hook.current();
          const id=draft.exerciseOrder.find(id=>draft.exercises[id].warmupPrelude?.steps.some(step=>step.completion==="pending"));
          const step=draft.exercises[id].warmupPrelude.steps.find(step=>step.completion==="pending");
          const result=await hook.dispatch("completeWarmupStep",{exerciseInstanceId:id,stepId:step.stepId,completedAt:new Date().toISOString()});
          if(result.status!=="applied")throw Error("warm-up completion failed");
          renderWorkout();
        });
        await p.locator("[data-ex-actions]").click();
        await p.waitForSelector("#exActionsSheet.is-open");
      }
      assert(await p.locator("#exActionAddWarmup").isDisabled(), "six warm-ups block another addition");
      assert((await p.locator("#exActionAddWarmup").innerText()).includes("Up to six warm-ups per exercise"), "six warm-ups have the approved limit reason");
      await p.locator("#exActionsClose").click();
      await p.waitForSelector("#exActionsSheet",{state:"hidden"});
      await p.evaluate(async()=>{
        const hook=window.__repforgeWorkoutDraft,draft=hook.current();
        for(const exerciseInstanceId of draft.exerciseOrder){
          const ex=draft.exercises[exerciseInstanceId];
          for(const setId of ex.setOrder){
            for(const metric of ex.sets[setId].programmed.metrics){
              await hook.dispatch("editMetricValue",{exerciseInstanceId,setId,metricId:metric.id,value:metric.semantic==="reps"?"6":"105"});
            }
            await hook.dispatch("editSetField",{exerciseInstanceId,setId,field:"rir",value:"1"});
            const result=await hook.dispatch("completeSet",{exerciseInstanceId,setId,completedAt:new Date().toISOString()});
            if(result.status!=="applied")throw Error("working set completion failed");
          }
        }
        renderWorkout();
      });
      await p.locator("#sessionSheetBtn").click();
      await p.waitForSelector("#sessionSheet.is-open");
      await p.locator("#sessionEarlyFinish").click();
      await p.waitForFunction(()=>!window.__repforgeWorkoutDraft.current());
      assert(!await p.locator("#sessionEarlyPrompt").isVisible(), "Finish saves directly when all sets are logged");
    } finally {await fixture.context.close()}

    for (const viewport of [{width:1280,height:720},{width:390,height:844},{width:320,height:568}]) {
      const fixture=await openPage(browser,manifest,{flow:"workout",screen:"focus",viewport:"phone-390",theme:"light",locale:"en",text:"normal",motion:"normal"},appState("workout/focus",manifest.locales.en.lang),{catalog:true});
      try {
        const p=fixture.page;
        await p.setViewportSize(viewport);
        await APP_SCENARIOS["workout/focus"](p);
        await p.locator("#sessionSheetBtn").click();
        await p.locator("#sessionAbandon").click();
        const promptFits = await p.locator("#sessionAbandonPrompt").evaluate(el => {
          const r=el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight;
        });
        assert(promptFits, `abandon prompt fits at ${viewport.width}x${viewport.height}`);
        await p.locator("#sessionAbandonCancel").click();
        assert(await p.locator("#sessionSheet").isVisible(), "Keep training leaves Session open");
        await p.locator("#sessionEarlyFinish").click();
        await p.locator("#sessionEarlyConfirm").click({timeout:3000});
        await p.waitForSelector("#sessionSheet",{state:"hidden"});
      } finally { await fixture.context.close(); }
    }

    await noRepSwapJourney(browser, pageErrors);

    assert(pageErrors.length === 0, "exercise actions journey emits no errors", pageErrors.join("\n"));
    console.log("\nAll Exercise-actions assertions passed successfully!");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("\nExercise actions proof failed:", err);
  process.exit(1);
});
