#!/usr/bin/env node
import { selectEntryRoute } from "./browser.mjs";
/**
 * Free-form program import: the paste door of the import route.
 *
 * A lifter who already has a program usually has it as a coach's message or a
 * note, not as a Taurifer file. That program is converted by the assistant
 * they already have on their phone: Taurifer writes the prompt around what was
 * pasted, the lifter taps ChatGPT or Claude, and the reply comes back through
 * the same review a file goes through.
 *
 * What this pins down is the part that can go quietly wrong:
 *   - nothing leaves the device by itself — the links are inert until the
 *     lifter has pasted something, and the pasted text is never persisted;
 *   - the link carries the prompt Taurifer wrote, in the reader's language;
 *   - a chat reply is prose around the answer as often as it is the answer,
 *     and the fenced block inside it still has to import;
 *   - a reply that is not a program is refused with an explanation rather
 *     than half-imported;
 *   - the reviewed rows are the ordinary import review, so activation stays
 *     the same explicit step it is for a file.
 *
 * Run: node test/program-freeform-import.mjs   (requires the app served over HTTP)
 */
import { pathToFileURL } from "url";
import { launchChromium, waitForAppBoot } from "./browser.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT, UI_KEY, STATE_WRITE_LOCK } from "./lib/storage-names.mjs";
import { holdLock } from "./lib/locks.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const SETUP_DRAFT = "repforge_program_setup_draft_v1";

const results = { passed: 0, failed: 0 };
function assert(cond, name, detail) {
  if (cond) { results.passed++; console.log(`  ✓ ${name}`); }
  else { results.failed++; console.log(`  ✗ ${name}`); if (detail != null) console.log(`    ${detail}`); }
}

const PASTED = [
  "Push A",
  "Bench press 4x6-8",
  "Overhead press 3x8-10",
  "",
  "Pull A",
  "Barbell row 4x6-10",
  "Contact: source-owner@example.test TAURIFER_SOURCE_SENTINEL",
].join("\n");

/* What an assistant actually sends back: a sentence, a fenced block, and an
   offer to keep going. Only the middle of it is the program. */
const REPLY = [
  "Sure! Here is your program in the requested format:",
  "",
  "```json",
  '{"version":3,"meta":{"name":"Coach split","private_reply":"TAURIFER_REPLY_SENTINEL"},"exercises":[',
  ' {"day":"Push A","order":1,"name":"Barbell bench press","sets":4,"min":6,"max":8},',
  ' {"day":"Push A","order":2,"name":"Overhead press","sets":3,"min":8,"max":10},',
  ' {"day":"Pull A","order":1,"name":"Barbell row","sets":4,"min":6,"max":10}],"notImported":["supersets","tempo","tempo","other_notes","unknown TAURIFER_UNKNOWN_CONCEPT_SENTINEL"]}',
  "```",
  "",
  "Let me know if you want a fourth day!",
].join("\n");

async function switchDoorWhilePrefsHeld(page, trigger, destination) {
  const doorPrefHold = await holdLock(page, STATE_WRITE_LOCK);
  try {
    await page.click(trigger);
    await page.waitForSelector(destination, { timeout: 20000 });
    assert(await page.locator(trigger).count() === 0,
      "switching doors removes its triggering control before the held preference write can finish");
  } finally {
    await doorPrefHold.release();
  }

}

async function reset(page) {
  await page.evaluate(async ({ k, d, setup, ui }) => {
    try { window.closeOnboarding?.(); } catch {}
    try { window.closeFirstRun?.(); } catch {}
    try { await window.__repforgeStorage?.flush?.(); } catch {}
    try { await window.__repforgeOnboarding?.clearDraft?.(); } catch {}
    try { await window.__repforgeStorage?.flush?.(); } catch {}
    for (const key of [k, d, setup, ui]) localStorage.removeItem(key);
    localStorage.clear();
    sessionStorage.clear();
    await new Promise((res) => {
      const req = indexedDB.deleteDatabase("repforge");
      req.onsuccess = () => res();
      req.onerror = () => res();
      req.onblocked = () => res();
    });
  }, { k: KEY, d: DRAFT, setup: SETUP_DRAFT, ui: UI_KEY });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForAppBoot(page);
  await page.evaluate(({ setup }) => {
    try { localStorage.removeItem(setup); } catch {}
  }, { setup: SETUP_DRAFT });
  await page.waitForSelector("#firstRun:not(.hidden)", { timeout: 20000 });
}

/** First run → hub → Import (the file door) → the paste door (Plan 072 S2: the
 *  hub no longer offers a freeform door directly; #entryFreeformSwitch on the
 *  file screen is the only way to it now). */
async function openFreeform(page) {
  await page.waitForSelector("#firstRunCreate", { timeout: 20000 });
  await page.click("#firstRunCreate");
  const restartBtn = page.locator("#entryResumeRestart");
  if (await restartBtn.isVisible({ timeout: 500 }).catch(() => false)) {
    await restartBtn.click();
  }
  await selectEntryRoute(page, "import");
  await page.waitForSelector("#entryImportPick", { timeout: 20000 });
  const doors = await page.evaluate(() => ({
    freeform: document.querySelectorAll("#entryFreeformSwitch").length,
    file: document.querySelectorAll("#entryImportPick").length,
  }));
  await page.click("#entryFreeformSwitch");
  await page.waitForSelector("#entryFreeformIn", { timeout: 20000 });
  return doors;
}

const nextFrames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

const linkState = (page) => page.evaluate(() => {
  const link = (app) => document.querySelector(`[data-freeform-app="${app}"]`);
  return {
    chatgpt: link("chatgpt")?.href || "",
    claude: link("claude")?.href || "",
    disabled: ["chatgpt", "claude"].map((app) => link(app)?.getAttribute("aria-disabled")),
    target: link("claude")?.target,
    rel: link("claude")?.rel || "",
    needsHidden: document.querySelector("#entryFreeformNeeds")?.hidden,
    copyDisabled: document.querySelector("#entryFreeformCopy")?.disabled,
    counter: document.querySelector("#entryFreeformCount")?.textContent || "",
  };
});

