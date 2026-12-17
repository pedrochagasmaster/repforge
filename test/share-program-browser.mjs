#!/usr/bin/env node
/**
 * Plan 067 P067-SHARE-VERSION: setup links carry the canonical program.
 *
 * A generated program shares as its generator request and seed and arrives
 * on a fresh device as the identical ProgramDefinition; a Build program
 * shares in full. An edited generated program that cannot fit is refused
 * whole, never truncated, and a legacy link is refused without writing
 * anything on the receiving device. A program file carries the same
 * definition through export and the file import door.
 */
import { readFileSync } from "node:fs";
import { launchChromium, waitForAppBoot } from "./browser.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";
import { openCatalogState } from "./fixtures/catalog-state.mjs";
import { createChecker } from "./lib/check.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const { check, failures, finish } = createChecker("P067 share result", { maxDetail: 1500 });
// The codec carries canonical JSON (sorted keys); key order is not program meaning.
const canonical = (value) => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value;
const same = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
function firstDifference(left, right, path = "$") {
  if (same(left, right)) return null;
  if (left && right && typeof left === "object" && typeof right === "object") {
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
      const found = firstDifference(left[key], right[key], `${path}.${key}`);
      if (found) return found;
    }
  }
  return { path, left: JSON.stringify(left)?.slice(0, 200), right: JSON.stringify(right)?.slice(0, 200) };
}
const state = (page) => page.evaluate(() => window.__repforgeWorkoutDraft.state());

/** Records what app.js emits through the real telemetry boundary (consent on),
 *  so the share outcomes can be checked without a network adapter. */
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
// The event's own properties, without the envelope telemetry adds to every event.
const shareEvents = (page) => page.evaluate(() => window.__captured
  .filter(([name]) => name === "share_setup_outcome")
  .map(([, { action, program_kind, form, size_vs_limit }]) => ({ action, program_kind, form, size_vs_limit })));

async function fresh(browser, { gateShares = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  await context.addInitScript(RECORDER);
  if (gateShares) await context.addInitScript(SHARE_ENCODE_GATE);
  await context.addInitScript(() => window.localStorage.setItem("repforge_telemetry_enabled_v1", "true"));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error?.stack || error)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
  return { context, page, errors };
}

async function activateGenerated(page, { edit = false, asVersion } = {}) {
  return page.evaluate(async ({ edit, asVersion }) => {
    const catalog = window.RepForgeExerciseCatalog.snapshot();
    const mapped = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
      desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek: 4, sessionMinutes: 60,
      environment: { kind: "commercial_gym" },
    }, catalog);
    const definition = window.RepForgeProgramCompiler.generateProgram(mapped.value, catalog, asVersion ? { asVersion } : {}).value;
    if (edit) definition.days.find((day) => day.kind === "training").slots[0].setupNotes = "Rack at 7";
    const result = await window.__repforgeFinalizeProgramSetup({
      programDefinition: definition, name: "Shared generated block", answers: {}, destination: "log",
      origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend",
      entrySource: { route: "recommend", fingerprint: "share-journey" },
    });
    await window.__repforgeStorage.flush();
    return !!(result?.localOk || result?.idbOk);
  }, { edit, asVersion });
}

async function shareLink(page) {
  await page.locator('nav button[data-view="program"]').click();
  await page.waitForSelector("#program.view.active");
  await page.locator("#shareProgramSetup").click();
  await page.waitForSelector("#shareSetupSheet:not(.hidden)", { timeout: 15000 });
  await page.waitForFunction(() => {
    const status = document.querySelector("#shareSetupStatus");
    const link = document.querySelector("#shareSetupLink");
    const value = link && ("value" in link ? link.value : link.textContent);
    return !!value || (status && !status.classList.contains("hidden") && !/building|preparing/i.test(status.textContent || ""));
  }, undefined, { timeout: 20000 });
  return page.evaluate(() => {
    const link = document.querySelector("#shareSetupLink");
    return { link: link && ("value" in link ? link.value : link.textContent), status: document.querySelector("#shareSetupStatus")?.textContent?.trim() || "" };
  });
}

