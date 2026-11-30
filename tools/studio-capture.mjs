#!/usr/bin/env node
/**
 * Catalog frames of the trainer site (Plan 086 slices 5 and 6), in the matrix of the approved design
 * (docs/design/trainer-site/README.md): phones at 390 and 320 wide, normal and 200% text, EN and PT, light and dark;
 * laptops at 1280 x 800 (EN and PT, light and dark) and 1024 x 768. Each frame is the built site (dist-studio/,
 * served on its own origin) driven to one state against a fake relay; nothing is drawn by hand. The sheets use the
 * design's own layout (docs/design/trainer-site/contact-sheets.py), so a state's sheet sits beside its approved one.
 *
 *   node tools/studio-capture.mjs [--out dir] [--only id,id] [--text normal|text200] [--quick]
 *
 * --quick draws one frame per width (EN, light, normal text). Frames and sheets go to --out (default
 * .ci-results/studio-frames); nothing is committed.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildStudioDist } from "../scripts/build-studio-dist.mjs";
import { fourDaySevenWeekDocument } from "../services/trainer-relay/test/program-fixture.mjs";
import { logRows } from "../services/trainer-relay/test/log-fixture.mjs";
import { launchChromium } from "../test/browser.mjs";
import { SAFE_AREA } from "../test/fixtures/catalog-state.mjs";
import { RELAY_ORIGIN, fakeRelay } from "../test/fixtures/relay-handoff.mjs";
import { maybeStartLocalPreview } from "./local-preview.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : null; };
const out = path.resolve(arg("--out") || path.join(root, ".ci-results/studio-frames"));
const only = arg("--only")?.split(",");
const quick = process.argv.includes("--quick");
const onlyText = arg("--text");
mkdirSync(out, { recursive: true });

const artifact = buildStudioDist({ outDir: path.join(out, "dist-studio") });
const preview = await maybeStartLocalPreview([{ lane: "entry" }], { cwd: artifact.outDir, prepareApp: false, env: { ...process.env, REPFORGE_URL: "" } });
const SITE = preview.env.REPFORGE_URL;
const { document: setup } = fourDaySevenWeekDocument();
const programInput = (name) => ({ name, definition: setup.program.definition, customExercises: setup.program.customExercises || [], settings: setup.settings, language: setup.language });
const DAY = 864e5;

/** The design's demo: Rafael Lima and six clients in every status a line can have. */
async function seed(page, { clients = true, programs = true, backup = false, handedOnly = false, noteFirstSlot = false } = {}) {
  await page.evaluate(async ({ programs, clients, backup, handedOnly, noteFirstSlot, log }) => {
    const { studio, setupOptions } = await window.TauriferStudio;
    await studio.setTrainer({ displayName: "Rafael Lima", registration: "CREF 012345-G/SP" });
    if (!programs) return;
    const ids = {};
    for (const program of programs) ids[program.name] = (await studio.saveProgram(program)).id;
    if (!clients) return;
    const add = async (name, program, handoff) => {
      const client = await studio.addClient({ name });
      if (program) await studio.assignProgram({ clientId: client.id, programId: ids[program] });
      if (handoff) await studio.sendHandoff({ clientId: client.id });
      return client.id;
    };
    const marina = await add("Marina Souza", "Full body", true);
    await add("Carlos Menezes", "Full body", true);
    const julia = await add("Júlia Andrade", "Upper/Lower", true);
    await add("Paulo Ferreira", "Full body", true);
    const renata = await add("Renata Lopes", "Glute focus", true);
    await add("Thiago Nunes", null, false);
    if (backup) await studio.exportBackup();
    if (handedOnly) return;
    const Docs = window.RepForgeTrainerDocuments;
    for (const id of [marina, julia, renata]) {
      const copy = studio.workspace.programs[studio.workspace.clients[id].currentProgramId];
      const template = studio.workspace.programs[copy.sourceProgramId];
      const slots = copy.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
      const templateSlots = template.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
      const rows = log.map((row) => {
        const exerciseId = slots[templateSlots.indexOf(row.exerciseId.split("#")[0])];
        const exNote = noteFirstSlot && id === marina && exerciseId === slots[0] ? "Pegada fechada" : row.exNote;
        return { ...row, session: row.session + id.slice(0, 4), exerciseId, exNote };
      });
      const encoded = Docs.encodeTrainingUpdate({ program: { name: copy.name, definition: copy.definition, customExercises: copy.customExercises },
        programMeta: { blockId: "b" }, log: rows }, setupOptions);
      const sent = await Docs.send(encoded, { serviceOrigin: "https://relay.taurifer.com", linkBase: "https://studio.taurifer.com/" });
      await studio.receiveUpdate(sent.link.replace("https://studio.taurifer.com/", location.origin + "/"));
    }
  }, { programs: programs ? ["Full body", "Upper/Lower", "Glute focus"].map(programInput) : null, clients, backup, handedOnly, noteFirstSlot,
    log: logRows(setup.program.definition, { weeks: 3, blockId: "b" }) });
}

