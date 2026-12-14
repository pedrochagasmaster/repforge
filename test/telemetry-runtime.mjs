#!/usr/bin/env node
import { openProgressPage, selectEntryRoute } from "./browser.mjs";
/**
 * What the running app actually emits.
 *
 * tools/check-production-syntax.mjs guards the closed telemetry producer
 * boundary and declared event names. It cannot tell whether an event fires
 * when a screen merely appears, whether a whole cohort is silently dropped,
 * or whether one user action produces two events. This drives the real app in
 * a real browser and reads the events that reach the boundary's adapter.
 *
 * Every assertion here is about behavior:
 *   - opening the app is not choosing a program route;
 *   - onboarding the user did not ask for stays silent until they answer;
 *   - Generate reports the program it actually built;
 *   - a setup flow reports its once_per_setup_flow events once, including
 *     across Start over;
 *   - nothing carries a workout value, an identifier, or free text.
 *
 * Run: node test/telemetry-runtime.mjs
 * Requires a static server on REPFORGE_URL (default http://localhost:8000/).
 */
import { launchChromium, waitForAppBoot, answerRecommend, openShelfField } from "./browser.mjs";
import { editorSettled, openExerciseSheet, openInstalledEditor } from "./fixtures/installed-editor.mjs";
import { EVENT_DUPLICATE_POLICIES, FORBIDDEN_PROPERTY_NAMES } from "./fixtures/telemetry.mjs";
import { exerciseAction, finishEarly, openLoggedSets, selectExercise } from "./fixtures/focus-workout.mjs";
import { seedProgram, seedProgramMeta } from "./fixtures/seed-program.mjs";
import { STATE_KEY as KEY } from "./lib/storage-names.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const PREFERENCE_KEY = "repforge_telemetry_enabled_v1";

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

/** Boot the boundary with a recording adapter the moment telemetry.js
 *  installs it, so app.js emits into this test instead of into nothing. */
const RECORDER = () => {
  window.__captured = [];
  let installed;
  Object.defineProperty(window, "RepForgeTelemetry", {
    configurable: true,
    get: () => installed,
    set(next) {
      installed = next;
      try {
        next.boot({
          adapter: {
            capture: (name, properties) => window.__captured.push([name, { ...properties }]),
            setEnabled() {},
          },
          appVersion: "test",
          crypto: window.crypto,
          location: window.location,
          now: () => new Date(),
          releaseChannel: "preview",
          storage: window.localStorage,
        });
      } catch (error) {
        window.__telemetryBootError = String(error);
      }
    },
  });
};

async function openApp(browser, { seed, telemetryEnabled, at } = {}) {
  const context = await browser.newContext();
  await context.addInitScript(RECORDER);
  if (seed) {
    await context.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [KEY, JSON.stringify(seed)],
    );
  }
  if (telemetryEnabled !== undefined) {
    await context.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [PREFERENCE_KEY, String(telemetryEnabled)],
    );
  }
  const page = await context.newPage();
  if (at) await page.clock.setFixedTime(new Date(at));
  await page.goto(BASE);
  await waitForAppBoot(page, { base: BASE });
  return { context, page };
}

const captured = (page) => page.evaluate(() => window.__captured.map(([n, p]) => [n, p]));
const namesOf = (events) => events.map(([name]) => name);
const countOf = (events, name) => events.filter(([n]) => n === name).length;
const propsOf = (events, name) => events.find(([n]) => n === name)?.[1] || null;

const WEIGHT = "2555c6f170d8805cafa6d16d3fdddbaa";
const REPS = "2555c6f170d88072bbf6d9ad3f16ea86";

/** The 18-slot seed program (a Build definition: manual, no suggested loads),
 *  already onboarded, so the log screen has sets to save. */
function loggableProgram(metaOverrides = {}) {
  return {
    settings: {
      jumpPct: 2.5, minJump: 2.5, rirHigh: 2, hardRir: 4, restSec: 0, lastExport: "",
      unit: "kg", lang: "en", rirMode: "numeric", voiceInputEnabled: false,
      notify: { enabled: false, timer: true, session: true, unfinished: true, missed: true },
    },
    programMeta: seedProgramMeta(metaOverrides),
    program: seedProgram(),
    log: [],
    programHistory: [],
  };
}
const SEED_A = "seed-ex-1";
const SEED_B = "seed-ex-2";

const dayIso = (daysAgo) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Enter a day's workout through the app's own entry and read Focus in the same turn.
 *  enterWorkout shows the shell before its promise settles, so the promise is the event
 *  to wait on: polling the DOM afterwards only adds a window that a loaded runner can
 *  starve (main 40919454322 timed out there with the workout already entered). */
async function enterWorkout(page, day) {
  const outcome = await page.evaluate(async (label) => {
    window.closeFirstRun?.();
    const entered = await window.__repforgeEnterWorkout(label ? { day: label } : {});
    const shell = document.querySelector("#workoutShell");
    return {
      entered,
      shown: !!shell && !shell.classList.contains("hidden") && shell.getClientRects().length > 0,
      route: { body: document.body.className, views: [...document.querySelectorAll(".view.active")].map((view) => view.id),
        draft: !!window.__repforgeWorkoutDraft?.current() },
    };
  }, day);
  if (outcome.entered === false) throw new Error(`could not enter workout ${day || ""}`);
  if (!outcome.shown) throw new Error(`entered ${day || "the workout"} but Focus is not shown: ${JSON.stringify(outcome.route)}`);
}

const draftSet = (page, exerciseId, ordinal) => page.evaluate(([id, n]) => {
  const exercise = window.__repforgeWorkoutDraft.current()?.exercises?.[id];
  return Object.values(exercise?.sets || {}).find((row) => row.ordinal === n) || null;
}, [exerciseId, ordinal]);

/** The load the app recommends for a pending set: the adaptive engine's value
 *  prefilled into the untouched weight metric. */
async function suggestedLoad(page, exerciseId, ordinal) {
  await page.evaluate(() => window.__repforgeWorkoutDraft?.flush?.());
  const set = await draftSet(page, exerciseId, ordinal);
  if (!set || set.touched?.metrics?.[WEIGHT]) return null;
  const value = set.edited?.metrics?.[WEIGHT];
  return value == null || value === "" ? null : Number(value);
}

const setIsDone = (page, exerciseId, ordinal, done = true) => page.waitForFunction(([id, n, want]) => {
  const exercise = window.__repforgeWorkoutDraft.current()?.exercises?.[id];
  const row = Object.values(exercise?.sets || {}).find((item) => item.ordinal === n);
  return !!row && (row.completion !== "pending") === want;
}, [exerciseId, ordinal, done], { timeout: 5000 });

/** Type into the Focus shelf the way a lifter does. */
async function fillShelf(page, metricId, value) {
  const input = page.locator(`#workout .exercise.is-current .focus-shelf input[data-metric-id="${metricId}"]`);
  await input.waitFor({ state: "attached", timeout: 5000 });
  if (await input.getAttribute("aria-hidden") === "true")
    await openShelfField(page, `#workout .exercise.is-current .focus-shelf [data-shelf-field="metric_${metricId}"]`);
  await input.fill(String(value));
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
}
async function fillRir(page, exerciseId, ordinal, value) {
  const input = page.locator(`#workout .exercise.is-current .focus-shelf input[data-k="${exerciseId}_${ordinal}_rir"]`);
  if (await input.getAttribute("aria-hidden") === "true")
    await page.locator('#workout .exercise.is-current .focus-shelf [data-shelf-field="rir"]').click();
  await input.fill(String(value));
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
}

/** Type a load, reps and RIR and save the set. */
async function saveSetByHand(page, exerciseId, ordinal, load, { reps = 8, rir = 1 } = {}) {
  await selectExercise(page, exerciseId);
  await fillShelf(page, WEIGHT, load);
  await fillShelf(page, REPS, reps);
  await fillRir(page, exerciseId, ordinal, rir);
  await page.locator(`#workout .exercise.is-current [data-save="${exerciseId}_${ordinal}"]`).click();
  await setIsDone(page, exerciseId, ordinal);
  await page.evaluate(() => window.__repforgeWorkoutDraft?.flush?.());
}

