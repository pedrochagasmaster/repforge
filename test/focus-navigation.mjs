/**
 * 055-P5 Verification Suite: Focus Navigation, Session Map Reorder, Safe Leave.
 *
 * Requirements:
 * 1. Arbitrary navigation: card bounds, next/prev controls, session map jump.
 * 2. Session-scoped reorder: reordering exercises in Session map dispatches
 *    reorderExercises in DraftV2, updates live Focus deck order, and STOPS if
 *    it touches state.program template order or set ordinals.
 * 3. Safe Leave / Resume: leaving mid-session flushes pending field edits,
 *    verifies persistence, safely navigates to Today, and resuming returns
 *    to the exact exercise and set with data intact.
 * 4. Leave persistence fault safety: leaving cannot drop unpersisted work.
 */

import { launchChromium } from "./browser.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";
import { STATE_KEY } from "./lib/storage-names.mjs";

const BASE_URL = process.env.REPFORGE_URL || "http://localhost:8000/";
const WEIGHT = "2555c6f170d8805cafa6d16d3fdddbaa";
const REPS = "2555c6f170d88072bbf6d9ad3f16ea86";

function assert(condition, message, detail = "") {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}${detail ? ` — detail: ${detail}` : ""}`);
  }
}

async function main() {
  const browser = await launchChromium({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(`[PAGE ERROR] ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        pageErrors.push(`[CONSOLE ERROR] ${msg.text()}`);
      }
    });

    await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__repforgeBooted === true);

    await installSeedProgram(page, {
      key: STATE_KEY,
      waitFor: async (p) => p.waitForFunction(() => window.__repforgeBooted === true),
    });

    // Start workout
    await page.locator("#startWorkout").click();
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });

    /* ======================================================================
     * 1. Arbitrary navigation: Next / Prev and bounds
     * ====================================================================== */
    console.log("\nNavigation: a flick held still before release does not advance");
    // Keep the gesture's intentional stray-click suppression out of the
    // independent button-navigation journey below.
    const gesturePage = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await gesturePage.goto(BASE_URL, { waitUntil: "domcontentloaded" });
    await gesturePage.waitForFunction(() => window.__repforgeBooted === true);
    await installSeedProgram(gesturePage, {
      key: STATE_KEY,
      waitFor: async (p) => p.waitForFunction(() => window.__repforgeBooted === true),
    });
    await gesturePage.locator("#startWorkout").click();
    await gesturePage.waitForSelector("#workoutShell:not(.hidden)");
    await gesturePage.waitForFunction(() => !document.querySelector(".is-push-over,.is-push-under"));
    const touch = await gesturePage.context().newCDPSession(gesturePage);
    const deckBox = await gesturePage.locator("#focusDeck").boundingBox();
    const x = Math.round(deckBox.x + deckBox.width / 2);
    const y = Math.round(deckBox.y + 30);
    await gesturePage.clock.install();
    // PointerEvent timestamps normally come from Chromium's real monotonic clock.
    // Keep them on the installed clock so fastForward models a stationary thumb.
    await gesturePage.evaluate(() => {
      const timestamp = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp").get;
      Object.defineProperty(Event.prototype, "timeStamp", {
        configurable: true,
        get() { return this instanceof PointerEvent ? performance.now() : timestamp.call(this); },
      });
    });
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (const dx of [20, 40, 60]) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - dx, y }] });
      await gesturePage.waitForFunction((dx) => new DOMMatrixReadOnly(getComputedStyle(document.querySelector("#focusTrack")).transform).m41 <= -(dx - 10), dx);
    }
    const dragged = await gesturePage.evaluate(() => ({
      swiping: document.querySelector("#focusDeck").classList.contains("is-swiping"),
      x: new DOMMatrixReadOnly(getComputedStyle(document.querySelector("#focusTrack")).transform).m41,
    }));
    assert(dragged.swiping && dragged.x < -20, "the real touch has taken the Focus deck before release", JSON.stringify(dragged));
    // This stationary interval is the behaviour under test: velocity must expire.
    await gesturePage.clock.fastForward(220);
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await gesturePage.clock.resume();
    await touch.detach();
    await gesturePage.waitForFunction(() => !document.querySelector("#focusDeck").classList.contains("is-swiping"));
    assert(await gesturePage.evaluate(() => window.__repforgeFocus.at()) === 0,
      "a short flick held still before release settles the current exercise instead of advancing");

    await gesturePage.close();

    /* A swipe starts wherever the thumb lands (owner, iPhone, 2026-11-19). The card's content is a vertical scroller
       with `touch-action: pan-y`, so until something says otherwise the browser may still turn the touch into a
       native pan and cancel the pointer; iOS did that partway through a sideways drag and the card sprang back. Once
       the drag leans sideways the deck claims every touchmove (`defaultPrevented`), so no pan can take it, from any
       start point. Chromium never cancels a sideways drag under pan-y, so the claim is what this proves. */
    console.log("\nNavigation: a swipe from anywhere on the card advances; a vertical drag scrolls");
    for (const viewport of [{ width: 390, height: 700 }, { width: 320, height: 568 }]) {
      const swipePage = await browser.newPage({ viewport, isMobile: true, hasTouch: true });
      swipePage.on("pageerror", (err) => pageErrors.push(`[PAGE ERROR ${viewport.width}] ${err.message}`));
      await swipePage.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await swipePage.waitForFunction(() => window.__repforgeBooted === true);
      await installSeedProgram(swipePage, {
        key: STATE_KEY,
        waitFor: async (p) => p.waitForFunction(() => window.__repforgeBooted === true),
      });
      await swipePage.locator("#startWorkout").click();
      await swipePage.waitForSelector("#workoutShell:not(.hidden)");
      await swipePage.waitForFunction(() => !document.querySelector(".is-push-over,.is-push-under"));
      await swipePage.evaluate(() => {
        window.__swipeLog = { moves: [], cancels: 0 };
        // Window, bubbling: it reads what the deck decided on the way up.
        addEventListener("touchmove", (e) => window.__swipeLog.moves.push({ x: e.touches[0]?.clientX, y: e.touches[0]?.clientY, prevented: e.defaultPrevented }), { passive: true });
        addEventListener("pointercancel", () => { window.__swipeLog.cancels += 1; }, true);
      });
      const touch = await swipePage.context().newCDPSession(swipePage);
      const drag = async (x, y, path) => {
        await swipePage.evaluate(() => { window.__swipeLog.moves = []; window.__swipeLog.cancels = 0; });
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        for (const [dx, dy] of path) {
          await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx, y: y + dy }] });
        }
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        return swipePage.evaluate(() => structuredClone(window.__swipeLog));
      };
      const idle = () => swipePage.waitForFunction(() => {
        const deck = document.querySelector("#focusDeck"), track = document.querySelector("#focusTrack");
        return deck && !deck.classList.contains("is-swiping") && !track.classList.contains("is-settling");
      });
      // A thumb's sideways swipe: it leaves the start with a vertical drift, then runs left past half the card.
      const far = Math.round(viewport.width * 0.6);
      const swipeLeft = [[-3, 2], [-7, 4], [-12, 7], [-18, 9], [-30, 12], [-50, 15], [-far * 0.6, 17], [-far, 18]].map(([dx, dy]) => [Math.round(dx), dy]);
      const starts = {
        "the top line (prescription)": ".fx-head",
        "the hero": ".fx-cue__l1",
        "the reason copy": ".fx-cue__evidence",
        "the set table": ".fcard__ledger .ledgerline--open",
      };
      for (const [where, selector] of Object.entries(starts)) {
        const box = await swipePage.locator(`#focusDeck .exercise.is-current ${selector}`).first().boundingBox();
        assert(box && box.height > 0, `${viewport.width}px: the card shows ${where}`);
        const x = Math.round(viewport.width * 0.8), y = Math.round(box.y + Math.min(box.height / 2, 16));
        const log = await drag(x, y, swipeLeft);
        await swipePage.waitForFunction(() => window.__repforgeFocus.at() === 1);
        const late = log.moves.filter((m) => x - m.x >= 10);
        assert(late.length > 0 && late.every((m) => m.prevented) && log.cancels === 0,
          `${viewport.width}px: a swipe from ${where} is claimed by the deck, so no native pan can cancel it`, JSON.stringify(log));
        await idle();
        assert(await swipePage.evaluate(() => window.__repforgeGestureHandle.navigate(-1)), "the deck walks back for the next start");
        await swipePage.waitForFunction(() => window.__repforgeFocus.at() === 0);
        await idle();
      }

      // A tap that wobbles a few pixels sideways is still a tap: Note opens its sheet and the exercise stays.
      const note = await swipePage.locator("#focusDeck .exercise.is-current .fx-note-add").boundingBox();
      await drag(Math.round(note.x + note.width / 2), Math.round(note.y + note.height / 2), [[-5, 1]]);
      await swipePage.waitForFunction(() => {
        const sheet = document.querySelector("#exNoteSheet");
        return sheet && !sheet.hidden && !sheet.classList.contains("hidden");
      });
      assert(await swipePage.evaluate(() => window.__repforgeFocus.at()) === 0, `${viewport.width}px: a wobbly tap on Note does not move the deck`);
      await swipePage.keyboard.press("Escape");
      await swipePage.waitForFunction(() => { const sheet = document.querySelector("#exNoteSheet"); return sheet.hidden || sheet.classList.contains("hidden"); });
      // A vertical drag on the content stays the scroller's: nothing claimed, the card scrolls, the exercise stays. It runs
      // last, so no tap lands on its fling.
      const context = swipePage.locator("#focusDeck .exercise.is-current .fcard__context");
      const room = await context.evaluate((el) => el.scrollHeight - el.clientHeight);
      assert(room > 20, `${viewport.width}px: the card's content overflows, so a vertical drag has something to scroll`, String(room));
      const ledger = await swipePage.locator("#focusDeck .exercise.is-current .fcard__ledger").boundingBox();
      const vx = Math.round(viewport.width * 0.5), vy = Math.round(ledger.y + 10);
      const vertical = await drag(vx, vy, [[1, -4], [2, -9], [3, -16], [4, -30], [4, -50], [5, -80]]);
      await swipePage.waitForFunction(() => document.querySelector("#focusDeck .exercise.is-current .fcard__context").scrollTop > 0);
      assert(vertical.moves.every((m) => !m.prevented) && await swipePage.evaluate(() => window.__repforgeFocus.at()) === 0,
        `${viewport.width}px: a vertical drag scrolls the card and is never claimed by the deck`, JSON.stringify(vertical));

      await touch.detach();
      await swipePage.close();
    }

    console.log("\nNavigation: bounds and next/previous controls");
    const segments = page.locator("#woProgress button[data-focusgo]");
    const nextRow = page.locator("#workout .exercise.is-current [data-fnextrow]");
    const currentSegment = () => page.locator("#woProgress .segbar__seg.is-current").getAttribute("data-focusgo");

    // At the first exercise: the first segment is current and there is a way on
    assert((await segments.count()) >= 2, "the exercise bar offers a segment button for every other exercise");
    assert(await currentSegment() === "0", "the first segment is current on the first exercise");
    assert(await nextRow.count() === 1, "the Next row is offered when a next exercise exists");

    const deckLanded = (index) => page.waitForFunction((target) => {
      const deck = document.querySelector("#focusDeck"), track = document.querySelector("#focusTrack");
      return window.__repforgeFocus.at() === target && !deck.classList.contains("is-swiping") && !track.classList.contains("is-settling");
    }, index);

    // Advance to second exercise
    await nextRow.click();
    await deckLanded(1);

    const posText = await page.locator("#woProgress .visually-hidden").first().textContent();
    assert(posText.includes("2 of") || posText.includes("2 /") || posText.includes("2 de"), "position indicator reflects exercise 2", posText);
    assert(await currentSegment() === "1", "the second segment is current on exercise 2");
    await segments.nth(0).click();
    await deckLanded(0);
    assert(await currentSegment() === "0", "a segment walks back to its exercise");
    await nextRow.click();
    await deckLanded(1);

    /* ======================================================================
     * 2. Session map direct jump
     * ====================================================================== */
    console.log("\nSession map: arbitrary direct jump");
    await page.locator("#sessionSheetBtn").click();
    await page.waitForSelector("#sessionSheet.is-open", { timeout: 5000 });

    // Jump to exercise index 4 (5th exercise: Machine lateral raise)
    const ex4Row = page.locator("#sessionMap [data-session-map-jump]").nth(4);
    assert(await ex4Row.count() > 0, "session map provides jump targets for exercises");
    await ex4Row.click();
    await deckLanded(4);

    const atIndex = await page.evaluate(() => window.__repforgeFocus.at());
    assert(atIndex === 4, "jumping via session map lands at exercise index 4", String(atIndex));

    /* ======================================================================
     * 3. Session-scoped exercise reordering
     * ====================================================================== */
    console.log("\nReorder: session-scoped reordering in Session map");
    await page.locator("#sessionSheetBtn").click();
    await page.waitForSelector("#sessionSheet.is-open", { timeout: 5000 });

    // The session map reorders as the editor does (UI kit, owner 2026-10-24): a grip to drag, and the row's menu
    // (a long-press, or its button for the keyboard) with Move up and Move down. The old up/down buttons are gone.
    const controls = await page.evaluate(() => ({
      menus: document.querySelectorAll("#sessionMap [data-session-row-menu]").length,
      grips: document.querySelectorAll("#sessionMap [data-session-drag][data-sheet-hold]").length,
      rows: document.querySelectorAll("#sessionMap [data-context-row]").length,
      oldButtons: document.querySelectorAll("#sessionMap [data-session-reorder-up], #sessionMap [data-session-reorder-down]").length,
    }));
    assert(controls.rows > 1 && controls.menus === controls.rows && controls.grips === controls.rows && controls.oldButtons === 0,
      "every session map row has a grip and a row menu, and no up/down buttons", JSON.stringify(controls));

    // Capture initial order in DraftV2 and in Program template
    const beforeOrder = await page.evaluate((key) => {
      const draft = window.__repforgeWorkoutDraft.current();
      const state = JSON.parse(localStorage.getItem(key) || "{}");
      return {
        draftOrder: draft.exerciseOrder.slice(),
        programOrder: (state.program || []).map((e) => ({ id: e.id, order: e.order, name: e.name })),
        setOrdinalsEx0: draft.exercises[draft.exerciseOrder[0]].setOrder.map(sid => draft.exercises[draft.exerciseOrder[0]].sets[sid].ordinal),
      };
    }, STATE_KEY);

    const selectedBefore=await page.locator("#workout .exercise.is-current").getAttribute("data-ex");

    // The keyboard path: the row's menu button opens Move up and Move down; after the move, focus is on the same
    // exercise's menu button (found by identity in the redrawn list) and the new position is announced.
    const movingExerciseId = beforeOrder.draftOrder[0];
    const moveDown = async () => {
      const before = await page.evaluate((exerciseId) => {
        const draft = window.__repforgeWorkoutDraft.current();
        return { revision: draft.revision, exerciseId, expectedIndex: draft.exerciseOrder.indexOf(exerciseId) + 1, count: draft.exerciseOrder.length };
      }, movingExerciseId);
      const menu = page.locator(`#sessionMap [data-session-row-menu="${movingExerciseId}"]`);
      await menu.focus();
      await menu.press("Enter");
      await page.waitForSelector("#nativeContextMenu[open]", { timeout: 5000 });
      const down = page.locator('#nativeContextMenu [data-menu-value="down"]');
      await down.focus();
      await down.press("Enter");
      await page.waitForFunction(({ revision, exerciseId, expectedIndex, count }) => {
        const draft = window.__repforgeWorkoutDraft.current();
        const active = document.activeElement;
        const announcement = document.querySelector("#toast")?.textContent || "";
        return draft && draft.revision > revision && draft.exerciseOrder.indexOf(exerciseId) === expectedIndex &&
          !document.querySelector("#nativeContextMenu") && active?.dataset?.sessionRowMenu === exerciseId &&
          announcement.includes(String(expectedIndex + 1)) && announcement.includes(String(count));
      }, before, { timeout: 5000 });
    };
    await moveDown();
    const reorderFocus = await page.evaluate(() => ({
      exerciseId: document.activeElement?.dataset?.sessionRowMenu || null,
      announcement: document.querySelector("#toast")?.textContent || "",
    }));
    assert(reorderFocus.exerciseId === beforeOrder.draftOrder[0],
      "the menu's Move down keeps focus on the same exercise's row menu", JSON.stringify(reorderFocus));
    assert(reorderFocus.announcement.includes("2") && reorderFocus.announcement.includes(String(beforeOrder.draftOrder.length)),
      "the move announces the resulting position", JSON.stringify(reorderFocus));

    const afterOrder = await page.evaluate((key) => {
      const draft = window.__repforgeWorkoutDraft.current();
      const state = JSON.parse(localStorage.getItem(key) || "{}");
      return {
        draftOrder: draft.exerciseOrder.slice(),
        programOrder: (state.program || []).map((e) => ({ id: e.id, order: e.order, name: e.name })),
        setOrdinalsEx0: draft.exercises[draft.exerciseOrder[0]].setOrder.map(sid => draft.exercises[draft.exerciseOrder[0]].sets[sid].ordinal),
      };
    }, STATE_KEY);

    assert(await page.locator("#workout .exercise.is-current").getAttribute("data-ex")===selectedBefore,
      "session reordering preserves the selected exercise identity");

    // Verify draftOrder was swapped
    assert(
      afterOrder.draftOrder[0] === beforeOrder.draftOrder[1] &&
      afterOrder.draftOrder[1] === beforeOrder.draftOrder[0],
      "first two exercises swapped order in DraftV2 exerciseOrder",
      JSON.stringify({ before: beforeOrder.draftOrder, after: afterOrder.draftOrder })
    );

    // STOP INVARIANT: program template order MUST be unchanged
    assert(
      JSON.stringify(afterOrder.programOrder) === JSON.stringify(beforeOrder.programOrder),
      "STOP guard: reorder in Session map NEVER mutates state.program template order",
      JSON.stringify({ before: beforeOrder.programOrder, after: afterOrder.programOrder })
    );

    // STOP INVARIANT: set ordinals MUST be unchanged
    assert(
      JSON.stringify(afterOrder.setOrdinalsEx0) === JSON.stringify(beforeOrder.setOrdinalsEx0),
      "STOP guard: reorder in Session map NEVER mutates set ordinals",
      JSON.stringify({ before: beforeOrder.setOrdinalsEx0, after: afterOrder.setOrdinalsEx0 })
    );

    // Move it on to the end: there the menu offers Move up and a disabled Move down, and the row menu stays live.
    for (let step = 1; step < beforeOrder.draftOrder.length - 1; step++) await moveDown();
    const boundary = page.locator(`#sessionMap [data-session-row-menu="${movingExerciseId}"]`);
    await boundary.press("Enter");
    await page.waitForSelector("#nativeContextMenu[open]", { timeout: 5000 });
    const boundaryMenu = await page.evaluate(() => ({
      up: document.querySelector('#nativeContextMenu [data-menu-value="up"]')?.disabled,
      down: document.querySelector('#nativeContextMenu [data-menu-value="down"]')?.disabled,
      announcement: document.querySelector("#toast")?.textContent || "",
    }));
    assert(boundaryMenu.up === false && boundaryMenu.down === true,
      "at the end of the list the menu offers Move up and a disabled Move down", JSON.stringify(boundaryMenu));
    await page.keyboard.press("Escape");
    await page.waitForFunction((id) => !document.querySelector("#nativeContextMenu") && document.activeElement?.dataset?.sessionRowMenu === id,
      movingExerciseId, { timeout: 5000 });
    assert(boundaryMenu.announcement.includes(String(beforeOrder.draftOrder.length)),
      "boundary reorder announces the final position", JSON.stringify(boundaryMenu));

    // The grip drags, as the editor's handle does: the library's keyboard drag (Space, arrows, Space), then a mouse.
    await page.waitForFunction(() => !!window.DndKit, undefined, { timeout: 10000 });
    const lastId = movingExerciseId;
    const keyboardBefore = await page.evaluate(() => window.__repforgeWorkoutDraft.current().revision);
    const grip = page.locator(`#sessionMap [data-session-drag="${lastId}"]`);
    await grip.focus();
    const rowTop = (await page.locator(`#sessionMap [data-session-map-ex="${lastId}"]`).boundingBox()).y;
    await page.keyboard.press("Space");
    await page.waitForSelector(`#sessionMap [data-session-map-ex="${lastId}"][data-dnd-dragging]`);
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(({ id, top }) => {
      const row = document.querySelector(`#sessionMap [data-session-map-ex="${CSS.escape(id)}"]`);
      return row && row.getBoundingClientRect().top < top;
    }, { id: lastId, top: rowTop });
    await page.keyboard.press("Space");
    await page.waitForFunction(({ id, revision, count }) => {
      const draft = window.__repforgeWorkoutDraft.current();
      return draft.revision > revision && draft.exerciseOrder.indexOf(id) === count - 2;
    }, { id: lastId, revision: keyboardBefore, count: beforeOrder.draftOrder.length }, { timeout: 5000 });
    assert(true, "a keyboard drag on the grip moves the exercise up one place");
    const mouseBefore = await page.evaluate(() => window.__repforgeWorkoutDraft.current());
    const dragId = mouseBefore.exerciseOrder.at(-1);
    const from = await page.locator(`#sessionMap [data-session-drag="${dragId}"]`).boundingBox();
    const to = await page.locator(`#sessionMap [data-session-map-ex="${mouseBefore.exerciseOrder[0]}"]`).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + (to.y + 4 - from.y - from.height / 2) * i / 12);
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await page.mouse.up();
    await page.waitForFunction(({ id, revision }) => {
      const draft = window.__repforgeWorkoutDraft.current();
      return draft.revision > revision && draft.exerciseOrder[0] === id;
    }, { id: dragId, revision: mouseBefore.revision }, { timeout: 5000 });
    assert(await page.locator("#sessionSheet.is-open").count() === 1, "dragging the grip reorders and leaves the sheet open (it does not swipe the sheet away)");

    // Close session sheet: verify Focus deck reflects the new first exercise
    await page.locator("#sessionSheetClose").click();
    await page.waitForSelector("#sessionSheet", { state: "hidden" });

    // Jump to index 0: card name must match new first exercise
    await page.evaluate(() => window.__repforgeFocus.to(0));
    await deckLanded(0);

    const focusCardName = await page.locator("#woDayTitle").textContent();
    const expectedName = await page.evaluate(() => {
      const draft = window.__repforgeWorkoutDraft.current();
      return draft.exercises[draft.exerciseOrder[0]].displayName;
    });
    assert(focusCardName.trim() === expectedName.trim(),
      "live Focus deck card matches new first exercise from session reorder",
      JSON.stringify({ focusCardName, expectedName }));

    /* ======================================================================
     * 4. Safe Leave and Resume
     * ====================================================================== */
    console.log("\nSafe Leave/Resume: flushes pending edits, verifies persistence, resumes exactly");
    // Type an uncommitted load into the active set field (its input is in the document before a second tap brings it forward)
    const loadInput = page.locator(`#workout.is-focus .exercise.is-current input[data-metric-id="${WEIGHT}"]`).first();
    await loadInput.fill("137.5");

    // Click leave workout button in header
    const leaveBtn = page.locator("#leaveWorkout");
    await leaveBtn.click();
    await page.waitForSelector("#workoutShell", { state: "hidden" });

    // Verify we navigated safely back to Today
    assert(await page.locator("#workoutShell").isHidden(), "workout shell is hidden after leave");
    assert(await page.locator("#todayDash").isVisible() && await page.locator("#todayLiveResume").isVisible(),
      "Today view is visible after leaving workout, with the live card resuming the session");

    // Verify Today's live card offers Resume
    const startCtaText = await page.locator("#todayLiveResume").textContent();
    assert(startCtaText.toLowerCase().includes("resume"),
      "Today's live card offers Resume workout", startCtaText);

    // Click resume
    await page.locator("#todayLiveResume").click();
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });

    // Verify we resumed at the exact same exercise and set with the value intact
    const resumedCardName = await page.locator("#woDayTitle").textContent();
    assert(resumedCardName.trim() === expectedName.trim(), "resumed at the exact same exercise", resumedCardName);

    const resumedLoadVal = await page.locator(`#workout.is-focus .exercise.is-current input[data-metric-id="${WEIGHT}"]`).first().inputValue();
    assert(resumedLoadVal.includes("137.5"), "uncommitted typed value was preserved across safe leave and resume", resumedLoadVal);

    /* ======================================================================
     * 5. Leave with persistence failure / recovery safety
     * ====================================================================== */
    console.log("\nSafe Leave: unpersisted draft fault protection");
    // Inject persistence failure fault
    await page.evaluate(() => {
      window.__repforgeDraftFault = "persist-failure";
    });

    const repsInput = page.locator(`#workout.is-focus .exercise.is-current input[data-metric-id="${REPS}"]`).first();
    await repsInput.fill("9");

    // Trigger leave: with in-flight failure, leave must not lose work silently
    await leaveBtn.click();
    await page.waitForFunction(() => document.activeElement?.id === "draftRecovery");

    // If fault blocked persistence, either recovery UI appears or workout stays active
    const stillActive = !await page.locator("#workoutShell").isHidden();
    const recoveryVisible = await page.locator(".draft-recovery, [data-draft-recovery], .toast").count() > 0;
    assert(stillActive || recoveryVisible, "STOP guard: leave with unpersisted failure cannot silently exit without recovery");

    assert(pageErrors.length === 0, "focus navigation journey emits no errors", pageErrors.join("\n"));
    console.log("\nAll Focus navigation assertions passed successfully!");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("\nFocus navigation proof failed:", err);
  process.exit(1);
});
