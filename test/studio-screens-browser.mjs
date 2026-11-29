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
const EN = { ...Strings.SHARED_EN, ...Strings.EN };
const PT = { ...Strings.SHARED_PT, ...Strings.PT };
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
async function openSite({ width = 390, height = 844, lang = "en", platform = null, sw = false, relay = fakeRelay() } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: lang === "pt" ? "pt-BR" : "en-US" });
  // `relay.gate` holds every request until it is released, for the states shown while a request is in flight.
  await context.route(`${RELAY_ORIGIN}/**`, async (route) => { if (relay.gate) await relay.gate.promise; return relay.handler(route); });
  await context.addInitScript(({ platform, sw }) => {
    window.__studioLocalRelay = true;
    if (!sw) window.__studioNoServiceWorker = true;
    if (platform) window.__studioPlatform = platform;
  }, { platform, sw });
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
async function updateLink(page, clientId, { programId = null, weeks = 1, sessions = null } = {}) {
  // `sessions`: only the first that many sessions of the log.
  const all = logRows(setup.program.definition, { weeks, blockId: "block-current" });
  const kept = sessions === null ? null : new Set([...new Set(all.map((row) => row.session))].slice(0, sessions));
  const log = kept ? all.filter((row) => kept.has(row.session)) : all;
  return page.evaluate(async ({ log, clientId, programId }) => {
    const { studio, setupOptions } = await window.TauriferStudio;
    const Docs = window.RepForgeTrainerDocuments;
    const copy = studio.workspace.programs[programId || studio.workspace.clients[clientId].currentProgramId];
    const template = studio.workspace.programs[copy.sourceProgramId] || copy;
    const slots = copy.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
    const templateSlots = template.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
    const rows = log.map((row) => ({ ...row, exerciseId: slots[templateSlots.indexOf(row.exerciseId.split("#")[0])] }));
    const encoded = Docs.encodeTrainingUpdate({ program: { name: copy.name, definition: copy.definition, customExercises: copy.customExercises },
      programMeta: { blockId: "block-current" }, log: rows }, setupOptions);
    const sent = await Docs.send(encoded, { serviceOrigin: "https://relay.taurifer.com", linkBase: "https://studio.taurifer.com/" });
    return sent.link.replace("https://studio.taurifer.com/", location.origin + "/");
  }, { log, clientId, programId });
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
    await waitScreen(page, "client");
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
    await act(page, "new-program");
    await page.waitForSelector(".entry__adjust [data-review-add]");
    check((await page.locator(".entry__adjust").innerText()).includes(EN["untitled_program"]), "New program opens an empty program in the editor");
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
    await waitScreen(page, "client");
    const owners = () => page.evaluate(async ({ carlos, marina }) => {
      const updates = Object.values((await window.TauriferStudio).studio.workspace.updates);
      return { carlos: updates.filter((update) => update.clientId === carlos).length, marina: updates.filter((update) => update.clientId === marina).length };
    }, { carlos: ids.clients["Carlos Menezes"], marina: ids.clients["Marina Souza"] });
    check(JSON.stringify(await owners()) === JSON.stringify({ carlos: 1, marina: 0 }), "assigning moves the sessions to Carlos; Marina no longer has them", await owners());
    await redraw(page);
    check(JSON.stringify(await owners()) === JSON.stringify({ carlos: 1, marina: 0 }), "and the move is stored on the device", await owners());

    // The same link opened on a device that has no list yet: it waits in the address until there is one.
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
    check(await screen(elsewhere) === "first-run" && await elsewhere.evaluate(() => location.hash.startsWith("#r=")),
      "on a first run the link is not dropped: it stays in the address", await screen(elsewhere));
    await act(elsewhere, "start");
    await waitScreen(elsewhere, "open:unknown");
    check(await elsewhere.evaluate(() => location.hash === ""), "once the device has a list the link opens, and the key leaves the address");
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