async function receive(browser, link) {
  const run = await fresh(browser);
  await run.page.goto(link, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(run.page, { base: BASE });
  return run;
}

/* Share generation awaits the codec, so an encode can land after the sheet has
   closed, the program has changed or a newer build has begun. The codec export
   is frozen, so the gate wraps it as it is installed, before the app reads it:
   every encode the app starts is held until the test releases it, and the test
   chooses the order in which builds land. */
const SHARE_ENCODE_GATE = () => {
  let codec = null;
  window.__shareGate = [];
  Object.defineProperty(window, "RepForgeSharedSetup", {
    configurable: true,
    get: () => codec,
    set(api) {
      codec = Object.freeze({
        ...api,
        encode: (value, options) => new Promise((resolve, reject) => {
          const entry = { program: value?.program?.name, settled: false, out: null };
          entry.release = () => api.encode(value, options).then((out) => {
            entry.out = out; entry.settled = true; resolve(out);
          }, (error) => { entry.settled = true; reject(error); });
          window.__shareGate.push(entry);
        }),
      });
    },
  });
};
const heldShareEncodes = (page) => page.evaluate(() => window.__shareGate.map((entry) => entry.program));
async function releaseShareEncode(page, index) {
  await page.evaluate((i) => window.__shareGate[i].release(), index);
  await page.waitForFunction((i) => window.__shareGate[i]?.settled === true, index, { timeout: 15000 });
}
async function waitForShareEncodes(page, count) {
  return page.waitForFunction((n) => window.__shareGate.length >= n, count, { timeout: 15000 }).then(() => true, () => false);
}
const shownShareLink = (page) => page.evaluate(() => {
  const link = document.querySelector("#shareSetupLink");
  return link && ("value" in link ? link.value : link.textContent) || "";
});
async function openShareSheet(page) {
  await page.locator('nav button[data-view="program"]').click();
  await page.waitForSelector("#program.view.active");
  await page.locator("#shareProgramSetup").click();
  await page.waitForSelector("#shareSetupSheet:not(.hidden)", { timeout: 15000 });
}
async function closeShareSheet(page) {
  await page.keyboard.press("Escape");
  await page.waitForSelector("#shareSetupSheet", { state: "hidden", timeout: 15000 });
}
async function activateNamedProgram(page, { name, daysPerWeek }) {
  return page.evaluate(async ({ name, daysPerWeek }) => {
    const catalog = window.RepForgeExerciseCatalog.snapshot();
    const mapped = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
      desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek, sessionMinutes: 60,
      environment: { kind: "commercial_gym" },
    }, catalog);
    const definition = window.RepForgeProgramCompiler.generateProgram(mapped.value, catalog).value;
    const result = await window.__repforgeFinalizeProgramSetup({
      programDefinition: definition, name, answers: {}, destination: "log",
      origin: "first-run", draftConfirmed: true, telemetryRoute: "recommend",
      entrySource: { route: "recommend", fingerprint: `share-race-${name}` },
    });
    await window.__repforgeStorage.flush();
    return !!(result?.localOk || result?.idbOk);
  }, { name, daysPerWeek });
}

/* #A race: a build that began before the sheet closed or the program changed
   must never publish its link into the sheet. */
async function shareRaceProof(browser, errors) {
  // Closed, the program changes, the sheet reopens, and the first build lands last.
  const closedThenReopened = await fresh(browser, { gateShares: true });
  errors.push(closedThenReopened.errors);
  const { page: reopen } = closedThenReopened;
  check(await activateNamedProgram(reopen, { name: "Race block one", daysPerWeek: 4 }), "race: the first program is active");
  await openShareSheet(reopen);
  check(await waitForShareEncodes(reopen, 1), "race: the first build is held mid-encode");
  await closeShareSheet(reopen);
  check(await activateNamedProgram(reopen, { name: "Race block two", daysPerWeek: 3 }), "race: the program changes while the first build is held");
  await openShareSheet(reopen);
  check(await waitForShareEncodes(reopen, 2), "race: reopening starts a build for the new program");
  await releaseShareEncode(reopen, 1);
  const newest = await reopen.evaluate(() => window.__shareGate[1].out?.value);
  await releaseShareEncode(reopen, 0);
  const stale = await reopen.evaluate(() => window.__shareGate[0].out?.value);
  const shown = await shownShareLink(reopen);
  check(!!newest && shown.endsWith(`#setup=${newest}`) && !shown.endsWith(`#setup=${stale}`),
    "a build for the old program that lands after reopening does not replace the link for the new one",
    { shownTail: shown.slice(-40), newestTail: String(newest).slice(-40), staleTail: String(stale).slice(-40) });
  await closedThenReopened.context.close();

  // Still open, the program changes mid-encode: the link for the old program is dropped.
  const changedOpen = await fresh(browser, { gateShares: true });
  errors.push(changedOpen.errors);
  const { page: open } = changedOpen;
  check(await activateNamedProgram(open, { name: "Race block three", daysPerWeek: 4 }), "race: the open-sheet program is active");
  await openShareSheet(open);
  check(await waitForShareEncodes(open, 1), "race: the open-sheet build is held");
  check(await activateNamedProgram(open, { name: "Race block four", daysPerWeek: 3 }), "race: the program changes while the sheet is open");
  await releaseShareEncode(open, 0);
  const obsolete = await open.evaluate(() => window.__shareGate[0].out?.value);
  const rebuilt = await waitForShareEncodes(open, 2);
  check(rebuilt && !(await shownShareLink(open)).endsWith(`#setup=${obsolete}`),
    "a link for the program that changed mid-encode is not published", { rebuilt });
  if (rebuilt) {
    await releaseShareEncode(open, 1);
    const current = await open.evaluate(() => window.__shareGate[1].out?.value);
    check((await shownShareLink(open)).endsWith(`#setup=${current}`), "the sheet then shows the link for the current program");
  }
  await changedOpen.context.close();
}

