#!/usr/bin/env node
/**
 * Plan 086 slices 5 and 6, foundation: the assembled trainer site in a browser.
 *
 * Builds dist-studio/ with scripts/build-studio-dist.mjs and serves that
 * artifact on its own origin, as studio.taurifer.com is its own origin. The
 * screens have their own suite (test/studio-screens-browser.mjs); this proves the layout: the site's modules and the
 * app's shared modules load together, the catalogue and fonts resolve, the
 * workspace lives in this origin's IndexedDB and survives a reload, a program
 * handoff and a training update travel through the relay contract, a backup
 * restores a cleared device, and nothing is logged or sent anywhere else. A
 * fake relay answers through Playwright routes; nothing reaches relay.taurifer.com.
 *
 * Run: node test/studio-shell-browser.mjs (REPFORGE_URL names the app preview).
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildStudioDist } from "../scripts/build-studio-dist.mjs";
import { fourDaySevenWeekDocument } from "../services/trainer-relay/test/program-fixture.mjs";
import { logRows } from "../services/trainer-relay/test/log-fixture.mjs";
import { maybeStartLocalPreview } from "../tools/local-preview.mjs";
import { launchChromium } from "./browser.mjs";
import { RELAY_ORIGIN, fakeRelay } from "./fixtures/relay-handoff.mjs";

const APP = process.env.REPFORGE_URL || "http://localhost:8000/";
const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let passed = 0;
const failures = [];
function check(condition, message, detail) {
  if (condition) { passed++; console.log(`  ✓ ${message}`); }
  else { failures.push(message); console.log(`  ✗ ${message}`); if (detail !== undefined) console.log(`    ${JSON.stringify(detail).slice(0, 800)}`); }
}

const parent = path.join(repository, ".ci-results");
await mkdir(parent, { recursive: true });
const staging = await mkdtemp(path.join(parent, "studio-artifact-"));
const artifact = buildStudioDist({ outDir: path.join(staging, "dist-studio") });
const preview = await maybeStartLocalPreview([{ lane: "entry" }], { cwd: artifact.outDir, prepareApp: false, env: { ...process.env, REPFORGE_URL: "" } });
const SITE = preview.env.REPFORGE_URL;
const browser = await launchChromium();

const booted = (page) => page.waitForFunction(() => window.__studioBooted !== undefined, null, { timeout: 30000 })
  .then(() => page.evaluate(() => window.__studioBooted));

try {
  assert.notEqual(new URL(SITE).origin, new URL(APP).origin, "the trainer site has its own origin");
  const context = await browser.newContext();
  const relay = fakeRelay();
  await context.route(`${RELAY_ORIGIN}/**`, relay.handler);
  // The service worker has its own proof (test/studio-screens-browser.mjs); here every request is the page's own.
  await context.addInitScript(() => { window.__studioLocalRelay = true; window.__studioNoServiceWorker = true; });
  const page = await context.newPage();
  const consoleMessages = [];
  const pageErrors = [];
  const requests = [];
  const failed = [];
  page.on("console", (message) => consoleMessages.push(`${message.type()}: ${message.text()}`));
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("request", (request) => requests.push(request.url()));
  page.on("response", (response) => { if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`); });
  page.on("requestfailed", (request) => failed.push(`failed ${request.url()}`));

  console.log("boot");
  await page.goto(SITE);
  const boot = await booted(page);
  check(boot.ok === true, "the assembled site boots with every shared and site module present", boot);
  check(await page.evaluate(() => typeof window.RepForgeProgramReview.mountProgramReview === "function" && typeof window.RepForgeProgramCompiler.validateProgramDefinition === "function"
    && window.RepForgeExercises.library.length > 100 && typeof window.RepForgeQrCode.toSvg === "function"),
  "the reused editor, compiler, catalogue index and QR encoder are the app's modules");
  check(await page.evaluate(() => window.RepForgeExerciseCatalog.snapshot()?.exercises?.length > 100), "the catalogue the shared loader fetches resolves on this origin");
  check(await page.evaluate(async () => { await document.fonts.load('16px "Plex Sans"'); return document.fonts.check('16px "Plex Sans"'); }), "the shared stylesheet's fonts resolve on this origin");
  check(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() !== "" || document.styleSheets.length === 1), "the shared stylesheet is applied");
  check(await page.evaluate(() => document.documentElement.dataset.studioScreen === "first-run" && !document.querySelector("#studio").hidden), "an empty device opens on the first run");
  check(await page.evaluate(async () => (await window.TauriferStudio).studio.isEmpty && localStorage.length === 0 && (await indexedDB.databases()).every((db) => db.name === "taurifer-studio")),
    "opening the site stores nothing but its empty database");

  console.log("workspace in this origin's IndexedDB");
  const { document: setup } = fourDaySevenWeekDocument();
  const program = { name: setup.program.name, definition: setup.program.definition, customExercises: setup.program.customExercises || [],
    settings: setup.settings, language: setup.language };
  const made = await page.evaluate(async (program) => {
    const { studio } = await window.TauriferStudio;
    const out = {};
    out.trainer = await studio.setTrainer({ displayName: "Ana Souza", registration: "CREF 012345-G/SP" });
    out.first = await studio.addClient({ name: "Bruno Lima", note: "Lesão antiga no ombro" });
    out.second = await studio.addClient({ name: "Carla Dias" });
    out.program = await studio.saveProgram(program);
    out.assignFirst = await studio.assignProgram({ clientId: out.first.id, programId: out.program.id });
    out.assignSecond = await studio.assignProgram({ clientId: out.second.id, programId: out.program.id });
    const copy = studio.workspace.programs[studio.workspace.clients[out.first.id].currentProgramId];
    out.slot = copy.definition.days.find((day) => day.kind === "training").slots[0].id;
    out.loads = await studio.setStartingLoads({ clientId: out.first.id, startingLoads: [{ slotId: out.slot, openingKg: 42.5 }] });
    out.handoff = await studio.sendHandoff({ clientId: out.first.id, message: "Começa leve." });
    out.handoffSecond = await studio.sendHandoff({ clientId: out.second.id });
    out.status = await studio.storageStatus();
    return out;
  }, program);
  check(["trainer", "first", "second", "program", "assignFirst", "assignSecond", "loads", "handoff", "handoffSecond"].every((step) => made[step].ok === true),
    "a trainer, two clients, a program, starting loads and two handoffs are committed", Object.fromEntries(Object.entries(made).map(([key, value]) => [key, value?.code || value?.ok])));
  check(made.handoff.link.startsWith("https://taurifer.com/#r=") && made.handoff.link.length === 90, "a handoff link opens in the app and is 90 characters", made.handoff.link?.length);
  check(relay.requests.length === 2 && relay.requests.every((request) => request.path === "/v1/relay/records" && request.credentials === "omitted"),
    "the relay received two creates, without credentials", relay.requests);
  const key = made.handoff.link.split(".").at(-1);
  const stored = await page.evaluate(async () => JSON.stringify((await (await window.TauriferStudio).studio.exportBackup()).text) + JSON.stringify({ ...localStorage }));
  check(!stored.includes(key) && !stored.includes("#r="), "neither the link nor its key is stored on the device or in a backup");
  check(JSON.stringify([...relay.records.values()]).includes("ciphertext") && !/Bruno|Começa|Ana Souza|CREF/.test(JSON.stringify([...relay.records.values()])),
    "the relay holds ciphertext only");
  check(made.status.ok && made.status.installedAsApp === false && typeof made.status.persisted === "boolean" && made.status.lastBackupAt === null && made.status.usage > 0,
    "the storage status reports persistence, install state, last backup and usage from the real browser", made.status);

  await page.reload();
  check((await booted(page)).ok, "the site boots again after a reload");
  const reloaded = await page.evaluate(async () => {
    const { studio } = await window.TauriferStudio;
    return { clients: Object.values(studio.workspace.clients).map((client) => client.name).sort(), handoffs: Object.keys(studio.workspace.handoffs).length,
      programs: Object.keys(studio.workspace.programs).length, trainer: studio.workspace.meta.trainer.displayName, cleared: studio.storageWasCleared };
  });
  check(JSON.stringify(reloaded) === JSON.stringify({ clients: ["Bruno Lima", "Carla Dias"], handoffs: 2, programs: 3, trainer: "Ana Souza", cleared: false }),
    "the workspace survives a reload from IndexedDB", reloaded);

  console.log("two tabs");
  const secondTab = await context.newPage();
  await secondTab.goto(SITE);
  await booted(secondTab);
  const firstWrite = await page.evaluate(async (id) => (await window.TauriferStudio).studio.editClient({ id, note: "Escrito na primeira aba" }), made.first.id);
  const staleWrite = await secondTab.evaluate(async (id) => {
    const { studio } = await window.TauriferStudio;
    const refused = await studio.editClient({ id, name: "Renomeado na segunda aba" });
    const reloaded = await studio.reload();
    return { refused, reloaded, note: studio.workspace.clients[id].note, name: studio.workspace.clients[id].name, retry: await studio.editClient({ id, name: "Bruno L." }) };
  }, made.first.id);
  check(firstWrite.ok && staleWrite.refused.ok === false && staleWrite.refused.code === "stale" && staleWrite.note === "Escrito na primeira aba" && staleWrite.name === "Bruno Lima" && staleWrite.retry.ok,
    "a second tab with an older workspace is refused as stale in real IndexedDB, the first tab's write survives, and a reload lets it write", staleWrite);
  await page.evaluate(async () => (await window.TauriferStudio).studio.reload());
  await secondTab.evaluate(async (id) => (await window.TauriferStudio).studio.editClient({ id, name: "Bruno Lima" }), made.first.id);
  await page.evaluate(async () => (await window.TauriferStudio).studio.reload());
  await secondTab.close();

  console.log("the app's origin");
  const appPage = await context.newPage();
  await appPage.goto(new URL("icons/icon.svg", APP).href);
  const appSide = await appPage.evaluate(async () => ({ databases: (await indexedDB.databases()).map((db) => db.name), marker: localStorage.getItem("taurifer_studio_marker_v1") }));
  check(!appSide.databases.includes("taurifer-studio") && appSide.marker === null, "nothing of the trainer site is in the app origin's storage", appSide);
  await appPage.close();
  check(await page.evaluate(async () => !(await indexedDB.databases()).some((db) => db.name === "repforge") && localStorage.getItem("repforge_v1") === null),
    "and the trainer site's origin holds none of the app's storage");

  console.log("a training update comes back");
  const blockId = "block-current";
  const received = await page.evaluate(async ({ log, blockId, clientIds }) => {
    const { studio, setupOptions } = await window.TauriferStudio;
    const Docs = window.RepForgeTrainerDocuments;
    const out = {};
    for (const [index, clientId] of clientIds.entries()) {
      // What that client's app holds after opening the handoff: their own copy of the program.
      const copy = studio.workspace.programs[studio.workspace.clients[clientId].currentProgramId];
      const slots = copy.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
      const template = studio.workspace.programs[copy.sourceProgramId];
      const templateSlots = template.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
      const rows = log.map((row) => ({ ...row, session: row.session + "-" + index, exerciseId: slots[templateSlots.indexOf(row.exerciseId.split("#")[0])] }));
      const encoded = Docs.encodeTrainingUpdate({ program: { name: copy.name, definition: copy.definition, customExercises: copy.customExercises },
        programMeta: { blockId }, log: rows }, setupOptions);
      // The client's app sends to the relay with a link that opens on the trainer site.
      const sent = await Docs.send(encoded, { serviceOrigin: "https://relay.taurifer.com", linkBase: "https://studio.taurifer.com/" });
      out["update" + index] = await studio.receiveUpdate(sent.link.replace("https://studio.taurifer.com/", location.origin + "/"));
      out["length" + index] = sent.link.length;
    }
    out.wrong = await studio.receiveUpdate(location.origin + "/#r=" + "A".repeat(22) + "." + "A".repeat(43));
    out.review = await studio.reviewClient(clientIds[0]);
    out.updates = Object.values(studio.workspace.updates).map((update) => [update.clientId, update.match]);
    return out;
  }, { log: logRows(program.definition, { weeks: 3, blockId }), blockId, clientIds: [made.first.id, made.second.id] });
  check(received.update0.ok && received.update0.clientId === made.first.id && received.update0.match === "exact"
    && received.update1.ok && received.update1.clientId === made.second.id && received.update1.match === "exact",
  "two clients on the same program: each update is matched to its own client", received);
  check(received.length0 === 97, "an update link for the trainer site is 97 characters", received.length0);
  check(received.wrong.ok === false && received.updates.length === 2, "an unreadable link stores nothing", received.wrong);
  check(received.review.ok && JSON.stringify(received.review.review.attendance.map((row) => [row.planned, row.done])) === "[[4,4],[4,4],[4,4]]"
    && received.review.review.exercises.length === 15, "the client's review is derived from the stored update", received.review.review?.attendance);

  console.log("backup, a cleared device and restore");
  const backup = await page.evaluate(async () => (await (await window.TauriferStudio).studio.exportBackup()).text);
  check(JSON.parse(backup).kind === "taurifer-studio-backup" && Object.keys(JSON.parse(backup).workspace.updateBodies).length === 2, "a backup holds everything, update bodies included");
  await page.evaluate(() => new Promise((resolve, reject) => {
    // The browser evicted the database (or the trainer cleared site data) and left localStorage.
    window.TauriferStudio.then(() => { const request = indexedDB.deleteDatabase("taurifer-studio"); request.onsuccess = resolve; request.onerror = reject; request.onblocked = resolve; });
  }));
  await page.reload();
  check((await booted(page)).ok, "the site boots on the cleared device");
  const cleared = await page.evaluate(async () => { const { studio } = await window.TauriferStudio; return { empty: studio.isEmpty, status: await studio.storageStatus() }; });
  check(cleared.empty && cleared.status.hadDataBefore === true && typeof cleared.status.lastBackupAt === "string", "it is empty, knows data was here before and when the last backup was made", cleared);
  const refusedImport = await page.evaluate(async (text) => (await window.TauriferStudio).studio.importBackup(text), backup.slice(0, -20));
  check(refusedImport.ok === false && refusedImport.code === "invalid-json", "a corrupt backup is refused whole", refusedImport);
  const restored = await page.evaluate(async (text) => {
    const { studio } = await window.TauriferStudio;
    const imported = await studio.importBackup(text);
    return { imported, again: (await studio.exportBackup()).text };
  }, backup);
  const strip = (text) => { const parsed = JSON.parse(text); parsed.exportedAt = null; parsed.workspace.meta.lastBackupAt = null; parsed.workspace.meta.epoch = null; parsed.workspace.meta.rev = null; return JSON.stringify(parsed); };
  check(restored.imported.ok && strip(restored.again) === strip(backup), "the backup restores every record exactly", restored.imported);
  await page.reload();
  await booted(page);
  check(await page.evaluate(async () => Object.keys((await window.TauriferStudio).studio.workspace.updates).length === 2), "and the restored workspace survives a reload");

  console.log("privacy");
  // The one expected failure is the unreadable link above: the relay answered 404 and the browser noted it.
  const expected404 = `404 ${RELAY_ORIGIN}/v1/relay/records/read`;
  const ownMessages = consoleMessages.filter((message) => !/^error: Failed to load resource: the server responded with a status of 404/.test(message));
  check(ownMessages.length === 0 && consoleMessages.length <= 1 && pageErrors.length === 0, "the site wrote nothing to the console and no script failed", [...consoleMessages, ...pageErrors]);
  check(JSON.stringify(failed) === JSON.stringify([expected404]), "no file was missing from the artifact; the only refused request is the unknown record", failed);
  const foreign = [...new Set(requests.map((url) => new URL(url).origin))].filter((origin) => origin !== new URL(SITE).origin && origin !== RELAY_ORIGIN);
  check(foreign.length === 0, "the site talked to its own origin and the relay only", foreign);
  check(requests.every((url) => !url.includes("#") && !/[?&](?:r|key|id)=/.test(url)) && relay.requests.every((request) => !request.path.includes(key)),
    "no request URL carries a link, a key or a record id");

  console.log("without the relay");
  const offline = await browser.newContext();
  await offline.addInitScript(() => { window.__studioNoServiceWorker = true; });
  const offlinePage = await offline.newPage();
  const outside = [];
  offlinePage.on("request", (request) => { if (new URL(request.url()).origin !== new URL(SITE).origin) outside.push(request.url()); });
  await offlinePage.goto(SITE);
  await booted(offlinePage);
  const gated = await offlinePage.evaluate(async (program) => {
    const { studio, relayAvailable } = await window.TauriferStudio;
    const client = await studio.addClient({ name: "Bruno Lima" });
    const saved = await studio.saveProgram(program);
    await studio.assignProgram({ clientId: client.id, programId: saved.id });
    return { relayAvailable, sent: await studio.sendHandoff({ clientId: client.id }), handoffs: Object.keys(studio.workspace.handoffs).length };
  }, program);
  check(gated.relayAvailable === false && gated.sent.ok === false && gated.handoffs === 0 && outside.length === 0,
    "a local page that no test routed never calls the production relay, and records nothing", { gated, outside });
  await offline.close();
  await context.close();
} finally {
  await browser.close();
  preview.cleanup();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const failure of failures) console.log(`  ✗ ${failure}`); process.exit(1); }
