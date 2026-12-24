#!/usr/bin/env node
/**
 * Plan 067: the Why sheet tells the truth about an adaptive recommendation.
 *
 * The old RT-01/RT-02/RT-05 audit fixtures described the retired strategy
 * engine (percent/minJump load arithmetic, `rec.strategy`, flat program
 * rows). On a canonical generated program the Why sheet is built by
 * `engineWhyModel`/`engineWhyRows` in why-sheet.js straight from
 * `recommendation()`'s own facts (`result.historyAnchor`,
 * `result.loadingAssumptions`, `result.targets`) — there is no load
 * arithmetic left in the sheet to re-derive and check (RT-02's subject),
 * so RT-02 is retired outright rather than migrated.
 *
 * RT-01 and RT-05 still describe real product guarantees and are migrated
 * onto a real generated program (the same request `adaptive-workout-browser.mjs`
 * uses) with one logged session of history:
 * - RT-01 the performed sentence in the "What you showed" block names each
 *   set's own load; a mixed-load session never prints one shared load.
 * - RT-05 the Why headline is exactly the Focus cue shown on the card the
 *   sheet was opened from, before any set is logged this session and after
 *   logging set 1 moves the cue.
 *
 * New: the sheet also names the anchor, the target (with RIR and reps), and
 * the load step — the three facts `engineWhyRows` reports — each checked
 * against `window.RepForgeI18n.t(...)`, never a hardcoded English string.
 *
 * Run: REPFORGE_URL=http://localhost:8000/ node test/why-sheet.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { cases as standingCases } from "./fixtures/engine-standing.mjs";
import { chooseRepsLeft, launchChromium, openShelfField, waitForAppBoot } from "./browser.mjs";
import { seed as seedHistory } from "../tools/ui-screens/session.mjs";
import { installGeneratedProgram, definitionSlot, isWeightRepsSlot, metricLogRow } from "./fixtures/history-metric-rows.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";
import { openActions, exerciseAction, finishEarly as finishRampSession } from "./fixtures/focus-workout.mjs";
import { openCatalogState } from "./fixtures/catalog-state.mjs";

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

/** The same plain-number formatting `fmtPlain`/`fmt` apply in app.js: an
 *  integer prints bare, anything else to two decimals with trailing zeros
 *  trimmed. `fmt`/`fmtLoad` are not exposed on `window`, so this is a local
 *  equivalent for the English, kg-unit case this suite runs in — the i18n
 *  *text* itself still always comes from `window.RepForgeI18n.t(...)`. */
function fmtNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

const results = { passed: 0, failed: 0 };
function assert(cond, name, detail) {
  if (cond) { results.passed++; console.log(`  ✓ ${name}`); }
  else { results.failed++; console.log(`  ✗ ${name}`); if (detail != null) console.log(`    ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 2000)}`); }
}

/* One word for effort (CONTEXT.md "Reps left"): the Why sheet and the
 * recommendation copy beside the logging shelf name the quantity the way the
 * shelf does, "reps left" / "sobrando". RIR stays a glossary word. */
const OTHER_EFFORT_WORD = { en: /\bRIR\b|in reserve/i, pt: /\bRIR\b|reserva/i };
const effortWordLeaks = (lang, text) => OTHER_EFFORT_WORD[lang].test(String(text).replace(/\{\w+\}/g, ""));
for (const lang of ["en", "pt"]) {
  const dict = JSON.parse(readFileSync(new URL(`../i18n-${lang}.json`, import.meta.url), "utf8"));
  const leaks = Object.keys(dict).filter((key) => /^(why|rec)\./.test(key) && effortWordLeaks(lang, dict[key]));
  assert(leaks.length === 0, `one effort word: no ${lang.toUpperCase()} Why or recommendation string names RIR or reserve`, leaks);
}

/* A count of one reads in the singular ("1 rep", not "1 reps"): each Why
 * string that puts a count before a noun has .one/.other forms and app.js
 * picks the form, as #814 did for the anchor sentence. */
const COUNTED_WHY = ["why.performed", "why.performed_effort", "why.engine.target", "why.engine.target_norir"];
const SINGULAR_NOUN = { en: /\b1 rep\b/, pt: /\b1 (rep|repetição)\b/ };
const PLURAL_AFTER_ONE = { en: /\b1 reps\b/, pt: /\b1 (reps|repetições)\b/ };
for (const lang of ["en", "pt"]) {
  const dict = JSON.parse(readFileSync(new URL(`../i18n-${lang}.json`, import.meta.url), "utf8"));
  const fill = (text, n) => String(text || "").replace(/\{(reps|cap)\}/g, String(n)).replace(/\{\w+\}/g, "9");
  const wrong = COUNTED_WHY.filter((key) => key in dict || !(`${key}.one` in dict) || !(`${key}.other` in dict)
    || !SINGULAR_NOUN[lang].test(fill(dict[`${key}.one`], 1)) || PLURAL_AFTER_ONE[lang].test(fill(dict[`${key}.one`], 1))
    || !/\b2 (reps|repetições)\b/.test(fill(dict[`${key}.other`], 2)));
  assert(wrong.length === 0, `singular: every counted ${lang.toUpperCase()} Why string has a "1 rep" form and a plural form`, wrong);
}

