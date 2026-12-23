#!/usr/bin/env node
/**
 * The rest timer redesign (owner-approved mock, 2026-10-23), driven through the real Focus screen:
 *
 *   - the header is the same height with no rest, during a rest and after the bell (no rest pill in it);
 *   - the rest tab exists only during or after a rest, and a logged set raises it;
 *   - every capability still works from the sheet behind the tab: -30s, +30s, Pause and Resume, a preset, Restart and
 *     End rest; with no rest, the actions sheet's Rest timer row opens it on Start, and Start starts one;
 *   - depletion is continuous: the tab's ring and the shelf's edge differ between two frames;
 *   - the bell plays one soft flick, once, and none under reduced motion;
 *   - a bell that passes while the page is hidden shows the done state on return, with no flick;
 *   - a reload (the rest-done notice's tap reloads the app) keeps a running rest, an overrun and a held rest where they
 *     stood, and the bell does not ring again; a rest never outlives its workout.
 *
 * Run: node test/rest-timer.mjs
 * Requires a static server on REPFORGE_URL (default http://localhost:8000/).
 */
import { launchChromium } from "./browser.mjs";
import { installSeedProgram, seedProgram } from "./fixtures/seed-program.mjs";
import { openCatalogState } from "./fixtures/catalog-state.mjs";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STATE_KEY as KEY } from "./lib/storage-names.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";

