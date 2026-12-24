#!/usr/bin/env node
/**
 * Plan 086 slice 3: a program update for a client who already has a program.
 *
 * A trainer revises the client's program and shares it through the relay. The client opens the link and a sheet
 * over Today shows what changed (swapped, changed, removed), the trainer's message and the whole program. Keep my
 * current program writes nothing; Use the update replaces the program through the transition adapter. Either way
 * the history, the archive of past programs and a workout in progress survive (the plan's owning proof). The
 * relay's failures show the gate's errors in the sheet, the installed app opens the update from the handoff cookie,
 * and the cookie follows the slice 2 rules. A fake relay answers through Playwright routes, so no request ever
 * reaches relay.taurifer.com.
 *
 * Run: node test/trainer-update-browser.mjs (REPFORGE_URL names a static server).
 */
import { randomBytes } from "node:crypto";
import { launchChromium, waitForAppBoot } from "./browser.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const RELAY = "https://relay.taurifer.com";
const COOKIE = "repforge_setup_v1";

let passed = 0;
const failures = [];
function check(condition, message, detail) {
  if (condition) { passed++; console.log(`  ✓ ${message}`); }
  else { failures.push(message); console.log(`  ✗ ${message}`); if (detail !== undefined) console.log(`    ${JSON.stringify(detail).slice(0, 800)}`); }
}

function fakeRelay() {
  const records = new Map();
  const relay = { records, mode: "up", requests: [] };
  relay.install = async (context) => {
    await context.route(`${RELAY}/**`, async (route) => {
      const request = route.request();
      const origin = request.headers().origin || "";
      const cors = { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type", "access-control-max-age": "600", vary: "Origin" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const path = new URL(request.url()).pathname;
      relay.requests.push({ path, credentials: request.headers().cookie ? "sent" : "omitted" });
      const json = (status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
      if (relay.mode === "down") return json(503, { state: "unavailable" });
      const body = JSON.parse(request.postData() || "{}");
      if (path === "/v1/relay/records") {
        const id = randomBytes(16).toString("base64url");
        const expiresAt = new Date(Date.now() + 7 * 864e5).toISOString();
        records.set(id, { ...body, expiresAt });
        return json(201, { id, expiresAt });
      }
      if (path === "/v1/relay/records/read") {
        const record = records.get(body.id);
        return record ? json(200, record) : json(404, { state: "unavailable" });
      }
      return json(404, { state: "unavailable" });
    });
  };
  return relay;
}

/** Records what app.js emits through the real telemetry boundary, with consent on. */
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
          adapter: { capture: (name, properties) => window.__captured.push([name, { ...properties }]), setEnabled() {} },
          appVersion: "test", crypto: window.crypto, location: window.location, now: () => new Date(),
          releaseChannel: "preview", storage: window.localStorage,
        });
      } catch (error) { window.__telemetryBootError = String(error); }
    },
  });
};

async function fresh(browser, relay, { standalone = false, url = BASE, context = null, telemetry = false } = {}) {
  context ||= await browser.newContext({ viewport: { width: 390, height: 844 } });
  if (telemetry) {
    await context.addInitScript(RECORDER);
    await context.addInitScript(() => window.localStorage.setItem("repforge_telemetry_enabled_v1", "true"));
  }
  if (!context.__relay) { await relay.install(context); context.__relay = true; }
  await context.addInitScript(() => { window.__repforgeLocalRelay = true; });
  if (standalone) await context.addInitScript(() => Object.defineProperty(navigator, "standalone", { configurable: true, get: () => true }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error?.stack || error)));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
  return { context, page, errors };
}

/** Activates a generated program, or the given definition, through the production setup boundary. */
async function activate(page, { name, definition = null, days = 4, request = null }) {
  return page.evaluate(async ({ name, definition, days, request }) => {
    if (!definition) {
      const catalog = window.RepForgeExerciseCatalog.snapshot();
      const mapped = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
        desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek: days, sessionMinutes: 60,
        environment: { kind: "commercial_gym" },
      }, catalog);
      if (request) Object.assign(mapped.value, request);
      definition = window.RepForgeProgramCompiler.generateProgram(mapped.value, catalog).value;
    }
    const result = await window.__repforgeFinalizeProgramSetup({
      programDefinition: definition, name, answers: {}, destination: "log",
      origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend",
      entrySource: { route: "recommend", fingerprint: "trainer-update" },
    });
    await window.__repforgeStorage.flush();
    return !!(result?.localOk || result?.idbOk);
  }, { name, definition, days, request });
}

/** Logs a workout on a training day: every set when it is saved as history, else one set left in progress. */
async function logWorkout(page, dayIndex, { save }) {
  const result = await page.evaluate(async ({ dayIndex, save }) => {
    const state = JSON.parse(localStorage.getItem("repforge_v1"));
    const day = state.programMeta.programDefinition.days.filter((entry) => entry.kind === "training")[dayIndex].name;
    await window.__repforgeEnterWorkout({ day });
    const draft = window.__repforgeWorkoutDraft.current();
    for (const exerciseInstanceId of save ? draft.exerciseOrder : draft.exerciseOrder.slice(0, 1)) {
      const exercise = draft.exercises[exerciseInstanceId];
      for (const setId of save ? exercise.setOrder : exercise.setOrder.slice(0, 1)) {
        for (const metric of exercise.sets[setId].programmed.metrics || [])
          await window.__repforgeWorkoutDraft.dispatch("editMetricValue", { exerciseInstanceId, setId, metricId: metric.id, value: metric.semantic === "loadKg" ? "40" : "8" });
        await window.__repforgeWorkoutDraft.dispatch("editSetField", { exerciseInstanceId, setId, field: "rir", value: "2" });
        await window.__repforgeWorkoutDraft.dispatch("completeSet", { exerciseInstanceId, setId, completedAt: new Date().toISOString() });
      }
    }
    await window.__repforgeWorkoutDraft.flush();
    if (!save) return { day };
    const finished = await window.__repforgeSaveWorkout();
    await window.__repforgeStorage.flush();
    return { day, saved: !!(finished?.localOk || finished?.idbOk), reason: finished?.reason || null };
  }, { dayIndex, save });
  if (save) {
    await page.evaluate(() => window.__repforgeSessionSummary?.close?.());
    await page.waitForSelector("#sessionSummary", { state: "hidden", timeout: 5000 });
    await page.evaluate(() => window.__repforgeStorage?.flush?.());
  }
  return result;
}