async function seed(page, { ambiguousPerSideReview = false, knownModeNullConfigRequired = false } = {}) {
  return page.evaluate(({ request, weight, reps, ambiguousPerSideReview, knownModeNullConfigRequired }) => {
    const generated = window.RepForgeProgramCompiler.generateProgram(request, window.RepForgeExerciseCatalog.snapshot());
    let definition = generated.value;
    const target = definition.days.filter((day) => day.kind === "training").map((day) => ({ day, slot: day.slots[0] }))
      .find(({ slot }) => JSON.stringify(slot.metricIds) === JSON.stringify([weight, reps]) &&
        slot.prescriptionsByCycle[0].sets.length >= 2);
    const knownPerSide = definition.days.filter((day) => day.kind === "training").flatMap((day) =>
      day.slots.map((slot) => ({ day, slot }))).find(({ slot }) =>
      slot.executionMode === "bilateral" &&
      slot.metricDefinitions.some((metric) => metric.semantic === "loadPerSideKg") &&
      slot.metricDefinitions.some((metric) => metric.semantic === "repsPerSide"));
    let perSide = knownPerSide;
    if (ambiguousPerSideReview) {
      const hipHinge = definition.days.filter((day) => day.kind === "training").flatMap((day) =>
        day.slots.map((slot) => ({ day, slot }))).find(({ slot }) => (slot.movementPatternIds || []).includes("19e5c6f170d88068951fd7fffc03ed0d"));
      if (!hipHinge) throw new Error("generated recommendation has no lower B hip-hinge slot to swap in Review");
      const exerciseId = "3895c6f170d88002b51fdf96c7dc50e1";
      const exerciseCatalog = window.RepForgeExerciseCatalog.snapshot();
      const rawExercise = exerciseCatalog.exercises.find((entry) => entry.id === exerciseId);
      const laterality = (rawExercise?.laterality || []).map((id) => exerciseCatalog.uuidIndex?.[id]?.name).filter(Boolean);
      if (laterality.length !== 1 || laterality[0] !== "Asymmetrical") {
        throw new Error(`the Review-picked B-stance fixture is no longer catalog-ambiguous: ${JSON.stringify(laterality)}`);
      }
      const edited = window.RepForgeProgramReview.applyEdit(definition, {
        kind: "swap", slotId: hipHinge.slot.id, exerciseId,
      }, {
        compiler: window.RepForgeProgramCompiler, catalog: exerciseCatalog,
        metrics: window.RepForgeExerciseMetrics, ordinal: 1,
      });
      if (!edited.ok) throw new Error(`Review catalog swap refused the ambiguous B-stance movement: ${JSON.stringify(edited)}`);
      const checked = window.RepForgeProgramCompiler.validateProgramDefinition(edited.definition, exerciseCatalog, []);
      if (!checked.ok) throw new Error(`Review catalog swap produced an invalid canonical definition: ${JSON.stringify(checked.issues)}`);
      definition = edited.definition;
      perSide = definition.days.filter((day) => day.kind === "training").flatMap((day) =>
        day.slots.map((slot) => ({ day, slot }))).find(({ slot }) => slot.exerciseId === exerciseId);
      if (!perSide || perSide.slot.executionMode != null || perSide.slot.id === knownPerSide?.slot.id ||
        !perSide.slot.metricDefinitions.some((metric) => metric.semantic === "loadPerSideKg") ||
        !perSide.slot.metricDefinitions.some((metric) => metric.semantic === "repsPerSide")) {
        throw new Error("Review catalog-picked B-stance slot did not retain its unknown execution mode");
      }
    }
    if (knownModeNullConfigRequired) {
      const exerciseCatalog = window.RepForgeExerciseCatalog.snapshot();
      const rawExercise = exerciseCatalog.exercises.find((entry) => entry.id === knownPerSide?.slot.exerciseId);
      const laterality = (rawExercise?.laterality || []).map((id) => exerciseCatalog.uuidIndex?.[id]?.name).filter(Boolean);
      const hasKnownBilateralMode = laterality.includes("Bilateral") && !laterality.includes("Unilateral");
      if (!knownPerSide || !hasKnownBilateralMode || knownPerSide.slot.executionMode !== "bilateral") {
        throw new Error(`the known-laterality guard fixture is no longer a generated bilateral slot: ${JSON.stringify(laterality)}`);
      }
      // Model a persisted configuration-required prescription whose mode was
      // not stored, while the built-in catalog still establishes laterality.
      // The production recommendation adapter must keep this generic status
      // and must not add the missing-mode explanation.
      knownPerSide.slot.executionMode = null;
      for (const cycle of knownPerSide.slot.prescriptionsByCycle || []) {
        for (const set of cycle.sets || []) set.status = "configuration_required";
      }
      const checked = window.RepForgeProgramCompiler.validateProgramDefinition(definition, exerciseCatalog, []);
      if (!checked.ok) throw new Error(`known-laterality guard fixture is not a valid canonical definition: ${JSON.stringify(checked.issues)}`);
    }
    const baseProposal = window.__repforgeWorkoutDraft.state();
    baseProposal.settings.rirMode = "numeric";
    return window.__repforgeFinalizeProgramSetup({
      baseProposal,
      programDefinition: definition, name: "Why sheet proof", answers: {}, destination: "log", origin: "first-run",
      draftConfirmed: true, telemetryRoute: "recommend", entrySource: { route: "recommend", fingerprint: "why-sheet-067" },
    }).then(() => window.__repforgeStorage.flush()).then(() => {
      const program = JSON.parse(localStorage.getItem("repforge_v1") || "{}").program || [];
      const perSideRow = program.find((row) => row.slotId === perSide?.slot.id);
      const knownPerSideRow = program.find((row) => row.slotId === knownPerSide?.slot.id);
      return target && perSide && perSideRow && knownPerSide && knownPerSideRow && {
        day: target.day.name, slotId: target.slot.id, exerciseId: target.slot.exerciseId,
        perSide: { day: perSide.day.name, rowId: perSideRow.id, slotId: perSide.slot.id, exerciseId: perSide.slot.exerciseId },
        knownPerSide: { day: knownPerSide.day.name, rowId: knownPerSideRow.id, slotId: knownPerSide.slot.id,
          exerciseId: knownPerSide.slot.exerciseId },
      };
    });
  }, { request: REQUEST, weight: WEIGHT, reps: REPS, ambiguousPerSideReview, knownModeNullConfigRequired });
}

async function fillShelf(page, metricId, value) {
  const input = page.locator(`#workout .exercise.is-current .focus-shelf input[data-metric-id="${metricId}"]`);
  await input.waitFor({ state: "attached", timeout: 5000 });
  if (await input.getAttribute("aria-hidden") === "true")
    await openShelfField(page, `#workout .exercise.is-current .focus-shelf [data-shelf-field="metric_${metricId}"]`);
  await input.fill(String(value));
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
}

async function measureLargeTextTodayTarget(page, rowId) {
  const style = await page.addStyleTag({ content: "html { font-size: 32px !important; }" });
  try {
    await page.evaluate(() => new Promise(requestAnimationFrame));
    return await page.evaluate((id) => {
      const root = document.documentElement;
      const target = document.querySelector(`#todayDash .rxrow[data-exopen="${CSS.escape(id)}"] .rxrow__target`);
      if (!target) return null;
      const rect = target.getBoundingClientRect();
      const lineHeight = Number.parseFloat(getComputedStyle(target).lineHeight);
      return {
        language: window.RepForgeI18n.getLang(),
        viewport: root.clientWidth,
        document: root.scrollWidth,
        text: target.textContent.replace(/\s+/g, " ").trim(),
        left: rect.left,
        right: rect.right,
        width: target.clientWidth,
        scrollWidth: target.scrollWidth,
        height: target.scrollHeight,
        lineHeight,
      };
    }, rowId);
  } finally {
    await style.evaluate((node) => node.remove());
  }
}

async function logSet(page, slotId, ordinal, { load, reps, rir }) {
  if (load != null) await fillShelf(page, WEIGHT, load);
  if (reps != null) await fillShelf(page, REPS, reps);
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
  // A completed set arms the rest timer, which replaces the slot's `.fx-cue`
  // with a running-rest preview of the same cue (a different surface for the
  // same facts, not the one RT-05 is about). Skip it so the card's normal cue
  // is what's on screen right after a save.
  // The timer arms just after the completion lands (not every set rests):
  // give it a moment to start, and end it if it did.
  const resting = await page.waitForFunction(() => window.__repforgeRest.state().active,
    undefined, { timeout: 3000 }).then(() => true, () => false);
  if (resting) {
    await page.evaluate(() => RestDialUi.stopRest());
    await page.waitForFunction(() => !window.__repforgeRest.state().active, undefined, { timeout: 10000 });
  }
}

async function finishEarly(page) {
  await page.locator("#sessionSheetBtn").click();
  await page.locator("#sessionEarlyFinish").click();
  await page.locator("#sessionEarlyConfirm").click();
  await page.waitForFunction(() => document.querySelector("#sessionSummary")?.hidden === false, undefined, { timeout: 15000 });
  await page.locator("#sumDone").click();
  await page.waitForFunction(() => document.querySelector("#sessionSummary")?.hidden === true, undefined, { timeout: 10000 });
  await page.evaluate(() => window.__repforgeStorage?.flush?.());
}

