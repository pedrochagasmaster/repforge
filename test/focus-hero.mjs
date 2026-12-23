#!/usr/bin/env node
/**
 * Focus hero, evidence line and visible logged sets (#523, #518, #517; owner direction A, 2026-10-28).
 *
 * On a generated adaptive program with no history:
 * - set 1 has no suggestion, and the evidence line says why (no logged effort yet) without a weight;
 * - after set 1 is logged, set 2's hero is the engine's target, and the evidence line names the set the engine anchored
 *   on (its load, reps and RIR as logged) and the reps and RIR the target aims at. The Why sheet opened from it names
 *   the same set, load and target. Hold, up and down each come from what was logged;
 * - the logged set shows in place on a tall phone, above the shelf and the rest tab;
 * - on a short phone the oldest logged rows fold when they do not fit, the disclosure counts exactly the rows it hides,
 *   opening it shows them and closing it folds them again; a few pixels of height change never refolds the table, and
 *   a keyboard-sized change does, without a render;
 * - the hero is the largest text on the card and never spills, at 200% text too;
 * - the line survives a reload, and reads in Portuguese from the Portuguese catalog.
 *
 * Every expected string comes from `window.RepForgeI18n.t(...)`; every number from the page or the engine hook.
 *
 * Run: REPFORGE_URL=http://localhost:8000/ node test/focus-hero.mjs
 */
import { readFileSync } from "node:fs";
import { chooseRepsLeft, launchChromium, openShelfField, waitForAppBoot } from "./browser.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const DATA = new URL("../plans/067/data/", import.meta.url);
const gym = JSON.parse(readFileSync(new URL("gym.json", DATA), "utf8"));
const observations = JSON.parse(readFileSync(new URL("programs.json", DATA), "utf8"));
const catalog = JSON.parse(readFileSync(new URL("app_file.json", DATA), "utf8"));
const WEIGHT = "2555c6f170d8805cafa6d16d3fdddbaa";
const REPS = "2555c6f170d88072bbf6d9ad3f16ea86";
const observedIds = [...new Set(Object.values(observations).flatMap((program) =>
  program.days.flatMap((day) => day.exercises.map((entry) => entry.exerciseId))))];
const REQUEST = {
  goal: "hypertrophy", experience: "intermediate", daysPerWeek: 4, timeCeilingMinutes: 90,
  gymProfile: { equipmentIds: gym.equipment.map((entry) => entry.equipmentId) },
  competencyAnswers: {
    pullups10: null, pullups5: null, pushups15: null, inclineBarbell10: null,
    overheadPress10: null, bodyweightDips10: null, benchPress10: null,
  },
  movementConfirmations: Object.fromEntries(observedIds.map((id) =>
    [id, [...catalog.exercises.find((entry) => entry.id === id).preconditions]])),
  emphasisMuscleIds: [], deprioritizedMuscleIds: [], excludedExerciseIds: [], excludedMuscleIds: [],
  preferredExerciseIds: [], split: "auto", periodization: "static", cycles: 7, deloadCycles: [],
};

let checks = 0;
function ok(condition, name, detail) {
  if (!condition) throw new Error(`✗ ${name}${detail === undefined ? "" : `\n    ${JSON.stringify(detail).slice(0, 2400)}`}`);
  checks++;
  console.log(`  ✓ ${name}`);
}

/** A generated program whose first weighted slot (load and reps, the most sets) is the one the suite trains. */
async function seed(page) {
  return page.evaluate(({ request, weight, reps }) => {
    const generated = window.RepForgeProgramCompiler.generateProgram(request, window.RepForgeExerciseCatalog.snapshot());
    const definition = generated.value;
    const target = definition.days.filter((day) => day.kind === "training").map((day) => ({ day, slot: day.slots[0] }))
      .filter(({ slot }) => JSON.stringify(slot.metricIds) === JSON.stringify([weight, reps]) &&
        slot.prescriptionsByCycle[0].sets.length >= 3)
      .sort((a, b) => b.slot.prescriptionsByCycle[0].sets.length - a.slot.prescriptionsByCycle[0].sets.length)[0];
    const baseProposal = window.__repforgeWorkoutDraft.state();
    baseProposal.settings.rirMode = "numeric";
    return window.__repforgeFinalizeProgramSetup({
      baseProposal,
      programDefinition: definition, name: "Focus hero proof", answers: {}, destination: "log", origin: "first-run",
      draftConfirmed: true, telemetryRoute: "recommend", entrySource: { route: "recommend", fingerprint: "focus-hero-523" },
    }).then(() => window.__repforgeStorage.flush()).then(() => {
      const program = JSON.parse(localStorage.getItem("repforge_v1") || "{}").program || [];
      const row = target && program.find((entry) => entry.slotId === target.slot.id);
      return row && { rowId: row.id, slotId: target.slot.id, sets: target.slot.prescriptionsByCycle[0].sets.length };
    });
  }, { request: REQUEST, weight: WEIGHT, reps: REPS });
}

