#!/usr/bin/env node
/**
 * Plan 086 slice 4: the client sends their sessions to their trainer.
 *
 * A client starts a program a trainer handed over through the relay. The app then offers a Today card and a
 * permanent Program row, and one sheet that lists what goes and what stays. Nothing is uploaded before Send. Send
 * encrypts a training update on the device, uploads the ciphertext and shows a link to the trainer site as a QR
 * code with Copy link and Share link. This suite covers every approved state against a fake relay (so no request
 * reaches relay.taurifer.com) and decrypts what was uploaded to prove that earlier history, body weight, settings,
 * setup answers and device preferences are never in it:
 *
 *   the card (first send and later sends), Not now and its week, the Program row and its "nothing new" line,
 *   the sheet, relay unavailable (Try again only), link ready, nothing new with the status line, the next send
 *   starting after the last one, more than 120 sessions (the oldest 120, then the rest), and no handoff cookie.
 *
 * Run: node test/trainer-send-browser.mjs (REPFORGE_URL names a static server).
 */
import { launchChromium, waitForAppBoot } from "./browser.mjs";
import { fakeRelay, sealHandoff, RELAY_ORIGIN } from "./fixtures/relay-handoff.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const COOKIE = "repforge_setup_v1";
const DAY = 864e5;
// Values that must never appear in an upload. Each is planted in the state the encoder is forbidden to read.
const SENTINEL = { oldLift: "Zzyzx Old Block Lift", oldNote: "old-block-note-7f3a", oldBlock: "block_old-0000-4000-8000-000000000001", bodyweight: 77.7,
  restSec: 137, profileWeight: 91.3, birthDate: "1990-04-17", uiKey: "sentinelUiPref9c1" };

let passed = 0;
const failures = [];
function check(condition, message, detail) {
  if (condition) { passed++; console.log(`  ✓ ${message}`); }
  else { failures.push(message); console.log(`  ✗ ${message}`); if (detail !== undefined) console.log(`    ${JSON.stringify(detail).slice(0, 900)}`); }
}

async function fresh(browser, relay, { url = BASE, context = null } = {}) {
  if (!context) {
    context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] });
    await relay.install(context);
    // The system share sheet does not exist in automation: record what the app hands it.
    await context.addInitScript(() => {
      window.__shared = [];
      // Telemetry is on, and every event the app captures is kept for the privacy checks.
      window.localStorage.setItem("repforge_telemetry_enabled_v1", "true");
      window.__captured = [];
      let installed;
      Object.defineProperty(window, "RepForgeTelemetry", { configurable: true, get: () => installed, set(next) {
        installed = next;
        try { next.boot({ adapter: { capture: (name, properties) => window.__captured.push([name, { ...properties }]), setEnabled() {} },
          appVersion: "test", crypto: window.crypto, location: window.location, now: () => new Date(), releaseChannel: "preview", storage: window.localStorage }); }
        catch (error) { window.__telemetryBootError = String(error); }
      } });
      Object.defineProperty(navigator, "share", { configurable: true, value: async (data) => { window.__shared.push(data); } });
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error?.stack || error)));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
  return { context, page, errors };
}

const reload = async (page) => { await page.goto(BASE, { waitUntil: "domcontentloaded" }); await waitForAppBoot(page, { base: BASE }); };

/** Logs and saves one whole session on a training day through the production workout path. */
async function logSession(page, dayIndex) {
  const result = await page.evaluate(async ({ dayIndex }) => {
    const state = JSON.parse(localStorage.getItem("repforge_v1"));
    const day = state.programMeta.programDefinition.days.filter((entry) => entry.kind === "training")[dayIndex].name;
    await window.__repforgeEnterWorkout({ day });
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
    const finished = await window.__repforgeSaveWorkout();
    await window.__repforgeStorage.flush();
    return { saved: !!(finished?.localOk || finished?.idbOk), reason: finished?.reason || null };
  }, { dayIndex });
  await page.evaluate(() => window.__repforgeSessionSummary?.close?.());
  await page.waitForFunction(() => !document.querySelector("#sessionSummary")?.classList.contains("is-open"), undefined, { timeout: 10000 }).catch(() => {});
  return result;
}

/** Rewrites the durable state in both stores, as a restored device would hold it, then boots the app on it. */
async function rewriteState(page, mutate, arg) {
  await page.evaluate(async ({ mutate, arg }) => {
    await window.__repforgeStorage.flush();
    const raw = JSON.parse(localStorage.getItem("repforge_v1"));
    // eslint-disable-next-line no-new-func
    new Function("state", "arg", mutate)(raw, arg);
    raw._storageRevision = (raw._storageRevision || 0) + 1;
    if (window.__repforgeValidateStateShape(raw) !== true) throw new Error("the fixture is not a valid durable state");
    localStorage.setItem("repforge_v1", JSON.stringify(raw));
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("repforge", 1);
      req.onsuccess = () => { const tx = req.result.transaction("kv", "readwrite");
        tx.objectStore("kv").put(raw, "repforge_v1");
        tx.oncomplete = () => { req.result.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
      req.onerror = () => reject(req.error);
    });
  }, { mutate: `(${mutate.toString()})(state, arg)`, arg });
  await reload(page);
}

