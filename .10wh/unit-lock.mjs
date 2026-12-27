// How long a unit change takes with a workout in progress, on main and with the lock: until the save has ended, and
// until the screen shows the new unit everywhere. With the lock the control is disabled for that second time.
import { variants, launch, serve, openSeeded, enterWorkout, logSet, throttle, stats, SIZES, OUT } from "./lib.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
const all = {}, browser = await launch();
const line = (values) => { const s = stats(values); return `median ${s.median.toFixed(0)}, worst ${s.max.toFixed(0)} ms`; };
const SAVE = "#workout.is-focus .exercise.is-current .saveset";
for (const [size, cpu, changes, workout] of [["month", 1, 20, true], ["year", 1, 20, true], ["year", 1, 20, false], ["five", 1, 6, true], ["five", 1, 6, false], ["year", 4, 6, true]]) for (const [variant, dir] of variants) {
  const site = await serve(dir), key = `${size}, cpu ${cpu}x, ${workout ? "workout in progress" : "no workout"}, ${variant === "head" ? "lock" : "main"}`;
  try {
    const { context, page, fits } = await openSeeded(browser, site.url, SIZES[size]);
    await page.addLocatorHandler(page.locator("dialog#guideDialog[open]"), () => page.locator("#guideDialogOk").click());
    if (workout) {
      await enterWorkout(page);
      await logSet(page);
      await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
      await page.click("#leaveWorkout");
    }
    await page.click("#openSettings");
    await page.evaluate(() => window.__repforgeStorage.flush());
    await throttle(page, { cpu });
    const read = () => page.evaluate(() => ({ setting: window.__repforgeWorkoutDraft.state().settings.unit, workout: JSON.parse(localStorage.getItem("repforge_draft_v1") || "null")?.program.unit, control: document.querySelector("#unit").value, message: document.querySelector("#toast")?.textContent.trim() }));
    const rows = [];
    for (let i = 0; i < changes; i++) {
      const unit = i % 2 ? "kg" : "lb";
      const row = await page.evaluate(async (next) => {
        const button = document.querySelector(`#unitSegments [data-value="${next}"]`), label = document.querySelector("#minJumpUnit");
        const from = performance.now(); let locked = null, longest = 0;
        const tasks = new PerformanceObserver((list) => { for (const t of list.getEntries()) longest = Math.max(longest, t.duration); });
        tasks.observe({ type: "longtask" });
        new MutationObserver((_, observer) => { if (!button.disabled) { observer.disconnect(); locked = performance.now() - from; } }).observe(button, { attributes: true, attributeFilter: ["disabled"] });
        const drawn = new Promise((resolve) => {
          new MutationObserver((_, observer) => { if (label.textContent === next) { observer.disconnect(); resolve(performance.now() - from); } }).observe(label, { childList: true, characterData: true, subtree: true });
          setTimeout(() => resolve(null), 60000 / 2);
        });
        button.click();
        const locks = button.disabled;
        await window.__repforgeStorage.flush();
        const saved = performance.now() - from, shown = await drawn;
        await new Promise((resolve) => setTimeout(resolve, 100));
        tasks.disconnect();
        return { saved, shown, locked, locks, longest };
      }, unit);
      const at = await read();
      if (row.shown === null || at.setting !== unit || (workout && at.workout !== unit)) { console.log(`${key}, change ${i + 1}: NOT STORED, asked ${unit}, ${JSON.stringify(at)}, still disabled ${await page.locator("#unitSegments button").first().isDisabled()}, save ended after ${row.saved.toFixed(0)} ms`); break; }
      rows.push(row);
    }
    all[key] = rows;
    if (rows.length) console.log(`${key} (${SIZES[size]} workouts, localStorage copy ${fits ? "yes" : "no"}), n=${rows.length}: save ended ${line(rows.map((r) => r.saved))}; new unit on the screen ${line(rows.map((r) => r.shown))}; page frozen at one time ${line(rows.map((r) => r.longest))}${variant === "head" ? `; control disabled ${line(rows.map((r) => r.locked))}` : ""}`);
    if (workout && rows.length) {
      const memory = () => page.evaluate(() => { const d = window.__repforgeWorkoutDraft.current(); return { unit: d?.program.unit, revision: d?.revision }; });
      const left = await memory();
      await page.click("#settingsBack");
      await page.click("#todayLiveResume");
      await page.waitForSelector(SAVE);
      const back = await memory();
      await logSet(page);
      await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
      const stored = await page.evaluate(() => { const d = JSON.parse(localStorage.getItem("repforge_draft_v1")); return { unit: d.program.unit, revision: d.revision }; });
      console.log(`  resumed: in memory ${JSON.stringify(left)} -> ${JSON.stringify(back)}, stored after one more set ${JSON.stringify(stored)}`);
    }
    await context.close();
  } catch (error) { console.log(`${key}: ${error.message.slice(0, 200)}`); }
  await site.close();
}
await browser.close();
mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/unit-lock.json`, JSON.stringify(all));