async function open(browser, { width = 390, height = 844, lang = "en", text = "normal" } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: lang === "pt" ? "pt-BR" : "en-US" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error?.stack || error)));
  await page.clock.setFixedTime(new Date("2026-03-02T09:00:00.000Z"));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
  const target = await seed(page);
  if (!target) throw new Error("the generated program has no weighted first slot with three or more sets");
  if (text === "text200") await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.evaluate((id) => window.__repforgeGoToLogExercise(id), target.rowId);
  await page.waitForFunction((id) => document.querySelector("#workout.is-focus .exercise.is-current")?.dataset.ex === id,
    target.rowId, { timeout: 15000 });
  await settle(page);
  return { context, page, target, errors };
}

const settle = (page, ms = 300) => page.evaluate((n) => new Promise((done) => setTimeout(() => requestAnimationFrame(() => done()), n)), ms);

async function fillShelf(page, metricId, value) {
  const input = page.locator(`#workout .exercise.is-current .focus-shelf input[data-metric-id="${metricId}"]`);
  await input.waitFor({ state: "attached", timeout: 5000 });
  if (await input.getAttribute("aria-hidden") === "true")
    await openShelfField(page, `#workout .exercise.is-current .focus-shelf [data-shelf-field="metric_${metricId}"]`);
  await input.fill(String(value));
}

/** Log `ordinal` with these values; the rest it starts keeps running unless `stopRest`. */
async function logSet(page, slotId, ordinal, { load, reps, rir }, { stopRest = true } = {}) {
  await fillShelf(page, WEIGHT, load);
  await fillShelf(page, REPS, reps);
  const rirInput = page.locator(`#workout .exercise.is-current .focus-shelf input[data-k="${slotId}_${ordinal}_rir"]`);
  if (await rirInput.getAttribute("aria-hidden") === "true")
    await page.locator('#workout .exercise.is-current .focus-shelf [data-shelf-field="rir"]').click();
  await chooseRepsLeft(page, String(rir));
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  await page.locator(`#workout .exercise.is-current [data-save="${slotId}_${ordinal}"]`).click();
  await page.waitForFunction(({ slotId, ordinal }) => {
    const exercise = window.__repforgeWorkoutDraft.current()?.exercises?.[slotId];
    const setId = exercise?.setOrder?.find((id) => exercise.sets[id].ordinal === ordinal);
    return typeof exercise?.sets?.[setId]?.completion === "object";
  }, { slotId, ordinal }, { timeout: 15000 });
  if (stopRest) {
    const resting = await page.waitForFunction(() => window.__repforgeRest.state().active, undefined, { timeout: 3000 }).then(() => true, () => false);
    if (resting) {
      await page.evaluate(() => RestDialUi.stopRest());
      await page.waitForFunction(() => !window.__repforgeRest.state().active, undefined, { timeout: 10000 });
    }
  } else await page.waitForSelector("#restTab", { timeout: 10000 });
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))));
  await settle(page);
}

