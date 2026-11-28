/** Activation-boundary effort choice, composed into the program-entry browser owner. */
import assert from "node:assert/strict";
import { waitForAsyncCondition } from "./browser.mjs";
import { openCatalogState } from "./fixtures/catalog-state.mjs";
import { emptyEntryState } from "../tools/ui-screens/fixtures.mjs";
import { seedProgram, seedProgramMeta } from "./fixtures/seed-program.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
export async function verifyEffortChoice(browser) {
  let passed = 0;
  const failures = [];
  const check = (condition, message) => {
    if (condition) { passed++; console.log(`  ✓ ${message}`); }
    else { failures.push(message); console.error(`  ✗ ${message}`); }
  };
  const boot = async page => {
    await page.goto(BASE);
    await page.waitForFunction(() => window.__repforgeBooted === true);
  };
  const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem("repforge_v1")));
  const trackActivation = (page, selector) =>
    page.locator(selector).evaluate(button => {
      const handler = button.onclick;
      button.onclick = function (event) {
        this.onclick = handler;
        window.__effortActivation = Promise.resolve(handler.call(this, event));
        return window.__effortActivation;
      };
    });
  const activate = async (page, selector) => {
    await trackActivation(page, selector);
    await page.click(selector);
  };
  // Storage publication precedes activation's choice acknowledgement and setup-draft cleanup.
  // Await the actual outcome, including cancellation/refusal, before inspecting those effects.
  const activationOutcome = page => waitForAsyncCondition(page, async () => {
    if (!window.__effortActivation) throw new Error("No activation outcome was captured");
    return { result: await window.__effortActivation };
  });
  const fresh = await browser.newContext({ effortChoice: "live" });
  try {
    const page = await fresh.newPage();
    await boot(page);
    check((await stored(page)).settings.rirMode === "effort", "a new device defaults to words");
  } finally { await fresh.close(); }

  // Old backups and legacy installed snapshots need not contain today's normalized setting.
  for (const { mode, installed } of [{ mode: "numeric", installed: true }, { mode: "effort", installed: true },
    { mode: null, installed: true }, { mode: "unexpected", installed: true }, { mode: null, installed: false }]) {
    const expected = mode === "effort" ? "effort" : mode === "numeric" || installed ? "numeric" : "effort";
    const context = await browser.newContext({ effortChoice: "live" });
    try {
      const page = await context.newPage();
      await boot(page);
      await page.evaluate(async ({ program, programMeta, mode }) => {
        const raw = JSON.parse(localStorage.getItem("repforge_v1"));
        raw.program = program; raw.programMeta = programMeta;
        if (mode) raw.settings.rirMode = mode; else delete raw.settings.rirMode;
        localStorage.setItem("repforge_v1", JSON.stringify(raw));
        await new Promise((resolve, reject) => {
          const req = indexedDB.open("repforge", 1);
          req.onsuccess = () => { const tx = req.result.transaction("kv", "readwrite");
            tx.objectStore("kv").put(raw, "repforge_v1");
            tx.oncomplete = () => { req.result.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
          req.onerror = () => reject(req.error);
        });
      }, { program: installed ? seedProgram() : [], programMeta: installed ? seedProgramMeta() : {}, mode });
      await boot(page);
      check((await stored(page)).settings.rirMode === expected, `${installed ? "existing" : "fresh"} ${mode || "missing"} mode survives boot`);
      await boot(page);
      check((await stored(page)).settings.rirMode === expected, `${installed ? "existing" : "fresh"} ${mode || "missing"} mode survives reload`);
    } finally { await context.close(); }
  }

  for (const { key, selector } of [
    { key: "onboarding-build/editor-ready", selector: "#entryEditorActivate" },
    { key: "onboarding-shared/preview", selector: "#entryActivate" },
    { key: "onboarding-import/preview", selector: "#entryActivate" },
    { key: "onboarding-recommend/result", selector: "#entryActivate" },
  ]) {
    const { context, page } = await openCatalogState(browser, key, 390, "en", "normal",
      { effortChoice: "live", snapshot: emptyEntryState("en") });
    try {
      await activate(page, selector);
      const { result } = await activationOutcome(page);
      check(result?.committed === true && result?.settled === true, `${key} activates directly`);
      check(!await page.locator("#effortChoiceSheet").isVisible(), `${key} asks no effort question`);
      check((await stored(page)).programMeta.onboarded === true, `${key} saves the program`);
    } finally { await context.close(); }
  }
  assert.equal(failures.length, 0, failures.join("; "));
  return passed;
}