const click = async (page, action, label = null) => {
  const locator = page.locator(`[data-act="${action}"]:visible`);
  await (label ? locator.filter({ hasText: label }) : locator).first().click();
  await page.waitForTimeout(80);
};
const screen = (page, name) => page.waitForFunction((name) => document.documentElement.dataset.studioScreen === name, name, { timeout: 20000 });
const reload = async (page) => { await page.reload(); await page.waitForFunction(() => window.__studioBooted !== undefined); };
const marina = (page) => click(page, "open-client", "Marina Souza");

/** A sessions link as a client's app sends it (the app's own encoder, through the fake relay), opening on this site.
 *  `client` sends that client's copy; `program` one of the trainer's programs nobody was given; neither, the demo
 *  program itself without storing anything (for a browser with no list). */
async function sessionsLink(page, { client = null, program = null, weeks = 3 } = {}) {
  return page.evaluate(async ({ client, program, log, fallback }) => {
    const { studio, setupOptions } = await window.TauriferStudio;
    const Docs = window.RepForgeTrainerDocuments;
    const ws = studio.workspace;
    const byName = client && Object.values(ws.clients).find((entry) => entry.name === client);
    const copy = byName ? ws.programs[byName.currentProgramId]
      : program ? Object.values(ws.programs).find((entry) => entry.name === program && entry.clientId === null) : fallback;
    const template = (copy.sourceProgramId && ws.programs[copy.sourceProgramId]) || fallback;
    const slots = copy.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
    const templateSlots = template.definition.days.filter((day) => day.kind === "training").flatMap((day) => day.slots.map((slot) => slot.id));
    const rows = log.map((row) => ({ ...row, exerciseId: slots[templateSlots.indexOf(row.exerciseId.split("#")[0])] }));
    const encoded = Docs.encodeTrainingUpdate({ program: { name: copy.name, definition: copy.definition, customExercises: copy.customExercises },
      programMeta: { blockId: "b" }, log: rows }, setupOptions);
    const sent = await Docs.send(encoded, { serviceOrigin: "https://relay.taurifer.com", linkBase: "https://studio.taurifer.com/" });
    return sent.link.replace("https://studio.taurifer.com/", location.origin + "/");
  }, { client, program, log: logRows(setup.program.definition, { weeks, blockId: "b" }), fallback: programInput("Full body") });
}
const paste = async (page, link) => { await click(page, "link"); await page.fill('[data-draft="pasted"]', link); await click(page, "paste-open"); };
/** Open Marina's adjust editor and, when requested, the exercise with her seeded note. */
async function adjust(page, { sheet = false, swap = false } = {}) {
  await seed(page, { noteFirstSlot: sheet || swap }); await reload(page); await marina(page); await screen(page, "review");
  await click(page, "adjust"); await screen(page, "adjust");
  const slots = page.locator(".entry__adjust [data-review-slot]");
  await slots.first().waitFor();
  if (!sheet && !swap) return;
  await slots.first().click();
  await page.waitForSelector('#reviewSheet.is-open [data-role="client-note"]');
  if (!swap) return;
  await page.locator("#reviewSheet [data-review-swap]").first().click();
  await page.waitForFunction(() => document.querySelector('.entry__adjust [data-role="swapped"]'));
  await page.locator("#reviewSheet [data-sheet-close]").click();
  await page.waitForSelector("#reviewSheet", { state: "hidden" });
}
async function updateMessage(page, lang) {
  await adjust(page, { swap: true });
  await click(page, "adjust-done"); await screen(page, "update:message");
  await page.fill('[data-draft="updateMessage"]', lang === "pt" ? "Trocamos o desenvolvimento na máquina até o ombro melhorar. Me conta como fica com halteres."
    : "We swap the machine press until your shoulder settles. Tell me how the dumbbells feel.");
  await page.locator('[data-draft="updateMessage"]').blur();
}
async function startHandoff(page, relay, { mode = "up" } = {}) {
  await seed(page, { handedOnly: true });
  await page.evaluate(async () => { const { studio } = await window.TauriferStudio; await studio.addClient({ name: "Bruna Costa" }); });
  await reload(page);
  relay.mode = mode;
}