/** What the live card shows, measured in the page. */
function readCard() {
  const card = document.querySelector("#workout .exercise--focus.is-current");
  if (!card) return { error: "no live Focus card" };
  const context = card.querySelector(".fcard__context"), shelf = card.querySelector(".focus-shelf");
  const tab = card.querySelector(".resttab");
  const windowTop = context.getBoundingClientRect().top;
  const windowBottom = Math.min(context.getBoundingClientRect().bottom, shelf.getBoundingClientRect().top,
    tab && tab.getClientRects().length ? tab.getBoundingClientRect().top : Infinity);
  const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; };
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= windowTop - 0.5 && r.bottom <= windowBottom + 0.5; };
  const l1 = card.querySelector(".fx-cue__l1"), evidence = card.querySelector(".fx-cue__evidence");
  const more = card.querySelector(".ledger__more");
  const done = [...card.querySelectorAll(".ledger__rows > [data-ldone]")];
  const open = card.querySelector(".ledgerline--open");
  const sizes = [...card.querySelectorAll(".fcard__context *")].filter((el) => el.childElementCount === 0 && el.textContent.trim() && el.getClientRects().length)
    .map((el) => parseFloat(getComputedStyle(el).fontSize));
  return {
    layout: { context: box(context), shelf: box(shelf), header: box(document.querySelector(".wo-head")),
      fields: [...shelf.querySelectorAll(".shelf__field")].map(el => ({ text: el.textContent.trim(), height: el.getBoundingClientRect().height,
        label: getComputedStyle(el.querySelector(".shelf__lab")).fontSize, line: getComputedStyle(el.querySelector(".shelf__lab")).lineHeight })) },
    l1: l1?.textContent.replace(/\s+/g, " ").trim() || "",
    l1Size: l1 ? parseFloat(getComputedStyle(l1).fontSize) : 0,
    largest: Math.max(...sizes),
    marks: [...card.querySelectorAll(".fx-cue__l1 .fx-cue__mark .verdictmark")].map((el) => el.className.replace(/.*verdictmark--/, "")),
    markColumn: !!card.querySelector(".fx-cue > .fx-cue__mark"),
    evidence: evidence ? evidence.cloneNode(true) : null,
    evidenceText: (() => {
      if (!evidence) return "";
      const copy = evidence.cloneNode(true);
      copy.querySelector(".fx-cue__why")?.remove();
      return copy.textContent.replace(/\s+/g, " ").trim();
    })(),
    why: evidence?.querySelector("[data-why]")?.textContent.trim() || "",
    figs: evidence ? [...evidence.querySelectorAll(".fx-cue__fig")].map((el) => el.textContent.trim()) : [],
    // Anything drawn in the context region, down to the open set, that meets the rest tab's box at rest scroll. The card
    // scrolls behind the shelf and the tab (owner, 2026-11-19), so what follows the open set (upcoming sets, Next) may
    // pass behind the tab; the hero, the evidence line, the logged rows and the open set never meet it.
    underTab: (() => {
      if (!tab || !tab.getClientRects().length) return [];
      const t = tab.getBoundingClientRect();
      const openFoot = context.querySelector(".ledgerline--open")?.getBoundingClientRect().bottom ?? Infinity;
      // Only what the region draws counts: each element clipped to the region's box (it scrolls and clips its content).
      const c = context.getBoundingClientRect();
      return [...context.querySelectorAll("*")].filter((el) => !el.childElementCount && el.getClientRects().length
        && el.getBoundingClientRect().top < openFoot - 0.5).filter((el) => {
        const r = el.getBoundingClientRect(), top = Math.max(r.top, c.top), bottom = Math.min(r.bottom, c.bottom);
        return bottom - top > 0.5 && r.width > 0 && r.left < t.right && r.right > t.left && top < t.bottom - 0.5 && bottom > t.top + 0.5;
      }).map((el) => el.textContent.trim().slice(0, 24) || el.className);
    })(),
    compact: card.classList.contains("is-hero-compact"),
    heroBox: l1 && box(l1),
    whyHeight: evidence?.querySelector("[data-why]")?.getBoundingClientRect().height || 0,
    spills: [l1, evidence, card.querySelector(".fx-cue__l2")].filter(Boolean).some((el) => el.scrollWidth > el.clientWidth + 1),
    done: done.map((row) => ({ hidden: row.hidden, inView: inView(row), text: row.textContent.replace(/\s+/g, " ").trim(), ...box(row) })),
    open: open && { inView: inView(open), ...box(open) },
    hero: l1 && { inView: inView(l1) },
    more: more && { hidden: more.hidden, expanded: more.getAttribute("aria-expanded"), text: more.textContent.replace(/\s+/g, " ").trim(),
      controls: more.getAttribute("aria-controls") },
    tab: !!(tab && tab.getClientRects().length),
  };
}
const card = async (page) => { const value = await page.evaluate(readCard); delete value.evidence; return value; };