const durable = (page) => page.evaluate(() => {
  const state = JSON.parse(localStorage.getItem("repforge_v1"));
  return {
    programId: state.programMeta.id, name: state.programMeta.name, blockId: state.programMeta.blockId,
    started: state.programMeta.started, weeks: state.programMeta.mesocycleLengthWeeks,
    definition: JSON.stringify(state.programMeta.programDefinition),
    log: JSON.stringify(state.log), logCount: state.log.length,
    archive: (state.programHistory || []).map((entry) => entry.id), archiveBytes: JSON.stringify(state.programHistory || []),
    draft: localStorage.getItem("repforge_draft_v1"),
  };
});

const sheet = (page) => page.evaluate(() => {
  const el = document.getElementById("relayUpdateSheet");
  const shown = (id) => { const node = document.getElementById(id); return !!node && !node.classList.contains("hidden") && !node.hidden; };
  const text = (id) => (shown(id) ? document.getElementById(id).textContent : "");
  return {
    open: !!el && !el.hidden && !el.classList.contains("hidden"), state: el?.dataset.relayUpdate || "",
    title: text("relayUpdateTitle"), sub: text("relayUpdateFor"), lead: text("relayUpdateLead"),
    rows: [...document.querySelectorAll("#relayUpdateDiff .relay-update__row")].map((row) => ({
      day: row.querySelector(".relay-update__day")?.textContent || "", name: row.querySelector(".relay-update__name")?.textContent || "",
      tag: row.querySelector(".relay-update__tag")?.textContent || "", was: row.querySelector(".relay-update__was")?.textContent || "",
      now: row.querySelector(".relay-update__now")?.textContent || "" })),
    label: text("relayUpdateMessageLabel"), message: text("relayUpdateMessage"), note: text("relayUpdateNote"),
    all: document.querySelectorAll("#relayUpdateAll .relay-update__row").length, seeAll: shown("relayUpdateSeeAll"),
    use: shown("relayUpdateUse"), keep: shown("relayUpdateKeep"), action: text("relayUpdateAction"), dismiss: shown("relayUpdateDismiss"),
    error: text("relayUpdateError"), changes: window.__repforgeRelayUpdate?.changes, hash: location.hash,
  };
});
const waitSheet = (page, prefix) => page.waitForFunction((prefix) =>
  (document.getElementById("relayUpdateSheet")?.dataset.relayUpdate || "").startsWith(prefix), prefix, { timeout: 20000 });
const waitClosed = (page) => page.waitForFunction(() => document.getElementById("relayUpdateSheet")?.hidden === true, undefined, { timeout: 15000 });
const cookieOf = async (context) => (await context.cookies()).find((cookie) => cookie.name === COOKIE)?.value ?? null;

/** The trainer's revision of the client's program: one swap, one change, one removal. Slot ids are kept. */
async function revise(page, definition) {
  return page.evaluate((json) => {
    const next = JSON.parse(json);
    const training = next.days.filter((day) => day.kind === "training");
    const [first, second] = training;
    const moved = second.slots.find((slot) => !first.slots.some((other) => other.exerciseId === slot.exerciseId));
    const copy = JSON.parse(JSON.stringify(moved));
    for (const cycle of copy.prescriptionsByCycle) for (const set of cycle.sets) set.id = `${set.id}t`;
    const swapped = first.slots[0];
    first.slots[0] = { ...copy, id: swapped.id, order: swapped.order };
    second.slots = second.slots.filter((slot) => slot !== moved).map((slot, index) => ({ ...slot, order: index + 1 }));
    const changed = second.slots[0];
    for (const cycle of changed.prescriptionsByCycle) for (const set of cycle.sets) set.targets.reps = { min: 10, max: 12 };
    return { definition: JSON.stringify(next), swapped: swapped.id, changed: changed.id, removed: moved.id };
  }, definition);
}

/** The trainer's side: activate the given program and create a relay link for it. */
async function shareFrom(browser, relay, definition, name) {
  const trainer = await fresh(browser, relay);
  const ok = await activate(trainer.page, { name, definition });
  if (!ok) {
    const issues = await trainer.page.evaluate((value) => JSON.stringify(window.RepForgeProgramCompiler
      .validateProgramDefinition(value, window.RepForgeExerciseCatalog.snapshot())).slice(0, 600), definition);
    throw new Error(`the trainer's program did not activate: ${issues}`);
  }
  await trainer.page.locator('nav button[data-view="program"]').click();
  await trainer.page.locator("#shareProgramSetup").click();
  await trainer.page.waitForSelector("#shareSetupSheet:not(.hidden)", { timeout: 15000 });
  await trainer.page.locator("#shareSetupCreate").click();
  await trainer.page.waitForFunction(() => document.querySelector("#shareSetupSheet").dataset.relay === "ready", undefined, { timeout: 15000 });
  const link = await trainer.page.evaluate(() => document.querySelector("#shareSetupLink").textContent);
  const errors = trainer.errors;
  await trainer.context.close();
  return { ok, link, errors };
}

