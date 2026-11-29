#!/usr/bin/env node
/**
 * Browser behaviour for shared setup links (ADR 0007, Plan 067 format).
 *
 * A setup link is `index.html#setup=v4.…`: a compressed canonical document
 * `{kind, version: 2, program: {name, definition, customExercises?},
 * settings: <eight allowlisted keys>, language}`. This suite holds the
 * guarantees that outlive the payload format:
 *
 *   outbound      the share sheet is task-only; Web Share and Copy carry the
 *                 title and URL only; the link carries the program, the eight
 *                 settings and the language, never logs or history; a blank
 *                 name travels as the localized untitled name
 *   consent       nothing is written before the explicit activation action;
 *                 Start only stages the common editable preview
 *   eligibility   only a first-run device without archived history may start a
 *                 shared program; a concurrent change rejects without a partial write
 *   handoff       a valid fragment stages the exact bytes in the
 *                 `repforge_setup_v1` cookie (path, 7 days, SameSite=Lax), is
 *                 removed from the address, reconstructs the gate from the
 *                 cookie alone in standalone mode, and is cleared on activation
 *   refusal       legacy v1/v2/v3 links, malformed, oversized and
 *                 undecodable sources fail closed without a write and clear a
 *                 staged cookie
 *   language      a Portuguese link switches the gate before acceptance and
 *                 persists only on activation
 *
 * Exports keep the helpers other browser suites use to open a shared gate.
 *
 * Run: node test/shared-setup-flow.mjs [--only=<case substring>]
 */
import { pathToFileURL } from "url";
import { gzipSync } from "zlib";
import { readFileSync } from "fs";
import { launchChromium, waitForAppBoot } from "./browser.mjs";
import { seedProgramMeta } from "./fixtures/seed-program.mjs";
import { STATE_KEY as KEY } from "./lib/storage-names.mjs";
import { seedDurableState } from "./lib/seed-state.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
export const APP_INDEX = new URL("index.html", BASE).href;
const ONLY = process.argv
  .filter((arg) => arg.startsWith("--only="))
  .map((arg) => arg.slice("--only=".length))
  .filter(Boolean);
const SETUP_DRAFT = "repforge_program_setup_draft_v1";
const HANDOFF_COOKIE = "repforge_setup_v1";
const MAX_ENCODED_CHARS = 3072;
const KIND = "taurifer-shared-setup";
const DOCUMENT_VERSION = 2;
const ENCODING_VERSION = 5;
const SETTING_KEYS = ["jumpPct", "minJump", "rirHigh", "hardRir", "restSec", "unit", "lang", "rirMode"];
const DEFAULT_SHARED_SETTINGS = Object.freeze({
  jumpPct: 2.5, minJump: 2.5, rirHigh: 2, hardRir: 4, restSec: 120, unit: "kg", lang: "en", rirMode: "numeric",
});
const PT_SHARED_SETTINGS = Object.freeze({
  jumpPct: 3.5, minJump: 1.25, rirHigh: 3, hardRir: 5, restSec: 165, unit: "kg", lang: "pt", rirMode: "effort",
});
const REQUIRED_API = [
  "KIND", "VERSION", "ENCODING_VERSION", "MAX_ENCODED_CHARS", "validate", "encode", "decode",
  "readSetupFragment", "removeSetupFragment", "handoffCookiePath", "readHandoffCookie",
  "writeHandoffCookie", "clearHandoffCookie", "isSafeHandoffEnvelope",
];

export const SHARED_DOM = Object.freeze({
  standard: "#firstRunStandardProgram",
  shared: "#firstRunSharedProgram",
  start: "#firstRunSharedStart",
  error: "#firstRunSharedError",
  shareRow: "#shareProgramSetup",
  shareShare: "#shareSetupShare",
  shareCopy: "#shareSetupCopy",
});

export const SHARED_COPY = Object.freeze({
  en: {
    // A setup link is a program to look at first (owner, 2026-11-28).
    lede: "See the program and settings in this link. No history comes with it. Nothing changes until you tap Use this program.",
    ledeInstalled: "See the program and settings in this link. No history comes with it. Nothing changes until you tap Use this program.",
    title: "See the program",
    view: "See the program",
    createFromScratch: "Create a program from scratch",
    capOne: (name) => `${name} · 1 day per week`,
    capMany: (name, n) => `${name} · ${n} days per week`,
    invalid: "This shared program link is invalid or incomplete.",
    unsupported: "This shared program was created by a newer version of Taurifer.",
    browserUnsupported: "This browser cannot open shared program links.",
    tooLarge: "This program is too large to share as a setup link.",
    existing: "This setup link can only be started during initial setup.",
    commitFailed: "The program could not be started. Try again.",
    shareUnsupported: "This browser cannot create setup links.",
    saved: "Program saved.",
    shareTitle: "Share program setup",
    // The sheet leads with what the link carries (refine 2026-11, P2): the Program row's own line.
    shareBody: "Program, settings and app language · no workout history",
  },
  pt: {
    lede: "Veja o treino e as configurações deste link. Ele não inclui histórico. Nada muda até você tocar em Usar este treino.",
    ledeInstalled: "Veja o treino e as configurações deste link. Ele não inclui histórico. Nada muda até você tocar em Usar este treino.",
    title: "Ver o treino",
    view: "Ver o treino",
    createFromScratch: "Criar um treino do zero",
    capOne: (name) => `${name} · 1 dia por semana`,
    capMany: (name, n) => `${name} · ${n} dias por semana`,
    invalid: "Este link de treino compartilhado é inválido ou está incompleto.",
    unsupported: "Este treino compartilhado foi criado por uma versão mais recente do Taurifer.",
    browserUnsupported: "Este navegador não pode abrir links de treinos compartilhados.",
    existing: "Este link só pode ser iniciado durante a configuração inicial.",
    commitFailed: "Não foi possível iniciar o treino. Tente novamente.",
    shareUnsupported: "Este navegador não pode criar links de configuração.",
    saved: "Treino salvo.",
  },
});

const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const results = { passed: 0, failed: 0 };

export function assert(cond, name, detail) {
  if (cond) {
    results.passed++;
    console.log(`  ✓ ${name}`);
  } else {
    results.failed++;
    console.log(`  ✗ ${name}`);
    if (detail != null) console.log(`    ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }
}

/** A gzip+base64url envelope with an arbitrary version prefix, built outside the app's codec. */
export function wireFragment(value, version = 1) {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(JSON.stringify(value), "utf8");
  const b64 = gzipSync(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `v${version}.${b64}`;
}

const setupUrl = (fragment, testCase) =>
  `${APP_INDEX}?shared-test=${encodeURIComponent(testCase)}#setup=${fragment}`;

export function sharedGateSnapshot() {
  const hidden = (node) =>
    !node || node.hidden === true || node.classList.contains("hidden") || !!node.closest(".hidden,[hidden]");
  const shown = (node) => {
    if (hidden(node)) return false;
    const st = getComputedStyle(node);
    return st.display !== "none" && st.visibility !== "hidden";
  };
  const start = document.querySelector("#firstRunSharedStart");
  const error = document.querySelector("#firstRunSharedError");
  const standard = document.querySelector("#firstRunStandardProgram");
  const shared = document.querySelector("#firstRunSharedProgram");
  const create = document.querySelector("#firstRunCreate");
  const imp = document.querySelector("#firstRunImport");
  const focusable = (node) => {
    if (!node || hidden(node)) return false;
    const st = getComputedStyle(node);
    if (st.display === "none" || st.visibility === "hidden") return false;
    if (node.disabled || node.getAttribute("aria-hidden") === "true") return false;
    if (node.tabIndex < 0 && !node.matches("button,a[href],input,select,textarea")) return false;
    return true;
  };
  return {
    gate: shown(document.querySelector("#firstRun")),
    hero: !!document.querySelector(".firstrun-hero"),
    install: shown(document.querySelector("#firstRunInstall")),
    continueShown: shown(document.querySelector("#firstRunContinue")),
    lede: document.querySelector("#firstRunSharedBody")?.textContent?.trim() || document.querySelector("#firstRunLede")?.textContent || null,
    standardPresent: !!standard,
    standardHidden: hidden(standard),
    sharedPresent: !!shared,
    sharedHidden: hidden(shared),
    createVisible: shown(create),
    importVisible: shown(imp),
    createFocusable: focusable(create),
    importFocusable: focusable(imp),
    startVisible: shown(start),
    startFocusable: focusable(start),
    startDisabled: !!start?.disabled,
    startBusy: start?.getAttribute("aria-busy") === "true",
    startName: (start?.innerText || "").replace(/\s+/g, " ").trim(),
    startTitle: start?.querySelector(".firstrun-row__title")?.textContent || null,
    startCap: document.querySelector("#firstRunSharedName")?.textContent?.trim() || null,
    headline: document.querySelector("#firstRunHeadline")?.textContent?.trim() || null,
    sharedCardVisible: shown(document.querySelector("#firstRunSharedCard")),
    sharedName: document.querySelector("#firstRunSharedName")?.textContent?.trim() || null,
    sharedBody: document.querySelector("#firstRunSharedBody")?.textContent?.trim() || null,
    viewText: start?.textContent?.replace(/\s+/g, " ").trim() || null,
    createScratchVisible: shown(document.querySelector("#firstRunSharedCreate")),
    createScratchFocusable: focusable(document.querySelector("#firstRunSharedCreate")),
    createScratchText: document.querySelector("#firstRunSharedCreate")?.textContent?.trim() || null,
    marketingSectionsVisible: [...document.querySelectorAll("#firstRun [data-landing-section]:not([data-landing-section=hero])")].some(shown),
    errorVisible: shown(error),
    errorText: (error?.textContent || "").trim(),
    errorRole: error?.getAttribute("role") || null,
    langAttr: document.documentElement.lang || null,
    i18n: window.RepForgeI18n?.getLang?.() || null,
    logActive: document.querySelector("#log")?.classList.contains("active") || false,
    onboarding: document.querySelector("#onboarding")?.classList.contains("active") || false,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  };
}

export function readSharedHook() {
  const hook = window.__repforgeSharedSetup;
  if (!hook) return { present: false };
  const field = (name) => {
    const value = hook[name];
    return typeof value === "function" ? value.call(hook) : value;
  };
  return {
    present: true,
    status: field("status"),
    source: field("source"),
    error: field("error"),
    summary: field("summary"),
    hasBuild: typeof hook.build === "function",
    hasCommit: typeof hook.commit === "function",
  };
}

export function readDurableState() {
  let parsed = null;
  try {
    parsed = JSON.parse(localStorage.getItem("repforge_v1") || "null");
  } catch {
    parsed = null;
  }
  const cookie = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("repforge_setup_v1="));
  return {
    state: parsed,
    setupDraft: localStorage.getItem("repforge_program_setup_draft_v1"),
    cookie: cookie ? decodeURIComponent(cookie.slice("repforge_setup_v1=".length)) : null,
    hash: location.hash,
    search: location.search,
    pathname: location.pathname,
  };
}

function standaloneInit() {
  return `
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q.includes("display-mode: standalone")
      ? { matches: true, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
      : mm(q));
  `;
}

const INSTALL_EVENT = `
  window.__promptCalls = 0;
  window.__choice = "accepted";
  window.__fireInstall = () => {
    const evt = new Event("beforeinstallprompt");
    evt.prompt = () => { window.__promptCalls++; };
    evt.userChoice = new Promise((res) => setTimeout(() => res({ outcome: window.__choice }), 10));
    window.dispatchEvent(evt);
  };
`;

export async function openAppPage(browser, {
  ua = ANDROID_UA,
  locale = "en-US",
  standalone = false,
  width = 390,
  height = 844,
  origin = null,
  hash = "",
  search = "",
  noCompression = false,
  webShare = false,
  clipboard = false,
  waitForBoot = true,
  recipeWorkerProbe = false,
  disableWorker = false,
} = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    userAgent: ua,
    locale,
    hasTouch: true,
    serviceWorkers: "block",
    ...(clipboard ? { permissions: ["clipboard-read", "clipboard-write"] } : {}),
  });
  if (origin) {
    await context.route(`${origin}/**`, async (route) => {
      const reqUrl = new URL(route.request().url());
      const rel = reqUrl.pathname.replace(/^\//, "");
      const localUrl = new URL(rel + reqUrl.search, BASE);
      const res = await fetch(localUrl);
      const headers = Object.fromEntries(res.headers.entries());
      delete headers["content-encoding"];
      delete headers["content-length"];
      await route.fulfill({ status: res.status, headers, body: Buffer.from(await res.arrayBuffer()) });
    });
    await context.route("https://relay.taurifer.com/**", (route) => route.fulfill({
      status: 503, headers: { "access-control-allow-origin": "*" }, body: "",
    }));
    await context.route("https://e.taurifer.com/**", (route) => route.abort());
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  if (recipeWorkerProbe) await page.addInitScript(installRecipeWorkerProbe, { holdReplies: true });
  if (disableWorker) await page.addInitScript(() => { delete window.Worker; });
  if (standalone) await page.addInitScript(standaloneInit());
  if (noCompression) {
    await page.addInitScript(() => {
      try { delete window.CompressionStream; } catch {}
      try { delete window.DecompressionStream; } catch {}
    });
  }
  if (webShare) {
    await page.addInitScript(() => {
      window.__repforgeShareCalls = [];
      const share = async (data) => {
        const payload = {};
        if (data && typeof data === "object") {
          for (const key of Object.keys(data)) payload[key] = data[key];
        }
        window.__repforgeShareCalls.push(payload);
      };
      Object.defineProperty(navigator, "share", { configurable: true, value: share });
    });
  }
  await page.addInitScript(INSTALL_EVENT);
  const url = `${origin ? `${origin}/index.html` : APP_INDEX}${search}${hash}`;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  if (waitForBoot) {
    await waitForAppBoot(page, { timeout: 15000, base: BASE });
    const booted = await page.evaluate(() => window.__repforgeBooted === true);
    if (!booted) throw new Error("openAppPage returned before the app boot contract was satisfied");
  }
  return { context, page, errors };
}

function installRecipeWorkerProbe({ holdReplies = true } = {}) {
  const NativeWorker = window.Worker;
  const probe = { requests: [], held: [], workers: [], holdReplies };
  probe.release = (index) => {
    const held = probe.held.splice(index, 1)[0];
    if (!held) return false;
    held.worker.onmessage?.call(held.worker, { data: held.data, target: held.worker });
    return true;
  };
  window.__repforgeRecipeWorkerProbe = probe;
  if (typeof NativeWorker !== "function") return;
  window.Worker = class RecipeProbeWorker extends NativeWorker {
    constructor(url, options) {
      super(url, options);
      const worker = this;
      const record = { terminations: 0, handler: null };
      probe.workers.push(record);
      worker.__recipeWorkerRecord = record;
      Object.defineProperty(this, "onmessage", {
        configurable: true,
        get() { return record.handler; },
        set(handler) { record.handler = handler; },
      });
      Object.defineProperty(this, "onerror", {
        configurable: true,
        get() { return record.errorHandler; },
        set(handler) { record.errorHandler = handler; },
      });
      this.addEventListener("message", (event) => {
        const message = event.data || {};
        if (message.id !== undefined) {
          if (probe.holdReplies) {
            probe.held.push({ id: message.id, worker, data: message });
            return;
          }
        }
        record.handler?.call(worker, event);
      });
      this.addEventListener("error", (event) => record.errorHandler?.call(worker, event));
    }
    postMessage(message, ...rest) {
      if (message?.type === "generate") {
        const item = { id: message.id, identity: null };
        item.identityReady = Promise.resolve(window.RepForgeProgramCompiler.generationIdentity(
          message.request, window.RepForgeExerciseCatalog.snapshot()))
          .then((value) => { item.identity = value; });
        probe.requests.push(item);
      }
      return super.postMessage(message, ...rest);
    }
    terminate() {
      this.__recipeWorkerRecord.terminations++;
      return super.terminate();
    }
  };
}

/**
 * A current setup document, built in the page from the app's own catalog. One
 * training day uses the seed fixture's Build definition with its other training
 * days turned into rest days; two to six days use a real generated program,
 * which the codec carries as its canonical generator request.
 */
export async function buildSetupDocument(page, {
  name = "Coach program",
  settings = DEFAULT_SHARED_SETTINGS,
  trainingDays = 1,
} = {}) {
  const shared = Object.fromEntries(SETTING_KEYS.map((key) => [key, settings[key] ?? DEFAULT_SHARED_SETTINGS[key]]));
  const seedDefinition = trainingDays === 1 ? seedProgramMeta().programDefinition : null;
  return page.evaluate(({ name, settings, trainingDays, seedDefinition }) => {
    const api = window.RepForgeSharedSetup;
    let definition;
    if (seedDefinition) {
      let kept = 0;
      definition = {
        ...seedDefinition,
        days: seedDefinition.days.map((day, index) => {
          if (day.kind !== "training" || kept++ === 0) return day;
          return { ...day, kind: "rest", name: `Rest ${index + 1}`, slots: [] };
        }),
      };
    } else {
      const catalog = window.RepForgeExerciseCatalog.snapshot();
      const request = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
        desiredResult: "muscle_growth", structuredExperience: "6_to_24m",
        daysPerWeek: Math.min(6, Math.max(2, trainingDays)), sessionMinutes: 60,
        environment: { kind: "commercial_gym" },
      }, catalog).value;
      definition = window.RepForgeProgramCompiler.generateProgram(request, catalog).value;
    }
    return { kind: api.KIND, version: api.VERSION, program: { name, definition }, settings, language: settings.lang };
  }, { name, settings: shared, trainingDays, seedDefinition });
}