/** The engine's own answer for set n, through the same hook the Why sheet's model reads. */
async function engineSet(page, rowId, n) {
  return page.evaluate(({ rowId, n }) => {
    const P = window.__repforgeProgression;
    const rec = P.recommendation(P.programSlot(rowId));
    const item = rec.targetSets.find((entry) => entry.prescription?.setIndex === n);
    const definitions = rec.metricDefinitions;
    const semantic = (field) => definitions.find((metric) => metric.id === field)?.semantic;
    const reps = item?.result?.targets?.[semantic("2555c6f170d88072bbf6d9ad3f16ea86")];
    return { status: rec.status, reasonCodes: rec.reasonCodes, itemStatus: item?.status, anchor: item?.result?.historyAnchor || null,
      load: item?.result?.targets?.[semantic("2555c6f170d8805cafa6d16d3fdddbaa")] ?? null,
      reps: typeof reps === "number" ? reps : reps?.min ?? null, rir: item?.prescription?.rir ?? null,
      projected: item?.result?.fatigue?.projectedCapacityKg ?? null };
  }, { rowId, n });
}

const t = (page, key, vars) => page.evaluate(({ key, vars }) => window.RepForgeI18n.t(key, vars), { key, vars });
const num = (v) => Number.isInteger(+v) ? String(+v) : String(+v);

/** The evidence line the facts call for, in the page's language, from the catalog strings. */
async function expectedEvidence(page, set, logged, engine) {
  const lang = await page.evaluate(() => window.RepForgeI18n.getLang());
  const local = (v) => lang === "pt" ? String(v).replace(".", ",") : String(v);
  const anchor = await t(page, "focus.evidence.session", { set, load: `${local(logged.load)} × ${logged.reps}`, rir: local(logged.rir) });
  const fatigued = set >= 1 && Number.isFinite(engine.projected) && Number.isFinite(engine.anchor?.capacityKg)
    && Math.abs(engine.projected - engine.anchor.capacityKg) > 0.25;
  const target = await t(page, fatigued ? "focus.evidence.target_fatigue" : "focus.evidence.target", { reps: engine.reps, rir: local(engine.rir) });
  return `${anchor} ${target}`;
}