async function startAndActivate(page) {
  await page.waitForSelector("#firstRunSharedProgram:not(.hidden)", { timeout: 15000 });
  const cap = await page.locator("#firstRunSharedName").innerText();
  await page.locator("#firstRunSharedStart").click();
  await page.waitForSelector("#entryActivate", { timeout: 15000 });
  await page.locator("#entryActivate").click();
  await page.waitForFunction(() => window.__repforgeWorkoutDraft.state()?.programMeta?.onboarded === true, undefined, { timeout: 20000 });
  await page.evaluate(() => window.__repforgeStorage?.flush?.());
  return cap;
}

/* Plan 086 slice 1b: with enlarged text the Share setup sheet scrolls as one column. Pinned, the band and the action
   bar took the whole height of a 320 × 568 phone at 200% and the body got none. */
async function largeTextSheetProof(browser, errors) {
  const measure = (page) => page.evaluate(() => {
    const sheet = document.querySelector("#shareSetupSheet");
    const body = sheet.querySelector(".sheet__body"), scope = sheet.querySelector("#shareSetupBody");
    const share = sheet.querySelector("#shareSetupShare"), foot = sheet.querySelector(".sheet__foot");
    const box = (el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) }; };
    const out = { scaled: sheet.classList.contains("is-text-scaled"), sheetScrolls: sheet.scrollHeight > sheet.clientHeight + 1,
      bodyWhole: body.scrollHeight <= body.clientHeight + 1, scopeHeight: box(scope).height, vh: innerHeight,
      footBottom: box(foot).bottom, sheetBottom: box(sheet).bottom };
    sheet.scrollTop = sheet.scrollHeight;
    out.shareAtEnd = box(share);
    out.scrolledTo = sheet.scrollTop;
    return out;
  });
  for (const [width, lang, text] of [[320, "pt", "text200"], [390, "en", "text200"], [320, "pt", "normal"], [390, "en", "normal"]]) {
    const label = `share sheet ${width}px ${lang} ${text === "text200" ? "200%" : "100%"}`;
    const opened = await openCatalogState(browser, "program/share-ready", width, lang, text);
    const { page } = opened;
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(String(error?.stack || error)));
    try {
      const m = await measure(page);
      if (text === "text200") {
        check(m.scaled, `${label}: the sheet takes the one-column layout`, m);
        check(m.bodyWhole && m.scopeHeight > 0, `${label}: the body is never squeezed; it shows all of its text`, m);
        check(m.shareAtEnd.top >= 0 && m.shareAtEnd.bottom <= m.vh, `${label}: scrolled to the end, Share link is whole on screen`, m);
      } else {
        check(!m.scaled && !m.sheetScrolls, `${label}: normal text keeps the pinned layout`, m);
        check(m.footBottom <= m.vh && m.footBottom <= m.sheetBottom, `${label}: the action bar stays pinned at the bottom`, m);
      }
      if (width === 320 && text === "text200") {
        // Scrolled down, a downward drag in the body scrolls the sheet back instead of dismissing it.
        const point = await page.evaluate(() => {
          const sheet = document.querySelector("#shareSetupSheet");
          sheet.scrollTop = 80;
          const r = sheet.getBoundingClientRect();
          const x = Math.round(r.left + r.width / 2), y = Math.round((Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2);
          return { top: sheet.scrollTop, x, y, onBody: !!document.elementFromPoint(x, y)?.closest("#shareSetupSheet .sheet__body") };
        });
        check(point.top > 0 && point.onBody, `${label}: the sheet itself scrolls, and the drag starts in its body`, point);
        // A thumb, not a mouse: a mouse on prose is selecting text and never drags a sheet.
        await page.evaluate(async ({ x, y }) => {
          const target = document.elementFromPoint(x, y);
          const fire = (type, dy) => target.dispatchEvent(new PointerEvent(type, { pointerId: 41, pointerType: "touch", isPrimary: true,
            clientX: x, clientY: y + dy, bubbles: true, cancelable: true, composed: true }));
          fire("pointerdown", 0);
          for (let step = 1; step <= 10; step++) {
            fire("pointermove", step * 30);
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          fire("pointerup", 300);
        }, point);
        await page.evaluate(async () => {
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const sheet = document.querySelector("#shareSetupSheet");
          const animations = (sheet ? sheet.getAnimations({ subtree: true }) : [])
            .filter((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime));
          await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
        });
        const held = await page.evaluate(() => { const s = document.querySelector("#shareSetupSheet"); return { open: s.classList.contains("is-open") && !s.hidden }; });
        check(held.open, `${label}: a drag in the scrolled sheet does not dismiss it`, held);
      }
    } finally {
      errors.push(pageErrors);
      await opened.context.close();
    }
  }
}

