#!/usr/bin/env node
/**
 * Today with a workout in progress: one live card (owner, 2026-10-23, option A).
 *
 * Driven through the real Today screen with a real DraftV2 session, built by the
 * draft's own commands (one lift done, one partly done, one skipped, the next one
 * selected):
 *
 *   - the session's name appears once, in the card, and nothing floats above the
 *     dock: no "Session in progress" band, no session label and day heading, no
 *     floating Continue; the card leads straight into the rows, with no verdict
 *     tally, prescription heading or column heads;
 *   - the card says where the lifter is and how many sets are done, and its bar
 *     matches the share;
 *   - each row's leading mark and subtitle say how that lift stands: done, partial,
 *     skipped, current, and a lift not started keeps its "Last …" line;
 *   - Resume and a tap on the card open Focus on the current exercise;
 *   - reduced motion leaves the live dot still;
 *   - with no workout open, Today is unchanged: Start, the label and the heading.
 *
 * Run: node test/today-live-card.mjs
 * Requires a static server on REPFORGE_URL (default http://localhost:8000/).
 */
import { launchChromium } from "./browser.mjs";
import { installSeedProgram, seedProgram } from "./fixtures/seed-program.mjs";
import { STATE_KEY as KEY, STATE_WRITE_LOCK } from "./lib/storage-names.mjs";
import { holdLock, releaseLock } from "./lib/locks.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";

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
    window.closeFirstRun?.();
    const el = document.querySelector("#onboarding");
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function") window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function") window.closeTour();
  });
}

