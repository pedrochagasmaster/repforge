/** Approved first-open routes, driven through shipped controls on fresh devices. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchChromium, waitForAppBoot } from "./browser.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const output = process.env.REPFORGE_ARTIFACT_DIR;
const text200 = process.argv.includes("--text200");
const required = ["desired_result", "background", "days_per_week", "session_length", "environment", "equipment"];
const optional = ["split", "muscle_priorities", "exercise_preferences", "deload", "abilities", "weight", "sex", "birth_date", "height", "cardio_experience"];
const picks = {
  desired_result: ["desiredResult", "strength"], background: ["structuredExperience", "under_6m"],
  days_per_week: ["daysPerWeek", "3"], session_length: ["sessionMinutes", "60"],
  environment: ["environment", "commercial_gym"], sex: ["basicsSex", "male"],
  cardio_experience: ["basicsCardio", "under_1y"],
};
const MATRIX = [390, 320].flatMap(width => ["light", "dark"].flatMap(theme => ["en", "pt"].map(language => ({ width, theme, language }))));

/** Walk the fast path (Build on the first optional screen) and the full path
 *  (every optional screen at its default) for each cell, from a fresh device to
 *  the first set screen. Returns the number of walks. */
export async function verifyApprovedPath(browser, cells = MATRIX) {
  let walks = 0;
  for (const { width, theme, language } of cells) {
    let baseline;
    for (const full of [false, true]) {
      const cell = `${full ? "full" : "fast"}-${width}-${theme}-${language}${text200 ? "-text200" : ""}`;
      const context = await browser.newContext({ guides: "live", effortChoice: "live", viewport: { width, height: 844 },
        deviceScaleFactor: 2, colorScheme: theme, locale: language === "pt" ? "pt-BR" : "en-US",
        isMobile: true, hasTouch: true, reducedMotion: "reduce", serviceWorkers: "block" });
      await context.addInitScript(theme => {
        if (theme === "dark") localStorage.setItem("repforge_ui_v1", JSON.stringify({ theme: "dark" }));
      }, theme);
      try {
        const page = await context.newPage(), errors = [], screens = [];
        page.on("pageerror", error => errors.push(error.message));
        let taps = 0;
        const state = () => page.evaluate(() => window.__repforgeEntryState?.());
        const tap = async selector => { await page.locator(selector).click(); taps++; };
        const record = async name => {
          await page.waitForFunction(() => !document.querySelector("#onbBody .is-push-over,#onbBody .is-push-under"));
          screens.push(name);
          if (required.includes(name) || optional.includes(name)) assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true,
            `${cell}: ${name} has no horizontal overflow`);
          // A squeezed answer stacks its letters inside the page, so the check above cannot see it.
          if (!text200) assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#onbBody .radio-card__body")]
            .filter(body => body.scrollWidth > body.clientWidth + 1).map(body => body.textContent)), [],
            `${cell}: ${name} gives every answer the width of its words`);
          if (output) {
            const folder = join(output, cell); mkdirSync(folder, { recursive: true });
            await page.screenshot({ path: join(folder, `${String(screens.length).padStart(2, "0")}-${name}.png`) });
          }
        };
        // Continue's ink and boundary, beside what the disabled tokens resolve to on this theme.
        let continueLook = null;
        const look = () => page.evaluate(async () => {
          const next = document.querySelector("#onbNext");
          // The same button was enabled a screen ago: read it once its colour transition has ended.
          await Promise.all(next.getAnimations().map((animation) => animation.finished.catch(() => {})));
          const style = getComputedStyle(next);
          const probe = document.createElement("span");
          probe.style.cssText = "color:var(--color-disabled-reason);border:1px solid var(--boundary-decorative)";
          next.parentElement.append(probe);
          const token = getComputedStyle(probe), resolved = { ink: token.color, boundary: token.borderTopColor };
          probe.remove();
          return { disabled: next.disabled, color: style.color, border: style.borderTopColor,
            disabledInk: resolved.ink, disabledBoundary: resolved.boundary };
        });
        await page.goto(BASE); await waitForAppBoot(page, { base: BASE });
        if (text200) await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
        assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
        assert.ok((await page.locator("html").getAttribute("lang")).startsWith(language));
        await record("landing"); await tap("#firstRunCreate");
        for (const step of [...required, ...(full ? optional : ["split"])]) {
          assert.equal((await state()).step, step, `${cell}: question order`);
          assert.equal(await page.locator("dialog#guideDialog[open]").count(), 0, "no entry guide interrupts the questions");
          if (required.includes(step)) assert.equal(await page.locator("#onbBuild").isVisible(), false,
            "Build is withheld until all required questions are answered");
          // The bar fills by the same count its label prints.
          const progress = await page.evaluate(() => {
            const [n, total] = document.querySelector("#onbStepLabel").textContent.match(/\d+/g).map(Number);
            const track = document.querySelector("#onbSegbar").getBoundingClientRect().width;
            const fill = document.querySelector("#onbSegbar .segbar__seg").getBoundingClientRect().width;
            return { label: n / total, bar: fill / track };
          });
          assert.ok(Math.abs(progress.label - progress.bar) < .02, `${cell}: ${step} bar and label agree (${JSON.stringify(progress)})`);
          if (step === "session_length") assert.equal(await page.locator("#onbNext").isVisible(), true,
            `${cell}: 60 minutes is already chosen, so Continue accepts it`);
          if (step === "split") await page.locator('[data-entry-pick="splitPreference"]').first()
            .locator(".radio-card__cap").waitFor({ state: "visible" });
          await record(step);
          if (step === "split") {
            assert.equal(await page.locator("#onbBuild").isVisible(), true, "Build is available after the required six");
            continueLook = await look();
            assert.equal(continueLook.disabled, false, `${cell}: the split screen's Continue is enabled`);
            if (!full) { await tap("#onbBuild"); break; }
          }
          // Optional Basics screens (sex) never block Continue even before a choice is tapped.
          if (step === "sex") {
            const open = await look();
            assert.equal(open.disabled, false, `${cell}: Continue stays enabled on the optional sex screen`);
          }
          if (picks[step]) {
            const [key, value] = picks[step];
            await tap(`[data-entry-pick="${key}"][data-entry-val="${value}"]`);
          } else await tap("#onbNext");
          await page.waitForFunction(previous => window.__repforgeEntryState?.()?.step !== previous, step);
        }
        await page.waitForFunction(() => window.__repforgeEntryState?.()?.step === "result", null, { timeout: 30000 });
        await record("result");
        const definition = (await state()).result.preview.programDefinition;
        if (output) writeFileSync(join(output, cell, "definition.json"), JSON.stringify(definition, null, 2));
        if (!full) baseline = definition;
        else assert.deepEqual(definition, baseline, "skipping optionals generates the same program as accepting the old defaults");
        await tap("#entryActivate");
        await page.waitForFunction(() => window.__repforgeWorkoutDraft.state()?.programMeta?.onboarded === true &&
          !document.querySelector("#onboarding")?.classList.contains("active"));
        assert.equal(await page.locator("#effortChoiceSheet").isVisible(), false);
        await record("today"); await tap("#startWorkout");
        await page.locator("#workoutShell").waitFor({ state: "visible" });
        await record("workout");
        assert.equal(taps, full ? 19 : 10, `${cell}: taps to the first set screen`);
        assert.equal(screens.length, full ? 20 : 11, `${cell}: screens to the first set screen`);
        assert.deepEqual(errors, []);
        if (output) writeFileSync(join(output, cell, "walk.json"), JSON.stringify({ cell, taps, screens }, null, 2));
        console.log(`${cell}: ${taps} taps, ${screens.length} screens: ${screens.join(", ")}`);
        walks++;
      } finally { await context.close(); }
    }
  }
  return walks;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const browser = await launchChromium({ guides: "live" });
  try { await verifyApprovedPath(browser); } finally { await browser.close(); }
}