/** Adds `count` saved sessions to the current block, copied from its first saved session, one per day ending `endDaysAgo` days ago. */
function addSessions(state, { count, endDaysAgo, tag, rows = Infinity }) {
  const blockId = state.programMeta.blockId;
  const first = state.log.find((row) => row.blockId === blockId).session;
  // `rows` keeps a large fixture inside the browser's storage quota.
  const template = state.log.filter((row) => row.session === first).slice(0, rows);
  for (let index = 0; index < count; index++) {
    const at = new Date(Date.now() - (endDaysAgo + (count - 1 - index)) * 864e5 - 3600e3);
    const session = `${tag}-${String(index + 1).padStart(3, "0")}`;
    for (const [n, row] of template.entries())
      state.log.push({ ...JSON.parse(JSON.stringify(row)), id: `${session}-${n}`, session, created: at.toISOString(), date: at.toISOString().slice(0, 10) });
  }
}

/** Plants everything a training update must never carry. */
function plantExcluded(state, sentinel) {
  const blockId = state.programMeta.blockId;
  const template = state.log.filter((row) => row.blockId === blockId);
  const at = new Date(Date.now() - 200 * 864e5);
  for (const [n, row] of template.entries())
    state.log.push({ ...JSON.parse(JSON.stringify(row)), id: `old-${n}`, session: "old-session-1", blockId: sentinel.oldBlock, name: sentinel.oldLift,
      performedName: sentinel.oldLift, notes: sentinel.oldNote, exNote: sentinel.oldNote, created: at.toISOString(), date: at.toISOString().slice(0, 10) });
  for (const row of state.log) { row.bodyweight = sentinel.bodyweight; if (row.loadingContext) row.loadingContext.bodyweightKg = sentinel.bodyweight; }
  state.settings.restSec = sentinel.restSec;
  state.profile = { ...(state.profile || {}), weightKg: sentinel.profileWeight, birthDate: sentinel.birthDate };
  const ui = JSON.parse(localStorage.getItem("repforge_ui_v1") || "{}");
  ui[sentinel.uiKey] = true; ui.theme = "dark";
  localStorage.setItem("repforge_ui_v1", JSON.stringify(ui));
}

const durable = (page) => page.evaluate(() => {
  const state = JSON.parse(localStorage.getItem("repforge_v1"));
  const blockId = state.programMeta.blockId;
  const sessions = new Map();
  for (const row of state.log) if (row.blockId === blockId && !sessions.has(row.session)) sessions.set(row.session, row.created);
  return { trainer: state.programMeta.trainer || null, send: state.programMeta.trainerSend || null, blockId, name: state.programMeta.name,
    sessions: [...sessions].map(([id, created]) => ({ id, created })).sort((a, b) => Date.parse(a.created) - Date.parse(b.created)) };
});

const card = (page) => page.evaluate(() => {
  const el = document.getElementById("todaySendCard");
  if (!el || el.classList.contains("hidden")) return null;
  return { label: el.querySelector(".section-label")?.textContent, body: el.querySelectorAll("p")[1]?.textContent,
    actions: [...el.querySelectorAll("button")].map((button) => button.textContent) };
});

const sheet = (page) => page.evaluate(() => {
  const el = document.getElementById("relaySendSheet");
  const shown = (id) => { const node = document.getElementById(id); return !!node && !node.classList.contains("hidden") && !node.hidden; };
  const text = (id) => (shown(id) ? document.getElementById(id).textContent : "");
  const items = (id) => (shown(id) ? [...document.querySelectorAll(`#${id} li`)].map((li) => li.textContent) : []);
  return {
    open: !!el && !el.hidden && el.classList.contains("is-open"), state: el?.dataset.relaySend || "",
    title: text("relaySendTitle"), sub: text("relaySendFor"), warn: text("relaySendWarn"), lead: text("relaySendLead"),
    status: text("relaySendStatus"), hint: text("relaySendHint"), goes: items("relaySendGoes"), stays: items("relaySendStays"),
    note: text("relaySendNote"), ready: text("relaySendReady"), link: document.getElementById("relaySendLink")?.textContent || "",
    qr: shown("relaySendQr") && !!document.querySelector("#relaySendQr svg"),
    buttons: [...document.querySelectorAll("#relaySendFoot button")].filter((button) => !button.classList.contains("hidden")).map((button) => button.textContent),
    all: el?.textContent || "",
  };
});

const waitSheet = (page, state) => page.waitForFunction((value) => {
  const el = document.getElementById("relaySendSheet");
  return el?.dataset.relaySend === value && el.classList.contains("is-open");
}, state, { timeout: 15000 });

async function openFromCard(page) {
  await page.locator('nav button[data-view="log"]').click().catch(() => {});
  await page.locator("#sendCardSend").click();
}
async function openFromRow(page) {
  await page.locator('nav button[data-view="program"]').click();
  await page.locator("#sendProgramSessions").scrollIntoViewIfNeeded();
  await page.locator("#sendProgramSessions").click();
}
async function closeSheet(page) {
  await page.locator("#relaySendClose").click();
  await page.waitForFunction(() => document.getElementById("relaySendSheet")?.hidden === true, undefined, { timeout: 10000 });
}
const rowLine = (page) => page.evaluate(() => {
  const row = document.getElementById("sendProgramSessions");
  return row ? { title: row.querySelector(".listrow__title")?.textContent, sub: row.querySelector(".listrow__sub")?.textContent ?? null } : null;
});
const cookieOf = async (context) => (await context.cookies()).find((cookie) => cookie.name === COOKIE)?.value ?? null;