/** Encode a current setup document with the app's codec and its production options. */
export async function encodeSetupDocument(page, document) {
  return page.evaluate(async (document) => {
    const api = window.RepForgeSharedSetup;
    const compiler = window.RepForgeProgramCompiler;
    if (!api || typeof api.encode !== "function") return { ok: false, code: "missing-module", missing: true };
    const result = await api.encode(document, {
      catalogSnapshot: window.RepForgeExerciseCatalog.snapshot(),
      validateProgramDefinition: compiler.validateProgramDefinition,
      generateProgram: compiler.generateProgram,
      generatorVersion: compiler.GENERATOR_VERSION,
    });
    return result && typeof result === "object" ? result : { ok: false, code: "invalid-result" };
  }, document);
}

/** Decode a link fragment with the app's codec and its production options. */
async function decodeSetup(page, encoded) {
  return page.evaluate(async (encoded) => {
    const api = window.RepForgeSharedSetup;
    const compiler = window.RepForgeProgramCompiler;
    return api.decode(encoded, {
      catalogSnapshot: window.RepForgeExerciseCatalog.snapshot(),
      validateProgramDefinition: compiler.validateProgramDefinition,
      generateProgram: compiler.generateProgram,
      generatorVersion: compiler.GENERATOR_VERSION,
    });
  }, encoded);
}

/**
 * Encode a setup link for browser suites that only need a shared gate. A
 * current document (`program.definition`) is encoded as it is. A retired
 * flat-program fixture is translated: its name, eight settings, language and
 * training-day count become a current document; its exercise rows do not.
 */
export async function encodeSharedPayload(page, payload) {
  if (payload?.program?.definition) return encodeSetupDocument(page, payload);
  const exercises = Array.isArray(payload?.program?.exercises) ? payload.program.exercises : [];
  const document = await buildSetupDocument(page, {
    name: payload?.program?.meta?.name ?? payload?.program?.name ?? "Coach program",
    settings: { ...DEFAULT_SHARED_SETTINGS, ...(payload?.settings || {}) },
    trainingDays: Math.max(1, new Set(exercises.map((exercise) => exercise.day)).size),
  });
  return encodeSetupDocument(page, document);
}

async function waitForShareSetupLink(page) {
  await page.waitForFunction(() => {
    const sheet = document.querySelector("#shareSetupSheet");
    if (sheet?.dataset?.relay === "creating") return false;
    const copy = document.querySelector("#shareSetupCopy");
    const status = document.querySelector("#shareSetupStatus");
    return (copy && !copy.disabled) ||
      (status && !status.classList.contains("hidden") && !status.classList.contains("share-setup__status--busy") &&
        !/preparing|preparando/i.test(status.textContent || ""));
  }, null, { timeout: 15000 });
}

async function readShareSetupLink(page) {
  return page.evaluate(() => {
    const link = document.querySelector("#shareSetupLink");
    return ((link && ("value" in link ? link.value : link.textContent)) || "").trim();
  });
}

export async function waitForFirstRun(page, timeout = 15000) {
  await page.waitForSelector("#firstRun:not(.hidden)", { timeout });
  const expectsSetup = await page.evaluate(() => {
    const status = window.__repforgeSharedSetup?.status;
    const value = typeof status === "function" ? status() : status;
    return new URLSearchParams(location.hash.slice(1)).has("setup") ||
      value === "loading" || value === "ready" || value === "invalid" || value === "unsupported";
  });
  if (expectsSetup) await page.waitForFunction(() => {
    const status = window.__repforgeSharedSetup?.status;
    const value = typeof status === "function" ? status() : status;
    return ["ready", "invalid", "unsupported", "existing"].includes(value);
  }, null, { timeout });
}

async function clickSharedStart(page, { activate = true } = {}) {
  const start = page.locator("#firstRunSharedStart");
  if (!(await start.count()) || !(await start.isVisible().catch(() => false))) {
    assert(false, "Start this program is visible before the action", "missing #firstRunSharedStart");
    return false;
  }
  await start.click({ timeout: 5000 });
  await page.waitForSelector("#entryActivate", { timeout: 10000 });
  if (activate) {
    await page.click("#entryActivate");
    await page.waitForFunction(() => !document.querySelector("#onboarding")?.classList.contains("active"), null, { timeout: 10000 });
    await page.evaluate(() => window.__repforgeStorage?.flush?.());
  }
  return true;
}

/** Wipe every store that affects boot, then boot again onto a fresh device. */
async function freshDevice(page) {
  await page.evaluate(
    async ({ k, setup }) => {
      localStorage.removeItem(k);
      localStorage.removeItem(setup);
      localStorage.removeItem("repforge_draft_v1");
      localStorage.removeItem("repforge_ui_v1");
      await new Promise((res) => {
        const req = indexedDB.deleteDatabase("repforge");
        req.onsuccess = req.onerror = req.onblocked = () => res();
      });
    },
    { k: KEY, setup: SETUP_DRAFT }
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { timeout: 15000, base: BASE });
}

/** Activate a real generated program through the production finalize path. */
async function activateGeneratedProgram(page, { name = "Coach program", daysPerWeek = 3 } = {}) {
  const ok = await page.evaluate(async ({ name, daysPerWeek }) => {
    const catalog = window.RepForgeExerciseCatalog.snapshot();
    const request = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
      desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek, sessionMinutes: 60,
      environment: { kind: "commercial_gym" },
    }, catalog).value;
    const definition = window.RepForgeProgramCompiler.generateProgram(request, catalog).value;
    const result = await window.__repforgeFinalizeProgramSetup({
      programDefinition: definition, name, answers: {}, destination: "log", origin: "first-run",
      draftConfirmed: true, telemetryRoute: "recommend", entrySource: { route: "recommend", fingerprint: window.RepForgeProgramCompiler.generationIdentity(request, catalog) },
    });
    await window.__repforgeStorage.flush();
    return !!(result?.localOk || result?.idbOk);
  }, { name, daysPerWeek });
  if (!ok) throw new Error("the generated program did not activate");
}