async function main() {
  console.log("P067 setup links: share and receive the canonical program");
  const browser = await launchChromium();
  const errors = [];
  try {
    // A generated program travels by request and seed --------------------
    const sender = await fresh(browser);
    errors.push(sender.errors);
    check(await activateGenerated(sender.page), "the sender has a generated program active");
    const sent = (await state(sender.page)).programMeta.programDefinition;
    const generated = await shareLink(sender.page);
    const encoded = generated.link?.split("#setup=")[1] || "";
    check(generated.link && encoded.startsWith("v4.") && encoded.length <= 3072,
      "a generated seven-cycle program shares within the link limit", { length: encoded.length, status: generated.status });
    check(same(await shareEvents(sender.page), [{ action: "link_ready", program_kind: "generated", form: "recipe", size_vs_limit: "under_half" }]),
      "a ready recipe link reports its kind, form and size against the limit", await shareEvents(sender.page));
    const receiver = await receive(browser, generated.link);
    errors.push(receiver.errors);
    const cap = await startAndActivate(receiver.page);
    check(/Shared generated block/.test(cap) && /4/.test(cap), "the receiver's first run names the shared program and its days", cap);
    const received = (await state(receiver.page)).programMeta;
    check(same(received.programDefinition, sent),
      "the receiver activates the identical ProgramDefinition", firstDifference(sent, received.programDefinition));
    check(received.name === "Shared generated block", "the shared name is kept");
    await receiver.context.close();
    await sender.context.close();

    // A program file carries the same definition -------------------------------
    const exporter = await fresh(browser);
    errors.push(exporter.errors);
    await activateGenerated(exporter.page);
    const exported = (await state(exporter.page)).programMeta.programDefinition;
    await exporter.page.locator('nav button[data-view="program"]').click();
    await exporter.page.click("#programEditToggle");
    await exporter.page.waitForSelector("#programEditorWrap:not(.is-hidden)");
    await exporter.page.locator("#programEditorWrap details.advanced > summary").click();
    const [download] = await Promise.all([exporter.page.waitForEvent("download"), exporter.page.locator("#exportProgram").click()]);
    const fileText = await (await import("node:fs/promises")).readFile(await download.path(), "utf8");
    const file = JSON.parse(fileText);
    check(file.kind === "taurifer-program" && file.version === 4 && same(file.definition, exported),
      "the program file is the canonical definition");
    // The raw JSON editor edits the definition itself.
    const raw = JSON.parse(await exporter.page.locator("#programJson").inputValue());
    check(same(raw, exported), "the raw editor shows the canonical definition");
    const firstSlot = raw.days.find((day) => day.kind === "training").slots[0];
    firstSlot.setupNotes = "Seat 4";
    firstSlot.prescriptionsByCycle[0].sets[0].targets.reps = { min: 6, max: 8 };
    await exporter.page.locator("#programJson").fill(JSON.stringify(raw));
    await exporter.page.click("#saveProgram");
    await exporter.page.waitForFunction((slotId) => window.__repforgeWorkoutDraft.state().programMeta.programDefinition
      .days.flatMap((day) => day.slots).find((slot) => slot.id === slotId)?.setupNotes === "Seat 4", firstSlot.id, { timeout: 15000 });
    const savedRaw = await state(exporter.page);
    const row = savedRaw.program.find((entry) => (entry.slotId || entry.id) === firstSlot.id);
    check(row?.min === 6 && row?.max === 8, "saved raw JSON re-projects the program rows from the definition", row);
    const broken = structuredClone(raw);
    broken.days.find((day) => day.kind === "training").slots[0].exerciseId = "not-a-catalog-movement";
    await exporter.page.locator("#programJson").fill(JSON.stringify(broken));
    await exporter.page.click("#saveProgram");
    await exporter.page.waitForFunction(() => /isn't valid|não é válida/.test(document.querySelector("#toast")?.textContent || ""), undefined, { timeout: 10000 });
    check(same((await state(exporter.page)).programMeta.programDefinition, savedRaw.programMeta.programDefinition),
      "an invalid definition is refused and nothing is saved");
    await exporter.context.close();
    const importer = await fresh(browser);
    errors.push(importer.errors);
    await importer.page.click("#firstRunImport");
    await importer.page.waitForSelector("#importProgram", { state: "attached" });
    await importer.page.setInputFiles("#importProgram", { name: "program.json", mimeType: "application/json", buffer: Buffer.from(fileText) });
    await importer.page.waitForSelector("#importReview.active", { timeout: 15000 });
    await importer.page.click("#importCommit");
    await importer.page.waitForSelector("#entryActivate", { timeout: 15000 });
    await importer.page.click("#entryActivate");
    await importer.page.waitForFunction(() => window.__repforgeWorkoutDraft.state()?.programMeta?.onboarded === true, undefined, { timeout: 20000 });
    check(same((await state(importer.page)).programMeta.programDefinition, exported),
      "importing the file activates the identical definition", firstDifference(exported, (await state(importer.page)).programMeta.programDefinition));
    await importer.context.close();

    // A Build program travels in full ---------------------------------------
    const builder = await fresh(browser);
    errors.push(builder.errors);
    await installSeedProgram(builder.page, { waitFor: (page) => waitForAppBoot(page, { base: BASE }) });
    const built = (await state(builder.page)).programMeta.programDefinition;
    const manual = await shareLink(builder.page);
    check(manual.link && manual.link.split("#setup=")[1].length <= 3072, "a Build program shares in full within the limit",
      { length: manual.link?.split("#setup=")[1]?.length, status: manual.status });
    const manualEvents = await shareEvents(builder.page);
    check(manualEvents.length === 1 && manualEvents[0].action === "link_ready" && manualEvents[0].program_kind === "manual" &&
      manualEvents[0].form === "full" && ["under_half", "under_limit"].includes(manualEvents[0].size_vs_limit),
      "a ready full link reports a manual program and its size", manualEvents);
    const manualReceiver = await receive(browser, manual.link);
    errors.push(manualReceiver.errors);
    await startAndActivate(manualReceiver.page);
    check(same((await state(manualReceiver.page)).programMeta.programDefinition, built),
      "the Build program arrives unchanged", firstDifference(built, (await state(manualReceiver.page)).programMeta.programDefinition));
    await manualReceiver.context.close();
    await builder.context.close();

    // #317: a slot's alternates travel by link and by file --------------------
    // One catalog alternate and one custom movement that is only an alternate,
    // so the custom definition has to travel on the strength of the alternate.
    const alternating = await fresh(browser);
    errors.push(alternating.errors);
    await installSeedProgram(alternating.page, { waitFor: (page) => waitForAppBoot(page, { base: BASE }) });
    const CUSTOM_ALTERNATE = { id: "custom:alt-landmine", name: "Coach landmine press", equipment: [],
      primary: "", secondary: "", notes: "", metricIds: [], metricDefinitions: [] };
    await alternating.page.evaluate(async (custom) => {
      await window.__repforgeStorage.flush();
      const state = JSON.parse(localStorage.getItem("repforge_v1"));
      const slots = state.programMeta.programDefinition.days.flatMap((day) => day.slots);
      slots[0].alternates = [slots[1].exerciseId, custom.id];
      state.customExercises = [...(state.customExercises || []), custom];
      localStorage.setItem("repforge_v1", JSON.stringify(state));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("repforge", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(state, "repforge_v1");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, CUSTOM_ALTERNATE);
    await alternating.page.reload({ waitUntil: "domcontentloaded" });
    await waitForAppBoot(alternating.page, { base: BASE });
    const withAlternates = (await state(alternating.page)).programMeta.programDefinition;
    const firstAlternates = (definition) => definition?.days.flatMap((day) => day.slots)[0]?.alternates;
    check(firstAlternates(withAlternates)?.[1] === CUSTOM_ALTERNATE.id, "the sender's slot carries a catalog and a custom alternate",
      firstAlternates(withAlternates));
    const alternateLink = await shareLink(alternating.page);
    check(alternateLink.link && alternateLink.link.split("#setup=")[1].length <= 3072,
      "a program with alternates shares in full within the limit", { length: alternateLink.link?.split("#setup=")[1]?.length, status: alternateLink.status });
    const alternateReceiver = await receive(browser, alternateLink.link);
    errors.push(alternateReceiver.errors);
    await startAndActivate(alternateReceiver.page);
    const receivedAlternates = await state(alternateReceiver.page);
    check(same(receivedAlternates.programMeta.programDefinition, withAlternates),
      "the link delivers the alternates unchanged", firstDifference(withAlternates, receivedAlternates.programMeta.programDefinition));
    check((receivedAlternates.customExercises || []).some((entry) => entry.id === CUSTOM_ALTERNATE.id && entry.name === CUSTOM_ALTERNATE.name),
      "the custom movement that is only an alternate arrives with it", receivedAlternates.customExercises);
    await alternateReceiver.context.close();
    await alternating.page.keyboard.press("Escape");
    await alternating.page.waitForSelector("#shareSetupSheet", { state: "hidden" });
    await alternating.page.click("#programEditToggle");
    await alternating.page.waitForSelector("#programEditorWrap:not(.is-hidden)");
    await alternating.page.locator("#programEditorWrap details.advanced > summary").click();
    const [alternateDownload] = await Promise.all([alternating.page.waitForEvent("download"), alternating.page.locator("#exportProgram").click()]);
    const alternateFile = await (await import("node:fs/promises")).readFile(await alternateDownload.path(), "utf8");
    const alternateJson = JSON.parse(alternateFile);
    check(same(alternateJson.definition, withAlternates) && alternateJson.customExercises.some((entry) => entry.id === CUSTOM_ALTERNATE.id),
      "the program file carries the alternates and the custom movement they name", { custom: alternateJson.customExercises?.map((entry) => entry.id) });
    await alternating.context.close();
    const alternateImporter = await fresh(browser);
    errors.push(alternateImporter.errors);
    await alternateImporter.page.click("#firstRunImport");
    await alternateImporter.page.waitForSelector("#importProgram", { state: "attached" });
    await alternateImporter.page.setInputFiles("#importProgram", { name: "program.json", mimeType: "application/json", buffer: Buffer.from(alternateFile) });
    await alternateImporter.page.waitForSelector("#importReview.active", { timeout: 15000 });
    await alternateImporter.page.click("#importCommit");
    await alternateImporter.page.waitForSelector("#entryActivate", { timeout: 15000 });
    await alternateImporter.page.click("#entryActivate");
    await alternateImporter.page.waitForFunction(() => window.__repforgeWorkoutDraft.state()?.programMeta?.onboarded === true, undefined, { timeout: 20000 });
    const importedAlternates = await state(alternateImporter.page);
    check(same(importedAlternates.programMeta.programDefinition, withAlternates),
      "importing the file activates the alternates unchanged", firstDifference(withAlternates, importedAlternates.programMeta.programDefinition));
    check((importedAlternates.customExercises || []).some((entry) => entry.id === CUSTOM_ALTERNATE.id),
      "the imported program keeps the custom alternate's definition", importedAlternates.customExercises?.map((entry) => entry.id));
    await alternateImporter.context.close();

    // Plan 076 (owner option A): a program generated before the 073.5 bump -----
    const EN = JSON.parse(readFileSync(new URL("../i18n-en.json", import.meta.url), "utf8"));
    const preRelease = await fresh(browser);
    errors.push(preRelease.errors);
    await activateGenerated(preRelease.page, { asVersion: "073.4" });
    const waiting = await shareLink(preRelease.page);
    check(!waiting.link && waiting.status === EN["program.share_setup_next_block"],
      "an unedited 073.4 program says its link comes back with the next block", waiting);
    check(await preRelease.page.locator("#shareSetupFile:not(.hidden):not([disabled])").count() === 1,
      "and offers the program as a file meanwhile");
    await preRelease.context.close();
    const preReleaseEdited = await fresh(browser);
    errors.push(preReleaseEdited.errors);
    await activateGenerated(preReleaseEdited.page, { asVersion: "073.4", edit: true });
    const editedWaiting = await shareLink(preReleaseEdited.page);
    check(editedWaiting.status === EN["program.share_setup_too_large"],
      "an edited 073.4 program keeps the plain too-large copy, since its next block stays edited", editedWaiting);
    await preReleaseEdited.context.close();
    // A recipe link made by 073.4 asks the recipient to have it shared again.
    const oldLink = await (async () => {
      const maker = await fresh(browser);
      const link = await maker.page.evaluate(async () => {
        const catalog = window.RepForgeExerciseCatalog.snapshot();
        const mapped = window.RepForgeProgramEntryAdapter.programRequestFromAnswers({
          desiredResult: "muscle_growth", structuredExperience: "6_to_24m", daysPerWeek: 4, sessionMinutes: 60,
          environment: { kind: "commercial_gym" } }, catalog);
        const definition = window.RepForgeProgramCompiler.generateProgram(mapped.value, catalog, { asVersion: "073.4" }).value;
        const payload = { kind: "taurifer-shared-setup", version: 2, program: { name: "Before the update", definition },
          settings: { jumpPct: 2.5, minJump: 2.5, rirHigh: 2, hardRir: 4, restSec: 120, unit: "kg", lang: "en", rirMode: "numeric" }, language: "en" };
        const ids = new Set(window.RepForgeExerciseCatalog.snapshot().exercises.map((entry) => entry.id));
        const encoded = await window.RepForgeSharedSetup.encode(payload, { builtInIds: ids, catalogSnapshot: catalog,
          validateProgramDefinition: window.RepForgeProgramCompiler.validateProgramDefinition,
          generateProgram: (request, snapshot) => window.RepForgeProgramCompiler.generateProgram(request, snapshot, { asVersion: "073.4" }),
          generatorVersion: "073.4" });
        return encoded.ok && encoded.form === "recipe" ? `${location.origin}${location.pathname}#setup=${encoded.value}` : null;
      });
      await maker.context.close();
      return link;
    })();
    check(!!oldLink, "a 073.4 recipe link is built as 073.4 made it");
    const recipient = await receive(browser, oldLink);
    errors.push(recipient.errors);
    await recipient.page.waitForSelector("#firstRunSharedError:not(.hidden)", { timeout: 15000 });
    check((await recipient.page.locator("#firstRunSharedError").innerText()).trim() === EN["setup.shared.outdated"],
      "the recipient is asked to have the program shared again", await recipient.page.locator("#firstRunSharedError").innerText());
    await recipient.context.close();

    // #527: an edited generated program travels as its recipe plus its edits ---
    const patcher = await fresh(browser);
    errors.push(patcher.errors);
    await activateGenerated(patcher.page, { edit: true });
    const patchLink = await shareLink(patcher.page);
    check(!!patchLink.link && /#setup=v5\./.test(patchLink.link), "an edited current program gets a v5 link (its recipe plus the edit)", patchLink);
    const patchEvents = await shareEvents(patcher.page);
    check(patchEvents.length === 1 && patchEvents[0].action === "link_ready" && patchEvents[0].program_kind === "generated_edited"
      && patchEvents[0].form === "recipe", "the link reports an edited generated program by recipe, the frozen event's only such pair", patchEvents);
    const patchedDefinition = (await state(patcher.page)).programMeta.programDefinition;
    await patcher.context.close();
    if (patchLink.link) {
      const patchRecipient = await receive(browser, patchLink.link);
      errors.push(patchRecipient.errors);
      await startAndActivate(patchRecipient.page);
      const patchReceived = (await state(patchRecipient.page)).programMeta.programDefinition;
      check(same(patchReceived, patchedDefinition), "the recipient activates the edited program exactly, edit included",
        firstDifference(patchedDefinition, patchReceived));
      await patchRecipient.context.close();
    }

    // A program no link form can carry is refused whole -------------------------
    // An edited program made before the 073.5 bump: its recipe no longer regenerates, so recipe plus edits cannot carry
    // it either, and its full definition is too large.
    const edited = await fresh(browser);
    errors.push(edited.errors);
    await activateGenerated(edited.page, { asVersion: "073.4", edit: true });
    const tooLarge = await shareLink(edited.page);
    check(!tooLarge.link && /too large|too long|grande|longo/i.test(tooLarge.status),
      "an edited generated program too large for a link is refused, not truncated", tooLarge);
    const offered = await edited.page.evaluate(() => ({
      file: !!document.querySelector("#shareSetupFile:not(.hidden):not([disabled])"),
      copy: !document.querySelector("#shareSetupCopy")?.classList.contains("hidden"),
      share: !document.querySelector("#shareSetupShare")?.classList.contains("hidden"),
      linkIntro: !document.querySelector("#shareSetupBody")?.classList.contains("hidden"),
      status: document.querySelector("#shareSetupStatus")?.textContent?.trim() || "",
    }));
    check(offered.file && !offered.copy && !offered.share && !offered.linkIntro && /file|arquivo/i.test(offered.status),
      "a refused link offers the program as a file instead, and no link actions or link instructions", offered);
    const refusedEvents = await shareEvents(edited.page);
    check(refusedEvents.length === 1 && refusedEvents[0].action === "link_refused" && refusedEvents[0].program_kind === "generated_edited" &&
      refusedEvents[0].form === "full" && ["over_2x", "over_4x"].includes(refusedEvents[0].size_vs_limit),
      "a refused link reports an edited generated program and how far over the limit it is", refusedEvents);
    const editedDefinition = (await state(edited.page)).programMeta.programDefinition;
    if (offered.file) {
      const [fileDownload] = await Promise.all([edited.page.waitForEvent("download"), edited.page.locator("#shareSetupFile").click()]);
      const sharedFile = JSON.parse(await (await import("node:fs/promises")).readFile(await fileDownload.path(), "utf8"));
      check(sharedFile.kind === "taurifer-program" && sharedFile.version === 4 && same(sharedFile.definition, editedDefinition),
        "the shared file carries the edited program's canonical definition", firstDifference(editedDefinition, sharedFile.definition));
      const fileEvents = await shareEvents(edited.page);
      check(fileEvents.at(-1)?.action === "file_shared" && fileEvents.at(-1)?.program_kind === "generated_edited",
        "sharing the file is reported as the fallback taken", fileEvents);
      const recipient = await fresh(browser);
      errors.push(recipient.errors);
      const imported = await recipient.page.evaluate((text) => window.__repforgeParseProgramSource(text, "program.json"), JSON.stringify(sharedFile));
      check(same(imported?.definition, editedDefinition),
        "another device's Import reads the shared file back as the same program", firstDifference(editedDefinition, imported?.definition));
      await recipient.context.close();

      // Share outcomes (#825): a closed share sheet (AbortError) downloads nothing; a share the browser refuses
      // (NotAllowedError) still falls back to a download.
      const stubShare = (mode) => edited.page.evaluate((mode) => {
        window.__fileShareProbe = { downloads: 0, shares: 0 };
        if (!window.__fileShareProbeInstalled) {
          window.__fileShareProbeInstalled = true;
          const create = URL.createObjectURL.bind(URL);
          URL.createObjectURL = (blob) => { if (blob?.type === "application/json") window.__fileShareProbe.downloads++; return create(blob); };
        }
        Object.defineProperty(navigator, "canShare", { configurable: true, value: (data) => Array.isArray(data?.files) });
        Object.defineProperty(navigator, "share", { configurable: true, value: () => {
          window.__fileShareProbe.shares++;
          return Promise.reject(new DOMException("stub", mode));
        } });
      }, mode);
      const shareFileOnce = async (expectDownload = false) => {
        await edited.page.locator("#shareSetupFile").click();
        await edited.page.waitForFunction(
          (wantDownload) => window.__fileShareProbe?.shares === 1 && (!wantDownload || window.__fileShareProbe?.downloads === 1),
          expectDownload,
          { timeout: 5000 }
        );
        await edited.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return edited.page.evaluate(() => ({ ...window.__fileShareProbe }));
      };
      await stubShare("AbortError");
      let fileProbe = await shareFileOnce(false);
      check(fileProbe.shares === 1 && fileProbe.downloads === 0, "a closed share sheet downloads no program file", fileProbe);
      await stubShare("NotAllowedError");
      fileProbe = await shareFileOnce(true);
      check(fileProbe.shares === 1 && fileProbe.downloads === 1, "a share the browser refuses falls back to downloading the program file", fileProbe);
    }
    await edited.context.close();

    // A legacy link is refused and writes nothing ------------------------------
    const legacy = await fresh(browser);
    errors.push(legacy.errors);
    const before = await legacy.page.evaluate(() => localStorage.getItem("repforge_v1"));
    await legacy.page.goto(`${BASE}#setup=v3.H4sIAAAAAAAAA6tWKkktLlGyUlAqS8wpTVWqBQDEn8qkEQAAAA`, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(legacy.page, { base: BASE });
    const refused = await legacy.page.evaluate(() => ({ status: window.__repforgeSharedSetup.status,
      error: document.querySelector("#firstRunSharedError")?.textContent?.trim() || "",
      stored: localStorage.getItem("repforge_v1") }));
    check(refused.status === "unsupported" || refused.status === "invalid", "a legacy setup link is refused", refused.status);
    check(!!refused.error && JSON.parse(refused.stored || "{}")?.programMeta?.onboarded !== true,
      "the refusal is explained and no program is written", { error: refused.error, before: !!before });
    await legacy.context.close();

    await shareRaceProof(browser, errors);
    await largeTextSheetProof(browser, errors);

    check(errors.flat().length === 0, "no page errors while sharing", errors.flat());
  } catch (error) {
    failures.push(String(error?.stack || error));
    console.error(error?.stack || error);
  } finally {
    await browser.close();
  }
  finish();
}

await main();
