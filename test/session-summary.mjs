#!/usr/bin/env node
/**
 * The screen a finished session earns: what it claims, what it refuses to
 * claim, and what it does to the app underneath it.
 *
 * Covers the record rules (a lift with no history sets none; load outranks
 * reps outranks e1RM), the counts, the muscle and week blocks, the baseline
 * copy a first session gets instead of records, dialog behaviour (focus trap,
 * Escape, background inert), where each action lands, and the toast fallback
 * for a save that cannot open the screen. It also owns the persistent-storage
 * request (made once, at the first completed session, never at boot) and the
 * Settings durability line that reports what the browser says.
 *
 * Run: node test/session-summary.mjs
 * Requires a static server on REPFORGE_URL (default http://localhost:8000/).
 */
import { launchChromium, openShelfField } from "./browser.mjs";
import { selectExercise, finishEarly, openEarlyFinish } from "./fixtures/focus-workout.mjs";
import { installGeneratedProgram, isWeightRepsSlot, definitionSlot, metricLogRow } from "./fixtures/history-metric-rows.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT } from "./lib/storage-names.mjs";
import { seedDurableState } from "./lib/seed-state.mjs";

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

function isoDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

const WEIGHT = "2555c6f170d8805cafa6d16d3fdddbaa";
const REPS = "2555c6f170d88072bbf6d9ad3f16ea86";
const WEIGHT_REPS = [
  { id: WEIGHT, sourceName: "Weight", semantic: "loadKg", unit: "kg" },
  { id: REPS, sourceName: "Reps", semantic: "reps", unit: "reps" },
];

/** Two days: Day 1 carries the lifts under test, Day 2 exists so "Next up" has
 *  somewhere to point and the week has more than one planned session. The Day 1
 *  lifts are the lifter's own Weight+Reps movements, so their muscle attribution is
 *  exactly what the breakdown below reads; Day 2 is a catalog movement.
 *  [day, name, sets, min, max, primary, secondary, catalog movement] */
const TEMPLATES = [
  ["Day 1", "Bench press", 2, 6, 10, "Chest", "Triceps"],
  ["Day 1", "Barbell row", 2, 6, 10, "Mid/upper back", "Biceps"],
  ["Day 1", "Dumbbell curl", 1, 8, 12, "Biceps", ""],
  ["Day 2", "Back squat", 2, 4, 8, "", "", "Barbell back squat"],
];

/** The canonical program, built once through the app's own Build definition. */
let BUILT = null;

async function buildProgram(page) {
  await page.waitForFunction(() => !!window.RepForgeExerciseCatalog?.snapshot?.(), undefined, { timeout: 15000 });
  BUILT = await page.evaluate(({ templates, metrics, started }) => {
    const byName = new Map(window.RepForgeExerciseCatalog.snapshot().exercises.map((entry) => [entry.name, entry]));
    const customs = [];
    const perDay = new Map();
    const rows = templates.map(([day, name, sets, min, max, primary, secondary, movement], i) => {
      const order = (perDay.get(day) || 0) + 1;
      perDay.set(day, order);
      let libraryId = movement ? byName.get(movement)?.id : `custom:summary-${i}`;
      if (!libraryId) throw new Error(`catalog has no movement named ${movement}`);
      if (!movement) customs.push({ id: libraryId, name, namePt: name, archived: false, equipment: ["barbell"],
        primary, secondary, notes: "", created: "2026-07-01T00:00:00.000Z",
        metricIds: metrics.map((metric) => metric.id), metricDefinitions: metrics });
      return { id: `ex${i}`, day, order, name, ...(movement ? { displayName: name } : {}), libraryId, sets, min, max,
        primary, secondary, notes: "" };
    });
    const definition = manualProgramDefinitionFromRows(rows, ["Day 1", "Day 2"], customs);
    if (!definition) throw new Error("the app rejected the summary program");
    const programMeta = {
      id: "prog-summary", name: "Summary fixture", started,
      created: "2026-07-01T00:00:00.000Z", updated: "2026-07-01T00:00:00.000Z",
      onboarded: true, mesocycleStatus: "active", mesocycleLengthWeeks: definition.cycles,
      goal: null, experience: null, daysPerWeek: 2, splitType: null,
      equipment: [], priorityMuscles: [], sessionLength: null, completedAt: null,
      progressionRelations: [], progressionModifiers: [], progressionIncompatibilities: [], entrySource: null,
      programDefinition: definition,
    };
    return { program: durableProgramRows(definition, customs, programMeta), programMeta, customExercises: customs };
  }, { templates: TEMPLATES, metrics: WEIGHT_REPS, started: isoDaysAgo(14) });
}

function fixture({ log = [] } = {}) {
  return {
    settings: {
      jumpPct: 2.5, minJump: 2.5, rirHigh: 2, hardRir: 4, restSec: 0, lastExport: "",
      unit: "kg", lang: "en", rirMode: "numeric", voiceInputEnabled: false,
      notify: { enabled: false, timer: true, session: true, unfinished: true, missed: true },
    },
    programMeta: structuredClone(BUILT.programMeta),
    program: structuredClone(BUILT.program),
    log,
    programHistory: [],
    customExercises: structuredClone(BUILT.customExercises),
  };
}

/** One past session on Day 1 so records have a bar to clear, in the metric shape a finished workout commits. */
function history(date, rows) {
  const session = `${date}_Day 1_seed`;
  return rows.map(([exerciseId, , set, load, reps, rir]) =>
    metricLogRow(BUILT.programMeta, BUILT.program.find((row) => row.id === exerciseId), {
      session, date, day: "Day 1", set, load, reps, rir,
    }));
}

async function waitForApp(page) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.evaluate(() => {
    const el = document.querySelector("#onboarding");
    window.closeFirstRun?.();
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function") window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function") window.closeTour();
  });
}

async function seed(page, state) {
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
  await seedDurableState(page, state);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
}

/** Fill and commit one set through the Focus well, the way a lifter logs it. */
async function logSet(page, exId, n, load, reps, rir) {
  await selectExercise(page, exId);
  for (const [field, value] of [[`metric_${WEIGHT}`, load], [`metric_${REPS}`, reps], ["rir", rir]]) {
    const input = page.locator(`#workout .exercise.is-current [data-k="${exId}_${n}_${field}"]`);
    if (await input.getAttribute("aria-hidden") === "true")
      await openShelfField(page, `#workout .exercise.is-current .focus-shelf [data-shelf-field="${field}"]`);
    await input.fill(String(value));
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  }
  await page.locator(`#workout .exercise.is-current [data-save="${exId}_${n}"]`).click();
  await page.waitForFunction(
    ({ exId, n, load, reps, rir, weight, repsId }) => {
      const draft = window.__repforgeWorkoutDraft?.current?.();
      const exercise = draft?.exercises?.[exId];
      const set = Object.values(exercise?.sets || {}).find(s => s.ordinal === n);
      return set?.completion !== "pending" &&
        set?.edited?.metrics?.[weight] === String(load) &&
        set?.edited?.metrics?.[repsId] === String(reps) &&
        set?.edited?.rir === String(rir);
    },
    { exId, n, load, reps, rir, weight: WEIGHT, repsId: REPS },
    { timeout: 15000 },
  );
}

/** Enter the program's first day: a fixture that has trained it would otherwise boot onto the next one (#528). */
async function enterLog(page) {
  await page.evaluate(() => {
    const day = JSON.parse(localStorage.getItem("repforge_v1") || "{}").program?.[0]?.day;
    return window.__repforgeEnterWorkout(day ? { day } : {});
  });
  await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
}