/** Opens a relay link in the client's tab and answers Use the update; returns the sheet as it was shown. */
async function useLink(page, link) {
  await page.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
  await waitSheet(page, "ready");
  const shown = await sheet(page);
  await page.locator("#relayUpdateUse").click();
  await waitClosed(page);
  await page.evaluate(() => window.__repforgeStorage.flush());
  return shown;
}

/** The calendar week and the block's planned length, from the app's lifecycle. */
const window7 = (page) => page.evaluate(() => { const life = window.__repforgeMesocycleWeek(); return { elapsed: life.elapsedWeek, total: life.total, complete: life.isComplete }; });

/** Opens a relay link in the client's tab and answers Keep my current program; returns the sheet as it was shown. */
async function keepLink(page, link) {
  await page.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
  await waitSheet(page, "ready");
  const shown = await sheet(page);
  await page.locator("#relayUpdateKeep").click();
  await waitClosed(page);
  return shown;
}

const DAY = 864e5;
/** Moves the client's clock and boots the app again, as the next day's visit would. */
async function at(page, time) {
  await page.clock.setSystemTime(time);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
}

/** Where the client stands in the block, read from the app's own lifecycle, deload and recommendation code. */
const place = (page) => page.evaluate(() => {
  const life = window.__repforgeMesocycleWeek(), here = window.__repforgeBlockPlace();
  const recs = {};
  for (const row of here.rows) {
    const rec = window.__repforgeRecommendation(row);
    // Key order is not a difference: a received definition is canonicalized, so its objects may list keys in another order.
    const sorted = (value) => Array.isArray(value) ? value.map(sorted) : value && typeof value === "object"
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value;
    recs[row.slotId || row.id] = JSON.stringify(sorted({ load: rec?.load ?? null, status: rec?.status ?? null, sets: rec?.targetSets ?? null }));
  }
  const week = window.__repforgeWeeklySnapshot();
  return { week: life.current, total: life.total, final: life.isFinalWeek, deload: here.deload, day: here.day, recs,
    rows: here.rows, planned: week.plannedDays, done: week.completedDays };
});

/** The rest of the block: which weeks are deload weeks and when the block review is due, from week 4 to one past the end. */
async function schedule(page, start) {
  const out = [];
  for (const week of [4, 5, 6, 7]) {
    await at(page, start + ((week - 1) * 7 + 1) * DAY);
    const here = await place(page);
    out.push({ week: here.week, deload: here.deload, review: here.final });
  }
  return JSON.stringify(out);
}

/** A copy of a definition with another block length: later weeks repeat the last week's prescription. */
function withCycles(json, cycles, deloadCycles) {
  const next = JSON.parse(json);
  for (const day of next.days) for (const slot of day.slots || []) {
    const list = slot.prescriptionsByCycle.slice(0, cycles);
    while (list.length < cycles) {
      const index = list.length + 1, last = JSON.parse(JSON.stringify(list.at(-1)));
      last.cycleIndex = index;
      for (const set of last.sets) { set.id = `${set.id}-w${index}`; set.cycleIndex = index; }
      list.push(last);
    }
    slot.prescriptionsByCycle = list;
  }
  next.cycles = cycles;
  next.deloadCycles = deloadCycles;
  if (next.request) { next.request.cycles = cycles; next.request.deloadCycles = deloadCycles; }
  return next;
}

function firstDifference(a, b, path = "") {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = firstDifference(a[key], b[key], `${path}.${key}`);
      if (found) return found;
    }
  }
  return { path, before: JSON.stringify(a)?.slice(0, 160), after: JSON.stringify(b)?.slice(0, 160) };
}

const figures = (row) => row ? `${row.sets} × ${row.min === row.max ? row.min : `${row.min}–${row.max}`}` : "";