/*
 * A generated program with one logged session behind it, so its weighted
 * movements carry adaptive recommendations. Built once through the production
 * workout and reused as the seed of every trust phase.
 */
const TRUST_SESSION_1 = "2026-03-02T09:00:00.000Z";
const TRUST_SESSION_2 = "2026-03-04T09:00:00.000Z";
let trustFixture = null;
async function trustProgram(browser) {
  if (trustFixture) return structuredClone(trustFixture);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(TRUST_SESSION_1));
  await page.goto(BASE);
  await waitForAppBoot(page, { base: BASE });
  const target = await page.evaluate(async ([weight, reps]) => {
    const catalog = window.RepForgeExerciseCatalog.snapshot();
    const request = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
      desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek: 4, sessionMinutes: 60,
      environment: { kind: "commercial_gym" },
    }, catalog).value;
    const definition = window.RepForgeProgramCompiler.generateProgram(request, catalog).value;
    const weighted = (slot) => JSON.stringify(slot.metricIds) === JSON.stringify([weight, reps]) &&
      slot.prescriptionsByCycle[0].sets.length >= 3;
    const day = definition.days.find((item) => item.kind === "training" &&
      item.slots.length >= 2 && weighted(item.slots[0]) && weighted(item.slots[1]));
    const baseProposal = window.__repforgeWorkoutDraft.state();
    baseProposal.settings.rirMode = "numeric";
    await window.__repforgeFinalizeProgramSetup({
      baseProposal,
      programDefinition: definition, name: "Telemetry trust", answers: {}, destination: "log", origin: "first-run",
      draftConfirmed: true, telemetryRoute: "recommend", entrySource: { route: "recommend", fingerprint: "telemetry" },
    });
    await window.__repforgeStorage.flush();
    return day ? { day: day.name, a: day.slots[0].id, b: day.slots[1].id } : null;
  }, [WEIGHT, REPS]);
  if (!target) throw new Error("the generated program has no day with two weighted three-set slots");
  await enterWorkout(page, target.day);
  for (const [slot, load, reps] of [[target.a, 100, 8], [target.b, 80, 10]]) {
    for (const ordinal of [1, 2, 3]) await saveSetByHand(page, slot, ordinal, load, { reps, rir: 2 });
  }
  await finishEarly(page);
  await page.evaluate(() => window.__repforgeStorage?.flush?.());
  const state = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), KEY);
  await context.close();
  trustFixture = { state, target };
  return structuredClone(trustFixture);
}

/** Open the second session of the trust program on its day. */
async function openTrustWorkout(browser, options = {}) {
  const { state, target } = await trustProgram(browser);
  const opened = await openApp(browser, { seed: state, at: TRUST_SESSION_2, ...options });
  await enterWorkout(opened.page, target.day);
  return { ...opened, target };
}

const ENVELOPE = ["telemetry_schema_version", "app_version", "release_channel"];
/** The event-specific properties of every capture of `name`, envelope removed. */
const eventsNamed = async (page, name) => (await captured(page))
  .filter(([n]) => n === name)
  .map(([, p]) => Object.fromEntries(Object.entries(p).filter(([key]) => !ENVELOPE.includes(key))));

const entryStep = (page) => page.evaluate(() => window.__repforgeEntryState?.()?.step);

/** Drive Generate from the entry hub through to its reviewable result. */
async function driveOnboarding(page, { experience = "6_to_24m", days = 4 } = {}) {
  await answerRecommend(page, {
    lifting: experience, days, minutes: 60, environment: "commercial_gym", goal: "muscle_growth", skipBasics: true,
  });
  await page.waitForSelector("#entryActivate", { timeout: 15000 });
  return true;
}

const browser = await launchChromium();