/** Record every figure the stat row paints from before the summary opens, so the ramp is read, not guessed. */
async function recordRamp(page) {
  await page.evaluate(() => {
    const read = () => [...document.querySelectorAll("#sessionSummary .sum-stats [data-ramp]")].map((n) => n.textContent);
    const series = [];
    const body = document.querySelector("#sessionSummaryBody");
    const observer = new MutationObserver(() => {
      const figures = read();
      if (figures.length) series.push({ t: performance.now(), figures });
    });
    observer.observe(body, { subtree: true, childList: true, characterData: true });
    window.__sumRamp = { series, stop: () => observer.disconnect() };
    window.__sumRampSettle = { len: -1, quiet: 0 };
  });
}

async function finish(page, { reduced = false } = {}) {
  await recordRamp(page);
  await finishEarly(page);
  await page.waitForSelector("#sessionSummary:not(.hidden)", { timeout: 8000 });
  await assertCountRamp(page, { reduced });
}

/**
 * The session summary keeps its count ramp (motion amendment M2): the totals count up over 600 ms through
 * the motion layer and land on the figures the markup carries. Nothing else moves: no row stagger, no
 * crest, no overshoot and no odometer digits. Reduced motion prints the final figures on the first read
 * and never paints a lower one.
 */
async function assertCountRamp(page, { reduced }) {
  const probe = () =>
    page.evaluate(() => {
      const el = document.querySelector("#sessionSummary");
      return {
        figures: [...el.querySelectorAll(".sum-stats [data-ramp]")].map((n) => n.textContent),
        final: [...el.querySelectorAll(".sum-stats [data-ramp]")].map((n) => n.dataset.ramp),
        running: el.getAnimations({ subtree: true }).length,
        played: el.classList.contains("is-played"),
        staged: !!el.querySelector("[style*='--i']"),
        opaque: [...el.querySelectorAll("#sessionSummaryBody > *")].every((n) => getComputedStyle(n).opacity === "1"),
        digits: el.querySelectorAll(".sum-stats .odometer, .sum-stats [class*='digit']").length,
      };
    });
  const first = await probe();
  assert(!first.played && !first.staged && first.opaque && first.digits === 0,
    "no stagger or crest: no staged class, every block fully opaque from the first frame, no odometer digits", JSON.stringify(first));
  assert(first.running === 0, "the ramp is script-driven: no CSS animation runs on the summary", String(first.running));
  if (reduced) {
    assert(first.figures.every((v) => /[1-9]/.test(v)), "reduced motion shows the final figures on the first read", JSON.stringify(first.figures));
  }
  // Wait for the count-up ramp (600 ms) to finish painting, then confirm the figures stay put across subsequent frames.
  await page.waitForFunction(() => {
    const els = [...document.querySelectorAll("#sessionSummary .sum-stats [data-ramp]")];
    if (!els.length || !els.every((n) => /[1-9]/.test(n.textContent))) return false;
    const len = window.__sumRamp?.series?.length ?? 0;
    const state = (window.__sumRampSettle ||= { len: -1, quiet: 0 });
    if (len !== state.len) {
      state.len = len;
      state.quiet = 0;
      return false;
    }
    state.quiet += 1;
    return state.quiet >= 3;
  }, undefined, { polling: "raf", timeout: 5000 });
  const landed = await probe();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  );
  const later = await probe();
  assert(landed.figures.join("|") === later.figures.join("|") && landed.figures.every((v) => /[1-9]/.test(v)),
    "the totals land on their final figures and stay put", JSON.stringify({ landed: landed.figures, later: later.figures }));
  assert(landed.running === 0 && later.running === 0, "nothing on the summary is animating once the ramp has landed");
  const numeric = (text) => {
    const n = parseFloat(String(text).replace(/[^0-9.,]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
    return String(text).endsWith("k") ? n * 1000 : n;
  };
  const series = await page.evaluate(() => {
    window.__sumRamp.stop();
    return window.__sumRamp.series;
  });
  const painted = series.map((entry) => entry.figures);
  const final = landed.figures;
  assert(painted.length > 0 && painted.at(-1).join("|") === final.join("|"), "the last paint is the final figures", JSON.stringify({ last: painted.at(-1), final }));
  // Never above the final figure (no overshoot), and never going back down once counting (no wobble).
  let overshoot = false, wobble = false;
  final.forEach((text, cell) => {
    let previous = -Infinity;
    for (const figures of painted) {
      const value = numeric(figures[cell]);
      if (!Number.isFinite(value)) continue;
      if (value > numeric(text) + 1e-9) overshoot = true;
      if (value + 1e-9 < previous) wobble = true;
      previous = value;
    }
  });
  assert(!overshoot && !wobble, "the ramp never overshoots a figure and never steps back", JSON.stringify(painted.slice(0, 12)));
  const lowest = painted.some((figures) => figures.some((v, cell) => numeric(v) < numeric(final[cell])));
  if (reduced) {
    assert(!lowest, "reduced motion never paints a figure below its final value", JSON.stringify(painted.slice(0, 6)));
  } else {
    assert(lowest, "the totals count up: figures below the final value are painted on the way", JSON.stringify(painted.slice(0, 6)));
    const span = series.at(-1).t - series[0].t;
    assert(span >= 300 && span <= 1300, "the count-up takes about 600 ms", String(Math.round(span)));
  }
}

const readSummary = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("#sessionSummary");
    const body = document.querySelector("#sessionSummaryBody");
    const txt = (sel) => [...body.querySelectorAll(sel)].map((n) => n.textContent.trim());
    return {
      open: !el.classList.contains("hidden") && el.hidden === false,
      eyebrow: body.querySelector(".sum-eyebrow")?.textContent.trim() || "",
      hero: body.querySelector(".sum-hero")?.textContent.trim() || "",
      sub: body.querySelector(".sum-sub")?.textContent.trim() || "",
      // The finish screen (owner decisions, 2026-11-05): four tiles, then every lift with its word, sets, record and next.
      tiles: [...body.querySelectorAll(".sum-tiles .sum-tile")].map((tile) => ({ id: tile.dataset.tile,
        label: tile.querySelector(".sum-tile__lab")?.textContent.trim(), value: tile.querySelector(".sum-tile__val")?.textContent.trim(),
        sub: tile.querySelector(".sum-tile__sub")?.textContent.trim() || "" })),
      prMarks: body.querySelectorAll(".sum-lift__pr .verdictmark--record").length,
      prNames: [...body.querySelectorAll(".sum-lift")].filter((g) => g.querySelector(".sum-lift__pr")).map((g) => g.querySelector(".sum-grp__n").textContent.trim()),
      prOver: txt(".sum-lift__pr"),
      lifts: [...body.querySelectorAll(".sum-lift")].map((g) => ({
        name: g.querySelector(".sum-grp__n")?.textContent.trim(),
        word: g.querySelector(".sum-grp__h .sum-outcome, .sum-grp__h .sum-word")?.textContent.trim() || "",
        sets: g.querySelector(".sum-grp__sets")?.textContent.trim(),
        record: g.querySelector(".sum-lift__pr")?.textContent.trim() || "",
        next: !!g.querySelector(".sum-lift__next .sum-grp__next"),
      })),
      prSets: [...body.querySelectorAll(".sum-lift")].filter((g) => g.querySelector(".sum-lift__pr")).map((g) => g.querySelector(".sum-grp__sets").textContent.trim()),
      recordTiles: txt(".sum-rtile__n"),
      // The finish row (share templates, 2026-11-11): the Highlight and Numbers cards, drawn by the share renderer.
      cards: [...body.querySelectorAll(".sum-cards .sharecard")].map((card) => ({ template: card.dataset.template,
        label: card.getAttribute("aria-label"), role: card.tagName === "FIGURE" && card.querySelector("canvas.sharecard__img")?.getAttribute("aria-hidden") === "true" ? "figure" : "?" })),
      overflowLine: !!body.querySelector(".sum-more"),
      chips: txt(".sum-chip"),
      outcomeRoles: [...body.querySelectorAll(".sum-outcome")].map((row) => ({
        exerciseId: row.dataset.exerciseId,
        outcome: row.dataset.outcome,
        text: row.textContent.trim(),
      })),
      baseline: body.querySelector(".sum-baseline")?.textContent.trim() || "",
      muscles: txt(".sum-muscles .vrow__name"),
      week: body.querySelector(".sum-week")?.textContent.trim() || "",
      weekDone: body.querySelectorAll(".sum-segbar .segbar__seg.is-done").length,
      weekSegs: body.querySelectorAll(".sum-segbar .segbar__seg").length,
      next: body.querySelector(".sum-next__day")?.textContent.trim() || "",
      focused: document.activeElement?.id || "",
      pageScrollsX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      data: window.__repforgeSessionSummary.current(),
    };
  });

