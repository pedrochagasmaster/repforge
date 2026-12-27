#!/usr/bin/env node
import { openProgressPage } from "./browser.mjs";
// Plan 056 P5 — unified Review lifecycle.
// Active-block checkpoint is read-only with no structural confirms; a
// completed block enables only evidence-valid actions; insufficient final
// evidence offers only non-evidence routes; the old competing dialogs are gone.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { suiteSections } from "./lib/sections.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { default: model } = await import(`${pathToFileURL(path.join(root, "progress-model.js")).href}?p=${fs.statSync(path.join(root, "progress-model.js")).mtimeMs}`);

const program = [
  { id: "e1", day: "Day 1", sets: 2, primary: "Chest" },
  { id: "e2", day: "Day 2", sets: 2, primary: "Hamstrings" },
];
const started = "2026-08-03"; // Monday; 4-week block ends 2026-08-30.
const meta = { started, mesocycleLengthWeeks: 4 };
const now = "2026-08-31T12:00:00";

// Active block: no structural actions, ever.
{
  const active = model.buildReviewCheckpoint(program, meta, [], "2026-08-17T12:00:00");
  assert.equal(active.lifecycle, "active-block");
  assert.deepEqual(active.structuralActions, [], "active checkpoint exposes no structural confirms");
  assert.equal(active.observedOutcomes.length, 0);
}

// Completed block with sufficient evidence: evidence-valid actions only.
{
  const facts = [
    { exerciseId: "e1", evidenceState: "sufficient", evidenceCount: 2, outcome: "maintained" },
    { exerciseId: "e2", evidenceState: "sufficient", evidenceCount: 2, outcome: "declined" },
  ];
  const done = model.buildReviewCheckpoint(program, { ...meta, mesocycleStatus: "completed", evidenceRecords: facts }, [], now);
  assert.equal(done.lifecycle, "block-complete");
  for (const kind of ["repeat", "review", "schedule-repair", "reduce-volume", "guided-edit"]) {
    assert.ok(done.structuralActions.includes(kind), `completed block enables ${kind}`);
  }
  assert.ok(!done.structuralActions.includes("progress"), "no improved outcome means no progress action");
}

// Improved evidence unlocks progress; recovery only with the approved policy flag.
{
  const facts = [
    { exerciseId: "e1", evidenceState: "sufficient", evidenceCount: 2, outcome: "improved" },
    { exerciseId: "e2", evidenceState: "sufficient", evidenceCount: 2, outcome: "improved" },
  ];
  const done = model.buildReviewCheckpoint(program, { ...meta, mesocycleStatus: "completed", evidenceRecords: facts }, [], now);
  assert.ok(done.structuralActions.includes("progress"));
  assert.ok(!done.structuralActions.includes("recovery-week"), "recovery needs the policy gate, not just evidence");
  const recov = model.buildReviewCheckpoint(program,
    { ...meta, mesocycleStatus: "completed", evidenceRecords: facts, recoveryEligible: true }, [], now);
  assert.ok(recov.structuralActions.includes("recovery-week"));
}

// Insufficient final evidence: only non-evidence structural/manual routes.
{
  const insufficient = [
    { exerciseId: "e1", evidenceState: "insufficient", outcome: undefined },
  ];
  const done = model.buildReviewCheckpoint(program,
    { ...meta, mesocycleStatus: "completed", evidenceRecords: insufficient }, [], now);
  assert.equal(done.lifecycle, "block-complete");
  assert.deepEqual(done.structuralActions, ["repeat", "schedule-repair", "reduce-volume", "guided-edit"],
    "insufficient final evidence offers repeat plus non-evidence routes, no performance-derived change");
  assert.equal(done.hasSufficientEvidence, false);
  assert.ok(!done.structuralActions.includes("progress"), "no performance-derived transition from insufficient evidence");
}

console.log("PASS: progress lifecycle (active read-only and evidence-valid actions)");