/** Reads the uploaded record back with the app's own relay client and decodes it with the production codec. */
async function openUpload(page, link) {
  return page.evaluate(async ({ link, origin }) => {
    const received = await window.RepForgeTrainerRelay.receive(link, { serviceOrigin: origin });
    if (!received.ok) return { ok: false, code: received.code };
    const catalog = window.RepForgeExerciseCatalog.snapshot(), Compiler = window.RepForgeProgramCompiler;
    const decoded = window.RepForgeTrainerDocuments.decodeTrainingUpdate(received.text, {
      builtInIds: new Set(catalog.exercises.map((exercise) => exercise.id)), catalogSnapshot: catalog,
      validateProgramDefinition: Compiler.validateProgramDefinition, generateProgram: Compiler.generateProgram, generatorVersion: Compiler.GENERATOR_VERSION,
    });
    const parsed = JSON.parse(received.text);
    return { ok: decoded.ok, code: decoded.code || null, text: received.text, keys: Object.keys(parsed).sort(), programKeys: Object.keys(parsed.program).sort(),
      sessionKeys: [...new Set(parsed.sessions.flatMap((session) => Object.keys(session)))].sort(),
      setKeys: [...new Set(parsed.sessions.flatMap((session) => session.sets.flatMap((set) => Object.keys(set))))].sort(),
      sessions: parsed.sessions.map((session) => ({ id: session.id, completedAt: session.completedAt })) };
  }, { link, origin: RELAY_ORIGIN });
}

function excludedLeaks(text) {
  const leaks = [];
  for (const [name, value] of Object.entries({ "an earlier program's lift": SENTINEL.oldLift, "an earlier program's note": SENTINEL.oldNote,
    "an earlier block": SENTINEL.oldBlock, "an earlier session": "old-session-1", "a setup answer (birth date)": SENTINEL.birthDate, "a device preference": SENTINEL.uiKey }))
    if (text.includes(value)) leaks.push(name);
  // Numbers are matched as whole JSON values, so a digit run inside an id is not a false alarm.
  for (const [name, value] of Object.entries({ "body weight": SENTINEL.bodyweight, "a setting (rest seconds)": SENTINEL.restSec, "a setup answer (weight)": SENTINEL.profileWeight }))
    if (new RegExp(`[:\\[,]${String(value).replace(".", "\\.")}[,}\\]]`).test(text)) leaks.push(name);
  for (const field of ["bodyweight", "bodyweightKg", "loadingContext", "settings", "restSec", "profile", "weightKg", "birthDate", "theme", "trainer", "trainerSend", "blockId", "programHistory"])
    if (text.includes(`"${field}":`)) leaks.push(`field ${field}`);
  return leaks;
}