/** openModal marks body-level children inert; probe the branch holding the app. */
const appInert = (page) =>
  page.evaluate(() => {
    const view = document.querySelector("#log");
    const root = [...document.body.children].find((c) => c.contains(view));
    return root?.inert === true;
  });

/** Stub the browser's storage durability API in every page of the context. The
 *  counter and the answer live in sessionStorage so they survive the reloads a
 *  seed performs; `persist()` is denied, so `persisted()` stays whatever the
 *  test set and only the app's own once-only rule can keep the count at one. */
const PERSIST_CALLS = "__persistCalls";
const PERSISTED = "__persisted";
async function stubStorageDurability(context) {
  await context.addInitScript(([calls, persisted]) => {
    try {
      const st = navigator.storage;
      if (!st) return;
      Object.defineProperty(st, "persist", {
        configurable: true,
        value: async () => {
          sessionStorage.setItem(calls, String((+sessionStorage.getItem(calls) || 0) + 1));
          return false;
        },
      });
      Object.defineProperty(st, "persisted", {
        configurable: true,
        value: async () => sessionStorage.getItem(persisted) === "1",
      });
    } catch {}
  }, [PERSIST_CALLS, PERSISTED]);
}
const persistCalls = (page) =>
  page.evaluate((k) => +sessionStorage.getItem(k) || 0, PERSIST_CALLS);
const resetPersistCalls = (page) =>
  page.evaluate((k) => sessionStorage.removeItem(k), PERSIST_CALLS);
const setBrowserPersisted = (page, value) =>
  page.evaluate(([k, v]) => sessionStorage.setItem(k, v ? "1" : "0"), [PERSISTED, value]);