// --- Plan 067: schedule repair through the visible Review surface. Real
// generated programs and real successor proposals; a change the generator
// cannot make stages guided editing of the live definition and never archives.
const BROWSER = process.env.REPFORGE_LIFECYCLE_BROWSER === "1";
const runs = suiteSections(["adaptation", "week-review", "schedule-repair"]);
if (BROWSER && (runs("adaptation") || runs("week-review"))) {
  const { launchChromium } = await import("./browser.mjs");
  const browser = await launchChromium();
  await (await import("./week-review-browser.mjs")).runWeekReviewBrowser(browser, runs);
  await browser.close();
}
if (BROWSER && runs("schedule-repair")) {
  const { launchChromium, waitForAppBoot } = await import("./browser.mjs");
  const base = process.env.REPFORGE_URL || "http://localhost:8000/";
  const browser = await launchChromium();
  const errors = [];
  const DAY = 86400000;
  const START = Date.parse("2026-03-02T09:00:00.000Z");

  async function freshPage(locale) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...(locale ? { locale } : {}) });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.clock.setFixedTime(new Date(START));
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base });
    return { context, page };
  }

  async function seedGeneratedProgram(page, { days = 4, minutes = 90 } = {}) {
    const seeded = await page.evaluate(async ({ days, minutes }) => {
      const catalog = window.RepForgeExerciseCatalog.snapshot();
      const request = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
        desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek: days,
        sessionMinutes: minutes, environment: { kind: "commercial_gym" },
      }, catalog);
      if (!request.ok) return { ok: false, request };
      const generated = window.RepForgeProgramCompiler.generateProgram(request.value, catalog);
      if (!generated.ok) return { ok: false, generated };
      const finalized = await window.__repforgeFinalizeProgramSetup({
        programDefinition: generated.value, name: "Schedule repair oracle", answers: {}, destination: "log",
        origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend",
        entrySource: { route: "recommend", fingerprint: `lifecycle-${days}-${minutes}` },
      });
      await window.__repforgeStorage.flush();
      return { ok: !!(finalized?.localOk || finalized?.idbOk) };
    }, { days, minutes });
    assert.equal(seeded.ok, true, `generated program seeded: ${JSON.stringify(seeded).slice(0, 1500)}`);
  }

  /** The block ends by the calendar, the way a lifter reaches Review. */
  async function finishBlock(page) {
    const meta = await page.evaluate(() => window.__repforgeWorkoutDraft.state().programMeta);
    await page.clock.setFixedTime(new Date(Date.parse(`${meta.started}T09:00:00.000Z`) + (meta.mesocycleLengthWeeks * 7 + 1) * DAY));
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base });
  }

  async function openReview(page) {
    if (await page.locator("#settings.view.active").count()) await page.locator("#settingsBack").click();
    await page.locator('nav button[data-view="stats"]').click();
    await openProgressPage(page, "review");
    await page.locator("#reviewPanel").waitFor({ state: "visible" });
  }

  const stateOf = (page) => page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("repforge_v1"));
    const definition = s.programMeta.programDefinition;
    return {
      metaId: s.programMeta.id,
      historyLen: (s.programHistory || []).length,
      days: definition.days.filter((day) => day.kind === "training").length,
      request: definition.request,
      definition: JSON.stringify(definition),
      setupDraft: localStorage.getItem("repforge_program_setup_draft_v1"),
    };
  });

  async function driveToPreview(page, { action = "schedule-repair", kind = "fewer_days", value } = {}) {
    await page.click(`[data-review-action="${action}"]`);
    await page.waitForSelector("[data-diag-continue]", { timeout: 5000 });
    await page.click(`[data-diag="${kind}"]`);
    // Days are the onboarding day-count tiles (owner, 2026-10-25); minutes stay a typed number.
    if (kind === "fewer_days") await page.click(`[data-diag-days="${value}"]`);
    else await page.fill("[data-diag-target]", String(value));
    await page.click("[data-diag-continue]");
    await page.waitForFunction(() =>
      !!document.querySelector("[data-preview-confirm]") || !!document.querySelector(".review__staged"),
    null, { timeout: 15000 });
    return page.evaluate(() => ({
      preview: !!document.querySelector("[data-preview-confirm]"),
      staged: !!document.querySelector(".review__staged"),
      text: document.querySelector("#reviewPanel")?.innerText || "",
    }));
  }

  {
    const { context, page } = await freshPage("en-US");
    await seedGeneratedProgram(page, { days: 4, minutes: 90 });
    const verdicts = await page.evaluate(() => {
      const ex = prog.exercises.find(item => {
        const slot = canonicalPrescriptionSlot(item)?.slot;
        return slot?.metricDefinitions.some(metric => metric.semantic === "loadKg") &&
          slot.metricDefinitions.some(metric => metric.semantic === "reps");
      });
      const slot = canonicalPrescriptionSlot(ex).slot, loading = { ...slotLoadingContext(slot), bodyweightCoefficient: slot.loadingModel?.bodyweightCoefficient ?? 0 };
      const row = (i, partialReps) => ({
        session: `partial-stall-${i}`, date: `2026-08-${10 + i}`, set: 1, setIndex: 0,
        name: ex.name, exerciseId: ex.id, performedLibraryId: slot.exerciseId,
        load: 105, reps: 6, rir: 0, effortSource: "reps_left", ...(partialReps ? { partialReps } : {}),
        metricType: "source_metrics@1", metricIds: slot.metricIds, metricDefinitions: slot.metricDefinitions,
        metricValues: slot.metricDefinitions.map(metric => ({
          metricId: metric.id, value: metric.semantic === "loadKg" ? 105 : 6, unit: metric.unit,
        })),
        loadingContext: loading, equipmentId: loading.equipmentId, loadingConvention: loading.loadingConvention,
      });
      return [[1, 1, 2], [1, 2, 0]].map(partials => isStalled(sessionsForLog(ex, partials.map((count, i) => row(i, count)))));
    });
    assert.deepEqual(verdicts, [false, true], "only the latest pair can suppress a numeric stall");
    await context.close();
  }

  {
    const { context, page } = await freshPage("en-US");
    await seedGeneratedProgram(page, { days: 5, minutes: 90 });
    const out = await page.evaluate(() => {
      const mk = (slot, loading, load) => (session, date, set, reps, partialReps) => ({
        session, date, set, setIndex: set - 1, name: slot.name || "lift", exerciseId: slot.exerciseId, performedLibraryId: slot.exerciseId,
        load, reps, rir: 0, effortSource: "reps_left", ...(partialReps ? { partialReps } : {}),
        metricType: "source_metrics@1", metricIds: slot.metricIds, metricDefinitions: slot.metricDefinitions,
        metricValues: slot.metricDefinitions.map(metric => ({ metricId: metric.id, value: /load/i.test(metric.semantic) ? load : reps, unit: metric.unit })),
        loadingContext: loading, equipmentId: loading.equipmentId, loadingConvention: loading.loadingConvention,
      });
      const ordinary = prog.exercises.map(item => canonicalPrescriptionSlot(item)?.slot)
        .find(slot => slot?.metricDefinitions.some(m => m.semantic === "loadKg") && slot.metricDefinitions.some(m => m.semantic === "reps"));
      const repsDefinition = ordinary.metricDefinitions.find(m => m.semantic === "reps");
      const perSide = prog.exercises.map(item => canonicalPrescriptionSlot(item)?.slot)
        .find(slot => slot?.metricDefinitions.some(m => m.semantic === "loadPerSideKg"));
      // A per-side load with ordinary reps: the mode the lifter trains in comes from the catalog, not the saved context.
      const slot = { ...perSide, metricDefinitions: perSide.metricDefinitions.map(m => m.semantic === "repsPerSide" ? repsDefinition : m) };
      slot.metricIds = slot.metricDefinitions.map(m => m.id);
      const { executionMode, ...loading } = { ...slotLoadingContext(perSide), bodyweightCoefficient: perSide.loadingModel?.bodyweightCoefficient ?? 0 };
      const side = mk(slot, loading, 30);
      const ordinaryLoading = { ...slotLoadingContext(ordinary), bodyweightCoefficient: ordinary.loadingModel?.bodyweightCoefficient ?? 0 }, plain = mk(ordinary, ordinaryLoading, 105);
      // The same session logged 6+1, 6+0 and 6+3 on sets 1 to 3: the displayed best set is the 6+3.
      const same = [plain("same", "2026-08-20", 1, 6, 1), plain("same", "2026-08-20", 2, 6, 0), plain("same", "2026-08-20", 3, 6, 3)];
      const past = [plain("older", "2026-08-10", 1, 6, 1)];
      return {
        perSideTie: savedPartialWin(side("a", "2026-08-10", 1, 8, 1), side("b", "2026-08-17", 1, 8, 2)),
        perSideRows: [side("a", "2026-08-10", 1, 8, 1)].map(row => row.metricDefinitions.map(m => m.semantic).join()),
        best: SessionSummaryUi.summaryReadbackSets(same).bestSet?.partialReps,
        pr: liftPR(same, [{ ...past[0], date: "2026-08-10" }].map(row => ({ ...row, reps: 5 })))?.partialReps,
        prSameReps: liftPR(same, past)?.partialReps ?? null,
      };
    });
    assert.equal(out.perSideTie, true, `a per-side load with ordinary reps still compares partials: ${JSON.stringify(out)}`);
    assert.equal(out.best, 3, `the same session's best set at equal load and reps is the one with the most partials: ${JSON.stringify(out)}`);
    assert.equal(out.pr, 3, `a rep record names the best partial count: ${JSON.stringify(out)}`);
    await context.close();
  }

  // Journey D (owner, 2026-10-25): "How many days can you train?" is onboarding's day-count tiles, the program's current
  // days per week chosen to begin with; a tap sets the target the repair uses, and the proposal is built from it.
  for (const [locale, word] of [["en-US", "days"], ["pt-BR", "dias"]]) {
    const { context, page } = await freshPage(locale);
    await seedGeneratedProgram(page, { days: 4, minutes: 90 });
    await finishBlock(page);
    await openReview(page);
    await page.click('[data-review-action="schedule-repair"]');
    await page.waitForSelector("[data-diag-continue]", { timeout: 5000 });
    const tiles = () => page.evaluate(() => ({
      input: !!document.querySelector("#reviewPanel [data-diag-target]"),
      group: document.querySelector("#reviewPanel [data-diag-days]")?.closest('[role="radiogroup"]')?.getAttribute("aria-labelledby") || null,
      tiles: [...document.querySelectorAll("#reviewPanel [data-diag-days]")].map((tile) => ({
        n: Number(tile.dataset.diagDays), text: tile.textContent.trim(),
        selected: tile.classList.contains("is-selected") && tile.getAttribute("aria-checked") === "true" })),
    }));
    const opened = await tiles();
    assert.equal(opened.input, false, `${locale}: the days question has no number box`);
    assert.deepEqual(opened.tiles.map((tile) => [tile.n, tile.text]), [2, 3, 4, 5, 6].map((n) => [n, `${n} ${word}`]),
      `${locale}: the days are onboarding's tiles, 2 to 6 ${word}`);
    assert.ok(opened.group && await page.locator(`#${opened.group}`).count(), `${locale}: the tiles are a radiogroup named by the question`);
    assert.deepEqual(opened.tiles.filter((tile) => tile.selected).map((tile) => tile.n), [4], `${locale}: the program's current 4 days are chosen`);
    assert.equal((await page.evaluate(() => window.__repforgeProgressReview.flow())).target, "4", `${locale}: the flow's target starts at the current days`);
    await page.click('[data-diag-days="3"]');
    const picked = await tiles();
    assert.deepEqual(picked.tiles.filter((tile) => tile.selected).map((tile) => tile.n), [3], `${locale}: one tap chooses 3 days`);
    assert.equal((await page.evaluate(() => window.__repforgeProgressReview.flow())).target, "3", `${locale}: the tap sets the target the repair uses`);
    await page.click("[data-diag-continue]");
    await page.waitForSelector("[data-preview-confirm]", { timeout: 15000 });
    const proposal = (await page.evaluate(() => window.__repforgeProgressReview.flow())).proposal;
    const proposedDays = proposal?.successor?.programDefinition?.days?.filter((day) => day.kind === "training").length;
    assert.equal(proposedDays, 3, `${locale}: the proposal step receives the picked 3 days`);
    await context.close();
  }

  // Journey A: a fewer-days successor previews its exact diff and changes
  // nothing until it is confirmed by its hash.
  {
    const { context, page } = await freshPage();
    await seedGeneratedProgram(page, { days: 4, minutes: 90 });
    await finishBlock(page);
    await openReview(page);
    const actions = await page.evaluate(() =>
      [...document.querySelectorAll("#reviewPanel [data-review-action]")].map((b) => b.dataset.reviewAction));
    assert.ok(actions.includes("repeat") && actions.includes("schedule-repair") && actions.includes("guided-edit"),
      "completed block exposes repeat, schedule repair and guided edit");
    const before = await stateOf(page);

    const step = await driveToPreview(page, { kind: "fewer_days", value: 3 });
    assert.equal(step.preview, true, "4→3 fewer-days resolves a generated successor");
    assert.match(step.text, /Training days: 4 → 3/, "preview states the frequency change");
    assert.doesNotMatch(step.text, /[0-9a-f]{12,}/i, "preview shows the change, never the proposal hash");
    const mid = await stateOf(page);
    assert.equal(mid.metaId, before.metaId, "previewing leaves the program identity untouched");
    assert.equal(mid.definition, before.definition, "previewing leaves the live definition untouched");
    assert.equal(mid.historyLen, 0, "previewing archives nothing");
    assert.equal(mid.setupDraft, null, "previewing stages no guided draft");

    await page.click("[data-preview-confirm]");
    await page.waitForFunction(() => !!document.querySelector(".review__staged"), null, { timeout: 15000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    const after = await stateOf(page);
    assert.notEqual(after.metaId, before.metaId, "confirmed successor activates a new program identity");
    assert.equal(after.historyLen, 1, "confirmed successor archives the predecessor exactly once");
    assert.equal(after.days, 3, "successor runs the requested 3-day frequency");
    assert.equal(after.request?.daysPerWeek, 3, "successor keeps its generator request for future transitions");
    assert.equal(after.setupDraft, null, "no guided draft remains");
    await context.close();
  }

  // Journey B: a durable write between preview and confirm makes the commit
  // fail stale, visibly, with nothing modified. The preview survives a trip
  // through Settings.
  {
    const { context, page } = await freshPage();
    await seedGeneratedProgram(page, { days: 4, minutes: 90 });
    await finishBlock(page);
    await openReview(page);
    await driveToPreview(page, { kind: "fewer_days", value: 3 });
    const before = await stateOf(page);
    await page.evaluate(() => window.__repforgeShowSettings());
    await page.waitForSelector("#settings.view.active", { timeout: 5000 });
    await page.locator('#unitSegments [data-value="lb"]').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}").settings?.unit === "lb",
      null, { timeout: 10000 });
    await openReview(page);
    const stillPreview = await page.evaluate(() => !!document.querySelector("[data-preview-confirm]"));
    assert.equal(stillPreview, true, "the preview survives navigation through Settings");
    await page.click("[data-preview-confirm]");
    await page.waitForFunction(() => !!document.querySelector(".review__error"), null, { timeout: 15000 });
    const errText = await page.evaluate(() => document.querySelector(".review__error")?.textContent || "");
    assert.match(errText, /changed|newer|again|out of date/i, "stale commit is named as stale, visibly");
    await page.evaluate(() => window.__repforgeStorage.flush());
    const after = await stateOf(page);
    assert.equal(after.metaId, before.metaId, "stale rejection leaves the program unchanged");
    assert.equal(after.definition, before.definition, "stale rejection leaves the definition unchanged");
    assert.equal(after.historyLen, 0, "stale rejection archives nothing");
    await context.close();
  }

  // Journey C: a fewer-days target the generator cannot meet stages the
  // exact-program guided draft with the diagnosed constraint and no archive. The day tiles offer onboarding's 2–6
  // (owner, 2026-10-25), so the unmeetable target is the program's own 2 days: nothing fewer to generate.
  {
    const { context, page } = await freshPage();
    await seedGeneratedProgram(page, { days: 2, minutes: 90 });
    await finishBlock(page);
    await openReview(page);
    const before = await stateOf(page);
    const step = await driveToPreview(page, { kind: "fewer_days", value: 2 });
    assert.equal(step.staged, true, "an impossible successor falls back to the guided editor");
    const after = await stateOf(page);
    assert.equal(after.metaId, before.metaId, "guided staging never archives");
    assert.equal(after.historyLen, 0, "guided staging creates no archive");
    assert.ok(after.setupDraft, "guided staging persists a setup draft");
    const draft = JSON.parse(after.setupDraft || "{}");
    assert.equal(JSON.stringify(draft?.state?.result?.preview?.programDefinition), before.definition,
      "the draft carries the live definition for editing");
    const diag = draft?.state?.result?.diagnostics || null;
    assert.equal(diag?.mainConstraint, "fewer_days", "the draft carries the diagnosed constraint");
    assert.equal(diag?.daysPerWeek, 2, "the draft carries the exact target");
    await page.click("[data-flow-cancel]");
    await page.waitForFunction(() => localStorage.getItem("repforge_program_setup_draft_v1") === null);
    const cancelled = await stateOf(page);
    assert.equal(cancelled.historyLen, 0, "canceling guided repair still archives nothing");
    await context.close();
  }

  // Journey C (Portuguese, unnamed program): the guided draft needs a program
  // name, and one the app supplies is in the lifter's language, never English.
  {
    const { context, page } = await freshPage("pt-BR");
    await seedGeneratedProgram(page, { days: 2, minutes: 90 });
    await finishBlock(page);
    await page.evaluate(() => { state.programMeta.name = ""; });
    await openReview(page);
    const step = await driveToPreview(page, { kind: "fewer_days", value: 2 });
    assert.equal(step.staged, true, "PT: the unmeetable target stages the guided draft");
    const draft = JSON.parse((await stateOf(page)).setupDraft || "{}");
    const untitled = JSON.parse(fs.readFileSync(path.join(root, "i18n-pt.json"), "utf8")).untitled_program;
    assert.equal(draft?.state?.result?.name, untitled, "PT: an unnamed program's guided draft is named in Portuguese");
    await page.click("[data-flow-cancel]");
    await context.close();
  }

  // Journey D: a supported sessions-too-long diagnosis preserves frequency,
  // previews the exact target duration and remains inert before confirmation.
  {
    const { context, page } = await freshPage();
    await seedGeneratedProgram(page, { days: 4, minutes: 90 });
    await finishBlock(page);
    await openReview(page);
    const before = await stateOf(page);
    const step = await driveToPreview(page, { kind: "sessions_too_long", value: 60 });
    assert.equal(step.preview, true, "90→60 minutes resolves a same-frequency generated successor");
    assert.match(step.text, /Session target: 90 → 60 minutes/, "preview states the exact duration change");
    assert.doesNotMatch(step.text, /Training days:/, "a shorter-session preview proposes no frequency change");
    const after = await stateOf(page);
    assert.equal(after.metaId, before.metaId, "shorter-session preview leaves the program identity untouched");
    assert.equal(after.definition, before.definition, "shorter-session preview leaves the definition untouched");
    assert.equal(after.historyLen, 0, "shorter-session preview archives nothing");
    await page.click("[data-flow-cancel]");
    await context.close();
  }

  // Journey E: a session ceiling the generator cannot fit lands on the guided
  // fallback, carrying the minutes target.
  {
    const { context, page } = await freshPage();
    await seedGeneratedProgram(page, { days: 3, minutes: 90 });
    await finishBlock(page);
    await openReview(page);
    const step = await driveToPreview(page, { kind: "sessions_too_long", value: 15 });
    assert.equal(step.staged, true, "an unfit shorter-session successor stages guided repair");
    const after = await stateOf(page);
    const draft = JSON.parse(after.setupDraft || "{}");
    const diag = draft?.state?.result?.diagnostics || null;
    assert.equal(diag?.mainConstraint, "sessions_too_long");
    assert.equal(diag?.sessionMinutes, 15);
    assert.equal(after.historyLen, 0, "still no archive");
    await context.close();
  }

  // Journey F: the explicit guided-edit action stages the exact program and
  // opens it in the program editor.
  {
    const { context, page } = await freshPage();
    await seedGeneratedProgram(page, { days: 3, minutes: 90 });
    await finishBlock(page);
    await openReview(page);
    const step = await driveToPreview(page, { action: "guided-edit", kind: "fewer_days", value: 2 });
    assert.equal(step.staged, true, "guided edit stages without proposing a successor");
    const after = await stateOf(page);
    assert.ok(after.setupDraft, "guided edit stages the exact-program draft");
    assert.equal(after.historyLen, 0, "guided edit never archives");
    await page.click("[data-flow-editor]");
    await page.locator("#onbProgramEditor").waitFor({ state: "visible", timeout: 15000 });
    assert.equal(await page.evaluate(() => document.body.classList.contains("is-entry-editor")), true,
      "Open the editor resumes the staged guided candidate");
    await context.close();
  }

  assert.deepEqual(errors, [], "no page errors during schedule repair journeys");
  await browser.close();
  console.log("PASS: schedule repair journeys (successor diff, stale, guided fallback, no archive)");
}
