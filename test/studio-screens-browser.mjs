#!/usr/bin/env node
/**
 * Plan 086 slice 5: the trainer site's screens in a browser, against a fake relay, on the site's own origin.
 *
 * Builds dist-studio/ and serves that artifact, as studio.taurifer.com is its own origin. Covers every slice 5 state
 * of docs/design/trainer-site: first run (and on iPhone and iPad), Clients with status lines, search, no results,
 * the backup line and reminders, the Safari standing line, data lost, a stale tab, a list saved by a newer site; add,
 * rename, remove a client, and the backup prompt after a new client surviving a reload;
 * choosing a program, starting loads, the handoff (creating, QR and link, relay unavailable with a setup link or a
 * program file), the client handed over, replacing a program with the discard confirmation; Programs with the
 * trainer's name; Backup (export, import replacing everything, export first, language, appearance); Open a link
 * (paste, not a link, camera refused, not a Taurifer code); the laptop and phone layouts; and the service worker.
 * Slice 6: a sessions link into the client's review (attendance, notes, loads, effort), all sessions, adjusting the
 * program with the client's note and "Swapped" in the editor, the update's message, relay unavailable with Try again,
 * the update link (QR, Copy, Share) that the app reads as an update, the client after sending, and a sessions link
 * opened in a browser with no client list.
 * Nothing reaches relay.taurifer.com, and the site logs nothing.
 *
 * Run: node test/studio-screens-browser.mjs
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildStudioDist } from "../scripts/build-studio-dist.mjs";
import { fourDaySevenWeekDocument } from "../services/trainer-relay/test/program-fixture.mjs";
import { logRows } from "../services/trainer-relay/test/log-fixture.mjs";
import { maybeStartLocalPreview } from "../tools/local-preview.mjs";
import { launchChromium, waitForAsyncCondition } from "./browser.mjs";
import { RELAY_ORIGIN, fakeRelay } from "./fixtures/relay-handoff.mjs";

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const Strings = (await import("../studio/studio-strings.js")).default;
const Assets = (await import("../studio/studio-assets.js")).default;
const pending = (index) => Object.fromEntries(Object.entries(Strings.PENDING_OWNER_STRINGS).map(([key, value]) => [key, value[index]]));
const EN = { ...pending(0), ...Strings.SHARED_EN, ...Strings.REUSED_EN, ...Strings.EN };
const PT = { ...pending(1), ...Strings.SHARED_PT, ...Strings.REUSED_PT, ...Strings.PT };
const fill = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (whole, key) => (vars[key] != null ? String(vars[key]) : whole));

let passed = 0;
const failures = [];
function check(condition, message, detail) {
  if (condition) { passed++; console.log(`  ✓ ${message}`); }
  else { failures.push(message); console.log(`  ✗ ${message}`); if (detail !== undefined) console.log(`    ${JSON.stringify(detail).slice(0, 900)}`); }
}

const parent = path.join(repository, ".ci-results");
await mkdir(parent, { recursive: true });
const staging = await mkdtemp(path.join(parent, "studio-screens-"));
const artifact = buildStudioDist({ outDir: path.join(staging, "dist-studio") });
const preview = await maybeStartLocalPreview([{ lane: "entry" }], { cwd: artifact.outDir, prepareApp: false, env: { ...process.env, REPFORGE_URL: "" } });
const SITE = preview.env.REPFORGE_URL;
const ORIGIN = new URL(SITE).origin;
const browser = await launchChromium();

const { document: setup } = fourDaySevenWeekDocument();
/** A small program (one day, two exercises) that fits a setup link even as a client's copy. */
const smallDefinition = (() => {
  const definition = structuredClone(setup.program.definition);
  let first = true;
  definition.days = definition.days.map((day) => {
    if (day.kind !== "training") return day;
    if (first) { first = false; return { ...day, slots: day.slots.slice(0, 2) }; }
    return { id: day.id, kind: "rest", name: day.name, order: day.order, slots: [] };
  });
  return definition;
})();
const programInput = (name) => ({ name, definition: name === "Two lifts" ? smallDefinition : setup.program.definition, customExercises: setup.program.customExercises || [], settings: setup.settings, language: setup.language });

const watched = [];
function holdRelay(relay) {
  let release;
  relay.gate = { promise: new Promise((resolve) => { release = resolve; }) };
  return () => { relay.gate = null; release(); };
}
/** A fresh browser context on the site: its own storage, the fake relay, and a record of console output and requests. */
async function openSite({ width = 390, height = 844, lang = "en", platform = null, sw = false, large = false, relay = fakeRelay() } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: lang === "pt" ? "pt-BR" : "en-US" });
  // `relay.gate` holds every request until it is released, for the states shown while a request is in flight.
  await context.route(`${RELAY_ORIGIN}/**`, async (route) => { if (relay.gate) await relay.gate.promise; return relay.handler(route); });
  await context.addInitScript(({ platform, sw, large }) => {
    window.__studioLocalRelay = true;
    if (!sw) window.__studioNoServiceWorker = true;
    if (platform) window.__studioPlatform = platform;
    // 200% text as the screen catalog applies it: <html> may not exist yet when this runs.
    if (large) {
      const apply = () => { if (document.documentElement) document.documentElement.style.fontSize = "200%"; };
      apply();
      document.addEventListener("DOMContentLoaded", apply, { once: true });
    }
  }, { platform, sw, large });
  const record = { console: [], errors: [], requests: [] };
  watched.push(record);
  context.on("page", (page) => {
    page.on("console", (message) => record.console.push(`${message.type()}: ${message.text()}`));
    page.on("pageerror", (error) => record.errors.push(String(error)));
    page.on("request", (request) => record.requests.push(request.url()));
  });
  const page = await context.newPage();
  await page.goto(SITE);
  await booted(page);
  return { context, page, relay };
}
const booted = (page) => page.waitForFunction(() => window.__studioBooted !== undefined, null, { timeout: 30000 }).then(() => page.evaluate(() => window.__studioBooted));
const screen = (page) => page.evaluate(() => document.documentElement.dataset.studioScreen);
const text = (page) => page.evaluate(() => document.querySelector("#studio").innerText);
const dialogText = (page) => page.evaluate(() => (document.querySelector("#studioDialog").open ? document.querySelector("#studioDialog").innerText : ""));
/** Click the visible control with this action (and, when given, this label), then wait until the site has finished
 *  the action (`data-studio-busy` is set while it runs). `settle: false` for an action held on purpose, such as a
 *  request the fake relay is holding. */
async function act(page, action, label = null, { settle = true } = {}) {
  const locator = page.locator(`[data-act="${action}"]:visible`);
  const target = label ? locator.filter({ hasText: label }) : locator;
  await target.first().click();
  if (settle) await page.waitForFunction(() => !document.documentElement.hasAttribute("data-studio-busy"), null, { timeout: 20000 });
}
/** Wait until the site has finished whatever action is running (`data-studio-busy`). */
const settled = (page) => page.waitForFunction(() => !document.documentElement.hasAttribute("data-studio-busy"), null, { timeout: 20000 });
const type = (page, draft, value) => page.locator(`[data-draft="${draft}"]:visible`).fill(value);
const waitScreen = (page, name) => page.waitForFunction((name) => document.documentElement.dataset.studioScreen === name, name, { timeout: 20000 })
  .catch(async (error) => { throw new Error(`waiting for ${name}, on ${await screen(page).catch(() => "?")}: ${error.message}`); });

/** Trainer, programs and clients through the service, as the screens would leave them. Returns their ids. */
async function seed(page, { trainer = true, programs = ["Full body", "Upper/Lower"], clients = [] } = {}) {
  const ids = await page.evaluate(async ({ trainer, programs, clients }) => {
    const { studio } = await window.TauriferStudio;
    const out = { programs: {}, clients: {} };
    if (trainer) await studio.setTrainer({ displayName: "Rafael Lima", registration: "CREF 012345-G/SP" });
    for (const program of programs) out.programs[program.name] = (await studio.saveProgram(program)).id;
    for (const client of clients) {
      const added = await studio.addClient({ name: client.name });
      out.clients[client.name] = added.id;
      if (client.program) await studio.assignProgram({ clientId: added.id, programId: out.programs[client.program] });
      if (client.handoff) await studio.sendHandoff({ clientId: added.id });
    }
    return out;
  }, { trainer, programs: programs.map((name) => ({ ...programInput(name) })), clients });
  return ids;
}
/** Reload the page so the screens read what the service wrote. */
async function redraw(page) {
  await page.reload();
  await booted(page);
}
/** A training update sent by "a client's app" to the relay; returns the link as it opens on this site. The update
 *  carries the client's copy of their program, or with `programId` any stored program (one no client was given). */
async function updateLink(page, clientId, { programId = null, weeks = 1, sessions = null, mutateLog = null, swapFirst = false, swapAt = null, fromReceived = false } = {}) {
  // `sessions`: only the first that many sessions of the log; `mutateLog`: the log as the client changed it;
  // `swapFirst`: the client swapped the first exercise in their app (the editor's own rule), so the program they send differs;
  // `swapAt`: the same for the training slot at that index; `fromReceived`: the client sends from the program they
  // sent last (what they train), not from the trainer's copy here.
  const all = logRows(setup.program.definition, { weeks, blockId: "block-current" });
  const kept = sessions === null ? null : new Set([...new Set(all.map((row) => row.session))].slice(0, sessions));
  let log = kept ? all.filter((row) => kept.has(row.session)) : all;
  if (mutateLog) log = mutateLog(log);
  return page.evaluate(async ({ log, clientId, programId, swapFirst, swapAt, fromReceived }) => {
    const { studio, setupOptions } = await window.TauriferStudio;
    const Docs = window.RepForgeTrainerDocuments;
    let copy = studio.workspace.programs[programId || studio.workspace.clients[clientId].currentProgramId];
    // A movement the client swaps to is one neither program here uses, as a real swap would be.
    const used = new Set(copy.definition.days.flatMap((day) => (day.slots || []).map((slot) => slot.exerciseId)));
    if (fromReceived) copy = { ...copy, definition: (await studio.reviewClient(clientId)).program.definition };
    if (swapFirst || swapAt !== null) {
      const ctx = { compiler: window.RepForgeProgramCompiler, catalog: setupOptions.catalogSnapshot, metrics: window.RepForgeExerciseMetrics, customDefinitions: copy.customExercises };
      const slot = copy.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots)[swapAt ?? 0];
      const swap = ctx.compiler.findSubstitutions(copy.definition, slot.id, {}, ctx.catalog).map((item) => item.exerciseId).find((id) => id !== slot.exerciseId && !used.has(id));
      copy = { ...copy, definition: window.RepForgeProgramReview.applyEdit(copy.definition, { kind: "swap", slotId: slot.id, exerciseId: swap }, ctx).definition };
      window.__clientSwap = { slotId: slot.id, from: slot.exerciseId, to: swap };
    }
    const template = studio.workspace.programs[copy.sourceProgramId] || copy;
    const slots = copy.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
    const templateSlots = template.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
    const rows = log.map((row) => ({ ...row, exerciseId: slots[templateSlots.indexOf(row.exerciseId.split("#")[0])] }));
    const encoded = Docs.encodeTrainingUpdate({ program: { name: copy.name, definition: copy.definition, customExercises: copy.customExercises },
      programMeta: { blockId: "block-current" }, log: rows }, setupOptions);
    const sent = await Docs.send(encoded, { serviceOrigin: "https://relay.taurifer.com", linkBase: "https://studio.taurifer.com/" });
    return sent.link.replace("https://studio.taurifer.com/", location.origin + "/");
  }, { log, clientId, programId, swapFirst, swapAt, fromReceived });
}
/** Change a client's copy by hand, as the trainer would in the editor, and save it. `sets`: Upper A's second exercise
 *  loses a set in every week that has more than one (or, if none has, its rep range grows by one). `swap`: Upper A's
 *  first exercise and Lower A's second trade places, each slot keeping its id and order. Returns the save result and
 *  the exercises' names. */