async function run() {
  const browser = await launchChromium();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await stubStorageDurability(context);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await buildProgram(page);

  // ---- 1 — a session with history behind it -----------------------------------
  phase("A session that beat its last one");
  const last = isoDaysAgo(7);
  await seed(
    page,
    fixture({
      log: history(last, [
        ["ex0", "Bench press", 1, 60, 8, 1, "Chest", "Triceps"],
        ["ex0", "Bench press", 2, 60, 7, 1, "Chest", "Triceps"],
        ["ex1", "Barbell row", 1, 50, 8, 1, "Mid/upper back", "Biceps"],
        ["ex1", "Barbell row", 2, 50, 8, 1, "Mid/upper back", "Biceps"],
        ["ex2", "Dumbbell curl", 1, 10, 8, 1, "Biceps", ""],
      ]),
    })
  );
  await enterLog(page);
  // Bench goes up in load, row holds the load and adds reps, curl repeats itself.
  await logSet(page, "ex0", 1, 62.5, 8, 1);
  await logSet(page, "ex0", 2, 62.5, 7, 1);
  await logSet(page, "ex1", 1, 50, 10, 1);
  await logSet(page, "ex1", 2, 50, 9, 1);
  await logSet(page, "ex2", 1, 10, 8, 1);
  await finish(page);
  let s = await readSummary(page);

  assert(s.open, "finishing opens the session summary", JSON.stringify({ open: s.open }));
  assert(/session saved/i.test(s.eyebrow), "the screen names the moment", s.eyebrow);
  assert(s.hero === "Day 1", "the hero is the training day just finished", s.hero);
  // The block's first bench session was 60 kg; this one tops out at 62.5 kg.
  assert(s.tiles.map((tile) => tile.id).join() === "strength,records,volume",
    "the tiles show strength gained, records and kg moved without a streak", JSON.stringify(s.tiles));
  assert(s.tiles[0].value === "+2.5kg" && s.tiles[0].sub === "Bench press" && s.tiles[1].value === "2",
    "strength gained names the day's first lift; records read as a figure", JSON.stringify(s.tiles));
  // 62.5×8 + 62.5×7 + 50×10 + 50×9 + 10×8 = 1967.5 kg through the hands; the unit is said once.
  assert(s.tiles[2].value === "1,968kg" && s.tiles[2].label === "Moved", "volume is the load actually moved, its unit once", JSON.stringify(s.tiles[2]));
  assert(s.cards.length === 2 && s.cards[0].template === "hero" && s.cards[1].template === "stats" && s.cards.every((card) => card.role === "figure"),
    "the card row opens on the Highlight, then the Numbers card; each is one labelled figure drawn by the share renderer", JSON.stringify(s.cards));
  assert(/^Highlight: New record, Bench press, 62\.5 kg, 8 reps$/.test(s.cards[0].label), "the Highlight is the session's heaviest record", s.cards[0].label);
  assert(s.recordTiles.join() === "Bench press,Barbell row", "each record has its own tile", JSON.stringify(s.recordTiles));

  assert(s.prMarks === 2 && s.prNames.length === 2, "only the lifts that set a record get a line", JSON.stringify([s.prMarks, s.prNames]));
  assert(s.prNames[0] === "Bench press", "a load record sits in its lift's group", JSON.stringify(s.prNames));
  assert(s.prOver[0] === "PR +2.5 kg", "a load record says how much heavier", s.prOver[0]);
  assert(s.prSets[0].startsWith("62.5 kg × 8"), "the group above the record carries the set that set it", s.prSets[0]);
  assert(s.prNames[1] === "Barbell row", "holding the load and adding reps is a reps record", JSON.stringify(s.prNames));
  assert(s.prOver[1] === "PR +2 reps", "a reps record says how many more reps", s.prOver[1]);
  assert(
    !s.prNames.includes("Dumbbell curl"),
    "repeating last session's numbers sets no record",
    JSON.stringify(s.prNames)
  );
  assert(!s.overflowLine, "every record is shown on its own lift, so there is no 'and N more' line");

  assert(s.outcomeRoles.filter((row) => row.outcome === "improved").length === 2,
    "canonical lift outcomes are on the screen", JSON.stringify(s.outcomeRoles));
  assert(s.lifts.length === 3 && s.lifts.every((lift) => lift.name && lift.word && lift.sets),
    "every lift is listed with its outcome word and its sets", JSON.stringify(s.lifts));
  assert(s.lifts.filter((lift) => lift.record).length === s.prNames.length,
    "each record sits on its own lift's row", JSON.stringify(s.lifts));
  assert(!s.baseline, "a session with history is not called a baseline", s.baseline);
  assert(!s.muscles.length, "the hard-sets-by-muscle list left the finish screen (owner decisions, 2026-11-05); Progress keeps the volume view",
    JSON.stringify(s.muscles));
  assert(/1 of 2 sessions/.test(s.week), "the week says where the session leaves it", s.week);
  assert(s.weekSegs === 2 && s.weekDone === 1, "the week bar fills the session just logged", JSON.stringify({ segs: s.weekSegs, done: s.weekDone }));
  assert(s.next === "Day 2", "the next training day is named", s.next);
  assert(!s.pageScrollsX, "the summary never scrolls the page sideways");

  // Direction D (spec 4.4): no mark celebrates the save. This Build program's prescriptions are manual, so
  // the engine recommends nothing and no lift claims a next target it does not have.
  const ledger = await page.evaluate(() => {
    const body = document.querySelector("#sessionSummaryBody");
    const P = window.__repforgeProgression;
    return {
      crest: !!body.querySelector(".sum-crest"),
      groups: body.querySelectorAll(".sum-grp").length,
      words: [...body.querySelectorAll(".sum-outcome")].map((w) => ({ id: w.dataset.parityOutcome, session: w.dataset.paritySession })),
      targets: body.querySelectorAll(".sum-grp__next").length,
      statuses: ["ex0", "ex1", "ex2"].map((id) => P.recommendation(P.programSlot(id)).status),
      actions: [...body.querySelectorAll(".sum-actions button")].map((b) => b.id),
    };
  });
  assert(!ledger.crest, "no check mark celebrates the save", JSON.stringify(ledger));
  assert(ledger.groups === 3 && ledger.targets === 0 && ledger.statuses.every((status) => status === "manual"),
    "each of the three lifts is a group; a manual prescription shows no engine next target", JSON.stringify(ledger));
  assert(ledger.words.length === 3 && ledger.words.every((w) => w.id && w.session),
    "outcome words carry the parity markers the Direction D gate reads", JSON.stringify(ledger.words));
  assert(ledger.actions.join(",") === "sumShare,sumDone", "Share and Done sit in one pinned bar; See the session follows the report",
    JSON.stringify(ledger.actions));

  // The pinned bar is the persistent-action role, like the onboarding pinned region and the workout shelf: one
  // surface on the paper from edge to edge under a persistent hairline. Held inside the text column it read as a
  // lighter box with its shadow showing at both sides.
  const bar = await page.evaluate(() => {
    const el = document.querySelector("#sessionSummaryBody .sum-actions");
    const r = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    const probe = document.createElement("i");
    document.body.append(probe);
    const resolve = (token) => { probe.style.color = `var(${token})`; return getComputedStyle(probe).color; };
    const out = {
      left: r.left, right: r.right, top: r.top, bottom: r.bottom, viewport: innerWidth,
      bg: css.backgroundColor, paper: resolve("--bg"),
      edge: [css.borderTopWidth, css.borderTopStyle, css.borderTopColor], persistent: resolve("--boundary-persistent"),
    };
    probe.remove();
    return out;
  });
  assert(bar.left === 0 && bar.right === bar.viewport, "the pinned bar spans the screen edge to edge", JSON.stringify(bar));
  assert(bar.bg === bar.paper, "the pinned bar stands on the paper token", JSON.stringify(bar));
  assert(bar.edge[0] === "1px" && bar.edge[1] === "solid" && bar.edge[2] === bar.persistent,
    "the pinned bar is edged by the persistent boundary", JSON.stringify(bar.edge));

  // ---- 2 — the dialog holds the app -------------------------------------------
  phase("The screen behaves like the dialog it is");
  assert(s.focused === "sumTitle", "focus lands on the summary, not behind it", s.focused);
  assert(await appInert(page), "the app underneath is inert while the summary is up");
  const trap = await page.evaluate(() => {
    const stops = [...document.querySelectorAll("#sessionSummary button")].map((b) => b.id);
    document.querySelector("#sumSee")?.focus();
    return { stops, last: document.activeElement?.id };
  });
  assert(
    // Tab order follows the screen: profile, the session in History, then Share and Done.
    trap.stops.join(",") === "sumProfileOpen,sumFinding,sumSee,sumShare,sumDone" && trap.last === "sumSee",
    "every action is reachable by keyboard",
    JSON.stringify(trap)
  );

  // Chromium also tabs into the two horizontal card strips for keyboard scrolling.
  // Name those waypoints explicitly instead of skipping unidentified focus stops.
  const forwardOrder = ["sum-cards", "sumProfileOpen", "sumFinding", "sum-rtiles", "sumSee", "sumShare", "sumDone"];
  const backwardOrder = ["sumShare", "sumSee", "sum-rtiles", "sumFinding", "sumProfileOpen"];
  const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.className);
  await page.locator("#sumTitle").focus();
  const forward = [];
  for (let i = 0; i < forwardOrder.length; i++) {
    await page.keyboard.press("Tab");
    forward.push(await focused());
  }
  assert(forward.join(",") === forwardOrder.join(","),
    "Tab reaches every action from the title through Share and Done in document order", JSON.stringify(forward));
  const backward = [];
  for (let i = 0; i < backwardOrder.length; i++) {
    await page.keyboard.press("Shift+Tab");
    backward.push(await focused());
  }
  assert(backward.join(",") === backwardOrder.join(","),
    "Shift+Tab returns through every action in reverse document order", JSON.stringify(backward));
  await page.keyboard.press("Shift+Tab");
  assert(await page.evaluate(() => document.activeElement?.id) === "sumDone",
    "Shift+Tab from the first action stays in the summary and wraps to Done");
  await page.keyboard.press("Tab");
  assert(await page.evaluate(() => document.activeElement?.id) === "sumProfileOpen" && await appInert(page),
    "Tab from Done wraps to the profile while the underlying app remains inert");

  // ---- 3 — Escape ends the session ---------------------------------------------
  const waitForSummaryClosed = () =>
    page.waitForFunction(() => document.querySelector("#sessionSummary")?.classList.contains("hidden"), undefined, { timeout: 5000 });
  phase("Leaving the summary ends the session");
  await page.keyboard.press("Escape");
  await waitForSummaryClosed();
  const afterEsc = await page.evaluate(() => {
    const shown = (sel) => {
      const el = document.querySelector(sel);
      return !!el && getComputedStyle(el).display !== "none";
    };
    return {
      hidden: document.querySelector("#sessionSummary").classList.contains("hidden"),
      shellHidden: document.querySelector("#workoutShell").classList.contains("hidden"),
      dashHidden: document.querySelector("#todayDash").classList.contains("hidden"),
      focused: document.activeElement?.id || "",
      startShown: shown("#startWorkout"),
      reviewShown: shown("#reviewTodaySession"),
    };
  });
  assert(afterEsc.hidden, "Escape closes the summary");
  assert(!(await appInert(page)), "closing releases the app");
  assert(afterEsc.shellHidden && !afterEsc.dashHidden, "the workout shell steps back to Today", JSON.stringify(afterEsc));
  // The session just saved is today's, so Today leads with the recap's review
  // action instead of the start CTA — that is what focus has to find.
  assert(
    !afterEsc.startShown && afterEsc.reviewShown,
    "Today leads with the recap once the session is saved",
    JSON.stringify(afterEsc)
  );
  assert(afterEsc.focused === "reviewTodaySession", "focus lands on what Today asks for next", afterEsc.focused);

  // ---- 3b — reduced motion prints the final figures on the first read -----------
  phase("Reduced motion shows the final figures immediately");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await enterLog(page);
  await logSet(page, "ex2", 1, 12.5, 10, 1);
  await finish(page, { reduced: true });
  await page.keyboard.press("Escape");
  await waitForSummaryClosed();
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // ---- 4 — a first session has no records to claim -----------------------------
  phase("A first session is a baseline, not a record");
  assert((await persistCalls(page)) === 0, "a session that already has history never asks for persistent storage");
  await resetPersistCalls(page);
  await seed(page, fixture());
  assert((await persistCalls(page)) === 0, "boot never asks for persistent storage");
  await enterLog(page);
  await logSet(page, "ex2", 1, 12.5, 10, 1);
  assert((await persistCalls(page)) === 0, "logging a set does not ask for persistent storage");
  await finish(page);
  s = await readSummary(page);
  await page.waitForFunction((k) => +sessionStorage.getItem(k) >= 1, PERSIST_CALLS, { timeout: 3000 }).catch(() => {});
  assert((await persistCalls(page)) === 1, "the first completed session asks for persistent storage once", String(await persistCalls(page)));
  assert(!s.prMarks, "a lift with no history sets no personal record", JSON.stringify(s.prNames));
  assert(
    /first session/i.test(s.baseline) && /compare/i.test(s.baseline),
    "the screen says what a first session is instead",
    s.baseline
  );
  assert(!s.chips.length, "a baseline is not also counted as a new lift", JSON.stringify(s.chips));
  assert(!s.outcomeRoles.length, "a baseline has no sufficient outcome rows", JSON.stringify(s.outcomeRoles));
  assert(s.tiles.map((tile) => tile.id).join() === "sets,reps,volume" && s.tiles[0].value === "1",
    "a first session has no gain or record to show, so the fallbacks stand in and nothing reads zero", JSON.stringify(s.tiles));
  assert(s.cards.length === 2 && /^Highlight: Getting started, Day 1, 1 workout, /.test(s.cards[0].label),
    "with no record and no improved lift, a first session's Highlight leads with the workouts done", JSON.stringify(s.cards));

  // A second completed session must not ask again.
  await page.keyboard.press("Escape");
  await waitForSummaryClosed();
  await enterLog(page);
  await logSet(page, "ex2", 1, 12.5, 10, 1);
  await finish(page);
  await page.evaluate(async () => {
    await window.__repforgeStorage.flush();
    await navigator.storage?.persisted?.().catch(() => {});
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  assert((await persistCalls(page)) === 1, "a second completed session does not ask again", String(await persistCalls(page)));

  // ---- 5 — where the actions land ----------------------------------------------
  phase("See the session lands on the session");
  await page.click("#sumSee");
  await page.waitForFunction(
    () =>
      document.querySelector("#sessionSummary")?.classList.contains("hidden") &&
      document.querySelector(".view.active")?.id === "history" &&
      document.querySelectorAll(".session--read").length > 0,
    undefined,
    { timeout: 5000 }
  );
  const hist = await page.evaluate(() => ({
    view: document.querySelector(".view.active")?.id,
    reading: [...document.querySelectorAll(".session--read")].map((el) => el.dataset.reading),
    editing: [...document.querySelectorAll(".session--edit")].map((el) => el.dataset.editing),
    summaryHidden: document.querySelector("#sessionSummary").classList.contains("hidden"),
    session: window.__repforgeSessionSummary.current()?.session || null,
  }));
  assert(hist.view === "history", "See the session opens History", JSON.stringify(hist));
  assert(hist.reading.length === 1, "it lands on the session itself, not on a row that reveals it", JSON.stringify(hist));
  assert(hist.summaryHidden, "the summary closes on its way out", JSON.stringify(hist));

  // ---- 6 — a block of one kind drops the badge ---------------------------------
  phase("Every lift's record sits on its own lift");
  await seed(
    page,
    fixture({
      log: history(isoDaysAgo(7), [
        ["ex0", "Bench press", 1, 60, 8, 1, "Chest", "Triceps"],
        ["ex1", "Barbell row", 1, 50, 8, 1, "Mid/upper back", "Biceps"],
        ["ex2", "Dumbbell curl", 1, 10, 8, 1, "Biceps", ""],
      ]),
    })
  );
  await enterLog(page);
  // Every lift goes up in load, so every record is a load record.
  await logSet(page, "ex0", 1, 62.5, 8, 1);
  await logSet(page, "ex1", 1, 52.5, 8, 1);
  await logSet(page, "ex2", 1, 12.5, 8, 1);
  await finish(page);
  s = await readSummary(page);
  assert(s.prNames.length === 3, "all three lifts set a record", JSON.stringify(s.prNames));
  assert(s.prMarks === 3, "each record carries the record mark", String(s.prMarks));
  assert(
    s.prOver.every((o) => /^PR \+2\.5 kg$/.test(o)),
    "each record says what kind it is and by how much",
    JSON.stringify(s.prOver)
  );
  await page.keyboard.press("Escape");
  await waitForSummaryClosed();

  // ---- 6b — no gain, no record, a missed week ----------------------------------
  phase("A lighter top set claims no gain");
  await seed(
    page,
    fixture({
      log: history(isoDaysAgo(14), [
        ["ex0", "Bench press", 1, 70, 8, 1, "Chest", "Triceps"],
        ["ex1", "Barbell row", 1, 60, 10, 1, "Mid/upper back", "Biceps"],
      ]),
    })
  );
  await enterLog(page);
  await logSet(page, "ex0", 1, 62.5, 8, 1);
  await logSet(page, "ex1", 1, 55, 8, 1);
  await finish(page);
  s = await readSummary(page);
  assert(s.tiles.map((tile) => tile.id).join() === "sets,reps,volume",
    "no gain and no record give their places to sets and total reps, and nothing reads as a loss",
    JSON.stringify(s.tiles));
  assert(s.tiles[1].value === "16", "total reps counts the working reps", JSON.stringify(s.tiles[1]));
  assert(!s.recordTiles.length && /^Highlight: (Getting started|Showing up), /.test(s.cards[0].label),
    "with no record and nothing improved the Highlight leads with the workouts done", JSON.stringify(s.cards));
  await page.keyboard.press("Escape");
  await waitForSummaryClosed();

  // ---- 6c — better than last time, short of the best ----------------------------
  phase("With no record, the card row opens on the most-improved lift");
  await seed(
    page,
    fixture({
      log: [
        ...history(isoDaysAgo(14), [["ex0", "Bench press", 1, 70, 8, 1, "Chest", "Triceps"], ["ex0", "Bench press", 2, 70, 8, 1, "Chest", "Triceps"]]),
        ...history(isoDaysAgo(7), [["ex0", "Bench press", 1, 60, 6, 1, "Chest", "Triceps"], ["ex0", "Bench press", 2, 60, 6, 1, "Chest", "Triceps"]]),
      ],
    })
  );
  await enterLog(page);
  await logSet(page, "ex0", 1, 60, 8, 1);
  await logSet(page, "ex0", 2, 60, 8, 1);
  await finish(page);
  s = await readSummary(page);
  assert(!s.prMarks && s.lifts.find((lift) => lift.name === "Bench press")?.word === "Improved",
    "the bench beat last time without beating its best", JSON.stringify(s.lifts));
  assert(s.cards.length === 2 && /^Highlight: Getting started, /.test(s.cards[0].label),
    "starting out, an improvement that is not a record leaves the Highlight on the workouts done", JSON.stringify(s.cards));
  await page.keyboard.press("Escape");
  await waitForSummaryClosed();

  // ---- 7 — the toast still covers a save the screen cannot ----------------------
  phase("A save that cannot open the screen still reports itself");
  await seed(page, fixture());
  await enterLog(page);
  await logSet(page, "ex2", 1, 15, 10, 1);
  // Strip the host so openSessionSummary has nothing to open, the way a
  // stripped shell or an older cached index.html would leave it.
  await page.evaluate(() => document.querySelector("#sessionSummary")?.remove());
  await finishEarly(page);
  const fallback = await page.evaluate(() => {
    return {
      toast: document.querySelector("#toast")?.textContent?.trim() || "",
      logged: (JSON.parse(localStorage.getItem("repforge_v1") || "{}").log || []).length,
    };
  });
  assert(fallback.logged === 1, "the session is saved either way", JSON.stringify(fallback));
  assert(/saved/i.test(fallback.toast), "the toast stands in for the screen", fallback.toast);

  // ---- 8 — durable rows are not the same as a settled finish -------------------
  phase("Deferred finalization keeps the workout in recovery");
  await seed(page, fixture());
  await enterLog(page);
  await logSet(page, "ex2", 1, 15, 10, 1);
  await openEarlyFinish(page);
  await page.evaluate((draftKey) => {
    const before = window.__repforgeWorkoutDraft.current();
    const originalRemoveItem = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (String(key).startsWith(`${draftKey}:closing:`)) throw new Error("injected closing-marker failure");
      return originalRemoveItem.apply(this, arguments);
    };
    window.__restoreFinishFault = () => { Storage.prototype.removeItem = originalRemoveItem; };
    window.__deferredFinishBefore = before;
  }, DRAFT);
  await page.locator("#sessionEarlyConfirm").click();
  await page.waitForFunction(() => window.__repforgeLastWorkoutFinish != null, undefined, { timeout: 15000 });
  const deferredFinish = await page.evaluate(async (draftKey) => {
    const result = await window.__repforgeLastWorkoutFinish;
    window.__restoreFinishFault?.();
    return {
      result,
      beforeId: window.__deferredFinishBefore?.draftId || null,
      activeId: window.__repforgeWorkoutDraft.current()?.draftId || null,
      recoveryVisible: !document.querySelector("#draftRecovery")?.classList.contains("hidden"),
      summaryVisible: !document.querySelector("#sessionSummary")?.classList.contains("hidden"),
      logLength: window.__repforgeWorkoutDraft.state().log.length,
      closingKeys: Object.keys(localStorage).filter((key) => key.startsWith(`${draftKey}:closing:`)),
    };
  }, DRAFT);
  assert(deferredFinish.result?.kind === "deferred_pending" &&
    deferredFinish.result?.committed === false && deferredFinish.result?.settled === false &&
    deferredFinish.result?.finalizationPending === true,
  "closing-marker failure returns an unsettled durable outcome", JSON.stringify(deferredFinish));
  assert(deferredFinish.activeId === deferredFinish.beforeId && deferredFinish.recoveryVisible &&
    !deferredFinish.summaryVisible && deferredFinish.logLength === 1 && deferredFinish.closingKeys.length === 1,
  "an unsettled finish keeps the active workout and recovery UI instead of completing the workflow",
  JSON.stringify(deferredFinish));

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  const recoveredClose = await page.evaluate((draftKey) => ({
    logLength: window.__repforgeWorkoutDraft.state().log.length,
    closingKeys: Object.keys(localStorage).filter((key) => key.startsWith(`${draftKey}:closing:`)),
  }), DRAFT);
  assert(recoveredClose.logLength === 1 && recoveredClose.closingKeys.length === 0,
    "boot clears a closing marker whose transaction and journal already settled",
    JSON.stringify(recoveredClose));

  // ---- 9 — failure to create the closing marker is unfinished recovery -------
  phase("A closing marker creation failure retains its replay witness");
  await seed(page, fixture());
  await enterLog(page);
  await logSet(page, "ex2", 1, 15, 10, 1);
  await openEarlyFinish(page);
  await page.evaluate((draftKey) => {
    const before = window.__repforgeWorkoutDraft.current();
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key) {
      if (String(key).startsWith(`${draftKey}:closing:`)) throw new Error("injected closing-marker creation failure");
      return originalSetItem.apply(this, arguments);
    };
    window.__restoreFinishFault = () => { Storage.prototype.setItem = originalSetItem; };
    window.__deferredFinishBefore = before;
  }, DRAFT);
  await page.locator("#sessionEarlyConfirm").click();
  await page.waitForFunction(() => window.__repforgeLastWorkoutFinish != null, undefined, { timeout: 15000 });
  const closeCreationFailure = await page.evaluate(async (draftKey) => {
    const result = await window.__repforgeLastWorkoutFinish;
    window.__restoreFinishFault?.();
    return {
      result,
      beforeId: window.__deferredFinishBefore?.draftId || null,
      activeId: window.__repforgeWorkoutDraft.current()?.draftId || null,
      recoveryVisible: !document.querySelector("#draftRecovery")?.classList.contains("hidden"),
      summaryVisible: !document.querySelector("#sessionSummary")?.classList.contains("hidden"),
      pendingKeys: Object.keys(localStorage).filter((key) => key.startsWith("repforge_pending_v1:")),
    };
  }, DRAFT);
  assert(closeCreationFailure.result?.kind === "deferred_pending" &&
    closeCreationFailure.result?.settled === false && closeCreationFailure.result?.rejected === false &&
    closeCreationFailure.result?.pendingJournalCleanup === true && closeCreationFailure.pendingKeys.length === 1,
  "closing-marker creation failure reports the retained WAL as unfinished recovery",
  JSON.stringify(closeCreationFailure));
  assert(closeCreationFailure.activeId === closeCreationFailure.beforeId &&
    closeCreationFailure.recoveryVisible && !closeCreationFailure.summaryVisible,
  "the workout remains recoverable while closing-marker creation is blocked",
  JSON.stringify(closeCreationFailure));

  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  const replayedClose = await page.evaluate((draftKey) => ({
    logLength: window.__repforgeWorkoutDraft.state().log.length,
    draft: window.__repforgeWorkoutDraft.current(),
    artifacts: Object.keys(localStorage).filter((key) =>
      key.startsWith("repforge_pending_v1:") || key.startsWith(`${draftKey}:closing:`)),
  }), DRAFT);
  assert(replayedClose.logLength === 1 && replayedClose.draft === null && replayedClose.artifacts.length === 0,
    "boot replays the retained workout finish and drains its transaction artifacts",
    JSON.stringify(replayedClose));

  // ---- 10 — an adaptive program ends each lift on the engine's next target ------
  phase("A generated program ends each lift on the engine's next target");
  {
    await seed(page, { settings: fixture().settings, program: [], log: [], programHistory: [] });
    const generated = await installGeneratedProgram(page, {});
    const dayA = generated.program[0].day;
    const lifts = generated.program.filter((row) => row.day === dayA && isWeightRepsSlot(definitionSlot(generated.programMeta, row)));
    const past = isoDaysAgo(7);
    const log = lifts.flatMap((row) => [1, 2].map((set) => metricLogRow(generated.programMeta, row, {
      session: `${past}_${dayA}_seed`, date: past, day: dayA, set, load: 50, reps: row.min, rir: 1 })));
    // The block began two weeks ago, so last week's session is comparable history.
    await seed(page, { ...generated, programMeta: { ...generated.programMeta, started: isoDaysAgo(14) }, log });
    await page.evaluate((day) => window.__repforgeEnterWorkout({ day }), dayA);
    await page.waitForSelector("#workoutShell:not(.hidden)", { timeout: 5000 });
    const [first, second] = lifts;
    await logSet(page, first.id, 1, 52.5, first.min, 1);
    await logSet(page, second.id, 1, 50, second.min + 1, 1);
    await finishEarly(page);
    await page.waitForSelector("#sessionSummary:not(.hidden)", { timeout: 8000 });
    const adaptive = await page.evaluate(() => {
      const body = document.querySelector("#sessionSummaryBody");
      const P = window.__repforgeProgression;
      return {
        groups: body.querySelectorAll(".sum-grp").length,
        targets: [...body.querySelectorAll(".sum-grp__next[data-parity-target]")].map((n) => ({
          text: n.textContent.trim(), id: n.dataset.parityTarget, load: P.recommendation(P.programSlot(n.dataset.parityTarget)).load,
        })),
      };
    });
    assert(adaptive.groups === 2 && adaptive.targets.length === 2 &&
      adaptive.targets.map((n) => n.id).sort().join() === [first.id, second.id].sort().join(),
    "each lift of an adaptive session is a group ending on a next target", JSON.stringify(adaptive));
    assert(adaptive.targets.every((n) => n.load != null && n.text.includes(String(n.load))),
      "every next target is the engine's recommendation() load for that lift", JSON.stringify(adaptive.targets));
    await page.keyboard.press("Escape");
    await page.locator("#sessionSummary").waitFor({ state: "hidden" });
  }

  // ---- 8 — Settings says what the browser says about durability ----------------
  // ---- Packet E — a backup the lifter does not have to remember ----------------
  // The finish screen offers one quiet "save a backup copy" once three saved sessions and seven days have passed since
  // the later of the last backup and the last "Not now". The tap is Settings' Export backup JSON: the same file, to the
  // system share sheet where files can be shared and as a download otherwise. "Not now" holds until the rule fires again.
  phase("The finish screen offers a backup copy once one is due");
  {
    const UI = "repforge_ui_v1";
    const curl = (date) => history(date, [["ex2", "Dumbbell curl", 1, 10, 8, 1, "Biceps", ""]]);
    const daysAgoIso = (n) => new Date(Date.now() - n * 86400000).toISOString();
    const setUi = (value) => page.evaluate(([k, v]) => v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)), [UI, value]);
    const finishCurl = async () => {
      await enterLog(page);
      await logSet(page, "ex2", 1, 12.5, 10, 1);
      await finishEarly(page);
      await page.waitForSelector("#sessionSummary:not(.hidden)", { timeout: 8000 });
    };
    const readCue = () => page.evaluate(() => {
      const cue = document.querySelector("#sumBackup"), save = document.querySelector("#sumBackupSave"), dismiss = document.querySelector("#sumBackupDismiss");
      const box = (el) => { const r = el?.getBoundingClientRect(); return r ? Math.round(r.height) : 0; };
      return { shown: !!cue && !cue.hidden && cue.getClientRects().length > 0, text: cue?.querySelector(".sum-backup__text")?.textContent.trim() || "",
        save: save?.textContent.trim() || "", dismiss: dismiss?.textContent.trim() || "", saveH: box(save), dismissH: box(dismiss),
        beforeActions: !!cue && !!document.querySelector(".sum-actions") && !!(cue.compareDocumentPosition(document.querySelector(".sum-actions")) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    const stored = () => page.evaluate(([k, u]) => ({ lastExport: JSON.parse(localStorage.getItem(k)).settings.lastExport,
      dismissed: (JSON.parse(localStorage.getItem(u) || "{}") || {}).backupCueDismissedAt ?? null }), [KEY, UI]);
    const closeSummary = async () => {
      await page.click("#sumDone");
      await page.waitForSelector("#sessionSummary.hidden", { state: "attached", timeout: 5000 });
    };

    // Two earlier sessions, ten and five days back, never backed up: the third saved session makes a copy due.
    await setUi(null);
    await seed(page, fixture({ log: [...curl(isoDaysAgo(10)), ...curl(isoDaysAgo(5))] }));
    await page.evaluate(() => {
      window.__sharedBackup = null;
      Object.defineProperty(navigator, "canShare", { configurable: true, value: (data) => Array.isArray(data?.files) && data.files.length === 1 });
      Object.defineProperty(navigator, "share", { configurable: true, value: async (data) => {
        const file = data.files[0];
        window.__sharedBackup = { name: file.name, type: file.type, text: await file.text(), title: data.title };
      } });
    });
    await finishCurl();
    let cue = await readCue();
    assert(cue.shown && cue.text === "Your training history is saved only on this device." &&
      cue.save === "Save a backup copy" && cue.dismiss === "Not now",
      "a third saved session with no backup yet offers a backup copy on the finish screen", JSON.stringify(cue));
    assert(cue.beforeActions && cue.saveH >= 44 && cue.dismissH >= 44,
      "the cue sits in the report above Share and Done, and both of its actions are full targets", JSON.stringify(cue));
    await page.click("#sumBackupSave");
    await page.waitForFunction(() => !!window.__sharedBackup, undefined, { timeout: 5000 });
    // #829: the stub records the file inside the share call, but the backup time is committed only after the share
    // resolves. Read storage once that export has settled.
    await page.evaluate(() => window.__repforgeStorage.backupExportSettled());
    const shared = await page.evaluate(() => window.__sharedBackup);
    const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
    let parsed = null;
    try { parsed = JSON.parse(shared.text); } catch {}
    assert(/^taurifer_backup_\d{4}-\d{2}-\d{2}\.json$/.test(shared.name) && shared.type === "application/json" &&
      parsed?.log?.length === saved.log.length && parsed?.programMeta?.id === saved.programMeta.id,
      "Save a backup copy hands the system share sheet the same backup file Settings exports", JSON.stringify({ name: shared.name, type: shared.type, rows: parsed?.log?.length }));
    assert(typeof saved.settings.lastExport === "string" && Date.now() - Date.parse(saved.settings.lastExport) < 60000,
      "the backup time is recorded where Settings reads it", saved.settings.lastExport);
    await page.waitForFunction(() => !document.querySelector("#sumBackupSave"), undefined, { timeout: 3000 }).catch(() => {});
    const after = await page.evaluate(() => ({ cue: !!document.querySelector("#sumBackupSave"),
      done: document.querySelector(".sum-backup__done")?.textContent.trim() || "", focus: document.activeElement?.classList.contains("sum-backup__done") }));
    assert(!after.cue && /^Last backup was \d{4}-\d{2}-\d{2}\.$/.test(after.done) && after.focus,
      "after the backup the cue gives way to when it was made, and focus stays on that line", JSON.stringify(after));
    await closeSummary();
    await page.click("#openSettings");
    await page.waitForSelector("#settings.view.active");
    const note = await page.evaluate(() => document.querySelector("#storageNote")?.textContent.trim() || "");
    assert(note.includes(after.done), "Settings shows when the last backup was made", note);

    // A backup two days old: the same three sessions offer nothing.
    await seed(page, (() => { const s = fixture({ log: [...curl(isoDaysAgo(10)), ...curl(isoDaysAgo(5))] }); s.settings.lastExport = daysAgoIso(2); return s; })());
    await finishCurl();
    cue = await readCue();
    assert(!cue.shown, "with a recent backup the finish screen offers none", JSON.stringify(cue));
    await closeSummary();

    // Without file sharing the tap downloads the same file.
    await seed(page, fixture({ log: [...curl(isoDaysAgo(10)), ...curl(isoDaysAgo(5))] }));
    await page.evaluate(() => Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false }));
    await finishCurl();
    const download = page.waitForEvent("download", { timeout: 5000 });
    await page.click("#sumBackupSave");
    const file = await download.catch(() => null);
    // The download path commits the backup time too; let it land before the next case reseeds storage.
    await page.evaluate(() => window.__repforgeStorage.backupExportSettled());
    assert(/^taurifer_backup_\d{4}-\d{2}-\d{2}\.json$/.test(file?.suggestedFilename() || ""),
      "where files cannot be shared the backup downloads", file?.suggestedFilename() || "no download");
    await closeSummary();

    // #817: a cancelled share sheet keeps the cue and records nothing; a share the browser refuses downloads instead.
    const stubShareError = (name) => page.evaluate((name) => {
      window.__cueProbe = { shares: 0, downloads: 0 };
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => { if (blob?.type === "application/json") window.__cueProbe.downloads++; return create(blob); };
      Object.defineProperty(navigator, "canShare", { configurable: true, value: (data) => Array.isArray(data?.files) });
      Object.defineProperty(navigator, "share", { configurable: true, value: async () => { window.__cueProbe.shares++; throw new DOMException("stub", name); } });
    }, name);
    await seed(page, fixture({ log: [...curl(isoDaysAgo(10)), ...curl(isoDaysAgo(5))] }));
    await stubShareError("AbortError");
    await finishCurl();
    await page.click("#sumBackupSave");
    await page.evaluate(() => window.__repforgeStorage.backupExportSettled());
    await page.evaluate(() => window.__repforgeStorage.flush());
    const cancelled = await page.evaluate((k) => ({ ...window.__cueProbe, lastExport: JSON.parse(localStorage.getItem(k)).settings.lastExport,
      cue: !!document.querySelector("#sumBackupSave"), enabled: document.querySelector("#sumBackupSave")?.disabled === false,
      done: !!document.querySelector(".sum-backup__done") }), KEY);
    assert(cancelled.shares === 1 && cancelled.downloads === 0 && cancelled.lastExport === "" && cancelled.cue && cancelled.enabled && !cancelled.done,
      "cancelling the share sheet keeps the cue, downloads nothing and records no backup", JSON.stringify(cancelled));
    await closeSummary();

    await seed(page, fixture({ log: [...curl(isoDaysAgo(10)), ...curl(isoDaysAgo(5))] }));
    await stubShareError("NotAllowedError");
    await finishCurl();
    const refusedDownload = page.waitForEvent("download", { timeout: 5000 });
    await page.click("#sumBackupSave");
    const refusedFile = await refusedDownload.catch(() => null);
    await page.evaluate(() => window.__repforgeStorage.backupExportSettled());
    const refused = await page.evaluate((k) => ({ ...window.__cueProbe, lastExport: JSON.parse(localStorage.getItem(k)).settings.lastExport,
      done: document.querySelector(".sum-backup__done")?.textContent.trim() || "" }), KEY);
    assert(!!refusedFile && refused.shares === 1 && !!refused.lastExport && /^Last backup was /.test(refused.done),
      "a share the browser refuses falls back to a download, and the cue reports the backup", JSON.stringify({ refused, file: refusedFile?.suggestedFilename() }));
    await closeSummary();

    // Not now: the cue goes, the choice stays on this device, and the next session does not bring it back.
    await setUi(null);
    await seed(page, fixture({ log: [...curl(isoDaysAgo(10)), ...curl(isoDaysAgo(5))] }));
    await finishCurl();
    await page.click("#sumBackupDismiss");
    const dismissed = await page.evaluate(() => ({ cue: !!document.querySelector("#sumBackup"), focus: document.activeElement?.id }));
    const prefs = await stored();
    assert(!dismissed.cue && dismissed.focus === "sumDone" && typeof prefs.dismissed === "string" && !prefs.lastExport,
      "Not now removes the cue, moves focus to Done and is kept in device preferences, not in the backup", JSON.stringify({ dismissed, prefs }));
    await closeSummary();
    await finishCurl();
    cue = await readCue();
    assert(!cue.shown, "the cue does not come back on the next session after Not now", JSON.stringify(cue));
    await closeSummary();

    // Once the rule fires again after a dismissal (three sessions and seven days since it), the cue returns.
    await setUi({ backupCueDismissedAt: daysAgoIso(12) });
    await seed(page, fixture({ log: [...curl(isoDaysAgo(10)), ...curl(isoDaysAgo(5))] }));
    await finishCurl();
    cue = await readCue();
    assert(cue.shown, "the cue returns when three sessions and seven days have passed since Not now", JSON.stringify(cue));
    await closeSummary();

    // Portuguese.
    await setUi(null);
    await seed(page, (() => { const s = fixture({ log: [...curl(isoDaysAgo(10)), ...curl(isoDaysAgo(5))] }); s.settings.lang = "pt"; return s; })());
    await finishCurl();
    cue = await readCue();
    assert(cue.shown && cue.text === "Seu histórico de treino fica salvo só neste dispositivo." &&
      cue.save === "Salvar uma cópia de backup" && cue.dismiss === "Agora não", "the cue reads in Portuguese", JSON.stringify(cue));
    await closeSummary();
    await setUi(null);
  }

  phase("Settings reports whether the browser keeps the data");
  const DURABILITY = {
    en: {
      kept: "This browser keeps Taurifer's data unless you clear it.",
      mayClear: "This browser may clear Taurifer's data if space runs low. Export a backup regularly.",
    },
    pt: {
      kept: "Este navegador mantém os dados do Taurifer, a menos que você os apague.",
      mayClear: "Este navegador pode apagar os dados do Taurifer se o espaço acabar. Exporte um backup com frequência.",
    },
  };
  for (const lang of ["en", "pt"]) {
    for (const persisted of [true, false]) {
      await setBrowserPersisted(page, persisted);
      const state = fixture();
      state.settings.lang = lang;
      await seed(page, state);
      await page.click("#openSettings");
      await page.waitForSelector("#settings.view.active");
      const want = persisted ? DURABILITY[lang].kept : DURABILITY[lang].mayClear;
      await page
        .waitForFunction((w) => document.querySelector("#storageNote")?.textContent.includes(w), want, { timeout: 3000 })
        .catch(() => {});
      const note = await page.evaluate(() => document.querySelector("#storageNote")?.textContent.trim() || "");
      const other = persisted ? DURABILITY[lang].mayClear : DURABILITY[lang].kept;
      assert(
        note.includes(want) && !note.includes(other),
        `Settings (${lang}) says the browser ${persisted ? "keeps" : "may clear"} the data`,
        note
      );
    }
  }
  // A browser with no storage API reads the same as one that will not promise.
  await page.evaluate(() => sessionStorage.removeItem("__persisted"));
  await page.addInitScript(() => {
    try { Object.defineProperty(navigator.storage, "persisted", { configurable: true, value: undefined }); } catch {}
  });
  await seed(page, fixture());
  await page.click("#openSettings");
  await page.waitForSelector("#settings.view.active");
  await page
    .waitForFunction((w) => document.querySelector("#storageNote")?.textContent.includes(w), DURABILITY.en.mayClear, { timeout: 3000 })
    .catch(() => {});
  const unavailable = await page.evaluate(() => document.querySelector("#storageNote")?.textContent.trim() || "");
  assert(unavailable.includes(DURABILITY.en.mayClear), "Settings still renders when persisted() is unavailable", unavailable);

  // The warning carries its remedy (refinement audit A2, 2026-11-01): with no backup yet, "Back up now" sits under the
  // note, opens Backup & export and puts focus on the backup; once a backup exists it is gone.
  {
    const fresh = fixture();
    delete fresh.settings.lastExport;
    await seed(page, fresh);
    await page.click("#openSettings");
    await page.waitForSelector("#settings.view.active");
    const shown = await page.evaluate(() => { const b = document.querySelector("#storageBackupNow"), r = b?.getBoundingClientRect();
      return { visible: !!b && !b.hidden && r.height > 0, text: b?.textContent.trim(), height: r ? Math.round(r.height) : 0 }; });
    assert(shown.visible && shown.text === "Back up now" && shown.height >= 44, "with no backup yet, the warning offers Back up now as a full target", JSON.stringify(shown));
    await page.click("#storageBackupNow");
    await page.waitForFunction(() => document.activeElement?.id === "exportJson", undefined, { timeout: 3000 }).catch(() => {});
    // The panel arrives by a smooth scroll: wait until it is in view rather than for a fixed time.
    await page.waitForFunction(() => { const r = document.querySelector("#dataBackupPanel").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, undefined, { timeout: 3000 }).catch(() => {});
    const opened = await page.evaluate(() => { const panel = document.querySelector("#dataBackupPanel"), r = panel.getBoundingClientRect();
      return { open: panel.classList.contains("is-open"), expanded: document.querySelector("#dataBackupRow").getAttribute("aria-expanded"),
        focus: document.activeElement?.id, inView: r.top >= 0 && r.bottom <= innerHeight }; });
    assert(opened.open && opened.expanded === "true" && opened.focus === "exportJson" && opened.inView,
      "Back up now opens Backup & export in view, with focus on the backup", JSON.stringify(opened));
    const done = fixture();
    done.settings.lastExport = "2026-08-30T10:00:00.000Z";
    await seed(page, done);
    await page.click("#openSettings");
    await page.waitForSelector("#settings.view.active");
    const gone = await page.evaluate(() => { const b = document.querySelector("#storageBackupNow"); return { hidden: !b || b.hidden || !b.getClientRects().length }; });
    assert(gone.hidden, "once a backup exists, the action is gone", JSON.stringify(gone));
  }

  assert(!errors.length, "no uncaught page errors", errors.slice(0, 3).join(" | "));

  await browser.close();
  console.log(`\nsession summary: ${results.passed} passed, ${results.failed} failed`);
  process.exit(results.failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