try {
  phase("Delayed SDK attachment preserves eligible startup events, and opt-out clears them");
  for (const optOut of [false, true]) {
    const context = await browser.newContext();
    // Startup events wait only while an SDK load is in flight: declare one, as
    // posthog-init does before it appends the SDK script.
    await context.addInitScript(() => {
      let installed;
      Object.defineProperty(window, "RepForgeTelemetry", {
        configurable: true,
        get: () => installed,
        set(next) { installed = next; try { next.boot({ sdkPending: true }); } catch {} },
      });
    });
    const page = await context.newPage();
    await page.goto(BASE);
    await waitForAppBoot(page, { base: BASE });
    const events = await page.evaluate((optOut) => {
      const telemetry = window.RepForgeTelemetry, sent = [];
      if (optOut) { telemetry.setEnabled(false); telemetry.setEnabled(true); }
      telemetry.boot({ adapter: { capture: (name, properties, options) => sent.push([name, properties, options]), setEnabled() {} } });
      telemetry.boot({});
      return sent;
    }, optOut);
    assert(countOf(events, "app_boot") === (optOut ? 0 : 1),
      optOut ? "opting out erases queued boot events permanently" : "attaching after app boot delivers exactly one app_boot");
    if (!optOut) {
      assert(propsOf(events, "app_boot").first_run === true, "queued boot retains first-run classification");
      assert(events.find(([name]) => name === "app_boot")?.[2]?.timestamp != null, "queued boot retains occurrence time as transport metadata");
    }
    await context.close();
  }
  phase("Opening the app is not choosing a program route");
  {
    const { context, page } = await openApp(browser);
    const events = await captured(page);
    assert(
      (await page.evaluate(() => window.__telemetryBootError)) === undefined,
      "the boundary booted",
      await page.evaluate(() => window.__telemetryBootError),
    );
    assert(countOf(events, "app_boot") === 1, "app_boot fires exactly once", `saw ${countOf(events, "app_boot")}`);
    const boot = propsOf(events, "app_boot");
    assert(boot?.first_run === true, "app_boot reports a first run", JSON.stringify(boot));
    assert(["en", "pt"].includes(boot?.language), "app_boot reports a known language", JSON.stringify(boot));
    assert(
      ["ios", "android", "desktop", "other"].includes(boot?.platform_class),
      "app_boot reports a platform class",
      JSON.stringify(boot),
    );
    assert(
      countOf(events, "program_path_selected") === 0 && countOf(events, "generator_started") === 0,
      "the first-run gate appearing selects no route",
      namesOf(events).join(","),
    );
    await context.close();
  }

  phase("Onboarding nobody asked for stays silent until a route is chosen");
  {
    const { context, page } = await openApp(browser);
    // Stand the gate down and let onboarding open the way maybeShowOnboarding
    // opens it: by itself, with nothing chosen.
    await page.evaluate(() => {
      window.closeFirstRun();
      window.startOnboarding("first-run", { userInitiated: false });
    });
    let events = await captured(page);
    assert(
      countOf(events, "program_path_selected") === 0 && countOf(events, "generator_started") === 0 &&
        !namesOf(events).some((name) => name.startsWith("onboarding_")),
      "an automatic open reports nothing",
      namesOf(events).join(","),
    );
    await selectEntryRoute(page, "recommend");
    events = await captured(page);
    assert(countOf(events, "program_path_selected") === 1, "choosing a route selects it once");
    assert(countOf(events, "generator_started") === 1, "recommend starts the generator once");
    assert(propsOf(events, "program_path_selected")?.route === "recommend", "the route is recommend");
    assert(countOf(events, "onboarding_started") === 0, "an automatic open is never reported as started");
    assert(countOf(events, "onboarding_step_completed") === 1 && countOf(events, "onboarding_step_viewed") === 1,
      "once the lifter picks a route the funnel follows them", namesOf(events).join(","));
    // Generate opens on its goal question; the tap answers it and moves on to "background".
    await page.waitForFunction(() => window.__repforgeEntryState?.()?.step === "desired_result");
    await page.click('[data-entry-pick="desiredResult"][data-entry-val="strength"]');
    await page.waitForFunction(() => window.__repforgeEntryState?.()?.step === "background");
    await page.click('[data-entry-pick="structuredExperience"][data-entry-val="6_to_24m"]');
    events = await captured(page);
    assert(
      countOf(events, "program_path_selected") === 1 && countOf(events, "generator_started") === 1,
      "changing an answer does not restart the flow",
      `${countOf(events, "program_path_selected")}/${countOf(events, "generator_started")}`,
    );
    await context.close();
  }

  phase("The landing reports how it was shown and what the lifter chose on it");
  {
    const { context, page } = await openApp(browser);
    const events = await captured(page);
    const landing = propsOf(events, "landing_viewed");
    assert(countOf(events, "landing_viewed") === 1 && landing?.landing === "generic" && landing?.visit === "first",
      "a first visit shows the generic landing once", JSON.stringify(landing));
    assert(propsOf(events, "app_boot")?.display_mode === "browser", "a browser tab boots in browser mode",
      JSON.stringify(propsOf(events, "app_boot")));
    await page.click("#firstRunCreate");
    assert(JSON.stringify(await eventsNamed(page, "landing_action")) === JSON.stringify([{ action: "create" }]),
      "Create program reports the create action once", JSON.stringify(await eventsNamed(page, "landing_action")));
    await context.close();
  }

  phase("The landing proof reports a chapter only when the lifter taps it");
  for (const telemetryEnabled of [undefined, false]) {
    const { context, page } = await openApp(browser, telemetryEnabled === false ? { telemetryEnabled } : {});
    const before = (await captured(page)).length;
    // On screen the phone plays on by itself, crossing chapters: that is not a choice and reports nothing.
    await page.evaluate(() => { const root = document.querySelector("#firstRun");
      root.scrollTop += document.querySelector(".firstrun-proof__device").getBoundingClientRect().top - 16; });
    await page.waitForFunction(() => (window.__repforgeLandingProof?.().chapter ?? 0) >= 1, undefined, { timeout: 8000 });
    if (telemetryEnabled === undefined) {
      assert(JSON.stringify(await eventsNamed(page, "landing_action")) === "[]", "autoplay crossing a chapter reports nothing",
        JSON.stringify(await eventsNamed(page, "landing_action")));
      await page.click('[data-chapter="4"]');
      assert(JSON.stringify(await eventsNamed(page, "landing_action")) === JSON.stringify([{ action: "proof_chapter", chapter: 5 }]),
        "tapping the fifth chapter reports proof_chapter with chapter 5, once", JSON.stringify(await eventsNamed(page, "landing_action")));
    } else {
      await page.click('[data-chapter="4"]');
      assert((await captured(page)).length === before && before === 0, "opted out, a chapter tap reaches no adapter event",
        JSON.stringify(await captured(page)));
    }
    await context.close();
  }

  phase("An install offer reports the prompt and the browser's answer, and the install itself");
  {
    const { context, page } = await openApp(browser);
    await page.evaluate(() => {
      const offer = new Event("beforeinstallprompt", { cancelable: true });
      offer.prompt = () => {};
      offer.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
      window.dispatchEvent(offer);
    });
    await page.evaluate(() => document.getElementById("installBtn").click());
    await page.waitForFunction(() => window.__captured.filter(([n]) => n === "install_prompt_outcome").length === 2);
    const outcomes = await eventsNamed(page, "install_prompt_outcome");
    assert(JSON.stringify(outcomes) === JSON.stringify([
      { surface: "header", mode: "native", outcome: "prompted" },
      { surface: "header", mode: "native", outcome: "accepted" },
    ]), "the header offer reports the prompt, then the acceptance", JSON.stringify(outcomes));
    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    assert(countOf(await captured(page), "app_installed") === 1, "the browser's install report is recorded once");
    await context.close();
  }

  phase("Landing Create opens the Generate questionnaire");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    const events = await captured(page);
    assert(countOf(events, "program_path_selected") === 1, "Create selects Generate once");
    assert(countOf(events, "generator_started") === 1, "entering Generate records its existing start event once");
    assert(await page.locator("#entryOtherWays").count(), "the first Generate question is visible");
    await context.close();
  }

  phase("A first-time lifter's Generate reports the program it actually built");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    const drove = await driveOnboarding(page, { experience: "first", days: 3 });
    assert(drove, "the Generate flow reaches its result step");
    let events = await captured(page);
    assert(
      countOf(events, "generator_completed") === 1,
      "generator completion reports when the reviewable result is produced",
      `saw ${countOf(events, "generator_completed")} before activation: ${namesOf(events).join(",")}`,
    );
    assert(countOf(events, "program_activated") === 0,
      "reviewing a generated result does not imply activation", namesOf(events).join(","));
    await page.click("#entryActivate");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "program_activated"), undefined, {
      timeout: 10000,
    });
    events = await captured(page);
    const completed = propsOf(events, "generator_completed");
    assert(
      countOf(events, "generator_completed") === 1,
      "foundation recommend is not dropped from the funnel",
      `saw ${countOf(events, "generator_completed")}: ${namesOf(events).join(",")}`,
    );
    assert(completed?.goal === "muscle_growth", "it reports the muscle-growth goal it was generated for", JSON.stringify(completed));
    assert(completed?.family === "generated", "it reports the generated program family", JSON.stringify(completed));
    const activeDays = await page.evaluate(() => window.__repforgeWorkoutDraft.state().programMeta.programDefinition
      .days.filter((day) => day.kind === "training").length);
    assert(completed?.frequency === "3" && activeDays === 3,
      "it reports the frequency of the program it activated", JSON.stringify({ completed, activeDays }));
    assert(countOf(events, "program_activated") === 1, "activation reports once");
    assert(propsOf(events, "program_activated")?.route === "recommend", "activation reports the recommend route");
    assert(
      countOf(events, "program_path_selected") === 1 && countOf(events, "generator_started") === 1,
      "the whole flow reports its once_per_setup_flow events once",
      namesOf(events).join(","),
    );
    await context.close();
  }

  phase("Start over continues the same setup attempt");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    const reached = await driveOnboarding(page);
    assert(reached, "the flow reaches the step that offers Start over");
    await page.click("#entryRestart");
    await page.click("#entryRestartConfirm");
    await selectEntryRoute(page, "recommend");
    const events = await captured(page);
    assert(
      countOf(events, "program_path_selected") === 1 && countOf(events, "generator_started") === 1,
      "Start over does not open a second flow",
      `${countOf(events, "program_path_selected")}/${countOf(events, "generator_started")}`,
    );
    await context.close();
  }

  phase("The entry funnel reports each screen once, by route and step id");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    await driveOnboarding(page);
    await page.waitForFunction(() => window.__captured.some(([n, p]) => n === "onboarding_step_viewed" && p.step === "result"));
    let funnel = (await captured(page)).filter(([n]) => n.startsWith("onboarding_") || n === "generation_settled")
      .map(([n, p]) => [n, Object.fromEntries(Object.entries(p).filter(([key]) => !ENVELOPE.includes(key)))]);
    const started = funnel.filter(([n]) => n === "onboarding_started");
    assert(started.length === 1 && started[0][1].origin === "first_run" && started[0][1].resumed === false,
      "Create program opens one fresh first-run entry", JSON.stringify(started));
    const viewed = funnel.filter(([n]) => n === "onboarding_step_viewed").map(([, p]) => `${p.route}/${p.step}`);
    const order = await page.evaluate(() => window.RepForgeProgramEntry.ROUTE_STEPS.recommend);
    // The walk taps Build my program on the weight screen: the Basics screens after it are
    // never shown, so they never report (owner, 2026-11-28). Every shown screen reports once.
    const skipped = ["sex", "birth_date", "height", "cardio_experience"];
    const expected = ["none/entry", ...order.filter((step) => !skipped.includes(step)).map((step) => `recommend/${step}`)];
    assert(JSON.stringify(viewed) === JSON.stringify(expected),
      "each screen is viewed once, in the route's order, keyed by step id", JSON.stringify({ viewed, expected }));
    const completed = funnel.filter(([n]) => n === "onboarding_step_completed").map(([, p]) => p);
    assert(JSON.stringify(completed.map((p) => `${p.route}/${p.step}`)) === JSON.stringify(viewed.slice(0, -1)),
      "every screen left forward completes once; entering the route completes the hub", JSON.stringify(completed));
    assert(completed.every((p) => ["under_10s", "10_30s", "30_60s", "1_3m", "3_10m", "over_10m"].includes(p.time_on_step)),
      "time on step is a bucket", JSON.stringify(completed));
    const at = (step) => completed.find((p) => p.step === step) || {};
    assert(at("desired_result").goal === "muscle_growth" && at("background").experience === "6_to_24m" &&
      at("days_per_week").days_per_week === "4" && at("session_length").session_length === "60" &&
      at("environment").gym_preset === "commercial_gym",
    "each completed step carries the closed answers it asked", JSON.stringify(completed));
    // The split step sends the weekly structure the lifter kept or chose, as one of the closed split ids.
    assert(/^[a-z_]+$/.test(at("split").split || "") && at("split").split !== "auto",
      "the split step completes with its closed split id", JSON.stringify(at("split")));
    assert(at("abilities").goal === undefined && Object.keys(at("abilities")).sort().join() === "route,step,time_on_step",
      "a step that asked no closed answer carries none", JSON.stringify(at("abilities")));
    assert(!funnel.some(([n]) => n === "onboarding_step_back"), "walking forward reports no back step");
    const settled = funnel.filter(([n]) => n === "generation_settled").map(([, p]) => p);
    assert(settled.length === 1 && settled[0].route === "recommend" && settled[0].outcome === "success" &&
      ["under_1s", "1_3s", "3_10s", "over_10s"].includes(settled[0].duration),
      "the generation the lifter asked for settles once, with a bucketed duration", JSON.stringify(settled));

    await page.click("#onbBack");
    await page.waitForFunction(() => window.__repforgeEntryState?.()?.step !== "result");
    const back = await eventsNamed(page, "onboarding_step_back");
    const previous = await entryStep(page);
    const lastView = (await eventsNamed(page, "onboarding_step_viewed")).at(-1);
    assert(back.length === 1 && back[0].route === "recommend" && back[0].step === "result",
      "Back reports the screen it left", JSON.stringify(back));
    assert(lastView?.step === previous && lastView?.route === "recommend", "and views the screen it returned to",
      JSON.stringify({ lastView, previous }));
    await context.close();
  }

  phase("B's editor reports what the lifter did, and activation how far they moved from the recommendation");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    await driveOnboarding(page);
    await page.waitForSelector("#entryReview [data-review-slot]", { timeout: 15000 });
    const idle = () => page.waitForFunction(() => !document.querySelector("#entryReview[aria-busy]"));
    const firstSlot = page.locator("#entryReview [data-review-slot]").first();
    const addSet = async () => {
      await firstSlot.click();
      await page.waitForSelector("#reviewSheet.is-open [data-review-sets]", { timeout: 5000 });
      await page.locator('#reviewSheet [data-review-sets="1"]').click();
      await idle();
      await page.locator("#reviewSheet [data-review-done]").click();
      await page.waitForSelector("#reviewSheet", { state: "hidden", timeout: 5000 });
    };
    await addSet();
    await page.locator("#entryReview [data-review-undo]").click();
    await idle();
    await addSet();
    await page.locator("#entryReview [data-review-restore]").click();
    await page.click("#reviewConfirmGo");
    await idle();
    await addSet();
    const actions = await eventsNamed(page, "program_review_action");
    assert(JSON.stringify(actions) === JSON.stringify([
      { action: "edit", kind: "sets" }, { action: "undo", kind: "sets" }, { action: "edit", kind: "sets" },
      { action: "restore" }, { action: "edit", kind: "sets" },
    ]), "each edit, undo and restore reports once with its kind and nothing else", JSON.stringify(actions));
    await page.click("#entryActivate");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "program_activated"), undefined, { timeout: 10000 });
    const activated = await eventsNamed(page, "program_activated");
    assert(activated.length === 1 && activated[0].review_changes === "1_2",
      "activation reports the bucketed change count against the recommendation", JSON.stringify(activated));
    await context.close();
  }

  phase("An untouched recommendation activates with no changes");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    await driveOnboarding(page);
    await page.click("#entryActivate");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "program_activated"), undefined, { timeout: 10000 });
    const activated = await eventsNamed(page, "program_activated");
    assert(activated[0]?.review_changes === "0", "review_changes is 0 when nothing was edited", JSON.stringify(activated));
    assert(countOf(await captured(page), "program_review_action") === 0, "no editor action is invented");
    await context.close();
  }

  phase("Leaving setup and coming back reports the exit, the resume offer and the resumed screen");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    await answerRecommend(page, { lifting: "first", goal: "strength", skipBasics: true, until: "days_per_week" });
    await page.click("#onbCancel");
    await page.click("#entryCancelKeep");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "onboarding_exit"));
    const exit = await eventsNamed(page, "onboarding_exit");
    assert(exit.length === 1 && exit[0].action === "keep_draft" && exit[0].route === "recommend" && exit[0].step === "days_per_week",
      "keeping the draft reports the screen it was left on", JSON.stringify(exit));
    await page.evaluate(() => window.startOnboarding("first-run"));
    const started = (await eventsNamed(page, "onboarding_started")).at(-1);
    const offered = await eventsNamed(page, "onboarding_resume_offered");
    assert(started?.resumed === true, "reopening reports a resumed entry", JSON.stringify(started));
    assert(offered.length === 1 && offered[0].status === "resumable", "and the resume offer", JSON.stringify(offered));
    await context.close();
  }

  phase("An activation the stored draft no longer matches reports the conflict, not an activation");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    await driveOnboarding(page);
    await page.evaluate((key) => {
      const envelope = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({ ...envelope, revision: envelope.revision + 1, ownerId: `${envelope.ownerId}-foreign` }));
    }, "repforge_program_setup_draft_v1");
    await page.click("#entryActivate");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "program_activation_failed"), undefined, { timeout: 10000 });
    const failed = await eventsNamed(page, "program_activation_failed");
    assert(failed.length === 1 && failed[0].route === "recommend" && ["setup_conflict", "durable_conflict"].includes(failed[0].reason),
      "the refused activation reports its route and reason", JSON.stringify(failed));
    assert(countOf(await captured(page), "program_activated") === 0, "and reports no activation");
    await context.close();
  }

  phase("Import selects its route once and activates only after common review");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    await selectEntryRoute(page, "import");
    await page.setInputFiles("#importProgram", {
      name: "reviewed-program.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({
        version: 3,
        meta: { name: "Reviewed import" },
        exercises: [{
          id: "import-row", day: "Day 1", order: 1, name: "Assisted pull-up",
          sets: 3, min: 8, max: 12,
        }],
        customExercises: [],
      })),
    });
    await page.waitForSelector("#importReview.active", { timeout: 10000 });
    // The lifter settles the open row on its proposed movement.
    const proposal = page.locator('#importRows .improw.is-open [data-imp-act="pick"][data-imp-idx="0"], #importRows .improw.is-open [data-imp-act="link"]').first();
    assert(await proposal.count() === 1, "the free-named row opens for review with a proposed movement");
    await proposal.click();
    await page.waitForSelector("#importCommit:not([disabled])", { timeout: 10000 });
    let events = await captured(page);
    assert(
      JSON.stringify(await eventsNamed(page, "program_import_row_resolved")) === JSON.stringify([{ method: "top_candidate", source: "file" }]),
      "settling the row on its proposal reports one top-candidate file resolution",
      JSON.stringify(await eventsNamed(page, "program_import_row_resolved")),
    );
    assert(countOf(events, "program_path_selected") === 1,
      "opening Import review does not select the route twice", namesOf(events).join(","));
    assert(countOf(events, "program_activated") === 0,
      "mapping review does not activate a program", namesOf(events).join(","));
    await page.click("#importCommit");
    await page.waitForSelector("#entryActivate", { timeout: 10000 });
    events = await captured(page);
    assert(countOf(events, "program_path_selected") === 1,
      "staging the reviewed import keeps one route event", namesOf(events).join(","));
    assert(countOf(events, "program_activated") === 0,
      "staging the reviewed import leaves activation telemetry silent", namesOf(events).join(","));
    await page.click("#entryActivate");
    await page.waitForFunction(() => window.__captured.some(([name]) => name === "program_activated"), undefined, {
      timeout: 10000,
    });
    events = await captured(page);
    assert(countOf(events, "program_path_selected") === 1,
      "the complete Import setup flow emits one route event", namesOf(events).join(","));
    assert(countOf(events, "program_activated") === 1 && propsOf(events, "program_activated")?.route === "import",
      "explicit Import activation emits once with the import route", namesOf(events).join(","));
    await context.close();
  }

  phase("A logged session reports the session, not its contents");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    for (const [exerciseId, set, load, reps] of [
      [SEED_A, 1, 60, 8],
      [SEED_A, 2, 60, 7],
      [SEED_B, 1, 50, 10],
      [SEED_B, 2, 50, 9],
    ]) {
      await saveSetByHand(page, exerciseId, set, load, { reps });
    }
    await finishEarly(page);
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "session_completed"), undefined, {
      timeout: 10000,
    });
    const events = await captured(page);
    const session = propsOf(events, "session_completed");
    assert(countOf(events, "session_completed") === 1, "a saved session reports once", namesOf(events).join(","));
    assert(session?.set_count === "1_5", "the set count is a bucket, never a number", JSON.stringify(session));
    assert(session?.exercise_count === "1_3", "the exercise count is a bucket", JSON.stringify(session));
    assert(
      ["0_15", "16_30", "31_60", "61_90", "90_plus"].includes(session?.duration),
      "the duration is a bucket",
      JSON.stringify(session),
    );
    assert(session?.days_since_last === "first", "the lifter's first session reports no previous one", JSON.stringify(session));
    assert(countOf(events, "first_set_logged") === 1, "the first working set is a milestone, reported once");
    assert(
      JSON.stringify(await eventsNamed(page, "set_saved")) === JSON.stringify(Array(4).fill({ vs_suggestion: "no_suggestion" })),
      "a manual program's saved sets report that no load was suggested",
      JSON.stringify(await eventsNamed(page, "set_saved")),
    );
    assert(
      countOf(events, "session_summary_viewed") <= 1,
      "the summary is reported once per session",
      String(countOf(events, "session_summary_viewed")),
    );
    await context.close();
  }

  phase("A normal finish with lifts hidden today reports the same session_completed, once (owner report A)");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    const hidden = ["seed-ex-3", "seed-ex-4", "seed-ex-5", "seed-ex-6"];
    for (const id of hidden) await exerciseAction(page, id, "#exActionSkipBtn");
    for (const [exerciseId, set, load, reps] of [[SEED_A, 1, 60, 8], [SEED_A, 2, 60, 7], [SEED_B, 1, 50, 10], [SEED_B, 2, 50, 9]]) {
      await saveSetByHand(page, exerciseId, set, load, { reps });
    }
    // The last shown lift is done: its shelf finishes the workout, through the normal finish.
    const finish = page.locator("#workout .exercise.is-current:not(.is-peek) .focus-shelf [data-ffinish]");
    await finish.waitFor({ state: "visible", timeout: 5000 });
    await finish.click();
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "session_completed"), undefined, { timeout: 10000 });
    const events = await captured(page);
    const session = propsOf(events, "session_completed");
    assert(countOf(events, "session_completed") === 1, "the session is reported once", namesOf(events).join(","));
    // Every event carries the shared envelope; the event's own properties are what a finish could change.
    const envelope = new Set(["telemetry_schema_version", "app_version", "release_channel"]);
    assert(JSON.stringify(Object.keys(session || {}).filter((key) => !envelope.has(key)).sort()) === JSON.stringify(["days_since_last", "duration", "exercise_count", "set_count"]),
      "session_completed keeps exactly its four properties: no finish kind and no skipped count is added", JSON.stringify(session));
    assert(session?.set_count === "1_5" && session?.exercise_count === "1_3" && session?.days_since_last === "first",
      "its buckets count the logged work alone, exactly as the early finish of the same sets does", JSON.stringify(session));
    assert(countOf(events, "exercise_skipped") === hidden.length,
      "each lift the lifter hid is still reported as skipped, once", String(countOf(events, "exercise_skipped")));
    await context.close();
  }

  phase("Trim and its Undo report nothing new: the bulk path stays out of exercise_skipped (owner decision 2026-11-04)");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    const before = (await captured(page)).length;
    await page.evaluate(async () => {
      window.fatigueFlagged = () => exercises().filter((e) => ["seed-ex-3", "seed-ex-4"].includes(e.id));
      await applyFatigueTrim();
      await window.__repforgeWorkoutDraft.flush();
    });
    await page.locator(".trim-toast [data-role=trim-undo]").click();
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    const after = (await captured(page)).slice(before);
    assert(countOf(after, "exercise_skipped") === 0 && after.length === 0,
      "a Trim and its Undo send no event of their own", namesOf(after).join(","));
    await context.close();
  }

  phase("The first working set is reported when its commit applies, once for the history");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    await selectExercise(page, SEED_A);
    await fillShelf(page, WEIGHT, 60);
    await fillShelf(page, REPS, 8);
    await fillRir(page, SEED_A, 1, 1);
    await page.evaluate(() => { window.__repforgeDraftFault = "persist-failure"; });
    await page.locator(`#workout .exercise.is-current [data-save="${SEED_A}_1"]`).click();
    await page.waitForSelector("#draftRecovery:not(.hidden)", { timeout: 5000 });
    let events = await captured(page);
    assert(countOf(events, "first_set_logged") === 0 && countOf(events, "set_saved") === 0,
      "a set whose write failed is neither saved nor the first set", namesOf(events).join(","));
    await page.evaluate(() => { delete window.__repforgeDraftFault; });
    await page.locator("#draftRecoveryRetry").click();
    await setIsDone(page, SEED_A, 1);
    events = await captured(page);
    assert(countOf(events, "first_set_logged") === 1 && countOf(events, "session_completed") === 0,
      "the retried commit reports the first working set at once, before the workout is finished", namesOf(events).join(","));
    assert(countOf(events, "set_saved") === 1, "the retried commit reports its saved set", namesOf(events).join(","));
    await saveSetByHand(page, SEED_A, 2, 60, { reps: 7 });
    assert(countOf(await captured(page), "first_set_logged") === 1, "a second working set is not the first",
      namesOf(await captured(page)).join(","));
    // Uncommit both sets, reload, and commit the first again: it was already reported.
    await page.evaluate(async (id) => {
      const api = window.__repforgeWorkoutDraft;
      for (const set of Object.values(api.current().exercises[id].sets).filter((row) => row.completion !== "pending"))
        await api.dispatch("uncommitSet", { exerciseInstanceId: id, setId: set.setId });
      await api.flush();
    }, SEED_A);
    await page.reload();
    await waitForAppBoot(page, { base: BASE });
    await page.waitForFunction(() => window.__repforgeWorkoutDraft?.current(), undefined, { timeout: 8000 });
    const status = await page.evaluate(async (id) => {
      const api = window.__repforgeWorkoutDraft;
      const set = Object.values(api.current().exercises[id].sets).find((row) => row.ordinal === 1);
      return (await api.dispatch("completeSet", { exerciseInstanceId: id, setId: set.setId })).status;
    }, SEED_A);
    assert(status === "applied" && countOf(await captured(page), "first_set_logged") === 0,
      "a resumed draft's recommitted set is not reported as the first set again", `${status} ${namesOf(await captured(page)).join(",")}`);
    await finishEarly(page);
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "session_completed"), undefined, { timeout: 10000 });
    events = await captured(page);
    assert(countOf(events, "session_completed") === 1 && countOf(events, "first_set_logged") === 0,
      "finishing the workout reports its completion, not the first set", namesOf(events).join(","));
    await page.locator("#sumDone").click();
    await page.waitForSelector("#workoutShell.hidden", { state: "attached", timeout: 10000 });
    await enterWorkout(page, "Day 1");
    await saveSetByHand(page, SEED_A, 1, 62.5);
    assert(countOf(await captured(page), "first_set_logged") === 0, "a working set after a saved session is not the first",
      namesOf(await captured(page)).join(","));
    await context.close();
  }

  phase("A return session reports the bucketed days since the previous one");
  {
    const first = Date.parse("2026-09-01T09:00:00.000Z");
    const { context, page } = await openApp(browser, { seed: loggableProgram(), at: first });
    await enterWorkout(page, "Day 1");
    await saveSetByHand(page, SEED_A, 1, 60);
    await finishEarly(page);
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "session_completed"), undefined, { timeout: 10000 });
    await page.evaluate(() => window.__repforgeStorage?.flush?.());
    await page.clock.setFixedTime(new Date(first + 3 * 86400000));
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await enterWorkout(page, "Day 1");
    await saveSetByHand(page, SEED_A, 1, 62.5);
    await finishEarly(page);
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "session_completed"), undefined, { timeout: 10000 });
    const sessions = await eventsNamed(page, "session_completed");
    assert(sessions.length === 1 && sessions[0].days_since_last === "2_3",
      "a session three days after the last reports 2_3, never the dates", JSON.stringify(sessions));
    await context.close();
  }

  phase("A committed working set reports how it compared with its suggestion, once");
  {
    const { context, page, target } = await openTrustWorkout(browser);
    const { a, b } = target;
    const suggested = await suggestedLoad(page, a, 1);
    assert(typeof suggested === "number" && suggested > 0,
      "the logged session gives the first set a recommended load", String(suggested));
    await saveSetByHand(page, a, 1, suggested);
    assert(
      JSON.stringify(await eventsNamed(page, "set_saved")) === JSON.stringify([{ vs_suggestion: "matched" }]),
      "saving the recommended load reports matched", JSON.stringify(await eventsNamed(page, "set_saved")),
    );
    assert(countOf(await captured(page), "first_set_logged") === 0,
      "a working set over a logged history is not the installation's first", namesOf(await captured(page)).join(","));
    await saveSetByHand(page, a, 2, (await suggestedLoad(page, a, 2)) + 2.5);
    await saveSetByHand(page, a, 3, (await suggestedLoad(page, a, 3)) + 1);
    await selectExercise(page, b);
    await page.evaluate((id) => {
      const draft = window.__repforgeWorkoutDraft.current();
      const set = Object.values(draft.exercises[id].sets).find((row) => row.ordinal === 1);
      return window.__repforgeWorkoutDraft.dispatch("markWarmup", { exerciseInstanceId: id, setId: set.setId });
    }, b);
    await saveSetByHand(page, b, 1, 40);
    assert((await eventsNamed(page, "set_saved")).length === 3, "a warm-up set reports nothing",
      JSON.stringify(await eventsNamed(page, "set_saved")));
    await saveSetByHand(page, b, 2, (await suggestedLoad(page, b, 2)) - 2.5);
    assert(
      JSON.stringify(await eventsNamed(page, "set_saved")) === JSON.stringify([
        { vs_suggestion: "matched" }, { vs_suggestion: "raised" }, { vs_suggestion: "matched" }, { vs_suggestion: "lowered" },
      ]),
      "a load within half a minJump matches; a full step up raises; a full step down lowers",
      JSON.stringify(await eventsNamed(page, "set_saved")),
    );
    // Re-saving an edited set is not a second saved set.
    await selectExercise(page, a);
    await openLoggedSets(page);
    await page.locator(`#workout .exercise.is-current [data-editex="${a}"][data-editn="1"]`).click();
    await setIsDone(page, a, 1, false);
    await fillShelf(page, WEIGHT, suggested + 5);
    await page.locator(`#workout .exercise.is-current [data-save="${a}_1"]`).click();
    await setIsDone(page, a, 1);
    assert((await eventsNamed(page, "set_saved")).length === 4, "re-saving an edited set does not count again",
      JSON.stringify(await eventsNamed(page, "set_saved")));
    await context.close();
  }

  phase("The saved-set report belongs to the draft commit, not to a control");
  {
    const { context, page, target } = await openTrustWorkout(browser);
    const result = await page.evaluate(async (id) => {
      const api = window.__repforgeWorkoutDraft;
      const set = Object.values(api.current().exercises[id].sets).find((row) => row.ordinal === 1);
      const target = { exerciseInstanceId: id, setId: set.setId };
      const statuses = [];
      statuses.push((await api.dispatch("completeSet", target)).status);
      statuses.push((await api.dispatch("uncommitSet", target)).status);
      statuses.push((await api.dispatch("completeSet", target)).status);
      return statuses;
    }, target.a);
    const events = await eventsNamed(page, "set_saved");
    assert(result.every((status) => status === "applied"), "the lifecycle interface applied all three commands", result.join(","));
    assert(events.length === 1 && events[0].vs_suggestion === "matched",
      "completing, uncommitting and recompleting the recommended set reports one matched set",
      JSON.stringify(events));
    await context.close();
  }

  phase("A set restored from the stored draft is not counted again when it is edited");
  {
    const { context, page, target } = await openTrustWorkout(browser);
    await saveSetByHand(page, target.a, 1, await suggestedLoad(page, target.a, 1));
    assert((await eventsNamed(page, "set_saved")).length === 1, "the set was counted when it was first saved");
    await page.reload();
    await waitForAppBoot(page, { base: BASE });
    await page.waitForFunction(() => window.__repforgeWorkoutDraft?.current(), undefined, { timeout: 8000 });
    const outcome = await page.evaluate(async (id) => {
      const api = window.__repforgeWorkoutDraft;
      const set = Object.values(api.current().exercises[id].sets).find((row) => row.ordinal === 1);
      const target = { exerciseInstanceId: id, setId: set.setId };
      const statuses = [(await api.dispatch("uncommitSet", target)).status, (await api.dispatch("completeSet", target)).status];
      return { statuses, saved: window.__captured.filter(([name]) => name === "set_saved").length };
    }, target.a);
    assert(outcome.statuses.every((status) => status === "applied") && outcome.saved === 0,
      "the reloaded app reports no second set for an edited, re-saved set", JSON.stringify(outcome));
    await context.close();
  }

  phase("Opening the explanation reports the surface it was opened from");
  {
    const { context, page, target } = await openTrustWorkout(browser);
    await selectExercise(page, target.a);
    assert((await eventsNamed(page, "recommendation_explained")).length === 0, "showing a card does not explain anything");
    await page.locator("#workout .exercise.is-current [data-why]").first().click();
    await page.waitForSelector("#whySheet.is-open", { timeout: 5000 });
    assert(
      JSON.stringify(await eventsNamed(page, "recommendation_explained")) === JSON.stringify([{ surface: "focus" }]),
      "the Focus card reports the focus surface", JSON.stringify(await eventsNamed(page, "recommendation_explained")),
    );
    await page.locator("#whyClose").click();
    await page.evaluate((id) => window.openExerciseView(id, "log"), target.a);
    await page.waitForSelector("#exercise.view.active", { timeout: 5000 });
    await page.locator("#exDetail [data-why]").first().click();
    assert(
      JSON.stringify(await eventsNamed(page, "recommendation_explained")) === JSON.stringify([{ surface: "focus" }, { surface: "exercise" }]),
      "the exercise page reports the exercise surface", JSON.stringify(await eventsNamed(page, "recommendation_explained")),
    );
    await context.close();
  }

  phase("Skipping an exercise is reported once; restoring it is not a skip");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    await exerciseAction(page, SEED_B, "#exActionSkipBtn");
    assert(
      JSON.stringify(await eventsNamed(page, "exercise_skipped")) === JSON.stringify([{ context: "planned_session" }]),
      "an individual skip reports a planned-session skip", JSON.stringify(await eventsNamed(page, "exercise_skipped")),
    );
    await exerciseAction(page, SEED_B, "#exActionSkipBtn");
    assert((await eventsNamed(page, "exercise_skipped")).length === 1, "restoring the exercise reports nothing more",
      JSON.stringify(await eventsNamed(page, "exercise_skipped")));
    await context.close();
  }

  phase("Opening the block review reports its completion; background renders do not");
  {
    // The seed block runs seven weeks: week 4 is halfway, week 7 is the last.
    for (const [startedDaysAgo, completion] of [[3, "early"], [24, "partial"], [45, "complete"], [52, "extended"]]) {
      const { context, page } = await openApp(browser, { seed: loggableProgram({ started: dayIso(startedDaysAgo) }) });
      await page.evaluate(() => window.closeFirstRun?.());
      await page.click('nav button[data-view="stats"]');
      await page.waitForSelector("#stats.view.active", { timeout: 5000 });
      assert((await eventsNamed(page, "block_review_viewed")).length === 0,
        `${completion}: opening Progress on the overview reports no review`);
      await openProgressPage(page, "review");
      await page.waitForSelector("#segReview.active", { timeout: 5000 });
      assert(
        JSON.stringify(await eventsNamed(page, "block_review_viewed")) === JSON.stringify([{ completion }]),
        `a block ${startedDaysAgo} days in reports ${completion}`, JSON.stringify(await eventsNamed(page, "block_review_viewed")),
      );
      if (completion === "early") {
        await openProgressPage(page, "review");
        assert((await eventsNamed(page, "block_review_viewed")).length === 1,
          "tapping the segment that is already open reports nothing more");
        await page.click('nav button[data-view="history"]');
        await page.click('nav button[data-view="stats"]');
        assert((await eventsNamed(page, "block_review_viewed")).length === 2,
          "returning to Progress where the review is showing opens it again");
      }
      await context.close();
    }
  }

  phase("A library swap reports where the replacement came from, and the reason asked after the pick");
  {
    // Refinement audit A4 (owner, 2026-11-01): the reason is asked after the pick, on the same sheet. The event and its
    // properties are the ones the reason-first sheet sent: { source } with no reason, { source, reason } with one,
    // once per swap, whether the lifter answers, skips or closes the sheet.
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    const pickOther = async (exercise) => {
      await exerciseAction(page, exercise, "#exActionSubstBtn");
      await page.waitForSelector("#exPickSheet.is-open .pickrow", { timeout: 5000 });
      const own = await page.evaluate((id) => window.__repforgeWorkoutDraft.current()?.exercises?.[id]?.programmed?.libraryId ?? null, exercise);
      assert(await page.locator("#exPickSheet [data-pick-reason]").count() === 0, "the swap list carries no reason chips before the pick");
      await page.locator(own ? `#exPickList .pickrow:not([data-pick="${own}"])` : "#exPickList .pickrow").first().click();
      await page.waitForFunction((id) => !!window.__repforgeWorkoutDraft.current()?.exercises?.[id]?.substitution, exercise, { timeout: 10000 });
      await page.waitForSelector("#exPickSheet.is-reason-step .pick__followup", { timeout: 5000 });
      const asked = await page.evaluate(() => ({ chips: document.querySelectorAll("#exPickSheet [data-pick-reason]").length,
        chosen: document.querySelectorAll('#exPickSheet [data-pick-reason][aria-pressed="true"]').length }));
      assert(asked.chips === 5 && asked.chosen === 0, "after the pick the sheet asks why, with the five reasons and none chosen", JSON.stringify(asked));
    };
    await pickOther(SEED_A);
    await page.click("#exPickReasonSkip");
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });
    let used = await eventsNamed(page, "substitution_used");
    assert(JSON.stringify(used) === JSON.stringify([{ source: "library" }]),
      "a skipped reason reports the swap's source once, with no reason invented", JSON.stringify(used));

    await pickOther(SEED_B);
    await page.click('#exPickSheet [data-pick-reason="crowded"]');
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });
    used = await eventsNamed(page, "substitution_used");
    assert(used.length === 2 && JSON.stringify(used[1]) === JSON.stringify({ source: "library", reason: "crowded" }),
      "one tap on a reason closes the sheet and the reason rides on the swap it was asked for", JSON.stringify(used));

    // Swapping back to the slot's own movement is an undo: no event, and nothing is asked.
    await exerciseAction(page, SEED_B, "#exActionSubstBtn");
    await page.waitForSelector("#exPickSheet.is-open .pickrow", { timeout: 5000 });
    await page.locator("#exPickSheet .pickrow").first().waitFor();
    const ownB = await page.evaluate((id) => window.__repforgeWorkoutDraft.current()?.exercises?.[id]?.programmed?.libraryId ?? null, SEED_B);
    if (ownB && await page.locator(`#exPickList .pickrow[data-pick="${ownB}"]`).count()) {
      await page.locator(`#exPickList .pickrow[data-pick="${ownB}"]`).click();
      await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });
      assert((await eventsNamed(page, "substitution_used")).length === 2, "undoing a swap reports nothing and asks nothing");
    } else await page.click("#exPickCancel");

    await pickOther(SEED_A);
    await page.click("#exPickCancel");
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });
    used = await eventsNamed(page, "substitution_used");
    assert(used.length === 3 && JSON.stringify(used[2]) === JSON.stringify({ source: "library" }),
      "closing the question is a skip: the swap reports its source once", JSON.stringify(used));

    // A swap to a movement created from the search is asked the same question once the movement exists.
    await exerciseAction(page, SEED_B, "#exActionSubstBtn");
    await page.waitForSelector("#exPickSheet.is-open", { timeout: 5000 });
    await page.fill("#exPickSearch", "Telemetry custom lift");
    await page.click("#exPickCustom");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    await page.evaluate(() => {
      [...document.querySelectorAll("#exCustomEquip .pchip")].find((b) => b.textContent.trim() === "Machine")?.click();
      [...document.querySelectorAll("#exCustomPrimary .pchip")].find((b) => b.textContent.trim() === "Quads")?.click();
    });
    await page.click("#exCustomSave");
    await page.waitForSelector("#exPickSheet.is-reason-step .pick__followup", { timeout: 10000 });
    assert((await eventsNamed(page, "substitution_used")).length === 3, "a custom swap waits for its reason before it reports");
    await page.click('#exPickSheet [data-pick-reason="equipment"]');
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });
    used = await eventsNamed(page, "substitution_used");
    assert(used.length === 4 && JSON.stringify(used[3]) === JSON.stringify({ source: "library", reason: "equipment" }),
      "a custom swap carries the reason asked after the movement is created", JSON.stringify(used));
    await context.close();
  }

  phase("Ending a workout without saving discards it and reports the stage and the optional reason");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    await saveSetByHand(page, SEED_A, 1, 60);
    await page.click("#sessionSheetBtn");
    await page.waitForSelector("#sessionSheet.is-open", { timeout: 5000 });
    await page.click("#sessionAbandon");
    await page.waitForSelector("#sessionAbandonPrompt:not(.hidden)", { timeout: 5000 });
    assert(await page.locator('#sessionAbandonReasons [aria-pressed="true"]').count() === 0, "no reason is chosen by default");
    assert((await eventsNamed(page, "session_abandoned")).length === 0, "asking to end reports nothing yet");
    await page.click('#sessionAbandonReasons [data-abandon-reason="time"]');
    await page.click("#sessionAbandonConfirm");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "session_abandoned"), undefined, { timeout: 10000 });
    await page.evaluate(() => window.__repforgeStorage?.flush?.());
    assert(JSON.stringify(await eventsNamed(page, "session_abandoned")) === JSON.stringify([{ stage: "working", reason: "time" }]),
      "a workout with a logged set reports working and the chosen reason", JSON.stringify(await eventsNamed(page, "session_abandoned")));
    const after = await page.evaluate((key) => ({
      draft: window.__repforgeWorkoutDraft.current() ?? null,
      log: JSON.parse(localStorage.getItem(key) || "{}").log || [],
      today: !document.body.classList.contains("is-focus-wo"),
    }), KEY);
    assert(after.draft === null && after.log.length === 0 && after.today,
      "the draft and its logged set are discarded, History is untouched, and the lifter is back on Today", JSON.stringify(after));
    assert(countOf(await captured(page), "session_completed") === 0, "an abandoned workout is never reported as completed");
    await context.close();
  }
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    await page.click("#sessionSheetBtn");
    await page.waitForSelector("#sessionSheet.is-open", { timeout: 5000 });
    await page.click("#sessionAbandon");
    await page.click("#sessionAbandonCancel");
    assert(await page.locator("#sessionAbandonPrompt").evaluate((el) => el.classList.contains("hidden")) &&
      (await eventsNamed(page, "session_abandoned")).length === 0, "Cancel keeps the workout and reports nothing");
    await page.click("#sessionAbandon");
    await page.click("#sessionAbandonConfirm");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "session_abandoned"), undefined, { timeout: 10000 });
    assert(JSON.stringify(await eventsNamed(page, "session_abandoned")) === JSON.stringify([{ stage: "before_set" }]),
      "ending before any set reports before_set and no reason", JSON.stringify(await eventsNamed(page, "session_abandoned")));
    await context.close();
  }

  phase("Applying a program edit over a workout reports the edit and the discarded workout");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await enterWorkout(page, "Day 1");
    await saveSetByHand(page, SEED_A, 1, 60);
    await page.evaluate(() => window.__repforgeLeaveWorkout?.());
    await page.click('nav button[data-view="program"]');
    await page.waitForSelector("#program.view.active", { timeout: 5000 });
    if (await page.locator("#programEditorWrap").evaluate((element) => element.classList.contains("is-hidden")))
      await openInstalledEditor(page);
    await openExerciseSheet(page, SEED_A);
    await page.locator('#reviewSheet [data-role="swap-open"]').click();
    await page.locator('#reviewSheet [data-role="swap-search"]').click();
    await page.waitForSelector("#exPickSheet.is-open .pickrow", { timeout: 5000 });
    await page.locator("#exPickList .pickrow").nth(2).click();
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });
    await editorSettled(page);
    await page.locator("#programEditDone").click();
    await page.waitForSelector("#programEditorLeave[open]", { timeout: 5000 });
    await page.click("#programEditorApply");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "active_program_edited"), undefined, { timeout: 10000 });
    assert(JSON.stringify(await eventsNamed(page, "workout_discarded")) === JSON.stringify([{ stage: "working", cause: "program_edit" }]),
      "the discarded workout reports its stage and cause once", JSON.stringify(await eventsNamed(page, "workout_discarded")));
    assert(JSON.stringify(await eventsNamed(page, "active_program_edited")) === JSON.stringify([{ outcome: "discarded_workout" }]),
      "the program edit reports that it discarded the workout", JSON.stringify(await eventsNamed(page, "active_program_edited")));
    await context.close();
  }

  phase("Repeating a finished block reports the transition once it commits");
  {
    // The seed block runs seven weeks; 52 days in, it has ended.
    const { context, page } = await openApp(browser, { seed: loggableProgram({ started: dayIso(52) }) });
    await page.evaluate(() => window.closeFirstRun?.());
    await page.click('nav button[data-view="stats"]');
    await openProgressPage(page, "review");
    await page.waitForSelector('[data-review-action="repeat"]', { timeout: 5000 });
    assert((await eventsNamed(page, "block_transition_chosen")).length === 0, "showing the choice reports no transition");
    await page.click('[data-review-action="repeat"]');
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "block_transition_chosen"), undefined, { timeout: 10000 });
    assert(JSON.stringify(await eventsNamed(page, "block_transition_chosen")) === JSON.stringify([{ action: "repeat" }]),
      "the committed repeat reports once", JSON.stringify(await eventsNamed(page, "block_transition_chosen")));
    await context.close();
  }

  phase("A confirmed block proposal reports the action the lifter chose");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    await driveOnboarding(page);
    await page.click("#entryActivate");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "program_activated"), undefined, { timeout: 10000 });
    const meta = await page.evaluate(() => window.__repforgeWorkoutDraft.state().programMeta);
    await page.clock.setFixedTime(new Date(Date.parse(`${meta.started}T09:00:00.000Z`) + (meta.mesocycleLengthWeeks * 7 + 1) * 86400000));
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await page.click('nav button[data-view="stats"]');
    await openProgressPage(page, "review");
    await page.locator('[data-review-action="reduce-volume"]').click();
    await page.locator("[data-volume-confirm]").click();
    await page.locator("[data-preview-confirm]").waitFor({ state: "visible", timeout: 15000 });
    assert((await eventsNamed(page, "block_transition_chosen")).length === 0, "a proposal on screen reports no transition");
    await page.locator("[data-preview-confirm]").click();
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "block_transition_chosen"), undefined, { timeout: 30000 });
    assert(JSON.stringify(await eventsNamed(page, "block_transition_chosen")) === JSON.stringify([{ action: "reduce_volume" }]),
      "the confirmed volume reduction reports once", JSON.stringify(await eventsNamed(page, "block_transition_chosen")));
    await context.close();
  }

  phase("A settings change reports which setting changed, never its value");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram() });
    await page.evaluate(() => window.__repforgeShowSettings());
    await page.locator('#unitSegments [data-value="lb"]').click();
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "settings_changed"), undefined, { timeout: 10000 });
    await page.locator('#themeSegments [data-value="dark"]').click();
    const changed = await eventsNamed(page, "settings_changed");
    assert(JSON.stringify(changed) === JSON.stringify([{ setting: "unit" }, { setting: "theme" }]),
      "the unit and the theme report by name, once each", JSON.stringify(changed));
    await context.close();
  }

  phase("Persistent opt-out blocks telemetry without blocking a workout");
  {
    const { context, page } = await openApp(browser, { seed: loggableProgram(), telemetryEnabled: false });
    assert((await captured(page)).length === 0, "opted-out boot reaches no adapter event");
    await enterWorkout(page, "Day 1");
    await saveSetByHand(page, SEED_A, 1, 60);
    await finishEarly(page);
    await page.waitForFunction(
      key => JSON.parse(window.localStorage.getItem(key) || "{}").log?.length > 0,
      KEY,
      { timeout: 10000 },
    );
    assert((await captured(page)).length === 0, "an opted-out saved workout reaches no adapter event");
    assert(
      await page.evaluate(key => JSON.parse(window.localStorage.getItem(key) || "{}").log?.length > 0, KEY),
      "the workout still commits while telemetry is off",
    );
    await page.click("#sumDone");
    await page.waitForSelector("#sessionSummary", { state: "hidden", timeout: 8000 });
    await page.evaluate(() => window.__repforgeShowSettings());
    assert(await page.locator("#telemetryToggle").getAttribute("aria-pressed") === "false", "Settings shows the persisted opt-out");
    await page.click("#telemetryToggle");
    assert(await page.locator("#telemetryToggle").getAttribute("aria-pressed") === "true", "Settings can opt back in");
    assert(
      await page.evaluate(key => window.localStorage.getItem(key) === "true", PREFERENCE_KEY),
      "opt-in persists",
    );
    assert(await page.evaluate(() => window.RepForgeTelemetry.capture("first_set_logged", {})) === true, "future approved events resume after opt-in");
    assert(countOf(await captured(page), "first_set_logged") === 1, "the re-enabled adapter receives the approved event");
    await page.click("#telemetryToggle");
    assert(await page.evaluate(() => window.RepForgeTelemetry.capture("first_set_logged", {})) === false, "future events stop immediately after opt-out");
    assert(
      await page.evaluate(key => window.localStorage.getItem(key) === "false", PREFERENCE_KEY),
      "the renewed opt-out persists",
    );
    await context.close();
  }

  phase("Nothing carries a value, an identifier, or free text");
  {
    const { context, page } = await openApp(browser);
    await page.click("#firstRunCreate");
    await driveOnboarding(page);
    await page.click("#entryActivate");
    await page.waitForFunction(() => window.__captured.some(([n]) => n === "program_activated"), undefined, {
      timeout: 10000,
    });
    const events = await captured(page);
    const offenders = [];
    for (const [name, properties] of events) {
      for (const key of Object.keys(properties)) {
        if (FORBIDDEN_PROPERTY_NAMES.includes(key) || key.startsWith("$")) offenders.push(`${name}.${key}`);
      }
      for (const [key, value] of Object.entries(properties)) {
        if (key === "telemetry_schema_version") continue;
        if (typeof value === "number") offenders.push(`${name}.${key} is a raw number`);
      }
    }
    assert(offenders.length === 0, "no forbidden property reaches the adapter", offenders.join(", "));
    assert(
      events.every(([name]) => Object.hasOwn(EVENT_DUPLICATE_POLICIES, name)),
      "every emitted event is a declared alpha event",
      namesOf(events).filter((n) => !Object.hasOwn(EVENT_DUPLICATE_POLICIES, n)).join(","),
    );
    const flowEvents = events.filter(([name]) => EVENT_DUPLICATE_POLICIES[name] === "once_per_setup_flow");
    const flowCounts = new Map();
    for (const [name] of flowEvents) flowCounts.set(name, (flowCounts.get(name) || 0) + 1);
    assert(
      [...flowCounts.values()].every((count) => count === 1),
      "each once_per_setup_flow event appears once in one flow",
      [...flowCounts].map(([n, c]) => `${n}=${c}`).join(","),
    );
    await context.close();
  }
} finally {
  await browser.close();
}

console.log(`\n${results.passed} passed, ${results.failed} failed`);
process.exit(results.failed ? 1 : 0);