const editCopy = (page, clientName, { sets = false, swap = false } = {}) => page.evaluate(async ({ clientName, sets, swap }) => {
  const { studio } = await window.TauriferStudio;
  const client = Object.values(studio.workspace.clients).find((entry) => entry.name === clientName);
  const copy = structuredClone(studio.workspace.programs[client.currentProgramId]);
  const days = copy.definition.days.filter((day) => day.kind === "training");
  const named = (slot) => window.RepForgeExercises.library.find((entry) => entry.id === slot.exerciseId)?.name ?? slot.exerciseId;
  const out = {};
  if (sets) {
    const slot = days[0].slots[1];
    const before = JSON.stringify(slot);
    for (const cycle of slot.prescriptionsByCycle) if (cycle.sets.length > 1) cycle.sets = cycle.sets.slice(0, -1);
    if (JSON.stringify(slot) === before) {
      const set = slot.prescriptionsByCycle[0].sets[0];
      set.targets.reps = { ...set.targets.reps, max: set.targets.reps.max + 1 };
    }
    out.sets = named(slot);
  }
  if (swap) {
    const a = days[0].slots[0], b = days[1].slots[1];
    out.first = named(a);
    out.second = named(b);
    days[0].slots[0] = { ...b, id: a.id, order: a.order };
    days[1].slots[1] = { ...a, id: b.id, order: b.order };
  }
  const saved = await studio.saveProgram(copy);
  return { ok: saved.ok, code: saved.code ?? null, ...out };
}, { clientName, sets, swap });
/** A camera that shows this text as a QR code (drawn with the app's own encoder), for the site's scanner. */
const cameraShowing = (page, value) => page.evaluate(async (value) => {
  delete window.BarcodeDetector;
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(window.RepForgeQrCode.toSvg(value));
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: 480, height: 480 });
  const g = canvas.getContext("2d");
  const paint = () => { g.fillStyle = "#fff"; g.fillRect(0, 0, 480, 480); g.drawImage(image, 60, 60, 360, 360); };
  paint();
  setInterval(paint, 100);
  navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(10);
}, value);