const results = { passed: 0, failed: 0 };
function assert(cond, name, detail) {
  if (cond) {
    results.passed++;
    console.log(`  ✓ ${name}`);
  } else {
    results.failed++;
    console.log(`  ✗ ${name}`);
    if (detail != null) console.log(`    ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }
}
const phase = (n) => console.log(`\n${n}`);

async function waitForApp(page) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.evaluate(() => {
    window.closeFirstRun?.();
    const el = document.querySelector("#onboarding");
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function") window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function") window.closeTour();
  });
}

async function focusPage(browser, { reducedMotion = "no-preference", clock = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", isMobile: true, hasTouch: true, reducedMotion });
  const page = await context.newPage();
  if (clock) await page.clock.install();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise((res) => { const r = indexedDB.deleteDatabase("repforge"); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await installSeedProgram(page, { key: KEY, waitFor: waitForApp });
  await page.evaluate((d) => window.__repforgeEnterWorkout({ day: d }), seedProgram()[0].day);
  await page.waitForSelector("#workout.is-focus .exercise.is-current .focus-shelf", { timeout: 10000 });
  await page.evaluate(() => window.__repforgeGuides?.dismissAll?.());
  return { context, page, errors };
}

/** Fill the current set's fields through the draft and log it with the shelf's own button. */
async function logSet(page) {
  await page.evaluate(async () => {
    const api = window.__repforgeWorkoutDraft, draft = api.current(), id = draft.session.selectedExerciseId;
    const ex = draft.exercises[id], setId = ex.setOrder.find((sid) => ex.sets[sid].completion === "pending" && ex.sets[sid].role !== "warmup");
    const set = ex.sets[setId];
    if (Array.isArray(set.programmed.metrics)) {
      for (const metric of set.programmed.metrics) {
        await api.dispatch("editMetricValue", { exerciseInstanceId: id, setId, metricId: metric.id, value: /rep/i.test(metric.semantic || "") ? "8" : "60" });
      }
    } else {
      await api.dispatch("editSetField", { exerciseInstanceId: id, setId, field: "load", value: "60" });
      await api.dispatch("editSetField", { exerciseInstanceId: id, setId, field: "reps", value: "8" });
    }
    await api.dispatch("editSetField", { exerciseInstanceId: id, setId, field: "rir", value: "1" });
    await api.flush();
    window.renderWorkout?.();
  });
  await page.locator("#workout .exercise.is-current .focus-shelf .saveset").click();
}

const read = (page) => page.evaluate(() => {
  const tab = document.querySelector("#restTab");
  const shown = (el) => !!el && el.getClientRects().length > 0;
  return {
    header: document.querySelector(".wo-head")?.getBoundingClientRect().height,
    chip: !!document.querySelector("#woRest"),
    tab: shown(tab), done: !!tab?.classList.contains("is-done"),
    label: tab?.querySelector(".resttab__label")?.textContent || "", time: tab?.querySelector(".resttab__time")?.textContent || "",
    ring: !!tab?.querySelector(".restring, svg, .icon-mask--check"),
    edge: document.querySelector(".restlight__half")?.style.strokeDasharray || "",
    restEnd: window.__repforgeRest.state().active, left: RestDialUi.restLeftMs(), paused: window.__repforgeRest.state().pausedMs, length: window.__repforgeRest.state().lengthSec,
    sheet: !!document.querySelector("#restSheet.is-open"),
    hold: document.querySelector("#restHold")?.dataset.mode || "",
    dialTime: document.querySelector("#restDialTime")?.textContent || "",
    flicks: window.__repforgeRest.flicks(),
    inCard: document.querySelectorAll("#workout .restinline, #workout .restpad, #workout [data-rest-act]").length,
  };
});


// A change of the painted seconds also proves the timer's interval has run.
const waitForRestTimeChange = async (page) => {
  const time = await page.locator("#restTab .resttab__time").textContent();
  await page.waitForFunction((time) => document.querySelector("#restTab .resttab__time")?.textContent !== time, time);
};

const waitForSheetSettled = (page) => page.waitForFunction(() => {
  const sheet = document.querySelector("#restSheet");
  return sheet?.classList.contains("is-open") && !sheet.getAnimations({ subtree: true }).some((animation) => animation.playState === "running");
});

/** Colours at CSS-pixel points of a screenshot of the viewport, decoded in the page as the rendered checker does. */
async function pixelsAt(page, points) {
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(async ({ png, points }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const scale = canvas.width / innerWidth;
    return points.map(([x, y]) => [...context.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data].slice(0, 3));
  }, { png, points });
}

/** Points just inside the panel's contour: one row under the shelf's top edge, clear of the tab, and down both of the
 *  tab's inner sides. The surface colour they must all show, resolved from the token. */
const panelProbe = (page) => page.evaluate(() => {
  const shelf = document.querySelector("#workout .exercise.is-current .focus-shelf"), tab = document.querySelector("#restTab");
  const s = shelf.getBoundingClientRect(), t = tab.getBoundingClientRect();
  const probe = document.createElement("i");
  probe.style.cssText = "position:fixed;background:var(--color-surface)";
  document.body.append(probe);
  const surface = getComputedStyle(probe).backgroundColor.match(/\d+/g).slice(0, 3).map(Number);
  probe.remove();
  const points = [], y = Math.ceil(s.top) + 1;
  for (let x = s.left + 34; x < s.right - 34; x += 8) if (x < t.left - 14 || x > t.right + 14) points.push([x, y]);
  for (let ty = t.top + 18; ty < s.top - 2; ty += 3) points.push([t.left + 3, ty], [t.right - 3, ty]);
  return { surface, points };
});
const offSurface = (colours, surface) => colours.map((c, i) => [i, c]).filter(([, c]) => c.some((v, k) => Math.abs(v - surface[k]) > 2));

/** The reach the prototype's reach() gives for `share` of the rest left, from the contour's own half path: the shelf's
 *  edge carries the first 70% of the rest and the tab's outline (up to where it meets the shelf's top) the last 30%. */
const reachProbe = (page, share) => page.evaluate((share) => {
  window.__repforgeRest.setLeft(Math.round(share * RestDialUi.restPlanSec() * 1000), { held: true });
  RestDialUi.syncRest();
  const half = document.querySelector(".restlight__half"), svg = half.ownerSVGElement;
  const T = document.querySelector("#workout .exercise.is-current .focus-shelf").getBoundingClientRect().top - svg.getBoundingClientRect().top;
  const length = half.getTotalLength();
  let lo = 0, hi = length;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (half.getPointAtLength(mid).y >= T - 0.01) hi = mid; else lo = mid; }
  const tab = hi, expected = share < 0.3 ? share / 0.3 * tab : tab + (share - 0.3) / 0.7 * (length - tab);
  const lit = +(half.style.strokeDasharray.split(/[ ,]+/)[2] || NaN);
  return { share, lit, expected: Math.round(expected * 100) / 100, length: Math.round(length), tab: Math.round(tab) };
}, share);

const browser = await launchChromium();
try {
  phase("No rest, a logged set, the bell: the header never moves, and the tab is there only for the rest");
  {
    const { context, page, errors } = await focusPage(browser, { clock: true });
    const idle = await read(page);
    assert(!idle.chip && !idle.tab && !idle.restEnd, "no rest pill in the header, and no tab with no rest", idle);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const running = await read(page);
    assert(running.tab && !running.done && running.label === "Rest" && /^\d:\d\d$/.test(running.time),
      "a logged set raises the tab: Rest and the time", running);
    assert(running.inCard === 0, "no clock or rest pads in the card or the shelf: the tab and the sheet carry the rest", running);
    assert(Math.abs(running.header - idle.header) < 0.5, "the header is the same height during the rest", { idle: idle.header, running: running.header });

    phase("Depletion is continuous");
    const a = await read(page);
    await page.waitForFunction((edge) => document.querySelector(".restlight__half")?.style.strokeDasharray !== edge, a.edge);
    const b = await read(page);
    assert(!a.ring && a.edge && b.edge && a.edge !== b.edge, "the tab is words only, and the shelf's edge differs between two frames", { a: [a.ring, a.edge], b: [b.ring, b.edge] });

    phase("Every capability works from the sheet behind the tab");
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    let s = await read(page);
    assert(s.sheet && s.hold === "pause" && /^\d:\d\d$/.test(s.dialTime), "the tab opens the sheet: the dial's time, and Pause", s);
    await page.locator("#restMinus").click();
    const minus = await read(page);
    assert(s.left - minus.left > 25000, "-30s takes thirty seconds off the clock", { before: s.left, after: minus.left });
    await page.locator("#restPlus").click();
    const plus = await read(page);
    assert(plus.left - minus.left > 25000, "+30s adds thirty seconds", { before: minus.left, after: plus.left });
    await page.locator("#restHold").click();
    const held = await read(page);
    assert(held.paused != null && held.hold === "resume", "Pause holds the clock, and the primary control becomes Resume", held);
    await page.clock.fastForward(300);
    await page.clock.resume();
    const still = await read(page);
    assert(still.left === held.left, "a held clock does not move", { held: held.left, later: still.left });
    await page.locator("#restHold").click();
    const resumed = await read(page);
    assert(resumed.paused == null && resumed.hold === "pause", "Resume lets it go", resumed);
    await page.locator('#restPresets [data-value="180"]').click();
    await page.waitForFunction(() => window.__repforgeRest.state().lengthSec === 180);
    const preset = await read(page);
    assert(preset.length === 180 && preset.left > 175000, "a preset restarts the rest at its length", preset);
    await page.locator("#restMinus").click();
    await page.locator("#restReset").click();
    const restarted = await read(page);
    assert(restarted.left > 175000, "Restart runs the rest again from its full length", restarted);
    await page.locator("#restStop").click();
    await page.waitForFunction(() => !document.querySelector("#restSheet.is-open"), undefined, { timeout: 5000 });
    const ended = await read(page);
    assert(!ended.restEnd && !ended.tab, "End rest ends it and closes the sheet; the tab is gone", ended);

    phase("With no rest, the actions sheet opens the timer on Start");
    await page.locator("#workoutRestBtn").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    const idleSheet = await read(page);
    assert(idleSheet.hold === "start" && idleSheet.dialTime === "3:00", "the idle sheet offers Start, the dial at the length set", idleSheet);
    await page.locator("#restHold").click();
    const started = await read(page);
    assert(started.restEnd && started.hold === "pause", "Start starts the rest", started);
    await page.locator("#restSheetClose").click();
    await page.waitForFunction(() => !document.querySelector("#restSheet.is-open"), undefined, { timeout: 5000 });

    phase("The bell: one soft flick, once");
    const before = await read(page);
    await page.evaluate(() => { window.__repforgeRest.expire(0); document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForFunction(() => document.querySelector("#restTab")?.classList.contains("is-done"));
    await waitForRestTimeChange(page);
    const bell = await read(page);
    assert(bell.done && bell.label === "Rest done" && bell.flicks === before.flicks + 1, "the bell plays one flick along the shelf's edge and the tab says Rest done", { before: before.flicks, bell });
    assert(Math.abs(bell.header - idle.header) < 0.5, "the header is the same height after the bell", { idle: idle.header, bell: bell.header });
    await waitForRestTimeChange(page);
    await waitForRestTimeChange(page);
    const later = await read(page);
    assert(later.flicks === bell.flicks && /^\+0:0\d$/.test(later.time), "it does not repeat, and the overrun counts up", later);

    phase("A bell that passes while the page is hidden: the done state on return, no flick");
    await page.evaluate(() => RestDialUi.startRest(60));
    await page.waitForFunction(() => window.__repforgeRest.state().ticking && !document.querySelector("#restTab")?.classList.contains("is-done"));
    const flicksBefore = (await read(page)).flicks;
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(() => document.visibilityState === "hidden");
    await page.evaluate(() => window.__repforgeRest.expire(4));
    await page.waitForFunction(() => window.__repforgeRest.state().rang);
    await page.evaluate(() => {
      delete document.hidden; delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(() => document.querySelector("#restTab")?.classList.contains("is-done"));
    const back = await read(page);
    assert(back.done && back.flicks === flicksBefore && /^\+0:0\d$/.test(back.time), "the tab shows Rest done and the overrun, and no flick plays", { flicksBefore, back });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }


  phase("The light behind the panel (owner, 2026-10-28): one contour, light only outside it, from the clock");
  {
    const { context, page, errors } = await focusPage(browser, { clock: true });
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.evaluate(() => { window.__repforgeRest.setLeft(Math.round(0.5 * RestDialUi.restPlanSec() * 1000)); RestDialUi.syncRest(); });
    await page.waitForFunction(() => !!document.querySelector(".restlight__shape")?.getBoundingClientRect().width);

    const contour = await page.evaluate(() => {
      const shelf = document.querySelector("#workout .exercise.is-current .focus-shelf"), tab = document.querySelector("#restTab");
      const shapes = shelf.querySelectorAll(".restlight__shape"), shape = shapes[0]?.getBoundingClientRect();
      const s = shelf.getBoundingClientRect(), t = tab.getBoundingClientRect(), ts = getComputedStyle(tab), ss = getComputedStyle(shelf);
      return { shapes: shapes.length, tabShadow: ts.boxShadow, tabBg: ts.backgroundColor, shelfShadow: ss.boxShadow, shelfBg: ss.backgroundColor,
        covers: !!shape && shape.top <= t.top + 0.5 && shape.bottom >= s.bottom - 0.5 && Math.abs(shape.width - s.width) < 0.5 };
    });
    assert(contour.shapes === 1 && contour.covers && contour.tabShadow === "none" && contour.tabBg === "rgba(0, 0, 0, 0)"
      && contour.shelfShadow === "none" && contour.shelfBg === "rgba(0, 0, 0, 0)",
      "the tab and the shelf are one contour: one shape from the tab's top to the shelf's foot, and no separate tab or shelf box or shadow", contour);

    const running = await panelProbe(page);
    const runningOff = offSurface(await pixelsAt(page, running.points), running.surface);
    assert(running.points.length > 20 && runningOff.length === 0, "during the rest no light falls inside the panel: every pixel just inside the contour is the panel's colour",
      { points: running.points.length, off: runningOff.slice(0, 6), surface: running.surface });

    const reaches = [];
    for (const share of [1, 0.8, 0.65, 0.3, 0.15, 0.05]) reaches.push(await reachProbe(page, share));
    assert(reaches.every((r) => Math.abs(r.lit - r.expected) < 1), "the lit length follows reach(): the shelf's edge carries the first 70% of the rest, the tab's outline the last 30%", reaches);

    const pausedEdge = await page.locator(".restlight__half").first().evaluate((el) => el.style.strokeDasharray);
    await page.clock.fastForward(600);
    await page.clock.resume();
    const paused = await page.evaluate((edge) => {
      const svg = document.querySelector(".restlight"), core = svg.querySelector(".restlight__core"), half = svg.querySelector(".restlight__half");
      const probe = document.createElement("i");
      probe.style.cssText = "position:fixed;color:var(--ink-faint)";
      document.body.append(probe);
      const faint = getComputedStyle(probe).color;
      probe.remove();
      const before = edge;
      return { paused: svg.classList.contains("is-paused"), stroke: getComputedStyle(core).stroke, faint, before, after: half.style.strokeDasharray,
        opacity: +getComputedStyle(svg.querySelector(".restlight__light")).opacity };
    }, pausedEdge);
    assert(paused.paused && paused.stroke === paused.faint && paused.before === paused.after && Math.abs(paused.opacity - 0.62 * 0.55) < 0.01,
      "held, the light keeps its length and turns ink-faint at 55%", paused);

    await page.evaluate(() => { window.__repforgeRest.setLeft(Math.round(0.4 * RestDialUi.restPlanSec() * 1000), { held: false }); RestDialUi.syncRest(); });
    await page.waitForFunction(() => window.__repforgeRest.state().ticking && !document.querySelector(".restlight")?.classList.contains("is-paused"));
    const flick = await page.evaluate(() => {
      const seen = [];
      const origin = Element.prototype.animate;
      Element.prototype.animate = function (...args) { const run = origin.apply(this, args); seen.push({ run, on: this.getAttribute("class") || "" }); return run; };
      window.__repforgeRest.expire(0); RestDialUi.syncRest(); RestDialUi.playRestFlick();
      Element.prototype.animate = origin;
      for (const entry of seen) entry.id = entry.run.id;
      const runs = document.getAnimations().filter((a) => String(a.id).startsWith("rest-flick"));
      for (const run of runs) { run.pause(); run.currentTime = 200; }
      return { seen: seen.map((r) => `${r.id}:${r.on}`), durations: runs.map((r) => r.effect.getTiming().duration) };
    });
    // A paused frame of the flick, near its peak: the sweep is running out from the clock, and still nothing is inside.
    const peak = await panelProbe(page);
    const peakOff = offSurface(await pixelsAt(page, peak.points), peak.surface);
    assert(flick.seen.join() === "rest-flick-sweep:restlight__half,rest-flick-sweep:restlight__half,rest-flick:restlight__lit" && flick.durations.every((d) => d === 600),
      "the zero flick is one 600ms run of the light, with its sweep out along both halves", flick);
    assert(peakOff.length === 0, "mid-flick no light falls inside the panel", { off: peakOff.slice(0, 6), surface: peak.surface });
    const settled = await page.evaluate(async () => {
      for (const run of document.getAnimations().filter((a) => String(a.id).startsWith("rest-flick"))) run.finish();
      await new Promise((r) => requestAnimationFrame(r));
      const half = document.querySelector(".restlight__half");
      return { runs: document.getAnimations().filter((a) => String(a.id).startsWith("rest-flick") && a.playState === "running").length,
        rim: getComputedStyle(document.querySelector(".restlight__lit")).opacity, lit: +(half.style.strokeDasharray.split(/[ ,]+/)[2]), length: half.getTotalLength() };
    });
    assert(settled.runs === 0 && settled.rim === "0.2" && Math.abs(settled.lit - settled.length) < 1, "after the flick a faint steady rim stands the whole way round", settled);

    const themes = await page.evaluate(() => {
      const core = document.querySelector(".restlight__core"), bloom = document.querySelector(".restlight__bloom"), light = document.querySelector(".restlight__light");
      const read = () => ({ core: getComputedStyle(core).stroke, bloom: getComputedStyle(bloom).stroke, gain: +getComputedStyle(light).opacity });
      const was = document.documentElement.dataset.theme;
      document.documentElement.dataset.theme = "light"; const light_ = read();
      document.documentElement.dataset.theme = "dark"; const dark = read();
      if (was) document.documentElement.dataset.theme = was; else delete document.documentElement.dataset.theme;
      return { light: light_, dark };
    });
    assert(themes.light.gain === 0.62 && themes.light.core === themes.light.bloom && themes.dark.gain === 1 && themes.dark.core === "rgb(255, 180, 138)"
      && themes.dark.bloom !== themes.dark.core, "in dark the core is a light tint and the bloom the accent; in light the light is quieter (x0.62)", themes);

    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] });
    const clear = await page.evaluate(() => [...document.querySelectorAll(".restlight__bloom")].map((el) => getComputedStyle(el).display)
      .concat(getComputedStyle(document.querySelector(".restlight__core")).display));
    assert(clear.join() === "none,none,inline", "under reduced transparency there is no bloom, only the core hairline", clear);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("Reduced motion: no flick at the bell");
  {
    const { context, page, errors } = await focusPage(browser, { reducedMotion: "reduce" });
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    // The seam stops the tick; a visibility change re-reads the clock, as the catalog's rest-done scenario does.
    await page.evaluate(() => { window.__repforgeRest.expire(0); document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForFunction(() => document.querySelector("#restTab")?.classList.contains("is-done"));
    const r = await read(page);
    const glow = await page.evaluate(() => document.getAnimations().filter((a) => String(a.id).startsWith("rest-flick")).length);
    const rim = await page.evaluate(() => getComputedStyle(document.querySelector(".restlight__lit")).opacity);
    assert(r.done && r.flicks === 0 && glow === 0 && rim === "0.2", "the tab goes to Rest done at once, with no flick or sweep: the light is the steady rim", { r, glow, rim });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }
  phase("The tab is words only (owner, 2026-10-29): running, paused and done each say their state, and a press dims");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const look = () => page.evaluate(() => {
      const tab = document.querySelector("#restTab"), label = tab.querySelector(".resttab__label"), time = tab.querySelector(".resttab__time");
      const ink = (token) => { const i = document.createElement("i"); i.style.color = `var(${token})`; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
      return { label: label.textContent, time: time.textContent, aria: tab.getAttribute("aria-label") || "",
        labelColor: getComputedStyle(label).color, timeColor: getComputedStyle(time).color,
        ink: ink("--color-ink"), secondary: ink("--color-ink-secondary"), accent: ink("--accent-deep"),
        ring: !!tab.querySelector(".restring, svg, .icon-mask--check") };
    });
    const running = await look();
    assert(running.label === "Rest" && /^\d:\d\d$/.test(running.time) && running.labelColor === running.ink && running.timeColor === running.ink && !running.ring,
      "running: Rest and the countdown, in ink, with no ring", running);
    await page.evaluate(() => { window.__repforgeRest.setLeft(Math.max(1000, RestDialUi.restLeftMs()), { held: true }); RestDialUi.syncRest(); });
    const paused = await look();
    assert(paused.label === "Paused" && /^\d:\d\d$/.test(paused.time) && paused.labelColor === paused.secondary && paused.timeColor === paused.secondary,
      "paused: the word Paused and the held time, in secondary ink", paused);
    assert(/paused/i.test(paused.aria), "the paused tab announces Paused", paused.aria);
    await page.evaluate(() => { window.__repforgeRest.expire(5); RestDialUi.syncRest(); });
    await page.waitForFunction(() => /^\+/.test(document.querySelector("#restTab .resttab__time")?.textContent || ""), undefined, { timeout: 5000 });
    const done = await look();
    assert(done.label === "Rest done" && /^\+\d:\d\d$/.test(done.time) && done.labelColor === done.accent && !done.ring,
      "done: Rest done and the + count-up, in the deep accent, with no check", done);
    // Each state differs from the others by at least two cues that are not colour: the word, and the clock's direction.
    const word = new Set([running.label, paused.label, done.label]).size, up = [running, paused, done].map((x) => x.time.startsWith("+"));
    assert(word === 3 && up.join() === "false,false,true" && running.label !== paused.label,
      "the states are told apart by the word and by countdown against count-up, not by colour alone", { word, up });

    phase("A rest that starts without a render still leaves its band: scrolled to its end, nothing in the context sits beside the tab");
    // The card scrolls behind the shelf and the tab (owner, 2026-11-19): the region runs on under them, and its end
    // spacer is the band, so its last line scrolls clear of the tab's top.
    const band = async () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
      const card = document.querySelector("#workout .exercise--focus.is-current");
      const context = card.querySelector(".fcard__context"), shelf = card.querySelector(".focus-shelf");
      const before = context.scrollTop;
      context.scrollTop = context.scrollHeight;
      const last = [...context.children].filter((el) => el.getClientRects().length).at(-1).getBoundingClientRect();
      const c = context.getBoundingClientRect(), t = card.querySelector("#restTab").getBoundingClientRect();
      context.scrollTop = before;
      done({ lastBottom: Math.round(last.bottom), contextBottom: Math.round(c.bottom), shelfTop: Math.round(shelf.getBoundingClientRect().top),
        tabTop: Math.round(t.top), rise: card.style.getPropertyValue("--rest-tab-rise") });
    }))));
    await page.evaluate(() => { RestDialUi.stopRest(); RestDialUi.startRest(90); });
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const plain = await band();
    assert(plain.lastBottom <= plain.tabTop + 1 && plain.contextBottom > plain.shelfTop,
      "a started rest refits the band: the context runs under the shelf and its end scrolls clear of the tab", plain);
    const baseFontSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; RestDialUi.stopRest(); RestDialUi.startRest(90); });
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.waitForFunction((size) => parseFloat(getComputedStyle(document.documentElement).fontSize) === size * 2, baseFontSize);
    const large = await band();
    assert(large.lastBottom <= large.tabTop + 1 && large.contextBottom > large.shelfTop,
      "at 200% too, the context's end scrolls clear of the tab", large);
    await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
    await page.waitForFunction(() => document.documentElement.style.fontSize === "");

    phase("A press dims the words and paints no box");
    await page.evaluate(() => { RestDialUi.stopRest(); RestDialUi.startRest(90); });
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const box = await page.locator("#restTab").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await page.mouse.down();
    await page.waitForFunction(() => document.querySelector("#restTab")?.classList.contains("is-pressed"), undefined, { timeout: 2000 });
    const pressed = await page.evaluate(() => {
      const tab = document.querySelector("#restTab");
      const painted = [tab, ...tab.querySelectorAll("*")].filter((el) => {
        const c = getComputedStyle(el).backgroundColor;
        return c && c !== "transparent" && !/rgba\(0, 0, 0, 0\)/.test(c) && !el.classList.contains("icon-mask");
      }).map((el) => el.className);
      return { painted, opacity: [...tab.children].map((el) => +getComputedStyle(el).opacity), tap: getComputedStyle(tab).webkitTapHighlightColor };
    });
    await page.mouse.up();
    assert(!pressed.painted.length, "during a press nothing inside the tab paints a background", pressed);
    assert(pressed.opacity.length && pressed.opacity.every((value) => value < 0.6), "the tab's words dim on press-down", pressed);
    assert(/rgba\(0, 0, 0, 0\)|transparent/.test(pressed.tap), "no platform tap highlight on the tab", pressed.tap);
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await page.evaluate(() => RestDialUi.closeRestSheet());

    phase("The legacy pill is retired: a running rest never floats over Settings or a pushed page");
    const floating = () => page.evaluate(() => ({
      pill: !!document.querySelector("#restBar, .restbar"),
      clocks: [...document.querySelectorAll("body *")].filter((el) => {
        const st = getComputedStyle(el);
        return st.position === "fixed" && el.getClientRects().length && /\b\d:\d\d\b/.test(el.textContent || "") && !el.closest("#miniBar") && el.checkVisibility?.();
      }).map((el) => el.id || el.className).slice(0, 4),
      mini: !document.querySelector("#miniBar")?.classList.contains("hidden"), restEnd: window.__repforgeRest.state().active,
    }));
    await page.evaluate(() => window.__repforgeShowSettings());
    await page.waitForSelector("#settings.active");
    const settings = await floating();
    assert(settings.restEnd > 0 && !settings.pill && !settings.clocks.length && !settings.mini,
      "with a rest running, Settings shows no rest pill and no floating clock (and no mini bar)", settings);
    assert(!errors.length, "no page errors in the text-only tab run", errors);
    await context.close();
  }

  // The tab fits its words (owner, iPhone, 2026-10-31: "Descanso concluído +0:15" at double text ran past the screen):
  // running, paused and done, in both languages, at 390 and 320, at the usual and double text, the word is never cut,
  // the tab stays inside the shelf, and the shelf's own box casts no shadow under the tab (the contour draws it).
  phase("The tab fits its words in every state, language and text size, and the shelf casts no shadow under it");
  for (const width of [390, 320]) for (const lang of ["en", "pt"]) for (const text of ["normal", "text200"]) {
    const opened = await openCatalogState(browser, "workout/rest-running", width, lang, text);
    try {
      const fits = [];
      for (const state of ["running", "paused", "done"]) {
        await opened.page.evaluate((state) => {
          if (state === "paused") { window.__repforgeRest.setLeft(Math.max(1000, RestDialUi.restLeftMs()), { held: true }); RestDialUi.syncRest(); }
          if (state === "done") { window.__repforgeRest.expire(5); RestDialUi.syncRest(); }
        }, state);
        if (state === "done") await opened.page.waitForFunction(() => /^\+/.test(document.querySelector("#restTab .resttab__time")?.textContent || ""), undefined, { timeout: 5000 });
        fits.push(await opened.page.evaluate((state) => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
          const tab = document.querySelector("#restTab"), shelf = tab.closest(".focus-shelf"), label = tab.querySelector(".resttab__label");
          const t = tab.getBoundingClientRect(), s = shelf.getBoundingClientRect();
          const parts = [...tab.querySelectorAll(".resttab__label,.resttab__time,.resttab__chev")].map((el) => el.getBoundingClientRect());
          // The clock and its chevron are one: on one line together, wherever the word puts them (their middles level).
          const mid = (r) => r.top + r.height / 2, clock = parts[1], chev = parts[2];
          done({ state, words: `${label.textContent} ${tab.querySelector(".resttab__time").textContent}`,
            cut: label.scrollWidth > label.clientWidth + .5 || tab.scrollWidth > tab.clientWidth + .5,
            inside: t.left >= s.left - .5 && t.right <= s.right + .5 && parts.every((r) => r.left >= t.left - .5 && r.right <= t.right + .5),
            together: Math.abs(mid(chev) - mid(clock)) <= 2 && chev.left >= clock.right - .5,
            shadow: getComputedStyle(shelf).boxShadow, contour: shelf.classList.contains("has-rest") && !!shelf.querySelector(".restlight__shape") });
        }))), state));
      }
      const bad = fits.filter((x) => x.cut || !x.inside || !x.together || x.shadow !== "none" || !x.contour);
      assert(bad.length === 0, `[${lang} ${width} ${text}] running, paused and done: the words fit the tab, the clock keeps its chevron, the tab fits the shelf, and only the contour casts the shadow`, { bad, fits });
    } finally {
      await opened.context.close();
    }
  }

  // The rest sheet as the owner asked for it (2026-11-04): its presets set this exercise's rest in the program and never
  // the default, the dial carries no light, and the dial turns under the finger like a volume dial.
  phase("The presets set this exercise's rest, not the default");
  {
    const { context, page, errors } = await focusPage(browser);
    const before = await page.evaluate(() => ({ dflt: state.settings.restSec, ex: focusCard()?.dataset.ex, stored: RestDialUi.exerciseStoredRest(RestDialUi.restExercise()) }));
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const first = await read(page);
    assert(first.length === before.dflt, "an exercise with no rest of its own rests for the Settings default", { first: first.length, before });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    const shown = await page.evaluate(() => ({
      label: document.querySelector("#restPresetsLabel")?.textContent,
      checked: [...document.querySelectorAll('#restPresets [role="radio"][aria-checked="true"]')].map((b) => b.dataset.value),
      light: document.querySelectorAll("#restSheet .restglow, #restSheet .restflick, #restDial [class*='glow']").length,
    }));
    assert(shown.label === "Rest for this exercise" && shown.checked.join() === String(before.dflt),
      "the section reads Rest for this exercise, with the default it inherits shown as chosen", shown);
    assert(shown.light === 0, "the dial carries no light: no bloom at its head and no flick layer", shown);
    await page.locator('#restPresets [data-value="90"]').click();
    await page.waitForFunction((ex) => RestDialUi.exerciseStoredRest(prog.find(ex)) === 90, before.ex, { timeout: 5000 });
    const after = await page.evaluate((ex) => {
      const slot = RestDialUi.restSlotOf(prog.find(ex)), sets = slot.prescriptionsByCycle.flatMap((cycle) => cycle.sets);
      const others = state.programMeta.programDefinition.days.flatMap((day) => day.slots).filter((other) => other.id !== slot.id)
        .flatMap((other) => other.prescriptionsByCycle.flatMap((cycle) => cycle.sets.map((set) => set.restSeconds ?? null)));
      const stored = JSON.parse(localStorage.getItem("repforge_v1"));
      const storedSlot = stored.programMeta.programDefinition.days.flatMap((day) => day.slots).find((other) => other.id === slot.id);
      return { rests: [...new Set(sets.map((set) => set.restSeconds))], statuses: [...new Set(sets.map((set) => set.status))],
        others: [...new Set(others)], dflt: state.settings.restSec, storedDflt: stored.settings.restSec,
        storedRests: [...new Set(storedSlot.prescriptionsByCycle.flatMap((cycle) => cycle.sets.map((set) => set.restSeconds)))],
        draft: !!window.__repforgeWorkoutDraft.current(), recovery: localStorage.getItem("repforge_draft_v1:recovery"),
        length: window.__repforgeRest.state().lengthSec, left: RestDialUi.restLeftMs() };
    }, before.ex);
    assert(after.rests.join() === "90" && after.storedRests.join() === "90", "the preset stores 1:30 on every set of this exercise, in the program and on disk", after);
    assert(after.dflt === before.dflt && after.storedDflt === before.dflt && after.others.every((v) => v === null),
      "the Settings default and every other exercise keep their rest", after);
    assert(after.draft && after.recovery === null, "the workout in progress keeps its draft: no recovery", after);
    assert(after.length === 90 && after.left > 85000, "the running rest restarts at 1:30", after);
    const reopen = await page.evaluate(() => [...document.querySelectorAll('#restPresets [role="radio"][aria-checked="true"]')].map((b) => b.dataset.value));
    assert(reopen.join() === "90", "the chosen preset is the exercise's rest", reopen);
    await page.locator("#restStop").click();
    await page.waitForFunction(() => !document.querySelector("#restSheet.is-open"), undefined, { timeout: 5000 });
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const next = await read(page);
    assert(next.length === 90, "the exercise's next set rests for its own 1:30", next);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A failed preset save preserves the held clock and can be retried");
  {
    const { context, page } = await focusPage(browser);
    await logSet(page);
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open");
    const before = await page.evaluate(async () => {
      await window.__repforgeStorage.flush();
      window.__repforgeRest.setLeft(45000, { held: true, lengthSec: 120 });
      RestDialUi.syncRest();
      const local = Storage.prototype.setItem, put = IDBObjectStore.prototype.put;
      window.restorePresetStorage = () => { Storage.prototype.setItem = local; IDBObjectStore.prototype.put = put; };
      Storage.prototype.setItem = function (key, ...args) {
        if (key === "repforge_v1") throw new DOMException("preset write blocked", "QuotaExceededError");
        return local.call(this, key, ...args);
      };
      IDBObjectStore.prototype.put = function (value, key) {
        if (key === "repforge_v1") throw new DOMException("preset write blocked", "QuotaExceededError");
        return put.apply(this, arguments);
      };
      return { clock: JSON.stringify(window.__repforgeRest.state()), definition: localStorage.getItem("repforge_v1") };
    });
    await page.locator('#restPresets [data-value="90"]').click();
    await page.evaluate(() => window.__repforgeStorage.flush());
    const failed = await page.evaluate(() => ({ clock: JSON.stringify(window.__repforgeRest.state()),
      definition: localStorage.getItem("repforge_v1"), error: document.body.textContent.includes(t("toast.program_save_failed")) }));
    assert(failed.clock === before.clock && failed.definition === before.definition && failed.error,
      "a refused preset save keeps the clock and program unchanged and explains the failure",
      { clockBefore: before.clock, clockAfter: failed.clock, programUnchanged: failed.definition === before.definition, error: failed.error });
    await page.evaluate(() => window.restorePresetStorage());
    await page.locator('#restPresets [data-value="90"]').click();
    await page.waitForFunction(() => window.__repforgeRest.state().lengthSec === 90 && !window.__repforgeRest.state().pausedMs);
    await page.evaluate(() => window.__repforgeStorage.flush());
    const retried = await read(page);
    const stored = await page.evaluate(() => RestDialUi.exerciseStoredRest(RestDialUi.restExercise()));
    assert(stored === 90 && retried.length === 90 && retried.left > 85000 && retried.paused == null,
      "retry saves the preset and restarts the clock only after success", { stored, retried });
    await page.evaluate(() => window.__repforgeRest.setLeft(45000, { held: true }));
    await page.locator('#restPresets [data-value="90"]').click();
    await page.waitForFunction(() => window.__repforgeRest.state().pausedMs == null);
    assert((await read(page)).left > 85000, "choosing the saved preset still restarts the clock");
    await context.close();
  }

  phase("The latest preset tap owns the saved rest and the clock");
  for (const { second, failOlder = false, failLatest = false } of [{ second: 120 }, { second: 180 }, { second: 180, failOlder: true }, { second: 180, failLatest: true }]) {
    const { context, page } = await focusPage(browser);
    await logSet(page);
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open");
    await page.locator('#restPresets [data-value="120"]').click();
    await page.waitForFunction(() => RestDialUi.exerciseStoredRest(RestDialUi.restExercise()) === 120 && window.__repforgeRest.state().lengthSec === 120);
    await page.evaluate(async ({ second, failOlder, failLatest }) => {
      await window.__repforgeStorage.flush();
      window.__repforgeRest.setLeft(45000, { held: true, lengthSec: 120 });
      RestDialUi.syncRest();
      const request = navigator.locks.request.bind(navigator.locks);
      const local = Storage.prototype.setItem, put = IDBObjectStore.prototype.put;
      window.presetGates = []; window.presetLockCount = 0; window.presetFirstFinished = false; window.presetGating = true;
      navigator.locks.request = function (name, ...args) {
        const callback = args.pop();
        if (name !== "repforge:state-write") return request(name, ...args, callback);
        return request(name, ...args, async (lock) => {
          const number = ++window.presetLockCount;
          if (window.presetGating) await new Promise((resolve) => window.presetGates.push(resolve));
          try { return await callback(lock); }
          finally { if (number === 1) window.presetFirstFinished = true; }
        });
      };
      const refused = (value) => value?.programMeta?.programDefinition?.days?.some((day) =>
        day.slots?.some((slot) => slot.prescriptionsByCycle?.some((cycle) => cycle.sets?.some((set) => set.restSeconds === (failOlder ? 90 : second)))));
      Storage.prototype.setItem = function (key, value) {
        if ((failOlder || failLatest) && key === "repforge_v1" && refused(JSON.parse(value))) throw new DOMException("preset write refused", "QuotaExceededError");
        return local.apply(this, arguments);
      };
      IDBObjectStore.prototype.put = function (value, key) {
        if ((failOlder || failLatest) && key === "repforge_v1" && refused(value)) throw new DOMException("preset write refused", "QuotaExceededError");
        return put.apply(this, arguments);
      };
      window.presetFailureShown = false; window.presetProgramFailureShown = false;
      const observer = new MutationObserver(() => {
        if (document.body.textContent.includes(t("toast.program_save_failed"))) window.presetProgramFailureShown = true;
        if (["toast.program_save_failed", "toast.storage_full"].some((key) => document.body.textContent.includes(t(key)))) window.presetFailureShown = true;
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      window.releasePresetRace = () => {
        window.presetGating = false; navigator.locks.request = request;
        for (const release of window.presetGates.splice(0)) release();
      };
      window.restorePresetRace = () => {
        window.releasePresetRace(); Storage.prototype.setItem = local; IDBObjectStore.prototype.put = put; observer.disconnect();
      };
    }, { second, failOlder, failLatest });
    await page.locator('#restPresets [data-value="90"]').click();
    await page.waitForFunction(() => window.presetLockCount === 1);
    await page.locator(`#restPresets [data-value="${second}"]`).click();
    await page.evaluate(() => window.presetGates.shift()());
    await page.waitForFunction(() => window.presetFirstFinished);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const afterOlder = await read(page);
    assert(afterOlder.length !== 90,
      `superseded 90-second completion never moves the clock after the later ${second}-second tap (failure=${failOlder})`, afterOlder);
    await page.evaluate(() => window.releasePresetRace());
    await page.evaluate(async () => { await window.__repforgeStorage.flush(); await new Promise(requestAnimationFrame); await window.__repforgeStorage.flush(); });
    await page.waitForFunction(() => {
      const checked = [...document.querySelectorAll('#restPresets [aria-checked="true"]')];
      return checked.length === 1 && Number(checked[0].dataset.value) === RestDialUi.exerciseStoredRest(RestDialUi.restExercise());
    });
    const final = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("repforge_v1"));
      const slotId = RestDialUi.restSlotOf(RestDialUi.restExercise()).id;
      const slot = saved.programMeta.programDefinition.days.flatMap((day) => day.slots).find((slot) => slot.id === slotId);
      return { clock: window.__repforgeRest.state(), saved: slot.prescriptionsByCycle[0].sets[0].restSeconds,
        record: JSON.parse(localStorage.getItem("repforge_rest_v1"))?.rest, failureShown: window.presetFailureShown, programFailureShown: window.presetProgramFailureShown,
        checked: [...document.querySelectorAll('#restPresets [aria-checked="true"]')].map((button) => Number(button.dataset.value)) };
    });
    if (failLatest) {
      assert(final.saved === 120 && final.clock.lengthSec === 120 && final.clock.pausedMs === 45000
        && final.record?.remainingMs === 45000 && final.checked.join() === "120" && final.programFailureShown,
        "a refused latest preset preserves the original clock and program and shows the existing failure copy", final);
    } else {
      assert(final.saved === second && final.clock.lengthSec === second && final.clock.pausedMs == null && final.checked.join() === String(second)
        && final.record?.lengthSec === second && final.record?.deadlineMs === final.clock.endMs,
        `latest ${second}-second tap wins the stored preset, selection, clock and device deadline (failure=${failOlder})`, final);
      assert(!final.failureShown, `a superseded preset save shows no failure (failure=${failOlder})`, final);
    }
    await page.evaluate(() => window.restorePresetRace());
    await context.close();
  }

  phase("The dial turns under the finger: a quarter-turn is a quarter of the rest, in 15-second detents");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await waitForSheetSettled(page);
    // A held clock at a known time, so the mapping is exact: 4:58 of 5:00.
    await page.evaluate(() => { window.__repforgeRest.setLeft(298000, { held: true, lengthSec: 300 }); RestDialUi.syncRest(); });
    /** Drag around the ring from one angle to another (turns, 0 at the top, clockwise), in small steps. */
    const turn = async (from, to) => {
      const box = await page.locator("#restDial").boundingBox();
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2, r = box.width * 0.448;
      const at = (a) => [cx + r * Math.sin(a * 2 * Math.PI), cy - r * Math.cos(a * 2 * Math.PI)];
      await page.mouse.move(...at(from));
      await page.mouse.down();
      const steps = Math.max(2, Math.ceil(Math.abs(to - from) * 72));
      for (let i = 1; i <= steps; i++) await page.mouse.move(...at(from + (to - from) * i / steps));
      await page.mouse.up();
      return page.evaluate(() => ({ left: Math.round(RestDialUi.restLeftMs() / 1000), length: window.__repforgeRest.state().lengthSec, open: !!document.querySelector("#restSheet.is-open"),
        dragging: document.querySelector("#restSheet")?.classList.contains("is-dragging"), time: document.querySelector("#restDialTime")?.textContent,
        now: document.querySelector("#restDial").getAttribute("aria-valuenow"), text: document.querySelector("#restDial").getAttribute("aria-valuetext") }));
    };
    let r = await turn(0.125, 0.375);
    assert(r.left === 375 && r.time === "6:15" && r.open, "a quarter-turn clockwise from 4:58 of 5:00 adds a quarter (1:15), snapped to 6:15; the grab keeps its offset", r);
    assert(r.length === 375, "past the rest's length the ring stays full and the length grows with the time", r);
    await page.evaluate(() => { window.__repforgeRest.setLeft(298000, { held: true, lengthSec: 300 }); RestDialUi.syncRest(); });
    r = await turn(0.375, 0.125);
    assert(r.left === 225 && r.time === "3:45", "a quarter-turn counter-clockwise takes a quarter away: 4:58 to 3:45", r);
    r = await turn(0.9, 0.95);
    assert(r.left % 15 === 0, "every turn lands on a 15-second detent", r);
    r = await turn(0, 3);
    assert(r.left === 600 && r.time === "10:00", "turning on clockwise stops at 10:00", r);
    r = await turn(0, -4);
    assert(r.left === 15 && r.time === "0:15", "turning on counter-clockwise stops at 0:15", r);
    // The ring is the dial's: a drag down its side turns the clock and never pulls the sheet down.
    await page.evaluate(() => { window.__repforgeRest.setLeft(298000, { held: true, lengthSec: 300 }); RestDialUi.syncRest(); });
    r = await turn(0.7, 0.55);
    assert(r.open && !r.dragging && r.left < 298, "a drag down the ring turns the dial and the sheet stays open", r);
    assert(await page.evaluate(() => getComputedStyle(document.querySelector("#restDial")).touchAction) === "none" &&
      await page.evaluate(() => getComputedStyle(document.querySelector("#restSheet .restsheet__controls")).touchAction) !== "none",
      "only the dial keeps its touches; the rest of the sheet still swipes");

    phase("A sheet closed during a dial turn releases the dial for the next gesture");
    const dialBox = await page.locator("#restDial").boundingBox();
    const centre = { x: dialBox.x + dialBox.width / 2, y: dialBox.y + dialBox.height / 2, r: dialBox.width * 0.448 };
    const dialPoint = (turn) => [centre.x + centre.r * Math.sin(turn * 2 * Math.PI), centre.y - centre.r * Math.cos(turn * 2 * Math.PI)];
    const dialTouch = await page.context().newCDPSession(page);
    const point = (angle) => { const [x, y] = dialPoint(angle); return { x, y }; };
    await dialTouch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0.125)] });
    await dialTouch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(0.2)] });
    await page.waitForFunction(() => document.querySelector("#restDial").classList.contains("is-turning"));
    assert(await page.evaluate(() => document.querySelector("#restDial").classList.contains("is-turning")),
      "the first pointer owns the dial before the sheet closes");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#restSheet", { state: "hidden" });
    const abandonedTurn = await page.evaluate(() => document.querySelector("#restDial").classList.contains("is-turning"));
    assert(!abandonedTurn, "closing the sheet releases a dial drag even if the finger never sent pointerup", abandonedTurn);
    await dialTouch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await waitForSheetSettled(page);
    await page.evaluate(() => { window.__repforgeRest.setLeft(298000, { held: true, lengthSec: 300 }); RestDialUi.syncRest(); });
    await dialTouch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(0.125)] });
    for (let i = 1; i <= 18; i++) {
      await dialTouch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(0.125 + 0.25 * i / 18)] });
    }
    await dialTouch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await dialTouch.detach();
    r = await page.evaluate(() => ({ left: Math.round(RestDialUi.restLeftMs() / 1000), turning: document.querySelector("#restDial").classList.contains("is-turning") }));
    assert(r.left === 375 && !r.turning, "the dial accepts another touch after the interrupted capture", r);

    phase("The dial is a slider for the keyboard and assistive technology");
    await page.evaluate(() => { window.__repforgeRest.setLeft(298000, { held: true, lengthSec: 300 }); RestDialUi.syncRest(); });
    const slider = await page.evaluate(() => { const d = document.querySelector("#restDial");
      return { role: d.getAttribute("role"), tab: d.tabIndex, name: d.getAttribute("aria-label"), min: d.getAttribute("aria-valuemin"), max: d.getAttribute("aria-valuemax"),
        now: d.getAttribute("aria-valuenow"), text: d.getAttribute("aria-valuetext") }; });
    assert(slider.role === "slider" && slider.tab === 0 && slider.name === "Rest time left" && slider.min === "15" && slider.max === "600"
      && slider.now === "298" && slider.text === "4 minutes 58 seconds", "role slider, its name, its range, and the time in words", slider);
    await page.locator("#restDial").focus();
    await page.keyboard.press("ArrowUp");
    let k = await page.evaluate(() => ({ left: Math.round(RestDialUi.restLeftMs() / 1000), text: document.querySelector("#restDial").getAttribute("aria-valuetext") }));
    assert(k.left === 300 && k.text === "5 minutes", "ArrowUp steps to the next detent: 4:58 to 5:00", k);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowLeft");
    k = await page.evaluate(() => ({ left: Math.round(RestDialUi.restLeftMs() / 1000), text: document.querySelector("#restDial").getAttribute("aria-valuetext") }));
    assert(k.left === 270 && k.text === "4 minutes 30 seconds", "ArrowDown and ArrowLeft step 15 seconds down each", k);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("The bell with the sheet open: the light flicks along the shelf, never on the dial");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await page.evaluate(() => {
      const seen = window.__restAnimations = [];
      const origin = window.__restAnimate = Element.prototype.animate;
      Element.prototype.animate = function (...args) { const run = origin.apply(this, args); seen.push(this.closest("#restDial") ? "dial" : this.getAttribute("class") || ""); return run; };
      window.__repforgeRest.expire(0);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(() => document.querySelector("#restTab")?.classList.contains("is-done"));
    await waitForRestTimeChange(page);
    const bell = await page.evaluate(() => {
      Element.prototype.animate = window.__restAnimate;
      return { seen: window.__restAnimations, flicks: window.__repforgeRest.flicks() };
    });
    assert(!bell.seen.includes("dial") && bell.seen.includes("restlight__lit"), "the bell's flick runs on the shelf's light and nothing animates on the dial", bell);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // The clock's guards: the bell once per deadline, a nudge back above zero re-arming it, a start or restart moving the
  // deadline, paused overtime holding and resuming, and the count-up stopping its ticks at the cap.
  const overSecs = (time) => { const [m, s] = time.replace("+", "").split(":").map(Number); return m * 60 + s; };
  phase("The bell rings once per deadline; a nudge back above zero re-arms it; a start or restart moves the deadline");
  {
    const { context, page, errors } = await focusPage(browser, { clock: true });
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.evaluate(() => {
      window.__completeWrites = 0;
      const live = document.querySelector("#restAnnounce");
      new MutationObserver(() => { if (live.textContent === window.RepForgeI18n.t("rest.complete")) window.__completeWrites++; })
        .observe(live, { childList: true, characterData: true, subtree: true });
    });
    const flicksBefore = await page.evaluate(() => window.__repforgeRest.flicks());
    await page.evaluate(() => RestDialUi.startRest(1));
    await page.waitForFunction(() => document.querySelector("#restTab")?.classList.contains("is-done"), undefined, { timeout: 5000 });
    await waitForRestTimeChange(page);
    await waitForRestTimeChange(page);
    const once = await page.evaluate(() => ({ writes: window.__completeWrites, flicks: window.__repforgeRest.flicks() }));
    assert(once.writes === 1 && once.flicks === flicksBefore + 1,
      "the bell announces and flicks once, and the overrun keeps counting without a repeat", { flicksBefore, once });

    await page.evaluate(() => RestDialUi.nudgeRest(30));
    await page.waitForFunction(() => !document.querySelector("#restTab")?.classList.contains("is-done"));
    const rearmed = await page.evaluate(() => ({ done: document.querySelector("#restTab").classList.contains("is-done"), left: RestDialUi.restLeftMs() }));
    assert(!rearmed.done && rearmed.left > 25000, "a nudge back above zero puts the rest back on the clock", rearmed);
    await page.evaluate(() => { window.__repforgeRest.expire(0); document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForFunction(() => window.__completeWrites === 2, undefined, { timeout: 5000 });
    await waitForRestTimeChange(page);
    await waitForRestTimeChange(page);
    const again = await page.evaluate(() => window.__completeWrites);
    assert(again === 2, "re-armed by the nudge, the bell announces again, once", { again });

    phase("A start or a restart moves the deadline");
    const leftNow = () => page.evaluate(() => RestDialUi.restLeftMs());
    await page.evaluate(() => RestDialUi.startRest(60));
    await page.waitForFunction(() => window.__repforgeRest.state().lengthSec === 60);
    const sixty = await leftNow();
    assert(sixty > 55000 && sixty <= 60000, "starting a rest sets the deadline to its length", { sixty });
    await page.evaluate(() => RestDialUi.startRest(120));
    await page.waitForFunction(() => window.__repforgeRest.state().lengthSec === 120);
    const restarted = await leftNow();
    assert(restarted > 115000 && restarted <= 120000, "starting again while running moves the deadline to the new length", { restarted });
    await page.evaluate(() => RestDialUi.resetRest());
    await page.waitForFunction(() => window.__repforgeRest.state().leftMs > 115000);
    const reset = await leftNow();
    assert(reset > 115000 && reset <= 120000, "a reset moves the deadline back to the armed length", { reset });

    phase("Paused overtime is a real state: it holds the overrun, and resuming counts on from it");
    await page.evaluate(() => window.__repforgeRest.expire(5));
    await page.evaluate(() => RestDialUi.toggleRestHold());
    const held = await page.evaluate(() => ({ paused: window.__repforgeRest.state().pausedMs, label: document.querySelector("#restTab .resttab__label").textContent,
      isPaused: document.querySelector("#restTab").classList.contains("is-paused"), time: document.querySelector("#restTab .resttab__time").textContent }));
    assert(held.paused < 0 && held.label === "Rest done" && held.isPaused, "paused past the bell: the clock holds a negative remainder and the tab says Rest done, paused", held);
    await page.clock.fastForward(1200);
    await page.clock.resume();
    const still = await page.evaluate(() => document.querySelector("#restTab .resttab__time").textContent);
    assert(still === held.time, "a held overrun does not count", { held: held.time, still });
    await page.evaluate(() => RestDialUi.toggleRestHold());
    await page.waitForFunction((time) => document.querySelector("#restTab .resttab__time")?.textContent !== time, still);
    const resumed = await page.evaluate(() => ({ paused: window.__repforgeRest.state().pausedMs, time: document.querySelector("#restTab .resttab__time").textContent }));
    assert(resumed.paused == null && overSecs(resumed.time) > overSecs(still), "resuming counts the overrun on from where it was held", { still, resumed });

    // The count-up that passes the hour ends the rest, whichever transition carries it there (the nudge included).
    phase("The count-up past the hour ends the rest");
    await page.evaluate(() => { RestDialUi.stopRest(); RestDialUi.startRest(90); window.__repforgeRest.setLeft(-3601 * 1000); RestDialUi.syncRest(); });
    const ended = await page.waitForFunction(() => !window.__repforgeRest.state().active, undefined, { timeout: 5000 }).then(() => true, () => false);
    const capped = { ended, ...(await page.evaluate(() => ({ active: window.__repforgeRest.state().active, record: localStorage.getItem("repforge_rest_v1") }))) };
    assert(capped.ended && !capped.active && capped.record === null, "past the hour the rest ends and its record goes", { capped });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // The rest-done notice's tap reloads the app. The clock is kept on the device and keyed to its workout: a reload brings it back
  // where it stood, and no end of the rest or the workout, and no other draft, can bring it back.
  const reloadIntoFocus = async (page) => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await page.evaluate(() => window.__repforgeEnterWorkout({}));
    await page.waitForSelector("#workout.is-focus .exercise.is-current .focus-shelf", { timeout: 10000 });
    await page.evaluate(() => window.__repforgeGuides?.dismissAll?.());
  };
  const watchBell = (page) => page.evaluate(() => {
    window.__completeWrites = 0;
    const live = document.querySelector("#restAnnounce");
    new MutationObserver(() => { if (live.textContent === window.RepForgeI18n.t("rest.complete")) window.__completeWrites++; })
      .observe(live, { childList: true, characterData: true, subtree: true });
  });

  phase("A reload keeps a running rest where it stood");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const runBefore = await page.evaluate(() => window.__repforgeRest.state());
    await reloadIntoFocus(page);
    const runAfter = await page.evaluate(() => window.__repforgeRest.state());
    assert(runAfter.active && !runAfter.held && runAfter.endMs === runBefore.endMs && runAfter.lengthSec === runBefore.lengthSec,
      "a running rest keeps its deadline across a reload", { before: runBefore, after: runAfter });
    const tabAfter = await read(page);
    assert(tabAfter.tab, "and its tab is back", tabAfter);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A reload brings an overrun back as an overrun, and the bell does not ring again");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.evaluate(() => window.__repforgeRest.expire(5));
    await page.waitForFunction(() => window.__repforgeRest.state().rang === true, undefined, { timeout: 5000 });
    const overBefore = await page.evaluate(() => window.__repforgeRest.state());
    await reloadIntoFocus(page);
    await watchBell(page);
    const overAfter = await page.evaluate(() => window.__repforgeRest.state());
    assert(overAfter.phase === "overtime" && overAfter.rang && overAfter.endMs === overBefore.endMs,
      "an overrun comes back as an overrun, with its bell already rung", { before: overBefore, after: overAfter });
    await page.waitForFunction((left) => window.__repforgeRest.state().leftMs < left - 500, overAfter.leftMs);
    await waitForRestTimeChange(page);
    const overLater = await page.evaluate(() => ({ left: window.__repforgeRest.state().leftMs, writes: window.__completeWrites, flicks: window.__repforgeRest.flicks() }));
    assert(overLater.left < overAfter.leftMs - 500 && overLater.writes === 0 && overLater.flicks === 0,
      "the overrun counts on from the reload, and the bell does not ring again", { after: overAfter.leftMs, later: overLater });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A reload brings a held rest back held, with the same remainder");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.evaluate(() => { window.__repforgeRest.setLeft(45000, { held: true }); RestDialUi.syncRest(); });
    const heldBefore = await page.evaluate(() => window.__repforgeRest.state());
    await reloadIntoFocus(page);
    const heldAfter = await page.evaluate(() => window.__repforgeRest.state());
    assert(heldAfter.held && heldAfter.pausedMs === 45000 && heldAfter.pausedMs === heldBefore.pausedMs,
      "a held rest comes back held, with the same remainder", { before: heldBefore, after: heldAfter });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // The page can be gone for longer than the cap before its bell is settled. Restored past the cap, the clock has no ticker,
  // so nothing else would ring that bell; the restore itself must consume it, once, and a rung bell must stay quiet.
  phase("A reload of an overdue rest, with its bell never rung, rings that bell once; a rung bell stays quiet");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    // The overdue rest is written while this page's rest is idle. A running clock here would tick, and a tick before the
    // reload commits would ring the bell on the page that is leaving, and the line with it. The reloaded page then restores
    // a rest that has already rung, which is correct, but is not the restore this phase is checking.
    await page.evaluate(() => {
      RestDialUi.stopRest();
      const draft = JSON.parse(localStorage.getItem("repforge_draft_v1"));
      const now = Date.now();
      localStorage.setItem("repforge_rest_v1", JSON.stringify({ draftId: draft.draftId, rest: { kind: "running", deadlineMs: now - 600000,
        lengthSec: 120, exerciseId: null, rang: false, expiresAt: now - 600000 + 3600000 } }));
    });
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_rest_v1")).rest);
    const capped = { endMs: stored.deadlineMs };
    assert(!stored.rang && stored.kind === "running" && stored.deadlineMs < Date.now() - 500000,
      "set up: a rest ten minutes past its bell is on the device, not yet rung", stored);
    await reloadIntoFocus(page);
    const restored = await page.evaluate(() => window.__repforgeRest.state());
    const rang = await page.waitForFunction(() => window.__repforgeRest.state().rang === true, undefined, { timeout: 3000 }).then(() => true, () => false);
    const announced = await page.waitForFunction(() => document.querySelector("#restAnnounce")?.textContent === window.RepForgeI18n.t("rest.complete"),
      undefined, { timeout: 3000 }).then(() => true, () => false);
    const afterBell = await page.evaluate(() => window.__repforgeRest.state());
    assert(rang && announced && afterBell.phase === "overtime" && afterBell.endMs === capped.endMs,
      "the restored overdue bell rings once on the restore, and the count-up keeps its deadline", { restored, afterBell, announced });

    await reloadIntoFocus(page);
    await watchBell(page);
    const again = await page.evaluate(() => window.__repforgeRest.state());
    await waitForRestTimeChange(page);
    await waitForRestTimeChange(page);
    const quiet = await page.evaluate(() => ({ writes: window.__completeWrites, flicks: window.__repforgeRest.flicks(),
      text: document.querySelector("#restAnnounce")?.textContent || "" }));
    assert(again.rang && quiet.writes === 0 && quiet.text === "" && quiet.flicks === 0,
      "after the bell has rung, a further reload does not ring it again", { again, quiet });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A rest never outlives its workout: End rest, a finished workout, or a draft that is gone");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await page.locator("#restStop").click();
    await page.waitForFunction(() => !document.querySelector("#restSheet.is-open"), undefined, { timeout: 5000 });
    await reloadIntoFocus(page);
    const ended = await page.evaluate(() => window.__repforgeRest.state());
    assert(!ended.active, "End rest is not undone by a reload", ended);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.locator("#sessionSheetBtn").click();
    await page.locator("#sessionEarlyFinish").click();
    await page.locator("#sessionEarlyConfirm").click();
    await page.waitForSelector("#sessionSummary:not(.hidden)", { timeout: 10000 });
    await page.locator("#sumDone").click();
    await page.waitForSelector("#workoutShell.hidden", { state: "attached", timeout: 8000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const finished = await page.evaluate(() => window.__repforgeRest.state());
    assert(!finished.active, "a finished workout leaves no rest behind, even after a reload", finished);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    assert(await page.evaluate(() => window.__repforgeRest.state().active), "the rest runs in its workout before the draft goes");
    await page.evaluate(async () => {
      const draft = activeWorkoutDraft;
      const removed = await DraftStore.removeV2({ expectedDraftId: draft.draftId, expectedRevision: draft.revision, operationId: "rest-deadline-gone" });
      if (removed.status !== "applied") throw new Error(`draft removal ${removed.status}`);
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const noWorkout = await page.evaluate(() => window.__repforgeRest.state());
    assert(!noWorkout.active, "with its draft gone, a reload brings no rest back", noWorkout);
    await page.evaluate(() => window.__repforgeEnterWorkout({}));
    await page.waitForSelector("#workout.is-focus .exercise.is-current .focus-shelf", { timeout: 10000 });
    const another = await page.evaluate(() => window.__repforgeRest.state());
    assert(!another.active, "a new workout in its place does not inherit the rest", another);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // The rest is kept on the device, not in the tab: the phone can kill the app, and a rest must come back when it is
  // opened again. A rest is one rest across tabs: one bell, and an ended rest is ended everywhere. Its record is
  // removed by every path that ends the workout, its draft or the state it belongs to.
  const RECORD = "repforge_rest_v1";
  const hasRecord = (page) => page.evaluate((key) => localStorage.getItem(key) !== null, RECORD);
  const openFocus = async (context) => {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("dialog", (d) => d.accept());
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await page.evaluate(() => window.__repforgeEnterWorkout({}));
    await page.waitForSelector("#workout.is-focus .exercise.is-current .focus-shelf", { timeout: 10000 });
    await page.evaluate(() => window.__repforgeGuides?.dismissAll?.());
    return { page, errors };
  };

  phase("The app is killed and opened again: a running rest comes back from the device");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const before = await page.evaluate(() => window.__repforgeRest.state());
    assert(await hasRecord(page), "the running rest is written to the device record");
    await page.close();
    const next = await openFocus(context);
    const after = await next.page.evaluate(() => window.__repforgeRest.state());
    assert(after.active && after.endMs === before.endMs, "a new tab after the app was killed restores the same deadline", { before, after });
    assert(next.errors.length === 0 && errors.length === 0, "no page errors", [...errors, ...next.errors].join(" | "));
    await context.close();
  }

  phase("An overrun inside the one-hour window comes back; one past the window is dropped");
  {
    const { context, page } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.evaluate(() => window.__repforgeRest.setLeft(-3000 * 1000));
    await page.close();
    const inside = await openFocus(context);
    const back = await inside.page.evaluate(() => window.__repforgeRest.state());
    assert(back.active && back.phase === "overtime", "an overrun of fifty minutes is still inside the cap and comes back", back);
    await inside.page.evaluate(() => window.__repforgeRest.setLeft(-3700 * 1000));
    await inside.page.close();
    const expired = await openFocus(context);
    const gone = await expired.page.evaluate(() => window.__repforgeRest.state());
    assert(!gone.active, "an overrun past the cap is not restored", gone);
    await context.close();
  }

  phase("Replacing everything from a backup clears the device record");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const dir = mkdtempSync(join(tmpdir(), "taurifer-rest-backup-"));
    const file = join(dir, "backup.json");
    writeFileSync(file, await page.evaluate(() => JSON.stringify(exportableState(state))));
    const set = await hasRecord(page);
    await page.setInputFiles("#importJson", file);
    await page.waitForFunction(() => document.querySelector("#importChoice")?.open === true, undefined, { timeout: 10000 });
    await page.locator("#importReplace").click();
    await page.waitForFunction(() => document.querySelector("#importChoice")?.open !== true, undefined, { timeout: 10000 });
    assert(set && !(await hasRecord(page)), "replacing from a backup removes the device record", { set });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // Discarding a recovered draft (its program changed, so the workout cannot be restored as it was) clears the record. A
  // reload first shows the recovery; the boot path ends a rest whose draft cannot be restored, so the record is planted
  // once the recovery is showing, the state the discard is taken from.
  phase("Discarding a recovered draft clears the device record");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    assert(await hasRecord(page), "a running rest over a logged set is on the device before the program changes");
    await page.evaluate((key) => {
      const state = JSON.parse(localStorage.getItem(key));
      state.programMeta = { ...state.programMeta, name: "Changed program" };
      state.program = state.program.map((exercise) => ({ ...exercise, notes: `${exercise.notes || ""} changed` }));
      state._storageRevision = (state._storageRevision || 0) + 1;
      localStorage.setItem(key, JSON.stringify(state));
    }, "repforge_v1");
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await page.waitForSelector("#draftRecovery:not(.hidden)", { timeout: 8000 });
    const discardable = await page.evaluate(() => !document.querySelector("#draftRecoveryDiscard").classList.contains("hidden"));
    assert(discardable, "the stale-program recovery offers its discard");
    const draftId = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_draft_v1")).draftId);
    await page.evaluate((draftId) => {
      const now = Date.now();
      localStorage.setItem("repforge_rest_v1", JSON.stringify({ draftId,
        rest: { kind: "running", deadlineMs: now + 120000, lengthSec: 120, exerciseId: null, rang: false, expiresAt: now + 3720000 } }));
    }, draftId);
    assert(await hasRecord(page), "the record for the recovered draft is on the device when the discard is taken");
    await page.locator("#draftRecoveryDiscard").click();
    await page.waitForFunction(() => document.querySelector("#draftRecovery")?.classList.contains("hidden"), undefined, { timeout: 8000 });
    await page.waitForFunction((key) => localStorage.getItem(key) === null, RECORD, { timeout: 5000 }).catch(() => {});
    assert(!(await hasRecord(page)), "discarding the recovered draft removes the device record");
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    assert(!(await page.evaluate(() => window.__repforgeRest.state().active)), "after the discard, a reload brings no rest back");
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // A record that cannot be written leaves the rest working in its tab. A storage that refuses every read and write does the same.
  phase("A failed write keeps a working rest in its tab, and the bell still rings there");
  {
    const { context, page, errors } = await focusPage(browser);
    await page.evaluate(() => {
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "repforge_rest_v1") throw new DOMException("full", "QuotaExceededError");
        return window.__origSetItem.call(this, key, value);
      };
    });
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await waitForRestTimeChange(page);
    const live = await page.evaluate(() => window.__repforgeRest.state());
    assert(live.active && live.ticking && !(await hasRecord(page)), "a rest whose record cannot be written keeps running and ticking", live);
    await page.evaluate(() => window.__repforgeRest.expire(0));
    const rang = await page.waitForFunction(() => window.__repforgeRest.state().rang === true, undefined, { timeout: 5000 }).then(() => true, () => false);
    assert(rang, "its bell rings in that tab");
    await page.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A storage that refuses every read and write keeps the rest running in its tab");
  {
    const { context, page, errors } = await focusPage(browser);
    await page.evaluate(() => {
      window.__origGetItem = Storage.prototype.getItem;
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.getItem = function (key) { if (key === "repforge_rest_v1") throw new DOMException("denied", "SecurityError"); return window.__origGetItem.call(this, key); };
      Storage.prototype.setItem = function (key, value) { if (key === "repforge_rest_v1") throw new DOMException("denied", "SecurityError"); return window.__origSetItem.call(this, key, value); };
    });
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await waitForRestTimeChange(page);
    const live = await page.evaluate(() => window.__repforgeRest.state());
    assert(live.active && live.ticking, "a denied storage keeps the rest running", live);
    await page.evaluate(() => window.__repforgeRest.expire(0));
    const rang = await page.waitForFunction(() => window.__repforgeRest.state().rang === true, undefined, { timeout: 5000 }).then(() => true, () => false);
    assert(rang, "and its bell still rings");
    await page.evaluate(() => { Storage.prototype.getItem = window.__origGetItem; Storage.prototype.setItem = window.__origSetItem; });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // A record whose clock is impossible is refused on restore: a clock rolled back a day, a deadline far in the future.
  // A rest whose record could not be written is written again once storage takes it: on the next tick, or on the return to
  // the page. Without another edit, a reload then brings the rest back. Both denials are proved: writes alone, and reads too.
  for (const [label, reads] of [["writes", false], ["reads and writes", true]]) {
    phase(`A rest whose ${label} were refused is published on the next tick after storage recovers, and survives a reload`);
    const { context, page, errors } = await focusPage(browser);
    await page.evaluate((reads) => {
      window.__origGetItem = Storage.prototype.getItem;
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "repforge_rest_v1") throw new DOMException("full", "QuotaExceededError");
        return window.__origSetItem.call(this, key, value);
      };
      if (reads) {
        Storage.prototype.getItem = function (key) {
          if (key === "repforge_rest_v1") throw new DOMException("denied", "SecurityError");
          return window.__origGetItem.call(this, key);
        };
      }
    }, reads);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await waitForRestTimeChange(page);
    const denied = await page.evaluate(() => ({ active: window.__repforgeRest.state().active, ticking: window.__repforgeRest.state().ticking }));
    await page.evaluate(() => { Storage.prototype.getItem = window.__origGetItem; Storage.prototype.setItem = window.__origSetItem; });
    await page.waitForFunction(() => localStorage.getItem("repforge_rest_v1") !== null, undefined, { timeout: 5000 }).then(() => true, () => false);
    const published = await hasRecord(page);
    const endMs = await page.evaluate(() => window.__repforgeRest.state().endMs);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const back = await page.evaluate(() => window.__repforgeRest.state());
    assert(denied.active && denied.ticking, "the rest runs while its record is refused", denied);
    assert(published, "the next tick after storage recovers publishes the record, with no other edit");
    assert(back.active && back.endMs === endMs, "a reload brings the rest back at its deadline", { endMs, back });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // A refused removal of an ended rest's record: the rest must not come back. It must be removed once storage takes it, and a
  // reload while storage still refuses must not bring it back either.
  phase("A rest ended while its record could not be removed does not come back after storage recovers and a reload");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.evaluate(() => {
      window.__origRemove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (key) {
        if (key === "repforge_rest_v1") throw new DOMException("denied", "SecurityError");
        return window.__origRemove.call(this, key);
      };
    });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await page.locator("#restStop").click();
    await page.waitForFunction(() => !window.__repforgeRest.state().active, undefined, { timeout: 5000 });
    await page.evaluate(() => { Storage.prototype.removeItem = window.__origRemove; });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const removed = await page.waitForFunction((key) => localStorage.getItem(key) === null, RECORD, { timeout: 5000 }).then(() => true, () => false);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const back = await page.evaluate(() => window.__repforgeRest.state());
    assert(removed && !back.active, "after storage recovers, the ended rest's record is removed and a reload brings no rest back", { removed, back });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A rest ended while storage still refuses its removal does not come back on a reload that is also refused");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.evaluate(() => sessionStorage.setItem("__denyRestRemove", "1"));
    await page.addInitScript(() => {
      if (sessionStorage.getItem("__denyRestRemove") !== "1") return;
      const remove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (key) {
        if (key === "repforge_rest_v1") throw new DOMException("denied", "SecurityError");
        return remove.call(this, key);
      };
    });
    await page.evaluate(() => {
      const remove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (key) {
        if (key === "repforge_rest_v1") throw new DOMException("denied", "SecurityError");
        return remove.call(this, key);
      };
    });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await page.locator("#restStop").click();
    await page.waitForFunction(() => !window.__repforgeRest.state().active, undefined, { timeout: 5000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const refused = await page.evaluate(() => window.__repforgeRest.state().active);
    assert(!refused, "a reload while storage still refuses the removal brings no rest back");
    await page.evaluate(() => { sessionStorage.removeItem("__denyRestRemove"); });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const after = await page.evaluate(() => ({ active: window.__repforgeRest.state().active, record: localStorage.getItem("repforge_rest_v1") }));
    assert(!after.active && after.record === null, "once storage takes the removal, the record is gone and nothing returns", after);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // A held rest is not given a new lifetime by being restored: its expiry is the one it was first held with, and reloads
  // across that moment must end it. The record's expiry is brought forward here so the lifetime can pass within the test.
  phase("A held rest keeps its first expiry through reloads and expires on it");
  {
    const { context, page, errors } = await focusPage(browser, { clock: true });
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await page.locator("#restHold").click();
    await page.waitForFunction(() => window.__repforgeRest.state().held === true, undefined, { timeout: 5000 });
    const soon = await page.evaluate((key) => {
      const record = JSON.parse(localStorage.getItem(key));
      record.rest.expiresAt = Date.now() + 60000;
      localStorage.setItem(key, JSON.stringify(record));
      return record.rest.expiresAt;
    }, RECORD);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const held = await page.evaluate(() => window.__repforgeRest.state());
    const kept = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).rest.expiresAt, RECORD);
    assert(held.held && kept === soon, "a reload restores the held rest and leaves its expiry as it was", { soon, kept, held });
    await page.clock.fastForward(60000);
    await page.clock.resume();
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const expired = await page.evaluate(() => window.__repforgeRest.state().active);
    assert(!expired, "a reload after the first expiry brings no held rest back");
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  // A held rest whose time is taken off (−30 s, or the dial) and which the phone then kills before that much time passes must
  // come back held, not be deleted. The remainder changed after the hold; the record must still be one this device wrote.
  phase("A paused rest taken off by −30 s survives a reload at once");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await page.locator("#restHold").click();
    await page.waitForFunction(() => window.__repforgeRest.state().held === true, undefined, { timeout: 5000 });
    await page.locator("#restMinus").click();
    await page.waitForFunction(() => {
      const record = JSON.parse(localStorage.getItem("repforge_rest_v1"));
      return record?.rest.kind === "paused" && record.rest.remainingMs === window.__repforgeRest.state().pausedMs;
    });
    const before = await page.evaluate(() => window.__repforgeRest.state());
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const back = await page.evaluate(() => window.__repforgeRest.state());
    assert(back.active && back.held && back.pausedMs === before.pausedMs && back.pausedMs <= 90000,
      "a paused rest with −30 s reloads still paused at the same remainder", { before, back });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A paused rest whose dial was turned down survives a reload at once");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    await page.locator("#restTab").click();
    await page.waitForSelector("#restSheet.is-open", { timeout: 5000 });
    await page.locator("#restHold").click();
    await page.waitForFunction(() => window.__repforgeRest.state().held === true, undefined, { timeout: 5000 });
    await page.locator("#restDial").focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
    await page.waitForFunction(() => {
      const record = JSON.parse(localStorage.getItem("repforge_rest_v1"));
      return record?.rest.kind === "paused" && record.rest.remainingMs === window.__repforgeRest.state().pausedMs;
    });
    const before = await page.evaluate(() => window.__repforgeRest.state());
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const back = await page.evaluate(() => window.__repforgeRest.state());
    assert(back.active && back.held && back.pausedMs === before.pausedMs && back.pausedMs <= 65000,
      "a paused rest turned down on the dial reloads still paused at the same remainder", { before, back });
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

  phase("A reload refuses a record that claims more time than a rest allows");
  {
    const { context, page, errors } = await focusPage(browser);
    await logSet(page);
    await page.waitForSelector("#restTab", { timeout: 5000 });
    const plant = async (rest) => page.evaluate((rest) => {
      const draft = JSON.parse(localStorage.getItem("repforge_draft_v1"));
      localStorage.setItem("repforge_rest_v1", JSON.stringify({ draftId: draft.draftId, rest }));
    }, rest);
    const now = await page.evaluate(() => Date.now());
    await plant({ kind: "running", deadlineMs: now + 24 * 3600 * 1000 + 120000, lengthSec: 120, exerciseId: null, rang: false,
      expiresAt: now + 24 * 3600 * 1000 + 120000 + 3600000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const rolled = await page.evaluate(() => ({ active: window.__repforgeRest.state().active, record: localStorage.getItem("repforge_rest_v1") }));
    assert(!rolled.active && rolled.record === null, "a rest with a day of time left is not restored, and its record is dropped", rolled);
    await plant({ kind: "running", deadlineMs: now + 864000000000, lengthSec: 120, exerciseId: null, rang: false, expiresAt: now + 3600000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const far = await page.evaluate(() => ({ active: window.__repforgeRest.state().active, record: localStorage.getItem("repforge_rest_v1") }));
    assert(!far.active && far.record === null, "a deadline years ahead with an unrelated expiry is not restored", far);
    assert(errors.length === 0, "no page errors", errors.join(" | "));
    await context.close();
  }

} finally {
  await browser.close();
}

console.log(`\nRest timer: ${results.passed} passed, ${results.failed} failed`);
process.exit(results.failed ? 1 : 0);