const browser = await launchChromium();
try {
  console.log("Set 1 without history: no suggestion, and the line says why without a weight");
  const tall = await open(browser);
  {
    const { page, target } = tall;
    const engine = await engineSet(page, target.rowId, 1);
    ok(engine.status === "new" && engine.reasonCodes.includes("no_comparable_history") && engine.load == null,
      "the fixture's first set has no comparable history", engine);
    const now = await card(page);
    const expected = await t(page, "focus.evidence.floor");
    ok(now.l1 === await t(page, "focus.cue.find_weight"), "the hero finds an opening load", now.l1);
    ok(now.evidenceText === expected, "the evidence line gives the no-history reason from the catalog", now);
    ok(!now.figs.length, "with nothing performed, nothing in the line rides in Mono", now.figs);
    ok(!/\d+(?:[.,]\d+)?\s*kg/.test(now.evidenceText), "the no-suggestion line names no weight", now.evidenceText);
    ok(!now.marks.length && !now.markColumn, "a cue without a verdict has no mark and no reserved column", now);
    ok(now.l1Size === 34 && now.largest === 34, "the hero is 34px and the largest text on the card", now);
    await page.locator("#workout .exercise.is-current [data-ramp-bodyweight]").click();
    await page.locator("#sessionSheet.is-open").waitFor();
    ok(await page.locator("#sessionBodyweight").isVisible(), "the floor cue opens the existing Session bodyweight field");
    await page.locator("#sessionSheetClose").click();
    await page.locator("#sessionSheet").waitFor({state:"hidden"});
  }

  console.log("Set 2 after set 1: the engine's target, and the evidence the Why sheet names");
  {
    const { page, target } = tall;
    const logged = { load: 60, reps: 8, rir: 1 };
    await logSet(page, target.slotId, 1, logged);
    const engine = await engineSet(page, target.rowId, 2);
    ok(engine.itemStatus === "recommended" && engine.anchor?.source === "current_session" && engine.anchor.setIndex === 0,
      "set 2 is anchored on set 1 of this session", engine);
    const now = await card(page);
    const expected = await expectedEvidence(page, 1, logged, engine);
    ok(now.evidenceText === expected, "the evidence line names set 1 as logged and the engine's set-2 target", { now: now.evidenceText, expected });
    ok(now.l1.includes(num(engine.load)), "the hero carries the engine's load", { l1: now.l1, engine });
    ok(now.why === await t(page, "focus.evidence.why") && now.whyHeight >= 44, "the line ends in a Why? action with a 44px target", now);
    ok(now.marks.length === 1, "a verdict draws one inline mark", now.marks);
    ok(JSON.stringify(now.figs) === JSON.stringify([`${logged.load} × ${logged.reps}`]),
      "one quiet sentence: only the performed set rides in Mono", now.figs);
    ok(now.done.length === 1 && !now.done[0].hidden && now.done[0].inView && now.open?.inView,
      "on a tall phone the logged set and the open set both show, above the shelf", now);
    ok(now.more?.hidden === true, "nothing is folded, so the disclosure is not drawn", now.more);

    await page.locator("#workout .exercise.is-current [data-why]").click();
    await page.waitForSelector("#whySheet.is-open");
    await settle(page, 200);
    const sheet = await page.evaluate(() => [...document.querySelectorAll("#whyBody .whysheet__block")]
      .map((el) => ({ lead: el.getAttribute("data-lead"), text: el.querySelector(".whysheet__text")?.textContent.trim() || "" })));
    const anchorBlock = sheet.find((block) => block.lead === "engine-anchor")?.text || "";
    const targetBlock = sheet.find((block) => block.lead === "engine-target")?.text || "";
    ok(anchorBlock.includes(await t(page, "why.engine.anchor_session", { set: 1, load: num(engine.anchor.displayLoadKg),
      cap: num(Math.round(engine.anchor.capacityKg * 2) / 2), unit: "kg" })), "the Why sheet anchors on the same set and load", sheet);
    const expectedTarget = await t(page, `why.engine.target.${+engine.reps === 1 ? "one" : "other"}`, { rir: num(engine.rir), reps: engine.reps, load: num(engine.load), unit: "kg" });
    ok(targetBlock.includes(expectedTarget),
      "the Why sheet's target is the same reps and RIR as the line, at the hero's load", { targetBlock, engine });
    await page.click("#whyClose");
    await page.waitForSelector("#whySheet", { state: "hidden" });

    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await page.evaluate((id) => window.__repforgeGoToLogExercise(id), target.rowId);
    await page.waitForFunction((id) => document.querySelector("#workout.is-focus .exercise.is-current")?.dataset.ex === id, target.rowId, { timeout: 15000 });
    await settle(page);
    const again = await card(page);
    ok(again.evidenceText === expected && again.done.length === 1 && !again.done[0].hidden, "after a reload the same line and the logged set return", again);
  }

  console.log("Rest running: the logged set stays in view above the rest tab");
  {
    const { page, target } = tall;
    await logSet(page, target.slotId, 2, { load: 60, reps: 8, rir: 1 }, { stopRest: false });
    const now = await card(page);
    ok(now.tab && now.done.every((row) => !row.hidden && row.inView) && now.open?.inView, "with the rest running, both logged sets and the open set show above the tab", now);
    ok(!now.underTab.length, "nothing in the context region down to the open set meets the rest tab at rest scroll", now.underTab);
    ok(now.evidenceText.startsWith(await t(page, "focus.evidence.session", { set: 2, load: "60 × 8", rir: "1" })),
      "the rest does not suppress the line for the target just created", now.evidenceText);
  }

  console.log("Fit: a shorter window folds the oldest rows, a few pixels do not, the disclosure counts them");
  {
    const { page } = tall;
    const roomy = await card(page);
    await page.setViewportSize({ width: 390, height: 600 });
    await page.waitForFunction(() => document.querySelector("#workout .exercise.is-current .ledger__more")?.hidden === false, undefined, { timeout: 5000 })
      .catch(async () => { throw new Error(`no fold at 600: ${JSON.stringify(await card(page))}`); });
    await settle(page);
    const short = await card(page);
    const folded = short.done.filter((row) => row.hidden).length;
    ok(folded > 0 && short.done.slice(0, folded).every((row) => row.hidden) && short.open?.inView,
      "a keyboard-sized loss of height folds the oldest logged rows, without a render, and keeps the open set", short);
    ok(short.more.text === `${folded} ${await page.evaluate((n) => window.RepForgeI18n.tp(n, "earlier set"), folded)}` && short.more.expanded === "false",
      "the disclosure counts exactly the rows it folds", short.more);
    await page.setViewportSize({ width: 390, height: 608 });
    await settle(page, 400);
    ok((await card(page)).done.filter((row) => row.hidden).length === folded, "eight pixels back do not refold the table", await card(page));
    await page.locator("#workout .exercise.is-current [data-ledgermore]").click();
    await page.waitForFunction(() => document.querySelector("#workout .exercise.is-current [data-ledgermore]")?.getAttribute("aria-expanded") === "true");
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))));
    ok((await card(page)).done.every((row) => !row.hidden), "opening the disclosure shows every logged row", await card(page));
    await page.locator("#workout .exercise.is-current [data-ledgermore]").click();
    await page.waitForFunction(() => document.querySelector("#workout .exercise.is-current [data-ledgermore]")?.getAttribute("aria-expanded") === "false");
    await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))));
    await settle(page);
    ok((await card(page)).done.filter((row) => row.hidden).length === folded, "closing it folds the same rows again", await card(page));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector("#workout .exercise.is-current .ledger__more")?.hidden === true, undefined, { timeout: 5000 });
    const back = await card(page);
    ok(back.done.every((row) => !row.hidden && row.inView) && roomy.done.length === back.done.length, "the full height brings every logged row back", back);
    ok(!tall.errors.length, "no page errors on the tall phone", tall.errors);
  }
  await tall.context.close();

  console.log("Verdicts: hold, up and down each come from what was logged, and the line follows");
  {
    const seen = new Set();
    for (const logged of [{ load: 60, reps: 8, rir: 2 }, { load: 60, reps: 12, rir: 4 }, { load: 60, reps: 4, rir: 0 }]) {
      const run = await open(browser);
      await logSet(run.page, run.target.slotId, 1, logged);
      const engine = await engineSet(run.page, run.target.rowId, 2);
      const now = await card(run.page);
      const verdict = now.marks[0];
      seen.add(verdict);
      ok(now.evidenceText === await expectedEvidence(run.page, 1, logged, engine),
        `${logged.load} × ${logged.reps} at RIR ${logged.rir} draws ${verdict}, and its line names set 1 and the target`, { now: now.evidenceText, engine });
      ok(verdict === (engine.load > logged.load ? "up" : engine.load < logged.load ? "down" : "hold"), "the mark is the engine's move from set 1", { verdict, engine });
      await run.context.close();
    }
    ok(seen.has("hold") && seen.has("up") && seen.has("down"), "the three logged sets produce hold, up and down", [...seen]);
  }

  console.log("Portuguese short-phone geometry survives restoring the running workout");
  {
    const run = await open(browser, { width: 320, height: 568, lang: "pt" });
    await logSet(run.page, run.target.slotId, 1, { load: 60, reps: 8, rir: 2 }, { stopRest: false });
    await run.page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(run.page, { base: BASE });
    await run.page.evaluate(id => window.__repforgeGoToLogExercise(id), run.target.rowId);
    await settle(run.page);
    const restored = await card(run.page);
    ok(restored.hero?.inView && restored.open?.inView && restored.heroBox.bottom <= restored.open.top && !restored.underTab.length,
      "after reload the full Portuguese numeric caption leaves the hero and open set whole above rest", restored);
    await run.context.close();
  }

  console.log("320×568 with the rest running: the hero stays above the open set, the logged row folds first");
  for (const lang of ["en", "pt"]) {
    const run = await open(browser, { width: 320, height: 568, lang });
    await logSet(run.page, run.target.slotId, 1, { load: 60, reps: 8, rir: 2 }, { stopRest: false });
    const now = await card(run.page);
    ok(now.hero?.inView && now.open?.inView && now.heroBox.bottom <= now.open.top,
      `${lang}: the hero's first line is whole above the open set`, now);
    ok(now.done.every((row) => row.hidden) && now.more?.hidden === false, `${lang}: the logged row folded before the hero gave way`, now);
    ok(now.evidenceText.length > 0 && !now.underTab.length, `${lang}: the evidence line stays, and nothing meets the rest tab`, now);
    ok(!run.errors.length, `${lang}: no page errors at 320×568`, run.errors);
    await run.context.close();
  }

  console.log("200% text with the rest running: the hero stays where it fits, and is first above the open set where not");
  for (const [width, height, roomy] of [[390, 844, true], [320, 568, false]]) {
    const run = await open(browser, { width, height, text: "text200" });
    await logSet(run.page, run.target.slotId, 1, { load: 60, reps: 8, rir: 2 }, { stopRest: false });
    const now = await card(run.page);
    ok(now.open?.inView, `${width}×${height} at 200%: the open set is whole above the rest tab`, now);
    if (roomy) ok(now.hero?.inView && now.heroBox.bottom <= now.open.top, `${width}×${height} at 200%: the hero's first line shows at rest scroll above the open set`, now);
    else {
      // Where both cannot fit, scrolling the window up reaches the hero whole before anything else above the open set.
      const reached = await run.page.evaluate(() => {
        const card = document.querySelector("#workout .exercise--focus.is-current"), context = card.querySelector(".fcard__context");
        const lead = card.querySelector(".fx-cue__l1"), origin = context.getBoundingClientRect().top - context.scrollTop;
        const top = lead.getBoundingClientRect().top - origin;
        if (context.scrollTop <= top) return { already: true };
        context.scrollTop = Math.floor(top);
        const r = lead.getBoundingClientRect(), c = context.getBoundingClientRect();
        return { whole: r.top >= c.top - 0.5 && r.bottom <= c.bottom + 0.5 };
      });
      ok(reached.already || reached.whole, `${width}×${height} at 200%: scrolling up reaches the hero whole`, reached);
    }
    ok(!run.errors.length, `${width}×${height} at 200%: no page errors`, run.errors);
    await run.context.close();
  }

  console.log("Every no-suggestion cause the engine reports says its own reason");
  {
    const run = await open(browser);
    const { page, target } = run;
    const cases = [
      ["history", "start", ["no_comparable_history"], { history: [], currentSession: [] }],
      ["new", "start", ["no_comparable_history"], { history: [{ sessionId: "s", sets: [{ setIndex: 0, rir: null }] }], currentSession: [] }],
      ["mismatch", "start", ["no_comparable_history", "loading_convention_mismatch"], { history: [{ sessionId: "s", sets: [{ setIndex: 0, rir: 2 }] }], currentSession: [] }],
      ["range", "start", ["no_candidate_in_range"], null],
      ["range", "start", ["no_candidate_after_expansion"], null],
      ["unsupported", "manual", ["manual_prescription"], null],
      ["setup", "setup", ["configuration_required"], null],
      ["setup_execution", "setup", ["execution_context_required", "configuration_required"], null],
      ["setup_per_side", "setup", ["per_side_convention_required"], null],
      ["setup_bodyweight", "setup", ["bodyweight_required"], null],
      ["setup_bodyweight", "setup", ["historical_bodyweight_required"], null],
    ];
    for (const [key, kind, reasonCodes, inputs] of cases) {
      const said = await page.evaluate(({ id, kind, reasonCodes, inputs }) => window.__repforgeFocus.noSuggestion(id, {
        status: kind === "setup" ? "configuration_required" : kind === "manual" ? "manual" : "new", reasonCodes,
        targetSets: [{ prescription: { setIndex: 1 }, status: kind === "setup" ? "configuration_required" : "manual", result: { reasonCodes } }],
        progressionInputs: inputs || { history: [], currentSession: [] } }, 1, kind), { id: target.rowId, kind, reasonCodes, inputs });
      const expected = await t(page, `focus.evidence.none_${key}`, { what: await t(page, "focus.evidence.what_rir"), min: await page.evaluate((id) => window.__repforgeProgression.programSlot(id).min, target.rowId),
        max: await page.evaluate((id) => window.__repforgeProgression.programSlot(id).max, target.rowId) });
      ok(said?.key === key && said.text === expected && !/\d+(?:[.,]\d+)?\s*kg/.test(said.text), `${reasonCodes.join(" + ")} (${kind}) says ${key}`, said);
    }
    // Owner report 2026-11-03 (C): set 1 logged at RIR 0, set 2 declined, and the cue said "a different loading setup
    // … log RIR and it suggests the next one". A later set says its own reason, never the first set's, and "mismatch" only
    // when the engine reports one; declined with a comparable RIR set above, it says those sets couldn't be used and promises
    // nothing (owner wording, 2026-11-04), and a genuinely unsupported target keeps its own line.
    const live = { history: [], currentSession: [{ setIndex: 0, rir: 0 }] };
    const laterCases = [
      ["unused", ["no_comparable_history"], live, "declined with a logged RIR set above"],
      ["unsupported", ["manual_prescription"], live, "the first set's no-history reason does not leak into the second"],
      ["mismatch", ["no_comparable_history", "loading_convention_mismatch"], live, "a real loading-convention mismatch"],
      ["new", ["no_comparable_history"], { history: [], currentSession: [{ setIndex: 0, rir: null }] }, "a set above without RIR"],
    ];
    for (const [key, ownCodes, inputs, why] of laterCases) {
      const said = await page.evaluate(({ id, ownCodes, inputs }) => window.__repforgeFocus.noSuggestion(id, {
        status: "new", reasonCodes: ["no_comparable_history"],
        targetSets: [{ prescription: { setIndex: 1 }, status: "manual", result: { reasonCodes: ["no_comparable_history"] } },
          { prescription: { setIndex: 2 }, status: "manual", result: { reasonCodes: ownCodes } }],
        progressionInputs: inputs }, 2, "start"), { id: target.rowId, ownCodes, inputs });
      const expected = await t(page, `focus.evidence.none_${key}`, { what: await t(page, "focus.evidence.what_rir"), min: await page.evaluate((id) => window.__repforgeProgression.programSlot(id).min, target.rowId),
        max: await page.evaluate((id) => window.__repforgeProgression.programSlot(id).max, target.rowId) });
      ok(said?.key === key && said.text === expected, `set 2, ${why}: says ${key}`, said);
    }
    await run.context.close();
  }

  console.log("Short phone with many logged sets, 200% text, Portuguese");
  {
    const run = await open(browser, { width: 320, height: 568, lang: "pt", text: "text200" });
    const { page, target } = run;
    ok((await card(page)).evidenceText === await t(page, "focus.evidence.floor"), "the Portuguese no-history reason comes from the Portuguese catalog");
    for (let n = 1; n < target.sets; n++) await logSet(page, target.slotId, n, { load: 60, reps: 8, rir: 1 }, { stopRest: n < target.sets - 1 });
    const engine = await engineSet(page, target.rowId, target.sets);
    const now = await card(page);
    const folded = now.done.filter((row) => row.hidden).length;
    ok(await page.evaluate(() => window.RepForgeI18n.getLang()) === "pt", "the run reads in Portuguese");
    ok(now.evidenceText === await expectedEvidence(page, target.sets - 1, { load: 60, reps: 8, rir: 1 }, engine), "the Portuguese line comes from the Portuguese catalog", now.evidenceText);
    ok(now.l1Size <= 35.2 && !now.spills, "the hero stays at the large-text cap and nothing spills sideways", now);
    ok(!now.underTab.length, "at 200% nothing in the context region down to the open set meets the rest tab", now.underTab);
    ok(folded > 0 && now.open?.inView && now.more?.hidden === false, "the logged rows that do not fit fold, and the open set stays whole", now);
    ok(now.more.text === `${folded} ${await page.evaluate((n) => window.RepForgeI18n.tp(n, "earlier set"), folded)}`, "the Portuguese disclosure counts what it folds", now.more);
    ok(!run.errors.length, "no page errors on the short phone", run.errors);
    await run.context.close();
  }
} finally {
  await browser.close();
}
console.log(`focus hero: ${checks} checks pass`);