async function main() {
  console.log("Plan 086 slice 3: a program update for an existing client");
  const browser = await launchChromium();
  const relay = fakeRelay();
  const errors = [];
  try {
    // ---- The client: an archived program, history and a workout in progress ---------------------------------
    const client = await fresh(browser, relay, { telemetry: true });
    errors.push(client.errors);
    check(await activate(client.page, { name: "First block" }), "the client's first program");
    check(await activate(client.page, { name: "Upper/Lower block" }), "the client's current program, with the first archived");
    const saved = await logWorkout(client.page, 0, { save: true });
    check(saved.saved === true, "a finished workout is in the history", saved);
    await logWorkout(client.page, 1, { save: false });
    const before = await durable(client.page);
    check(before.logCount > 0 && before.archive.length === 1 && !!before.draft, "history, one archived program and a workout in progress",
      { log: before.logCount, archive: before.archive.length, draft: !!before.draft });

    // ---- The trainer revises it and shares it through the relay ------------------------------------------------
    const trainer = await fresh(browser, relay);
    errors.push(trainer.errors);
    const revision = await revise(trainer.page, before.definition);
    check(await activate(trainer.page, { name: "Upper/Lower block v2", definition: JSON.parse(revision.definition) }), "the trainer's revision");
    await trainer.page.locator('nav button[data-view="program"]').click();
    await trainer.page.locator("#shareProgramSetup").click();
    await trainer.page.waitForSelector("#shareSetupSheet:not(.hidden)", { timeout: 15000 });
    await trainer.page.locator("#shareSetupWho").click();
    await trainer.page.fill("#shareSetupName", "Rafael Lima");
    await trainer.page.fill("#shareSetupMessage", "Bench goes to 10–12 this block.");
    await trainer.page.locator("#shareSetupCreate").click();
    await trainer.page.waitForFunction(() => document.querySelector("#shareSetupSheet").dataset.relay === "ready", undefined, { timeout: 15000 });
    const link = await trainer.page.evaluate(() => document.querySelector("#shareSetupLink").textContent);
    check(/#r=/.test(link), "the trainer has a relay link");
    await trainer.context.close();

    // ---- The update opens in the app the client already uses --------------------------------------------------
    await client.page.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
    await waitSheet(client.page, "ready");
    let s = await sheet(client.page);
    check(s.title === "Program update" && /^From Rafael · Upper\/Lower block v2 · sent /.test(s.sub), "the sheet names the update, who sent it and when", s);
    check(s.lead === "3 changes to your program" && JSON.stringify(s.changes) === JSON.stringify(["swapped", "changed", "removed"]),
      "it counts the changes: swapped, changed, removed, in the program's order", s);
    check(s.rows[0].tag === "Swapped" && !!s.rows[0].was && s.rows[0].was !== s.rows[0].name && /^\d+ × \d+/.test(s.rows[0].now),
      "a swap names the new exercise, strikes the old one and gives its figures", s.rows[0]);
    check(s.rows[1].tag === "Changed" && /× 10–12$/.test(s.rows[1].now) && /×/.test(s.rows[1].was) && !/10–12/.test(s.rows[1].was),
      "a change strikes the old figures and shows the new ones", s.rows[1]);
    check(s.rows[2].tag === "Removed" && !s.rows[2].now, "a removal is named with no figures", s.rows[2]);
    check(s.label === "Message from Rafael" && s.message === "Bench goes to 10–12 this block.", "the trainer's message", s);
    check(/^Your workout in progress stays as it is, and your history stays\. You stay in week 1 of \d+\. The update starts with your next session\.$/.test(s.note) && s.use && s.keep,
      "with a workout in progress, the action bar says it stays; Use the update and Keep my current program", s);
    check(s.hash === "" && await cookieOf(client.context) !== null, "the key leaves the address bar; the tab keeps the cookie while it is unanswered");
    check(s.seeAll && s.all === 0, "the whole program waits behind See the whole program");
    await client.page.locator("#relayUpdateSeeAll").click();
    s = await sheet(client.page);
    check(!s.seeAll && s.all > 10, "See the whole program lists every exercise", s.all);

    // Keep my current program: nothing changes.
    await client.page.locator("#relayUpdateKeep").click();
    await waitClosed(client.page);
    let after = await durable(client.page);
    check(after.programId === before.programId && after.definition === before.definition && after.log === before.log &&
      after.archiveBytes === before.archiveBytes && after.draft === before.draft,
    "Keep my current program writes nothing: program, history, archive and the workout in progress are as they were");
    check(await cookieOf(client.context) === null, "and the answered link's cookie is cleared");

    // Keep is not final: the same link, opened again while it is valid, shows the update again. Closing with X is
    // the same answer as Keep, and the link still opens after it.
    await client.page.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
    await waitSheet(client.page, "ready");
    s = await sheet(client.page);
    check(s.title === "Program update" && s.use && s.keep, "after Keep, the same link opens the update again", s);
    await client.page.locator("#relayUpdateClose").click();
    await waitClosed(client.page);
    after = await durable(client.page);
    check(after.programId === before.programId && after.definition === before.definition && after.draft === before.draft &&
      await cookieOf(client.context) === null, "closing with X writes nothing and clears the cookie, as Keep does");

    const kept = await client.page.evaluate(() => (window.__captured || []).filter(([name]) => name === "relay_update_outcome").map(([, p]) => p));
    check(kept.length === 2 && kept.every((p) => p.action === "kept"),
      "Keep and X each send one relay_update_outcome kept event, with nothing else", kept);
    const everything = JSON.stringify(await client.page.evaluate(() => window.__captured || []));
    const secrets = ["Rafael", "Bench goes", "Upper/Lower block v2", new URL(link).hash.slice(3).split(".")[0], link.split(".").pop()];
    check(secrets.every((secret) => !everything.includes(secret)), "no event carries the trainer, message, program name, record id or key");

    // Use the update, opened again from the link (only the fragment changes; the installed-app case below boots).
    const reopened = await client.page.goto(link, { waitUntil: "domcontentloaded" }).then(() => waitForAppBoot(client.page, { base: BASE }));
    void reopened;
    await waitSheet(client.page, "ready");
    await client.page.locator("#relayUpdateUse").click();
    await waitClosed(client.page);
    await client.page.evaluate(() => window.__repforgeStorage.flush());
    after = await durable(client.page);
    const received = JSON.parse(after.definition);
    check(after.programId === before.programId && after.blockId === before.blockId && after.started === before.started &&
      after.name === "Upper/Lower block v2" &&
      received.days.some((day) => day.slots?.some((slot) => slot.id === revision.swapped)) &&
      !received.days.some((day) => day.slots?.some((slot) => slot.id === revision.removed)),
    "Use the update changes the current block in place: the received program, the same program and block", { name: after.name });
    check(after.log === before.log, "the history is untouched");
    check(after.archiveBytes === before.archiveBytes,
      "the archive is byte-identical: an update in place archives nothing", after.archive);
    check(after.draft === before.draft, "the workout in progress is left exactly as it was");
    check(await cookieOf(client.context) === null, "no cookie is left behind");
    // Each answer is told once, and only as used or kept (owner, 2026-11-27). Opening the link changed only the
    // fragment, so the same page holds the earlier Keep and X answers too.
    const told = await client.page.evaluate(() => (window.__captured || []).filter(([name]) => name === "relay_update_outcome").map(([, p]) => p.action));
    check(JSON.stringify(told) === JSON.stringify(["kept", "kept", "used"]), "Use the update sends one relay_update_outcome used event", told);
    const toast = await client.page.evaluate(() => document.querySelector("#toast")?.textContent || "");
    check(/Program saved/.test(toast), "a toast confirms it", toast);
    // The workout in progress is on the day the update changed: its completed set is on the exercise the update
    // removed. It is the client's own record of what they did, so it still saves, and the update stays in place.
    const finished = await client.page.evaluate(async () => {
      const draft = window.__repforgeWorkoutDraft.current();
      for (const exerciseInstanceId of draft.exerciseOrder) {
        const exercise = draft.exercises[exerciseInstanceId];
        for (const setId of exercise.setOrder) {
          for (const metric of exercise.sets[setId].programmed.metrics || [])
            await window.__repforgeWorkoutDraft.dispatch("editMetricValue", { exerciseInstanceId, setId, metricId: metric.id, value: metric.semantic === "loadKg" ? "40" : "8" });
          await window.__repforgeWorkoutDraft.dispatch("editSetField", { exerciseInstanceId, setId, field: "rir", value: "2" });
          await window.__repforgeWorkoutDraft.dispatch("completeSet", { exerciseInstanceId, setId, completedAt: new Date().toISOString() });
        }
      }
      await window.__repforgeWorkoutDraft.flush();
      const result = await window.__repforgeSaveWorkout();
      await window.__repforgeStorage.flush();
      const state = JSON.parse(localStorage.getItem("repforge_v1"));
      return { saved: !!(result?.localOk || result?.idbOk), issues: result?.issues || null, log: JSON.stringify(state.log), exercises: draft.exerciseOrder.length,
        definition: JSON.stringify(state.programMeta.programDefinition), draft: localStorage.getItem("repforge_draft_v1") };
    });
    check(finished.saved === true && finished.exercises > 1 && finished.log.startsWith(before.log.slice(0, -1)) && finished.log.length > before.log.length &&
      finished.definition === after.definition && !finished.draft,
    "the workout in progress still saves after the update: its sets join the history and the update stays", { saved: finished.saved, issues: finished.issues });
    await client.context.close();

    // ---- The installed app opens an update from the handoff cookie, then clears it -----------------------------
    const installedContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const seededInstalled = await fresh(browser, relay, { context: installedContext });
    errors.push(seededInstalled.errors);
    await activate(seededInstalled.page, { name: "Full body", days: 3 });
    await seededInstalled.page.close();
    const locator = new URL(link).hash.slice(1);
    await installedContext.addCookies([{ name: COOKIE, value: locator, url: BASE }]);
    const installed = await fresh(browser, relay, { context: installedContext, standalone: true });
    errors.push(installed.errors);
    await waitSheet(installed.page, "ready");
    s = await sheet(installed.page);
    check(s.title === "New program" && s.lead === "" && s.all > 10 && s.note === "Your history and past programs stay. This program starts a new block at week 1.",
      "a program that shares nothing with the current one is a new program, shown whole", s);
    check(await cookieOf(installedContext) === null, "the installed app clears the cookie once it has opened the update");
    await installedContext.close();

    // ---- Week 4 of 6: a one-exercise swap keeps the client's place in the block (owner, 2026-11-28) -------------
    // A linear six-week block with its deload in week 6, so every week prescribes differently. The client trains
    // two sessions a week for three weeks, then opens the update in week 4 with a workout in progress.
    const T0 = Date.parse("2026-10-05T09:00:00Z");
    const blockContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await blockContext.clock.install({ time: T0 });
    const block = await fresh(browser, relay, { context: blockContext });
    errors.push(block.errors);
    // An earlier program, so the archive the update must leave alone is not empty.
    await activate(block.page, { name: "Earlier block", days: 3 });
    check(await activate(block.page, { name: "Six-week block", request: { periodization: "linear", cycles: 6, deloadCycles: [6] } }),
      "a six-week linear block with a deload in week 6");
    let trained = true;
    for (let week = 0; week < 3; week++) {
      await at(block.page, T0 + (week * 7 + 1) * DAY);
      for (const index of [0, 1]) trained = (await logWorkout(block.page, index, { save: true })).saved === true && trained;
    }
    check(trained, "three weeks of training are in the history");
    const scheduleBefore = await schedule(block.page, T0);
    await at(block.page, T0 + 22 * DAY);
    await logWorkout(block.page, 2, { save: false });
    const blockBefore = await durable(block.page), placeBefore = await place(block.page);
    check(placeBefore.week === 4 && placeBefore.total === 6 && !!blockBefore.draft, "the client is in week 4 of 6 with a workout in progress", placeBefore.week);

    const swap = await block.page.evaluate((json) => {
      const definition = JSON.parse(json), catalog = window.RepForgeExerciseCatalog.snapshot();
      const slot = definition.days.find((day) => day.kind === "training").slots[0];
      const used = new Set(definition.days.flatMap((day) => (day.slots || []).map((entry) => entry.exerciseId)));
      const from = catalog.exercises.find((entry) => entry.id === slot.exerciseId);
      const same = (entry) => JSON.stringify(entry.primaryMuscleIds || entry.primaryMuscles || []) === JSON.stringify(from.primaryMuscleIds || from.primaryMuscles || []);
      for (const entry of catalog.exercises.filter((entry) => !used.has(entry.id) && same(entry))) {
        const result = window.RepForgeProgramReview.applyEdit(JSON.parse(json), { kind: "swap", slotId: slot.id, exerciseId: entry.id },
          { compiler: window.RepForgeProgramCompiler, catalog, metrics: window.RepForgeExerciseMetrics });
        if (result.ok) return { definition: result.definition, slotId: slot.id };
      }
      return null;
    }, blockBefore.definition);
    check(!!swap, "the trainer swaps one exercise");
    const swapped = await shareFrom(browser, relay, swap.definition, "Six-week block");
    errors.push(swapped.errors);
    const swapSheet = await useLink(block.page, swapped.link);
    check(swapSheet.note === "Your workout in progress stays as it is, and your history stays. You stay in week 4 of 6. The update starts with your next session.",
      "the sheet says the client stays in week 4 of 6", swapSheet.note);
    const blockAfter = await durable(block.page), placeAfter = await place(block.page);
    const swappedRow = placeAfter.rows.find((row) => (row.slotId || row.id) === swap.slotId);
    check(swapSheet.rows.length === 1 && swapSheet.rows[0].tag === "Swapped" && swapSheet.rows[0].now === figures(swappedRow),
      "the swap's figures are week 4's, the week the client trains next", { shown: swapSheet.rows[0]?.now, week4: figures(swappedRow) });
    check(placeAfter.week === 4 && placeAfter.total === 6 && blockAfter.started === blockBefore.started && blockAfter.blockId === blockBefore.blockId &&
      blockAfter.programId === blockBefore.programId, "after Use the update the client is still in week 4 of the same block", placeAfter.week);
    const untouched = Object.keys(placeBefore.recs).filter((slot) => slot !== swap.slotId);
    const differing = untouched.filter((slot) => placeBefore.recs[slot] !== placeAfter.recs[slot]);
    check(untouched.length > 5 && differing.length === 0, "every unchanged exercise has the same next suggested load and sets as without the update",
      differing.map((slot) => firstDifference(JSON.parse(placeBefore.recs[slot]), JSON.parse(placeAfter.recs[slot]))));
    check(blockAfter.log === blockBefore.log && blockBefore.archive.length === 1 && blockAfter.archiveBytes === blockBefore.archiveBytes &&
      blockAfter.draft === blockBefore.draft, "history, archive and the workout in progress are byte-identical");

    // Rule a: an update shorter than the weeks already done cannot keep the client's place; it starts a new block.
    const shorter = await shareFrom(browser, relay, withCycles(blockAfter.definition, 3, []), "Three-week block");
    errors.push(shorter.errors);
    const shortSheet = await useLink(block.page, shorter.link);
    check(shortSheet.note === "Your workout in progress stays as it is, and your history stays. This update has 3 weeks and you are in week 4, so it starts a new block at week 1.",
      "a three-week update in week 4 says it starts a new block at week 1", shortSheet.note);
    const restarted = await durable(block.page), restartPlace = await place(block.page);
    check(restartPlace.week === 1 && restarted.blockId !== blockAfter.blockId && restarted.archive.length === blockAfter.archive.length + 1 &&
      restarted.log === blockAfter.log && restarted.draft === blockAfter.draft,
    "and it does: week 1 of a new block, the previous one archived, history and the workout in progress kept", { week: restartPlace.week });

    // The deload week and the review: the schedule of the in-place block, from week 4 on, is the one before the update.
    // (Read on a second client whose block took only the swap, as the first one has moved on.)
    const replay = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await replay.clock.install({ time: T0 });
    const second = await fresh(browser, relay, { context: replay });
    errors.push(second.errors);
    await activate(second.page, { name: "Six-week block", definition: JSON.parse(blockBefore.definition) });
    await at(second.page, T0 + 22 * DAY);
    const again = await shareFrom(browser, relay, swap.definition, "Six-week block");
    errors.push(again.errors);
    await useLink(second.page, again.link);
    const scheduleAfter = await schedule(second.page, T0);
    check(scheduleAfter === scheduleBefore && JSON.parse(scheduleAfter)[2].deload === true && JSON.parse(scheduleAfter)[2].review === true,
      "the deload stays in week 6 and the end-of-block review falls where it did", { before: scheduleBefore, after: scheduleAfter });
    await replay.close();
    await blockContext.close();

    // ---- The block's own changes: its length and its deload weeks (owner, 2026-11-28) -------------------------
    // The same client in week 4 of 6, deload in week 6. Each update changes only the block; Keep leaves it as it is.
    const weeksContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await weeksContext.clock.install({ time: T0 });
    const weeks = await fresh(browser, relay, { context: weeksContext });
    errors.push(weeks.errors);
    await activate(weeks.page, { name: "Six-week block", definition: JSON.parse(blockBefore.definition) });
    await at(weeks.page, T0 + 22 * DAY);
    const STAYS = "Your history and past programs stay.";
    const noteOf = async (definition) => {
      const shared = await shareFrom(browser, relay, definition, "Six-week block");
      errors.push(shared.errors);
      return shared.link;
    };
    const longer = await keepLink(weeks.page, await noteOf(withCycles(blockBefore.definition, 8, [8])));
    check(longer.note === `${STAYS} You stay in week 4. Your block is now 8 weeks. The recovery week is now week 8.`,
      "a longer update says the client stays in week 4 and gives the new length and deload week", longer.note);
    // The deload lines compare the weeks from the current one on. A change in a week already passed says nothing;
    // with no slot change either, the sheet has no count line.
    const earlier = await keepLink(weeks.page, await noteOf(withCycles(blockBefore.definition, 6, [2, 6])));
    check(earlier.note === `${STAYS} You stay in week 4 of 6. The update starts with your next session.` && earlier.title === "Program update" &&
      earlier.lead === "" && earlier.rows.length === 0, "a deload added in a week already passed, with week 6 kept, has no deload line and no count line", earlier);
    const scheduleKept = await durable(weeks.page);
    check(scheduleKept.definition === blockBefore.definition, "Keep left the block as it was");
    const passed = await useLink(weeks.page, await noteOf(withCycles(blockBefore.definition, 6, [2])));
    check(passed.note === `${STAYS} You stay in week 4 of 6. The update starts with your next session. There is no recovery week left in this block.`,
      "an update whose only deload is before the current week leaves no deload week", passed.note);
    const droppedDeload = await useLink(weeks.page, await noteOf(withCycles(blockBefore.definition, 6, [])));
    check(droppedDeload.note === `${STAYS} You stay in week 4 of 6. The update starts with your next session.`,
      "dropping a deload that was already passed has no deload line", droppedDeload.note);
    const intended = await keepLink(weeks.page, await noteOf(withCycles(blockBefore.definition, 6, [2])));
    check(intended.note === `${STAYS} You stay in week 4 of 6. The update starts with your next session. There is no recovery week left in this block.`,
      "a deload the update adds in a week already passed does not happen, and the sheet says none is left", intended.note);
    const movedSheet = await useLink(weeks.page, await noteOf(withCycles(blockBefore.definition, 6, [5])));
    check(movedSheet.note === `${STAYS} You stay in week 4 of 6. The update starts with your next session. The recovery week is now week 5.`,
      "an update that moves the deload says where it is now", movedSheet.note);
    const movedBlock = await durable(weeks.page);
    const movedSchedule = await schedule(weeks.page, T0);
    check(movedBlock.blockId === scheduleKept.blockId && movedBlock.started === scheduleKept.started &&
      movedSchedule === JSON.stringify([{ week: 4, deload: false, review: false }, { week: 5, deload: true, review: false },
        { week: 6, deload: false, review: true }, { week: 6, deload: false, review: true }]),
    "the deload follows the update from the current week on: week 5 is the deload week, week 6 is not, and the review stays in week 6", movedSchedule);

    // A block past its planned length: the client is in calendar week 7 of a six-week block that is not marked
    // complete. Any update to it, shorter, equal or longer, starts a new block at week 1 and says so.
    const NEW_BLOCK = `${STAYS} This program starts a new block at week 1.`;
    const overrun = await window7(weeks.page);
    const overShort = await keepLink(weeks.page, await noteOf(withCycles(movedBlock.definition, 3, [])));
    const overEqual = await keepLink(weeks.page, await noteOf(withCycles(movedBlock.definition, 6, [6])));
    const overLong = await useLink(weeks.page, await noteOf(withCycles(movedBlock.definition, 8, [8])));
    check(overrun.elapsed === 7 && overrun.total === 6 && [overShort, overEqual, overLong].every((shown) => shown.note === NEW_BLOCK && shown.title === "Program update"),
      "past the block's length, a shorter, an equal and a longer update each say they start a new block at week 1",
      { overrun, notes: [overShort.note, overEqual.note, overLong.note] });
    const overAfter = await durable(weeks.page), overPlace = await place(weeks.page);
    check(overPlace.week === 1 && overPlace.total === 8 && overAfter.blockId !== movedBlock.blockId &&
      overAfter.archive.length === movedBlock.archive.length + 1 && overAfter.log === movedBlock.log,
    "and Use the update does: week 1 of a new eight-week block, the previous one archived, history kept", { week: overPlace.week, total: overPlace.total });
    await weeksContext.close();

    // ---- Days per week changed part-way through a week ----------------------------------------------------------
    // 4 to 3: the client trained day 1 and day 4 this week, and the update removes day 4. The next session is the
    // one after the latest day the update still has (day 2); the week counts the days it still has (1 of 3).
    const four = await fresh(browser, relay);
    errors.push(four.errors);
    await activate(four.page, { name: "Four days" });
    await logWorkout(four.page, 0, { save: true });
    await logWorkout(four.page, 3, { save: true });
    const fourBefore = await durable(four.page), fourPlace = await place(four.page);
    const fewer = JSON.parse(fourBefore.definition);
    const trainingDays = fewer.days.filter((day) => day.kind === "training");
    // A definition is a seven-day week, so the trainer turns day 4 into a rest day.
    const dropped = fewer.days.find((day) => day.id === trainingDays[3].id);
    Object.assign(dropped, { kind: "rest", name: "Rest", slots: [] });
    if (fewer.request) fewer.request.daysPerWeek = 3;
    const toThree = await shareFrom(browser, relay, fewer, "Three days");
    errors.push(toThree.errors);
    const threeSheet = await useLink(four.page, toThree.link);
    const threePlace = await place(four.page);
    check(/^Your history and past programs stay\. You stay in week 1 of \d+\./.test(threeSheet.note), "4 to 3 days is an update that keeps the week", threeSheet.note);
    check(threePlace.week === fourPlace.week && threePlace.day === trainingDays[1].name && threePlace.planned === 3 && threePlace.done === 1,
      "4 to 3 days: the same week, next is day 2, and the week counts 1 of 3", { day: threePlace.day, planned: threePlace.planned, done: threePlace.done });
    await four.context.close();

    // 3 to 4: the client trained all three days, and the update adds a fourth. Next is the new day; the week is 3 of 4.
    const three = await fresh(browser, relay);
    errors.push(three.errors);
    await activate(three.page, { name: "Three days", days: 3 });
    for (const index of [0, 1, 2]) await logWorkout(three.page, index, { save: true });
    const threeBefore = await durable(three.page), beforeAdd = await place(three.page);
    // The trainer turns the last rest day of the week into a fourth training day: one exercise the program does not
    // use yet (a generated program never repeats one), on the third day's prescription.
    const added = await three.page.evaluate((json) => {
      const definition = JSON.parse(json), catalog = window.RepForgeExerciseCatalog.snapshot();
      const training = definition.days.filter((day) => day.kind === "training"), last = training.at(-1);
      const day = definition.days.filter((entry) => entry.kind === "rest").at(-1);
      const slot = JSON.parse(JSON.stringify(last.slots[0]));
      slot.id = `${slot.id}-trainer`;
      slot.order = 1;
      for (const cycle of slot.prescriptionsByCycle) for (const set of cycle.sets) set.id = `${set.id}-trainer`;
      Object.assign(day, { kind: "training", name: `${last.name} 2`, slots: [slot] });
      if (definition.request) definition.request.daysPerWeek = 4;
      const used = new Set(definition.days.flatMap((entry) => (entry.slots || []).map((item) => item.exerciseId)));
      let lastTry = null;
      for (const entry of catalog.exercises.filter((item) => !used.has(item.id)).slice(0, 400)) {
        const result = window.RepForgeProgramReview.applyEdit(JSON.parse(JSON.stringify(definition)), { kind: "swap", slotId: slot.id, exerciseId: entry.id },
          { compiler: window.RepForgeProgramCompiler, catalog, metrics: window.RepForgeExerciseMetrics });
        if (result.ok) return { definition: result.definition, name: day.name };
        lastTry = result;
      }
      throw new Error(JSON.stringify(lastTry).slice(0, 800));
    }, threeBefore.definition);
    check(!!added, "the trainer adds a fourth day");
    const more = added.definition;
    const toFour = await shareFrom(browser, relay, more, "Four days");
    errors.push(toFour.errors);
    await useLink(three.page, toFour.link);
    const fourAfter = await place(three.page);
    check(fourAfter.week === beforeAdd.week && fourAfter.day === added.name && fourAfter.planned === 4 && fourAfter.done === 3,
      "3 to 4 days: the same week, next is the new day, and the week counts 3 of 4", { day: fourAfter.day, planned: fourAfter.planned, done: fourAfter.done });
    await three.context.close();

    // ---- The relay's failures: the gate's errors in the sheet -------------------------------------------------
    const failing = await fresh(browser, relay);
    errors.push(failing.errors);
    await activate(failing.page, { name: "Upper/Lower block" });
    relay.mode = "down";
    await failing.page.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
    await waitSheet(failing.page, "error-unavailable");
    s = await sheet(failing.page);
    check(s.action === "Try again" && !s.use && !s.keep && await cookieOf(failing.context) !== null,
      "relay down: Try again, nothing changes, and the cookie stays for it", s);
    relay.mode = "up";
    await failing.page.locator("#relayUpdateAction").click();
    await waitSheet(failing.page, "ready");
    check(true, "Try again opens the update once the relay is back");
    await failing.page.locator("#relayUpdateClose").click();
    await waitClosed(failing.page);
    relay.records.clear();
    await failing.page.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
    await waitSheet(failing.page, "error-expired");
    s = await sheet(failing.page);
    check(/expired/.test(s.lead) && s.dismiss && !s.action && await cookieOf(failing.context) === null,
      "an expired link: its own message, Close only, and the cookie is cleared", s);
    await failing.page.locator("#relayUpdateDismiss").click();
    await waitClosed(failing.page);
    const truncated = new URL(link).hash.slice(0, -3);
    const reads = relay.requests.length;
    await failing.page.evaluate((hash) => { location.hash = hash; }, truncated);
    await waitSheet(failing.page, "error-incomplete");
    check(relay.requests.length === reads, "a truncated link is incomplete and asks the relay nothing");
    const unchanged = await durable(failing.page);
    check(unchanged.name === "Upper/Lower block", "none of the failures changed the program");
    await failing.context.close();

    // ---- An archive but no active program: the setup link's never-apply rule still holds (ADR 0026) -----------
    // The device archived a program and is not onboarded (the state the setup-link suite uses for the same rule).
    const archived = await fresh(browser, relay);
    errors.push(archived.errors);
    await activate(archived.page, { name: "First block" });
    await activate(archived.page, { name: "Second block" });
    await archived.page.evaluate(async () => {
      const state = JSON.parse(localStorage.getItem("repforge_v1"));
      state.programMeta.onboarded = false;
      localStorage.setItem("repforge_v1", JSON.stringify(state));
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open("repforge", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("kv");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(state, "repforge_v1");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await archived.page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(archived.page, { base: BASE });
    const archivedBefore = await archived.page.evaluate(() => localStorage.getItem("repforge_v1"));
    const held = JSON.parse(archivedBefore);
    const archivedReads = relay.requests.length;
    const stillValid = await shareFrom(browser, relay, JSON.parse(before.definition), "Upper/Lower block");
    errors.push(stillValid.errors);
    const readsAfterShare = relay.requests.length;
    await archived.page.evaluate((hash) => { location.hash = hash; }, new URL(stillValid.link).hash);
    await archived.page.waitForFunction(() => /initial setup/i.test(document.querySelector("#toast")?.textContent || ""), undefined, { timeout: 10000 });
    await archived.page.evaluate(() => window.__repforgeStorage.flush());
    const archivedSheet = await sheet(archived.page);
    check(held.programMeta.onboarded === false && held.programHistory.length > 0 && readsAfterShare > archivedReads &&
      relay.requests.length === readsAfterShare && !archivedSheet.open && archivedSheet.hash === "" && await cookieOf(archived.context) === null &&
      await archived.page.evaluate(() => localStorage.getItem("repforge_v1")) === archivedBefore,
    "a device with an archive but no active program is told the link only works at initial setup: no relay read, no sheet, no cookie, nothing written",
    { onboarded: held.programMeta.onboarded, archive: held.programHistory.length, open: archivedSheet.open, hash: archivedSheet.hash });
    await archived.context.close();

    check(errors.flat().length === 0, "no page errors", errors.flat());
  } catch (error) {
    failures.push(String(error?.stack || error));
    console.error(error?.stack || error);
  } finally {
    await browser.close();
  }
  console.log(`\nPlan 086 update: ${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

await main();