async function main() {
  const browser = await launchChromium();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let dialogAction = "accept", lastDialog = null;
  page.on("dialog", async (d) => {
    lastDialog = { type: d.type(), message: d.message() };
    if (dialogAction === "dismiss" && d.type() === "confirm") await d.dismiss();
    else await d.accept();
  });
  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(page);
    await reset(page);

    console.log("\nThe paste door");
    const doors = await openFreeform(page);
    assert(doors.freeform === 1 && doors.file === 1,
      "the file screen offers the file pick and the switch to the paste door", JSON.stringify(doors));

    const empty = await page.evaluate(() => ({
      needsHidden: document.querySelector("#entryFreeformNeeds")?.hidden,
      continueDisabled: document.querySelector("#entryFreeformContinue")?.disabled,
      counter: document.querySelector("#entryFreeformCount")?.textContent || "",
    }));
    assert(empty.continueDisabled === true && !empty.needsHidden,
      "with nothing pasted, continue is disabled and needs-input hint is visible",
      JSON.stringify(empty));

    await page.fill("#entryFreeformIn", PASTED);
    const filled = await page.evaluate(() => ({
      needsHidden: document.querySelector("#entryFreeformNeeds")?.hidden,
      continueDisabled: document.querySelector("#entryFreeformContinue")?.disabled,
      counter: document.querySelector("#entryFreeformCount")?.textContent || "",
    }));
    assert(filled.needsHidden === true && filled.continueDisabled === false,
      "pasting something enables continue and hides needs-input hint", JSON.stringify(filled));

    // Typing is the whole interaction on this screen: it must not cost the
    // caret, which a full re-render of the step would.
    await page.focus("#entryFreeformIn");
    await page.keyboard.type("!");
    const focused = await page.evaluate(() => ({
      id: document.activeElement?.id,
      counter: document.querySelector("#entryFreeformCount")?.textContent || "",
    }));
    assert(focused.id === "entryFreeformIn", "typing keeps the field and the caret", JSON.stringify(focused));
    assert(/\d/.test(focused.counter), "the character counter follows the field", focused.counter);

    // Advance to Stage 2: Open it in ChatGPT or Claude
    await page.click("#entryFreeformContinue");
    await page.waitForSelector(".entry__freeform-summary", { timeout: 20000 });
    const stage2 = await linkState(page);
    assert(stage2.chatgpt.startsWith("https://chatgpt.com/?q=")
      && stage2.claude.startsWith("https://claude.ai/new?q="),
      "each app is a prefilled link to its own composer",
      JSON.stringify({ chatgpt: stage2.chatgpt.slice(0, 40), claude: stage2.claude.slice(0, 40) }));
    const sent = decodeURIComponent(stage2.chatgpt.split("?q=")[1] || "");
    assert(sent.includes("Bench press 4x6-8") && sent.includes('"sets"') && sent.includes('"min"'),
      "the link carries the pasted program and the format Taurifer reads",
      sent.slice(0, 120));
    assert(stage2.target === "_blank" && /noopener/.test(stage2.rel),
      "the links leave the app deliberately and without an opener",
      JSON.stringify({ target: stage2.target, rel: stage2.rel }));

    console.log("\nNothing is sent or kept by itself");
    const stored = await page.evaluate(({ k, setup, ui }) => ({
      state: localStorage.getItem(k) || "",
      draft: localStorage.getItem(setup) || "",
      ui: localStorage.getItem(ui) || "",
      session: sessionStorage.getItem("repforge_freeform_session_v1"),
    }), { k: KEY, setup: SETUP_DRAFT, ui: UI_KEY });
    assert(![stored.state, stored.draft].some((value) => value.includes("Overhead press")),
      "the pasted program is never written to persistent storage",
      JSON.stringify({ state: stored.state.length, draft: stored.draft.length }));
    assert(JSON.parse(stored.ui || "{}").importSourceMode === "freeform",
      "only which door was used is remembered, as a device UI pref", stored.ui);
    assert(stored.session && JSON.parse(stored.session).stage === 2,
      "tab-scoped session storage tracks active stage during the flow");

    console.log("\nThe reply comes back through the import review");
    // Advance to Stage 3: Paste the assistant's reply
    await page.click("#entryFreeformCopy");
    await page.waitForSelector("#entryFreeformOut", { timeout: 20000 });
    assert(await page.locator("#entryFreeformOut").isVisible(), "copying advances to stage 3");
    await page.fill("#entryFreeformOut", REPLY);
    await page.evaluate(() => {
      const telemetry = window.RepForgeTelemetry;
      const original = telemetry.capture;
      window.__capturedTelemetryCalls = [];
      telemetry.capture = function(event, properties) {
        window.__capturedTelemetryCalls.push({event, properties});
        return original.call(this, event, properties);
      };
    });
    await page.click("#entryFreeformReview");
    await page.waitForSelector("#importReview.active", { timeout: 20000 });
    const review = await page.evaluate(() => ({
      rows: document.querySelectorAll("[data-imp-row]").length,
      text: document.querySelector("#importReview")?.innerText || "",
    }));
    assert(review.rows === 3, "prose around a fenced block still imports every exercise", String(review.rows));
    assert(review.text.includes("Barbell bench press") && review.text.includes("Barbell row"),
      "the review shows the names the reply used, not the library's");
    const telemetryCalls = await page.evaluate(() => window.__capturedTelemetryCalls || []);
    const measuredCategories = telemetryCalls
      .filter(call => call.event === "program_import_unsupported_concept")
      .map(call => call.properties?.category);
    assert(JSON.stringify(measuredCategories) === JSON.stringify(["supersets", "tempo"]),
      "parsed sidecar emits one event per distinct recognized concept", JSON.stringify(measuredCategories));
    const telemetryJson = JSON.stringify(telemetryCalls);
    assert(!/source-owner@example\.test|TAURIFER_SOURCE_SENTINEL|TAURIFER_REPLY_SENTINEL|TAURIFER_UNKNOWN_CONCEPT_SENTINEL|Barbell bench press|Coach split/.test(telemetryJson),
      "measurement excludes source, exercise, reply, unknown sidecar, and personal sentinels", telemetryJson);
    assert(!telemetryCalls.some(call => call.event === "program_import_unsupported_concept" && call.properties?.category === "other_notes"),
      "the existing display-only other_notes category is not measured");

    // The row leads with its shortlist and keeps the escape hatches behind a
    // disclosure, so resolving one means taking a candidate or opening that.
    while (await page.locator("#importCommit").isDisabled()) {
      const pick = page.locator('[data-imp-act="pick"]').first();
      if (await pick.count()) { await pick.click(); continue; }
      const more = page.locator(".improw.is-open .improw__more summary").first();
      if (await more.count()) await more.click();
      const raw = page.locator('[data-imp-act="raw"]').first();
      if (await raw.count()) await raw.click();
      else { await page.locator('[data-imp-act="link"]').first().click(); }
    }
    await page.click("#importCommit");
    await page.waitForSelector("#onboarding.active #entryActivate", { timeout: 20000 });
    const staged = await page.evaluate(({ k }) => ({
      preview: document.querySelector("#onbBody")?.innerText || "",
      program: (JSON.parse(localStorage.getItem(k) || "{}").program || []).length,
    }), { k: KEY });
    assert(staged.preview.includes("Coach split"), "the name in the reply reaches the preview");
    assert(staged.program === 0,
      "a converted program is a candidate: nothing is active until it is activated",
      String(staged.program));
    // The reviewed reply becomes a canonical Build definition over the catalog
    // movements the review linked, so the common preview can activate it.
    const candidate = await page.evaluate(() => {
      const preview = window.__repforgeOnboarding.entry()?.result?.preview;
      const catalogIds = new Set(window.__repforgeExerciseLibrary.map((entry) => entry.id));
      const slots = (preview?.programDefinition?.days || []).flatMap((day) => day.slots || []);
      return {
        slotIds: slots.map((slot) => slot.exerciseId),
        allCatalog: slots.length > 0 && slots.every((slot) => catalogIds.has(slot.exerciseId)),
        rowsLinked: (preview?.program || []).map((row) => row.libraryId),
        activateEnabled: !document.querySelector("#entryActivate")?.disabled,
      };
    });
    assert(candidate.slotIds.length === 3 && candidate.allCatalog &&
      JSON.stringify(candidate.rowsLinked) === JSON.stringify(candidate.slotIds),
      "the reviewed reply is a canonical program over catalog movements", JSON.stringify(candidate));
    assert(candidate.activateEnabled, "the converted program is ready to activate from the common preview",
      JSON.stringify(candidate));
    const sessionCleared = await page.evaluate(() => sessionStorage.getItem("repforge_freeform_session_v1"));
    assert(sessionCleared === null, "session storage is cleared on transition to review");

    console.log("\nA reply that is not a program");
    await page.click("#onbBack");
    await page.waitForSelector("#entryFreeformIn", { timeout: 20000 });
    assert(await page.locator("#entryFreeformIn").isVisible(),
      "Back from the preview returns to the door the import came through");
    await page.fill("#entryFreeformIn", PASTED);
    await page.click("#entryFreeformContinue");
    await page.waitForSelector("#entryFreeformCopy", { timeout: 20000 });
    await page.click("#entryFreeformCopy");
    await page.waitForSelector("#entryFreeformOut", { timeout: 20000 });
    await page.fill("#entryFreeformOut", "I can't help with that, but here are some general tips!");
    await page.click("#entryFreeformReview");
    await page.waitForFunction(() => !!document.querySelector(".entry__notice--warn")
      && /program/i.test(document.querySelector("#toast")?.textContent || ""), undefined, { timeout: 10000 });
    const refused = await page.evaluate(() => ({
      toast: document.querySelector("#toast")?.textContent || "",
      reviewing: !!document.querySelector("#importReview.active"),
      hasNotice: !!document.querySelector(".entry__notice--warn"),
    }));
    assert(!refused.reviewing && /program/i.test(refused.toast),
      "an unusable reply is refused with an explanation, not half-imported",
      JSON.stringify(refused));
    assert(refused.hasNotice, "unreadable reply renders warning notice with repair and try another actions");

    // Test Try another assistant returns to Stage 2
    await page.click("#entryFreeformTryAnother");
    await page.waitForSelector(".entry__freeform-apps", { timeout: 20000 });
    assert(await page.locator(".entry__freeform-apps").isVisible(), "Try another assistant returns to stage 2");

    // Test Edit source returns to Stage 1
    await page.click("#entryFreeformEditSource");
    await page.waitForSelector("#entryFreeformIn", { timeout: 20000 });
    assert(await page.locator("#entryFreeformIn").isVisible(), "Edit source returns to stage 1");

    console.log("\nThe doors stay each other's neighbour");
    const trainingStateBeforeSwitch = await page.evaluate((key) => localStorage.getItem(key), KEY);
    const freeformSwitchSemantics = await page.locator("#entryFreeformFile").evaluate((button) => ({
      tag: button.tagName,
      pressed: button.hasAttribute("aria-pressed"),
      selected: button.hasAttribute("aria-selected"),
    }));
    assert(freeformSwitchSemantics.tag === "BUTTON" && !freeformSwitchSemantics.pressed && !freeformSwitchSemantics.selected,
      "the Freeform-to-File switch is a one-shot navigation button without selected ARIA state",
      JSON.stringify(freeformSwitchSemantics));
    const freeformSourceBeforeSwitch = await page.locator("#entryFreeformIn").inputValue();

    dialogAction = "dismiss";
    lastDialog = null;
    await page.click("#entryFreeformFile");
    await nextFrames(page);
    const dismissedSwitch = await page.evaluate(() => ({
      mode: JSON.parse(localStorage.getItem("repforge_ui_v1") || "{}").importSourceMode,
      route: document.querySelector("#onbBody")?.classList.contains("entry-route--import"),
      source: document.querySelector("#entryFreeformIn")?.value || null,
      fileSwitch: !!document.querySelector("#entryFreeformFile"),
    }));
    assert(lastDialog?.type === "confirm" && dismissedSwitch.mode === "freeform" && dismissedSwitch.route &&
      dismissedSwitch.source === freeformSourceBeforeSwitch && dismissedSwitch.fileSwitch,
      "dismissing the staged-work confirmation keeps the Freeform subview and its source",
      JSON.stringify({ dialog: lastDialog, state: dismissedSwitch }));
    assert(await page.evaluate((key) => localStorage.getItem(key), KEY) === trainingStateBeforeSwitch,
      "dismissing a source switch leaves committed training state unchanged");

    dialogAction = "accept";
    lastDialog = null;
    await switchDoorWhilePrefsHeld(page, "#entryFreeformFile", "#entryImportPick");
    const switchedToFile = await page.evaluate(() => ({
      mode: JSON.parse(localStorage.getItem("repforge_ui_v1") || "{}").importSourceMode,
      route: document.querySelector("#onbBody")?.classList.contains("entry-route--import"),
      pick: !!document.querySelector("#entryImportPick"),
      trigger: !!document.querySelector("#entryFreeformFile"),
    }));
    assert(lastDialog?.type === "confirm" && switchedToFile.mode === "file" && switchedToFile.route &&
      switchedToFile.pick && !switchedToFile.trigger,
      "accepting the confirmation switches to File and removes the triggering Freeform control",
      JSON.stringify({ dialog: lastDialog, state: switchedToFile }));

    const fileSwitchSemantics = await page.locator("#entryFreeformSwitch").evaluate((button) => ({
      tag: button.tagName,
      pressed: button.hasAttribute("aria-pressed"),
      selected: button.hasAttribute("aria-selected"),
    }));
    assert(fileSwitchSemantics.tag === "BUTTON" && !fileSwitchSemantics.pressed && !fileSwitchSemantics.selected,
      "the File-to-Freeform switch is a one-shot navigation button without selected ARIA state",
      JSON.stringify(fileSwitchSemantics));
    lastDialog = null;
    await switchDoorWhilePrefsHeld(page, "#entryFreeformSwitch", "#entryFreeformIn");
    const switchedToFreeform = await page.evaluate(() => ({
      mode: JSON.parse(localStorage.getItem("repforge_ui_v1") || "{}").importSourceMode,
      route: document.querySelector("#onbBody")?.classList.contains("entry-route--import"),
      input: !!document.querySelector("#entryFreeformIn"),
      trigger: !!document.querySelector("#entryFreeformSwitch"),
    }));
    assert(!lastDialog && switchedToFreeform.mode === "freeform" && switchedToFreeform.route &&
      switchedToFreeform.input && !switchedToFreeform.trigger,
      "switching to Freeform stays on Import, updates UI route context, and removes the triggering File control",
      JSON.stringify({ dialog: lastDialog, state: switchedToFreeform }));
    assert(await page.evaluate((key) => localStorage.getItem(key), KEY) === trainingStateBeforeSwitch,
      "switching between File and Freeform leaves committed training state unchanged");

    await reset(page);
    await page.waitForSelector("#firstRunCreate", { timeout: 20000 });
    await page.click("#firstRunCreate");
    const restartBtn = page.locator("#entryResumeRestart");
    if (await restartBtn.isVisible({ timeout: 500 }).catch(() => false)) {
      await restartBtn.click();
    }
    await selectEntryRoute(page, "import");
    await page.waitForSelector("#entryImportPick", { timeout: 20000 });
    assert(await page.locator("#entryImportPick").isVisible(),
      "the Import card opens the file door its caption describes");
    // Plan 072 §7: the first Import screen offers the prototype's two choices,
    // each with its explanation, and keeps the Build escape (owner, 2026-10-13).
    const firstScreen = await page.evaluate(() => {
      const read = (selector) => {
        const node = document.querySelector(selector);
        return node ? {
          title: node.querySelector(".radio-card__title")?.textContent?.trim() || null,
          cap: node.querySelector(".radio-card__cap")?.textContent?.trim() || null,
          tag: node.tagName,
          role: node.getAttribute("role"),
        } : null;
      };
      return {
        lede: document.querySelector("#onbBody .onb__explain")?.textContent?.trim() || null,
        file: read("#entryImportPick"),
        paste: read("#entryFreeformSwitch"),
        writeOwn: !!document.querySelector("#entryWriteOwn"),
      };
    });
    const lang = await page.evaluate(() => window.RepForgeI18n?.getLang?.() || "en");
    const IMPORT_COPY = {
      en: { lede: "Choose a Taurifer program file or paste a program from anywhere. You review every exercise before you activate it.",
        file: ["Choose file", "A Taurifer file from another device"], paste: ["Paste a program", "Text from a spreadsheet, an app or an assistant"] },
      pt: { lede: "Escolha um arquivo de treino do Taurifer ou cole um treino de qualquer lugar. Você revisa cada exercício antes de ativar.",
        file: ["Escolher arquivo", "Um arquivo do Taurifer de outro dispositivo"], paste: ["Colar um treino", "Texto de uma planilha, de um app ou de um assistente"] },
    }[lang];
    assert(firstScreen.lede === IMPORT_COPY.lede &&
      firstScreen.file?.title === IMPORT_COPY.file[0] && firstScreen.file?.cap === IMPORT_COPY.file[1] &&
      firstScreen.paste?.title === IMPORT_COPY.paste[0] && firstScreen.paste?.cap === IMPORT_COPY.paste[1] &&
      firstScreen.file?.tag === "BUTTON" && firstScreen.paste?.tag === "BUTTON" &&
      firstScreen.file?.role === null && firstScreen.paste?.role === null && firstScreen.writeOwn,
    "the first Import screen offers file and paste with their explanations and keeps the Build escape",
    JSON.stringify(firstScreen));
    await page.evaluate(async () => {
      try { await window.__repforgeStorage?.flush?.(); } catch {}
    });

    console.log("\nFirst-run gate enters copy and paste as the primary BYOP door without opening file picker");
    await reset(page);
    await page.waitForSelector("#firstRunImport", { timeout: 20000 });
    await page.evaluate(() => {
      window.__filePickerClicked = false;
      document.querySelector("#importProgram")?.addEventListener("click", () => {
        window.__filePickerClicked = true;
      });
    });
    await page.click("#firstRunImport");
    await page.waitForSelector("#entryFreeformIn", { timeout: 20000 });
    assert(await page.locator("#entryFreeformIn").isVisible(),
      "first-run Import lands on the copy-and-paste door");
    const filePickerClicked = await page.evaluate(() => window.__filePickerClicked);
    assert(!filePickerClicked,
      "first-run Import does not automatically open the system file picker");
    assert(await page.locator("#entryFreeformFile").isVisible(),
      "file import is available via switch button");
    await page.evaluate(async () => {
      try { await window.__repforgeStorage?.flush?.(); } catch {}
    });

    console.log("\nLong-prompt path: two-tap form with clipboard confirmation");
    await reset(page);
    await openFreeform(page);
    const LONG_PROGRAM = "Day 1\n" + Array.from({length: 60}, (_, i) => `Exercise ${i + 1} with a descriptive name and long notes about technique 3x10-12`).join("\n");
    await page.fill("#entryFreeformIn", LONG_PROGRAM);
    await page.click("#entryFreeformContinue");
    await page.waitForSelector('[data-freeform-app="chatgpt"]', { timeout: 20000 });

    const longState = await page.evaluate(() => {
      const btn = document.querySelector('[data-freeform-app="chatgpt"]');
      return {
        tagName: btn?.tagName,
        isLong: btn?.dataset.freeformLong === "true",
        href: btn?.getAttribute("href"),
        text: btn?.textContent || "",
      };
    });
    assert(longState.tagName === "BUTTON" && longState.isLong && !longState.href,
      "long prompt renders as a copy button rather than a direct anchor", JSON.stringify(longState));

    // Branch 1: Copy failure -> stays in Taurifer, nothing navigates
    await page.evaluate(() => {
      window.__originalClipboard = navigator.clipboard.writeText;
      navigator.clipboard.writeText = () => Promise.reject(new Error("clipboard denied"));
      document.execCommand = () => false;
    });
    await page.click('[data-freeform-app="chatgpt"]');
    const failedState = await page.evaluate(() => {
      const btn = document.querySelector('[data-freeform-app="chatgpt"]');
      return {
        tagName: btn?.tagName,
        href: btn?.getAttribute("href"),
      };
    });
    assert(failedState.tagName === "BUTTON" && !failedState.href,
      "when clipboard copy fails, nothing navigates and the button stays a button");

    // Branch 2: Copy success -> reveals anchor pointing to provider base URL
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.resolve();
    });
    await page.click('[data-freeform-app="chatgpt"]');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-freeform-app="chatgpt"]');
      return el && el.tagName === "A";
    });
    const copiedState = await page.evaluate(() => {
      const a = document.querySelector('[data-freeform-app="chatgpt"]');
      return {
        tagName: a?.tagName,
        isCopied: a?.dataset.freeformCopied === "true",
        href: a?.href || "",
        target: a?.target,
        text: a?.textContent || "",
      };
    });
    assert(copiedState.tagName === "A" && copiedState.isCopied && copiedState.href === "https://chatgpt.com/" && copiedState.target === "_blank",
      "when copy succeeds, button is replaced by direct anchor to assistant base URL", JSON.stringify(copiedState));
    assert(copiedState.text.includes("prompt copied") || copiedState.text.includes("copiado"),
      "revealed anchor indicates prompt is already copied on the clipboard", copiedState.text);

    // Return to Stage 1 and edit input to reset copied state
    await page.click("#entryFreeformEditSource");
    await page.waitForSelector("#entryFreeformIn", { timeout: 20000 });
    await page.focus("#entryFreeformIn");
    await page.keyboard.type(" ");
    await page.click("#entryFreeformContinue");
    await page.waitForSelector('[data-freeform-app="chatgpt"]', { timeout: 20000 });
    const invalidatedState = await page.evaluate(() => {
      const btn = document.querySelector('[data-freeform-app="chatgpt"]');
      return {
        tagName: btn?.tagName,
        isLong: btn?.dataset.freeformLong === "true",
      };
    });
    assert(invalidatedState.tagName === "BUTTON" && invalidatedState.isLong,
      "editing the prompt invalidates previous copy and restores the first tap button");

    console.log("\nThe prompt contract: strict transcription without contradiction");
    await reset(page);
    await page.evaluate(() => window.RepForgeI18n.setLang("en"));
    await openFreeform(page);
    await page.fill("#entryFreeformIn", PASTED);
    await page.click("#entryFreeformContinue");
    await page.waitForSelector('[data-freeform-app="claude"]', { timeout: 20000 });
    const enPrompt = await page.evaluate(() =>
      decodeURIComponent((document.querySelector('[data-freeform-app="claude"]')?.href || "").split("?q=")[1] || "")
    );
    assert(!/closest sensible/i.test(enPrompt),
      "prompt does not instruct the assistant to choose closest sensible numbers");
    assert(!/choose the closest/i.test(enPrompt),
      "prompt does not license invention of missing numbers");
    assert(/Preserve exercise selection/i.test(enPrompt),
      "prompt requires strict preservation of exercise names, order and days");
    assert(/missing/i.test(enPrompt) && /notImported/i.test(enPrompt),
      "prompt specifies missing and notImported sidecars");
    assert(enPrompt.includes("```json") && !/no code fences/i.test(enPrompt),
      "the assistant prompt requests a copyable JSON code block");
    assert(/"englishName"/.test(enPrompt) && /never replaces "name"/i.test(enPrompt),
      "prompt asks for the usual English gym name beside the source's own, never instead of it");

    console.log("\nThe English name travels with a reply as a matching hint only");
    const english = await page.evaluate(() => {
      const freeform = window.__repforgeFreeform;
      const row = (extra) => ({ day: "A", order: 1, name: "Panturrilha em pé no Smith", ...extra });
      const complete = (extra) => freeform.parseReply(JSON.stringify({ version: 3, meta: { name: "Coach" },
        exercises: [row({ sets: 3, min: 10, max: 12, ...extra })] }))?.exercises?.[0];
      const gap = freeform.parseReply(JSON.stringify({ version: 3, meta: { name: "Coach" },
        exercises: [row({ englishName: "  Standing Smith machine calf raise  ", sets: 3 })] }));
      const assembled = window.__repforgeParseProgramSource(freeform.assembleDocument(gap, { "0::reps": "10-12" }));
      return {
        kept: complete({ englishName: "  Standing Smith machine calf raise  " })?.englishName,
        oversized: "englishName" in (complete({ englishName: "x".repeat(121) }) || {}),
        malformed: "englishName" in (complete({ englishName: 42 }) || {}),
        malformedRowStillImports: complete({ englishName: 42 })?.name,
        gapKept: gap?.exercises?.[0]?.englishName,
        assembledKept: assembled?.exercises?.[0]?.englishName,
      };
    });
    assert(english.kept === "Standing Smith machine calf raise",
      "a complete reply keeps the trimmed English name on its row", JSON.stringify(english));
    assert(!english.oversized && !english.malformed && english.malformedRowStillImports === "Panturrilha em pé no Smith",
      "an oversized or non-text English name is dropped without refusing the row", JSON.stringify(english));
    assert(english.gapKept === "Standing Smith machine calf raise" && english.assembledKept === "Standing Smith machine calf raise",
      "a reply with gaps keeps the English name through gap completion", JSON.stringify(english));

    console.log("\nThe reply envelope and gap reader (Pass 1 fast path and Pass 2 gap reader)");
    const step3Results = await page.evaluate(() => {
      const freeform = window.__repforgeFreeform;
      const parseSource = window.__repforgeParseProgramSource;

      // 1. Fast path: complete program with notImported
      const completeEnvelope = JSON.stringify({
        version: 3,
        meta: { name: "Upper Lower" },
        exercises: [
          { day: "Upper", order: 1, name: "Bench press", sets: 3, min: 8, max: 12 },
          { day: "Upper", order: 2, name: "Barbell row", sets: 3, min: 8, max: 12 },
        ],
        missing: [],
        notImported: ["rest_times", "tempo", "other_notes", "unrecognized_garbage"]
      });
      const parsedComplete = freeform.parseReply(completeEnvelope);
      const normalEnvelope = JSON.stringify({version:3,meta:{name:"Ordinary import"},
        exercises:[{day:"A",order:1,name:"Bench press",sets:3,min:8,max:12}]});
      const normalImport = freeform.parseReply(normalEnvelope);
      const normalBaseline = parseSource(normalEnvelope);
      const allCategories = ["supersets", "rest_times", "rir_rpe", "tempo", "warmups", "cardio", "progression_rules", "deload"];
      const categoryChecks = allCategories.map(category => freeform.parseReply(JSON.stringify({
        version: 3, meta: { name: "Safe" },
        exercises: [{ day: "A", order: 1, name: "Bench press", sets: 3, min: 8, max: 12 }],
        notImported: [category],
      }))?.notImported);
      const repeated = freeform.parseReply(JSON.stringify({version:3,meta:{name:"Safe"},
        exercises:[{day:"A",order:1,name:"Bench press",sets:3,min:8,max:12}],
        notImported:["tempo","tempo","supersets","supersets"]}));
      const unknownOnly = freeform.parseReply(JSON.stringify({version:3,meta:{name:"Safe"},
        exercises:[{day:"A",order:1,name:"Bench press",sets:3,min:8,max:12}],
        notImported:["TAURIFER_PRIVATE_UNKNOWN_SENTINEL"]}));
      const malformedSidecars = [null, "tempo", {}, [null, 4, {category:"tempo"}]].map(sidecar =>
        freeform.parseReply(JSON.stringify({version:3,meta:{name:"Safe"},
          exercises:[{day:"A",order:1,name:"Bench press",sets:3,min:8,max:12}],
          notImported:sidecar}))?.notImported);

      // 2. Gap path: missing reps and missing sets with missing sidecar
      const gapEnvelope = JSON.stringify({
        version: 3,
        meta: { name: "Push Pull" },
        exercises: [
          { day: "Push", order: 1, name: "Bench press", sets: 4, min: 6, max: 8 },
          { day: "Push", order: 2, name: "Cable flyes", sets: 3 }, // missing reps
          { day: "Pull", order: 1, name: "Lat pulldown", min: 10, max: 12 } // missing sets
        ],
        missing: [
          { day: "Push", order: 2, field: "reps" },
          { day: "Pull", order: 1, field: "sets" }
        ],
        notImported: ["rir_rpe", "supersets"]
      });
      const parsedGaps = freeform.parseReply(gapEnvelope);

      // 3. Assemble document from gaps
      const gapAnswers = {
        "1::reps": "12-15",
        "2::sets": "4"
      };
      const assembledDoc = freeform.assembleDocument(parsedGaps, gapAnswers);
      const reParsed = parseSource(assembledDoc);

      // 4. Invalid envelope: non-numeric requirement violated (empty exercise name)
      const invalidEnvelope = JSON.stringify({
        version: 3,
        meta: { name: "Broken" },
        exercises: [
          { day: "Push", order: 1, name: "", sets: 3, min: 10, max: 10 }
        ]
      });
      const parsedInvalid = freeform.parseReply(invalidEnvelope);
      const malformedBracket = completeEnvelope.replace('"exercises":[', '"exercises": ' + String.fromCharCode(92) + '[');
      const parsedMalformedBracket = freeform.parseReply(malformedBracket);
      const parsedTruncated = freeform.parseReply(completeEnvelope.slice(0, -9));

      // 5. Mixed explicit/omitted order where the numbered row is itself a gap.
      const collisionEnvelope = JSON.stringify({
        version: 3,
        meta: { name: "Collide" },
        exercises: [
          { day: "Push", order: 1, name: "Bench press", min: 6, max: 8 },
          { day: "Push", name: "Cable flyes", min: 10, max: 12 }
        ]
      });
      const parsedCollision = freeform.parseReply(collisionEnvelope);
      const collisionDoc = freeform.assembleDocument(parsedCollision,
        { "0::sets": "5", "1::sets": "2" });
      const collisionParsed = parseSource(collisionDoc);

      return {
        categoryOrder: allCategories,
        normalImport: {
          status: normalImport?.status,
          notImported: normalImport?.notImported,
          exercises: normalImport?.exercises?.map(({day,order,name,sets,min,max}) => ({day,order,name,sets,min,max})),
          baseline: normalBaseline?.exercises?.map(({day,order,name,sets,min,max}) => ({day,order,name,sets,min,max})),
        },
        collision: {
          keys: parsedCollision?.gaps?.map(g => g.key),
          sets: collisionParsed?.exercises?.map(e => e.sets),
        },
        parsedComplete: {
          status: parsedComplete?.status,
          exercisesCount: parsedComplete?.exercises?.length,
          notImported: parsedComplete?.notImported,
        },
        categoryChecks,
        repeated: repeated?.notImported,
        unknownOnly: unknownOnly?.notImported,
        malformedSidecars,
        parsedGaps: {
          status: parsedGaps?.status,
          gapsCount: parsedGaps?.gaps?.length,
          gaps: parsedGaps?.gaps?.map(g => ({ key: g.key, field: g.field, day: g.day, name: g.name })),
          notImported: parsedGaps?.notImported,
        },
        assembled: {
          hasDoc: !!assembledDoc,
          reParsedCount: reParsed?.exercises?.length,
          reParsedFormat: reParsed?.format,
          reParsedRows: reParsed?.exercises?.map(e => ({ name: e.name, sets: e.sets, min: e.min, max: e.max })),
        },
        parsedInvalid: {
          status: parsedInvalid?.status,
          reason: parsedInvalid?.reason,
        },
        parsedMalformedBracket: {
          status: parsedMalformedBracket?.status,
          reason: parsedMalformedBracket?.reason,
        },
        parsedTruncated: {
          status: parsedTruncated?.status,
          reason: parsedTruncated?.reason,
        }
      };
    });

    assert(JSON.stringify(step3Results.categoryChecks) === JSON.stringify(step3Results.categoryOrder.map(category => [category])),
      "each canonical unsupported concept is recognized individually");
    assert(step3Results.normalImport.status === "complete" &&
      JSON.stringify(step3Results.normalImport.notImported) === "[]" &&
      JSON.stringify(step3Results.normalImport.exercises) === JSON.stringify(step3Results.normalImport.baseline),
      "ordinary supported imports with no sidecar preserve the executable parser result", JSON.stringify(step3Results.normalImport));
    assert(JSON.stringify(step3Results.repeated) === JSON.stringify(["tempo", "tempo", "supersets", "supersets"]),
      "local sidecar disclosure keeps its existing source order and repeated values", JSON.stringify(step3Results.repeated));
    assert(JSON.stringify(step3Results.unknownOnly) === "[]",
      "unknown sidecar values remain unclassified", JSON.stringify(step3Results.unknownOnly));
    assert(JSON.stringify(step3Results.malformedSidecars) === JSON.stringify([[], [], [], []]),
      "missing and malformed sidecars safely produce no classifications", JSON.stringify(step3Results.malformedSidecars));

    assert(step3Results.parsedComplete.status === "complete" && step3Results.parsedComplete.exercisesCount === 2,
      "fast path directly returns parsed complete program", JSON.stringify(step3Results.parsedComplete));
    assert(step3Results.parsedComplete.notImported.includes("rest_times") &&
           step3Results.parsedComplete.notImported.includes("tempo") &&
           step3Results.parsedComplete.notImported.includes("other_notes") &&
           !step3Results.parsedComplete.notImported.includes("unrecognized_garbage"),
      "fast path preserves valid notImported categories and drops unrecognized ones", JSON.stringify(step3Results.parsedComplete.notImported));

    assert(step3Results.parsedGaps.status === "gaps" && step3Results.parsedGaps.gapsCount === 2,
      "gap path returns gap status with paired gaps", JSON.stringify(step3Results.parsedGaps));
    assert(step3Results.parsedGaps.gaps[0].field === "reps" && step3Results.parsedGaps.gaps[0].name === "Cable flyes",
      "first gap pairs to Cable flyes missing reps");
    assert(step3Results.parsedGaps.gaps[1].field === "sets" && step3Results.parsedGaps.gaps[1].name === "Lat pulldown",
      "second gap pairs to Lat pulldown missing sets");
    assert(step3Results.parsedGaps.notImported.includes("rir_rpe") && step3Results.parsedGaps.notImported.includes("supersets"),
      "gap path preserves recognized notImported categories");

    assert(step3Results.assembled.hasDoc && step3Results.assembled.reParsedCount === 3 && step3Results.assembled.reParsedFormat === "json",
      "assembled document cleanly passes parseProgramSource", JSON.stringify(step3Results.assembled));
    assert(step3Results.assembled.reParsedRows[1].min === 12 && step3Results.assembled.reParsedRows[1].max === 15 &&
           step3Results.assembled.reParsedRows[2].sets === 4,
      "assembled document carries lifter filled numeric values into program rows");

    assert(new Set(step3Results.collision.keys).size === 2,
      "two gaps in one day never share a key when order is partly explicit",
      JSON.stringify(step3Results.collision.keys));
    assert(step3Results.collision.sets[0] === 5 && step3Results.collision.sets[1] === 2,
      "each gap answer lands on its own exercise", JSON.stringify(step3Results.collision.sets));

    assert(step3Results.parsedInvalid.status === "unreadable" &&
           step3Results.parsedInvalid.reason === "invalid_rows",
      "valid JSON with invalid rows reports a row validation failure, not syntax");
    assert(step3Results.parsedMalformedBracket.status === "unreadable" &&
           step3Results.parsedMalformedBracket.reason === "invalid_json",
      "a Markdown-escaped bracket is a syntax error, never missing exercises",
      JSON.stringify(step3Results.parsedMalformedBracket));
    assert(step3Results.parsedTruncated.status === "unreadable" &&
           step3Results.parsedTruncated.reason === "invalid_json",
      "a truncated reply is a syntax error, never a salvaged exercises array",
      JSON.stringify(step3Results.parsedTruncated));

    console.log("\nBroken JSON is diagnosed, never salvaged; valid JSON still imports");
    const syntaxCases = await page.evaluate(() => {
      const freeform = window.__repforgeFreeform;
      const bs = String.fromCharCode(92);
      const rows = [
        { day: "Upper", order: 1, name: "Bench press", sets: 3, min: 8, max: 12 },
        { day: "Upper", order: 2, name: "Barbell row", sets: 3, min: 8, max: 12 },
      ];
      // The sentinel name and notImported make a salvaged inner array visible.
      const complete = JSON.stringify({ version: 3, meta: { name: "Sentinel program" },
        exercises: rows, missing: [], notImported: ["rest_times"] });
      const truncated = complete.slice(0, -9);
      const seventeen = JSON.stringify({ version: 3, meta: { name: "Seventeen" },
        exercises: Array.from({ length: 17 }, (_, i) => ({ day: i < 9 ? "A" : "B",
          order: i < 9 ? i + 1 : i - 8, name: `Exercise ${i + 1}`, sets: 3, min: 6, max: 10 })),
        missing: [], notImported: ["tempo"] });
      const nested = depth => depth ? { n: nested(depth - 1) } : 1;
      const read = text => {
        const r = freeform.parseReply(text);
        return { status: r?.status, reason: r?.reason, rows: r?.exercises?.length,
          names: r?.exercises?.map(e => e.name), notImported: r?.notImported };
      };
      const broken = {
        escapedInside: complete.replace('"exercises":[', '"exercises": ' + bs + "["),
        truncatedEnd: truncated,
        truncatedInRow: complete.slice(0, complete.indexOf('"Barbell row"') + 6),
        truncatedOuterArray: "[" + JSON.stringify(rows[0]) + ',{"day":"Upper","order":2',
        truncatedInClosedFence: "```json\n" + truncated + "\n```",
        truncatedInOpenFence: "```json\n" + truncated,
        truncatedAfterProse: "Here is your program:\n\n" + truncated,
        escapedBareArray: bs + JSON.stringify(rows),
        mismatchedCloser: complete.slice(0, -1) + "]",
        openStringWithBrackets: '{"version":3,"meta":{"name":"Upper [A] {',
      };
      const valid = {
        bare: seventeen,
        prose: "Sure! Here it is:\n" + seventeen + "\nLet me know if you need changes.",
        fenced: "```json\n" + seventeen + "\n```",
        fenceWithoutCloser: "```json\n" + seventeen,
        secondCandidate: 'First try: {"version":3,"exercises":[ oops\n\n```json\n' + complete + "\n```",
      };
      const escapedName = "Curl " + bs + " [EZ] " + '"' + "wide" + '"' + " \u00e9";
      return {
        broken: Object.fromEntries(Object.entries(broken).map(([k, v]) => [k, read(v)])),
        valid: Object.fromEntries(Object.entries(valid).map(([k, v]) => [k, read(v)])),
        stringEscapes: { expected: escapedName, got: read(JSON.stringify({ version: 3,
          meta: { name: "Escapes" }, exercises: [{ ...rows[0], name: escapedName }] })) },
        noJson: read("I could not find a program in that message."),
        overDepth: read(JSON.stringify({ version: 3, meta: { name: "Deep" }, exercises: rows, extra: nested(40) })),
      };
    });
    for (const [name, result] of Object.entries(syntaxCases.broken)) {
      assert(result.status === "unreadable" && result.reason === "invalid_json",
        `broken JSON (${name}) is reported as invalid_json and imports nothing`, JSON.stringify(result));
    }
    for (const [name, result] of Object.entries(syntaxCases.valid)) {
      const expectRows = name === "secondCandidate" ? 2 : 17;
      const expectNotImported = name === "secondCandidate" ? ["rest_times"] : ["tempo"];
      assert(result.status === "complete" && result.rows === expectRows &&
             JSON.stringify(result.notImported) === JSON.stringify(expectNotImported),
        `a complete reply (${name}) keeps every row and its disclosure`, JSON.stringify(result));
    }
    assert(syntaxCases.stringEscapes.got.status === "complete" &&
           syntaxCases.stringEscapes.got.names?.[0] === syntaxCases.stringEscapes.expected,
      "escapes inside JSON strings decode byte for byte", JSON.stringify(syntaxCases.stringEscapes));
    assert(syntaxCases.noJson.status === "unreadable" && syntaxCases.noJson.reason === "no_json",
      "a reply without JSON stays no_json", JSON.stringify(syntaxCases.noJson));
    assert(syntaxCases.overDepth.status === "unreadable" && syntaxCases.overDepth.reason !== "invalid_json",
      "valid JSON over the depth bound is refused, but not called a syntax error",
      JSON.stringify(syntaxCases.overDepth));

    console.log("\nGap resolution UI in the paste door");
    await reset(page);
    await openFreeform(page);
    await page.fill("#entryFreeformIn", PASTED);
    await page.click("#entryFreeformContinue");
    await page.waitForSelector("#entryFreeformCopy", { timeout: 20000 });
    await page.click("#entryFreeformCopy");
    await page.waitForSelector("#entryFreeformOut", { timeout: 20000 });

    const gapReply = JSON.stringify({
      version: 3,
      meta: { name: "Push Pull Split" },
      exercises: [
        { day: "Push", order: 1, name: "Bench press", sets: 4, min: 6, max: 8 },
        { day: "Push", order: 2, name: "Cable flyes", sets: 3 },
        { day: "Pull", order: 1, name: "Lat pulldown", min: 10, max: 12 }
      ],
      missing: [
        { day: "Push", order: 2, field: "reps" },
        { day: "Pull", order: 1, field: "sets" }
      ],
      notImported: ["rest_times", "rir_rpe"]
    });

    await page.fill("#entryFreeformOut", gapReply);
    await page.click("#entryFreeformReview");

    await page.waitForSelector("#entryFreeformSubmitGaps", { timeout: 10000 });
    const gapState = await page.evaluate(() => {
      const inputs = [...document.querySelectorAll("[data-gap-key]")].map(i => i.dataset.gapKey);
      const notice = document.querySelector(".entry__notice--info")?.textContent || "";
      return { inputs, notice };
    });

    assert(gapState.inputs.length === 2, "gap UI renders inputs for each missing field", JSON.stringify(gapState.inputs));
    assert(gapState.inputs.includes("1::reps") && gapState.inputs.includes("2::sets"),
      "gap inputs are keyed by row position for missing reps and sets");
    assert(gapState.notice.includes("rest times") && gapState.notice.includes("RIR/RPE"),
      "gap screen displays non-blocking notImported disclosure", gapState.notice);

    // Submitting with empty inputs fails validation
    await page.click("#entryFreeformSubmitGaps");
    const hasInvalid = await page.evaluate(() => document.querySelectorAll(".is-invalid").length);
    assert(hasInvalid === 2, "empty gap inputs are marked invalid");

    // Filling valid inputs and submitting succeeds into Import Review
    await page.fill("[data-gap-key=\"1::reps\"]", "12-15");
    await page.fill("[data-gap-key=\"2::sets\"]", "4");
    await page.click("#entryFreeformSubmitGaps");

    await page.waitForSelector("#importReview.active", { timeout: 10000 });
    const reviewState = await page.evaluate(() => {
      const notImported = document.querySelector("#importNotImported")?.textContent || "";
      const originalText = document.querySelector("#importOriginalText pre")?.textContent || "";
      const rows = document.querySelectorAll("#importRows .improw").length;
      return { notImported, hasOriginal: originalText.length > 0, rows };
    });

    assert(reviewState.rows === 3, "import review contains all 3 exercises after gap resolution");
    assert(reviewState.notImported.includes("rest times"),
      "import review displays notImported disclosure");
    assert(reviewState.hasOriginal, "import review displays original pasted text disclosure");

    await page.click("#importReviewCancel");

    console.log("\nPortuguese reads the same screen");
    await reset(page);
    await page.evaluate(() => window.RepForgeI18n.setLang("pt"));
    await openFreeform(page);
    await page.fill("#entryFreeformIn", PASTED);
    await page.click("#entryFreeformContinue");
    await page.waitForSelector('[data-freeform-app="claude"]', { timeout: 20000 });
    const portuguese = await page.evaluate(() => ({
      body: document.querySelector("#onbBody")?.innerText || "",
      prompt: decodeURIComponent((document.querySelector('[data-freeform-app="claude"]')?.href || "").split("?q=")[1] || ""),
    }));
    assert(!/^entry\.freeform\./m.test(portuguese.body) && portuguese.body.includes("ChatGPT"),
      "the screen is translated rather than rendering raw keys");
    assert(/JSON/.test(portuguese.prompt) && /treino/i.test(portuguese.prompt),
      "the prompt is written in the reader's language", portuguese.prompt.slice(0, 90));
    assert(portuguese.prompt.includes("```json"),
      "Portuguese also requests a copyable JSON code block");

    /* ---------- Import from clipboard ----------
       Clipboard is transport only: it fills the same reply the textarea fills
       and presses the same review action, so these checks are about the seam
       and the failure states, never about parsing. */
    console.log("\nImport from clipboard");

    // One stub for the whole section. It counts reads so "did rendering touch
    // the clipboard?" is answerable, and lets each case choose the outcome.
    const installClipboard = (page) => page.evaluate(() => {
      window.__clipReads = 0;
      window.__clipMode = { kind: "text", value: "" };
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          readText: () => {
            window.__clipReads++;
            const m = window.__clipMode;
            if (m.kind === "reject") return Promise.reject(new Error("denied"));
            if (m.kind === "hang") return new Promise((res) => { window.__clipRelease = res; });
            return Promise.resolve(m.value);
          },
        },
      });
    });
    const setClip = (page, kind, value) =>
      page.evaluate(({ kind, value }) => { window.__clipMode = { kind, value }; }, { kind, value });
    const clipReads = (page) => page.evaluate(() => window.__clipReads);
    const toStage3 = async (page) => {
      await reset(page);
      await openFreeform(page);
      await installClipboard(page);
      await page.fill("#entryFreeformIn", PASTED);
      await page.click("#entryFreeformContinue");
      await page.waitForSelector("#entryFreeformCopy", { timeout: 20000 });
      await page.click("#entryFreeformCopy");
      await page.waitForSelector("#entryFreeformOut", { timeout: 20000 });
    };

    const COMPLETE = JSON.stringify({
      version: 3, meta: { name: "Clipboard Split" },
      exercises: [
        { day: "Push", order: 1, name: "Bench press", sets: 4, min: 6, max: 8 },
        { day: "Pull", order: 1, name: "Lat pulldown", sets: 3, min: 8, max: 12 },
      ],
    });
    const GAPPED = JSON.stringify({
      version: 3, meta: { name: "Gapped" },
      exercises: [
        { day: "Push", order: 1, name: "Bench press", sets: 4, min: 6, max: 8 },
        { day: "Push", order: 2, name: "Cable flyes", sets: 3 },
      ],
      missing: [{ day: "Push", order: 2, field: "reps" }],
      notImported: ["rest_times", "rir_rpe"],
    });

    await toStage3(page);
    const stage3 = await page.evaluate(() => {
      const btn = document.querySelector("#entryFreeformClipboard");
      return {
        exists: !!btn,
        tag: btn?.tagName, type: btn?.getAttribute("type"),
        name: btn?.textContent?.trim() || "",
        hasTextarea: !!document.querySelector("#entryFreeformOut"),
        noteHidden: document.querySelector("#entryFreeformClipNote")?.hidden,
      };
    });
    assert(stage3.exists && stage3.tag === "BUTTON" && stage3.type === "button" && stage3.name.length > 0,
      "stage 3 offers Import from clipboard as a real button with a name", JSON.stringify(stage3));
    assert(stage3.hasTextarea, "manual paste stays available beside it");
    assert(stage3.noteHidden === true, "no clipboard message shows before the lifter asks");
    assert(await clipReads(page) === 0, "rendering stage 3 never reads the clipboard");

    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await nextFrames(page);
    assert(await clipReads(page) === 0, "returning to the tab never reads the clipboard");

    // A complete reply travels the ordinary route into the shared review.
    await setClip(page, "text", COMPLETE);
    await page.click("#entryFreeformClipboard");
    await page.waitForSelector("#importReview.active", { timeout: 20000 });
    const afterComplete = await page.evaluate(() => ({
      reads: window.__clipReads,
      source: window.__repforgeImportDraft()?.rows?.length ?? 0,
      session: sessionStorage.getItem("repforge_freeform_session_v1"),
      sourceType: window.__repforgeImportDraft()?.sourceType ?? null,
      shortlist: [...document.querySelectorAll('[data-imp-act="pick"]')].length,
    }));
    assert(afterComplete.reads === 1, "one tap reads the clipboard exactly once", String(afterComplete.reads));
    assert(afterComplete.source === 2, "the clipboard reply becomes ordinary import rows", String(afterComplete.source));
    assert(afterComplete.session === null, "reaching review clears the tab-scoped free-form session");
    assert(afterComplete.sourceType === "freeform",
      "the clipboard draft carries sourceType freeform, never clipboard", String(afterComplete.sourceType));
    assert(afterComplete.shortlist > 0, "the stacked ranked shortlist renders for a clipboard import");

    // The value the stacked PR reads at activation is written when review
    // commits, so drive the rows through and check it there.
    for (let guard = 0; guard < 12; guard++) {
      const openBefore = await page.locator("#importRows .improw.is-open").count();
      const acted = await page.evaluate(() => {
        const row = [...document.querySelectorAll("#importRows .improw")].find((r) => r.classList.contains("is-open"));
        if (!row) return false;
        (row.querySelector('[data-imp-act="pick"][data-imp-idx="0"]') ||
          row.querySelector('[data-imp-act="raw"]'))?.click();
        return true;
      });
      if (!acted) break;
      await page.waitForFunction((prev) => document.querySelectorAll("#importRows .improw.is-open").length !== prev
        || document.querySelector("#importCommit")?.disabled === false, openBefore, { timeout: 5000 }).catch(() => {});
      await nextFrames(page);
    }
    await page.click("#importCommit");
    await page.waitForSelector("#onboarding.active #entryActivate", { timeout: 20000 });
    const stagedSource = await page.evaluate(() => sessionStorage.getItem("repforge_import_source_v1"));
    assert(stagedSource === "freeform",
      "the staged import source the stacked PR reads stays freeform", String(stagedSource));

    // Long fenced replies use the same clipboard route as short replies.
    await toStage3(page);
    const seventeenRows = JSON.stringify({
      version: 3, meta: { name: "Three-day clipboard program" },
      exercises: Array.from({ length: 17 }, (_, i) => ({
        day: i < 5 ? "Upper" : i < 10 ? "Lower" : "Full",
        order: i < 5 ? i + 1 : i < 10 ? i - 4 : i - 9,
        name: `Exercise ${i + 1}`, sets: 3, min: 6, max: 10,
      })),
      missing: [], notImported: [],
    });
    await setClip(page, "text", "```json\n" + seventeenRows + "\n```");
    await page.click("#entryFreeformClipboard");
    await page.waitForSelector("#importReview.active", { timeout: 20000 });
    assert(await page.locator("[data-imp-row]").count() === 17,
      "a full 17-exercise fenced reply reaches review without truncation");

    // A gapped reply reaches the existing gap step, disclosure and all.
    await toStage3(page);
    await page.evaluate(() => {
      const telemetry = window.RepForgeTelemetry;
      const original = telemetry.capture;
      window.__gapTelemetryCalls = [];
      telemetry.capture = function(event, properties) {
        window.__gapTelemetryCalls.push({event, properties});
        return original.call(this, event, properties);
      };
    });
    await setClip(page, "text", GAPPED);
    await page.click("#entryFreeformClipboard");
    await page.waitForSelector("#entryFreeformSubmitGaps", { timeout: 20000 });
    const gapText = await page.evaluate(() => document.querySelector(".entry__notice--info")?.textContent || "");
    assert(gapText.length > 0, "a gapped clipboard reply reaches the existing gap step with its disclosure", gapText);
    await page.click("#entryFreeformBackToReply");
    await page.waitForSelector("#entryFreeformOut", { timeout: 20000 });
    await page.click("#entryFreeformClipboard");
    await page.waitForSelector("#entryFreeformSubmitGaps", { timeout: 20000 });
    const gapAttemptCategories = await page.evaluate(() => (window.__gapTelemetryCalls || [])
      .filter(call => call.event === "program_import_unsupported_concept"));
    assert(gapAttemptCategories.length === 0,
      "repeated gapped-reply review attempts emit no category counts before import review");

    // Unreadable text is just another reply.
    await toStage3(page);
    await setClip(page, "text", "sorry, I cannot help with that");
    await page.click("#entryFreeformClipboard");
    await page.waitForSelector("#entryFreeformCopyRepair", { timeout: 10000 });
    const unreadable = await page.evaluate(() => ({
      recovery: !!document.querySelector("#entryFreeformCopyRepair"),
      stillStage3: !!document.querySelector("#entryFreeformOut"),
    }));
    assert(unreadable.recovery && unreadable.stillStage3,
      "unreadable clipboard text lands in the existing repair state");

    // Reproduce the Android ChatGPT copy failure: an escaped opening bracket
    // outside a JSON string. The UI must name syntax, not missing rep counts.
    await toStage3(page);
    const escapedBracket = COMPLETE.replace('"exercises":[', '"exercises": ' + String.fromCharCode(92) + '[');
    await setClip(page, "text", escapedBracket);
    await page.click("#entryFreeformClipboard");
    await page.waitForSelector(".entry__notice--warn #entryFreeformCopyRepair", { timeout: 20000 });
    const syntaxFailure = await page.evaluate(() => ({
      notice: document.querySelector(".entry__notice--warn")?.innerText || "",
      expected: window.RepForgeI18n.t("entry.freeform.unreadable_invalid_json_body"),
      rowsBody: window.RepForgeI18n.t("entry.freeform.unreadable_body"),
      hasRepair: !!document.querySelector("#entryFreeformCopyRepair"),
      stillStage3: !!document.querySelector("#entryFreeformOut"),
      reviewing: !!document.querySelector("#importReview.active"),
    }));
    assert(syntaxFailure.hasRepair && syntaxFailure.stillStage3 && !syntaxFailure.reviewing &&
           syntaxFailure.notice.includes(syntaxFailure.expected) && !syntaxFailure.notice.includes(syntaxFailure.rowsBody),
      "malformed clipboard JSON gets an actionable syntax-specific warning, without partial import",
      JSON.stringify(syntaxFailure));

    // Empty clipboard must not submit and must not erase a typed reply.
    await toStage3(page);
    await page.fill("#entryFreeformOut", "half typed reply");
    await setClip(page, "text", "   \n  ");
    await page.click("#entryFreeformClipboard");
    await page.waitForFunction(() => document.querySelector("#entryFreeformClipNote")?.hidden === false, undefined, { timeout: 10000 });
    const clipEmpty = await page.evaluate(() => ({
      reply: document.querySelector("#entryFreeformOut")?.value || "",
      note: document.querySelector("#entryFreeformClipNote")?.hidden === false,
      review: !!document.querySelector("#importReview.active"),
    }));
    assert(clipEmpty.reply === "half typed reply", "an empty clipboard never overwrites a typed reply", clipEmpty.reply);
    assert(clipEmpty.note, "an empty clipboard explains itself");
    assert(!clipEmpty.review, "an empty clipboard does not enter review");

    // A rejected read is a browser capability state, not a broken import.
    await toStage3(page);
    await page.fill("#entryFreeformOut", "typed before the denial");
    await setClip(page, "reject");
    await page.click("#entryFreeformClipboard");
    await page.waitForFunction(() => {
      const note = document.querySelector("#entryFreeformClipNote");
      const btn = document.querySelector("#entryFreeformClipboard");
      return note && !note.hidden && (note.textContent || "").length > 0 && btn?.getAttribute("aria-busy") === "false";
    }, undefined, { timeout: 10000 });
    const denied = await page.evaluate(() => ({
      reply: document.querySelector("#entryFreeformOut")?.value || "",
      note: document.querySelector("#entryFreeformClipNote")?.textContent || "",
      source: document.querySelector("#entryFreeformIn")?.value ?? null,
      usable: document.querySelector("#entryFreeformOut")?.disabled === false,
      busy: document.querySelector("#entryFreeformClipboard")?.getAttribute("aria-busy"),
      focusedTag: document.activeElement?.tagName,
    }));
    assert(denied.reply === "typed before the denial", "a denied read preserves the typed reply", denied.reply);
    assert(denied.note.length > 0 && !/denied/i.test(denied.note),
      "a denied read explains itself without leaking the exception", denied.note);
    assert(denied.usable, "the manual field stays usable after a denial");
    assert(denied.busy === "false", "the button recovers from a rejected read");
    assert(denied.focusedTag !== "TEXTAREA", "a failed read does not force the keyboard open");

    // No Clipboard API at all.
    await reset(page);
    await openFreeform(page);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    });
    await page.fill("#entryFreeformIn", PASTED);
    await page.click("#entryFreeformContinue");
    await page.waitForSelector("#entryFreeformCopy", { timeout: 20000 });
    await page.click("#entryFreeformCopy");
    await page.waitForSelector("#entryFreeformOut", { timeout: 20000 });
    await page.click("#entryFreeformClipboard");
    await page.waitForFunction(() => document.querySelector("#entryFreeformClipNote")?.hidden === false, undefined, { timeout: 10000 });
    const missing = await page.evaluate(() => ({
      note: document.querySelector("#entryFreeformClipNote")?.hidden === false,
      textarea: !!document.querySelector("#entryFreeformOut"),
    }));
    assert(missing.note && missing.textarea,
      "a browser without the Clipboard API falls back to manual paste with an explanation");

    // Manual paste is untouched.
    await toStage3(page);
    await page.fill("#entryFreeformOut", COMPLETE);
    await page.click("#entryFreeformReview");
    await page.waitForSelector("#importReview.active", { timeout: 20000 });
    assert(await clipReads(page) === 0, "manual paste still works and never touches the clipboard");

    // Two rapid taps must produce one read and one transition.
    await toStage3(page);
    await setClip(page, "hang");
    await page.click("#entryFreeformClipboard");
    await page.evaluate(() => document.querySelector("#entryFreeformClipboard")?.click());
    await page.waitForFunction(() => window.__clipReads >= 1
      && document.querySelector("#entryFreeformClipboard")?.getAttribute("aria-busy") === "true", undefined, { timeout: 10000 });
    const busy = await page.evaluate(() => ({
      reads: window.__clipReads,
      disabled: document.querySelector("#entryFreeformClipboard")?.disabled,
      busy: document.querySelector("#entryFreeformClipboard")?.getAttribute("aria-busy"),
    }));
    assert(busy.reads === 1, "a double tap starts one clipboard read", String(busy.reads));
    assert(busy.disabled === true && busy.busy === "true", "the button reads as busy while the read is pending");
    await page.evaluate((v) => window.__clipRelease(v), COMPLETE);
    await page.waitForSelector("#importReview.active", { timeout: 20000 });
    const once = await page.evaluate(() => window.__repforgeImportDraft()?.rows?.length ?? 0);
    assert(once === 2, "one clipboard interaction reaches review once", String(once));

    // Stale results: a reply typed while the read was pending wins.
    await toStage3(page);
    await setClip(page, "hang");
    await page.click("#entryFreeformClipboard");
    await page.waitForFunction(() => typeof window.__clipRelease === "function"
      && document.querySelector("#entryFreeformClipboard")?.getAttribute("aria-busy") === "true", undefined, { timeout: 10000 });
    await page.evaluate(() => {
      const out = document.querySelector("#entryFreeformOut");
      out.value = "typed after the read began";
      out.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.evaluate((v) => window.__clipRelease(v), COMPLETE);
    await page.waitForFunction(() => document.querySelector("#entryFreeformClipboard")?.getAttribute("aria-busy") === "false", undefined, { timeout: 10000 });
    await nextFrames(page);
    const stale = await page.evaluate(() => ({
      reply: document.querySelector("#entryFreeformOut")?.value || "",
      review: !!document.querySelector("#importReview.active"),
    }));
    assert(stale.reply === "typed after the read began" && !stale.review,
      "a stale clipboard result never overwrites a reply typed while it was pending", JSON.stringify(stale));

    // Stale results: Start over retires the pending read.
    await toStage3(page);
    await setClip(page, "hang");
    await page.click("#entryFreeformClipboard");
    await page.waitForFunction(() => typeof window.__clipRelease === "function", undefined, { timeout: 10000 });
    await page.click("#entryFreeformStartOver");
    await page.waitForSelector("#entryFreeformIn", { timeout: 10000 });
    await page.evaluate((v) => window.__clipRelease(v), COMPLETE);
    await nextFrames(page);
    const afterStartOver = await page.evaluate(() => ({
      review: !!document.querySelector("#importReview.active"),
      onStage1: !!document.querySelector("#entryFreeformIn"),
    }));
    assert(!afterStartOver.review && afterStartOver.onStage1,
      "a stale clipboard result cannot act after Start over", JSON.stringify(afterStartOver));

    // Stale results: switching to the file door retires the pending read.
    await toStage3(page);
    await setClip(page, "hang");
    await page.click("#entryFreeformClipboard");
    await page.waitForFunction(() => typeof window.__clipRelease === "function", undefined, { timeout: 10000 });
    await page.click("#entryFreeformFile");
    await page.waitForSelector("#entryFreeformSwitch", { timeout: 10000 });
    await page.evaluate((v) => window.__clipRelease(v), COMPLETE);
    await nextFrames(page);
    const afterDoor = await page.evaluate(() => ({
      review: !!document.querySelector("#importReview.active"),
      onFileDoor: !!document.querySelector("#entryFreeformSwitch"),
    }));
    assert(!afterDoor.review && afterDoor.onFileDoor,
      "a stale clipboard result cannot act after switching to file import", JSON.stringify(afterDoor));

    /* ---------- Writing from scratch is a sixth exit (Plan 064 R4c, Q632) ----------
       The import route offers a quiet way out to Build. The pasted text is
       tab-scoped to the free-form flow, so leaving for Build has to drop it
       exactly as the five older exits do. */
    console.log("\nWriting it from scratch leaves the paste door");
    // Everything from opening the door to leaving it is watched: rendering the
    // door and its links, typing, and the exit itself make no request.
    const outbound = [];
    const onRequest = (request) => {
      if (!/^(data|blob):/.test(request.url()) && new URL(request.url()).origin !== new URL(BASE).origin) outbound.push(request.url());
    };
    page.on("request", onRequest);
    await toStage3(page);
    await page.fill("#entryFreeformOut", COMPLETE);
    const beforeScratch = await page.evaluate(() => sessionStorage.getItem("repforge_freeform_session_v1"));
    assert(/Overhead press/.test(beforeScratch || ""),
      "the pasted program is held in the tab session before the exit", String(beforeScratch).slice(0, 80));
    assert(await page.locator("#entryWriteOwn").isVisible(),
      "the paste door offers a way to write the program from scratch", "no #entryWriteOwn");
    const readsBefore = await clipReads(page);
    assert(readsBefore === 0, "rendering the door and its links reads no clipboard before a tap", String(readsBefore));
    // Owner decision (#295): with text pasted, the link asks first. Declining
    // keeps the paste door and the pasted text exactly as they were.
    dialogAction = "dismiss"; lastDialog = null;
    await page.click("#entryWriteOwn");
    await nextFrames(page);
    const kept = await page.evaluate(() => ({
      session: sessionStorage.getItem("repforge_freeform_session_v1"),
      step: window.__repforgeEntryState?.()?.step || null,
    }));
    const confirmCopy = await page.evaluate(() => window.RepForgeI18n?.t?.("entry.freeform.confirm_write_own") || "");
    assert(confirmCopy.length > 0 && lastDialog?.type === "confirm" && lastDialog?.message === confirmCopy,
      "writing from scratch asks before discarding pasted text", JSON.stringify(lastDialog));
    assert(/Overhead press/.test(kept.session || "") && await page.locator("#entryFreeformOut").isVisible(),
      "declining keeps the pasted text and the paste door", JSON.stringify(kept).slice(0, 120));
    dialogAction = "accept";
    await page.click("#entryWriteOwn");
    await page.waitForSelector("#entryProgramName", { timeout: 10000 });
    page.off("request", onRequest);
    const scratch = await page.evaluate(() => ({
      session: sessionStorage.getItem("repforge_freeform_session_v1"),
      entry: window.__repforgeEntryState?.() || null,
      onBuild: !!document.querySelector("#entryProgramName"),
      text: document.querySelector("#onbBody")?.innerText || "",
    }));
    assert(scratch.session === null,
      "writing from scratch clears the pasted text from the tab session", String(scratch.session).slice(0, 80));
    assert(scratch.entry?.route === "build" && scratch.entry?.step === "build_setup" && scratch.onBuild,
      "the link goes to Build's first question", JSON.stringify({ route: scratch.entry?.route, step: scratch.entry?.step }));
    assert(!/Overhead press|Coach split|Pull A/.test(JSON.stringify(scratch.entry) + scratch.text),
      "nothing pasted survives in the entry state or the screen", JSON.stringify(scratch.entry).slice(0, 120));
    assert(outbound.length === 0 && (await clipReads(page)) === readsBefore,
      "the exit makes no request and reads no clipboard", JSON.stringify({ outbound, reads: (await clipReads(page)) - readsBefore }));
    await page.click("#onbBack");
    await page.waitForSelector('#entryOtherWays, [data-entry-hub="import"]', { timeout: 10000 });
    await selectEntryRoute(page, "import");
    await page.waitForSelector("#entryImportPick", { timeout: 20000 });
    await page.click("#entryFreeformSwitch");
    await page.waitForSelector("#entryFreeformIn", { timeout: 20000 });
    assert((await page.inputValue("#entryFreeformIn")) === "",
      "coming back to the paste door finds it empty", await page.inputValue("#entryFreeformIn"));
    await page.click("#entryFreeformFile");
    await page.waitForSelector("#entryImportPick", { timeout: 20000 });
    assert(await page.locator("#entryWriteOwn").isVisible(),
      "the file door offers the same way out", "no #entryWriteOwn on the file door");
    await toStage3(page);
    await page.fill("#entryFreeformOut", GAPPED);
    await page.click("#entryFreeformReview");
    await page.waitForSelector("#entryFreeformSubmitGaps", { timeout: 20000 });
    assert((await page.locator("#entryWriteOwn").count()) === 0,
      "gap repair does not offer to leave: the lifter is mid-repair", "#entryWriteOwn present on the gaps step");

    /* SPEC-02: ADR 0014 asks whenever text was pasted. There is no length
       exception, so a note as short as "3x10 curls" (or one character) is
       protected exactly like a long message. Source and reply are measured
       separately at 1, 10 and 11 characters, each declined and then accepted;
       nothing pasted is the only case that leaves without asking. */
    console.log("\nWriting from scratch asks for any pasted text (SPEC-02)");
    const SESSION = "repforge_freeform_session_v1";
    const scratchTry = async (label, len, prepare, expectAsk) => {
      await reset(page);
      await openFreeform(page);
      await prepare(len);
      await page.waitForSelector("#entryWriteOwn", { timeout: 20000 });
      dialogAction = "dismiss"; lastDialog = null;
      await page.click("#entryWriteOwn");
      await nextFrames(page);
      const declined = await page.evaluate((k) => ({
        session: sessionStorage.getItem(k),
        step: window.__repforgeEntryState?.()?.step || null,
        route: window.__repforgeEntryState?.()?.route || null,
      }), SESSION);
      if (expectAsk) {
        assert(lastDialog?.type === "confirm" && /scratch|discard/i.test(lastDialog.message || ""),
          `SPEC-02: ${label} of ${len} character(s) asks before writing from scratch`, JSON.stringify(lastDialog));
        assert(declined.session && declined.route === "import" && (await page.locator("#entryFreeformIn, #entryFreeformOut").first().isVisible()),
          `SPEC-02: cancelling the ${label} confirmation keeps the text and the paste door (${len})`, JSON.stringify(declined));
        dialogAction = "accept"; lastDialog = null;
        await page.click("#entryWriteOwn");
        await page.waitForSelector("#entryProgramName", { timeout: 10000 });
        assert(lastDialog?.type === "confirm", `SPEC-02: confirming the ${label} prompt is a real confirm (${len})`, JSON.stringify(lastDialog));
      } else {
        await page.waitForSelector("#entryProgramName", { timeout: 10000 });
        assert(lastDialog === null, `SPEC-02: nothing pasted leaves without asking (${label}, ${len})`, JSON.stringify(lastDialog));
      }
      dialogAction = "accept";
      const left = await page.evaluate((k) => ({
        session: sessionStorage.getItem(k),
        route: window.__repforgeEntryState?.()?.route || null,
        step: window.__repforgeEntryState?.()?.step || null,
      }), SESSION);
      assert(left.route === "build" && left.step === "build_setup" && left.session === null,
        `SPEC-02: after the ${label} exit (${len}) Build opens and the tab copy is cleared`, JSON.stringify(left));
    };
    const pasteSource = async (len) => { await page.fill("#entryFreeformIn", "x".repeat(len)); };
    // A reply with no source is reachable only from a restored tab session.
    const restoreReplyOnly = async (len) => {
      await page.click("#entryFreeformFile");
      await page.waitForSelector("#entryFreeformSwitch", { timeout: 20000 });
      await page.evaluate(({ k, reply }) => sessionStorage.setItem(k, JSON.stringify({ source: "", reply, stage: 3, lastProvider: null, copiedApps: [] })),
        { k: SESSION, reply: "y".repeat(len) });
      await page.click("#entryFreeformSwitch");
      await page.waitForSelector("#entryFreeformOut", { timeout: 20000 });
      assert((await page.inputValue("#entryFreeformIn").catch(() => "")) === "" && (await page.inputValue("#entryFreeformOut")) === "y".repeat(len),
        `SPEC-02: the reply-only state of ${len} character(s) is set up`, "");
    };
    for (const len of [1, 10, 11]) {
      await scratchTry("pasted source", len, pasteSource, true);
      await scratchTry("AI reply", len, restoreReplyOnly, true);
    }
    await scratchTry("empty paste door", 0, async () => {}, false);
    dialogAction = "accept"; lastDialog = null;

    // Portuguese copy exists for every clipboard string.
    const ptClipboard = await page.evaluate(() => {
      const keys = ["clipboard_import", "clipboard_busy", "clipboard_or",
        "clipboard_empty", "clipboard_failed", "clipboard_unavailable"];
      return keys.map((k) => window.RepForgeI18n.t("entry.freeform." + k, {}, "pt"));
    });
    assert(ptClipboard.every((v) => v && !/^entry\.freeform\./.test(v)),
      "every clipboard string is translated for Portuguese", JSON.stringify(ptClipboard));

    // The repair notices are Brazilian Portuguese (Plan 064 R4c), not European.
    const ptRepair = await page.evaluate(() => ["gap_error", "not_imported_notice"]
      .map((k) => window.RepForgeI18n.t("entry.freeform." + k, { items: "x" }, "pt")));
    assert(ptRepair.every((v) => v && !/\b(Introduza|regista|assinalados?)\b/i.test(v)),
      "the gap and not-imported notices read as Brazilian Portuguese", JSON.stringify(ptRepair));

    // Accented prompts whose encoded URL exceeds FREEFORM_URL_MAX report long_prompt: true in handoff telemetry.
    await reset(page);
    await openFreeform(page);
    await page.fill("#entryFreeformIn", "é".repeat(900));
    const longEvent = await page.evaluate(() => {
      const captured = [];
      localStorage.setItem("repforge_telemetry_enabled_v1", "true");
      window.RepForgeTelemetry.boot({
        adapter: { capture: (name, props) => { if (name === "program_import_handoff") captured.push(props); }, setEnabled() {} },
        storage: localStorage,
      });
      const prompt = freeformPrompt();
      const usesClipboard = freeformAppUrl("chatgpt", prompt) === null;
      openFreeformApp("chatgpt", { preventDefault() {} });
      return { chars: prompt.length, usesClipboard, lastEvent: captured.at(-1) || null };
    });
    assert(longEvent.chars < 6000 && longEvent.usesClipboard === true && longEvent.lastEvent?.long_prompt === true,
      "encoded-long non-ASCII prompt emits long_prompt: true matching the clipboard fallback", JSON.stringify(longEvent));
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(`\nfree-form import: ${results.passed} passed, ${results.failed} failed`);
  if (results.failed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