/** Each state: what to seed and how to get there, with the platform it needs. */
const STATES = [
  { id: "first-run", title: "First run", go: async () => {} },
  { id: "first-run-ios", title: "First run on iPhone and iPad", platform: "ios", go: async () => {} },
  { id: "clients", title: "Clients", go: async (page) => { await seed(page); await reload(page); } },
  { id: "clients-search", title: "Clients, searching", go: async (page) => { await seed(page, { backup: true }); await reload(page); await page.fill('[data-role="search"]', "an"); } },
  { id: "clients-search-none", title: "Clients, no results", go: async (page) => { await seed(page, { backup: true }); await reload(page); await page.fill('[data-role="search"]', "zz"); } },
  { id: "clients-safari", title: "Clients in a Safari tab", platform: "ios", go: async (page) => { await seed(page, { backup: true }); await reload(page); } },
  { id: "clients-backup-old", title: "Clients, old backup", go: async (page) => {
    await seed(page, { backup: true });
    await page.evaluate(async () => { const { studio } = await window.TauriferStudio; await studio.addClient({ name: "Bruna Costa" }); });
    await page.addInitScript((day) => { window.__studioNow = () => Date.now() + 8 * day; }, DAY);
    await reload(page);
  } },
  { id: "clients-lost", title: "Clients, data lost", go: async (page) => {
    await seed(page);
    await page.evaluate(() => new Promise((resolve) => { const request = indexedDB.deleteDatabase("taurifer-studio"); request.onsuccess = resolve; request.onerror = resolve; request.onblocked = resolve; }));
    await reload(page);
  } },
  { id: "tab-stale", title: "Any screen, tab out of date", go: async (page) => {
    await seed(page, { backup: true });
    await reload(page);
    await page.evaluate(() => new BroadcastChannel("taurifer-studio").postMessage("changed"));
    await screen(page, "stale");
  } },
  { id: "clients-empty", title: "Clients, empty", go: async (page) => { await seed(page, { programs: false }); await reload(page); } },
  { id: "client-add", title: "Add client", go: async (page) => {
    await seed(page, { clients: false }); await reload(page); await click(page, "add"); await page.fill('[data-draft="clientName"]', "Marina Souza"); await page.locator('[data-draft="clientName"]').blur();
  } },
  { id: "program-build", title: "Build a program (reused review editor, empty)", go: async (page) => {
    await seed(page, { clients: false }); await reload(page); await click(page, "add"); await click(page, "new-program"); await click(page, "new-empty"); await page.waitForSelector(".entry__adjust [data-review-add]");
  } },
  { id: "starting-loads", title: "Starting loads", go: async (page) => {
    await seed(page, { clients: false }); await reload(page); await click(page, "add"); await page.fill('[data-draft="clientName"]', "Marina Souza"); await click(page, "add-continue"); await screen(page, "loads");
    const fields = page.locator("[data-load]"); await fields.nth(0).fill("90"); await fields.nth(1).fill("40");
    await page.fill('[data-draft="message"]', "Start light in week 1. Tell me how the hack squat feels after the second session.");
  } },
  { id: "handoff-preparing", title: "Handoff, creating", go: async (page, relay) => {
    await startHandoff(page, relay, { mode: "hold" }); await click(page, "open-client", "Bruna Costa"); await click(page, "choose"); await click(page, "choose-continue"); await click(page, "create-link"); await screen(page, "handoff:preparing");
  } },
  { id: "handoff", title: "Handoff", go: async (page, relay) => {
    await startHandoff(page, relay); await click(page, "open-client", "Bruna Costa"); await click(page, "choose"); await click(page, "choose-continue"); await click(page, "create-link"); await screen(page, "handoff:ready");
  } },
  { id: "handoff-unavailable-file", title: "Handoff, relay unavailable, too large", go: async (page, relay) => {
    await startHandoff(page, relay, { mode: "down" }); await click(page, "open-client", "Bruna Costa"); await click(page, "choose"); await click(page, "choose-continue"); await click(page, "create-link"); await screen(page, "handoff:file");
  } },
  { id: "client-handed", title: "Client, program handed over", go: async (page) => { await seed(page, { handedOnly: true }); await reload(page); await marina(page); } },
  { id: "client-handed-backup", title: "Client, backup prompt", go: async (page, relay) => {
    await startHandoff(page, relay); await click(page, "add"); await page.fill('[data-draft="clientName"]', "Bruna Costa"); await click(page, "add-continue"); await click(page, "create-link"); await screen(page, "handoff:ready"); await click(page, "open-client-back"); await screen(page, "client");
  } },
  { id: "client-replace", title: "Client, replacing the program", go: async (page) => {
    await seed(page, { handedOnly: true });
    await page.evaluate(async () => {
      const { studio } = await window.TauriferStudio;
      const client = Object.values(studio.workspace.clients).find((entry) => entry.name === "Marina Souza");
      const copy = structuredClone(studio.workspace.programs[client.currentProgramId]);
      const ids = new Set(copy.definition.days.flatMap((day) => (day.slots || []).map((slot) => slot.exerciseId)));
      copy.definition.days.find((day) => day.kind === "training").slots[0].exerciseId = window.RepForgeExerciseCatalog.snapshot().exercises.find((entry) => !ids.has(entry.id) && window.RepForgeExercises.library.some((item) => item.id === entry.id)).id;
      await studio.saveProgram(copy);
    });
    await reload(page); await marina(page); await click(page, "choose"); await click(page, "pick-program", "Upper/Lower"); await click(page, "choose-continue");
  } },
  { id: "client-rename", title: "Client, renaming", go: async (page) => { await seed(page, { handedOnly: true }); await reload(page); await marina(page); await click(page, "rename"); } },
  { id: "client-remove", title: "Client, removing", go: async (page) => { await seed(page); await reload(page); await marina(page); await click(page, "remove"); } },
  { id: "programs", title: "Your programs", go: async (page) => { await seed(page, { handedOnly: true }); await reload(page); await page.locator('nav [data-tab="programs"], .ts-rail [data-tab="programs"]').locator("visible=true").first().click(); } },
  { id: "programs-empty", title: "Your programs, empty", go: async (page) => { await seed(page, { programs: false }); await reload(page); await page.locator('[data-tab="programs"]').locator("visible=true").first().click(); } },
  { id: "program-open", title: "A program, opened (reused review editor)", go: async (page) => {
    await seed(page, { handedOnly: true }); await reload(page); await page.locator('[data-tab="programs"]').locator("visible=true").first().click(); await click(page, "open-program", "Full body"); await page.waitForSelector(".entry__adjust [data-review-add]");
  } },
  { id: "backup", title: "Backup", go: async (page) => { await seed(page, { handedOnly: true }); await reload(page); await page.locator('[data-tab="backup"]').locator("visible=true").first().click(); } },
  { id: "backup-done", title: "Backup, after an export", go: async (page) => { await seed(page, { handedOnly: true, backup: true }); await reload(page); await page.locator('[data-tab="backup"]').locator("visible=true").first().click(); } },
  { id: "backup-import", title: "Backup, importing", go: async (page) => {
    await seed(page, { handedOnly: true });
    const text = await page.evaluate(async () => (await (await window.TauriferStudio).studio.exportBackup()).text);
    await page.evaluate(async () => { const { studio } = await window.TauriferStudio; await studio.addClient({ name: "Bruna Costa" }); });
    await reload(page); await page.locator('[data-tab="backup"]').locator("visible=true").first().click();
    await page.setInputFiles("#studioImport", { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await page.waitForFunction(() => document.querySelector("#studioDialog").open);
  } },
  { id: "link-open", title: "Open a link", go: async (page) => { await seed(page, { handedOnly: true }); await reload(page); await click(page, "link"); } },
  { id: "link-camera-refused", title: "Open a link, camera refused", go: async (page) => {
    await seed(page, { handedOnly: true }); await reload(page); await click(page, "link");
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" })); });
    await click(page, "scan"); await screen(page, "link:refused");
  } },
  { id: "link-paste-invalid", title: "Open a link, not a link", go: async (page, relay, lang) => {
    await seed(page, { handedOnly: true }); await reload(page); await click(page, "link");
    await page.fill('[data-draft="pasted"]', lang === "pt" ? "oi Rafael, segue minha semana" : "hi Rafael, here is my week"); await click(page, "paste-open");
  } },
  // ---- Slice 6 ---------------------------------------------------------------------------------------------------
  { id: "open-in-browser", slice: 6, title: "Sessions link, in a browser with no list", go: async (page) => {
    const link = await sessionsLink(page);
    // A new document runs the boot path even when the link only adds a fragment.
    await page.goto("about:blank");
    await page.goto(link);
    await page.waitForFunction(() => window.__studioBooted !== undefined);
    await screen(page, "browser");
  } },
  { id: "open-opening", slice: 6, title: "Sessions link, opening", go: async (page, relay) => {
    await seed(page, { handedOnly: true }); const link = await sessionsLink(page, { client: "Marina Souza" }); await reload(page); relay.mode = "hold"; await paste(page, link); await screen(page, "open:opening");
  } },
  { id: "open-matched", slice: 6, title: "Sessions link, known client", go: async (page) => {
    await seed(page, { handedOnly: true, backup: true }); const link = await sessionsLink(page, { client: "Marina Souza" }); await reload(page); await paste(page, link); await screen(page, "open:matched");
  } },
  { id: "open-already", slice: 6, title: "Sessions link, already saved", go: async (page) => {
    await seed(page, { handedOnly: true, backup: true }); const link = await sessionsLink(page, { client: "Marina Souza" });
    await page.evaluate(async (link) => { const { studio } = await window.TauriferStudio; await studio.receiveUpdate(link); }, link);
    await reload(page); await paste(page, link); await screen(page, "open:already");
  } },
  { id: "open-unknown", slice: 6, title: "Sessions link, unknown client", go: async (page) => {
    await seed(page, { handedOnly: true, backup: true }); const link = await sessionsLink(page, { program: "Glute focus" }); await reload(page); await paste(page, link); await screen(page, "open:unknown");
    await click(page, "pick-assign", "Júlia Andrade");
  } },
  { id: "review", slice: 6, title: "Client review", go: async (page) => { await seed(page, { backup: true }); await reload(page); await marina(page); await screen(page, "review"); } },
  { id: "review-loads", slice: 6, title: "Client review, scrolled", scroll: "#tsLoads", go: async (page) => { await seed(page, { backup: true }); await reload(page); await marina(page); await screen(page, "review"); } },
  { id: "sessions", slice: 6, title: "All sessions", go: async (page) => {
    await seed(page, { backup: true }); await reload(page); await marina(page); await screen(page, "review"); await click(page, "sessions"); await screen(page, "sessions");
    await page.locator('[data-act="toggle-session"]').nth(2).click();
  } },
  { id: "adjust", slice: 6, title: "Adjust", go: async (page) => { await adjust(page); } },
  { id: "adjust-exercise", slice: 6, title: "Adjust, the exercise", go: async (page) => { await adjust(page, { sheet: true }); } },
  { id: "adjust-changed", slice: 6, title: "Adjust, after a change", go: async (page) => { await adjust(page, { swap: true }); } },
  { id: "update-message", slice: 6, title: "Update, message", go: async (page, relay, lang) => { await updateMessage(page, lang); } },
  { id: "update-send", slice: 6, title: "Update, QR and link", go: async (page, relay, lang) => { await updateMessage(page, lang); await click(page, "update-create"); await screen(page, "update:ready"); } },
  { id: "update-unavailable", slice: 6, title: "Update, relay unavailable", go: async (page, relay, lang) => {
    await updateMessage(page, lang); relay.mode = "down"; await click(page, "update-create"); await screen(page, "update:unavailable");
  } },
  { id: "client-updated", slice: 6, title: "Client, after sending", go: async (page, relay, lang) => {
    await updateMessage(page, lang); await click(page, "update-create"); await screen(page, "update:ready"); await click(page, "open-client-back"); await screen(page, "review:updated");
  } },
  { id: "open-expired", title: "Sessions link, expired", go: async (page) => {
    await seed(page, { handedOnly: true }); await reload(page); await click(page, "link");
    await page.fill('[data-draft="pasted"]', `${new URL(page.url()).origin}/#r=${"A".repeat(22)}.${"A".repeat(43)}`); await click(page, "paste-open"); await screen(page, "open:expired");
  } },
];

const variants = [];
for (const width of [390, 320]) for (const text of ["normal", "text200"]) for (const lang of ["en", "pt"]) for (const theme of ["light", "dark"]) variants.push({ width, height: width === 390 ? 844 : 568, text, lang, theme });
for (const lang of ["en", "pt"]) for (const theme of ["light", "dark"]) variants.push({ width: 1280, height: 800, text: "normal", lang, theme });
variants.push({ width: 1024, height: 768, text: "normal", lang: "en", theme: "light" }, { width: 1024, height: 768, text: "normal", lang: "pt", theme: "dark" });
const chosen = (quick ? variants.filter((v) => v.lang === "en" && v.theme === "light" && v.text === "normal") : variants)
  .filter((v) => !onlyText || v.text === onlyText);
const jobs = STATES.filter((state) => !only || only.includes(state.id)).flatMap((state) => chosen.map((variant) => ({ state, ...variant })));

const browser = await launchChromium();
const cells = [];
const failed = [];
async function run(job) {
  const relay = fakeRelay();
  const context = await browser.newContext({ viewport: { width: job.width, height: job.height }, locale: job.lang === "pt" ? "pt-BR" : "en-US", colorScheme: job.theme });
  try {
    await context.route(`${RELAY_ORIGIN}/**`, async (route) => { if (relay.mode === "hold") return; return relay.handler(route); });
    await context.addInitScript(({ platform, large, lang, theme }) => {
      window.__studioLocalRelay = true;
      window.__studioNoServiceWorker = true;
      if (platform) window.__studioPlatform = platform;
      // As the screen catalog does (tools/ui-screens/session.mjs): <html> may not exist yet when this runs.
      if (large) {
        const apply = () => { if (document.documentElement) document.documentElement.style.fontSize = "200%"; };
        apply();
        document.addEventListener("DOMContentLoaded", apply, { once: true });
      }
      try { localStorage.setItem("taurifer_studio_prefs_v1", JSON.stringify({ lang, theme })); } catch { /* the default stands */ }
    }, { platform: job.state.platform || null, large: job.text === "text200", lang: job.lang, theme: job.theme });
    const page = await context.newPage();
    if (job.width <= 390) {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { ...SAFE_AREA, left: 0, right: 0 } });
    }
    await page.goto(SITE);
    await page.waitForFunction(() => window.__studioBooted !== undefined);
    await job.state.go(page, relay, job.lang);
    await page.waitForTimeout(250);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate((selector) => {
      document.activeElement?.blur?.();
      window.scrollTo(0, 0);
      if (selector) document.querySelector(selector)?.scrollIntoView({ block: "start" });
    }, job.state.scroll || null);
    const file = path.join(out, `${job.state.id}__${job.width}-${job.theme}-${job.lang}-${job.text}.png`);
    await page.screenshot({ path: file });
    cells.push({ state: job.state.id, title: job.state.title, slice: job.state.slice || 5, width: job.width, theme: job.theme, lang: job.lang, text: job.text, file });
  } catch (error) {
    failed.push(`${job.state.id} ${job.width} ${job.lang} ${job.theme} ${job.text}: ${String(error.message).split("\n").slice(0, 3).join(" ")}`);
  } finally {
    await context.close();
  }
}
try {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) await run(queue.shift()); }));
} finally {
  await browser.close();
  preview.cleanup();
}
// The sheets are laid out from every frame in --out, so a partial run refreshes its frames and rebuilds whole sheets.
const titles = new Map(STATES.map((state) => [state.id, state.title]));
const all = readdirSync(out).filter((name) => name.endsWith(".png") && name.includes("__")).map((name) => {
  const [state, rest] = name.slice(0, -4).split("__"), [width, theme, lang, text] = rest.split("-");
  return titles.has(state) && (!only || only.includes(state)) ? { state, title: titles.get(state), slice: STATES.find((entry) => entry.id === state).slice || 5, width: Number(width), theme, lang, text, file: path.join(out, name) } : null;
}).filter(Boolean);
writeFileSync(path.join(out, "cells.json"), JSON.stringify(all, null, 1));
if (!quick && cells.length) execFileSync("python3", [path.join(root, "docs/design/trainer-site/contact-sheets.py"), path.join(out, "cells.json"), path.join(out, "sheets")], { stdio: "inherit" });
console.log(`${cells.length} frames in ${out}${failed.length ? `; ${failed.length} failed:\n  ${failed.join("\n  ")}` : ""}`);
if (failed.length) process.exitCode = 1;
