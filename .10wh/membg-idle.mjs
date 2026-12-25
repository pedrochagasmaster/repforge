// What runs while the user does nothing: main-thread ms per minute, frames, paints, timers, on every screen.
import { serve, launch, openSeeded, enterWorkout, logSet, throttle, SIZES, BASE } from "./lib.mjs";
import { idle, traced, counters, sleep, save } from "./membg-util.mjs";
const server = await serve(BASE), rows = [];
const browser = await launch();
async function measure(name, page, cdp, { trace = true } = {}) {
  await sleep(1500); const m = await idle(browser, page, cdp, 6000), t = trace ? await traced(browser, page, 2500) : null;
  rows.push({ name, ...m, trace: t }); console.log(`\n${name}\n  ${JSON.stringify(m)}\n  ${JSON.stringify(t)}`);
}
const tab = (page, v) => page.evaluate((v) => document.querySelector(`nav button[data-view="${v}"]`).click(), v);
const safe = async (name, fn) => { try { await fn(); } catch (e) { console.log(`${name} FAILED ${String(e).split("\n").slice(0, 3).join(" | ")}`); } };
const opts = { contextOptions: { reducedMotion: "no-preference" } };
async function open(sessions, extra = {}) {
  const r = await openSeeded(browser, server.url, sessions, { ...opts, ...extra, settle: false }); await r.page.addInitScript(counters);
  await r.page.reload({ waitUntil: "load" }); await r.page.waitForFunction(() => window.__repforgeBooted === true && !document.getElementById("bootSplash"), null, { timeout: 120000 });
  await r.page.evaluate(() => { window.closeFirstRun?.(); window.closeTour?.(); }); const cdp = await r.page.context().newCDPSession(r.page); await cdp.send("Performance.enable"); return { ...r, cdp };
}
// Landing: a visitor with no program
await safe("landing", async () => { const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "en-US", reducedMotion: "no-preference" }); const page = await context.newPage(); await page.addInitScript(counters); await page.goto(server.url, { waitUntil: "load" }); await page.waitForFunction(() => window.__repforgeBooted === true, null, { timeout: 60000 }); const cdp = await context.newCDPSession(page); await cdp.send("Performance.enable"); await measure("landing top", page, cdp); await context.close(); });
const { context, page, cdp } = await open(SIZES.month);
await safe("tabs", async () => {
  await measure("today, no session", page, cdp);
  for (const [n, v] of [["progress", "stats"], ["history", "history"], ["program", "program"]]) { await tab(page, v); await measure(`${n}, no session`, page, cdp); }
  await tab(page, "log");
  await page.evaluate(() => window.__repforgeOpenLibrary()); await sleep(2500); await measure("exercise library", page, cdp); await page.evaluate(() => window.closeLibrary?.()); await sleep(500);
});
await safe("focus", async () => {
  await tab(page, "log"); await enterWorkout(page); await measure("focus, no rest", page, cdp);
  for (let i = 0; i < 4 && !(await page.evaluate(() => window.__repforgeRest.state().active)); i++) { await logSet(page); await sleep(700); }
  console.log("rest", JSON.stringify(await page.evaluate(() => window.__repforgeRest.state())));
  await page.evaluate(() => window.__repforgeRest.setLeft(170000, { lengthSec: 180 })); await measure("focus, rest running", page, cdp);
  await page.evaluate(() => window.__repforgeRest.setLeft(170000, { lengthSec: 180 })); await page.evaluate(() => document.querySelector("#restTab").click()); await sleep(600); await measure("focus, rest sheet open", page, cdp);
  await page.evaluate(() => document.querySelector("#restSheetClose").click()); await sleep(600);
  await page.evaluate(() => document.querySelector("#restHold").click()); await sleep(300); console.log("rest", JSON.stringify(await page.evaluate(() => window.__repforgeRest.state()))); await measure("focus, rest paused", page, cdp); await page.evaluate(() => document.querySelector("#restHold").click()); await sleep(300);
  await page.evaluate(() => window.__repforgeRest.setLeft(-30000, { lengthSec: 180 })); await measure("focus, rest over (+0:30)", page, cdp);
  console.log("rest", JSON.stringify(await page.evaluate(() => window.__repforgeRest.state())));
  // leave Focus to Today with the rest running
  await page.evaluate(() => window.__repforgeRest.setLeft(170000, { lengthSec: 180 }));
  await page.evaluate(() => document.querySelector("#leaveWorkout").click()); await sleep(900);
  console.log("body", await page.evaluate(() => document.body.className));
  await measure("today, live card, rest running", page, cdp);
  await tab(page, "stats"); await measure("progress, mini bar, rest running", page, cdp);
  await page.evaluate(() => window.__repforgeRest.setLeft(-600000, { lengthSec: 180 })); await measure("progress, mini bar, rest over (+10:00)", page, cdp);
  await page.evaluate(() => document.querySelector("#restStop").click()); await sleep(300); console.log("rest", JSON.stringify(await page.evaluate(() => window.__repforgeRest.state())));
  await measure("progress, mini bar, no rest", page, cdp);
  await tab(page, "log"); await measure("today, live card, no rest", page, cdp);
});
save("idle.json", rows); await context.close(); await browser.close(); await server.close();
