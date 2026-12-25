import { serve, launch, openSeeded, BASE, OUT } from "./lib.mjs"; import { join } from "node:path";
const server = await serve(BASE), browser = await launch();
for (const sessions of [0, 13]) {
  const { context, page } = await openSeeded(browser, server.url, sessions);
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("console", m.text().slice(0, 300))); page.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 300)));
  await page.evaluate(() => window.__repforgeEnterWorkout({ day: window.__repforgeBlockPlace().rows[0].day }));
  await page.waitForSelector("#workout.is-focus .exercise.is-current .saveset", { timeout: 30000 });
  await page.screenshot({ path: join(OUT, `a-${sessions}.png`) });
  console.log(sessions, await page.evaluate(() => [...document.querySelectorAll("#workout .exercise.is-current input")].map((e) => JSON.stringify({ k: e.dataset.k, m: e.dataset.metricId, t: e.type, v: e.value, cls: e.className })).join("\n")));
  console.log(await page.evaluate(() => [...document.querySelectorAll("#workout .exercise.is-current .saveset")].map((e) => e.outerHTML.slice(0, 300)).join("\n")));
  await page.evaluate(() => { document.querySelectorAll("#workout .exercise.is-current input").forEach((el) => { const k = el.dataset.k || ""; if (k.endsWith("_load") || el.dataset.metricId === "2555c6f170d8805cafa6d16d3fdddbaa") el.value = "60"; else if (k.endsWith("_reps") || el.dataset.metricId === "2555c6f170d88072bbf6d9ad3f16ea86") el.value = "8"; else if (k.endsWith("_rir")) el.value = "1"; el.dispatchEvent(new Event("input", { bubbles: true })); }); });
  await page.waitForTimeout(800);
  await page.locator("#workout .exercise.is-current .saveset").first().click({ timeout: 5000 }).catch((e) => console.log("click", String(e).split("\n")[0]));
  await page.waitForTimeout(1500); await page.screenshot({ path: join(OUT, `b-${sessions}.png`) });
  console.log(await page.evaluate(() => JSON.stringify(Object.values(window.__repforgeWorkoutDraft.current()?.exercises || {}).slice(0, 1).map((x) => Object.values(x.sets).map((s) => ({ c: s.completion, role: s.role, o: s.origin }))))));
  await context.close();
}
await browser.close(); await server.close();