async function settleMotion(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const animations = document.documentElement.getAnimations({ subtree: true })
      .filter((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

// The card re-renders as a logged set settles; read the cue in the same tick
// that finds it rendered, so a re-render between a wait and a read cannot
// hand back an empty cue.
async function focusCue(page) {
  const handle = await page.waitForFunction(() => {
    const card = document.querySelector("#workout .exercise.is-current");
    const cue = card?.querySelector(".fx-cue");
    const line1 = cue?.querySelector(".fx-cue__l1")?.textContent?.trim() || "";
    if (!line1) return null;
    return {
      line1,
      line2: cue?.querySelector(".fx-cue__l2")?.textContent?.trim() || "",
      mark: [...(cue?.querySelectorAll(".fx-cue__mark .verdictmark") || [])].map((el) => el.className.replace(/.*verdictmark--/, "")),
    };
  }, undefined, { timeout: 10000 });
  return handle.jsonValue();
}

async function openWhy(page, { todayExerciseId = null } = {}) {
  if (todayExerciseId) {
    await page.locator("#leaveWorkout").click();
    await page.locator(`#todayExList [data-row-menu="${todayExerciseId}"]`).focus();
    await page.keyboard.press("Enter");
    await page.locator('[data-menu-value="why"]').click();
  } else {
    await page.locator("#workout .exercise.is-current [data-why]").first().click();
  }
  await page.locator("#whySheet.is-open").waitFor();
  await page.waitForFunction(() => {
    const sheet = document.querySelector("#whySheet");
    return Boolean(sheet?.classList.contains("is-open") && !sheet.hidden &&
      ((document.querySelector("#whyTarget")?.textContent || "").trim().length > 0 ||
        document.querySelectorAll("#whyBody .whysheet__block").length > 0 ||
        (document.querySelector("#whyTitle")?.textContent || "").trim().length > 0));
  }, undefined, { timeout: 5000 });
  await settleMotion(page);
  return page.evaluate(() => ({
    target: document.querySelector("#whyTarget")?.textContent?.trim() || "",
    mark: [...document.querySelectorAll("#whyTarget .verdictmark")].map((el) => el.className.replace(/.*verdictmark--/, "")),
    blocks: [...document.querySelectorAll("#whyBody .whysheet__block")].map((el) => ({
      lead: el.getAttribute("data-lead"), text: [...el.querySelectorAll(".whysheet__text")].map(node => node.textContent.trim()).join(" "),
    })),
  }));
}

async function closeWhy(page) {
  await page.click("#whyClose");
  await page.locator("#whySheet").waitFor({ state: "hidden" });
}

/** The engine's own truth for the slot's current recommendation, read through
 *  the same test hook the Log tab and the Why sheet call — nothing re-derived. */
async function engineTruth(page, slotId) {
  return page.evaluate((id) => {
    const P = window.__repforgeProgression;
    const ex = P.programSlot(id);
    const rec = P.recommendation(ex);
    const definition = JSON.parse(localStorage.getItem("repforge_v1") || "{}").programMeta?.programDefinition;
    const slot = (definition?.days || []).flatMap((day) => day.slots || []).find((candidate) => candidate.id === ex?.slotId);
    return {
      status: rec.status, load: rec.load,
      engineStatus: rec.engineStatus, reason: rec.reason, reasonCodes: rec.reasonCodes,
      min: ex.min, max: ex.max, sets: ex.sets, executionMode: slot?.executionMode ?? null,
      historyAnchor: rec.historyAnchor, fatigue: rec.fatigue,
      loadingAssumptions: rec.loadingAssumptions, standing: rec.standing,
      resultStanding: rec.targetSets?.[0]?.result?.standing,
      metricDefinitions: rec.metricDefinitions,
      firstTargets: rec.targetSets?.[0]?.result?.targets || null,
      firstRir: rec.targetSets?.[0]?.prescription?.rir ?? null,
    };
  }, slotId);
}

/** Plan 087 S2: what every recommendation surface computes for a lift. Each surface (per-set suggestion, Today
 *  target, explanation rows, Why sheet) reads the recommendation's engine target sets, so `recommendation()` must
 *  return a `targetSets` array on every path: manual, no prescription for the cycle, and the engine's own result.
 *  `variant` reaches the two manual paths: a lift that matches no program slot, and a slot with no prescription
 *  in the current cycle (the program is restored before the call returns). */
const surfaceSnapshots = {};
async function recommendationSurfaces(page, id, label, variant = null) {
  const surfaces = await page.evaluate(({ id, variant }) => {
    const P = window.__repforgeProgression, programmed = P.programSlot(id);
    const ex = variant === "unmatched" ? { ...programmed, id: "plan087-unmatched", slotId: "plan087-unmatched" } : programmed;
    const meta = state.programMeta;
    if (variant === "no-cycle") {
      const definition = JSON.parse(JSON.stringify(meta.programDefinition));
      for (const day of definition.days) for (const slot of day.slots || [])
        if (slot.id === (ex.slotId || ex.id)) slot.prescriptionsByCycle = [];
      state.programMeta = { ...meta, programDefinition: definition };
    }
    try {
      const rec = P.recommendation(ex), draft = loadDraft(), prev = last(ex);
      return {
        status: rec.status, reason: rec.reason, load: rec.load, sets: ex.sets,
        targetSetsIsArray: Array.isArray(rec.targetSets), targetSetCount: rec.targetSets?.length ?? null,
        suggestions: Array.from({ length: ex.sets }, (_, i) => P.setSuggestion(ex, i + 1, rec, draft, prev.find(x => x.set === i + 1))),
        today: TodayUi.rxTargetText(ex, rec),
        explanation: P.explainRecommendation(ex).map(row => ({ ...row })),
        why: variant ? null : WhyUi.whySheetModel(ex),
      };
    } finally { state.programMeta = meta; }
  }, { id, variant });
  surfaceSnapshots[label] = surfaces;
  assert(surfaces.targetSetsIsArray, `P087-S2: recommendation() returns a targetSets array (${label})`, surfaces);
  const variantReason = { unmatched: "canonical_program_definition_required", "no-cycle": "cycle_prescription_unavailable" }[variant];
  if (variantReason) {
    assert(surfaces.status === "manual" && surfaces.reason === variantReason,
      `P087-S4: the ${variant} variant reaches the manual return it is named after (${label})`, surfaces);
  }
  if (surfaces.status === "manual") {
    assert(surfaces.explanation.length === 0 && surfaces.suggestions.every(s => s.load == null && s.reps == null && s.src === "manual"),
      `P087-S2: a manual recommendation explains nothing and suggests no values (${label})`, surfaces);
  }
  return surfaces;
}

/** i18n text for the block the engine's "anchor" fact produces, built the same
 *  way `engineWhyRows` builds it, from the engine's own truth values. */
async function expectedAnchorText(page, truth) {
  const anchor = truth.historyAnchor || {};
  const fatigue = truth.fatigue;
  const cap = Number.isFinite(anchor.capacityKg) ? fmtNum(Math.round(anchor.capacityKg * 2) / 2) : null;
  const displayLoad = fmtNum(anchor.displayLoadKg);
  const projected = fatigue?.projectedCapacityKg;
  const fatigueCap = Number.isFinite(projected) ? fmtNum(Math.round(projected * 2) / 2) : null;
  const showFatigue = Number.isFinite(projected) && Number.isFinite(anchor.capacityKg) && Math.abs(projected - anchor.capacityKg) > 0.25;
  return page.evaluate(({ anchor, cap, displayLoad, fatigueCap, showFatigue, unit }) => {
    const t = (k, v) => window.RepForgeI18n.t(k, v);
    let text = "";
    if (anchor.source === "current_session") {
      text = t("why.engine.anchor_session", { set: (anchor.setIndex ?? 0) + 1, load: displayLoad, cap, unit });
    } else if (cap) {
      const n = (anchor.sessionIds || []).length || 1;
      text = t(n === 1 ? "why.engine.anchor_history.one" : "why.engine.anchor_history.other", { n, load: displayLoad, cap, unit });
    }
    if (showFatigue) text += ` ${t("why.engine.fatigue", { cap: fatigueCap, unit })}`;
    return text;
  }, { anchor, cap, displayLoad, fatigueCap, showFatigue, unit: "kg" });
}

const Engine = createRequire(import.meta.url)("../progression-engine.js");
for (const { name, input } of standingCases) {
  const [prescriptions, ...rest] = structuredClone(input);
  const batch = [prescriptions[0], { ...prescriptions[0], id: "second", setIndex: 2 },
    { ...prescriptions[0], id: "different-load-model", setIndex: 3, loadingModel: { bodyweightCoefficient: 1 } },
    { ...prescriptions[0], id: "other-slot", slotId: "other-slot" }, prescriptions[0]];
  assert(JSON.stringify(Engine.recommendSets(batch, ...rest)) ===
    JSON.stringify(batch.map(p => Engine.recommendSets([p], ...rest)[0])),
    `P080: batched results equal independent prescriptions for ${name}`);
}
// Waits here use locator.waitFor, never page.waitForSelector: the latter also adopts an element handle into the page's
// main world after it finds the element, and on a loaded CI runner that step once stalled past its timeout with the
// card already visible. Nothing here uses the handle.
const browser = await launchChromium();
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error?.stack || error)));

  await page.clock.setFixedTime(new Date("2026-03-02T09:00:00.000Z"));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
  const target = await seed(page);
  if (!target) throw new Error("no weighted first slot with 2+ sets and generated per-side slot in the program");

  // S1: exercise the generated per-side slot in its own fresh device so
  // today's-row navigation cannot change which slot the adaptive proof starts.
  const perSideContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const perSidePage = await perSideContext.newPage();
  await perSidePage.clock.setFixedTime(new Date("2026-03-02T09:00:00.000Z"));
  await perSidePage.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(perSidePage, { base: BASE });
  const perSideProgram = await seed(perSidePage, { ambiguousPerSideReview: true });
  if (!perSideProgram) throw new Error("no generated or Review catalog-picked per-side slot in the program");

  // The generated bilateral slot has a known multiplier and no history, so it
  // stays a new pick-load state. The ambiguous B-stance target below is a real
  // Review catalog swap and needs the lifter to choose its execution mode.
  const knownPerSideTruth = await engineTruth(perSidePage, perSideProgram.knownPerSide.slotId);
  assert(knownPerSideTruth.status === "new" && knownPerSideTruth.reasonCodes?.includes("no_comparable_history") &&
    knownPerSideTruth.executionMode === "bilateral" && knownPerSideTruth.load == null,
    "P069-S3-WHY: generated known-bilateral per-side work has no-history pick-load behavior", knownPerSideTruth);

  await perSidePage.evaluate((id) => window.__repforgeGoToLogExercise(id), perSideProgram.knownPerSide.rowId);
  await perSidePage.locator("#workout.is-focus .exercise.is-current").waitFor({ timeout: 10000 });
  await perSidePage.waitForFunction((id) => document.querySelector("#workout .exercise.is-current")?.dataset.ex === id,
    perSideProgram.knownPerSide.rowId, { timeout: 10000 });
  const knownPerSideContext = await perSidePage.evaluate(() => {
    const draft = window.__repforgeWorkoutDraft.current();
    const exercise = draft?.exercises?.[draft.session?.selectedExerciseId];
    const set = exercise?.sets?.[exercise.setOrder?.[0]];
    return set?.programmed?.loadingContext || null;
  });
  assert(knownPerSideContext?.loadingConvention === "per_side" && knownPerSideContext.externalLoadMultiplier === 2 &&
    knownPerSideTruth.executionMode === "bilateral",
    "P069-S3-WHY: entering the generated known-bilateral slot establishes m=2 in the actual workout context", knownPerSideContext);
  const knownPerSideCue = await focusCue(perSidePage);
  assert(await perSidePage.evaluate(() => document.querySelector("#workout .exercise.is-current .fx-cue__standing")?.textContent ?? null) === "First time on this lift",
    "P080: Focus names a first lift without inventing evidence");
  assert(knownPerSideCue.line1 === "Find your weight" && knownPerSideCue.line2 === `aim for ${knownPerSideTruth.min} reps`,
    "P069-S3-CUE: generated known-bilateral Focus starts the ramp without claiming setup is missing",
    JSON.stringify({ cue: knownPerSideCue, truth: knownPerSideTruth }));
  await recommendationSurfaces(perSidePage, perSideProgram.knownPerSide.slotId, "new-known-per-side");
  await recommendationSurfaces(perSidePage, perSideProgram.knownPerSide.slotId, "manual-unmatched-slot", "unmatched");
  await recommendationSurfaces(perSidePage, perSideProgram.knownPerSide.slotId, "manual-no-cycle-prescription", "no-cycle");

  const perSideTruth = await engineTruth(perSidePage, perSideProgram.perSide.slotId);
  assert(perSideTruth.status === "configuration_required" && perSideTruth.engineStatus === "configuration_required" &&
    perSideTruth.reasonCodes?.includes("execution_context_required") && perSideTruth.load == null &&
    perSideTruth.executionMode == null,
    "P069-S3-WHY: Review catalog-picked ambiguous B-stance work has no inferred execution mode or load", perSideTruth);
  await perSidePage.evaluate((id) => window.__repforgeGoToLogExercise(id), perSideProgram.perSide.rowId);
  await perSidePage.locator("#workout.is-focus .exercise.is-current").waitFor({ timeout: 10000 });
  await perSidePage.waitForFunction((id) => document.querySelector("#workout .exercise.is-current")?.dataset.ex === id,
    perSideProgram.perSide.rowId, { timeout: 10000 });
  const perSideCue = await focusCue(perSidePage);
  assert(perSideCue.line1 === "Needs setup" && perSideCue.line2 === `${perSideTruth.min}–${perSideTruth.max} reps`,
    "P069-S3-CUE: Focus labels the Review catalog-picked ambiguous range Needs setup", JSON.stringify({ cue: perSideCue, truth: perSideTruth }));
  await recommendationSurfaces(perSidePage, perSideProgram.perSide.slotId, "setup-execution-mode");
  const perSideWhy = await openWhy(perSidePage);
  const perSideWhyText = perSideWhy.blocks.find((block) => block.lead === "setup")?.text;
  assert(perSideWhyText === "Tell Taurifer how you do this: both sides together, or one side at a time.",
    "P069-S3-WHY: ambiguous Review catalog pick explains the missing execution mode", perSideWhy);
  await closeWhy(perSidePage);
  await perSidePage.evaluate(() => window.__repforgeLeaveWorkout());
  await perSidePage.waitForFunction(() => !document.querySelector("#todayDash")?.classList.contains("hidden"), undefined, { timeout: 10000 });
  const perSideToday = await perSidePage.evaluate((id) => {
    const row = document.querySelector(`#todayDash .rxrow[data-exopen="${CSS.escape(id)}"]`);
    return row ? {
      target: row.querySelector(".rxrow__target")?.textContent?.replace(/\s+/g, " ").trim() || "",
      load: row.querySelector(".rxrow__load")?.textContent?.trim() || "",
    } : null;
  }, perSideProgram.perSide.rowId);
  assert(perSideToday?.target === `${perSideTruth.sets} × ${perSideTruth.min}–${perSideTruth.max} · Needs setup` && perSideToday.load === "–",
    "P069-S3-CUE: Today shows the Review catalog-picked per-side sets × range without a load suggestion", JSON.stringify(perSideToday));
  const perSideLargeText = await measureLargeTextTodayTarget(perSidePage, perSideProgram.perSide.rowId);
  assert(perSideLargeText?.language === "en" && perSideLargeText.text === perSideToday.target &&
    perSideLargeText.document <= perSideLargeText.viewport && perSideLargeText.left >= 0 &&
    perSideLargeText.right <= perSideLargeText.viewport + 1 && perSideLargeText.scrollWidth <= perSideLargeText.width + 1,
    // Since the owner hill-climb's wider target column (2026-11-10) it can fit on one line; it must never overflow.
    "P069-S3-CUE: the English setup-required Today target fits or wraps at 200% text without horizontal overflow", perSideLargeText);
  console.log(`  EN setup-required 200% target geometry: ${JSON.stringify(perSideLargeText)}`);
  await perSideContext.close();

  // A legacy or otherwise configuration-required prescription can have no
  // stored slot mode even though its built-in catalog laterality is known.
  // This enters the same production recommendation/Why boundary as the
  // ambiguous Review pick above, while guarding the adapter's reason mapping.
  const modeGuardContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const modeGuardPage = await modeGuardContext.newPage();
  await modeGuardPage.clock.setFixedTime(new Date("2026-03-02T09:00:00.000Z"));
  await modeGuardPage.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(modeGuardPage, { base: BASE });
  const modeGuardProgram = await seed(modeGuardPage, { knownModeNullConfigRequired: true });
  if (!modeGuardProgram) throw new Error("no known-laterality configuration-required slot in the program");
  const modeGuardTruth = await engineTruth(modeGuardPage, modeGuardProgram.knownPerSide.slotId);
  assert(modeGuardTruth.status === "configuration_required" && modeGuardTruth.engineStatus === "configuration_required" &&
    modeGuardTruth.executionMode == null && modeGuardTruth.reasonCodes?.includes("configuration_required") &&
    !modeGuardTruth.reasonCodes?.includes("execution_context_required") && modeGuardTruth.load == null,
    "P069-S3-WHY: known catalog laterality does not turn a generic configuration-required reason into missing execution mode",
    modeGuardTruth);
  await recommendationSurfaces(modeGuardPage, modeGuardProgram.knownPerSide.slotId, "setup-generic");
  await modeGuardPage.evaluate((id) => window.__repforgeGoToLogExercise(id), modeGuardProgram.knownPerSide.rowId);
  await modeGuardPage.locator("#workout.is-focus .exercise.is-current").waitFor({ timeout: 10000 });
  await modeGuardPage.waitForFunction((id) => document.querySelector("#workout .exercise.is-current")?.dataset.ex === id,
    modeGuardProgram.knownPerSide.rowId, { timeout: 10000 });
  const modeGuardLoading = await modeGuardPage.evaluate(() => {
    const draft = window.__repforgeWorkoutDraft.current();
    const exercise = draft?.exercises?.[draft.session?.selectedExerciseId];
    const set = exercise?.sets?.[exercise.setOrder?.[0]];
    return set?.programmed?.loadingContext || null;
  });
  assert(modeGuardLoading?.loadingConvention === "per_side" &&
    modeGuardLoading.externalLoadMultiplier === 2,
    "P069-S3-WHY: catalog laterality still establishes m=2 in the actual workout context", modeGuardLoading);
  const modeGuardWhy = await openWhy(modeGuardPage);
  assert(!modeGuardWhy.blocks.map((block) => block.text).join(" ").includes("Tell Taurifer how you do this: both sides together, or one side at a time."),
    "P069-S3-WHY: the Why sheet does not ask for an execution mode already resolved by catalog laterality", modeGuardWhy);
  await closeWhy(modeGuardPage);
  await modeGuardContext.close();

  // ------------------------------------------------------------ session 1
  // A previous session with two different loads on its two sets, so the next
  // session's "What you showed" sentence has to name each one separately.
  if (!await page.evaluate((day) => window.__repforgeEnterWorkout({ day }), target.day)) throw new Error("could not enter day");
  await page.locator("#workout.is-focus .exercise.is-current").waitFor({ timeout: 10000 });
  await logSet(page, target.slotId, 1, { load: 110, reps: 6, rir: 2 });
  await logSet(page, target.slotId, 2, { load: 100, reps: 8, rir: 1 });
  await finishEarly(page);

  // ------------------------------------------------------------ session 2
  console.log("RT-01: the performed sentence names each set's own load");
  await page.clock.setFixedTime(new Date("2026-03-04T09:00:00.000Z"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
  if (!await page.evaluate((day) => window.__repforgeEnterWorkout({ day }), target.day)) throw new Error("could not re-enter day");
  await page.locator("#workout.is-focus .exercise.is-current").waitFor({ timeout: 10000 });

  const truthBefore = await engineTruth(page, target.slotId);
  assert(truthBefore.status !== "manual" && truthBefore.status !== "new",
    "the generated program has a real adaptive recommendation after one session", truthBefore);
  const adaptive = await recommendationSurfaces(page, target.slotId, "adaptive-before-session");
  assert(adaptive.targetSetCount > 0 && adaptive.explanation.length > 0 && adaptive.suggestions[0].load === adaptive.load &&
    adaptive.suggestions[0].src === "base",
    "P087-S2: an adaptive lift explains its engine target, and its first set suggests the recommendation's load", adaptive);

  assert(truthBefore.standing?.word === "learning" &&
    JSON.stringify(truthBefore.standing) === JSON.stringify(truthBefore.resultStanding),
    "P080: recommendation carries the engine's standing without recomputing it", truthBefore);
  const standingLine = await page.evaluate(() => document.querySelector("#workout .exercise.is-current .fx-cue__standing")?.textContent ?? null);
  assert(standingLine === "Taurifer is still learning this lift", "P080: Focus quietly names a learning target", standingLine);

  // RT-05, before any set this session: the headline is exactly the Focus cue.
  const cueBefore = await focusCue(page);
  const whyBefore = await openWhy(page);
  assert(cueBefore.line1.length > 0 && whyBefore.target === `${cueBefore.line1}, ${cueBefore.line2}`,
    "RT-05: before any set this session, the Why headline is the Focus cue",
    `cue=${JSON.stringify(cueBefore)} why=${JSON.stringify(whyBefore.target)}`);
  assert(JSON.stringify(cueBefore.mark) === JSON.stringify(whyBefore.mark),
    "RT-05: before any set this session, the verdict mark is the cue's",
    `cue=${JSON.stringify(cueBefore.mark)} why=${JSON.stringify(whyBefore.mark)}`);

  const standingBlock = whyBefore.blocks.find((b) => b.lead === "engine-standing");
  assert(standingBlock?.text.includes("session") &&
    standingBlock?.text.includes("Taurifer is still learning this lift"),
    "P080: Why explains the learning word and its set/session evidence", standingBlock);
  for (const lang of ["pt", "en"]) {
    await closeWhy(page);
    await page.evaluate((lang) => window.RepForgeI18n.setLang(lang), lang);
    const localized = await openWhy(page);
    const footing = localized.blocks.find((b) => b.lead === "engine-standing");
    const expected = lang === "pt" ? "O Taurifer ainda está conhecendo este exercício" : "Taurifer is still learning this lift";
    assert(footing?.text.includes(expected) && !/why\.standing|standing\.learning/.test(footing.text),
      `P080: Why standing is translated in ${lang}`, footing);
    // One logged session of history: the anchor names it in the singular,
    // never "over the last 1 sessions" / "nas últimas 1 sessões".
    const anchorText = localized.blocks.find((b) => b.lead === "engine-anchor")?.text || "";
    const singular = lang === "pt" ? "na última sessão" : "last session";
    assert(anchorText.includes(singular) && !/\b1 (sessions|sessões)\b/.test(anchorText),
      `the anchor reads one session in the singular in ${lang}`, anchorText);
    const sheetText = localized.blocks.map((b) => b.text).join(" ");
    assert(!effortWordLeaks(lang, sheetText) && sheetText.includes(lang === "pt" ? "sobrando" : "reps left"),
      `one effort word: the rendered ${lang.toUpperCase()} Why sheet says reps left, never RIR`, sheetText);
  }
  // RT-01: the "What you showed" block (data-lead="engine-anchor") names each
  // of last session's two sets at its own load — never one shared sentence.
  const anchorBlock = whyBefore.blocks.find((b) => b.lead === "engine-anchor");
  assert(!!anchorBlock, "the sheet has a 'what you showed' (engine-anchor) block", whyBefore.blocks);
  const performedExpectations = await page.evaluate(({ load1, load2 }) => {
    const t = window.RepForgeI18n.t;
    return {
      set1: t("why.performed.other", { reps: "6", load: load1, unit: "kg", rirs: "2" }),
      set2: t("why.performed.other", { reps: "8", load: load2, unit: "kg", rirs: "1" }),
    };
  }, { load1: fmtNum(110), load2: fmtNum(100) });
  assert((anchorBlock?.text || "").includes(performedExpectations.set1) && (anchorBlock?.text || "").includes(performedExpectations.set2),
    "RT-01: the performed sentence gives the 110 kg set and the 100 kg set each their own load",
    `text="${anchorBlock?.text}" expected=${JSON.stringify(performedExpectations)}`);
  assert(!/6 (e|and) 8 reps/.test(anchorBlock?.text || ""),
    "RT-01: the two different loads never collapse into one shared-load sentence", anchorBlock?.text);

  // The anchor fact itself: the engine's own anchor/fatigue sentence, read
  // from the same facts `recommendation()` exposes.
  const expectedAnchor = await expectedAnchorText(page, truthBefore);
  assert((anchorBlock?.text || "").includes(expectedAnchor),
    "the sheet names the anchor exactly as the engine computed it (via window.RepForgeI18n.t)",
    `text="${anchorBlock?.text}" expected substring="${expectedAnchor}"`);

  // The target fact: "engine-target" names the RIR and reps the engine aims for.
  const targetBlock = whyBefore.blocks.find((b) => b.lead === "engine-target");
  assert(!!targetBlock, "the sheet has a target (engine-target) block", whyBefore.blocks);
  if (targetBlock) {
    const loadMetric = truthBefore.metricDefinitions?.find((m) => m.semantic === "loadKg");
    const repsMetric = truthBefore.metricDefinitions?.find((m) => m.semantic === "reps");
    const load = truthBefore.firstTargets?.[loadMetric?.semantic];
    const rawReps = truthBefore.firstTargets?.[repsMetric?.semantic];
    const reps = typeof rawReps === "number" ? rawReps : rawReps?.min;
    const rir = truthBefore.firstRir;
    const expectedTarget = await page.evaluate(({ rir, reps, load, unit }) => {
      const t = window.RepForgeI18n.t;
      return t(`${rir != null ? "why.engine.target" : "why.engine.target_norir"}.${+reps === 1 ? "one" : "other"}`, { rir, reps, load, unit });
    }, { rir: fmtNum(rir), reps, load: fmtNum(load), unit: "kg" });
    assert(targetBlock.text.includes(expectedTarget),
      "the sheet includes the translated target with RIR and reps",
      `text="${targetBlock.text}" expected="${expectedTarget}"`);
  }

  // The assumptions fact: "engine-assumptions" names the load step.
  const assumptionsBlock = whyBefore.blocks.find((b) => b.lead === "engine-assumptions");
  assert(!!assumptionsBlock, "the sheet has an assumptions (engine-assumptions) block", whyBefore.blocks);
  if (assumptionsBlock) {
    const loads = (truthBefore.loadingAssumptions?.availableLoadsKg || []).slice().sort((a, b) => a - b);
    const steps = loads.slice(1).map((v, i) => Math.round((v - loads[i]) * 1000) / 1000).filter((s) => s > 0);
    const step = Math.min(...steps);
    const expectedStep = await page.evaluate((step) =>
      window.RepForgeI18n.t("why.engine.step", { step, unit: "kg" }), fmtNum(step));
    assert(assumptionsBlock.text.includes(expectedStep),
      "the sheet names the load step exactly as window.RepForgeI18n.t renders it",
      `text="${assumptionsBlock.text}" expected substring="${expectedStep}"`);
  }
  await closeWhy(page);

  // ------------------------------------------------------- RT-05, in-session
  console.log("RT-05: logging set 1 moves the headline with the Focus cue");
  await logSet(page, target.slotId, 1, { load: 110, reps: 8, rir: 3 });
  await page.waitForFunction(() =>
    (document.querySelector("#workout .exercise.is-current .fx-cue__l1")?.textContent || "").trim().length > 0,
    undefined, { timeout: 8000 });
  await page.evaluate(() => window.__repforgeWorkoutDraft?.flush?.());
  await settleMotion(page);
  const cueAfter = await focusCue(page);
  const inSession = await recommendationSurfaces(page, target.slotId, "adaptive-in-session");
  assert(/^session-/.test(inSession.suggestions[1]?.src || ""),
    "P087-S2: after set 1, the next set's suggestion says how this session moved it", inSession.suggestions);
  const whyAfter = await openWhy(page);
  assert(cueAfter.line1.length > 0 && whyAfter.target === `${cueAfter.line1}, ${cueAfter.line2}`,
    "RT-05: after logging set 1, the Why headline is still exactly the Focus cue",
    `cue=${JSON.stringify(cueAfter)} why=${JSON.stringify(whyAfter.target)}`);
  assert(whyAfter.target !== whyBefore.target || cueAfter.line1 !== cueBefore.line1,
    "RT-05: the in-session set moved the cue (the case is not vacuous)",
    `before=${JSON.stringify(whyBefore.target)} after=${JSON.stringify(whyAfter.target)}`);
  await closeWhy(page);

  // S1: a real Build fixture has a rep target but no authored load. Today,
  // Focus and Why all keep that distinction visible.
  const buildContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const buildPage = await buildContext.newPage();
  const buildErrors = [];
  buildPage.on("pageerror", (error) => buildErrors.push(String(error?.stack || error)));
  await buildPage.clock.setFixedTime(new Date("2026-03-02T09:00:00.000Z"));
  await buildPage.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(buildPage, { base: BASE });
  const buildState = await installSeedProgram(buildPage, {
    settings: { rirMode: "numeric" },
    waitFor: (current) => waitForAppBoot(current, { base: BASE }),
  });
  const buildRow = buildState.program[0];
  const buildTruth = await engineTruth(buildPage, buildRow.slotId);
  assert(buildTruth.status === "manual" && buildTruth.engineStatus === "manual" && buildTruth.load == null,
    "P069-S1-WHY: a Build slot remains manual and has no engine load", buildTruth);
  await recommendationSurfaces(buildPage, buildRow.slotId, "manual-build");
  const buildToday = await buildPage.evaluate((id) => {
    const row = document.querySelector(`#todayDash .rxrow[data-exopen="${CSS.escape(id)}"]`);
    return row ? {
      target: row.querySelector(".rxrow__target")?.textContent?.replace(/\s+/g, " ").trim() || "",
      load: row.querySelector(".rxrow__load")?.textContent?.trim() || "",
    } : null;
  }, buildRow.id);
  // The manual target is sets × range alone (owner copy, 2026-10-18).
  assert(buildToday?.target === `${buildRow.sets} × ${buildRow.min}–${buildRow.max}` && buildToday.load === "–",
    "P069-S1-CUE: Today shows a Build slot's sets × range without a load suggestion", JSON.stringify(buildToday));
  const buildLargeText = await measureLargeTextTodayTarget(buildPage, buildRow.id);
  assert(buildLargeText?.language === "en" && buildLargeText.text === buildToday.target &&
    buildLargeText.document <= buildLargeText.viewport && buildLargeText.left >= 0 &&
    buildLargeText.right <= buildLargeText.viewport + 1 && buildLargeText.scrollWidth <= buildLargeText.width + 1,
  "P069-S1-CUE: the English manual Today target fits at 200% text without horizontal overflow", buildLargeText);
  console.log(`  EN manual 200% target geometry: ${JSON.stringify(buildLargeText)}`);
  await buildPage.evaluate((day) => window.__repforgeEnterWorkout({ day }), buildRow.day);
  await buildPage.locator("#workout.is-focus .exercise.is-current").waitFor({ timeout: 10000 });
  const buildCue = await focusCue(buildPage);
  assert(buildCue.line1 === "Your targets" && buildCue.line2 === `${buildRow.min}–${buildRow.max} reps`,
    "P069-S1-CUE: Focus labels a Build slot's stored range as Your targets", JSON.stringify(buildCue));
  const buildWhy = await openWhy(buildPage);
  const buildWhyText = buildWhy.blocks.find((block) => block.lead === "manual")?.text;
  assert(buildWhy.target === "" && buildWhyText === "This exercise has a rep range, but Taurifer does not suggest a load.",
    "P069-S1-WHY: a Build slot has no invented target and Why stays neutral about who chose the range", buildWhy);
  assert(buildErrors.length === 0, "no page errors in the Build Why journey", buildErrors);
  await buildContext.close();

  for (const lang of ["pt", "en"]) {
    const manual = await openCatalogState(browser, "workout/why-manual", 390, lang, "normal");
    try {
      const saved = await manual.page.evaluate(() => {
        const state = JSON.parse(localStorage.getItem("repforge_v1"));
        const id = document.querySelector("#workout .exercise.is-current").dataset.ex;
        const row = state.program.find(row => row.id === id);
        return { row, history: state.log.filter(row => row.exerciseId === id) };
      });
      assert(saved.history.length === 4 && new Set(saved.history.map(row => row.session)).size === 2,
        `P080-R1: ${lang} manual regression has four saved sets in two sessions`, saved);
      const truth = await engineTruth(manual.page, saved.row.slotId);
      assert(truth.reasonCodes.includes("rir_target_required") && truth.load === null,
        `P080-R1: ${lang} manual target keeps its missing-effort reason and no suggested load`, truth);
      await recommendationSurfaces(manual.page, saved.row.slotId, `manual-missing-effort-${lang}`);
      const footing = await manual.page.locator('#whyBody [data-lead="engine-standing"]').count();
      assert(footing === 0, `P080-R1: ${lang} manual Why never invents first-time evidence over saved history`);
      const manualText = await manual.page.locator('#whyBody [data-lead="manual"] .whysheet__text').textContent();
      const expected = await manual.page.evaluate(() => window.RepForgeI18n.t("why.manual"));
      assert(manualText.trim() === expected, `P080-R1: ${lang} manual Why keeps its original explanation`);
      await closeWhy(manual.page);
      const cue = await focusCue(manual.page);
      assert(await manual.page.locator("#workout .exercise.is-current .fx-cue__standing").count() === 0,
        `P080-R1: ${lang} manual Focus never claims this is the first time`);
      const range = await manual.page.evaluate(({ min, max }) =>
        window.RepForgeI18n.t("focus.cue.range_reps", { reps: `${min}–${max}` }), saved.row);
      assert(cue.line2 === range,
        `P080-R1: ${lang} manual Focus keeps its programmed rep range`, cue);
      await manual.page.locator("#woDayTitle [data-exopen]").click();
      await manual.page.locator("#exDetail").waitFor();
      assert(await manual.page.locator("#exDetail .recblock__standing").count() === 0,
        `P080-R1: ${lang} manual exercise page never claims this is the first time`);
    } finally {
      await manual.context.close();
    }
  }

  const setupPtContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  try {
    const setupPtPage = await setupPtContext.newPage();
    await setupPtPage.clock.setFixedTime(new Date("2026-03-02T09:00:00.000Z"));
    await setupPtPage.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(setupPtPage, { base: BASE });
    const ptProgram = await seed(setupPtPage, { ambiguousPerSideReview: true });
    if (!ptProgram) throw new Error("no Review catalog-picked ambiguous per-side row in the Portuguese target-wrap proof");
    const ptRows = await setupPtPage.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}").program || []);
    const ptPerSideRow = ptRows.find((row) => row.slotId === ptProgram.perSide.slotId);
    if (!ptPerSideRow) throw new Error("Portuguese setup-required target row is missing from the program");
    await setupPtPage.evaluate((id) => window.__repforgeGoToLogExercise(id), ptPerSideRow.id);
    await setupPtPage.locator("#workout.is-focus .exercise.is-current").waitFor({ timeout: 10000 });
    await setupPtPage.waitForFunction((id) => document.querySelector("#workout .exercise.is-current")?.dataset.ex === id,
      ptPerSideRow.id, { timeout: 10000 });
    await setupPtPage.evaluate(() => window.__repforgeLeaveWorkout());
    await setupPtPage.waitForFunction(() => !document.querySelector("#todayDash")?.classList.contains("hidden"), undefined, { timeout: 10000 });
    const ptPerSideToday = await setupPtPage.evaluate((id) =>
      document.querySelector(`#todayDash .rxrow[data-exopen="${CSS.escape(id)}"] .rxrow__target`)
        ?.textContent?.replace(/\s+/g, " ").trim() || "", ptPerSideRow.id);
    const ptPerSideLargeText = await measureLargeTextTodayTarget(setupPtPage, ptPerSideRow.id);
    assert(ptPerSideLargeText?.language === "pt" && ptPerSideToday === `${ptPerSideRow.sets} × ${ptPerSideRow.min}–${ptPerSideRow.max} · Precisa de configuração` &&
      ptPerSideLargeText.text === ptPerSideToday && ptPerSideLargeText.document <= ptPerSideLargeText.viewport &&
      ptPerSideLargeText.left >= 0 && ptPerSideLargeText.right <= ptPerSideLargeText.viewport + 1 &&
      ptPerSideLargeText.scrollWidth <= ptPerSideLargeText.width + 1 && ptPerSideLargeText.height > ptPerSideLargeText.lineHeight * 1.5,
    "P069-S1-CUE: the Portuguese setup-required Today target wraps at 200% text without horizontal overflow", ptPerSideLargeText);
    console.log(`  PT setup-required 200% target geometry: ${JSON.stringify(ptPerSideLargeText)}`);
  } finally {
    await setupPtContext.close();
  }

  const manualPtContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  try {
    const manualPtPage = await manualPtContext.newPage();
    await manualPtPage.clock.setFixedTime(new Date("2026-03-02T09:00:00.000Z"));
    await manualPtPage.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(manualPtPage, { base: BASE });
    const manualPtState = await installSeedProgram(manualPtPage, {
      settings: { rirMode: "numeric" },
      waitFor: (current) => waitForAppBoot(current, { base: BASE }),
    });
    const manualPtRow = manualPtState.program[0];
    const manualPtToday = await manualPtPage.evaluate((id) =>
      document.querySelector(`#todayDash .rxrow[data-exopen="${CSS.escape(id)}"] .rxrow__target`)
        ?.textContent?.replace(/\s+/g, " ").trim() || "", manualPtRow.id);
    const manualPtLargeText = await measureLargeTextTodayTarget(manualPtPage, manualPtRow.id);
    assert(manualPtLargeText?.language === "pt" && manualPtToday === `${manualPtRow.sets} × ${manualPtRow.min}–${manualPtRow.max}` &&
      manualPtLargeText.text === manualPtToday && manualPtLargeText.document <= manualPtLargeText.viewport &&
      manualPtLargeText.left >= 0 && manualPtLargeText.right <= manualPtLargeText.viewport + 1 &&
      manualPtLargeText.scrollWidth <= manualPtLargeText.width + 1,
    "P069-S1-CUE: the Portuguese manual Today target fits at 200% text without horizontal overflow", manualPtLargeText);
    console.log(`  PT manual 200% target geometry: ${JSON.stringify(manualPtLargeText)}`);
  } finally {
    await manualPtContext.close();
  }

  const standingContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  const standingPage = await standingContext.newPage();
  await standingPage.clock.setFixedTime(new Date("2026-03-04T09:00:00Z"));
  await standingPage.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(standingPage, { base: BASE });
  const standingState = await installGeneratedProgram(standingPage);
  const standingRow = standingState.program.find(row => isWeightRepsSlot(definitionSlot(standingState.programMeta, row)));
  for (const scenario of ["first", "break", "solid", "disagreement", "inconsistent"]) {
    const snapshot = structuredClone(standingState);
    const date = scenario === "break" ? "2026-01-14" : "2026-03-04";
    snapshot.log = scenario === "first" ? [] : Array.from({ length: 4 }, (_, session) =>
      [40, scenario === "disagreement" ? 60 : 37.5, 35].map((load, index) => metricLogRow(snapshot.programMeta, standingRow, {
        session: `standing-${session}`, date, set: index + 1, load, reps: 8, rir: 2,
        extra: { effortSource: "reps_left" },
      }))).flat();
    if (scenario === "inconsistent") snapshot.log.push(...[3, 15, 3, 15].map((predictedReps, index) =>
      metricLogRow(snapshot.programMeta, standingRow, { session: `check-${index}`, date, set: 4, load: 35, reps: 8, rir: 0,
        extra: { effortSource: "failure", calibration: { v: 1, predictedReps, predictionEdited: false, prefillBasis: "reps_rir" } },
      })));
    await seedHistory(standingPage, snapshot);
    await standingPage.evaluate(day => window.__repforgeEnterWorkout({ day }), standingRow.day);
    await standingPage.locator("#workout.is-focus .exercise.is-current").waitFor();
    await standingPage.evaluate(id => window.__repforgeGoToLogExercise(id), standingRow.id);
    await standingPage.waitForFunction(id => document.querySelector("#workout .exercise.is-current")?.dataset.ex === id, standingRow.id);
    const truth = await engineTruth(standingPage, standingRow.slotId);
    const word = scenario === "first" ? "first" : scenario === "solid" ? "solid" : "learning";
    assert(truth.standing?.word === word, `P080: ${scenario} reads its standing through the production adapter`, truth.standing);
    const line = standingPage.locator("#workout .exercise.is-current .fx-cue__standing");
    assert(word === "solid" ? await line.count() === 0 : await line.count() === 1,
      `P080: ${scenario} renders one quiet line, solid renders none`);
    if (scenario !== "first") {
    const sheet = await openWhy(standingPage);
    const block = sheet.blocks.find(b => b.lead === "engine-standing");
    const reasons = await standingPage.locator('[data-lead="engine-standing"] [data-standing-reason]').evaluateAll(nodes => nodes.map(node => node.dataset.standingReason));
    assert(JSON.stringify(reasons) === JSON.stringify(truth.standing?.reasons),
      `P080: ${scenario} explains each engine reason exactly once`, { reasons, standing: truth.standing });
    assert(block && !/\d\s*%|why\.standing/.test(block.text), `P080: ${scenario} explains footing in translated words`, block);
    if (scenario === "break") assert(block?.text.includes("7 semanas"), "P080: Why explains a 50-day break in weeks", block);
    if (scenario === "inconsistent") {
      const leads = sheet.blocks.map(b => b.lead);
      assert(leads.indexOf("engine-standing") < leads.indexOf("engine-calibration"), "P080: standing comes before calibration", leads);
    }
    await closeWhy(standingPage);
    }
    await standingPage.locator("#woDayTitle [data-exopen]").click();
    await standingPage.locator("#exDetail .recblock").first().waitFor();
    const detailLine = standingPage.locator("#exDetail .recblock__standing");
    assert(word === "solid" ? await detailLine.count() === 0 : await detailLine.count() === 1,
      `P080: exercise page shares the ${scenario} standing line`);
  }
  await standingContext.close();
  const swapContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", serviceWorkers: "block" });
  const swapPage = await swapContext.newPage();
  swapPage.on("pageerror", error => errors.push(String(error)));
  swapPage.on("dialog", dialog => dialog.accept());
  await swapPage.goto(BASE);
  await waitForAppBoot(swapPage, { base: BASE });
  const swapState = await installGeneratedProgram(swapPage);
  const hack = swapState.program.find(row => row.name === "Hack squat");
  await swapPage.evaluate(async () => {
    const state = JSON.parse(localStorage.getItem("repforge_v1"));
    state.settings.rirMode = "effort";
    state.settings.lang = "en";
    state.profile = { weightKg: 80 };
    state.programMeta.experience = "beginner";
    await window.__repforgeCommitProposedState(state);
    await window.__repforgeStorage.flush();
  });
  const focus = "#workout .exercise.is-current";
  const currentExercise = () => swapPage.evaluate(() => {
    const draft = window.__repforgeWorkoutDraft.current();
    return draft.exercises[draft.session.selectedExerciseId];
  });
  async function logRamp(effort, load) {
    const exercise = await currentExercise();
    const set = exercise.setOrder.map(id => exercise.sets[id]).find(set => set.completion === "pending");
    const before = exercise.setOrder.filter(id => exercise.sets[id].completion !== "pending").length;
    for (const [semantic, value] of [["loadKg", load], ["reps", 8]]) {
      const metric = set.programmed.metrics.find(metric => metric.semantic === semantic);
      const input = swapPage.locator(`${focus} input[data-metric-id="${metric.id}"]`);
      if (await input.getAttribute("aria-hidden") === "true")
        await openShelfField(swapPage, `${focus} [data-shelf-field="metric_${metric.id}"]`);
      await input.fill(String(value));
    }
    await swapPage.locator(`${focus} [data-shelf-field="rir"]`).click();
    await swapPage.locator(`${focus} [data-effchip][data-e="${effort}"]`).click();
    await swapPage.evaluate(() => window.__repforgeWorkoutDraft.flush());
    await swapPage.locator(`${focus} .saveset`).click();
    await swapPage.waitForFunction(({ id, before }) => Object.values(window.__repforgeWorkoutDraft.current().exercises[id].sets)
      .filter(set => set.completion !== "pending").length > before, { id: exercise.exerciseInstanceId, before });
    await swapPage.evaluate(() => RestDialUi.stopRest());
  }
  await swapPage.reload();
  await waitForAppBoot(swapPage, { base: BASE });
  await swapPage.evaluate(id => window.__repforgeGoToLogExercise(id), hack.id);
  await swapPage.locator(`${focus} [data-ramp-start]`).click();
  await logRamp("easy", 20);
  await swapPage.locator(`${focus} [data-ramp-start]`).click();
  await logRamp("hard", 40);
  await openActions(swapPage, hack.id);
  await swapPage.locator("#exActionDiscomfortBtn").click();
  assert(!await swapPage.locator("#exPickSheet").isVisible(), "B1: first discomfort records pain without a picker");
  await swapPage.locator("#exActionsClose").click();
  await finishRampSession(swapPage);
  await swapPage.locator("#sumDone").click();
  await swapPage.evaluate(() => window.__repforgeStorage.flush());
  await swapPage.reload();
  await waitForAppBoot(swapPage, { base: BASE });
  await swapPage.evaluate(id => window.__repforgeGoToLogExercise(id), hack.id);
  const original = await openWhy(swapPage);
  await recommendationSurfaces(swapPage, hack.id, "substitution-original");
  const originalStanding = original.blocks.find(block => block.lead === "engine-standing")?.text;
  assert(originalStanding?.includes("Only a few recent sets to go on.") && originalStanding.includes("Only 1 session on this lift so far."), "B1: saved Hack squat has its own set and session", originalStanding);
  await closeWhy(swapPage);
  await openActions(swapPage, hack.id);
  await swapPage.locator("#exActionDiscomfortBtn").click();
  await swapPage.locator("#exPickSheet").waitFor({ state: "visible" });
  await swapPage.locator("#exPickSearch").fill("Pendulum");
  await swapPage.locator("#exPickList .pickrow__name").filter({ hasText: /^Pendulum squat$/i }).click();
  await swapPage.locator('[data-pick-reason="pain"]').click();
  await swapPage.locator("#exPickSheet").waitFor({ state: "hidden" });
  await swapPage.evaluate(() => window.__repforgeWorkoutDraft.flush());
  const replacement = await currentExercise();
  await recommendationSurfaces(swapPage, hack.id, "substitution-replacement");
  const savedRows = await swapPage.evaluate(() => window.__repforgeWorkoutDraft.state().log);
  assert(!savedRows.some(row => row.performedLibraryId === replacement.substitution.replacement.libraryId) &&
    !replacement.setOrder.some(id => replacement.sets[id].completion !== "pending"),
    "B1: Pendulum squat has no saved or live completed sets");
  assert(await swapPage.locator(`${focus} .fx-cue__standing`).textContent() === "First time on this lift",
    "B1: Focus does not inherit Hack squat standing");
  const swapped = await openWhy(swapPage, { todayExerciseId: hack.id });
  const swappedStanding = swapped.blocks.find(block => block.lead === "engine-standing")?.text;
  assert(swappedStanding === "First time on this lift Taurifer learns from the sets you save.", "B1: Why makes no claim to another movement's sets or sessions", swappedStanding);
  assert(swapped.target === "", "B1: a substitution opening does not invent an inherited engine target", swapped.target);
  await closeWhy(swapPage);
  await swapPage.evaluate(id => window.__repforgeGoToLogExercise(id), hack.id);
  await swapPage.locator("#woDayTitle [data-exopen]").click();
  await swapPage.locator("#exDetail .recblock").first().waitFor();
  assert(await swapPage.locator("#exDetail .recblock__standing").textContent() === "First time on this lift",
    "B1: exercise page does not inherit Hack squat standing");
  await swapPage.locator("#exBack").click();
  await exerciseAction(swapPage, hack.id, "#exActionRestoreOrigBtn");
  const restored = await openWhy(swapPage);
  await recommendationSurfaces(swapPage, hack.id, "substitution-restored");
  assert(restored.blocks.find(block => block.lead === "engine-standing")?.text === originalStanding,
    "B1: restoring Hack squat restores its own standing evidence");
  assert(restored.target === original.target, "B1: restoration keeps the original selected load");
  await closeWhy(swapPage);
  assert(await swapPage.locator(`${focus} .fx-cue__standing`).textContent() === "Taurifer is still learning this lift", "B1: restored Focus reads Hack squat standing");
  await swapPage.locator("#woDayTitle [data-exopen]").click();
  await swapPage.locator("#exDetail .recblock").first().waitFor();
  assert(await swapPage.locator("#exDetail .recblock__standing").textContent() === "Taurifer is still learning this lift",
    "B1: restored exercise page reads Hack squat standing");
  await swapContext.close();
  assert(errors.length === 0, "no page errors during the why-sheet sessions", errors);
  // The surfaces each state computed, kept as evidence so a change to any of them can be compared run to run.
  if (process.env.REPFORGE_ARTIFACT_DIR)
    writeFileSync(join(process.env.REPFORGE_ARTIFACT_DIR, "recommendation-surfaces.json"), `${JSON.stringify(surfaceSnapshots, null, 2)}\n`);
} finally {
  await browser.close();
}

console.log(`\n${results.passed} passed, ${results.failed} failed`);
process.exit(results.failed ? 1 : 0);