async function main() {
  const browser = await launchChromium();
  const relay = fakeRelay();
  const errors = [];
  try {
    // ---- A program that did not come from a trainer has no card and no row -----------------------------------------
    const solo = await fresh(browser, relay);
    errors.push(solo.errors);
    await solo.page.evaluate(async () => {
      const catalog = window.RepForgeExerciseCatalog.snapshot();
      const mapped = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({ desiredResult: "muscle_growth", structuredExperience: "6_to_24m",
        daysPerWeek: 3, sessionMinutes: 60, environment: { kind: "commercial_gym" } }, catalog);
      await window.__repforgeFinalizeProgramSetup({ programDefinition: window.RepForgeProgramCompiler.generateProgram(mapped.value, catalog).value,
        name: "My own block", answers: {}, destination: "log", origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend",
        entrySource: { route: "recommend", fingerprint: "trainer-send" } });
      await window.__repforgeStorage.flush();
    });
    await reload(solo.page);
    check((await logSession(solo.page, 0)).saved, "a lifter's own program logs a session");
    await reload(solo.page);
    await solo.page.locator('nav button[data-view="program"]').click();
    await solo.page.waitForSelector("#shareProgramSetup");
    check(await card(solo.page) === null && await rowLine(solo.page) === null, "a program that did not come from a trainer shows no card and no row");
    // The handoff the client will open, sealed by the app's own encoder.
    const hash = await sealHandoff(solo.page, relay, { name: "Upper/Lower block", trainer: { displayName: "Rafael Lima", registration: "CREF 012345-G/SP" }, message: "Start light." });
    await solo.context.close();

    // ---- The client starts the trainer's program ------------------------------------------------------------------
    const client = await fresh(browser, relay, { url: BASE + hash });
    errors.push(client.errors);
    const { page, context } = client;
    await page.waitForFunction(() => ["ready", "invalid"].includes(window.__repforgeSharedSetup?.status), undefined, { timeout: 15000 });
    await page.locator("#firstRunSharedStart").click();
    await page.waitForFunction(() => document.querySelector("#onboarding")?.classList.contains("active"), undefined, { timeout: 15000 });
    await page.locator("#entryActivate").click();
    await page.waitForFunction(() => !document.querySelector("#onboarding")?.classList.contains("active"), undefined, { timeout: 15000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    let d = await durable(page);
    check(d.trainer?.displayName === "Rafael Lima" && d.trainer?.registration === "CREF 012345-G/SP" && d.send === null,
      "the program keeps the trainer's attribution from the handoff", d.trainer);
    check(await card(page) === null, "no card before a session is logged");
    await page.locator('nav button[data-view="program"]').click();
    await page.waitForSelector("#sendProgramSessions");
    let row = await rowLine(page);
    check(row?.title === "Send your sessions to Rafael" && row?.sub === null, "the Program row is there from the start, with no second line before a session exists", row);
    const order = await page.evaluate(() => [...document.querySelectorAll("#programOverview > button.listrow")].map((button) => button.id));
    check(order.indexOf("sendProgramSessions") === order.indexOf("shareProgramSetup") - 1 && order.indexOf("sendProgramSessions") > order.indexOf("exportProgramText"),
      "the row sits above Share setup link", order);
    await openFromRow(page);
    await waitSheet(page, "nothing");
    let s = await sheet(page);
    check(s.title === "Send to Rafael" && s.lead === "" && s.hint === "Finish a session of this program, then send again."
      && s.buttons.join("|") === "Close" && s.status === "", "with no session yet the sheet says there is nothing to send", s);
    await closeSheet(page);

    // ---- The Today card -------------------------------------------------------------------------------------------
    check((await logSession(page, 0)).saved, "the client logs a session of the trainer's program");
    await reload(page);
    let c = await card(page);
    check(c?.label === "For Rafael Lima" && c?.body === "1 session since you started this program" && c?.actions.join("|") === "Send to Rafael|Not now",
      "the Today card counts sessions since the program started, before the first send", c);
    await rewriteState(page, addSessions, { count: 9, endDaysAgo: 1, tag: "first" });
    await rewriteState(page, plantExcluded, SENTINEL);
    c = await card(page);
    check(c?.body === "10 sessions since you started this program", "the card counts every session of this program and none from before it", c);
    row = await (async () => { await page.locator('nav button[data-view="program"]').click(); await page.waitForSelector("#sendProgramSessions"); return rowLine(page); })();
    check(row?.sub === "10 sessions since you started this program", "the Program row shows the same count", row);
    await page.locator('nav button[data-view="log"]').click();

    // ---- Not now while the first send is still being saved (#1079) -------------------------------------------------
    await page.evaluate(() => {
      const io = window.RepForgeDurableState.storageIO, writeIdb = io.writeIdb;
      const gate = new Promise((resolve) => { window.__releaseHeldSave = resolve; });
      io.writeIdb = async (snapshot) => { io.writeIdb = writeIdb; window.__saveHeld = true; await gate; return writeIdb(snapshot); };
    });
    await openFromCard(page);
    await waitSheet(page, "review");
    await page.locator("#relaySendSend").click();
    await page.waitForFunction(() => window.__saveHeld === true);
    await page.locator("#relaySendClose").click();
    await page.locator("#sendCardDismiss").click();
    await page.evaluate(() => window.__releaseHeldSave());
    await page.waitForFunction(() => document.getElementById("todaySendCard")?.classList.contains("hidden"), undefined, { timeout: 10000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    d = await durable(page);
    check(typeof d.send?.snoozedAt === "string" && d.send.lastSentAt === d.sessions.at(-1).created && typeof d.send.linkCreatedAt === "string",
      "Not now keeps the time of a send that was still being saved", d.send);
    relay.records.delete([...relay.records.keys()].at(-1));
    await rewriteState(page, (state) => { delete state.programMeta.trainerSend; });

    // ---- Not now: back at most once a week ----------------------------------------------------------------------------
    await page.locator("#sendCardDismiss").click();
    await page.waitForFunction(() => document.getElementById("todaySendCard")?.classList.contains("hidden"), undefined, { timeout: 10000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    d = await durable(page);
    check(typeof d.send?.snoozedAt === "string" && d.send.lastSentAt === null && d.send.blockId === d.blockId, "Not now is remembered with the program, and nothing is marked sent", d.send);
    await reload(page);
    check(await card(page) === null, "the card stays away after a reload");
    await rewriteState(page, (state) => { state.programMeta.trainerSend.snoozedAt = new Date(Date.now() - 6 * 864e5).toISOString(); });
    check(await card(page) === null, "six days after Not now the card is still away");
    await page.locator('nav button[data-view="program"]').click();
    await page.waitForSelector("#sendProgramSessions");
    check((await rowLine(page))?.sub === "10 sessions since you started this program", "the Program row stays while the card is away");
    await rewriteState(page, (state) => { state.programMeta.trainerSend.snoozedAt = new Date(Date.now() - 8 * 864e5).toISOString(); });
    check((await card(page))?.body === "10 sessions since you started this program", "a week after Not now the card is back");

    // ---- The sheet: what goes, what stays, and nothing uploaded before Send ---------------------------------------
    relay.requests.length = 0;
    await openFromCard(page);
    await waitSheet(page, "review");
    s = await sheet(page);
    check(s.title === "Send to Rafael" && s.sub === "Upper/Lower block · since you started it", "the sheet names the trainer and the program", s);
    check(s.goes.length === 2 && /^10 sessions since .+: exercises, loads, reps, effort and notes$/.test(s.goes[0]) && s.goes[1] === "Your current program",
      "what goes: the sessions and the current program", s.goes);
    check(s.stays.join("|") === "Everything from before this program|Body weight, your setup answers and app settings",
      "what stays on this device (nothing was sent before, so no \"already sent\" line)", s.stays);
    check(s.note === "An encrypted copy is kept for up to 7 days. Anyone with the link can open it." && s.buttons.join("|") === "Send",
      "the 7-day and bearer disclosure sits with the one action, Send", { note: s.note, buttons: s.buttons });
    check(relay.requests.length === 0 && relay.records.size === 1, "opening the sheet uploads nothing", relay.requests);

    // ---- Relay unavailable: nothing left this device, Try again only ----------------------------------------------
    relay.mode = "down";
    await page.locator("#relaySendSend").click();
    await waitSheet(page, "unavailable");
    s = await sheet(page);
    check(s.warn === "Couldn't create the link. Your trainer received nothing." && s.hint === "Check your connection and try again." && s.buttons.join("|") === "Try again",
      "with the relay unreachable the sheet offers Try again only", s);
    check(s.goes.length === 0 && !s.qr && s.link === "" && !/file/i.test(s.all), "there is no link, no code and no file fallback");
    d = await durable(page);
    check(d.send.lastSentAt === null && d.send.linkCreatedAt === null, "a failed send marks nothing as sent", d.send);

    // ---- Link ready -----------------------------------------------------------------------------------------------
    relay.mode = "up";
    relay.requests.length = 0;
    await page.locator("#relaySendRetry").click();
    await waitSheet(page, "ready");
    await page.evaluate(() => window.__repforgeStorage.flush());
    s = await sheet(page);
    check(/^https:\/\/studio\.taurifer\.com\/#r=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/.test(s.link) && s.link.length === 97,
      "Try again creates a 97-character link to the trainer site", { length: s.link.length });
    check(s.title === "Ready for Rafael" && s.qr && /^Send the link, or let Rafael scan the code\. It works for 7 days, until .+\.$/.test(s.ready)
      && s.buttons.join("|") === "Copy link|Share link", "the link-ready sheet shows the QR code, the expiry, Copy link and Share link", s);
    const firstLink = s.link;
    check(relay.requests.length === 1 && relay.requests[0].path === "/v1/relay/records" && relay.requests.every((request) => request.credentials === "omitted"),
      "one create request reached the relay, without credentials", relay.requests);
    const [recordId, key] = firstLink.split("#r=")[1].split(".");
    const stored = relay.records.get(recordId);
    check(!!stored && Object.keys(stored).sort().join(",") === "ciphertext,expiresAt,nonce,v" && !JSON.stringify(stored).includes(key)
      && !JSON.stringify(stored).includes("Rafael") && !JSON.stringify(stored).includes("sessions"),
      "the relay received ciphertext only: no key, no name, no plaintext", stored ? Object.keys(stored) : null);
    check(await cookieOf(context) === null && !(await page.evaluate(() => document.cookie)).includes(COOKIE), "a training update sets no handoff cookie");
    let upload = await openUpload(page, firstLink);
    check(upload.ok && upload.keys.join(",") === "kind,program,sessions,version" && upload.sessions.length === 10,
      "the upload decrypts to a valid training update with the ten sessions", { ok: upload.ok, code: upload.code, keys: upload.keys, n: upload.sessions?.length });
    check(upload.programKeys.every((name) => ["name", "definition", "customExercises"].includes(name)), "its program part is the program only", upload.programKeys);
    const allowed = await page.evaluate(() => ({ session: [...window.RepForgeTrainerDocuments.SESSION_KEYS], set: [...window.RepForgeTrainerDocuments.SET_KEYS] }));
    check(upload.sessionKeys.every((name) => allowed.session.includes(name)) && upload.setKeys.every((name) => allowed.set.includes(name)),
      "its sessions hold allowlisted fields only", { session: upload.sessionKeys, set: upload.setKeys });
    console.log(`    (10 full sessions: ${upload.text.length} characters of JSON, ${stored.ciphertext.length} base64url characters of ciphertext)`);
    let leaks = excludedLeaks(upload.text);
    check(leaks.length === 0, "earlier history, body weight, settings, setup answers and device preferences are not in the upload", leaks);
    check(!upload.text.includes("Rafael") && !upload.text.includes("CREF"), "the trainer's name is not in the upload either");
    d = await durable(page);
    check(d.send.lastSentAt === d.sessions.at(-1).created && Number.isFinite(Date.parse(d.send.linkCreatedAt)),
      "the device records the completion time of the newest session sent", d.send);
    await page.locator("#relaySendCopy").click();
    await page.waitForFunction(() => !document.querySelector("#toast")?.classList.contains("hidden"), undefined, { timeout: 5000 }).catch(() => {});
    check(await page.evaluate(() => navigator.clipboard.readText()) === firstLink, "Copy link copies the link");
    await page.locator("#relaySendShare").click();
    const shared = await page.evaluate(() => window.__shared);
    check(shared.length === 1 && Object.keys(shared[0]).join(",") === "url" && shared[0].url === firstLink, "Share link hands the system the link and nothing else", shared);
    const outbound = await page.evaluate(() => JSON.stringify(window.__shared));
    check(!outbound.includes("Upper/Lower"), "the share carries no program name");
    const events = await page.evaluate(() => ({ list: window.__captured, error: window.__telemetryBootError || null }));
    const eventText = JSON.stringify(events.list);
    const sendEvents = events.list.filter(([name]) => name === "relay_send_outcome").map(([, properties]) => properties);
    check(events.error === null && sendEvents.length === 1 && sendEvents[0].action === "link_ready", "a link that is ready sends one relay_send_outcome link_ready event, and the failed attempt sent none", sendEvents);
    check(!eventText.includes("Rafael") && !eventText.includes("CREF") && !eventText.includes("studio.taurifer") && !eventText.includes(recordId) && !eventText.includes(key)
      && !events.list.some(([, properties]) => Object.values(properties).includes(10)),
      "no event carries the name, registration, link, record id, key or the number of sessions", events.list.map(([name]) => name));
    await closeSheet(page);

    // ---- Afterwards: the status says a link was created, never "Sent" ---------------------------------------------
    check(await card(page) === null, "the card goes once everything waiting was sent");
    await page.locator('nav button[data-view="program"]').click();
    await page.waitForSelector("#sendProgramSessions");
    check((await rowLine(page))?.sub === "No new sessions since your last send", "the Program row says there is nothing new");
    await openFromRow(page);
    await waitSheet(page, "nothing");
    s = await sheet(page);
    check(/^No new sessions since you last sent, on .+\.$/.test(s.lead) && s.hint === "Finish a session of this program, then send again." && s.buttons.join("|") === "Create the link again|Close",
      "the sheet says nothing is new and when the last send was, and offers to create the link again", s);
    check(/^Link for Rafael created [A-Z][a-z]+ \d{1,2}$/.test(s.status) && !/\bSent\b/.test(s.all), "the status reads \"Link for Rafael created\" with the date, never \"Sent\"", s.status);
    check(relay.requests.filter((request) => request.path === "/v1/relay/records").length === 1, "and nothing was uploaded again", relay.requests);

    // ---- A link that was never handed over can be made again: the same sessions, and the marker does not move -----
    const markerBefore = (await durable(page)).send;
    check(markerBefore.prevSentAt === null, "the record keeps the marker before the last send (the block's start here)", markerBefore);
    await page.locator("#relaySendAgain").click();
    await waitSheet(page, "ready");
    await page.evaluate(() => window.__repforgeStorage.flush());
    s = await sheet(page);
    const againUpload = await openUpload(page, s.link);
    check(s.link !== firstLink && s.title === "Ready for Rafael" && s.qr && againUpload.ok
      && againUpload.sessions.map((session) => session.id).join() === upload.sessions.map((session) => session.id).join(),
      "Create the link again makes a new link that carries exactly the sessions of the last send", { n: againUpload.sessions?.length });
    check(excludedLeaks(againUpload.text).length === 0, "with none of the excluded data", excludedLeaks(againUpload.text));
    d = await durable(page);
    check(d.send.lastSentAt === markerBefore.lastSentAt && d.send.prevSentAt === null, "the marker does not move", d.send);
    await closeSheet(page);
    check(await card(page) === null && (await rowLine(page))?.sub === "No new sessions since your last send", "and nothing new is offered");

    // ---- The next send starts where the last one stopped ---------------------------------------------------------
    await page.locator('nav button[data-view="log"]').click();
    check((await logSession(page, 1)).saved, "the client logs another session");
    await reload(page);
    c = await card(page);
    check(c?.body === "1 session since your last send", "the card counts sessions since the last send", c);
    relay.requests.length = 0;
    await openFromCard(page);
    await waitSheet(page, "review");
    s = await sheet(page);
    check(/^Upper\/Lower block · since .+$/.test(s.sub) && !/started/.test(s.sub) && /^1 session since .+: exercises, loads, reps, effort and notes$/.test(s.goes[0]),
      "the sheet counts from the last send", s);
    check(s.stays.join("|") === "Everything from before this program|Sessions you already sent|Body weight, your setup answers and app settings",
      "sessions already sent stay on this device", s.stays);
    await page.locator("#relaySendSend").click();
    await waitSheet(page, "ready");
    await page.evaluate(() => window.__repforgeStorage.flush());
    s = await sheet(page);
    upload = await openUpload(page, s.link);
    d = await durable(page);
    check(upload.ok && upload.sessions.length === 1 && upload.sessions[0].id === d.sessions.at(-1).id && s.link !== firstLink,
      "the second send carries only the new session, under a new link", upload.sessions);
    check(d.send.prevSentAt === markerBefore.lastSentAt, "the record now keeps the first send's marker as the one before", d.send);
    check(excludedLeaks(upload.text).length === 0, "and still none of the excluded data", excludedLeaks(upload.text));
    await closeSheet(page);

    // ---- More than 120 sessions: the oldest 120 now, the rest with the next send -----------------------------------
    await rewriteState(page, addSessions, { count: 134, endDaysAgo: 0, tag: "many", rows: 2 });
    // The copies above are dated before the last send; move the marker back so all 134 are waiting.
    await rewriteState(page, (state) => { state.programMeta.trainerSend.lastSentAt = new Date(Date.now() - 400 * 864e5).toISOString(); });
    d = await durable(page);
    const waiting = d.sessions.filter((session) => Date.parse(session.created) > Date.parse(d.send.lastSentAt));
    c = await card(page);
    check(waiting.length === 145 && c?.body === "145 sessions since your last send", "145 sessions are waiting", { waiting: waiting.length, card: c });
    relay.requests.length = 0;
    await openFromCard(page);
    await waitSheet(page, "too-many");
    s = await sheet(page);
    check(s.warn === "That's 145 sessions, and one send carries at most 120." && s.hint === "The other 25 go in your next send."
      && s.buttons.join("|") === "Send the first 120" && s.goes.length === 0 && s.stays.length === 3
      && s.note === "An encrypted copy is kept for up to 7 days. Anyone with the link can open it.",
      "above 120 the sheet offers to send the first 120 and says the rest go next time", s);
    await page.locator("#relaySendSend").click();
    await waitSheet(page, "ready");
    await page.evaluate(() => window.__repforgeStorage.flush());
    s = await sheet(page);
    upload = await openUpload(page, s.link);
    check(upload.ok && upload.sessions.length === 120 && upload.sessions.map((session) => session.id).join() === waiting.slice(0, 120).map((session) => session.id).join(),
      "the send carries the oldest 120 sessions", { ok: upload.ok, code: upload.code, n: upload.sessions?.length });
    d = await durable(page);
    check(d.send.lastSentAt === waiting[119].created, "the marker moves to the 120th session", d.send);
    await closeSheet(page);
    c = await card(page);
    check(c?.body === "25 sessions since your last send", "the other 25 are still waiting", c);
    await openFromCard(page);
    await waitSheet(page, "review");
    await page.locator("#relaySendSend").click();
    await waitSheet(page, "ready");
    s = await sheet(page);
    upload = await openUpload(page, s.link);
    check(upload.ok && upload.sessions.map((session) => session.id).join() === waiting.slice(120).map((session) => session.id).join(),
      "the next send carries exactly the rest: no session is dropped or sent twice", { n: upload.sessions?.length });
    await closeSheet(page);
    check(await cookieOf(context) === null, "no handoff cookie exists after any send");

    // ---- Closing the sheet mid-upload sends nothing on and marks nothing -------------------------------------------
    await rewriteState(page, addSessions, { count: 1, endDaysAgo: 0, tag: "late" });
    await rewriteState(page, (state) => { state.programMeta.trainerSend.lastSentAt = new Date(Date.now() - 2 * 3600e3).toISOString(); });
    const before = (await durable(page)).send;
    relay.mode = "hold";
    await openFromCard(page);
    await waitSheet(page, "review");
    await page.locator("#relaySendSend").click();
    await waitSheet(page, "review-creating");
    check(await page.evaluate(() => document.getElementById("relaySendSend").disabled), "Send waits while the link is created");
    await closeSheet(page);
    relay.mode = "up";
    check(JSON.stringify((await durable(page)).send) === JSON.stringify(before), "closing the sheet before the link exists marks nothing as sent");

    // ---- The marker cannot be saved: the link still works and the next send repeats those sessions ---------------
    await openFromCard(page);
    await waitSheet(page, "review");
    await page.evaluate(() => {
      const setItem = Storage.prototype.setItem;
      window.__restoreStorage = () => { Storage.prototype.setItem = setItem; };
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith("repforge_pending_v1") || key === "repforge_v1") throw new DOMException("quota", "QuotaExceededError");
        return setItem.call(this, key, value);
      };
    });
    await page.locator("#relaySendSend").click();
    await waitSheet(page, "ready");
    s = await sheet(page);
    const unsaved = await openUpload(page, s.link);
    await page.evaluate(() => window.__restoreStorage());
    check(unsaved.ok && unsaved.sessions.length >= 1 && s.qr, "when the record cannot be saved the link is still created and shown", { n: unsaved.sessions?.length });
    await closeSheet(page);
    c = await card(page);
    check(JSON.stringify((await durable(page)).send) === JSON.stringify(before) && new RegExp(`^${unsaved.sessions.length} sessions? since your last send$`).test(c?.body || ""),
      "nothing is claimed as sent: the marker is unchanged and the card still offers the sessions", { card: c });
    await openFromCard(page);
    await waitSheet(page, "review");
    await page.locator("#relaySendSend").click();
    await waitSheet(page, "ready");
    await page.evaluate(() => window.__repforgeStorage.flush());
    upload = await openUpload(page, (await sheet(page)).link);
    check(upload.ok && upload.sessions.map((session) => session.id).join() === unsaved.sessions.map((session) => session.id).join()
      && (await durable(page)).send.lastSentAt === upload.sessions.at(-1).completedAt,
      "the next send repeats those sessions and records them", { n: upload.sessions?.length });
    await closeSheet(page);

    // ---- What must not carry the trainer or the sending record ---------------------------------------------------
    const outside = await page.evaluate(() => JSON.stringify(window.__repforgeSharedSetup.buildPayload()));
    check(!outside.includes("Rafael") && !outside.includes("trainerSend") && !outside.includes("lastSentAt"), "a setup link carries neither the trainer nor the sending record");

    // ---- A program update names who the sessions go to next; the sending record stays with the block -----------------
    const current = await page.evaluate(() => window.__repforgeSharedSetup.buildPayload().program);
    const updateHash = await sealHandoff(page, relay, { name: current.name, definition: current.definition, customExercises: current.customExercises || null,
      trainer: { displayName: "Ana Souza" } });
    const sendBefore = (await durable(page)).send;
    await page.evaluate((value) => { location.hash = value; }, updateHash);
    await page.waitForFunction(() => document.getElementById("relayUpdateSheet")?.dataset.relayUpdate === "ready", undefined, { timeout: 20000 });
    await page.locator("#relayUpdateUse").click();
    await page.waitForFunction(() => document.getElementById("relayUpdateSheet")?.hidden === true, undefined, { timeout: 20000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    d = await durable(page);
    check(d.trainer?.displayName === "Ana Souza" && !d.trainer.registration, "a program update from another trainer changes who the sessions go to", d.trainer);
    check(JSON.stringify(d.send) === JSON.stringify(sendBefore), "an update in place keeps what was already sent", d.send);
    await page.locator('nav button[data-view="program"]').click();
    await page.waitForSelector("#sendProgramSessions");
    check((await rowLine(page))?.title === "Send your sessions to Ana", "and the Program row names them", await rowLine(page));
    check(await cookieOf(context) === null, "the answered update leaves no cookie");

    // ---- The trainer's name and the sending record stay out of everything else that leaves the device ----------------
    const download = page.waitForEvent("download");
    await page.evaluate(() => document.getElementById("exportProgram").click());
    const programFile = await (await import("node:fs/promises")).readFile(await (await download).path(), "utf8");
    check(JSON.parse(programFile).kind === "taurifer-program" && !/Ana Souza|Rafael|trainerSend|lastSentAt/.test(programFile), "a program file carries neither");
    await page.locator('nav button[data-view="program"]').click();
    await page.locator("#shareProgramSetup").scrollIntoViewIfNeeded();
    await page.locator("#shareProgramSetup").click();
    await page.waitForSelector('#shareSetupSheet[data-relay="start"]', { timeout: 20000 });
    await page.locator("#shareSetupCreate").click();
    await page.waitForSelector('#shareSetupSheet[data-relay="ready"]', { timeout: 20000 });
    const ownShare = await page.evaluate(async (origin) => (await window.RepForgeTrainerRelay.receive(document.getElementById("shareSetupLink").textContent, { serviceOrigin: origin })).text || "", RELAY_ORIGIN);
    check(ownShare.includes("taurifer-program-handoff") && !/Ana Souza|Rafael|trainerSend|lastSentAt/.test(ownShare), "a program the client shares themselves carries neither");
    await page.locator("#shareSetupClose").click();
    await page.waitForFunction(() => document.getElementById("shareSetupSheet")?.hidden === true, undefined, { timeout: 10000 });
    const laterEvents = JSON.stringify(await page.evaluate(() => window.__captured));
    check(!/Ana Souza|Rafael/.test(laterEvents), "and telemetry still names no trainer");

    // ---- A new program starts a new block: the sending record goes, and so does a trainer it does not name ---------
    const other = await page.evaluate(() => {
      const catalog = window.RepForgeExerciseCatalog.snapshot();
      const mapped = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({ desiredResult: "muscle_growth", structuredExperience: "6_to_24m",
        daysPerWeek: 3, sessionMinutes: 60, environment: { kind: "commercial_gym" } }, catalog);
      return window.RepForgeProgramCompiler.generateProgram(mapped.value, catalog).value;
    });
    const newHash = await sealHandoff(page, relay, { name: "Full body", definition: other });
    const oldBlock = (await durable(page)).blockId;
    await page.evaluate((value) => { location.hash = value; }, newHash);
    await page.waitForFunction(() => document.getElementById("relayUpdateSheet")?.dataset.relayUpdate === "ready", undefined, { timeout: 20000 });
    await page.locator("#relayUpdateUse").click();
    await page.waitForFunction(() => document.getElementById("relayUpdateSheet")?.hidden === true, undefined, { timeout: 20000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    d = await durable(page);
    check(d.blockId !== oldBlock && d.name === "Full body" && d.send === null && d.trainer === null, "a new program without a name starts a new block with no trainer and no sending record", { send: d.send, trainer: d.trainer });
    await page.locator('nav button[data-view="program"]').click();
    await page.waitForSelector("#shareProgramSetup");
    check(await rowLine(page) === null && await card(page) === null, "and the card and the row are gone");

    // ---- The Privacy page ------------------------------------------------------------------------------------------
    const privacy = await page.evaluate(() => document.getElementById("privacySheet")?.textContent || "");
    check(privacy.includes("Trainer links and sending your sessions") && privacy.includes("Your sessions leave this device only when you tap Send, every time.")
      && privacy.includes("Your trainer keeps what you send on their own device.") && privacy.includes("send your sessions to your trainer, or convert a pasted program"),
      "the Privacy page describes sending and who keeps what is sent");

    check(errors.flat().length === 0, "no page errors", errors.flat().slice(0, 3));
  } finally {
    await browser.close();
  }
  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const failure of failures) console.log(`  ✗ ${failure}`); process.exit(1); }
}

main().catch((error) => { console.error(error); process.exit(1); });