async function freshPage(browser, { reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", isMobile: true, hasTouch: true, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise((res) => { const r = indexedDB.deleteDatabase("repforge"); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await installSeedProgram(page, { key: KEY, waitFor: waitForApp });
  await page.waitForSelector("#startWorkout:not(.hidden)", { timeout: 5000 });
  return { context, page, errors };
}

/** Open the day, then shape the session with the draft's own commands: all of the first lift's working sets done,
 *  one of the second's, the third skipped and the fourth selected. Returns the exercise ids in the draft's order. */
async function shapeSession(page) {
  const day = seedProgram()[0].day;
  await page.evaluate((d) => window.__repforgeEnterWorkout({ day: d }), day);
  await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
  const order = await page.evaluate(async () => {
    const api = window.__repforgeWorkoutDraft;
    const draft = api.current();
    const ids = draft.exerciseOrder.slice();
    const working = (id) => draft.exercises[id].setOrder.filter((setId) => draft.exercises[id].sets[setId].role !== "warmup");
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
    const now = api.current();
    return { ids, working: ids.map((id) => working(id).length), done: ids.map((id) => now.exercises[id].setOrder
      .filter((setId) => now.exercises[id].sets[setId].role !== "warmup" && now.exercises[id].sets[setId].completion !== "pending").length),
      selected: now.session.selectedExerciseId, name: now.program?.dayLabel || null };
  });
  await page.evaluate(() => window.__repforgeLeaveWorkout?.());
  await page.waitForSelector("#todayDash:not(.hidden)", { timeout: 5000 });
  await page.waitForSelector("#todayLive .today-live", { timeout: 5000 });
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const animations = document.documentElement.getAnimations({ subtree: true })
      .filter((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  return order;
}

/** What Today shows: the card, the rows' marks and subtitles, and anything else that names or resumes the session. */
const reading = (page) => page.evaluate(() => {
  const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const card = document.querySelector("#todayLive .today-live");
  const name = card?.querySelector(".today-live__name")?.textContent || "";
  const dash = document.querySelector("#todayDash");
  // Every visible text node that is exactly the session name, anywhere on Today.
  const walker = document.createTreeWalker(dash, NodeFilter.SHOW_TEXT);
  let occurrences = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (name && node.textContent.trim() === name && shown(node.parentElement)) occurrences++;
  }
  const rows = [...document.querySelectorAll("#todayExList [data-context-row]")].map((row) => ({
    id: row.dataset.contextRow,
    mark: row.querySelector(".rxstat")?.className.replace("rxstat ", "") || (row.querySelector(".verdictmark") ? "verdict" : ""),
    sub: row.querySelector(".rxrow__sub")?.textContent || "",
    current: row.classList.contains("is-current"),
    weight: getComputedStyle(row.querySelector(".rxrow__name")).fontWeight,
  }));
  const fill = card?.querySelector(".today-live__fill"), bar = card?.querySelector(".today-live__bar");
  const dot = card ? getComputedStyle(card.querySelector(".today-live__dot"), "::after") : null;
  const program = document.querySelector("#todayProgram"), host = document.querySelector("#todayLive");
  return {
    card: shown(card), name, occurrences,
    tag: card?.querySelector('[data-live="elapsed"]')?.textContent || "",
    where: card?.querySelector('[data-live="where"]')?.textContent || "",
    share: fill && bar ? Math.round(100 * fill.getBoundingClientRect().width / bar.getBoundingClientRect().width) : null,
    resume: card?.querySelector("#todayLiveResume")?.textContent.trim() || "",
    underProgram: !!program && !!host && program.compareDocumentPosition(host) === Node.DOCUMENT_POSITION_FOLLOWING
      && host.getBoundingClientRect().top >= program.getBoundingClientRect().bottom - 1,
    start: shown(document.querySelector("#startWorkout")),
    startText: document.querySelector("#startWorkout span")?.textContent || "",
    label: shown(document.querySelector("#todaySessionLabel")),
    heading: shown(document.querySelector("#todaySession .today-session__name--day")),
    band: !!document.querySelector(".today-resume__band"),
    tally: shown(document.querySelector("#todaySession .today-tally")),
    rxHead: shown(document.querySelector("#todaySession .today-rx__head")),
    cols: shown(document.querySelector("#todaySession .today-rx__cols")),
    figures: [...document.querySelectorAll("#todayExList .rxrow")].map((row) => [row.querySelector(".rxrow__load")?.textContent || "", row.querySelector(".rxrow__target")?.textContent || ""]),
    dotAnimation: dot?.animationName || "", dotDisplay: dot?.display || "",
    rows,
  };
});

/** Hold the state-write lock, so every durable write waits the way it does on a slow device. */
const holdWrites = (page) => holdLock(page, STATE_WRITE_LOCK);
const releaseWrites = (page) => releaseLock(page, STATE_WRITE_LOCK);

/** Observe the lock request itself, so the next control lands during the blocked write. */
async function observeNextWrite(page) {
  await page.evaluate(() => {
    const original = navigator.locks.request.bind(navigator.locks);
    window.__writeQueued = false;
    navigator.locks.request = (...args) => {
      const work = original(...args);
      if (args[0] === "repforge:state-write") {
        window.__writeQueued = true;
        navigator.locks.request = original;
      }
      return work;
    };
  });
}


/** Hold the suggestion refresh that Resume awaits; `window.__releaseResume()` lets it through. */
async function holdSuggestions(page) {
  await page.evaluate(() => {
    const original = window.refreshSuggestions;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    window.__releaseResume = release;
    window.refreshSuggestions = (...args) => gate.then(() => original(...args));
  });
}

/** Record each enterWorkout call and whether it has settled. The entries still run as they would. */
async function trackEntries(page) {
  await page.evaluate(() => {
    window.__entries = [];
    const original = window.enterWorkout;
    window.enterWorkout = (...args) => {
      const entry = { done: false, result: undefined };
      window.__entries.push(entry);
      const work = original(...args);
      work.then((value) => { entry.done = true; entry.result = value; }, () => { entry.done = true; });
      return work;
    };
  });
}
const entriesSettled = (page) => page.waitForFunction(() => window.__entries.length > 0 && window.__entries.every((e) => e.done), undefined, { timeout: 10000 });

/** Where the screen is after entries settle: Focus open, the recovery panel, and the stored draft's day. */
const readEntryOutcome = (page) => page.evaluate(() => ({
  focus: !document.querySelector("#workoutShell")?.classList.contains("hidden") && document.body.classList.contains("is-workout"),
  focusBody: document.body.classList.contains("is-focus-wo"),
  workoutBody: document.body.classList.contains("is-workout"),
  recovery: !document.querySelector("#draftRecovery")?.classList.contains("hidden"),
  draftDay: window.__repforgeWorkoutDraft.current()?.program?.dayLabel ?? null,
  results: window.__entries?.map((e) => e.result) ?? [],
}));

const browser = await launchChromium();
try {
  phase("No workout open: Today is unchanged");
  {
    const { context, page, errors } = await freshPage(browser);
    const r = await reading(page);
    // #17 (owner, 2026-10-28): with no session running, Today goes from the day title straight to the rows. Each load
    // carries its own unit, so the rows have no column heads (2026-12-25).
    assert(!r.card && r.start && r.startText === "Start workout" && !r.label && r.heading && !r.rxHead && !r.cols && r.figures.length > 4 && r.figures.every(([, target]) => target),
      "Start, the day heading and the rows with their targets, no eyebrow, prescription head or column heads, and no live card",
      JSON.stringify({ card: r.card, start: r.start, label: r.label, heading: r.heading, head: r.rxHead, cols: r.cols }));
    assert(r.rows.length > 4 && r.rows.every((row) => row.mark !== "rxstat--done" && !row.current),
      "the rows carry their verdicts, with no session marks", JSON.stringify(r.rows));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A workout in progress: one live card");
  {
    const { context, page, errors } = await freshPage(browser);
    const s = await shapeSession(page);
    const r = await reading(page);
    const [done, partial, skipped, current, notStarted] = s.ids;
    const total = s.working.reduce((sum, n, i) => sum + (i === 2 ? 0 : n), 0);
    const doneSets = s.done.reduce((sum, n, i) => sum + (i === 2 ? 0 : n), 0);
    assert(r.card && r.underProgram, "one live card stands right under the program block", JSON.stringify({ card: r.card, underProgram: r.underProgram }));
    assert(r.occurrences === 1, "the session's name appears exactly once on Today", JSON.stringify({ name: r.name, occurrences: r.occurrences }));
    assert(!r.start && !r.label && !r.heading && !r.band,
      "no floating Continue, no session label, no repeated day heading and no in-progress band",
      JSON.stringify({ start: r.start, label: r.label, heading: r.heading, band: r.band }));
    assert(!r.tally && !r.rxHead && !r.cols && r.figures.length > 4 && r.figures.every(([, target]) => target),
      "the card leads straight into the rows: no verdict tally, heading row or column heads, and each row keeps its target",
      JSON.stringify({ tally: r.tally, head: r.rxHead, cols: r.cols, figures: r.figures }));
    assert(/^In progress · \d+ min$/.test(r.tag), "the tag reads In progress and the time so far", r.tag);
    assert(r.where === `Exercise 3 of ${s.ids.length - 1} · ${doneSets} of ${total} sets`,
      "it says where the lifter is, skipped lifts left out, and how many sets are done", JSON.stringify({ where: r.where, s }));
    assert(Math.abs(r.share - Math.round(100 * doneSets / total)) <= 2, "the bar fills to the share of sets done", JSON.stringify({ share: r.share, doneSets, total }));
    assert(r.resume === "Resume workout", "its action is Resume workout", r.resume);
    const row = (id) => r.rows.find((item) => item.id === id) || {};
    assert(row(done).mark === "rxstat--done" && row(done).sub === `${s.done[0]} of ${s.working[0]} sets`,
      "a finished lift: a filled check and its sets", JSON.stringify(row(done)));
    assert(row(partial).mark === "rxstat--partial" && row(partial).sub === `1 of ${s.working[1]} sets`,
      "a lift part done: a filled ring and its sets", JSON.stringify(row(partial)));
    assert(row(skipped).mark === "rxstat--skipped" && row(skipped).sub === "Skipped today",
      "a skipped lift: an empty ring and Skipped today", JSON.stringify(row(skipped)));
    assert(row(current).mark === "rxstat--current" && row(current).sub === "Up next" && row(current).current && +row(current).weight >= 600,
      "the current lift: an accent ring, its name in semibold, and Up next", JSON.stringify(row(current)));
    assert(row(notStarted).mark === "rxstat--todo" && /^Last |^First time/.test(row(notStarted).sub),
      "a lift not started: an empty ring, no verdict, and its Last line", JSON.stringify(row(notStarted)));
    assert(r.rows.every((item) => item.mark.startsWith("rxstat--")), "with a session open every row's mark is its progress, never a verdict",
      JSON.stringify(r.rows.map((item) => item.mark)));
    assert(r.dotAnimation === "taurifer-live-dot", "the live dot pulses", r.dotAnimation);

    phase("Resume opens Focus on the current exercise");
    await page.click("#todayLiveResume");
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    await page.waitForSelector("#workout .exercise.is-current", { timeout: 5000 });
    const opened = await page.evaluate(() => ({ selected: window.__repforgeWorkoutDraft.current().session.selectedExerciseId,
      shown: document.querySelector("#workout .exercise.is-current")?.dataset.ex || document.querySelector("#workout .exercise.is-current")?.dataset.exerciseId || null }));
    assert(opened.selected === current && (!opened.shown || opened.shown === current),
      "Resume opens the session on the current exercise", JSON.stringify({ opened, current }));

    phase("A tap on the card opens it too");
    await page.evaluate(() => window.__repforgeLeaveWorkout?.());
    await page.waitForSelector("#todayDash:not(.hidden)", { timeout: 5000 });
    await page.waitForSelector("#todayLive .today-live__name", { timeout: 5000 });
    await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const animations = document.documentElement.getAnimations({ subtree: true })
        .filter((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime));
      await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
    });
    await page.locator("#todayLive .today-live__name").click();
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    const tapped = await page.evaluate(() => window.__repforgeWorkoutDraft.current().session.selectedExerciseId);
    assert(tapped === current, "a tap anywhere on the card opens the current exercise", JSON.stringify({ tapped, current }));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("L8: a picked day stays on Today after an exercise page detour");
  {
    const { context, page, errors } = await freshPage(browser);
    await trackEntries(page);
    await page.click("#chooseAnotherDay");
    await page.waitForSelector("#dayPickSheet.is-open");
    await page.click('[data-daypick="Day 2"]');
    await page.waitForSelector(".daychange-toast");
    await page.waitForFunction(() => !document.querySelector("#dayPickSheet").classList.contains("is-open"));
    await page.locator(".today-rx__row").first().click();
    await page.waitForSelector("#exercise.active");
    await page.click("#exBack");
    await page.waitForSelector("#log.active");
    const r = await readEntryOutcome(page);
    assert(!r.focus && r.draftDay === "Day 2",
      "L8: returning from a Today row keeps Today open on the picked day", JSON.stringify(r));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("L11/J18: recovery Retry joins the workout entry and its start queue");
  for (const leave of [true, false]) {
    const { context, page, errors } = await freshPage(browser);
    await trackEntries(page);
    await page.evaluate(() => {
      const original = window.createWorkoutDraft;
      window.createWorkoutDraft = async () => {
        window.createWorkoutDraft = original;
        return { status: "storage-error" };
      };
    });
    await page.click("#startWorkout");
    await entriesSettled(page);
    await page.waitForSelector("#draftRecoveryRetry:visible");
    await page.evaluate(() => {
      const original = window.retryDraftRecovery;
      window.__retryDone = false;
      window.retryDraftRecovery = (...args) => {
        const work = original(...args);
        work.finally(() => { window.__retryDone = true; });
        return work;
      };
      renderDraftRecovery();
    });
    if (leave) {
      await page.evaluate(() => {
        const original = window.createWorkoutDraft;
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        window.__releaseRetry = release;
        window.createWorkoutDraft = (...args) => {
          window.__retryCreateHeld = true;
          return gate.then(() => original(...args));
        };
      });
      await page.click("#draftRecoveryRetry");
      await page.waitForFunction(() => window.__retryCreateHeld === true);
      await page.click('nav button[data-view="stats"]');
      await page.waitForSelector("#stats.active");
      await page.evaluate(() => window.__releaseRetry());
    } else {
      await holdWrites(page);
      await observeNextWrite(page);
      await page.click("#draftRecoveryRetry");
      await page.waitForFunction(() => window.__writeQueued === true);
      await page.click("#startWorkout");
      await releaseWrites(page);
    }
    await page.waitForFunction(() => window.__retryDone === true);
    await entriesSettled(page);
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    const r = await readEntryOutcome(page);
    const stats = await page.locator("#stats").evaluate(el => el.classList.contains("active"));
    assert(!r.recovery && (leave ? stats && !r.focus && !r.focusBody && !r.workoutBody : r.focus),
      leave ? "L11: a Retry released after a dock departure keeps Focus closed"
        : "J18: Retry and Start share the create, with no false recovery panel", JSON.stringify({ ...r, stats }));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("L5: a Today row's Swap waits for the Start already creating its draft");
  {
    const { context, page, errors } = await freshPage(browser);
    await trackEntries(page);
    await page.evaluate(() => {
      const original = window.createWorkoutDraft;
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      window.__releaseCreate = release;
      window.createWorkoutDraft = (...args) => {
        window.__createHeld = true;
        return gate.then(() => original(...args));
      };
      const rowContext = window.todayRowContext;
      window.todayRowContext = (...args) => {
        const work = rowContext(...args);
        work.finally(() => { window.__rowDone = true; });
        return work;
      };
    });
    await page.click("#startWorkout");
    await page.waitForFunction(() => window.__createHeld === true);
    await page.locator("#todayExList [data-row-menu]").first().focus();
    await page.keyboard.press("Enter");
    await page.locator('#nativeContextMenu [data-menu-value="swap"]').click();
    await page.waitForSelector("#nativeContextMenu", { state: "detached" });
    await page.evaluate(() => window.__releaseCreate());
    await page.waitForFunction(() => window.__rowDone === true);
    await entriesSettled(page);
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    const r = await readEntryOutcome(page);
    assert(r.focus && !r.recovery && r.draftDay === "Day 1",
      "L5: Swap and Start use the same ready draft without a recovery panel", JSON.stringify(r));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("T18b/T20: Undo tapped while End waits cannot recover an ended session");
  for (const kind of ["trim", "day"]) {
    const { context, page, errors } = await freshPage(browser, { reducedMotion: "reduce" });
    // This journey owns the End/Undo ordering; the toast timer has its own retained proof.
    await page.evaluate(() => {
      const schedule = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => schedule(fn, ms === 4200 || ms === 6000 ? 3600000 : ms, ...args);
    });
    if (kind === "day") {
      await page.click("#chooseAnotherDay");
      await page.waitForSelector("#dayPickSheet.is-open");
      await page.click('[data-daypick="Day 2"]');
      await page.waitForSelector(".daychange-toast");
      await page.waitForFunction(() => !document.querySelector("#dayPickSheet").classList.contains("is-open"));
    }
    await page.locator("#startWorkout:visible,#todayLiveResume:visible").first().click();
    await page.waitForSelector("#workout .exercise.is-current");
    if (kind === "trim") {
      await page.evaluate(() => {
        window.fatigueFlagged = () => exercises().filter(e => ["seed-ex-2", "seed-ex-4", "seed-ex-5"].includes(e.id));
        renderFatigue();
      });
      await page.click("#fatigue .fatigue__trim");
      await page.waitForSelector(".trim-toast");
    }
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    await page.evaluate(kind => {
      const name = kind === "trim" ? "undoFatigueTrim" : "undoDayChange";
      const original = window[name];
      window[name] = (...args) => {
        const work = original(...args);
        work.finally(() => { window.__undoDone = true; });
        return work;
      };
    }, kind);
    await page.click("#sessionSheetBtn");
    await page.click("#sessionAbandon");
    await page.waitForSelector("#sessionAbandonPrompt:not(.hidden)");
    await holdWrites(page);
    await observeNextWrite(page);
    await page.click("#sessionAbandonConfirm");
    await page.waitForFunction(() => window.__writeQueued === true);
    await page.locator(`.${kind === "trim" ? "trim" : "daychange"}-toast .review-toast__undo`).click();
    await releaseWrites(page);
    await page.evaluate(() => window.__repforgeLastAbandon);
    await page.waitForFunction(() => window.__undoDone === true);
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    const after = await page.evaluate(() => ({
      draft: window.__repforgeWorkoutDraft.current(),
      stored: localStorage.getItem("repforge_draft_v1"),
      recovery: !document.querySelector("#draftRecovery").classList.contains("hidden"),
    }));
    assert(after.draft === null && after.stored === null && !after.recovery,
      `${kind === "trim" ? "T18b" : "T20"}: End settles before Undo, with no draft or false recovery left`, JSON.stringify(after));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A dock tab chosen while Resume waits: Focus stays closed");
  {
    const { context, page, errors } = await freshPage(browser);
    await shapeSession(page);
    // Hold the suggestion refresh that Resume awaits, and release it by hand.
    await page.evaluate(() => {
      const original = window.refreshSuggestions;
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      window.__releaseResume = release;
      window.__resumeHeld = 0;
      window.__resumeRefreshed = false;
      window.refreshSuggestions = (...args) => {
        window.__resumeHeld++;
        return gate.then(() => original(...args)).then((result) => { window.__resumeRefreshed = true; return result; });
      };
    });
    await page.click("#todayLiveResume");
    await page.waitForFunction(() => window.__resumeHeld === 1, undefined, { timeout: 5000 });
    await page.click('nav button[data-view="stats"]');
    await page.waitForSelector("#stats.active", { timeout: 5000 });
    await page.evaluate(() => window.__releaseResume());
    await page.waitForFunction(() => window.__resumeRefreshed === true, undefined, { timeout: 5000 });
    const after = await page.evaluate(() => ({
      stats: document.querySelector("#stats")?.classList.contains("active") === true,
      shellOpen: !document.querySelector("#workoutShell")?.classList.contains("hidden"),
      focusBody: document.body.classList.contains("is-focus-wo"),
      workoutBody: document.body.classList.contains("is-workout"),
    }));
    assert(after.stats && !after.shellOpen && !after.focusBody && !after.workoutBody,
      "a held Resume does not reopen Focus over the tab the lifter chose", JSON.stringify(after));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("Resume tapped twice opens Focus once, on the current exercise");
  {
    const { context, page, errors } = await freshPage(browser);
    const s = await shapeSession(page);
    await page.evaluate(() => { document.querySelector("#todayLiveResume").click(); document.querySelector("#todayLiveResume").click(); });
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    await page.waitForSelector("#workout .exercise.is-current", { timeout: 5000 });
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    const twice = await page.evaluate(() => ({
      selected: window.__repforgeWorkoutDraft.current().session.selectedExerciseId,
      focus: document.body.classList.contains("is-focus-wo"),
      workoutBody: document.body.classList.contains("is-workout"),
    }));
    assert(twice.selected === s.selected && twice.focus && twice.workoutBody,
      "two taps on Resume leave Focus open on the current exercise", JSON.stringify({ twice, selected: s.selected }));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A second tap on Start joins the first: Focus opens once, with no recovery panel");
  {
    const { context, page, errors } = await freshPage(browser);
    await trackEntries(page);
    await holdWrites(page);
    await page.click("#startWorkout");
    await page.waitForFunction(() => window.__entries.length === 1, undefined, { timeout: 5000 });
    await page.click("#startWorkout");
    await page.waitForFunction(() => window.__entries.length === 2, undefined, { timeout: 5000 });
    await releaseWrites(page);
    await entriesSettled(page);
    const r = await readEntryOutcome(page);
    assert(r.focus && !r.recovery && r.draftDay === seedProgram()[0].day,
      "two taps on Start leave Focus open on the day, with no recovery panel", JSON.stringify(r));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("Start after a dock cancel waits for the write still in flight: Focus opens, no recovery panel");
  {
    const { context, page, errors } = await freshPage(browser);
    await trackEntries(page);
    await holdWrites(page);
    await page.click("#startWorkout");
    await page.waitForFunction(() => window.__entries.length === 1, undefined, { timeout: 5000 });
    await page.click('nav button[data-view="stats"]');
    await page.waitForSelector("#stats.active", { timeout: 5000 });
    await page.click('nav button[data-view="log"]');
    await page.waitForSelector("#startWorkout:not(.hidden)", { timeout: 5000 });
    await page.click("#startWorkout");
    await page.waitForFunction(() => window.__entries.length === 2, undefined, { timeout: 5000 });
    await releaseWrites(page);
    await entriesSettled(page);
    const r = await readEntryOutcome(page);
    assert(r.focus && !r.recovery && r.draftDay === seedProgram()[0].day,
      "Start after a dock cancel opens Focus, with no recovery panel", JSON.stringify(r));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("Up next tapped during a held Start takes over: Focus opens on that day");
  {
    const { context, page, errors } = await freshPage(browser);
    const days = [...new Set(seedProgram().map((row) => row.day))];
    await trackEntries(page);
    await holdWrites(page);
    await page.click("#startWorkout");
    await page.waitForFunction(() => window.__entries.length === 1, undefined, { timeout: 5000 });
    await page.waitForSelector("#upNextBtn", { timeout: 5000 });
    await page.click("#upNextBtn");
    await page.waitForFunction(() => window.__entries.length === 2, undefined, { timeout: 5000 });
    await releaseWrites(page);
    await entriesSettled(page);
    const r = await readEntryOutcome(page);
    assert(r.focus && !r.recovery && r.draftDay === days[1],
      "Up next opens Focus on the next day, and the Start it replaced does not", JSON.stringify({ r, days }));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("Cancelling Up next while Start waits leaves the chosen tab and draft alone");
  for (const logged of [false, true]) {
    const { context, page, errors } = await freshPage(browser);
    if (logged) await shapeSession(page);
    const before = await page.evaluate(() => localStorage.getItem("repforge_draft_v1"));
    await trackEntries(page);
    await page.evaluate(() => {
      const original = window.createWorkoutDraft;
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      window.__releaseStart = release;
      window.__startHeld = false;
      window.createWorkoutDraft = (...args) => {
        window.__startHeld = true;
        return gate.then(() => original(...args));
      };
    });
    await page.click(logged ? "#todayLiveResume" : "#startWorkout");
    await page.waitForFunction(() => window.__startHeld, undefined, { timeout: 5000 });
    await page.click("#upNextBtn");
    await page.waitForFunction(() => window.__entries.length === 2, undefined, { timeout: 5000 });
    await page.click('nav button[data-view="stats"]');
    await page.waitForSelector("#stats.active", { timeout: 5000 });
    await page.evaluate(() => window.__releaseStart());
    await page.waitForFunction(() => window.__entries.every((e) => e.done)
      || document.querySelector("#draftDiscardSheet")?.hidden === false, undefined, { timeout: 10000 });
    const after = await page.evaluate(() => ({
      stats: document.querySelector("#stats").classList.contains("active"),
      question: document.querySelector("#draftDiscardSheet")?.hidden === false,
      stored: localStorage.getItem("repforge_draft_v1"),
    }));
    const r = await readEntryOutcome(page);
    assert(after.stats && !after.question && !r.focus && r.draftDay === seedProgram()[0].day
      && (!logged || after.stored === before),
      logged ? "cancelled Up next never asks to discard the logged session over Progress"
        : "cancelled Up next never silently changes the pristine session's day",
      JSON.stringify({ ...r, stats: after.stats, question: after.question, unchanged: after.stored === before }));
    if (after.question) await page.click("#draftDiscardKeep");
    await entriesSettled(page);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A plain Start joins Up next while the pristine draft's removal waits for a write");
  {
    const { context, page, errors } = await freshPage(browser);
    await page.click("#startWorkout");
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    await page.click("#leaveWorkout");
    await page.waitForSelector("#todayDash:not(.hidden)", { timeout: 5000 });
    await trackEntries(page);
    await holdWrites(page);
    // Observe the real lock request so Start lands while Up next's clear is blocked.
    await page.evaluate(() => {
      const original = navigator.locks.request.bind(navigator.locks);
      window.__dayWriteQueued = false;
      navigator.locks.request = (...args) => {
        const result = original(...args);
        if (args[0] === "repforge:state-write") {
          window.__dayWriteQueued = true;
          navigator.locks.request = original;
        }
        return result;
      };
    });
    await page.click("#upNextBtn");
    await page.waitForFunction(() => window.__dayWriteQueued && window.__entries.length === 1,
      undefined, { timeout: 5000 });
    await page.click("#startWorkout");
    await page.waitForFunction(() => window.__entries.length === 2, undefined, { timeout: 5000 });
    await releaseWrites(page);
    await entriesSettled(page);
    const r = await readEntryOutcome(page);
    const days = [...new Set(seedProgram().map((row) => row.day))];
    assert(r.focus && !r.recovery && r.draftDay === days[1] && r.results.every(Boolean),
      "Start joins the held Up next: Focus opens on Day 2 with no false recovery panel", JSON.stringify(r));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A Settings commit that renders during a held Resume leaves Focus open");
  {
    const { context, page, errors } = await freshPage(browser);
    await shapeSession(page);
    await trackEntries(page);
    await page.evaluate(() => {
      window.__renders = 0;
      const original = window.render;
      window.render = (...args) => { window.__renders++; return original(...args); };
    });
    await page.click("#openSettings");
    await page.waitForSelector("#settings.active", { timeout: 5000 });
    await holdWrites(page);
    await page.evaluate(() => document.querySelector("#maxSetToggle").click());
    await page.click("#settingsBack");
    await page.waitForSelector("#todayLiveResume", { timeout: 5000 });
    await holdSuggestions(page);
    await page.click("#todayLiveResume");
    await page.waitForFunction(() => window.__entries.length === 1, undefined, { timeout: 5000 });
    const rendersBefore = await page.evaluate(() => window.__renders);
    await releaseWrites(page);
    await page.waitForFunction((before) => window.__renders > before, rendersBefore, { timeout: 5000 });
    await page.evaluate(() => window.__releaseResume());
    await entriesSettled(page);
    const r = await readEntryOutcome(page);
    assert(r.focus && !r.recovery, "the Settings render does not cancel the Resume: Focus opens",
      JSON.stringify(r));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A Today row tapped during a held Resume leaves Focus closed, on the exercise page");
  {
    const { context, page, errors } = await freshPage(browser);
    await shapeSession(page);
    await trackEntries(page);
    await holdSuggestions(page);
    await page.click("#todayLiveResume");
    await page.waitForFunction(() => window.__entries.length === 1, undefined, { timeout: 5000 });
    await page.click("#todayExList [data-exopen]");
    await page.waitForSelector("#exercise.active", { timeout: 5000 });
    await page.evaluate(() => window.__releaseResume());
    await entriesSettled(page);
    const onExercise = await page.evaluate(() => ({
      exercise: document.body.classList.contains("is-exercise"),
      focusBody: document.body.classList.contains("is-workout") || document.body.classList.contains("is-focus-wo"),
      shellOpen: !document.querySelector("#workoutShell")?.classList.contains("hidden"),
    }));
    assert(onExercise.exercise && !onExercise.focusBody && !onExercise.shellOpen,
      "the exercise page stays on top: no Focus state beneath it", JSON.stringify(onExercise));
    await page.click("#exBack");
    await page.waitForSelector("#todayDash:not(.hidden)", { timeout: 5000 });
    const back = await page.evaluate(() => ({
      today: document.querySelector("#todayDash")?.classList.contains("hidden") === false,
      focusBody: document.body.classList.contains("is-workout") || document.body.classList.contains("is-focus-wo"),
    }));
    assert(back.today && !back.focusBody, "Back from the exercise page lands on Today, not Focus", JSON.stringify(back));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A Start whose draft could not be created does not poison the next tap");
  {
    const { context, page, errors } = await freshPage(browser);
    await trackEntries(page);
    // The first draft create fails once, then the write path is healthy again.
    await page.evaluate(() => {
      const original = window.createWorkoutDraft;
      window.createWorkoutDraft = async (...args) => {
        window.createWorkoutDraft = original;
        return { status: "create-error" };
      };
    });
    await page.click("#startWorkout");
    await page.waitForFunction(() => window.__entries.length === 1, undefined, { timeout: 5000 });
    await entriesSettled(page);
    const failed = await readEntryOutcome(page);
    assert(!failed.focus && failed.results[0] === false, "the first Start reports that it could not open", JSON.stringify(failed));
    await page.evaluate(() => window.__repforgeEnterWorkout({}));
    const retried = await readEntryOutcome(page);
    assert(retried.focus && !retried.recovery && retried.draftDay === seedProgram()[0].day,
      "the next plain entry opens Focus instead of joining the failed one", JSON.stringify(retried));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("Reduced motion: the dot is still");
  {
    const { context, page, errors } = await freshPage(browser, { reducedMotion: "reduce" });
    await shapeSession(page);
    const r = await reading(page);
    assert(r.card && r.dotAnimation === "none", "the live dot does not pulse", JSON.stringify({ card: r.card, dot: r.dotAnimation, display: r.dotDisplay }));
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(`\nToday live card: ${results.passed} passed, ${results.failed} failed`);
process.exit(results.failed ? 1 : 0);