try {
  assert.notEqual(ORIGIN, new URL(process.env.REPFORGE_URL || "http://localhost:8000/").origin, "the trainer site has its own origin");

  console.log("first run");
  {
    const { context, page } = await openSite();
    check(await screen(page) === "first-run", "an empty device opens on the first run");
    const body = await text(page);
    check([EN["studio.first.title"], EN["studio.first.what"], EN["studio.first.where"], EN["studio.first.loss"], EN["studio.first.you_note"]].every((line) => body.includes(line))
      && !body.includes(EN["studio.first.ios_title"]), "it says what the site is, where data is stored, that clearing erases it, and asks the name once");
    check(await page.evaluate(() => document.querySelector("body > nav").hidden && document.documentElement.classList.contains("ts-pushed")), "the first run has no dock");
    check(await page.evaluate(async () => (await window.TauriferStudio).studio.isEmpty && localStorage.length === 0), "opening it stores nothing");
    await type(page, "trainerName", "Rafael Lima");
    await type(page, "trainerReg", "CREF 012345-G/SP");
    await act(page, "start");
    await waitScreen(page, "clients");
    check((await text(page)).includes(EN["studio.clients.empty.title"]) && await page.evaluate(() => !document.querySelector("body > nav").hidden),
      "Start opens Clients, empty, with the dock");
    check(await page.evaluate(async () => JSON.stringify((await window.TauriferStudio).studio.workspace.meta.trainer)) === JSON.stringify({ displayName: "Rafael Lima", registration: "CREF 012345-G/SP" }),
      "the trainer's name and registration are stored on this device");
    await redraw(page);
    check(await screen(page) === "clients", "after a reload it opens on Clients, not the first run");
    await context.close();
  }
  {
    const { context, page } = await openSite({ platform: "ios", lang: "pt" });
    const body = await text(page);
    check([PT["studio.first.ios_title"], PT["studio.first.ios"], PT["studio.first.ios_how"], PT["studio.first.ios_links"]].every((line) => body.toLowerCase().includes(line.toLowerCase()))
      && await page.evaluate(() => document.documentElement.lang === "pt-BR"), "on iPhone and iPad the first run adds the Home Screen section, in Portuguese for a Portuguese browser");
    await act(page, "start");
    await waitScreen(page, "clients");
    check(await page.evaluate(async () => (await window.TauriferStudio).studio.isEmpty), "Start with no name stores nothing yet");
    await context.close();
  }

  console.log("add a client, starting loads and the handoff");
  {
    const relay = fakeRelay();
    const { context, page } = await openSite({ relay });
    const ids = await seed(page, { programs: ["Full body", "Upper/Lower", "Two lifts"] });
    await redraw(page);
    await act(page, "add");
    check(await screen(page) === "add" && await page.evaluate(() => document.documentElement.classList.contains("ts-pushed")), "Add client is a pushed page without the dock");
    const addText = await text(page);
    check(addText.includes(EN["studio.add.name_note"]) && addText.includes("Full body") && addText.includes(fill(EN["studio.program.meta"], { d: 4, w: 7 }))
      && addText.includes(EN["studio.add.build"]) && addText.includes(EN["studio.add.copy_note"]), "it asks the name and offers the trainer's programs or a new one", addText);
    check(await page.locator('[data-act="add-continue"]').isDisabled(), "Continue waits for a name");
    await type(page, "clientName", "Marina Souza");
    await act(page, "pick-program", "Upper/Lower");
    check(await page.locator('[data-act="pick-program"][aria-checked="true"]').innerText().then((value) => value.includes("Upper/Lower")), "one program is chosen at a time");
    await act(page, "pick-program", "Full body");
    await act(page, "add-continue");
    await waitScreen(page, "loads");
    const loadsText = await text(page);
    check(loadsText.includes(EN["studio.loads.title"]) && loadsText.includes("Marina Souza · Full body") && loadsText.includes(fill(EN["studio.loads.lede"], { name: "Marina" }))
      && /upper a/i.test(loadsText) && loadsText.includes(fill(EN["studio.loads.set_count"], { n: 0, m: 4 }).split(" set")[0]), "the starting loads step names the client and program, by day", loadsText.slice(0, 400));
    const fields = page.locator("[data-load]");
    const slotCount = await fields.count();
    check(slotCount > 10 && await fields.first().getAttribute("inputmode") === "decimal" && (await fields.first().getAttribute("aria-label")).startsWith("Starting load for "), "one optional kilogram field per exercise");
    await fields.nth(0).fill("90");
    await fields.nth(1).fill("abc");
    await type(page, "message", "Start light in week 1.");
    const release = holdRelay(relay);
    await act(page, "create-link");
    check(await page.locator('[data-load][aria-invalid="true"]').count() === 1 && await screen(page) === "loads", "a load that is not a number keeps the step open and marks its field");
    await fields.nth(1).fill("40,5");
    await act(page, "create-link", null, { settle: false });
    await waitScreen(page, "handoff:preparing");
    check((await text(page)).includes(EN["relay.share.preparing"]) && await page.locator(".ts-foot button[disabled]").count() === 2, "while the link is created, Copy and Share wait");
    const marina = await page.evaluate(async () => Object.values((await window.TauriferStudio).studio.workspace.clients).find((client) => client.name === "Marina Souza"));
    check(JSON.stringify(marina.startingLoads.map((entry) => entry.openingKg)) === "[90,40.5]", "the starting loads are saved, a comma read as a decimal point", marina.startingLoads);
    release();
    await waitScreen(page, "handoff:ready");
    const handoff = await text(page);
    const link = await page.locator('[data-role="link"]').innerText();
    check(/^https:\/\/taurifer\.com\/#r=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/.test(link), "the handoff link opens in the app", link);
    check(await page.locator(".ts-qr svg").count() === 1 && handoff.includes(fill(EN["studio.handoff.qr_hint"], { name: "Marina" })) && handoff.includes(EN["studio.handoff.scope"])
      && handoff.includes(fill(EN["relay.share.expiry"], { date: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" }).format(new Date(Date.now() + 7 * 864e5)) })),
    "the QR code, who can scan it, the 7-day expiry with its date and what the link carries", handoff);
    check(JSON.stringify([...relay.records.values()]).includes("ciphertext") && !/Marina|Start light|Rafael/.test(JSON.stringify([...relay.records.values()])), "the relay holds ciphertext only");
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
    await act(page, "copy");
    check(await page.evaluate(() => navigator.clipboard.readText()) === link, "Copy link copies the link");
    check(await page.waitForFunction((message) => document.querySelector("#toast")?.textContent === message, EN["draft.recovery.copied"], { timeout: 10000 }).then(() => true, () => false),
      "and says Copied, as the app does");
    await act(page, "open-client-back", EN["dialog.done"]);
    await waitScreen(page, "client");
    const client = await text(page);
    check(client.includes(fill(EN["studio.backup.prompt_added"], { name: "Marina" })) && client.includes(EN["studio.client.cant_tell"]) && client.includes(fill(EN["studio.client.waiting"], { name: "Marina" }))
      && client.includes(EN["studio.client.show_link"]) && client.includes(EN["studio.client.replace_row"]) && client.includes(EN["studio.client.remove"])
      && client.includes(fill(EN["studio.client.loads_row.other"], { n: 2, m: slotCount })), "the client after the handoff: status, can't tell, how sessions arrive, the backup prompt and every action", client);
    check(client.includes(fill(EN["studio.status.handoff_link"], { when: "today", date: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" }).format(new Date(Date.now() + 7 * 864e5)) })),
      "the status line: program link created today, works until its date");
    await act(page, "show-link");
    check(await screen(page) === "handoff:ready" && await page.locator('[data-role="link"]').innerText() === link, "Show the link again shows the same link from this tab's memory");
    await redraw(page);
    await act(page, "open-client", "Marina Souza");
    await waitScreen(page, "client");
    const reloaded = await text(page);
    check(!reloaded.includes(EN["studio.client.show_link"]), "after a reload the link is gone: the site never kept it");
    check(reloaded.includes(fill(EN["studio.backup.prompt_added"], { name: "Marina" })), "the backup prompt is stored: it is still shown after a reload", reloaded);
    await act(page, "not-now");
    check(!(await text(page)).includes(fill(EN["studio.backup.prompt_added"], { name: "Marina" })), "Not now hides the backup prompt");
    await redraw(page);
    await act(page, "open-client", "Marina Souza");
    await waitScreen(page, "client");
    check(!(await text(page)).includes(fill(EN["studio.backup.prompt_added"], { name: "Marina" })), "Not now is stored too: the prompt stays hidden after a reload");
    const stored = await page.evaluate(async () => JSON.stringify({ local: { ...localStorage }, backup: (await (await window.TauriferStudio).studio.exportBackup()).text }));
    check(!stored.includes(link.split("#r=")[1].split(".")[1]) && !stored.includes("#r="), "neither the link nor its key is stored on the device or in a backup");

    console.log("relay unavailable");
    relay.mode = "down";
    await act(page, "loads", EN["studio.client.new_link"]);
    await act(page, "create-link");
    await waitScreen(page, "handoff:file");
    check((await text(page)).includes(EN["relay.share.unavailable_file"]) && (await text(page)).includes(EN["program.share_setup_file"]), "a program too large for a link gets the program file");
    const [download] = await Promise.all([page.waitForEvent("download"), act(page, "share-file")]);
    const file = JSON.parse(await (await import("node:fs/promises")).readFile(await download.path(), "utf8"));
    check(/^taurifer_program_full-body_\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()) && file.kind === "taurifer-program" && file.version === 4 && file.definition.days.length > 0,
      "Share as file gives the app's program file", download.suggestedFilename());
    relay.mode = "up";
    const recordsBefore = relay.records.size;
    await act(page, "retry");
    await waitScreen(page, "handoff:ready");
    const retried = await page.locator('[data-role="link"]').innerText();
    check(/^https:\/\/taurifer\.com\/#r=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/.test(retried) && retried !== link && relay.records.size === recordsBefore + 1,
      "Try again with the relay back creates a new encrypted link", retried);
    await page.evaluate(async () => {
      const { studio } = await window.TauriferStudio;
      const small = Object.values(studio.workspace.programs).find((program) => program.name === "Two lifts");
      const ana = await studio.addClient({ name: "Ana Prado" });
      await studio.assignProgram({ clientId: ana.id, programId: small.id });
    });
    await redraw(page);
    relay.mode = "down";
    await act(page, "open-client", "Ana Prado");
    await act(page, "loads", EN["studio.client.new_link"]);
    await act(page, "create-link");
    await waitScreen(page, "handoff:fits");
    const fits = await text(page);
    check(fits.includes(EN["studio.handoff.unavailable_fits"]) && fits.includes(fill(EN["studio.handoff.unavailable_saved"], { name: "Ana" })) && fits.includes(EN["relay.retry"])
      && /^https:\/\/taurifer\.com\/index\.html#setup=v\d+\./.test(await page.locator('[data-role="link"]').innerText()), "a program that fits gets the setup link, with what it does not carry", fits);
    relay.mode = "up";
    await context.close();
    void ids;
  }

  console.log("Clients: status lines, search, backup reminders");
  {
    const { context, page, relay } = await openSite();
    const ids = await seed(page, { clients: [
      { name: "Marina Souza", program: "Full body", handoff: true },
      { name: "Carlos Menezes", program: "Full body", handoff: true },
      { name: "Thiago Nunes" },
      { name: "Júlia Andrade", program: "Upper/Lower", handoff: true },
    ] });
    const link = await updateLink(page, ids.clients["Marina Souza"]);
    await redraw(page);
    let list = await text(page);
    check(list.includes(fill(EN["studio.clients.count.other"], { n: 4 })) && list.includes(EN["studio.status.no_link"]) && list.includes(EN["studio.backup.prompt_never"])
      && list.includes(EN["studio.link.title"]), "the list counts clients, says what each status is, and carries the first backup notice", list);
    check(await page.evaluate(() => [...document.querySelectorAll(".ts-row .listrow__title")].map((node) => node.textContent).join("|")) === "Carlos Menezes|Júlia Andrade|Marina Souza|Thiago Nunes", "clients are in name order");

    console.log("Open a link");
    await act(page, "link");
    check(await screen(page) === "link:paste" && (await text(page)).includes(EN["studio.link.lede"]), "Open a link offers scan and paste");
    await type(page, "pasted", "hi Rafael, here is my week");
    await act(page, "paste-open");
    check(await screen(page) === "link:invalid" && (await text(page)).includes(EN["studio.link.paste_invalid"]) && await page.locator('[data-draft="pasted"]').inputValue() === "hi Rafael, here is my week",
      "pasted text that is not a link stays in the field with what to copy instead");
    await type(page, "pasted", "https://example.com/#r=" + "A".repeat(22) + "." + "A".repeat(43));
    await act(page, "paste-open");
    check(await screen(page) === "link:invalid", "a link to another site is refused the same way");
    const opened = holdRelay(relay);
    await type(page, "pasted", link);
    await act(page, "paste-open");
    await waitScreen(page, "open:opening");
    check((await text(page)).includes(EN["studio.open.opening"]) && (await text(page)).includes(EN["studio.open.opening_note"]), "while the sessions download and decrypt, one status line");
    opened();
    await waitScreen(page, "open:matched");
    const matched = await text(page);
    check(matched.includes(fill(EN["studio.open.matched.title"], { name: "Marina Souza" })) && matched.includes(fill(EN["studio.open.matched.body"], { name: "Marina" }))
      && matched.includes(EN["studio.open.summary.other"].split(" {program}")[0].replace("{n}", "4")) && matched.includes(fill(EN["studio.open.move"], { name: "Marina" })),
    "a link that matches its client is saved at once, says what it carried and how it was matched, and offers Move", matched);
    check(await page.evaluate(() => location.hash === ""), "the key never stays in the address bar");
    await act(page, "back");
    list = await text(page);
    check(list.includes(fill(EN["studio.status.received.other"], { n: 4, when: "today" })) && list.includes(EN["studio.status.new"]),
      "back on Clients the status line shows the sessions, marked New", list);
    await act(page, "link");
    await type(page, "pasted", link);
    await act(page, "paste-open");
    await waitScreen(page, "open:already");
    check((await text(page)).includes(fill(EN["studio.open.already.body"], { n: 4, name: "Marina" })), "the same sessions again add nothing");

    console.log("sessions from a program this device handed to no one");
    const loose = await updateLink(page, null, { programId: ids.programs["Upper/Lower"] });
    // A link opened from a chat: a fresh load of the site with the link in the address.
    await page.goto("about:blank");
    await page.goto(loose);
    await booted(page);
    await waitScreen(page, "open:unknown");
    const unknown = await text(page);
    check(unknown.includes(EN["studio.open.unknown.title"]) && unknown.includes(EN["studio.open.unknown.body"]) && unknown.includes(EN["studio.open.unknown.hint"])
      && unknown.includes(EN["studio.open.unknown.new"]) && unknown.includes(EN["studio.open.unknown.held"]) && unknown.includes(EN["studio.open.later"]),
    "a link opened from the address with no matching client asks whose sessions they are, and holds them meanwhile", unknown);
    check(await page.evaluate(() => location.hash === "") && await page.locator('[data-act="assign-save"]').isDisabled(), "the key left the address bar; nothing is saved to anyone until the trainer chooses");
    await act(page, "back", EN["studio.open.later"]);
    check((await text(page)).includes(EN["studio.clients.unassigned"]), "Decide later keeps them as Unassigned sessions at the top of the list");
    await act(page, "open-unassigned");
    await act(page, "pick-assign", "Thiago Nunes");
    await act(page, "assign-save", fill(EN["studio.open.save"], { name: "Thiago" }));
    await waitScreen(page, "review");
    check((await text(page)).includes("Thiago Nunes") && await page.evaluate(async () => Object.values((await window.TauriferStudio).studio.workspace.updates).filter((u) => u.clientId === null).length === 0),
      "Save to Thiago assigns the sessions to him");
    await act(page, "back");

    console.log("links that cannot be opened");
    const expired = `${ORIGIN}/#r=${"A".repeat(22)}.${link.split(".").pop()}`;
    await act(page, "link");
    await type(page, "pasted", expired);
    await act(page, "paste-open");
    await waitScreen(page, "open:expired");
    check((await text(page)).includes(EN["studio.open.expired.title"]) && (await text(page)).includes(EN["studio.open.expired.sub"]) && (await text(page)).includes(EN["studio.open.expired.hint"]), "an expired link: nothing saved, ask the client again");
    const wrongKey = link.replace(/\.[A-Za-z0-9_-]{43}$/, "." + "A".repeat(43));
    await act(page, "back");
    await act(page, "link");
    await type(page, "pasted", wrongKey);
    await act(page, "paste-open");
    await waitScreen(page, "open:incomplete");
    check((await text(page)).includes(EN["studio.open.incomplete.title"]) && (await text(page)).includes(EN["relay.open.incomplete.sub"]), "a wrong key fails closed as an incomplete link");
    relay.mode = "down";
    await act(page, "back");
    await act(page, "link");
    await type(page, "pasted", link);
    await act(page, "paste-open");
    await waitScreen(page, "open:unavailable");
    check((await text(page)).includes(EN["studio.open.unavailable.title"]) && (await text(page)).includes(EN["relay.retry"]), "the relay unavailable: nothing saved, Try again");
    relay.mode = "up";
    await act(page, "open-retry");
    await waitScreen(page, "open:already");
    const retriedOpen = await text(page);
    check(retriedOpen.includes(fill(EN["studio.open.matched.title"], { name: "Marina Souza" })) && retriedOpen.includes(fill(EN["studio.open.already.body"], { n: 4, name: "Marina" })),
      "Try again opens the link once the relay answers: these sessions are already saved for Marina", retriedOpen);
    await act(page, "back");
    await act(page, "open-client", "Marina Souza");
    await act(page, "back");
    check(!(await text(page)).includes(EN["studio.status.new"]), "New goes once the trainer opens the client");

    await page.evaluate(() => {
      // Refuse the camera.
      navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    });
    await act(page, "link");
    await act(page, "scan");
    await waitScreen(page, "link:refused");
    check((await text(page)).includes(EN["studio.link.camera_refused"]) && (await text(page)).includes(EN["studio.link.camera_refused_hint"]), "a refused camera says how to allow it, and paste stays");
    await cameraShowing(page, "https://example.com/menu");
    await act(page, "back");
    await act(page, "link");
    await act(page, "scan");
    await waitScreen(page, "link:scan");
    const scanning = await text(page);
    check(scanning.includes(EN["studio.link.scan_hint"]) && scanning.includes(EN["studio.link.scan_local"]), "scanning: where to point the camera, and that no picture is saved or sent");
    await waitScreen(page, "link:not-taurifer");
    check((await text(page)).includes(EN["studio.link.not_taurifer"]) && (await text(page)).includes(EN["studio.link.scan_again"])
      && await page.evaluate(() => typeof window.jsQR === "function" && [...document.scripts].some((script) => script.src.endsWith("studio/vendor/jsqr-1.4.0/jsQR.js"))),
    "the vendored decoder, loaded only now, reads a code that is not a Taurifer link: nothing opens; scan again or paste");
    await cameraShowing(page, link);
    await act(page, "scan");
    await waitScreen(page, "open:already");
    check(await page.evaluate(() => document.querySelector("video")?.srcObject == null), "a scanned Taurifer code opens its sessions, and the camera is off");
    await act(page, "back");

    console.log("search");
    await page.locator('[data-role="search"]').fill("an");
    list = await text(page);
    check(list.includes(fill(EN["studio.clients.search_count.other"], { n: 1, m: 4 })) && !list.includes("Marina") && list.includes("Júlia Andrade") && !list.includes("Carlos Menezes") && !list.includes(EN["studio.backup.prompt_never"]),
      "searching counts the matches of all clients and hides the prompt", list);
    await page.locator('[data-role="search"]').fill("zz");
    list = await text(page);
    check(list.includes(fill(EN["studio.clients.none"], { q: "zz" })) && list.includes(EN["studio.clients.clear_search"]), "no results says so, with Clear search");
    await act(page, "clear-search");
    check((await text(page)).includes("Marina Souza") && await page.locator('[data-role="search"]').inputValue() === "", "Clear search shows every client again");

    console.log("backup reminders");
    const [exported] = await Promise.all([page.waitForEvent("download"), act(page, "export")]);
    check(/^taurifer_studio_backup_\d{4}-\d{2}-\d{2}\.json$/.test(exported.suggestedFilename()), "Back up now downloads the backup file");
    list = await text(page);
    check(list.includes(fill(EN["studio.clients.last_backup"], { when: "today" })) && !list.includes(EN["studio.backup.prompt_never"]), "after a backup the list carries the quiet last-backup line");
    await page.evaluate(async () => {
      const { studio } = await window.TauriferStudio;
      await studio.addClient({ name: "Renata Lopes" });
      window.__studioNow = () => Date.now() + 8 * 864e5;
    });
    await act(page, "tab-backup");
    await page.locator('nav [data-tab="clients"]').click();
    list = await text(page);
    const backupDay = fill(EN["studio.when.date"], { date: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date()) });
    check(list.includes(fill(EN["studio.backup.prompt_old"], { when: backupDay })),
      "seven days later, with a client added since, the calm reminder returns, its day older than a week as \"on\" and the date", list);
    check(list.includes(fill(EN["studio.status.link_expired"], { date: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(Date.now() + 7 * 864e5)) })),
      "a link past its expiry reads as expired, with no sessions received");

    console.log("rename and remove");
    await act(page, "open-client", "Carlos Menezes");
    await act(page, "rename");
    check(await screen(page) === "rename" && (await text(page)).includes(EN["studio.client.rename_title"]) && await page.locator('[data-draft="renameName"]').inputValue() === "Carlos Menezes", "Rename shows the name field");
    await type(page, "renameName", "Carlos M. Menezes");
    await act(page, "rename-save");
    check(await screen(page) === "client" && (await text(page)).includes("Carlos M. Menezes"), "the new name is saved");
    await act(page, "back");
    await act(page, "open-client", "Marina Souza");
    await act(page, "remove");
    const removal = await dialogText(page);
    check(removal.includes(fill(EN["studio.remove.title"], { name: "Marina Souza" })) && removal.includes(fill(EN["studio.remove.body"], { name: "Marina", program: "Full body", n: 4 }).split("\n")[0])
      && removal.includes(EN["studio.remove.confirm"]), "the dialog says what is deleted from this device, before the tap", removal);
    await act(page, "dialog-cancel");
    check(await dialogText(page) === "" && (await text(page)).includes("Marina Souza"), "Cancel keeps the client");
    const focusedAct = () => page.evaluate(() => document.activeElement?.dataset?.act ?? document.activeElement?.tagName);
    check(await focusedAct() === "remove", "after Cancel, focus is back on the control that opened the dialog", await focusedAct());
    await act(page, "remove");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#studioDialog").open, null, { timeout: 10000 });
    check(await focusedAct() === "remove", "after Escape too", await focusedAct());
    await act(page, "remove");
    const marinaId = ids.clients["Marina Souza"];
    await act(page, "remove-confirm");
    check(await screen(page) === "clients" && !(await text(page)).includes("Marina Souza")
      && await page.evaluate(async (id) => { const { studio } = await window.TauriferStudio; return !studio.workspace.clients[id] && !Object.values(studio.workspace.updates).some((u) => u.clientId === id); }, marinaId),
    "removing deletes the client and the sessions received");

    console.log("replace a program");
    // The trainer changed Júlia's copy by hand: one exercise has fewer sets (no exercise swapped).
    const setsEdit = await editCopy(page, "Júlia Andrade", { sets: true });
    check(setsEdit.ok, "the hand edit to Júlia's copy is a valid program and is saved", setsEdit);
    await act(page, "open-client", "Júlia Andrade");
    await act(page, "choose");
    check(await screen(page) === "choose", "Replace the program offers the trainer's programs");
    await act(page, "pick-program", "Full body");
    await act(page, "choose-continue");
    const replacing = await dialogText(page);
    const oneLine = (text) => text.replace(/\s+/g, " ").trim();
    check(replacing.includes(fill(EN["studio.replace.title"], { name: "Júlia" }))
      && oneLine(replacing).includes(oneLine(fill(EN["studio.replace.body.one"], { name: "Júlia", program: "Upper/Lower", other: "Full body", change: `Upper A · ${setsEdit.sets}` })))
      && replacing.includes(EN["studio.replace.confirm.one"]) && !replacing.includes(EN["studio.replace.confirm.other"]),
    "a change to sets only is named by its day and exercise, not by the program, and the sessions stay", replacing);
    await act(page, "dialog-cancel");
    // Two whole exercises trade places as well (each slot keeps its id and order): three changes, one line each.
    const swapEdit = await editCopy(page, "Júlia Andrade", { swap: true });
    check(swapEdit.ok, "the swap is a valid program and is saved", swapEdit);
    await act(page, "choose-continue");
    const replacingMore = await dialogText(page);
    const lines = replacingMore.split("\n").map((entry) => entry.trim());
    const expected = [`Upper A · ${swapEdit.second}`, `Upper A · ${setsEdit.sets}`, `Lower A · ${swapEdit.first}`];
    check(oneLine(replacingMore).includes(oneLine(fill(EN["studio.replace.body.other"], { name: "Júlia", program: "Upper/Lower", other: "Full body", n: 3, changes: expected.join(" ") })))
      && expected.every((entry) => lines.includes(entry)) && replacingMore.includes(EN["studio.replace.confirm.other"]),
    "with three changes the dialog counts them and lists each on its own line", replacingMore);
    await act(page, "replace-confirm");
    await waitScreen(page, "loads");
    check((await text(page)).includes("Júlia Andrade · Full body"), "after replacing, the starting loads step follows for the new program");
    await context.close();
  }

  console.log("slice 6: the review, all sessions, adjusting and sending an update");
  {
    const relay = fakeRelay();
    const { context, page } = await openSite({ relay });
    const ids = await seed(page, { clients: [
      { name: "Marina Souza", program: "Full body", handoff: true },
      { name: "Carlos Menezes", program: "Full body", handoff: true },
    ] });
    const firstSlot = setup.program.definition.days.find((day) => day.kind === "training").slots[0].id;
    const NOTE = "Shoulder pinched on the last reps.";
    const templateSlots = setup.program.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots);
    const semanticsOf = (slotId) => templateSlots.find((slot) => slot.id === slotId).metricDefinitions.map((metric) => metric.semantic).join("+");
    let lastSession = null, notedSession = null, sentLog = null;
    const link = await updateLink(page, ids.clients["Marina Souza"], { weeks: 2, mutateLog: (log) => {
      lastSession = log.at(-1).session;
      // The client's note on the first exercise, in the latest session that has it.
      notedSession = log.filter((row) => row.exerciseId.startsWith(firstSlot + "#")).at(-1).session;
      // Two partial reps after the last full rep of a plain lift in the newest session.
      const partialAt = log.findLastIndex((row) => row.session === lastSession && semanticsOf(row.exerciseId.split("#")[0]) === "loadKg+reps");
      sentLog = log.map((row, index) => (row.session === notedSession && row.exerciseId.startsWith(firstSlot + "#") ? { ...row, exNote: NOTE }
        : index === partialAt ? { ...row, partialReps: 2, effortSource: "reps_left" } : row));
      return sentLog;
    } });
    const rows = logRows(setup.program.definition, { weeks: 2, blockId: "block-current" });
    const dates = [...new Set(rows.map((row) => row.date))].sort();
    const longDay = (ymd) => { const [y, m, d] = ymd.split("-").map(Number); return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" }).format(new Date(y, m - 1, d)); };
    const noteDate = rows.filter((row) => row.exerciseId.startsWith(firstSlot + "#")).at(-1).date;
    const sessions = new Set(rows.map((row) => row.session)).size;
    check(sessions === 8 && lastSession !== null, "two weeks of a four-day program: eight sessions");
    await redraw(page);
    await act(page, "link");
    await type(page, "pasted", link);
    await act(page, "paste-open");
    await waitScreen(page, "open:matched");
    check(await page.locator('[data-act="open-review"]:visible').innerText() === EN["studio.open.review"], "a matched link offers Review the sessions");
    await act(page, "open-review");
    await waitScreen(page, "review");
    const reviewText = await text(page);
    check(reviewText.includes(fill(EN["studio.review.range"], { n: 8, from: longDay(dates[0]), to: longDay(dates.at(-1)) }))
      && reviewText.includes("Full body · " + fill(EN["studio.program.meta"], { d: 4, w: 7 })), "the review says how many sessions, from when to when, of which program", reviewText);
    check(reviewText.toLowerCase().includes(EN["studio.review.attendance"].toLowerCase()) && reviewText.includes(fill(EN["studio.review.att_total"], { n: 8, m: 8 }))
      && reviewText.includes(fill(EN["studio.review.week_short"], { n: 1 })) && reviewText.includes(fill(EN["studio.review.week_short"], { n: 2 }))
      && await page.locator(".ts-att .ts-att__cell.is-done").count() === 8 && await page.locator(".ts-att__h").count() === 4,
    "attendance: one row per week, one column per training day, every logged session marked", reviewText);
    // The notes the log carries: each exercise note once per session, and each session's own note.
    const expectedNotes = [...new Map(sentLog.filter((row) => row.exNote).map((row) => [`${row.session}|${row.exerciseId.split("#")[0]}|${row.exNote}`, { date: row.date, text: row.exNote }])).values(),
      ...[...new Map(sentLog.filter((row) => row.notes).map((row) => [row.session, { date: row.date, text: row.notes }])).values()]];
    const shownNotes = await page.locator(".ts-note").evaluateAll((nodes) => nodes.map((node) => ({ date: node.dataset.date, text: node.querySelector(".ts-quote").textContent })));
    const sixth = [...expectedNotes].sort((a, b) => b.date.localeCompare(a.date))[Math.min(5, expectedNotes.length) - 1].date;
    check(reviewText.toLowerCase().includes(fill(EN["studio.review.notes"], { name: "Marina" }).toLowerCase())
      && shownNotes.length === Math.min(5, expectedNotes.length)
      && shownNotes.every((note, index) => index === 0 || shownNotes[index - 1].date >= note.date)
      && shownNotes.every((note) => expectedNotes.some((entry) => entry.date === note.date && entry.text === note.text))
      && shownNotes.at(-1).date >= sixth,
    "the client's notes: the newest first, verbatim, the latest five", { shownNotes, expected: expectedNotes.length });
    check(expectedNotes.length <= 5 || await page.locator('[data-role="notes"] [data-act="sessions"]').count() === 1, "a longer history leads to All sessions for the rest");
    check(reviewText.toLowerCase().includes(EN["studio.review.loads"].toLowerCase()) && reviewText.includes(EN["studio.review.loads_note"])
      && await page.locator(".ts-table tbody tr").count() > 4 && await page.locator(".ts-table .ts-table__note").count() >= 1,
    "loads since the first week, the exercise with a note marked", reviewText);
    check(reviewText.includes(EN["studio.review.effort_0"]) && reviewText.includes(EN["studio.review.effort_2"]) && reviewText.includes(EN["studio.review.effort_4"])
      && reviewText.includes(fill(EN["studio.review.all.other"], { n: 8 })), "effort as three counts of reps left, then All sessions", reviewText);
    check(await page.locator('.ts-foot [data-act="adjust"].btn--cta').count() === 1, "Adjust program is on the action bar");
    const footerAdjust = page.locator('.ts-foot [data-act="adjust"]');
    await footerAdjust.focus();
    await page.setViewportSize({ width: 1100, height: 844 });
    await page.waitForFunction(() => document.documentElement.classList.contains("ts-wide"));
    check(await footerAdjust.evaluate((button) => document.activeElement === button), "a redraw restores focus to the footer Adjust control");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => !document.documentElement.classList.contains("ts-wide"));
    // Per-side and assisted lifts are in the loads too, named with the app's words and compared like with like.
    const loadKinds = await page.locator('[data-role="loads"] .ts-table__kind').allInnerTexts();
    check(loadKinds.includes(EN["focus.metric.load_per_side_kg"]) && loadKinds.includes(EN["focus.metric.assistance_kg"]), "loads include per-side and assisted lifts", loadKinds);

    await act(page, "sessions");
    await waitScreen(page, "sessions");
    check(await page.locator(".ts-session").count() === 8 && (await text(page)).includes(EN["studio.sessions.title"]), "All sessions lists every session");
    const newest = await page.locator('[data-act="toggle-session"]').first().getAttribute("data-id");
    check(newest === lastSession, "newest first");
    // From the keyboard: the session opens and focus stays on its row, not on <body>.
    await page.locator(`[data-act="toggle-session"][data-id="${newest}"]`).focus();
    await page.keyboard.press("Enter");
    await settled(page);
    const opened = await page.locator(".ts-session.is-open").innerText();
    check(/kg × \d/.test(opened) && await page.locator(".ts-session.is-open .ts-set__name").count() >= 2, "one session opens to every working set as logged", opened);
    check(await page.evaluate((id) => document.activeElement?.dataset.act === "toggle-session" && document.activeElement.dataset.id === id
      && document.activeElement.getAttribute("aria-expanded") === "true", newest), "focus stays on the session's row after it opens");
    check(await page.locator(".ts-session.is-open .partial-reps").evaluateAll((nodes) => nodes.some((node) => node.textContent === "+2"
      && /2 partial reps/.test(node.parentElement.getAttribute("aria-label") || ""))), "partial reps show as the app shows them: +2 after the full reps, named in full");
    await page.locator(`[data-act="toggle-session"][data-id="${notedSession}"]`).click();
    await settled(page);
    check((await page.locator(".ts-session.is-open").innerText()).includes(NOTE), "the note is on its exercise in the session it was written in");
    // A per-side lift: its sets show the per-side figures the app logged, which its plain load and reps leave empty.
    const sideSlot = templateSlots.find((slot) => semanticsOf(slot.id) === "repsPerSide+loadPerSideKg").id;
    const sideSession = sentLog.find((row) => row.exerciseId.startsWith(sideSlot + "#")).session;
    const sideRow = sentLog.find((row) => row.session === sideSession && row.exerciseId.startsWith(sideSlot + "#"));
    const sideToggle = page.locator(`[data-act="toggle-session"][data-id="${sideSession}"]`);
    if (await sideToggle.getAttribute("aria-expanded") !== "true") { await sideToggle.click(); await settled(page); }
    const sideText = await page.locator(".ts-session.is-open").innerText();
    check(sideText.includes(`${EN["focus.metric.load_per_side_kg"]}: ${sideRow.metricValues.find((entry) => entry.unit === "kg").value} kg`)
      && sideText.includes(`${EN["focus.metric.reps_per_side"]}: ${sideRow.metricValues.find((entry) => entry.unit === "reps").value}`),
    "a per-side set shows its load and reps per side, with the app's own words", sideText);
    await act(page, "open-client-back");
    await waitScreen(page, "review");

    console.log("adjust");
    await page.locator('.ts-foot [data-act="adjust"]').focus();
    await page.keyboard.press("Enter");
    await waitScreen(page, "adjust");
    await page.waitForSelector(".entry__adjust [data-review-slot]");
    await settled(page);
    check(await page.evaluate(() => document.activeElement !== document.body && document.activeElement?.id === "entryHeading"), "from the keyboard, Adjust leaves focus on the editor's heading");
    check((await text(page)).includes(fill(EN["studio.editor.for"], { name: "Marina Souza" })), "the client's program opens in the editor, for Marina");
    const note = page.locator('.entry__adjust [data-role="client-note"]', { hasText: NOTE });
    check(await note.count() === 1 && (await note.innerText()).includes(fill(EN["studio.adjust.note_label"], { name: "Marina", date: longDay(noteDate) })),
      "the client's note sits under the exercise it is about", await note.count());
    const noted = await note.evaluate((node) => node.previousElementSibling?.dataset.reviewSlot);
    await page.locator(`.entry__adjust [data-review-slot="${noted}"]`).click();
    await page.waitForSelector("#reviewSheet.is-open");
    check((await page.locator("#reviewSheetBody .ts-ednote").innerText()).includes(NOTE), "the exercise sheet carries the note at its top");
    await page.locator("#reviewSheet [data-review-swap]").first().click();
    await page.waitForFunction(() => document.querySelector('.entry__adjust [data-role="swapped"]'));
    await page.locator("#reviewSheet [data-sheet-close]").click();
    await page.waitForSelector("#reviewSheet", { state: "hidden" });
    const swapped = page.locator('.entry__adjust [data-role="swapped"]');
    check(await swapped.count() === 1 && (await swapped.innerText()).startsWith(EN["relay.update.tag.swapped"]) && (await swapped.locator("s").innerText()).length > 2,
      "a real swap: the site adds Swapped with the old name struck", await swapped.count());
    await act(page, "adjust-done");
    await waitScreen(page, "update:message");
    const message = await text(page);
    check(message.includes(fill(EN["studio.update.title"], { name: "Marina" })) && message.includes(EN["studio.update.count.one"])
      && await page.locator('.ts-diff__row[data-change="swapped"]').count() === 1 && message.includes(fill(EN["studio.update.choice_note"], { name: "Marina" }))
      && message.includes(EN["studio.update.create"]) && message.includes(EN["program.editor.keep_editing"]),
    "the update: one change in the form of the app's update sheet, the message, and that Marina chooses", message);
    await act(page, "adjust", EN["program.editor.keep_editing"]);
    await waitScreen(page, "adjust");
    check(await page.locator('.entry__adjust [data-review-undo]').count() === 1, "Keep editing returns to the same editor, its edit and Undo kept");
    check(await page.evaluate(() => document.activeElement && document.activeElement !== document.body), "Keep editing keeps focus on the page");
    await act(page, "adjust-done");
    await waitScreen(page, "update:message");

    console.log("sending the update");
    const handoffs = () => page.evaluate(async () => Object.keys((await window.TauriferStudio).studio.workspace.handoffs).length);
    const before = await handoffs();
    await type(page, "updateMessage", "We swap one exercise until your shoulder settles.");
    relay.mode = "down";
    await act(page, "update-create");
    await waitScreen(page, "update:unavailable");
    const down = await text(page);
    check(down.includes(EN["relay.send.unavailable"]) && down.includes(EN["relay.send.unavailable_hint"]) && down.includes(EN["studio.update.unavailable_saved"])
      && down.includes(EN["relay.retry"]) && !down.includes(EN["program.share_setup_copy"]), "relay unavailable: nothing left this device, the changes and message are saved, Try again only", down);
    check(await handoffs() === before && await page.evaluate(async (id) => (await window.TauriferStudio).studio.workspace.clients[id].updateMessage, ids.clients["Marina Souza"]) === "We swap one exercise until your shoulder settles.",
      "no link was recorded, and the message is kept on this device");
    relay.mode = "up";
    const release = holdRelay(relay);
    await act(page, "update-retry", null, { settle: false });
    await waitScreen(page, "update:preparing");
    release();
    await waitScreen(page, "update:ready");
    await settled(page);
    check(await page.evaluate(() => document.activeElement && document.activeElement !== document.body), "after Try again focus is on the new page, not lost");
    const ready = await text(page);
    const updateLinkText = await page.locator('[data-role="link"]').innerText();
    check(await page.locator(".ts-qr svg").count() === 1 && ready.includes(fill(EN["studio.update.qr_hint"], { name: "Marina" })) && ready.includes(EN["relay.share.expiry"].split("{date}")[0])
      && ready.includes(fill(EN["studio.update.next_sessions"], { name: "Marina" })) && updateLinkText.startsWith("https://taurifer.com/#r="),
    "the update link: the code, the expiry and bearer sentence, and that the site cannot tell whether it was opened", ready);
    const read = await page.evaluate(async (target) => {
      const { setupOptions, studio } = await window.TauriferStudio;
      const Docs = window.RepForgeTrainerDocuments;
      const opened = await Docs.receive(target, Docs.HANDOFF_KIND, setupOptions, { serviceOrigin: "https://relay.taurifer.com" });
      const id = Object.values(studio.workspace.clients).find((client) => client.name === "Marina Souza").id;
      const trained = (await studio.reviewClient(id)).program;
      const diff = window.RepForgeProgramTransition.diffProgramDefinitions(trained.definition, opened.value.program.definition);
      return { ok: opened.ok, message: opened.value?.message, related: diff.related, kinds: diff.changes.map((change) => change.kind), kept: "updateMessage" in studio.workspace.clients[id] };
    }, updateLinkText);
    check(read.ok && read.message === "We swap one exercise until your shoulder settles." && read.related && JSON.stringify(read.kinds) === '["swapped"]' && !read.kept,
      "the client's app reads it as an update to their program: one swap, the message; the device no longer keeps the message", read);
    await act(page, "open-client-back", EN["dialog.done"]);
    await waitScreen(page, "review:updated");
    const after = await text(page);
    check(after.includes(fill(EN["studio.status.update_link"], { when: "today", date: "" }).split(" · ")[0]) && after.includes(EN["studio.update.sent_changes.one"])
      && after.includes(fill(EN["studio.update.next_sessions"], { name: "Marina" })) && after.includes(EN["studio.client.show_link"])
      && await page.locator('.ts-foot [data-act="adjust"].btn--steel').count() === 1, "the client after sending: what this device knows, Show the link again, Adjust quiet", after);
    check(!/seen|opened by|delivered/i.test(after.replace(EN["studio.update.next_sessions"].split(".")[0], "")), "nothing says seen, opened or delivered");
    await act(page, "show-link");
    await waitScreen(page, "update:ready");
    check(await page.locator('[data-role="link"]').innerText() === updateLinkText, "Show the link again shows the same link, from this tab's memory");
    await act(page, "open-client-back", EN["dialog.done"]);
    await act(page, "back");
    check((await text(page)).includes(EN["studio.status.update_link"].split(" {when}")[0]), "the list says an update link was created");
    check(!JSON.stringify(await page.evaluate(async () => (await (await window.TauriferStudio).studio.exportBackup()).text)).includes(updateLinkText.split(".").pop()), "the link's key is not stored");

    console.log("a sessions link opened in a browser with no client list");
    const fresh = await openSite({ relay });
    // A link tapped in a chat loads the page anew (from the site's own address it would only change the hash).
    await fresh.page.goto("about:blank");
    await fresh.page.goto(link);
    await booted(fresh.page);
    await waitScreen(fresh.page, "browser");
    const landing = await text(fresh.page);
    check(landing.includes(EN["studio.browser.title"]) && landing.includes(EN["studio.browser.body"]) && landing.includes(EN["studio.browser.hint"])
      && landing.includes(EN["program.share_setup_copy"]) && landing.includes(EN["studio.browser.continue"]) && !landing.includes(EN["studio.first.title"]),
    "it is not a first run: it says this browser has no list, Copy link and where to paste it, or Continue", landing);
    check(await fresh.page.evaluate(async () => (await window.TauriferStudio).studio.isEmpty && location.hash === "")
      && await fresh.page.locator('[data-role="link"]').innerText() === link && await fresh.page.evaluate(() => document.querySelector("body > nav").hidden),
    "nothing is saved, the key left the address bar and stays only on the screen to copy");
    await fresh.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
    await act(fresh.page, "copy");
    check(await fresh.page.evaluate(() => navigator.clipboard.readText()) === link, "Copy link copies the sessions link");
    await act(fresh.page, "browser-continue");
    await waitScreen(fresh.page, "open:unknown");
    check(await fresh.page.evaluate(async () => Object.values((await window.TauriferStudio).studio.workspace.updates).every((update) => update.clientId === null)),
      "Continue in this browser opens the sessions, held for nobody until the trainer chooses");
    await fresh.context.close();
    await context.close();
  }

  console.log("slice 6: the review's numbers against what the client sent (Portuguese)");
  {
    const relay = fakeRelay();
    const { context, page } = await openSite({ relay, lang: "pt" });
    const ids = await seed(page, { clients: [
      { name: "Marina Souza", program: "Full body", handoff: true },
      { name: "Carlos Menezes", program: "Full body", handoff: true },
    ] });
    // Three plain lifts whose loads go up, down and stay; one missed session; warm-ups that must not count; effort by
    // a fixed pattern. The same rules apply to every link, so overlapping sends carry identical sessions.
    const LOAD_ID = "2555c6f170d8805cafa6d16d3fdddbaa";
    const plain = setup.program.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots)
      .filter((slot) => JSON.stringify(slot.metricDefinitions.map((metric) => metric.semantic).sort()) === '["loadKg","reps"]').map((slot) => slot.id);
    const plan = { [plain[0]]: [100, 110, "up"], [plain[1]]: [80, 70, "down"], [plain[2]]: [60, 60, "same"] };
    const all = logRows(setup.program.definition, { weeks: 2, blockId: "block-current" });
    const order = [...new Set(all.map((row) => row.session))];
    const missed = order[6]; // week 2, third training day
    const shape = (log) => {
      let index = 0;
      const out = [];
      for (const row of log) {
        if (row.session === missed) continue;
        const slot = row.exerciseId.split("#")[0];
        const week = row.date >= "2026-09-14" ? 1 : 0;
        const load = plan[slot] ? plan[slot][week] : row.load;
        const metricValues = row.metricValues.map((entry) => (entry.metricId === LOAD_ID && plan[slot] ? { ...entry, value: load } : entry));
        const first = !out.some((prior) => prior.session === row.session);
        if (first) out.push({ ...row, warmup: true, load: 999, rir: 0, metricValues: row.metricValues.map((entry) => (entry.metricId === LOAD_ID ? { ...entry, value: 999 } : entry)) });
        out.push({ ...row, load, metricValues, rir: [0, 1, 2, 3, 4, 5][index++ % 6] });
      }
      return out;
    };
    const full = shape(all);
    const marina = ids.clients["Marina Souza"];
    const weekOne = await updateLink(page, marina, { weeks: 2, sessions: 4, mutateLog: shape });
    const both = await updateLink(page, marina, { weeks: 2, mutateLog: shape });
    const copySlots = await page.evaluate(async (id) => {
      const { studio } = await window.TauriferStudio;
      const copy = studio.workspace.programs[studio.workspace.clients[id].currentProgramId];
      const template = studio.workspace.programs[copy.sourceProgramId];
      const ids = (program) => program.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
      return Object.fromEntries(ids(template).map((slot, index) => [slot, ids(copy)[index]]));
    }, marina);
    await redraw(page);
    for (const target of [weekOne, both]) {
      await act(page, "link");
      await type(page, "pasted", target);
      await act(page, "paste-open");
      await waitScreen(page, "open:matched");
      await act(page, "back");
    }
    const updates = () => page.evaluate(async () => Object.keys((await window.TauriferStudio).studio.workspace.updates).length);
    const stored = await updates();
    await act(page, "link");
    await type(page, "pasted", both);
    await act(page, "paste-open");
    await waitScreen(page, "open:already");
    check(await updates() === stored && stored === 2, "an overlapping second send is kept; the same link again adds nothing", stored);
    await act(page, "open-review");
    await waitScreen(page, "review");
    const body = await text(page);
    const kept = full.filter((row) => !row.warmup);
    const sessionsSent = new Set(kept.map((row) => row.session)).size;
    check(sessionsSent === 7 && body.includes(fill(PT["studio.review.att_total"], { n: 7, m: 8 })) && await page.locator(".ts-att .ts-att__cell.is-done").count() === 7,
      "attendance counts each session once across the overlapping sends: 7 of 8", body);
    const missedDay = all.find((row) => row.session === missed).day;
    check(await page.locator(`.ts-att .ts-att__cell[data-week="2"][data-day="${missedDay}"]`).evaluate((node) => !node.classList.contains("is-done")
      && node.getAttribute("aria-label") === "Sem registro"), "the missed session is the empty cell of its week and day, read as Not logged");
    for (const [slot, [was, now, trend]] of Object.entries(plan)) {
      const row = page.locator(`[data-role="loads"] [data-slot="${copySlots[slot]}"]`);
      const figures = [await row.locator('[data-role="load-was"]').innerText(), await row.locator('[data-role="load-now"]').innerText()];
      check(await row.getAttribute("data-trend") === trend && figures[0].includes(String(was)) && figures[1].includes(String(now))
        && (trend !== "up" || figures[1].includes("↑")) && (trend !== "same" || figures[1].includes("=")) && (trend !== "down" || figures[1].includes("↓")),
      `loads: ${was} → ${now} reads ${trend}, with its mark`, figures);
    }
    check(!(await page.locator('[data-role="loads"]').innerText()).includes("999"), "a warm-up is never the week's load");
    check((await page.locator('[data-role="loads"]').innerText()).includes(`${PT["studio.review.loads_note"]} ${PT["studio.review.loads_note.down"]}`), "the legend explains ↑, = and ↓");
    const rated = kept.filter((row) => row.rir !== null);
    const bands = { low: rated.filter((row) => row.rir < 2).length, mid: rated.filter((row) => row.rir >= 2 && row.rir < 4).length, high: rated.filter((row) => row.rir >= 4).length };
    const shownBands = await page.locator('[data-role="effort"] .ts-effort__row').evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.dataset.band, Number(node.dataset.count)])));
    check(JSON.stringify(shownBands) === JSON.stringify(bands) && body.includes(fill(PT["studio.review.effort_sub"], { name: "Marina", n: rated.length })),
      "effort: the three counts of working sets by reps left, warm-ups out", { shownBands, bands });

    console.log("one session, and the client's own swap");
    const carlos = ids.clients["Carlos Menezes"];
    const single = await updateLink(page, carlos, { weeks: 1, sessions: 1, swapFirst: true });
    const clientSwap = await page.evaluate(() => window.__clientSwap);
    await act(page, "back");
    await act(page, "link");
    await type(page, "pasted", single);
    await act(page, "paste-open");
    await waitScreen(page, "open:matched");
    check((await text(page)).includes("1 sessão de Full body"), "one session reads in the singular (approved)", await text(page));
    await act(page, "open-review");
    await waitScreen(page, "review");
    const oneDate = all.find((row) => row.session === order[0]).date;
    const [y, m, d] = oneDate.split("-").map(Number);
    check((await text(page)).includes(fill(PT["studio.review.range.one"], { from: new Intl.DateTimeFormat("pt-BR", { month: "long", day: "numeric" }).format(new Date(y, m - 1, d)) }))
      && (await text(page)).includes(PT["studio.review.all.one"]), "the review of one session uses the approved singular forms", await text(page));
    check(!(await text(page)).includes(PT["studio.update.count.one"]), "the client's own swap is not shown as a change made here");
    await act(page, "adjust");
    await waitScreen(page, "adjust");
    await page.waitForSelector(".entry__adjust [data-review-slot]");
    check(await page.locator('.entry__adjust [data-role="swapped"]').count() === 0
      && await page.evaluate(async ({ id, swap }) => (await window.TauriferStudio).studio.workspace.programs[(await window.TauriferStudio).studio.workspace.clients[id].currentProgramId]
        .definition.days.flatMap((day) => day.slots || []).find((slot) => slot.id === swap.slotId)?.exerciseId === swap.to, { id: carlos, swap: clientSwap }),
    "Adjust starts from what the client trains: their swap is kept, and is not offered as the trainer's change");
    await act(page, "adjust-done");
    await waitScreen(page, "review");
    check(true, "with nothing changed here, Done goes back to the review: there is no update to send");

    console.log("unsent changes carried onto what the client trains now");
    const slotIds = await page.evaluate(async (id) => {
      const { studio } = await window.TauriferStudio;
      const days = studio.workspace.programs[studio.workspace.clients[id].currentProgramId].definition.days.filter((day) => day.kind === "training");
      return { all: days.flatMap((day) => day.slots.map((slot) => slot.id)), firstDay: days[0].slots.map((slot) => slot.id) };
    }, carlos);
    check(slotIds.firstDay.length >= 3, "the first day holds the three exercises this check swaps");
    const exerciseAt = (index) => page.evaluate(async ({ id, slot }) => {
      const { studio } = await window.TauriferStudio;
      return studio.workspace.programs[studio.workspace.clients[id].currentProgramId].definition.days.flatMap((day) => day.slots || []).find((entry) => entry.id === slot).exerciseId;
    }, { id: carlos, slot: slotIds.all[index] });
    // The trainer swaps Carlos's second exercise and does not send it.
    await act(page, "adjust");
    await waitScreen(page, "adjust");
    await page.locator(`.entry__adjust [data-review-slot="${slotIds.all[1]}"]`).click();
    await page.waitForSelector("#reviewSheet.is-open");
    await page.locator("#reviewSheet [data-review-swap]").first().click();
    await page.waitForFunction(() => document.querySelector('.entry__adjust [data-role="swapped"]'));
    await page.locator("#reviewSheet [data-sheet-close]").click();
    await page.waitForSelector("#reviewSheet", { state: "hidden" });
    const trainerSwap = await exerciseAt(1);
    await act(page, "adjust-done");
    await waitScreen(page, "update:message");
    await act(page, "open-client-back");
    await waitScreen(page, "review");
    check((await text(page)).includes(`Full body · ${PT["studio.update.count.one"]}`), "the review says the program has a change not sent yet");
    // Carlos, still on his own program, swaps a third exercise, writes a note on the second (which he still trains as it
    // was: the trainer's swap was never sent) and sends more sessions.
    const second = setup.program.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots)[1].id;
    const later = await updateLink(page, carlos, { weeks: 1, sessions: 2, fromReceived: true, swapAt: 2,
      mutateLog: (log) => log.map((row) => (row.exerciseId.startsWith(second + "#") ? { ...row, exNote: "Pegada fechada incomodou o punho." } : row)) });
    const clientSecond = await page.evaluate(() => window.__clientSwap.to);
    await act(page, "back");
    await act(page, "link");
    await type(page, "pasted", later);
    await act(page, "paste-open");
    await waitScreen(page, "open:matched");
    await act(page, "open-review");
    await waitScreen(page, "review");
    await act(page, "adjust");
    await waitScreen(page, "adjust");
    await page.waitForSelector(".entry__adjust [data-review-slot]");
    check(await exerciseAt(0) === clientSwap.to && await exerciseAt(2) === clientSecond && await exerciseAt(1) === trainerSwap,
      "Adjust starts from what Carlos trains now, both of his swaps in it, and the trainer's unsent swap carried onto it");
    const marked = await page.evaluate(() => {
      const owner = (node) => { let at = node.previousElementSibling; while (at && !at.dataset.reviewSlot) at = at.previousElementSibling; return at?.dataset.reviewSlot; };
      return { swapped: [...document.querySelectorAll('.entry__adjust [data-role="swapped"]')].map(owner), notes: [...document.querySelectorAll('.entry__adjust [data-role="client-note"]')].map(owner) };
    });
    check(JSON.stringify(marked.swapped) === JSON.stringify([slotIds.all[1]]) && marked.notes.includes(slotIds.all[1]),
      "Swapped marks only the trainer's change, and the client's note stays on its exercise's slot through the trainer's swap", marked);
    await act(page, "adjust-done");
    await waitScreen(page, "update:message");
    check(await page.locator(".ts-diff__row").count() === 1 && await page.locator('.ts-diff__row[data-change="swapped"]').count() === 1,
      "the update holds the trainer's one change; the client's own swaps are not in it");

    console.log("unsent changes that cannot be carried");
    // Not sent again; Carlos now swaps the very exercise the trainer changed, and sends more sessions.
    check(!(await text(page)).includes(fill(PT["studio.adjust.client_changed"], { name: "Carlos" })), "no warning while the trainer's changes were carried");
    const clash = await updateLink(page, carlos, { weeks: 1, sessions: 3, fromReceived: true, swapAt: 1 });
    await act(page, "open-client-back");
    await act(page, "back");
    await act(page, "link");
    await type(page, "pasted", clash);
    await act(page, "paste-open");
    await waitScreen(page, "open:matched");
    await act(page, "open-review");
    await waitScreen(page, "review");
    const keptBefore = await exerciseAt(1);
    await act(page, "adjust");
    await waitScreen(page, "adjust");
    await page.waitForSelector(".entry__adjust [data-review-slot]");
    const warning = fill(PT["studio.adjust.client_changed"], { name: "Carlos" });
    check(await exerciseAt(1) === keptBefore && (await text(page)).includes(warning),
      "when both changed the same exercise the trainer's copy is kept as it was, and the editor says Carlos changed the program in the app", await text(page));
    await act(page, "adjust-done");
    await waitScreen(page, "update:message");
    check((await text(page)).includes(warning), "and the update says it again before it is sent");
    await context.close();
  }

  console.log("slice 6 at 320 wide with 200% text, in Portuguese");
  {
    const relay = fakeRelay();
    const { context, page } = await openSite({ relay, lang: "pt", width: 320, height: 568, large: true });
    const ids = await seed(page, { clients: [{ name: "Marina Souza", program: "Full body", handoff: true }] });
    const link = await updateLink(page, ids.clients["Marina Souza"], { weeks: 3 });
    await page.evaluate(async (link) => { const { studio } = await window.TauriferStudio; await studio.receiveUpdate(link); }, link);
    await redraw(page);
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    await act(page, "open-client", "Marina Souza");
    await waitScreen(page, "review");
    check(await page.evaluate(() => document.documentElement.classList.contains("ts-large")) && await fits(), "the review never scrolls sideways");
    const overlaps = await page.locator('[data-role="loads"] .ts-loads__row').evaluateAll((rows) => rows.filter((row) => {
      const [was, now] = [row.querySelector('[data-role="load-was"]').getBoundingClientRect(), row.querySelector('[data-role="load-now"]').getBoundingClientRect()];
      return !(was.right <= now.left || now.right <= was.left || was.bottom <= now.top || now.bottom <= was.top);
    }).length);
    check(await page.locator('[data-role="loads"] .ts-loads__row').count() > 4 && overlaps === 0, "each exercise's Week 1 and Now figures never overlap", overlaps);
    check(await page.locator(".ts-att-wrap").evaluate((node) => node.scrollWidth >= node.clientWidth && getComputedStyle(node).overflowX === "auto"),
      "attendance keeps the day names whole and scrolls inside its own block");
    await act(page, "sessions");
    await waitScreen(page, "sessions");
    await act(page, "toggle-session");
    check(await fits(), "all sessions, one opened, never scrolls sideways");
    await act(page, "open-client-back");
    await waitScreen(page, "review");
    await act(page, "adjust");
    await waitScreen(page, "adjust");
    await page.waitForSelector(".entry__adjust [data-review-slot]");
    check(await fits(), "adjust never scrolls sideways");
    await page.locator(".entry__adjust [data-review-slot]").first().click();
    await page.waitForSelector("#reviewSheet.is-open");
    const ledger = page.locator("#reviewSheet .review-sheet__ledger");
    check(await ledger.evaluate((node) => {
      const headers = [...node.querySelectorAll('[role="columnheader"]')];
      const textRight = (element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().right;
      };
      const [series, reps] = headers;
      const row = node.querySelector(".review-sheet__lr").children;
      return textRight(series) <= reps.getBoundingClientRect().left
        && Math.abs(reps.getBoundingClientRect().left - row[1].getBoundingClientRect().left) < 1;
    }), "the Portuguese ledger headers fit and stay aligned with the set controls");
    await page.locator("#reviewSheet [data-review-swap]").first().click();
    await page.waitForFunction(() => document.querySelector('.entry__adjust [data-role="swapped"]'));
    await page.locator("#reviewSheet [data-sheet-close]").click();
    await page.waitForSelector("#reviewSheet", { state: "hidden" });
    check(await page.locator(".review-toast").evaluate((toast) => {
      const message = toast.querySelector(".review-toast__text").getBoundingClientRect();
      const undo = toast.querySelector(".review-toast__undo").getBoundingClientRect();
      const editor = document.querySelector(".entry__adjust").getBoundingClientRect();
      return message.bottom <= undo.top && toast.getBoundingClientRect().bottom <= editor.top;
    }) && await fits(), "Undo has its own row and the toast leaves the editor figures clear");
    await act(page, "adjust-done");
    await waitScreen(page, "update:message");
    check(await fits(), "the update never scrolls sideways");
    await act(page, "update-create");
    await waitScreen(page, "update:ready");
    await act(page, "open-client-back");
    await waitScreen(page, "review:updated");
    check(await fits(), "the client after sending never scrolls sideways");
    await context.close();
  }

  console.log("slice 6 on a device whose data was cleared, and a list that can't be read");
  {
    const relay = fakeRelay();
    const { context, page } = await openSite({ relay });
    const ids = await seed(page, { clients: [{ name: "Marina Souza", program: "Full body", handoff: true }] });
    const link = await updateLink(page, ids.clients["Marina Souza"]);
    const backupText = await page.evaluate(async () => (await (await window.TauriferStudio).studio.exportBackup()).text);
    await page.evaluate(() => new Promise((resolve) => { const request = indexedDB.deleteDatabase("taurifer-studio"); request.onsuccess = resolve; request.onerror = resolve; request.onblocked = resolve; }));
    await page.goto("about:blank");
    await page.goto(link);
    await booted(page);
    await waitScreen(page, "browser");
    await act(page, "browser-continue");
    await waitScreen(page, "open:unknown");
    await act(page, "back", EN["studio.open.later"]);
    await waitScreen(page, "clients-lost");
    let lost = await text(page);
    check(lost.includes(EN["studio.lost.title"]) && lost.includes(EN["studio.backup.import"]) && lost.includes(EN["studio.clients.unassigned"]),
      "Continue keeps the restore-your-backup notice, with the sessions held under it", lost);
    await redraw(page);
    await waitScreen(page, "clients-lost");
    check((await text(page)).includes(EN["studio.lost.title"]), "and after a reload");
    // Importing replaces everything: the confirmation counts the sessions received here since the loss.
    const heldSessions = new Set(logRows(setup.program.definition, { weeks: 1, blockId: "block-current" }).map((row) => row.session)).size;
    await page.setInputFiles("#studioImport", { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(backupText) });
    await page.waitForFunction(() => document.querySelector("#studioDialog").open);
    const confirmText = await dialogText(page);
    check(confirmText.includes(fill(EN["studio.backup.import_device_sessions"], { m: 0, q: 0, s: heldSessions })) && confirmText.includes(EN["dialog.import.replace_all"])
      && confirmText.includes(EN["studio.backup.export_first"]), "the import's confirmation counts the received sessions it would replace", confirmText);
    await act(page, "dialog-cancel");

    await act(page, "lost-empty");
    await waitScreen(page, "clients");
    await page.evaluate(async () => {
      // A stored update whose document is gone: the records no longer agree.
      const { studio } = await window.TauriferStudio;
      const id = Object.keys(studio.workspace.updates)[0];
      const db = await new Promise((resolve, reject) => { const request = indexedDB.open("taurifer-studio"); request.onsuccess = () => resolve(request.result); request.onerror = reject; });
      await new Promise((resolve) => { const tx = db.transaction("updateBodies", "readwrite"); tx.objectStore("updateBodies").delete(id); tx.oncomplete = resolve; tx.onerror = resolve; });
      db.close();
      const added = await studio.addClient({ name: "Bia Ramos" });
      await studio.assignUpdate({ id, clientId: added.id });
    });
    await redraw(page);
    await act(page, "open-client", "Bia Ramos");
    await waitScreen(page, "refused:invalid-stored-data");
    check((await text(page)).includes(EN["studio.stale.invalid"]), "sessions that can't be read show the unreadable list's page, never an older screen");
    await context.close();
  }

  console.log("Programs and the trainer's name");
  {
    const { context, page } = await openSite();
    await seed(page, { trainer: false, programs: [] });
    await page.evaluate(async () => { await (await window.TauriferStudio).studio.addClient({ name: "Ana" }); });
    await redraw(page);
    await page.locator('nav [data-tab="programs"]').click();
    check((await text(page)).includes(EN["studio.programs.empty.title"]) && (await text(page)).includes(EN["studio.programs.new"]), "no programs yet: New program");
    await seed(page, { trainer: true, programs: ["Full body", "Glute focus"], clients: [{ name: "Marina Souza", program: "Full body" }] });
    await redraw(page);
    await page.locator('nav [data-tab="programs"]').click();
    const programs = await text(page);
    check(programs.includes(EN["studio.programs.lede"]) && programs.includes(`${fill(EN["studio.program.meta"], { d: 4, w: 7 })} · ${EN["studio.programs.used.one"]}`)
      && programs.includes(EN["studio.programs.used.none"]) && programs.toLowerCase().includes(EN["studio.first.you_title"].toLowerCase()) && programs.includes("Rafael Lima") && programs.includes("CREF 012345-G/SP"),
    "the library: name, days and weeks, how many clients it was handed to, and Your name on programs", programs);
    await act(page, "trainer");
    await type(page, "trainerName", "Rafael A. Lima");
    await act(page, "trainer-save");
    check((await text(page)).includes("Rafael A. Lima") && await page.evaluate(async () => (await window.TauriferStudio).studio.workspace.meta.trainer.displayName) === "Rafael A. Lima", "the trainer's name is changed on Programs");

    console.log("the program editor");
    const slotsOf = (name) => page.evaluate(async (name) => Object.values((await window.TauriferStudio).studio.workspace.programs)
      .filter((program) => program.name === name && program.clientId === null)
      .map((program) => program.definition.days.reduce((n, day) => n + (day.slots || []).length, 0))[0] ?? null, name);
    const before = await slotsOf("Glute focus");
    await act(page, "open-program", "Glute focus");
    await page.waitForSelector(".entry__adjust [data-review-add]");
    check(await screen(page) === "programs:program" && (await page.locator(".entry__adjust").innerText()).includes("Glute focus")
      && !(await page.locator(".entry__adjust").innerText()).includes(EN["entry.review.source"]), "a program opens in the reused review editor, as the trainer's own");
    /** Pick the first exercise matching `query`, then wait until the editor has saved it: `saved(arg)` in the page. */
    const pickOne = async (query, saved, arg) => {
      await page.locator(".entry__adjust [data-review-add]:visible").first().click();
      await page.waitForSelector("#studioPicker.is-open");
      await page.fill("#studioPickerSearch", query);
      await page.locator("#studioPicker [data-pick]").first().click();
      await page.waitForSelector("#studioPicker", { state: "hidden" });
      return waitForAsyncCondition(page, saved, arg, { timeout: 10000 }).then(() => true, () => false);
    };
    const slotsIn = async ({ name, n }) => Object.values((await window.TauriferStudio).studio.workspace.programs)
      .filter((program) => program.name === name && program.clientId === null)
      .some((program) => program.definition.days.reduce((count, day) => count + (day.slots || []).length, 0) === n);
    const addedSquat = await pickOne("squat", slotsIn, { name: "Glute focus", n: before + 1 });
    check(addedSquat && await slotsOf("Glute focus") === before + 1, "adding an exercise through the picker saves the program on this device");
    check(await page.waitForFunction(() => document.activeElement?.hasAttribute("data-review-add"), null, { timeout: 10000 }).then(() => true, () => false),
      "after the picker closes, focus is back on Add exercise", await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
    check(await page.evaluate((label) => [...document.querySelectorAll("[data-sheet-close]")].length === 2
      && [...document.querySelectorAll("[data-sheet-close]")].every((button) => button.getAttribute("aria-label") === label), EN["dialog.close"]),
    "both sheets' close buttons are named Close");
    await act(page, "back");

    console.log("starting a program from one of yours");
    const programsNow = () => page.evaluate(async () => (await window.TauriferStudio).studio.workspace.programs);
    const held = await programsNow();
    await act(page, "new-program");
    await waitScreen(page, "programs:new-start");
    const start = await text(page);
    check(start.includes(EN["setup.shared.create"]) && start.toLowerCase().includes(EN["studio.new.from_label"].toLowerCase()) && start.includes(EN["studio.new.copy_note"])
      && start.includes("Full body") && start.includes("Glute focus"), "New program: from scratch, or from one of your programs, which doesn't change", start);
    await act(page, "new-from", "Full body");
    await page.waitForSelector(".entry__adjust [data-review-add]");
    const copyName = fill(EN["studio.new.copy_name"], { program: "Full body" });
    const afterCopy = await programsNow();
    const added = Object.values(afterCopy).filter((program) => !held[program.id]);
    const sourceProgram = Object.values(held).find((program) => program.name === "Full body" && program.clientId === null);
    check((await page.locator(".entry__adjust").innerText()).includes(copyName) && added.length === 1 && added[0].name === copyName && added[0].clientId === null
      && JSON.stringify(added[0].definition) === JSON.stringify(sourceProgram.definition)
      && Object.entries(held).every(([id, program]) => JSON.stringify(afterCopy[id]) === JSON.stringify(program)),
    "the copy is a new program named after its source, opened in the editor; the source and every client's copy are untouched", added.map((program) => program.name));
    await act(page, "back");
    check((await text(page)).includes(copyName), "and it is listed with the trainer's programs");
    await act(page, "new-program");
    await act(page, "new-empty");
    await page.waitForSelector(".entry__adjust [data-review-add]");
    check((await page.locator(".entry__adjust").innerText()).includes(EN["untitled_program"]), "From scratch opens an empty program in the editor");
    const addedBench = await pickOne("bench", slotsIn, { name: EN["untitled_program"], n: 1 });
    check(addedBench && await slotsOf(EN["untitled_program"]) === 1, "its first exercise stores it in the library");
    await act(page, "back");
    check((await text(page)).includes(EN["untitled_program"]), "and it is listed with the trainer's programs");
    await page.locator('nav [data-tab="clients"]').click();
    await act(page, "open-client", "Marina Souza");
    await act(page, "client-program");
    await page.waitForSelector(".entry__adjust [data-review-add]");
    check((await text(page)).includes(fill(EN["studio.editor.for"], { name: "Marina Souza" })), "a client's copy opens with whose program it is");
    const editedCopy = await pickOne("curl", async () => Object.values((await window.TauriferStudio).studio.workspace.programs).some((program) => program.clientId !== null && program.directEdits));
    check(editedCopy, "an edit to a client's copy is recorded as a change made only for that client");
    await context.close();
  }

  console.log("Backup: export, import, language and appearance; a stale tab");
  {
    const { context, page } = await openSite();
    await seed(page, { clients: [{ name: "Marina Souza", program: "Full body" }, { name: "Paulo Ferreira" }] });
    const backup = await page.evaluate(async () => (await (await window.TauriferStudio).studio.exportBackup()).text);
    await page.evaluate(async () => { const { studio } = await window.TauriferStudio; await studio.addClient({ name: "Thiago Nunes" }); });
    await redraw(page);
    await page.locator('nav [data-tab="backup"]').click();
    let page1 = await text(page);
    check(await screen(page) === "backup" && page1.includes(EN["studio.backup.warning_title"]) && page1.includes(EN["studio.backup.warning"]) && page1.includes(EN["studio.backup.export_sub"])
      && page1.includes(EN["studio.backup.import_sub"]) && page1.includes(EN["studio.backup.device"]) && page1.includes(EN["settings.language"]) && page1.includes(EN["settings.appearance"]),
    "Backup: the plain warning, export, import that replaces, language, appearance and the lost-device sentence", page1);
    check(page1.includes(fill(EN["studio.backup.last"], { when: "today", n: 3, p: 2 })), "after an export: last backup today, with the counts");

    const second = await context.newPage();
    await second.goto(SITE);
    await booted(second);
    await page.setInputFiles("#studioImport", { name: "notes.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ kind: "taurifer-backup" })) });
    const refusedFile = await page.waitForFunction((message) => document.querySelector("#toast")?.textContent === message, EN["studio.backup.invalid"], { timeout: 10000 }).then(() => true, () => false);
    check(refusedFile && !(await page.evaluate(() => document.querySelector("#studioDialog").open)), "a file that is not a site backup is refused in the site's own words, and nothing is asked");
    await page.setInputFiles("#studioImport", { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(backup) });
    await page.waitForFunction(() => document.querySelector("#studioDialog").open);
    const importing = await dialogText(page);
    check(importing.includes(EN["dialog.import.title"]) && importing.includes(fill(EN["studio.backup.import_body"], { date: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" }).format(new Date()), n: 2, p: 2, m: 3, q: 2 }).split("\n")[0])
      && importing.includes(EN["dialog.import.replace_all"]) && importing.includes(EN["studio.backup.export_first"]) && importing.includes(EN["dialog.import.cancel"]),
    "the import dialog: what the file has, what this device has, Replace all, Export this device first, Cancel", importing);
    const [first] = await Promise.all([page.waitForEvent("download"), act(page, "export", EN["studio.backup.export_first"])]);
    check(first.suggestedFilename().startsWith("taurifer_studio_backup_") && await page.evaluate(() => document.querySelector("#studioDialog").open), "Export this device first downloads it and keeps the dialog");
    await act(page, "import-replace");
    await waitScreen(page, "clients");
    check(!(await text(page)).includes("Thiago Nunes") && (await text(page)).includes("Paulo Ferreira"), "Replace all replaces everything with the backup");
    await second.waitForFunction(() => document.documentElement.dataset.studioScreen === "stale", null, { timeout: 10000 });
    check((await dialogText(second)).includes(EN["studio.stale.title"]) && (await dialogText(second)).includes(EN["studio.stale.body"]) && (await dialogText(second)).includes(EN["studio.stale.reload"]),
      "another open tab is told it is out of date and offers Reload");
    const refused = await second.evaluate(async () => (await (await window.TauriferStudio).studio.addClient({ name: "From the old tab" })).code);
    check(refused === "stale", "and a write from it is refused");
    await act(second, "reload");
    await booted(second);
    check(await screen(second) === "clients" && (await text(second)).includes("Paulo Ferreira"), "Reload reads what is on the device");

    await page.locator('nav [data-tab="backup"]').click();
    await act(page, "language");
    await act(page, "set-language", "Português");
    page1 = await text(page);
    check(page1.includes(PT["studio.backup.warning_title"]) && await page.evaluate(() => document.querySelector("nav").innerText.includes("Alunos") && document.documentElement.lang === "pt-BR"), "the site switches to Portuguese");
    await act(page, "appearance");
    await act(page, "set-appearance", PT["settings.appearance.dark"]);
    check(await page.evaluate(() => document.documentElement.dataset.theme) === "dark", "and to the dark appearance");
    await redraw(page);
    check(await page.evaluate(() => document.documentElement.dataset.theme === "dark" && document.documentElement.lang === "pt-BR"), "both are kept for the next visit");
    await context.close();
  }

  console.log("data lost, and the Safari standing line");
  {
    const { context, page } = await openSite({ platform: "ios" });
    await seed(page, { clients: [{ name: "Marina Souza" }] });
    await redraw(page);
    const list = await text(page);
    check(list.includes(EN["studio.safari.line"]) && list.includes(EN["studio.safari.how"]), "in a Safari tab the standing line explains the risk");
    await act(page, "safari-how");
    check((await text(page)).includes(EN["studio.first.ios_how"]), "How to add it says how");
    await page.evaluate(() => new Promise((resolve) => { const request = indexedDB.deleteDatabase("taurifer-studio"); request.onsuccess = resolve; request.onerror = resolve; request.onblocked = resolve; }));
    await redraw(page);
    const lost = await text(page);
    check(await screen(page) === "clients-lost" && lost.includes(EN["studio.lost.title"]) && lost.includes(EN["studio.lost.body"]) && lost.includes(EN["studio.backup.import"]) && lost.includes(EN["studio.lost.empty"]),
      "a browser that had clients and now has none says so, and offers Import backup before an empty list", lost);
    await act(page, "lost-empty");
    check(await screen(page) === "clients" && (await text(page)).includes(EN["studio.clients.empty.title"]), "Start with an empty list");
    await redraw(page);
    check(await screen(page) === "first-run", "and the explanation does not come back");
    await context.close();
  }

  console.log("a list saved by a newer site");
  {
    const { context, page } = await openSite();
    await seed(page, { clients: [{ name: "Marina Souza" }] });
    // What a newer site leaves behind: the same database, its workspace record at a later schema.
    const newer = () => page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open("taurifer-studio");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("meta", "readwrite");
        const store = transaction.objectStore("meta");
        const read = store.get("workspace");
        read.onsuccess = () => { if (read.result.schema === 1) store.put({ ...read.result, schema: 2 }, "workspace"); };
        transaction.oncomplete = () => { db.close(); resolve(read.result.schema); };
        transaction.onabort = () => reject(transaction.error);
      };
    }));
    await newer();
    await redraw(page);
    const refused = await text(page);
    check(await screen(page) === "refused:newer-schema" && refused.includes(EN["studio.stale.newer"]) && await page.locator('[data-act="reload"]:visible').count() === 1,
      "a list saved by a newer site says so and offers Reload", refused);
    check(await newer() === 2, "and the page left that list exactly as it was");
    check(await page.evaluate(() => getComputedStyle(document.querySelector("body > nav")).display === "none"), "a refusal page shows no dock");
    await context.close();
  }

  console.log("pages that cannot open a list");
  {
    const { context, page } = await openSite();
    await seed(page, { clients: [{ name: "Marina Souza" }] });
    // A stored client that no longer validates: the page cannot read the list and leaves it as it is.
    await page.evaluate(() => new Promise((resolve, reject) => {
      const request = indexedDB.open("taurifer-studio");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("clients", "readwrite");
        const store = transaction.objectStore("clients");
        const all = store.getAll();
        all.onsuccess = () => { const client = all.result[0]; store.put({ ...client, name: "" }, client.id); };
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onabort = () => reject(transaction.error);
      };
    }));
    await redraw(page);
    const unreadable = await text(page);
    check(await screen(page) === "refused:invalid-stored-data" && unreadable.includes(EN["studio.stale.invalid"]) && await page.locator('[data-act="reload"]:visible').count() === 1
      && await page.evaluate(() => getComputedStyle(document.querySelector("body > nav")).display === "none"), "a list that cannot be read says so, offers Reload, and shows no dock", unreadable);
    // A browser that gives the site no storage.
    await context.addInitScript(() => { Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true }); });
    await redraw(page);
    const noStorage = await text(page);
    check(await screen(page) === "refused:storage-unavailable" && noStorage.includes(EN["studio.stale.storage"]) && await page.locator('[data-act="reload"]:visible').count() === 1,
      "a browser whose storage the site cannot use says how to fix it, with Reload", noStorage);
    await context.close();
  }

  console.log("counts of one");
  {
    const { context, page } = await openSite();
    const ids = await seed(page, { programs: ["Full body", "Two lifts"], clients: [
      { name: "Marina Souza", program: "Full body", handoff: true },
      { name: "Carlos Menezes", program: "Full body", handoff: true },
    ] });
    const link = await updateLink(page, ids.clients["Marina Souza"], { sessions: 1 });
    await redraw(page);
    await page.locator('nav [data-tab="programs"]').click();
    const programs = await text(page);
    check(programs.includes(fill(EN["studio.program.meta"].replace("{d} days per week", EN["studio.count.day_per_week.one"]), { w: 7 }))
      && programs.includes(fill(EN["studio.program.meta"], { d: 4, w: 7 })), "a program with one training day reads \"1 day per week\"; four days keep the plural", programs);
    await page.locator('nav [data-tab="clients"]').click();
    await act(page, "link");
    await type(page, "pasted", link);
    await act(page, "paste-open");
    await waitScreen(page, "open:matched");
    const matched = await text(page);
    const day = await page.evaluate(async (id) => (await window.TauriferStudio).studio.workspace.updates[id]?.firstDate,
      await page.evaluate(async () => Object.keys((await window.TauriferStudio).studio.workspace.updates)[0]));
    check(matched.includes(fill(EN["studio.open.summary.one"], { program: "Full body", date: new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" }).format(new Date(day)) })),
      "one session reads \"1 session of Full body\" with its date", matched);
    await act(page, "back");
    await act(page, "open-client", "Marina Souza");
    await act(page, "remove");
    check((await dialogText(page)).includes(fill(EN["studio.remove.body.one"], { name: "Marina", program: "Full body" }).split("\n")[0]),
      "removing a client with one session names it in the singular", await dialogText(page));
    await act(page, "dialog-cancel");
    await act(page, "back");
    await act(page, "open-client", "Carlos Menezes");
    await act(page, "remove");
    const none = await dialogText(page);
    check(none.includes(fill(EN["studio.remove.body.none"], { name: "Carlos", program: "Full body" }).split("\n")[0]) && !/session/i.test(none.split("\n").find((line) => line.startsWith("This deletes")) || "x session"),
      "removing a client with no sessions leaves the sessions clause out", none);
    await act(page, "dialog-cancel");
    await context.close();
  }

  console.log("Move sessions that matched a client; a link in the address of a device with no list");
  {
    const { context, page, relay } = await openSite();
    const ids = await seed(page, { clients: [{ name: "Marina Souza", program: "Full body", handoff: true }, { name: "Carlos Menezes", program: "Full body", handoff: true }] });
    const link = await updateLink(page, ids.clients["Marina Souza"]);
    await redraw(page);
    await act(page, "link");
    await type(page, "pasted", link);
    await act(page, "paste-open");
    await waitScreen(page, "open:matched");
    await act(page, "open-move");
    await waitScreen(page, "open:unknown");
    const offered = await page.evaluate(() => [...document.querySelectorAll('[data-act="pick-assign"]')].map((node) => node.dataset.value));
    check(offered.includes(ids.clients["Carlos Menezes"]) && !offered.includes(ids.clients["Marina Souza"]),
      "Move opens the assign step, without the client the sessions are with", offered);
    await act(page, "pick-assign", "Carlos Menezes");
    await act(page, "assign-save");
    await waitScreen(page, "review"); // a client with sessions opens on the review (slice 6)
    const owners = () => page.evaluate(async ({ carlos, marina }) => {
      const updates = Object.values((await window.TauriferStudio).studio.workspace.updates);
      return { carlos: updates.filter((update) => update.clientId === carlos).length, marina: updates.filter((update) => update.clientId === marina).length };
    }, { carlos: ids.clients["Carlos Menezes"], marina: ids.clients["Marina Souza"] });
    check(JSON.stringify(await owners()) === JSON.stringify({ carlos: 1, marina: 0 }), "assigning moves the sessions to Carlos; Marina no longer has them", await owners());
    await redraw(page);
    check(JSON.stringify(await owners()) === JSON.stringify({ carlos: 1, marina: 0 }), "and the move is stored on the device", await owners());

    // The same link opened on a device that has no list yet: slice 6's landing for a browser with no list (owner,
    // 2026-11-29) says so and stores nothing; Continue in this browser opens it.
    const fresh = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
    await fresh.route(`${RELAY_ORIGIN}/**`, (route) => relay.handler(route));
    await fresh.addInitScript(() => { window.__studioLocalRelay = true; window.__studioNoServiceWorker = true; });
    const record = { console: [], errors: [], requests: [] };
    watched.push(record);
    const elsewhere = await fresh.newPage();
    elsewhere.on("console", (message) => record.console.push(`${message.type()}: ${message.text()}`));
    elsewhere.on("pageerror", (error) => record.errors.push(String(error)));
    await elsewhere.goto(link);
    await booted(elsewhere);
    check(await screen(elsewhere) === "browser" && await elsewhere.evaluate(() => location.hash === "")
      && await elsewhere.locator('[data-role="link"]').innerText() === link, "on a device with no list the link is not dropped: the landing keeps it on screen, out of the address", await screen(elsewhere));
    await act(elsewhere, "browser-continue");
    await waitScreen(elsewhere, "open:unknown");
    check(true, "Continue in this browser opens it");
    await fresh.close();
    await context.close();
  }

  console.log("the replace dialog in Portuguese");
  {
    const { context, page } = await openSite({ lang: "pt" });
    await seed(page, { clients: [{ name: "Júlia Andrade", program: "Upper/Lower" }] });
    const swapped = await editCopy(page, "Júlia Andrade", { swap: true });
    check(swapped.ok, "the swap is saved", swapped);
    await redraw(page);
    await act(page, "open-client", "Júlia Andrade");
    await act(page, "choose");
    await act(page, "pick-program", "Full body");
    await act(page, "choose-continue");
    const replacing = await dialogText(page);
    check(replacing.includes(PT["studio.replace.confirm.other"]) && replacing.includes(`${PT["program.split_day.upper_a"]} · `) && replacing.includes(`${PT["program.split_day.lower_a"]} · `)
      && !replacing.includes("Upper A") && !replacing.includes("Lower A"), "in Portuguese the dialog names the days as the rest of the site does", replacing);
    await context.close();
  }

  console.log("laptop and phone layouts");
  {
    const { context, page } = await openSite({ width: 1280, height: 800 });
    await seed(page, { clients: [{ name: "Marina Souza", program: "Full body", handoff: true }] });
    await redraw(page);
    const layout = () => page.evaluate(() => ({
      wide: document.documentElement.classList.contains("ts-wide"),
      rail: getComputedStyle(document.querySelector(".ts-rail")).display !== "none",
      list: getComputedStyle(document.querySelector(".ts-list")).display !== "none",
      main: getComputedStyle(document.querySelector(".ts-main")).display !== "none",
      nav: getComputedStyle(document.querySelector("body > nav")).display !== "none",
    }));
    check(JSON.stringify(await layout()) === JSON.stringify({ wide: true, rail: true, list: true, main: true, nav: false }) && (await text(page)).includes(EN["studio.clients.pick"]),
      "from 1024 wide: the rail, the list and the main pane, with nothing selected yet");
    await act(page, "open-client", "Marina Souza");
    check(await page.evaluate(() => document.querySelector(".ts-row.is-on")?.innerText.includes("Marina")) && (await layout()).list, "a client opens in the main pane beside the list");
    await page.setViewportSize({ width: 1023, height: 800 });
    await page.waitForFunction(() => !document.documentElement.classList.contains("ts-wide"), null, { timeout: 10000 });
    check(JSON.stringify(await layout()) === JSON.stringify({ wide: false, rail: false, list: false, main: true, nav: false }), "below 1024 the phone layout: the client is a pushed page");
    await act(page, "back");
    check(JSON.stringify(await layout()) === JSON.stringify({ wide: false, rail: false, list: true, main: false, nav: true }), "and the list has the dock");
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForFunction(() => document.documentElement.classList.contains("ts-wide"), null, { timeout: 10000 });
    check((await layout()).rail, "at exactly 1024 the laptop layout");
    await context.close();
  }

  console.log("the service worker");
  {
    const { context, page } = await openSite({ sw: true });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await booted(page);
    const cached = await page.evaluate(async () => {
      const names = await caches.keys();
      const cache = await caches.open(names[0]);
      return { names, urls: (await cache.keys()).map((request) => new URL(request.url).pathname.slice(1)).sort(), controlled: !!navigator.serviceWorker.controller,
        scope: (await navigator.serviceWorker.getRegistration()).scope };
    });
    const expected = [...Assets.root.filter((name) => name !== "sw.js"), ...Assets.own, ...Assets.shared, ...(Assets.lazy || [])].sort();
    check(JSON.stringify(cached.names) === JSON.stringify([`taurifer-studio-v${Assets.REVISION}`]) && cached.controlled && cached.scope === SITE,
      "the site's own worker controls the site with its own cache", cached);
    check(JSON.stringify(cached.urls) === JSON.stringify(expected), "it precaches exactly the inventory", { extra: cached.urls.filter((url) => !expected.includes(url)), missing: expected.filter((url) => !cached.urls.includes(url)) });
    await context.setOffline(true);
    await page.reload();
    const offline = await booted(page);
    check(offline.ok && await screen(page) === "first-run", "offline, the site opens from the installed revision");
    await context.setOffline(false);
    await context.close();
  }

  console.log("privacy");
  const allConsole = watched.flatMap((record) => record.console).filter((line) => !/Failed to load resource: the server responded with a status of (?:503|404)/.test(line));
  const allErrors = watched.flatMap((record) => record.errors);
  check(allConsole.length === 0 && allErrors.length === 0, "the site wrote nothing to the console and no script failed", [...allConsole, ...allErrors]);
  const origins = [...new Set(watched.flatMap((record) => record.requests).map((url) => new URL(url).origin))].filter((origin) => origin !== ORIGIN && origin !== RELAY_ORIGIN);
  check(origins.length === 0, "the site talked to its own origin and the relay only", origins);
  check(watched.flatMap((record) => record.requests).every((url) => !url.includes("#") && !/[?&](?:r|key|id)=/.test(url)), "no request URL carries a link, a key or a record id");
} finally {
  await browser.close();
  preview.cleanup();
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const failure of failures) console.log(`  ✗ ${failure}`); process.exit(1); }