/** Rewrite part of the durable state on both replicas, then boot onto it. */
async function editDurableState(page, edit) {
  const state = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), KEY);
  edit(state);
  await seedDurableState(page, state);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { timeout: 15000, base: BASE });
}

async function openShareSheet(page) {
  await page.click('nav button[data-view="program"]');
  await page.waitForSelector("#program.view.active");
  await page.click(SHARED_DOM.shareRow);
  await page.waitForSelector("#shareSetupSheet:not(.hidden)", { timeout: 10000 });
  await waitForShareSetupLink(page);
}

async function readBothReplicas(page) {
  return page.evaluate(async ({ key }) => {
    let local = null;
    try {
      local = JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      local = null;
    }
    const db = await new Promise((res) => {
      const r = indexedDB.open("repforge", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    });
    let idb = null;
    if (db) {
      idb = await new Promise((res) => {
        const tx = db.transaction("kv", "readonly");
        const g = tx.objectStore("kv").get(key);
        g.onsuccess = () => res(g.result || null);
        g.onerror = () => res(null);
      });
      db.close();
    }
    return { local, idb };
  }, { key: KEY });
}

/** Write a newer durable head to BOTH replicas: the change another tab persists after this tab staged its proposal. */
async function commitConcurrentHead(page, spec) {
  return page.evaluate(
    async ({ key, spec }) => {
      const newer = JSON.parse(localStorage.getItem(key) || "{}");
      newer.programHistory = Array.isArray(newer.programHistory) ? newer.programHistory : [];
      if (Array.isArray(spec.addHistory)) newer.programHistory = newer.programHistory.concat(spec.addHistory);
      newer._storageRevision = (Number.isInteger(newer._storageRevision) ? newer._storageRevision : 0) + 1;
      if (newer.programMeta && spec.onboarded !== undefined) newer.programMeta.onboarded = spec.onboarded;
      localStorage.setItem(key, JSON.stringify(newer));
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open("repforge", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      await new Promise((res, rej) => {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(newer, key);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      db.close();
      return newer;
    },
    { key: KEY, spec }
  );
}

function canonicalJson(value) {
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === "object") {
      return Object.keys(node).sort().reduce((acc, key) => {
        acc[key] = walk(node[key]);
        return acc;
      }, {});
    }
    return node;
  };
  return JSON.stringify(walk(value));
}

/** The handoff cookie as the browser stores it, with its attributes. */
async function handoffCookie(context) {
  return (await context.cookies()).find((cookie) => cookie.name === HANDOFF_COOKIE) || null;
}

async function runCase(name, fn) {
  if (ONLY.length && !ONLY.some((needle) => name.toLowerCase().includes(needle.toLowerCase()))) return;
  console.log(`\n${name}`);
  try {
    await fn();
  } catch (err) {
    assert(false, `${name} (uncaught)`, String(err && err.stack || err));
  }
}

/** A flat-program payload in the retired v1/v2/v3 shape. */
const LEGACY_PAYLOAD = Object.freeze({
  kind: KIND,
  version: 1,
  program: {
    meta: { name: "Legacy coach program", daysPerWeek: 1 },
    exercises: [{ day: "Day 1", order: 1, libraryId: "pr_mc", sets: 3, min: 8, max: 12 }],
    customExercises: [],
  },
  settings: { ...PT_SHARED_SETTINGS },
});

/** Durable evidence that a refused link wrote nothing a shared program would. */
function noSharedWrite(before, after, name) {
  const hits = [];
  if (canonicalJson(after.state) !== canonicalJson(before.state)) hits.push("durable state changed");
  if (after.state?.programMeta?.name === name) hits.push("shared name");
  if (after.state?.programMeta?.programDefinition) hits.push("program definition");
  if (after.setupDraft !== null) hits.push("setup draft");
  return hits;
}

export async function runSharedSetupFlow(browser) {
  console.log("Shared setup flow");
  console.log(`Target: ${APP_INDEX}\n`);

  await runCase("Module API is present", async () => {
    const { context, page } = await openAppPage(browser);
    const api = await page.evaluate((required) => {
      const mod = window.RepForgeSharedSetup;
      if (!mod) return { present: false, keys: [] };
      return {
        present: true,
        missing: required.filter((name) => mod[name] == null),
        kind: mod.KIND,
        version: mod.VERSION,
        encoding: mod.ENCODING_VERSION,
        maxEncoded: mod.MAX_ENCODED_CHARS,
      };
    }, REQUIRED_API);
    assert(api.present, "window.RepForgeSharedSetup is loaded", api);
    assert(api.kind === KIND && api.version === DOCUMENT_VERSION && api.encoding === ENCODING_VERSION,
      "the codec carries taurifer-shared-setup document version 2 in v4 envelopes", api);
    assert(api.maxEncoded === MAX_ENCODED_CHARS, "MAX_ENCODED_CHARS is 3072", api.maxEncoded);
    assert(api.missing?.length === 0, "every public codec member exists", api.missing);
    await context.close();
  });

  await runCase("Outbound link carries the program, eight settings and language; the share is title and URL only", async () => {
    const { context, page } = await openAppPage(browser, { webShare: true, clipboard: true });
    await freshDevice(page);
    await activateGeneratedProgram(page, { name: "Coach program" });
    const sent = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).programMeta.programDefinition, KEY);
    await openShareSheet(page);
    const sheet = await page.evaluate(() => {
      const body = document.querySelector("#shareSetupBody");
      const share = document.querySelector("#shareSetupShare");
      const hidden = (node) =>
        !node || node.hidden === true || node.classList.contains("hidden") || !!node.closest(".hidden,[hidden]");
      const link = document.querySelector("#shareSetupLink"), linkStyle = link ? getComputedStyle(link) : null;
      const lineHeight = linkStyle ? parseFloat(linkStyle.lineHeight) : 0;
      return { body: (body?.textContent || "").trim(), bodyVisible: !hidden(body), shareHidden: hidden(share), shareDisabled: !!share?.disabled,
        scopeFirst: !!body && !!link && (body.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        // One line, cut with an ellipsis, no taller than a single 44px target (focusable elements keep that height).
        linkOneLine: !!link && link.getClientRects().length === 1 && link.getBoundingClientRect().height <= Math.max(44, lineHeight) + 0.5
          && linkStyle.whiteSpace === "nowrap" && linkStyle.textOverflow === "ellipsis" && link.textContent.startsWith("http"),
        linkSelectable: linkStyle?.userSelect === "text" || linkStyle?.webkitUserSelect === "text",
        primary: share?.classList.contains("btn--cta") || getComputedStyle(share).backgroundColor !== getComputedStyle(document.querySelector("#shareSetupCopy")).backgroundColor };
    });
    const link = await readShareSetupLink(page);
    const url = link ? new URL(link) : null;
    const fragment = url?.hash.startsWith("#setup=") ? url.hash.slice("#setup=".length) : "";
    assert(sheet.bodyVisible && sheet.body === SHARED_COPY.en.shareBody, "share sheet leads with what the link carries, task-only", sheet.body);
    assert(sheet.scopeFirst && sheet.linkOneLine && sheet.linkSelectable,
      "the encoded link is a quiet one-line, selectable detail below what it carries", JSON.stringify(sheet));
    assert(!sheet.shareHidden && sheet.primary, "Share is the one primary action, Copy link beside it", JSON.stringify(sheet));
    assert(url?.pathname.endsWith("/index.html") && url.search === "" && fragment.startsWith("v4.") && fragment.length <= MAX_ENCODED_CHARS,
      "the link is index.html#setup=v4.… within the 3072-character limit", { link, length: fragment.length });
    const decoded = await decodeSetup(page, fragment);
    const value = decoded.value || {};
    assert(decoded.ok === true, "the app's own link decodes", decoded.code);
    assert(canonicalJson(Object.keys(value).sort()) === canonicalJson(["kind", "language", "program", "settings", "version"]),
      "the document holds only kind, version, program, settings and language: no logs or history", Object.keys(value));
    assert(canonicalJson(Object.keys(value.settings || {}).sort()) === canonicalJson([...SETTING_KEYS].sort()) &&
      value.settings?.lang === "en" && value.language === "en",
    "exactly the eight allowlisted settings travel, with the sender's language", value.settings);
    assert(value.program?.name === "Coach program" && canonicalJson(value.program?.definition) === canonicalJson(sent),
      "the link carries the sender's program name and identical definition", value.program?.name);
    assert(!sheet.shareHidden && !sheet.shareDisabled, "Share link is available when Web Share exists", sheet);
    await page.click(SHARED_DOM.shareShare);
    await page.waitForFunction(() => (window.__repforgeShareCalls || []).length > 0, null, { timeout: 5000 });
    const shared = await page.evaluate(() => window.__repforgeShareCalls || []);
    const payload = shared[0] || {};
    assert(shared.length === 1, "navigator.share is invoked once", shared);
    assert(payload.title === SHARED_COPY.en.shareTitle && payload.url === link, "Web Share carries the sheet title and the link", payload);
    assert(Object.keys(payload).sort().join(",") === "title,url", "Web Share payload is title and URL only", payload);
    await page.evaluate(() => {
      window.__copiedSetupLink = null;
      navigator.clipboard.writeText = async (text) => { window.__copiedSetupLink = text; };
    });
    await page.click(SHARED_DOM.shareCopy);
    await page.waitForFunction(() => window.__copiedSetupLink != null, null, { timeout: 5000 });
    assert(await page.evaluate(() => window.__copiedSetupLink) === link, "Copy copies only the URL");
    await context.close();
  });

  await runCase("Setup share links keep local and taurifer.com origins and otherwise fall back to taurifer.com", async () => {
    for (const [origin, expectedOrigin, viaRelayFallback] of [
      ["https://preview.taurifer.pages.dev", "https://taurifer.com", false],
      ["https://staging.taurifer.com", "https://staging.taurifer.com", false],
      ["https://taurifer.com", "https://taurifer.com", true],
      ["http://app.localhost:8000", "http://app.localhost:8000", false],
    ]) {
      const { context, page, errors } = await openAppPage(browser, { origin });
      await activateGeneratedProgram(page, { name: "Origin check" });
      await page.click('nav button[data-view="program"]');
      await page.waitForSelector("#program.view.active");
      await page.click(SHARED_DOM.shareRow);
      await page.waitForSelector("#shareSetupSheet:not(.hidden)", { timeout: 10000 });
      if (viaRelayFallback) {
        await page.waitForFunction(() => {
          const sheet = document.querySelector("#shareSetupSheet");
          const create = document.querySelector("#shareSetupCreate");
          return sheet?.dataset?.relay === "start" && !!create && !create.classList.contains("hidden") && !create.disabled;
        }, null, { timeout: 10000 });
        await page.click("#shareSetupCreate");
        await page.waitForFunction(() => {
          const sheet = document.querySelector("#shareSetupSheet");
          const warn = document.querySelector("#shareSetupWarn");
          const copy = document.querySelector("#shareSetupCopy");
          const link = document.querySelector("#shareSetupLink");
          const value = ((link && ("value" in link ? link.value : link.textContent)) || "").trim();
          return sheet?.dataset?.relay === "" && !!warn && !warn.classList.contains("hidden") &&
            !!copy && !copy.disabled && value.includes("#setup=");
        }, null, { timeout: 15000 });
      } else {
        await page.waitForFunction(() => {
          const copy = document.querySelector("#shareSetupCopy");
          const link = document.querySelector("#shareSetupLink");
          const value = ((link && ("value" in link ? link.value : link.textContent)) || "").trim();
          return !!copy && !copy.disabled && value.includes("#setup=");
        }, null, { timeout: 15000 });
      }
      const link = await readShareSetupLink(page);
      const url = link ? new URL(link) : null;
      assert(url?.origin === expectedOrigin && url.pathname === "/index.html" && url.search === "" && url.hash.startsWith("#setup=v4."),
        `setup link on ${origin} uses ${expectedOrigin}/index.html#setup=v4.…`, { origin, link });
      assert(!link.includes("github.io"), `setup link on ${origin} never uses github.io`, link);
      assert(errors.length === 0, `no page errors when building setup link on ${origin}`, errors);
      await context.close();
    }
  });

  await runCase("A Portuguese sender's non-default settings and language travel in the link", async () => {
    const { context, page } = await openAppPage(browser, { locale: "pt-BR" });
    await freshDevice(page);
    await activateGeneratedProgram(page, { name: "Força compartilhada" });
    await editDurableState(page, (state) => {
      state.settings = { ...state.settings, ...PT_SHARED_SETTINGS, voiceInputEnabled: true };
    });
    await openShareSheet(page);
    const link = await readShareSetupLink(page);
    const decoded = await decodeSetup(page, new URL(link).hash.slice("#setup=".length));
    assert(decoded.ok === true && canonicalJson(decoded.value.settings) === canonicalJson(PT_SHARED_SETTINGS) && decoded.value.language === "pt",
      "the eight non-default Portuguese settings and the language are in the link, nothing device-owned", decoded.value?.settings || decoded.code);
    await context.close();
  });

  await runCase("Blank program names use the localized untitled name in setup links", async () => {
    for (const [lang, expected] of [["en", "Untitled program"], ["pt", "Treino sem título"]]) {
      const { context, page } = await openAppPage(browser, { locale: lang === "pt" ? "pt-BR" : "en-US" });
      await freshDevice(page);
      await activateGeneratedProgram(page, { name: "Named first" });
      await editDurableState(page, (state) => {
        state.programMeta.name = "";
        state.settings = { ...state.settings, lang };
      });
      await openShareSheet(page);
      const link = await readShareSetupLink(page);
      const status = await page.evaluate(() => document.querySelector("#shareSetupStatus")?.textContent || "");
      const decoded = link ? await decodeSetup(page, new URL(link).hash.slice("#setup=".length)) : null;
      assert(decoded?.ok === true && status === "", `${lang}: a blank-name program still produces a setup link`, { status, code: decoded?.code });
      assert(decoded?.value?.program?.name === expected, `${lang}: the link uses the localized untitled name`, decoded?.value?.program?.name);
      await context.close();
    }
  });

  await runCase("Fresh English link: shared gate, staged cookie, fragment removed, nothing written", async () => {
    const { context, page } = await openAppPage(browser, { ua: IOS_UA });
    await freshDevice(page);
    await waitForFirstRun(page);
    const before = await page.evaluate(readDurableState);
    const encoded = await encodeSetupDocument(page, await buildSetupDocument(page, { name: "Coach program" }));
    assert(encoded.ok === true, "a one-day document encodes", encoded.code);
    await page.goto(setupUrl(encoded.value, "fresh-en"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const gate = await page.evaluate(sharedGateSnapshot);
    assert(gate.gate && gate.hero, "first-run hero remains on a shared link", gate);
    assert(gate.install, "iOS Safari still offers the install card", gate);
    assert(gate.headline === SHARED_COPY.en.title, "shared gate headline uses the approved title", gate.headline);
    assert(gate.sharedCardVisible && gate.sharedName === SHARED_COPY.en.capOne("Coach program"),
      "shared gate card names the received program and its one day", { visible: gate.sharedCardVisible, name: gate.sharedName });
    assert(gate.sharedBody === SHARED_COPY.en.lede, "shared gate carries the approved privacy and no-change disclosure", gate.sharedBody);
    assert(gate.startVisible && !gate.sharedHidden && gate.startTitle === SHARED_COPY.en.view,
      "See the program is the primary gate action", gate.startName);
    assert(gate.createScratchVisible && gate.createScratchFocusable && gate.createScratchText === SHARED_COPY.en.createFromScratch,
      "Create a program from scratch is the secondary gate action", gate.createScratchText);
    assert(!gate.marketingSectionsVisible, "the received gate does not display the general landing tour", gate.marketingSectionsVisible);
    assert(!gate.createVisible && !gate.importVisible && !gate.createFocusable && !gate.importFocusable,
      "the ordinary landing Create and Import controls are not exposed in shared mode", gate);
    assert(gate.lede === SHARED_COPY.en.lede, "shared disclosure is the approved gate copy", gate.lede);
    assert(!gate.onboarding, "the generator is not opened", gate);
    const after = await page.evaluate(readDurableState);
    const hits = noSharedWrite(before, after, "Coach program");
    assert(hits.length === 0, "nothing is written before the explicit activation", hits);
    assert(!/setup=/.test(after.hash) && after.search === "?shared-test=fresh-en", "the setup fragment is removed after capture; the query stays", { hash: after.hash, search: after.search });
    const cookie = await handoffCookie(context);
    const sevenDays = Date.now() / 1000 + 604800;
    assert(cookie?.value === encoded.value, "the handoff cookie stages the exact link bytes", cookie?.value?.slice(0, 20));
    assert(cookie?.path === new URL("./", APP_INDEX).pathname && cookie?.sameSite === "Lax" && cookie.httpOnly === false &&
      Math.abs(cookie.expires - sevenDays) < 120,
    "the handoff cookie is scoped to the app, SameSite=Lax, for seven days", cookie && { path: cookie.path, sameSite: cookie.sameSite, expires: cookie.expires });
    const hook = await page.evaluate(readSharedHook);
    assert(hook.status === "ready" && hook.source === "fragment" && hook.summary?.name === "Coach program" && hook.summary?.daysPerWeek === 1,
      "the hook reports a ready fragment proposal", hook);
    await context.close();
  });

  await runCase("Shared link opens B review; Restore returns to the received definition before activation", async () => {
    const { context, page } = await openAppPage(browser, { ua: ANDROID_UA, standalone: true });
    await freshDevice(page);
    // The seed fixture is an explicitly manual definition, so this proves the
    // received-definition path rather than the recipe compiler path.
    const document = await buildSetupDocument(page, { name: "Força compartilhada", settings: PT_SHARED_SETTINGS, trainingDays: 1 });
    const encoded = await encodeSetupDocument(page, document);
    await page.goto(setupUrl(encoded.value, "accept"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const before = await page.evaluate(readDurableState);
    await clickSharedStart(page, { activate: false });
    await page.locator("#entryReview [data-review-slot]").first().waitFor({ state: "visible", timeout: 5000 });
    const staged = await page.evaluate(() => ({
      onboarding: document.querySelector("#onboarding")?.classList.contains("active"),
      firstRun: !document.querySelector("#firstRun")?.classList.contains("hidden"),
      activate: !!document.querySelector("#entryActivate") && !document.querySelector("#entryActivate").disabled,
      review: !!document.querySelector("#entryReview [data-review-slot]"),
      source: document.querySelector("#entryReview .review__kicker")?.textContent?.trim(),
      state: window.__repforgeEntryState?.(),
      engine: window.__repforgeProgramEngine?.stats?.(),
    }));
    const stagedDurable = await page.evaluate(readDurableState);
    const durableDraftFacts = await page.evaluate((key) => {
      let envelope = null;
      try { envelope = JSON.parse(localStorage.getItem(key) || "null"); } catch {}
      const preview = envelope?.state?.result?.preview;
      return {
        present: !!envelope,
        route: envelope?.state?.route || null,
        carriesDefinition: !!preview?.programDefinition,
        carriesProgramRows: Array.isArray(preview?.program) && preview.program.length > 0,
        carriesSharedSettings: !!preview?.sharedSettings,
        carriesSharedMetadata: !!preview?.sharedMeta,
        carriesReviewLog: sessionStorage.getItem("repforge_entry_review_v1") !== null,
      };
    }, SETUP_DRAFT);
    assert(canonicalJson(stagedDurable.state) === canonicalJson(before.state), "Start leaves the durable state byte-identical",
      { beforeRevision: before.state?._storageRevision, stagedRevision: stagedDurable.state?._storageRevision });
    assert(staged.onboarding && !staged.firstRun && staged.activate && staged.review &&
      staged.state?.route === "shared" &&
      canonicalJson(staged.state?.result?.preview?.programDefinition) === canonicalJson(document.program.definition),
    "View program opens B review with the exact received definition", {
      onboarding: staged.onboarding, firstRun: staged.firstRun, activate: staged.activate,
      review: staged.review, source: staged.source, route: staged.state?.route,
      definitionMatches: canonicalJson(staged.state?.result?.preview?.programDefinition) === canonicalJson(document.program.definition),
    });
    assert(!durableDraftFacts.carriesDefinition && !durableDraftFacts.carriesSharedSettings &&
      !durableDraftFacts.carriesSharedMetadata && !durableDraftFacts.carriesReviewLog,
    "no received definition or settings are durable before final activation", durableDraftFacts);
    assert(staged.source === "Treino compartilhado", "the Review source uses the approved shared-program label", staged.source);
    const blockRow = await page.evaluate(() => ({
      row: !!document.querySelector("#entryReview .review__block"),
      change: document.querySelectorAll("#entryReview [data-review-block-edit]").length,
    }));
    assert(blockRow.row && blockRow.change === 0,
      "the received block row shows length, pattern and deload without a Change action", blockRow);
    assert(!!stagedDurable.cookie, "the handoff cookie survives until activation", { present: !!stagedDurable.cookie });
    if (!staged.review) {
      await context.close();
      return;
    }
    const firstSlot = document.program.definition.days.find((day) => day.kind === "training").slots[0];
    const originalSets = firstSlot.prescriptionsByCycle[0].sets.length;
    await page.locator(`#entryReview [data-review-slot="${firstSlot.id}"]`).click();
    await page.locator("#reviewSheet.is-open [data-review-sets]").first().waitFor({ state: "visible", timeout: 5000 });
    await page.locator('#reviewSheet [data-review-sets="1"]').click();
    await page.waitForFunction(({ slotId, want }) => window.__repforgeEntryState()?.result?.preview?.programDefinition.days
      .flatMap((day) => day.slots).find((slot) => slot.id === slotId)?.prescriptionsByCycle[0]?.sets.length === want,
    { slotId: firstSlot.id, want: originalSets + 1 }, { timeout: 10000 });
    await page.locator("#reviewSheet [data-review-done]").click();
    await page.waitForFunction(() => !document.querySelector("#reviewSheet.is-open"), undefined, { timeout: 5000 });
    assert(canonicalJson((await page.evaluate(() => window.__repforgeEntryState().result.preview.programDefinition))) !==
      canonicalJson(document.program.definition), "the Review change is visible in the received draft");
    const afterEdit = await page.evaluate((key) => ({
      setupDraft: localStorage.getItem(key),
      reviewLog: sessionStorage.getItem("repforge_entry_review_v1"),
    }), SETUP_DRAFT);
    assert(afterEdit.setupDraft === null && afterEdit.reviewLog === null,
      "an in-memory shared review edit does not persist the received payload or its edit log", {
        setupDraftPresent: afterEdit.setupDraft !== null, reviewLogPresent: afterEdit.reviewLog !== null,
      });
    await page.locator('#entryReview [data-review-restore]').click();
    await page.locator("#reviewConfirmGo").waitFor({ state: "visible", timeout: 5000 });
    await page.locator("#reviewConfirmGo").click();
    await page.waitForFunction((expected) => {
      const stable = (value) => Array.isArray(value) ? value.map(stable) : value && typeof value === "object"
        ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])) : value;
      const actual = window.__repforgeEntryState()?.result?.preview?.programDefinition;
      return !!actual && JSON.stringify(stable(actual)) === JSON.stringify(stable(expected));
    }, document.program.definition, { timeout: 10000 });
    const restored = await page.evaluate(() => ({
      definition: window.__repforgeEntryState()?.result?.preview?.programDefinition,
      engine: window.__repforgeProgramEngine?.stats?.(),
    }));
    const restoreIdentity = {
      canonicalEqual: canonicalJson(restored.definition) === canonicalJson(document.program.definition),
      rawOrderEqual: JSON.stringify(restored.definition) === JSON.stringify(document.program.definition),
    };
    assert(restoreIdentity.canonicalEqual,
      `Restore returns exactly to the definition received in the link (canonical=${restoreIdentity.canonicalEqual}, rawOrder=${restoreIdentity.rawOrderEqual})`,
      restoreIdentity);
    const afterRestore = await page.evaluate((key) => ({
      setupDraft: localStorage.getItem(key),
      reviewLog: sessionStorage.getItem("repforge_entry_review_v1"),
    }), SETUP_DRAFT);
    assert(afterRestore.setupDraft === null && afterRestore.reviewLog === null,
      "Restore stays in memory until the final activation", {
        setupDraftPresent: afterRestore.setupDraft !== null, reviewLogPresent: afterRestore.reviewLog !== null,
      });
    assert(restored.engine?.worker === 0 && restored.engine?.main === 0,
      "an ordinary received definition is not regenerated while opening or restoring", restored.engine);
    await page.click("#entryActivate");
    await page.waitForFunction(() => !document.querySelector("#onboarding")?.classList.contains("active"), null, { timeout: 10000 });
    await page.evaluate(() => window.__repforgeStorage?.flush?.());
    const after = await page.evaluate(readDurableState);
    const state = after.state || {};
    const gate = await page.evaluate(sharedGateSnapshot);
    assert(state.programMeta?.onboarded === true && state.programMeta?.name === "Força compartilhada",
      "activation onboards the recipient with the shared name", state.programMeta?.name);
    assert(canonicalJson(state.programMeta?.programDefinition) === canonicalJson(document.program.definition),
      "the recipient's program is the identical shared definition");
    assert(SETTING_KEYS.every((key) => state.settings?.[key] === PT_SHARED_SETTINGS[key]),
      "all eight allowlisted settings persist, including the language", state.settings);
    assert(state.settings?.voiceInputEnabled !== true && state.settings?.notify?.enabled !== true,
      "device-owned settings stay the recipient's", state.settings);
    assert((state.log || []).length === 0 && (state.programHistory || []).length === 0, "no logs or history arrive with a link");
    assert(!after.cookie && !(await handoffCookie(context)), "activation clears the handoff cookie", after.cookie);
    assert(gate.logActive && !gate.gate, "activation lands on Today", gate);
    const trainingDays = document.program.definition.days.filter((day) => day.kind === "training").length;
    assert(trainingDays > 0 && state.programMeta?.daysPerWeek === trainingDays,
      "programMeta.daysPerWeek is the shared definition's training-day count", { stored: state.programMeta?.daysPerWeek, trainingDays });
    const rawBefore = await page.evaluate((k) => localStorage.getItem(k), KEY);
    const replicasBefore = await readBothReplicas(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { timeout: 15000, base: BASE });
    await page.evaluate(() => window.__repforgeStorage?.flush?.());
    assert(!(await page.evaluate(sharedGateSnapshot)).gate, "the gate stays closed after reload");
    const rawAfter = await page.evaluate((k) => localStorage.getItem(k), KEY);
    const replicasAfter = await readBothReplicas(page);
    assert(rawAfter === rawBefore && canonicalJson(replicasAfter.idb) === canonicalJson(replicasBefore.idb),
      "the first reload after activation does not rewrite storage", { before: JSON.parse(rawBefore)?._storageRevision, after: JSON.parse(rawAfter)?._storageRevision });
    await context.close();
  });

  await runCase("Back from shared Review returns to the same ready gate and can reopen Review", async () => {
    const { context, page } = await openAppPage(browser, { standalone: true });
    await freshDevice(page);
    const document = await buildSetupDocument(page, { name: "Back to shared gate", settings: PT_SHARED_SETTINGS, trainingDays: 1 });
    const encoded = await encodeSetupDocument(page, document);
    await page.goto(setupUrl(encoded.value, "back-to-shared"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    if (!(await clickSharedStart(page, { activate: false }))) {
      await context.close();
      return;
    }
    await page.locator("#entryReview [data-review-slot]").first().waitFor({ state: "visible", timeout: 5000 });
    await page.click("#onbBack");
    await page.waitForFunction(() => {
      const start = document.querySelector("#firstRunSharedStart");
      return window.__repforgeEntryState?.()?.step === "shared_review" && !!start && !start.disabled &&
        !start.hidden && !start.closest(".hidden,[hidden]");
    }, null, { timeout: 3000 });
    const gate = await page.evaluate(() => ({
      step: window.__repforgeEntryState?.()?.step,
      visible: !!document.querySelector("#firstRunSharedStart:not([hidden])") &&
        !document.querySelector("#firstRunSharedStart")?.closest(".hidden,[hidden]"),
      title: document.querySelector("#firstRunHeadline")?.textContent?.trim(),
      route: window.__repforgeEntryState?.()?.route,
      onboarding: document.querySelector("#onboarding")?.classList.contains("active"),
      onboarded: JSON.parse(localStorage.getItem("repforge_v1") || "{}").programMeta?.onboarded === true,
      setupDraft: localStorage.getItem("repforge_program_setup_draft_v1") !== null,
    }));
    const cookie = await handoffCookie(context);
    assert(gate.step === "shared_review" && gate.route === "shared" && gate.visible && !gate.onboarding &&
      !gate.onboarded && !gate.setupDraft && gate.title === SHARED_COPY.pt.title && cookie?.value === encoded.value,
    "Back returns to the same received gate without activation or losing the proposal", {
      ...gate, cookieMatches: cookie?.value === encoded.value,
    });
    await page.click("#firstRunSharedStart");
    await page.locator("#entryReview [data-review-slot]").first().waitFor({ state: "visible", timeout: 10000 });
    const reopened = await page.evaluate(() => ({
      route: window.__repforgeEntryState?.()?.route,
      step: window.__repforgeEntryState?.()?.step,
      definition: window.__repforgeEntryState?.()?.result?.preview?.programDefinition,
      draft: localStorage.getItem("repforge_program_setup_draft_v1"),
    }));
    assert(reopened.route === "shared" && reopened.step === "preview" &&
      canonicalJson(reopened.definition) === canonicalJson(document.program.definition) && reopened.draft === null,
    "View program reopens B Review with the identical in-memory received proposal", {
      route: reopened.route, step: reopened.step,
      definitionMatches: canonicalJson(reopened.definition) === canonicalJson(document.program.definition),
      draftPresent: reopened.draft !== null,
    });
    await context.close();
  });

  await runCase("Create a program from scratch discards the received proposal and its cookie", async () => {
    const { context, page } = await openAppPage(browser, { ua: IOS_UA, locale: "en-US" });
    await freshDevice(page);
    await waitForFirstRun(page);
    const before = await page.evaluate(readDurableState);
    const document = await buildSetupDocument(page, { name: "Discarded program", settings: PT_SHARED_SETTINGS, trainingDays: 1 });
    const encoded = await encodeSetupDocument(page, document);
    await page.goto(setupUrl(encoded.value, "scratch"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const staged = await handoffCookie(context);
    assert(staged?.value === encoded.value, "the gate stages the proposal before the lifter decides", { present: !!staged });
    await page.click("#firstRunSharedCreate");
    await page.waitForSelector('[data-entry-hub="build"]', { state: "visible", timeout: 10000 });
    const hub = await page.evaluate(() => ({
      gate: !document.querySelector("#firstRun")?.classList.contains("hidden"),
      onboarding: document.querySelector("#onboarding")?.classList.contains("active"),
      route: window.__repforgeEntryState?.()?.route ?? null,
      i18n: window.RepForgeI18n?.getLang?.() || null,
    }));
    const hook = await page.evaluate(readSharedHook);
    assert(!hub.gate && hub.onboarding && hub.route === null,
      "Create a program from scratch opens the ordinary hub with no route chosen", hub);
    assert(hook.status === "none" && hook.summary === null, "the received proposal is discarded from memory", hook);
    assert(hub.i18n === "en", "the received link's language is not kept after the discard", hub.i18n);
    assert(!(await handoffCookie(context)), "the setup cookie is cleared by the discard");
    await page.evaluate(() => window.__repforgeStorage?.flush?.());
    const after = await page.evaluate(readDurableState);
    const hits = noSharedWrite(before, after, "Discarded program");
    assert(hits.length === 0 && !/setup=/.test(after.hash), "nothing from the received proposal was written", { hits, hash: after.hash });
    await page.goto(APP_INDEX, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { timeout: 15000, base: BASE });
    const reloaded = await page.evaluate(sharedGateSnapshot);
    const reloadedHook = await page.evaluate(readSharedHook);
    const reloadedDurable = await page.evaluate(readDurableState);
    assert(!reloaded.startVisible && !reloaded.sharedCardVisible && reloadedHook.status === "none",
      "after an /index.html reload no shared gate appears", { gate: reloaded.gate, start: reloaded.startVisible, hook: reloadedHook });
    assert(noSharedWrite(before, reloadedDurable, "Discarded program").length === 0 && !reloadedDurable.cookie,
      "after the reload nothing from the proposal persisted", noSharedWrite(before, reloadedDurable, "Discarded program"));
    await context.close();
  });

  await runCase("Portuguese link switches gate language before acceptance", async () => {
    const { context, page } = await openAppPage(browser, { ua: IOS_UA, locale: "en-US" });
    await freshDevice(page);
    const encoded = await encodeSetupDocument(page,
      await buildSetupDocument(page, { name: "Força compartilhada", settings: PT_SHARED_SETTINGS, trainingDays: 4 }));
    await page.goto(setupUrl(encoded.value, "pt-gate"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const gate = await page.evaluate(sharedGateSnapshot);
    assert(gate.i18n === "pt" && /^pt/i.test(gate.langAttr || ""), "runtime language is Portuguese before accept", gate);
    assert(gate.lede === SHARED_COPY.pt.lede && gate.headline === SHARED_COPY.pt.title &&
      gate.startTitle === SHARED_COPY.pt.view, "Portuguese shared gate copy before accept", gate);
    assert(gate.startCap === SHARED_COPY.pt.capMany("Força compartilhada", 4), "Portuguese caption names four days", gate.startCap);
    const durable = await page.evaluate(readDurableState);
    assert(durable.state?.settings?.lang !== "pt", "the shared language is not durable before acceptance", durable.state?.settings?.lang);
    await context.close();
  });

  await runCase("Continue in Safari keeps the shared row and the cookie", async () => {
    const { context, page } = await openAppPage(browser, { ua: IOS_UA });
    await freshDevice(page);
    const encoded = await encodeSetupDocument(page, await buildSetupDocument(page));
    await page.goto(setupUrl(encoded.value, "continue"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    await page.click("#firstRunContinue");
    await page.waitForFunction(() => document.querySelector("#firstRunContinue")?.classList.contains("hidden") ||
      document.querySelector("#firstRunInstall")?.classList.contains("hidden"), null, { timeout: 5000 });
    const after = await page.evaluate(sharedGateSnapshot);
    assert(after.gate && after.startVisible, "Continue leaves the shared action standing", after);
    assert(!after.install && !after.continueShown, "Continue removes only the install offer", after);
    assert(!after.createVisible && !after.importVisible, "Create/Import stay hidden after Continue", after);
    assert((await page.evaluate(readDurableState)).cookie === encoded.value, "browser acceptance keeps the handoff cookie");
    await context.close();
  });

  await runCase("Cookie-only standalone launch reconstructs the shared gate", async () => {
    const { context, page } = await openAppPage(browser, { ua: ANDROID_UA, standalone: true });
    await freshDevice(page);
    const encoded = await encodeSetupDocument(page, await buildSetupDocument(page, { name: "Cookie program" }));
    const wrote = await page.evaluate((value) => window.RepForgeSharedSetup.writeHandoffCookie(value), encoded.value);
    assert(wrote === true, "the codec writes a current envelope to the handoff cookie");
    await page.goto(APP_INDEX, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { timeout: 15000, base: BASE });
    await waitForFirstRun(page);
    const gate = await page.evaluate(sharedGateSnapshot);
    const hook = await page.evaluate(readSharedHook);
    assert(gate.gate && gate.startVisible && gate.startCap === SHARED_COPY.en.capOne("Cookie program"),
      "a standalone launch with only the cookie shows the shared gate", { gate, hook });
    assert(!gate.install && !gate.continueShown && gate.lede === SHARED_COPY.en.ledeInstalled, "the installed gate has no install section", gate);
    assert(hook.source === "cookie" && hook.status === "ready", "the proposal came from the handoff cookie", hook);
    await context.close();
  });

  await runCase("Recipe link decoding waits for the foreground engine and keeps only the latest open", async () => {
    const sender = await openAppPage(browser);
    await freshDevice(sender.page);
    const firstDocument = await buildSetupDocument(sender.page, { name: "First recipe", trainingDays: 4 });
    const firstEncoded = await encodeSetupDocument(sender.page, firstDocument);
    const secondDocument = await buildSetupDocument(sender.page, { name: "Latest recipe", trainingDays: 5 });
    const secondEncoded = await encodeSetupDocument(sender.page, secondDocument);
    assert(firstEncoded.ok && firstEncoded.form === "recipe" && secondEncoded.ok && secondEncoded.form === "recipe",
      "both links use the compact recipe form", { firstForm: firstEncoded.form, secondForm: secondEncoded.form });
    await sender.context.close();
    if (!firstEncoded.ok || firstEncoded.form !== "recipe" || !secondEncoded.ok || secondEncoded.form !== "recipe") return;

    const recipient = await openAppPage(browser, { recipeWorkerProbe: true });
    const { context, page } = recipient;
    await freshDevice(page);
    await page.evaluate((encoded) => { location.hash = `setup=${encoded}`; }, firstEncoded.value);
    await page.waitForFunction(() => window.__repforgeRecipeWorkerProbe?.requests.length > 0 ||
      window.__repforgeSharedSetup?.status === "ready", null, { timeout: 10000 });
    const firstPending = await page.evaluate(() => {
      const visible = (node) => !!node && !node.hidden && !node.closest(".hidden,[hidden]") &&
        getComputedStyle(node).display !== "none" && getComputedStyle(node).visibility !== "hidden";
      const start = document.querySelector("#firstRunSharedStart");
      return {
        booted: window.__repforgeBooted === true,
        workerRequests: window.__repforgeRecipeWorkerProbe.requests.map(({ id, identity }) => ({ id, identity })),
        heldIds: window.__repforgeRecipeWorkerProbe.held.map(({ id }) => id),
        sharedStatus: window.__repforgeSharedSetup?.status,
        gateVisible: visible(start) && !start.disabled,
        engine: window.__repforgeProgramEngine?.stats?.(),
      };
    });
    assert(firstPending.workerRequests.length === 1 && firstPending.sharedStatus === "loading" &&
      !firstPending.gateVisible,
    "recipe decoding reaches the foreground Worker and keeps the gate closed pending its reply", firstPending);
    if (firstPending.workerRequests.length !== 1) {
      await context.close();
      return;
    }
    await page.waitForFunction(() => window.__repforgeRecipeWorkerProbe?.held.length > 0, null, { timeout: 10000 });

    await page.evaluate((encoded) => { location.hash = `setup=${encoded}`; }, secondEncoded.value);
    await page.waitForFunction(() => window.__repforgeSharedSetup?.status === "loading", null, { timeout: 5000 });
    await page.evaluate(() => window.__repforgeRecipeWorkerProbe.release(0));
    await page.waitForFunction(() => window.__repforgeRecipeWorkerProbe?.requests.length === 2, null, { timeout: 10000 });
    await page.waitForFunction(() => window.__repforgeRecipeWorkerProbe?.held.length === 1, null, { timeout: 10000 });
    const secondPending = await page.evaluate(async () => {
      const probe = window.__repforgeRecipeWorkerProbe;
      await Promise.all(probe.requests.map((request) => request.identityReady));
      const state = window.__repforgeEntryState?.();
      const cookie = document.cookie.split(";").map((part) => part.trim())
        .find((part) => part.startsWith("repforge_setup_v1="));
      const start = document.querySelector("#firstRunSharedStart");
      const visible = (node) => !!node && !node.hidden && !node.closest(".hidden,[hidden]") &&
        getComputedStyle(node).display !== "none" && getComputedStyle(node).visibility !== "hidden";
      return {
        identities: probe.requests.map(({ id, identity }) => ({ id, identity })),
        heldIds: probe.held.map(({ id }) => id),
        sharedStatus: window.__repforgeSharedSetup?.status,
        sharedName: window.__repforgeSharedSetup?.summary?.name || null,
        gateVisible: visible(start) && !start.disabled,
        cookieMatchesCurrentFragment: !!cookie && decodeURIComponent(cookie.slice("repforge_setup_v1=".length)) ===
          window.RepForgeSharedSetup.readSetupFragment(location.href),
        inMemoryName: state?.result?.name || null,
        setupDraftPresent: localStorage.getItem("repforge_program_setup_draft_v1") !== null,
      };
    });
    assert(secondPending.identities.length === 2 && secondPending.identities[0].identity !== secondPending.identities[1].identity,
      "the two held jobs retain distinct sanitized request identities", secondPending.identities);
    assert(secondPending.sharedStatus === "loading" && !secondPending.gateVisible && !secondPending.inMemoryName &&
      secondPending.cookieMatchesCurrentFragment && !secondPending.setupDraftPresent,
    "the stale first response cannot reach the gate or persist while the latest result is pending", {
      sharedStatus: secondPending.sharedStatus, gateVisible: secondPending.gateVisible,
      inMemoryName: secondPending.inMemoryName, cookieMatchesCurrentFragment: secondPending.cookieMatchesCurrentFragment,
      setupDraftPresent: secondPending.setupDraftPresent,
    });
    await page.evaluate(() => window.__repforgeRecipeWorkerProbe.release(0));
    await page.waitForFunction(() => window.__repforgeSharedSetup?.status === "ready" &&
      window.__repforgeSharedSetup?.summary?.name === "Latest recipe" &&
      !!document.querySelector("#firstRunSharedStart") && !document.querySelector("#firstRunSharedStart").disabled &&
      !document.querySelector("#firstRunSharedStart").closest(".hidden,[hidden]"),
    null, { timeout: 15000 });
    const latest = await page.evaluate(() => {
      const start = document.querySelector("#firstRunSharedStart");
      const visible = !!start && !start.disabled && !start.hidden && !start.closest(".hidden,[hidden]") &&
        getComputedStyle(start).display !== "none" && getComputedStyle(start).visibility !== "hidden";
      return {
        status: window.__repforgeSharedSetup?.status,
        name: window.__repforgeSharedSetup?.summary?.name,
        gate: visible,
        setupDraftPresent: localStorage.getItem("repforge_program_setup_draft_v1") !== null,
        engine: window.__repforgeProgramEngine?.stats?.(),
      };
    });
    assert(latest.status === "ready" && latest.name === "Latest recipe" && latest.gate && !latest.setupDraftPresent,
      "only the latest decoded proposal reaches the shared gate without a draft write", latest);
    const firstIdentity = secondPending.identities[0].identity;
    const secondIdentity = secondPending.identities[1].identity;
    assert(firstIdentity !== secondIdentity && latest.engine?.worker >= 1 && latest.engine?.main === 0,
      "both recipe requests use the existing foreground Worker and no main-thread compiler", latest.engine);
    await page.click("#firstRunSharedStart");
    const entry = await page.evaluate(() => window.__repforgeEntryState?.());
    assert(canonicalJson(entry?.result?.preview?.programDefinition) === canonicalJson(secondDocument.program.definition),
      "the decoded latest recipe matches its sent ProgramDefinition byte for byte");
    await context.close();

    const fallback = await openAppPage(browser, { disableWorker: true, hash: `#setup=${firstEncoded.value}` });
    const fallbackState = await fallback.page.evaluate(() => {
      const start = document.querySelector("#firstRunSharedStart");
      const visible = !!start && !start.disabled && !start.hidden && !start.closest(".hidden,[hidden]") &&
        getComputedStyle(start).display !== "none" && getComputedStyle(start).visibility !== "hidden";
      return {
        status: window.__repforgeSharedSetup?.status,
        name: window.__repforgeSharedSetup?.summary?.name,
        gate: visible,
        engine: window.__repforgeProgramEngine?.stats?.(),
      };
    });
    assert(fallbackState.gate && fallbackState.status === "ready" && fallbackState.name === "First recipe" &&
      fallbackState.engine?.mode === "main" && fallbackState.engine?.main === 1 && fallbackState.engine?.worker === 0,
    "recipe decode uses the existing engine's honest main-thread fallback", fallbackState);
    await fallback.context.close();
  });

  await runCase("Saved 073.3 split definitions remain readable without regeneration", async () => {
    const fixtures = JSON.parse(readFileSync(new URL("./fixtures/generation-policy-073-3.json", import.meta.url), "utf8"));
    for (const fixture of fixtures.cases) {
      const { context, page } = await openAppPage(browser);
      await freshDevice(page);
      const committed = await page.evaluate(async ({ definition, label }) => {
        const outcome = await window.__repforgeFinalizeProgramSetup({ programDefinition: definition,
          name: `Retained ${label}`, answers: {}, destination: "log", origin: "first-run", draftConfirmed: true,
          telemetryRoute: "import", entrySource: { route: "import", fingerprint: label } });
        await window.__repforgeStorage.flush();
        return outcome;
      }, fixture);
      assert(committed?.localOk || committed?.idbOk, `${fixture.label}: the real definition reader and finalizer accept the recorded old definition`);
      const before = await page.evaluate(readDurableState);
      assert(canonicalJson(before.state?.programMeta?.programDefinition) === canonicalJson(fixture.definition),
        `${fixture.label}: saving retains the old split identity, positions and prescriptions exactly`);
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForAppBoot(page, { timeout: 15000, base: BASE });
      const after = await page.evaluate(readDurableState);
      const stats = await page.evaluate(() => window.__repforgeProgramEngine?.stats?.());
      assert(canonicalJson(after.state?.programMeta?.programDefinition) === canonicalJson(fixture.definition),
        `${fixture.label}: ordinary reload reads the exact old definition instead of reinterpreting its split ID`);
      assert(!stats?.worker && !stats?.main, `${fixture.label}: reading the saved definition never invokes the current generator`, stats);
      await context.close();
    }
  });

  await runCase("073.3 recipes are refused before the current generator runs", async () => {
    const fixtures = JSON.parse(readFileSync(new URL("./fixtures/generation-policy-073-3.json", import.meta.url), "utf8"));
    for (const fixture of fixtures.cases) {
      const { context, page } = await openAppPage(browser);
      await freshDevice(page);
      await waitForFirstRun(page);
      const before = await page.evaluate(readDurableState);
      await page.goto(setupUrl(fixture.recipe, `old-${fixture.label}`), { waitUntil: "domcontentloaded" });
      await waitForFirstRun(page);
      const hook = await page.evaluate(readSharedHook);
      const gate = await page.evaluate(sharedGateSnapshot);
      const after = await page.evaluate(readDurableState);
      const stats = await page.evaluate(() => window.__repforgeProgramEngine?.stats?.());
      assert(hook.status === "unsupported" && hook.error === "unsupported-version",
        `${fixture.label}: the recorded earlier recipe is explicitly unsupported`, hook);
      assert(!gate.startVisible && gate.createVisible && gate.importVisible,
        `${fixture.label}: refusal restores ordinary setup choices`);
      assert(!stats?.worker && !stats?.main, `${fixture.label}: version refusal occurs before generation`, stats);
      assert(noSharedWrite(before, after, `Retained ${fixture.label}`).length === 0,
        `${fixture.label}: refusing the old recipe writes no program, draft or history`);
      assert(!after.cookie && !(await handoffCookie(context)), `${fixture.label}: no proposal cookie is retained`);
      await context.close();
    }
  });

  // #340 (Plan 072 OD-11): the plain GENERATOR_VERSION bump retires recipe
  // links from the earlier generator. This one was recorded with 067.1 for a
  // program the current generator builds differently; it must be refused with
  // the actionable message, never regenerated into another program.
  await runCase("A recipe link from the earlier generator asks to be shared again", async () => {
    const legacy = JSON.parse(readFileSync(new URL("./fixtures/setup-link-recipe-067-1.json", import.meta.url), "utf8"));
    const { context, page } = await openAppPage(browser);
    await freshDevice(page);
    await waitForFirstRun(page);
    const before = await page.evaluate(readDurableState);
    await page.goto(setupUrl(legacy.link, "recipe-067-1"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const gate = await page.evaluate(sharedGateSnapshot);
    const hook = await page.evaluate(readSharedHook);
    const after = await page.evaluate(readDurableState);
    const version = await page.evaluate(() => window.RepForgeProgramCompiler.GENERATOR_VERSION);
    assert(version !== legacy.generatorVersion, "the app runs a later generator than the link's", version);
    assert(hook.status === "unsupported" && hook.error === "unsupported-version", "the recipe link is unsupported", hook);
    assert(!gate.startVisible && gate.createVisible && gate.importVisible, "no shared action; standard choices are restored", gate);
    const outdated = await page.evaluate(() => window.RepForgeI18n.t("setup.shared.outdated"));
    assert(gate.errorVisible && gate.errorRole === "status" && outdated !== "setup.shared.outdated" && gate.errorText === outdated,
      "an inline status asks for the program to be shared again (setup.shared.outdated)", gate.errorText);
    const hits = noSharedWrite(before, after, legacy.name);
    assert(hits.length === 0, "nothing is written", hits);
    assert(!after.cookie && !(await handoffCookie(context)), "no handoff cookie is staged", after.cookie);
    await context.close();
  });

  await runCase("Legacy v1, v2 and v3 links are refused without any write", async () => {
    for (const version of [1, 2, 3]) {
      const label = `v${version}`;
      const { context, page } = await openAppPage(browser, { ua: IOS_UA });
      await freshDevice(page);
      await waitForFirstRun(page);
      const fragment = wireFragment({ ...LEGACY_PAYLOAD, version }, version);
      const legacyCookieWritten = await page.evaluate((value) => window.RepForgeSharedSetup.writeHandoffCookie(value), fragment);
      assert(legacyCookieWritten === false, `${label}: the codec refuses to stage a legacy envelope in the cookie`);
      const before = await page.evaluate(readDurableState);
      await page.goto(setupUrl(fragment, `legacy-${label}`), { waitUntil: "domcontentloaded" });
      await waitForFirstRun(page);
      const gate = await page.evaluate(sharedGateSnapshot);
      const hook = await page.evaluate(readSharedHook);
      const after = await page.evaluate(readDurableState);
      assert(hook.status === "unsupported" && hook.error === "unsupported-version", `${label}: the link is unsupported`, hook);
      assert(!gate.startVisible && gate.createVisible && gate.importVisible, `${label}: no shared action; standard choices are restored`, gate);
      const outdated = await page.evaluate(() => window.RepForgeI18n.t("setup.shared.outdated"));
      assert(gate.errorVisible && gate.errorRole === "status" && outdated !== "setup.shared.outdated" && gate.errorText === outdated,
        `${label}: an inline status asks for the program to be shared again (setup.shared.outdated)`, gate.errorText);
      assert(gate.i18n === "en", `${label}: the legacy link's language is not applied`, gate.i18n);
      const hits = noSharedWrite(before, after, LEGACY_PAYLOAD.program.meta.name);
      assert(hits.length === 0, `${label}: nothing is written`, hits);
      assert(!after.cookie && !(await handoffCookie(context)), `${label}: no handoff cookie is staged`, after.cookie);
      await context.close();
    }

    // A legacy envelope left in the cookie by an older release is cleared, not applied.
    const { context, page } = await openAppPage(browser, { ua: ANDROID_UA, standalone: true });
    await freshDevice(page);
    const legacy = wireFragment(LEGACY_PAYLOAD, 1);
    await page.evaluate((value) => {
      document.cookie = `repforge_setup_v1=${value}; path=${new URL("index.html", location.href).pathname}; max-age=604800; SameSite=Lax`;
    }, legacy);
    const before = await page.evaluate(readDurableState);
    await page.goto(APP_INDEX, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { timeout: 15000, base: BASE });
    await waitForFirstRun(page);
    const hook = await page.evaluate(readSharedHook);
    const after = await page.evaluate(readDurableState);
    assert(hook.status === "unsupported" && hook.source === "cookie", "a legacy cookie is read as unsupported", hook);
    assert(!after.cookie && noSharedWrite({ ...before, cookie: null }, after, LEGACY_PAYLOAD.program.meta.name).length === 0,
      "the legacy cookie is cleared and nothing is written", after.cookie);
    await context.close();
  });

  await runCase("A link from a newer envelope version is refused as newer, without any write", async () => {
    const { context, page } = await openAppPage(browser, { ua: IOS_UA });
    await freshDevice(page);
    await waitForFirstRun(page);
    const fragment = wireFragment([2, "Future program"], ENCODING_VERSION + 1);
    const before = await page.evaluate(readDurableState);
    await page.goto(setupUrl(fragment, "newer-envelope"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const gate = await page.evaluate(sharedGateSnapshot);
    const hook = await page.evaluate(readSharedHook);
    const after = await page.evaluate(readDurableState);
    const unsupported = await page.evaluate(() => window.RepForgeI18n.t("setup.shared.unsupported"));
    assert(hook.status === "unsupported" && hook.error === "unsupported-version", "a v5 link is unsupported", hook);
    assert(gate.errorVisible && gate.errorRole === "status" && unsupported !== "setup.shared.unsupported" && gate.errorText === unsupported,
      "a v5 link says it was made by a newer version (setup.shared.unsupported)", gate.errorText);
    assert(!gate.startVisible && gate.createVisible && gate.importVisible, "no shared action; standard choices are restored", gate);
    assert(noSharedWrite(before, after, "Future program").length === 0 && !after.cookie && !(await handoffCookie(context)),
      "nothing is written and no handoff cookie is staged", { cookie: after.cookie });
    await context.close();
  });

  await runCase("Invalid and oversized sources fail closed", async () => {
    const cases = [
      ["invalid-base64", "v4.not.base64", SHARED_COPY.en.invalid],
      ["invalid-gzip", "v4.e30", SHARED_COPY.en.invalid],
      ["encoded-too-large", `v4.${"a".repeat(MAX_ENCODED_CHARS)}`, SHARED_COPY.en.invalid],
      ["invalid-envelope", wireFragment([2, "Coach program"], 4), SHARED_COPY.en.invalid],
      ["invalid-json", wireFragment("{not json", 4), SHARED_COPY.en.invalid],
    ];
    for (const [label, fragment, message] of cases) {
      const { context, page } = await openAppPage(browser, { ua: IOS_UA });
      await freshDevice(page);
      await waitForFirstRun(page);
      await page.evaluate((value) => {
        document.cookie = `repforge_setup_v1=${value}; path=${new URL("index.html", location.href).pathname}; max-age=604800; SameSite=Lax`;
      }, fragment);
      const before = await page.evaluate(readDurableState);
      await page.goto(setupUrl(fragment, label), { waitUntil: "domcontentloaded" });
      await waitForFirstRun(page);
      const gate = await page.evaluate(sharedGateSnapshot);
      const after = await page.evaluate(readDurableState);
      const hook = await page.evaluate(readSharedHook);
      assert(hook.status === "invalid", `${label}: the proposal is invalid`, hook);
      assert(gate.createVisible && gate.importVisible && !gate.startVisible, `${label}: standard Create/Import are restored`, gate);
      assert(gate.errorVisible && gate.errorRole === "status" && gate.errorText === message, `${label}: localized inline error with role=status`, gate.errorText);
      const hits = noSharedWrite(before, after, "Coach program");
      assert(hits.length === 0, `${label}: nothing is written`, hits);
      assert(!after.cookie, `${label}: a staged handoff cookie is cleared`, after.cookie);
      await context.close();
    }
  });

  await runCase("Missing Compression Streams fail closed and keep ordinary exports working", async () => {
    const { context, page } = await openAppPage(browser, { noCompression: true });
    await freshDevice(page);
    await activateGeneratedProgram(page);
    await page.click('nav button[data-view="program"]');
    await page.waitForSelector("#program.view.active");
    await page.click(SHARED_DOM.shareRow);
    await page.waitForSelector("#shareSetupSheet:not(.hidden)", { timeout: 10000 });
    await waitForShareSetupLink(page);
    const shareUi = await page.evaluate(() => ({
      status: document.querySelector("#shareSetupStatus")?.textContent || "",
      copyDisabled: document.querySelector("#shareSetupCopy")?.disabled !== false,
      link: (document.querySelector("#shareSetupLink")?.value || "").trim(),
    }));
    assert(shareUi.status === SHARED_COPY.en.shareUnsupported && shareUi.copyDisabled && !shareUi.link,
      "the share sheet says this browser cannot create setup links and offers no link", shareUi);
    await page.click("#shareSetupClose");
    await page.locator("#shareSetupSheet").waitFor({ state: "hidden" });
    await page.click("#programEditToggle");
    await page.waitForSelector("#programEditorWrap:not(.is-hidden)", { timeout: 5000 });
    await page.locator("#programEditorWrap details.advanced > summary").click();
    const [programDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 8000 }).catch(() => null),
      page.locator("#exportProgram").click(),
    ]);
    assert(!!programDownload, "program file export still works without CompressionStream");
    const [backupDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 8000 }).catch(() => null),
      page.evaluate(() => document.querySelector("#exportJson")?.click()),
    ]);
    assert(!!backupDownload, "backup export still works without CompressionStream");
    await context.close();

    const sender = await openAppPage(browser, { ua: IOS_UA });
    await freshDevice(sender.page);
    const encoded = await encodeSetupDocument(sender.page, await buildSetupDocument(sender.page));
    await sender.context.close();
    const open = await openAppPage(browser, { noCompression: true, ua: IOS_UA });
    await freshDevice(open.page);
    const before = await open.page.evaluate(readDurableState);
    await open.page.goto(setupUrl(encoded.value, "no-decompression"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(open.page);
    const gate = await open.page.evaluate(sharedGateSnapshot);
    const after = await open.page.evaluate(readDurableState);
    assert(gate.createVisible && gate.importVisible && !gate.startVisible, "a browser without DecompressionStream restores standard choices", gate);
    assert(gate.errorText === SHARED_COPY.en.browserUnsupported, "browser_unsupported copy is used", gate.errorText);
    assert(noSharedWrite(before, after, "Coach program").length === 0 && !after.cookie, "nothing is written and no cookie is kept",
      { hits: noSharedWrite(before, after, "Coach program"), cookie: after.cookie });
    await open.context.close();
  });

  await runCase("Onboarded devices and archived history refuse a setup link", async () => {
    for (const label of ["onboarded program", "archived history"]) {
      const { context, page } = await openAppPage(browser, { locale: "en-US" });
      await freshDevice(page);
      await activateGeneratedProgram(page, { name: "Existing split" });
      if (label === "onboarded program") {
        // Activation writes what boot would normalize, so the next boot rewrites nothing.
        const rawActivated = await page.evaluate((k) => localStorage.getItem(k), KEY);
        await page.reload({ waitUntil: "domcontentloaded" });
        await waitForAppBoot(page, { timeout: 15000, base: BASE });
        await page.evaluate(() => window.__repforgeStorage?.flush?.());
        const rawReloaded = await page.evaluate((k) => localStorage.getItem(k), KEY);
        const meta = JSON.parse(rawActivated)?.programMeta;
        const trainingDays = meta?.programDefinition?.days?.filter((day) => day.kind === "training").length;
        assert(trainingDays === 3 && meta?.daysPerWeek === trainingDays,
          `${label}: activation stores daysPerWeek as the training-day count`, { stored: meta?.daysPerWeek, trainingDays });
        assert(rawReloaded === rawActivated, `${label}: the first reload after activation does not rewrite storage`,
          { before: JSON.parse(rawActivated)?._storageRevision, after: JSON.parse(rawReloaded)?._storageRevision });
      }
      if (label === "archived history") {
        await activateGeneratedProgram(page, { name: "Existing split" });
        await editDurableState(page, (state) => { state.programMeta.onboarded = false; });
      }
      const encoded = await encodeSetupDocument(page,
        await buildSetupDocument(page, { name: "Força compartilhada", settings: PT_SHARED_SETTINGS, trainingDays: 4 }));
      const before = await page.evaluate(readDurableState);
      assert(label !== "archived history" || ((before.state?.programHistory || []).length > 0 && before.state?.programMeta?.onboarded === false),
        `${label}: the device holds archived history and is not onboarded`, before.state?.programMeta);
      await page.goto(setupUrl(encoded.value, label.replace(/\s+/g, "-")), { waitUntil: "domcontentloaded" });
      await waitForAppBoot(page, { timeout: 15000, base: BASE });
      await page.waitForFunction(() => window.__repforgeSharedSetup?.status === "existing", null, { timeout: 15000 });
      await page.waitForFunction((expected) => document.querySelector("#toast")?.textContent === expected,
        SHARED_COPY.en.existing, { timeout: 10000 });
      const after = await page.evaluate(readDurableState);
      const gate = await page.evaluate(sharedGateSnapshot);
      assert(!gate.startVisible, `${label}: no shared Start is offered`, gate);
      assert(canonicalJson(after.state) === canonicalJson(before.state), `${label}: the durable state is unchanged`,
        { before: before.state?.programMeta?.name, after: after.state?.programMeta?.name });
      assert(after.state?.settings?.lang !== "pt" && gate.i18n !== "pt", `${label}: the link's language is not applied`, gate.i18n);
      assert(!after.cookie && !(await handoffCookie(context)), `${label}: the staged handoff cookie is cleared after the notice`, after.cookie);
      await context.close();
    }
  });

  await runCase("Double Start produces one preview and one durable transition", async () => {
    const { context, page } = await openAppPage(browser, { standalone: true });
    await freshDevice(page);
    const encoded = await encodeSetupDocument(page, await buildSetupDocument(page));
    await page.goto(setupUrl(encoded.value, "double"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const beforeRev = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}")._storageRevision || 0);
    await page.evaluate(() => {
      const btn = document.querySelector("#firstRunSharedStart");
      btn?.click();
      btn?.click();
    });
    await page.waitForSelector("#entryActivate", { timeout: 10000 });
    await page.click("#entryActivate");
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("repforge_v1") || "{}").programMeta?.onboarded === true, null, { timeout: 10000 });
    await page.evaluate(() => window.__repforgeStorage?.flush?.());
    const after = await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
      return { name: state.programMeta?.name, revision: state._storageRevision, history: (state.programHistory || []).length };
    });
    assert(after.name === "Coach program" && after.history === 0, "one activation of the shared program", after);
    assert(after.revision === beforeRev + 1, "the busy guard yields a single durable transition", { beforeRev, after });
    await context.close();
  });

  await runCase("Cancel on the shared preview asks keep or discard and never returns to the gate silently", async () => {
    const { context, page } = await openAppPage(browser, { standalone: true });
    await freshDevice(page);
    const encoded = await encodeSetupDocument(page, await buildSetupDocument(page));
    await page.goto(setupUrl(encoded.value, "cancel-dialog"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    if (!(await clickSharedStart(page, { activate: false }))) {
      await context.close();
      return;
    }
    const snapshot = () => page.evaluate(() => {
      const dialog = document.querySelector("#entryDialog");
      return {
        open: !!dialog?.open,
        actions: [...(dialog?.querySelectorAll(".entry-dialog__actions button") || [])].map((button) => button.id),
        gate: !!document.querySelector("#firstRun:not(.hidden)"),
        preview: !!document.querySelector("#onboarding.active #entryActivate"),
        onboarded: JSON.parse(localStorage.getItem("repforge_v1") || "{}").programMeta?.onboarded === true,
        setupDraft: localStorage.getItem("repforge_program_setup_draft_v1") !== null,
        focus: document.activeElement?.id || "",
      };
    });
    await page.click("#onbCancel");
    await page.waitForSelector("#entryDialog[open] #entryCancelKeep", { timeout: 5000 });
    const asking = await snapshot();
    assert(asking.open && JSON.stringify(asking.actions) === JSON.stringify(["entryCancelKeep", "entryCancelDiscard", "entryCancelContinue"]),
      "Cancel on the shared preview asks keep, discard or continue", asking);
    assert(!asking.gate && asking.preview && !asking.onboarded, "while it asks, the preview stays and the gate does not come back", asking);
    await page.click("#entryCancelContinue");
    await page.waitForFunction(() => !document.querySelector("#entryDialog")?.open, null, { timeout: 5000 });
    const continued = await snapshot();
    assert(!continued.open && continued.preview && !continued.gate && !continued.setupDraft && continued.focus === "onbCancel",
      "continuing closes the dialog on the same transient preview and returns focus to Cancel", continued);
    await page.click("#onbCancel");
    await page.waitForSelector("#entryDialog[open] #entryCancelDiscard", { timeout: 5000 });
    await page.click("#entryCancelDiscard");
    await page.waitForFunction(() => !document.querySelector("#onboarding")?.classList.contains("active"), null, { timeout: 10000 });
    const discarded = await snapshot();
    assert(!discarded.setupDraft && !discarded.onboarded, "discarding leaves no durable shared payload and activates nothing", discarded);
    await context.close();
  });

  await runCase("A concurrent onboarding or archived history rejects activation without a partial write", async () => {
    for (const label of ["concurrent onboarding", "concurrent program history"]) {
      const { context, page } = await openAppPage(browser, { standalone: true });
      await freshDevice(page);
      let spec = { onboarded: true };
      if (label === "concurrent program history") {
        // A real archive entry: what activating and then replacing a program leaves behind.
        await activateGeneratedProgram(page, { name: "Archived" });
        await activateGeneratedProgram(page, { name: "Archived" });
        spec = { addHistory: (await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).programHistory, KEY)).slice(0, 1) };
        await freshDevice(page);
      }
      const encoded = await encodeSetupDocument(page,
        await buildSetupDocument(page, { name: "Força compartilhada", settings: PT_SHARED_SETTINGS, trainingDays: 4 }));
      await page.goto(setupUrl(encoded.value, `reject-${label.replace(/\s+/g, "-")}`), { waitUntil: "domcontentloaded" });
      await waitForFirstRun(page);
      assert((await page.evaluate(readSharedHook)).status === "ready", `${label}: this tab holds a ready proposal`);
      if (!(await clickSharedStart(page, { activate: false }))) {
        await context.close();
        continue;
      }
      await commitConcurrentHead(page, spec);
      const before = await readBothReplicas(page);
      await page.click("#entryActivate");
      await page.locator("#entryDurableConflictReview, #entryConflictReview").first().waitFor({ state: "visible", timeout: 10000 });
      const after = await readBothReplicas(page);
      assert(after.local?.programMeta?.name !== "Força compartilhada" && after.idb?.programMeta?.name !== "Força compartilhada",
        `${label}: the shared program is not committed`, { local: after.local?.programMeta?.name, idb: after.idb?.programMeta?.name });
      assert(canonicalJson(after.local) === canonicalJson(before.local) && canonicalJson(after.idb) === canonicalJson(before.idb),
        `${label}: both replicas are byte-for-byte intact`);
      await context.close();
    }
  });

  await runCase("Unrelated hashchange is a no-op after a staged shared setup", async () => {
    const { context, page } = await openAppPage(browser, { ua: IOS_UA });
    await freshDevice(page);
    const encoded = await encodeSetupDocument(page, await buildSetupDocument(page));
    await page.goto(setupUrl(encoded.value, "hash-noop"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const before = await page.evaluate(readSharedHook);
    assert(before.status === "ready" && (await page.evaluate(readDurableState)).cookie === encoded.value,
      "ready proposal and staged cookie before an unrelated hash", before);
    await page.evaluate(() => new Promise((resolve) => {
      window.addEventListener("hashchange", () => requestAnimationFrame(() => requestAnimationFrame(resolve)), { once: true });
      location.hash = "section";
    }));
    const afterGate = await page.evaluate(sharedGateSnapshot);
    const afterHook = await page.evaluate(readSharedHook);
    const afterDurable = await page.evaluate(readDurableState);
    assert(afterHook.status === "ready" && afterGate.startVisible && !afterGate.startDisabled,
      "an unrelated #section leaves the proposal and Start row live", { afterHook, afterGate });
    assert(afterDurable.cookie === encoded.value && afterDurable.hash === "#section", "the cookie and the unrelated hash are kept", afterDurable.hash);
    const second = await encodeSetupDocument(page, await buildSetupDocument(page, { name: "Second coach program" }));
    await page.evaluate((value) => { location.hash = `setup=${value}`; }, second.value);
    await page.waitForFunction(() => window.__repforgeSharedSetup?.summary?.name === "Second coach program", null, { timeout: 10000 });
    const secondGate = await page.evaluate(sharedGateSnapshot);
    assert(secondGate.startVisible && secondGate.startCap === SHARED_COPY.en.capOne("Second coach program"),
      "a later genuine setup fragment still loads", secondGate);
    await context.close();
  });

  await runCase("Long program names wrap without horizontal overflow", async () => {
    const { context, page } = await openAppPage(browser, { ua: IOS_UA, width: 320, height: 568 });
    await freshDevice(page);
    const encoded = await encodeSetupDocument(page, await buildSetupDocument(page, { name: "A".repeat(100) }));
    await page.goto(setupUrl(encoded.value, "long-name"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const shape = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      cap: document.querySelector("#firstRunSharedName")?.textContent || "",
    }));
    assert(!shape.overflow, "320px shared gate has no horizontal overflow", shape);
    assert(shape.cap.includes("A".repeat(100)), "the long name is shown whole", shape.cap.length);
    await context.close();
  });

  await runCase("Shared program names render as text, never HTML", async () => {
    const { context, page } = await openAppPage(browser, { width: 390 });
    await freshDevice(page);
    const name = '<img src=x onerror="window.__sharedXss=true">Coach';
    const encoded = await encodeSetupDocument(page, await buildSetupDocument(page, { name }));
    await page.goto(setupUrl(encoded.value, "text-only-name"), { waitUntil: "domcontentloaded" });
    await waitForFirstRun(page);
    const rendered = await page.evaluate(() => {
      const cap = document.querySelector("#firstRunSharedName");
      return { text: cap?.textContent || "", images: cap?.querySelectorAll("img").length || 0, executed: window.__sharedXss === true };
    });
    assert(rendered.text.includes(name), "untrusted program name is displayed literally", rendered.text);
    assert(rendered.images === 0 && !rendered.executed, "untrusted program name creates no HTML or script execution", rendered);
    await context.close();
  });

  return results;
}

async function main() {
  const browser = await launchChromium();
  await runSharedSetupFlow(browser);
  await browser.close();
  console.log(`\nshared setup flow: ${results.passed} passed, ${results.failed} failed`);
  process.exit(results.failed > 0 ? 1 : 0);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error("shared-setup-flow.mjs crashed:", err);
    process.exit(2);
  });
}
