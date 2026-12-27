#!/usr/bin/env node
/**
 * Motion integration — the behaviour only a real browser can answer for.
 *
 * `test/vendor-runtimes.mjs` proves the runtimes are pinned, vendored,
 * precached and reached through one layer. This suite proves the runtime actually runs,
 * that what it drives is interruptible, and that the state of the interface is
 * never a function of whether an animation finished.
 *
 * The claims it exists to defend:
 *
 *   - Motion is on the page and animating, with no console error;
 *   - a spring carries the velocity a gesture handed it, which is the whole
 *     reason for adopting Motion over a fixed-duration transition;
 *   - open → immediately close, close → immediately reopen, and repeated
 *     toggling all end in the right state with no inline geometry stranded;
 *   - a gesture cancelled or torn down mid-flight leaves no surface stuck
 *     between two visual states;
 *   - under `prefers-reduced-motion` the same state changes happen with no
 *     intermediate movement at all;
 *   - the discipline pass from the motion-polish work is still in force —
 *     nothing here re-lengthened a frequent interaction.
 *
 * Run: node test/motion-integration.mjs
 * Requires a static server on REPFORGE_URL (default http://localhost:8000/).
 */
import { launchChromium, answerRecommend } from "./browser.mjs";
import { installSeedProgram, seedProgram, seedProgramMeta } from "./fixtures/seed-program.mjs";
import { metricLogRow } from "./fixtures/history-metric-rows.mjs";
import { DRAFT_KEY as FOCUS_DRAFT, STATE_WRITE_LOCK as STATE_LOCK, STATE_KEY as PROGRESS_KEY } from "./lib/storage-names.mjs";
import { mutateDurableState } from "./lib/seed-state.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";

const results = { passed: 0, failed: 0 };
function assert(cond, name, detail) {
  if (cond) { results.passed++; console.log(`  ✓ ${name}`); }
  else { results.failed++; console.log(`  ✗ ${name}`); if (detail != null) console.log(`    ${detail}`); }
}
const phase = n => console.log(`\n${n}`);

/** Clear first-run chrome so a view is reachable. */
async function settle(page) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.evaluate(() => {
    window.closeFirstRun?.();
    if (document.querySelector("#onboarding")?.classList.contains("active")) window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && window.closeTour) window.closeTour();
  });
}

const nextFrame = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
const frames = (page, count = 2) => page.evaluate((n) => new Promise((resolve) => {
  const step = (k) => (k ? requestAnimationFrame(() => step(k - 1)) : resolve());
  step(n);
}), count);
/** Wait until finite animations and transient motion classes settle inside `selector` (or document). */
const motionDone = (page, selector = null, { timeout = 5000 } = {}) => page.waitForFunction((sel) => {
  const root = sel ? document.querySelector(sel) : document;
  if (!root) return true;
  const busy = ".is-settling,.is-swiping,.is-edge-swiping,.is-push-over,.is-push-under,.motion-fade-out,.motion-clip-reveal,.is-ring-travel,.is-marker-travel";
  if (root.matches?.(busy) || root.querySelector(busy) || document.body.classList.contains("is-pushing")) return false;
  const animations = typeof root.getAnimations === "function" ? root.getAnimations({ subtree: true }) : document.getAnimations();
  return animations.every((a) => a.playState !== "running" || !Number.isFinite(a.effect?.getComputedTiming().endTime));
}, selector, { timeout });
/** Wait until the Focus deck has landed on `index` with no active swipe or settle class. */
const deckLanded = (page, index, { timeout = 5000 } = {}) => page.waitForFunction((target) => {
  return window.__repforgeFocus?.at?.() === target
    && !document.querySelector("#focusDeck.is-swiping, #workout .is-settling, #workout .is-swiping");
}, index, { timeout });
/** Wait until a bottom sheet is open at rest with no inline transform or finite animation running. */
const sheetAtRest = (page, selector, { timeout = 5000 } = {}) => page.waitForFunction((sel) => {
  const el = document.querySelector(sel);
  return !!el && el.classList.contains("is-open") && !el.hidden && !el.style.transform && !el.classList.contains("is-dragging")
    && el.getAnimations({ subtree: true }).every((a) => a.playState !== "running" || !Number.isFinite(a.effect?.getComputedTiming().endTime));
}, selector, { timeout });
/** Wait until a bottom sheet is completely hidden and page scroll lock is cleared. */
const sheetClosed = (page, selector, { timeout = 5000 } = {}) => page.waitForFunction((sel) => {
  const el = document.querySelector(sel);
  return !!el && el.hidden === true && !el.classList.contains("is-open") && !el.style.transform && !el.style.willChange
    && !document.body.classList.contains("is-sheet-open");
}, selector, { timeout });
/** Wait until the gesture owner's 100ms stale-velocity window has elapsed for a held pointer. */
const velocityExpired = (page, ms = 110) => page.evaluate((minMs) => new Promise((resolve) => {
  const start = performance.now();
  const check = () => (performance.now() - start > minMs ? resolve() : requestAnimationFrame(check));
  requestAnimationFrame(check);
}), ms);
/** Wait until the exercise chart has finished scope/metric/marker/clip transitions. */
const chartSettled = (page, expectedXs = null, { timeout = 5000 } = {}) => page.waitForFunction((xs) => {
  const plot = document.querySelector(".exchart__plot");
  if (!plot) return false;
  if (document.querySelector(".exchart__ghost, .exchart__marker, .exchart__scrub, .motion-clip-reveal, .motion-fade-in, .motion-fade-out")) return false;
  const pts = [...document.querySelectorAll(".exchart__svg .ex-pt")];
  if (pts.some((p) => p.getAttribute("opacity") != null)) return false;
  if (xs && (pts.length !== xs.length || pts.some((p, i) => Math.abs(+p.getAttribute("cx") - xs[i]) >= 0.06))) return false;
  return plot.getAnimations({ subtree: true }).every((a) => a.playState !== "running" || !Number.isFinite(a.effect?.getComputedTiming().endTime));
}, expectedXs, { timeout });

async function openSettings(page) {
  await page.click("#openSettings");
  await page.waitForSelector("#restSecRow", { timeout: 10000 });
  await motionDone(page, "#settings");
}

async function disclosureSettled(page, selector, open) {
  await page.waitForFunction(({ selector, open }) => {
    const panel = document.querySelector(selector);
    return panel && panel.classList.contains("is-open") === open &&
      !panel.style.height && !panel.style.overflow && !panel.style.willChange &&
      (getComputedStyle(panel).display !== "none") === open;
  }, { selector, open });
}

/** Read a disclosure's whole visible state in one go. */
const DISCLOSURE = `
window.__disc = (rowSel, panelSel) => {
  const row = document.querySelector(rowSel), panel = document.querySelector(panelSel);
  const cs = getComputedStyle(panel);
  return {
    expanded: row.getAttribute("aria-expanded"),
    hidden: panel.getAttribute("aria-hidden"),
    open: panel.classList.contains("is-open"),
    display: cs.display,
    height: Math.round(panel.getBoundingClientRect().height),
    inlineHeight: panel.style.height,
    inlineOverflow: panel.style.overflow,
    willChange: panel.style.willChange,
  };
};
`;

async function scenario(browser, { reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(String(e.message)));
  await page.addInitScript(DISCLOSURE);
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  return { context, page, errors };
}

/** Probe markup for the vocabulary helpers: a stage for the indicator and a slot for the height swap. */
const VOCAB_STAGE = `
window.__vocab = {
  stage() {
    document.querySelector("#vocabStage")?.remove();
    const stage = document.createElement("div");
    stage.id = "vocabStage";
    stage.style.cssText = "position:fixed;left:0;top:0;width:390px;height:300px;z-index:9999;background:#fff";
    stage.innerHTML = '<div id="vocabInd" style="position:absolute;top:40px;left:20px;width:60px;height:4px;background:#000"></div>' +
      '<div id="vocabSlot" style="position:absolute;top:100px;left:0;width:300px"><div id="vocabBody" style="height:40px">a</div></div>';
    document.body.append(stage);
    return stage;
  },
  rect(sel) { const r = document.querySelector(sel).getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; },
  frames(n = 2) { return new Promise((resolve) => { const step = (k) => (k ? requestAnimationFrame(() => step(k - 1)) : resolve()); step(n); }); },
};
`;

async function vocabularyHelpers(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.addInitScript(VOCAB_STAGE);
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.evaluate(() => window.__vocab.stage());

  phase(`animateIndicator travels one element and retargets from its live transform${tag}`);
  const travel = await page.evaluate(async () => {
    const el = document.querySelector("#vocabInd");
    const from = window.__vocab.rect("#vocabInd");
    el.style.left = "220px"; el.style.width = "120px";
    const done = window.RepForgeMotion.animateIndicator(el, from);
    const first = window.__vocab.rect("#vocabInd");
    const inline = el.style.transform;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      while (true) {
        await window.__vocab.frames(1);
        const box = window.__vocab.rect("#vocabInd");
        if (box.left > from.left + 2 && box.width > from.width) break;
      }
    }
    const mid = window.__vocab.rect("#vocabInd");
    // Interrupt: the next job moves it back to 40px. The caller measures where it is now.
    const live = window.__vocab.rect("#vocabInd");
    el.style.left = "40px"; el.style.width = "60px";
    const second = window.RepForgeMotion.animateIndicator(el, live);
    const restart = window.__vocab.rect("#vocabInd");
    const firstArrived = await done;
    await second;
    await window.__vocab.frames(2);
    return { from, first, inline, mid, live, restart, firstArrived, end: window.__vocab.rect("#vocabInd"),
      endInline: el.style.transform, hint: el.style.willChange, origin: el.style.transformOrigin };
  });
  if (reduced) {
    assert(travel.inline === "" && Math.abs(travel.first.left - 220) < 1 && Math.abs(travel.first.width - 120) < 1,
      "the indicator is at its end state on the very next frame", JSON.stringify(travel));
  } else {
    assert(Math.abs(travel.first.left - travel.from.left) < 1.5 && Math.abs(travel.first.width - travel.from.width) < 1.5,
      "it starts exactly where it was", JSON.stringify({ from: travel.from, first: travel.first }));
    assert(travel.mid.left > travel.from.left + 2 && travel.mid.left < 220 && travel.mid.width > 60 && travel.mid.width < 120,
      "and is between the two places part-way through", JSON.stringify(travel.mid));
    assert(Math.abs(travel.restart.left - travel.live.left) < 1.5 && Math.abs(travel.restart.width - travel.live.width) < 1.5,
      "an interruption restarts from the live position instead of jumping", JSON.stringify({ live: travel.live, restart: travel.restart }));
    assert(travel.firstArrived === false, "the interrupted run reports that it did not arrive");
  }
  assert(Math.abs(travel.end.left - 40) < 0.5 && Math.abs(travel.end.width - 60) < 0.5 && travel.endInline === "" && !travel.hint && !travel.origin,
    "it lands on its final box with no inline transform, origin or layer hint", JSON.stringify(travel));

  phase(`profileFill connects saved readings with one bounded ink transition${tag}`);
  const profile = await page.evaluate(async () => {
    const host = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const arc = document.createElementNS(host.namespaceURI, "circle");
    arc.setAttribute("cx", "32"); arc.setAttribute("cy", "32"); arc.setAttribute("r", "27");
    arc.setAttribute("pathLength", "100"); arc.style.strokeDasharray = "60 100";
    host.append(arc); document.getElementById("vocabStage").append(host);
    const run = window.RepForgeMotion.fillSavedProfile(arc, 0.2, 0.6);
    const initial = { fill: parseFloat(getComputedStyle(arc).strokeDasharray), animations: arc.getAnimations().length };
    const timing = run?.effect.getTiming();
    if (run) await run.finished;
    await window.__vocab.frames();
    const final = { fill: parseFloat(getComputedStyle(arc).strokeDasharray), animations: arc.getAnimations().length,
      layers: [host, arc].map(el => ({ transform: getComputedStyle(el).transform, hint: getComputedStyle(el).willChange,
        inlineTransform: el.style.transform, inlineHint: el.style.willChange })) };
    const cancelled = window.RepForgeMotion.fillSavedProfile(arc, 0.2, 0.6);
    cancelled?.cancel();
    const afterCancel = { fill: parseFloat(getComputedStyle(arc).strokeDasharray), animations: arc.getAnimations().length };
    host.remove();
    return { vocabulary: window.RepForgeMotion.vocabulary.profileFill, initial, timing, final, afterCancel };
  });
  assert(profile.vocabulary.duration === 0.5 && profile.vocabulary.ease === "linear",
    "profileFill's vocabulary budget is exactly 500ms and its curve is linear", JSON.stringify(profile.vocabulary));
  if (reduced) {
    assert(!profile.timing && profile.initial.fill === 60 && profile.initial.animations === 0,
      "reduced motion shows the saved final ink immediately without an animation", JSON.stringify(profile));
  } else {
    assert(profile.timing.duration === 500 && profile.timing.easing === "linear" && profile.initial.animations === 1,
      "the live profile fill uses exactly one 500ms linear animation", JSON.stringify(profile.timing));
  }
  assert(profile.final.fill === 60 && profile.final.animations === 0 &&
    profile.final.layers.every(el => el.transform === "none" && el.hint === "auto" && !el.inlineTransform && !el.inlineHint),
    "the final profile arc and its host retain no animation, transform or layer hint", JSON.stringify(profile.final));
  assert(profile.afterCancel.fill === 60 && profile.afterCancel.animations === 0,
    "cancelling a profile fill reveals its saved final ink without a leftover animation", JSON.stringify(profile.afterCancel));

  phase(`animateSlot swaps content in a measured slot and reverses from the live height${tag}`);
  const slot = await page.evaluate(async () => {
    const el = document.querySelector("#vocabSlot"), body = document.querySelector("#vocabBody");
    let calls = 0;
    const grown = window.RepForgeMotion.animateSlot(el, () => { calls++; body.style.height = "140px"; });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const mid = Math.round(el.getBoundingClientRect().height);
    const inlineMid = { overflow: el.style.overflow, hint: el.style.willChange };
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      while (el.getBoundingClientRect().height <= 40) await window.__vocab.frames(1);
    }
    const live = Math.round(el.getBoundingClientRect().height);
    const back = window.RepForgeMotion.animateSlot(el, () => { calls++; body.style.height = "40px"; });
    // The run's first frame is painted by the next animation frame, not by the call.
    await new Promise((r) => requestAnimationFrame(r));
    const restart = Math.round(el.getBoundingClientRect().height);
    await grown; await back;
    await window.__vocab.frames();
    return { mid, inlineMid, live, restart, calls, end: Math.round(el.getBoundingClientRect().height), inline: el.style.height,
      overflow: el.style.overflow, hint: el.style.willChange };
  });
  assert(slot.calls === 2, "each swap ran exactly once", JSON.stringify(slot));
  if (reduced) {
    assert(slot.mid === 140 && !slot.inlineMid.overflow, "the slot is at the new height on the next frame", JSON.stringify(slot));
  } else {
    assert(slot.mid >= 40 && slot.mid < 140 && slot.inlineMid.overflow === "hidden" && slot.inlineMid.hint === "height",
      "the slot grows through intermediate heights, clipped", JSON.stringify(slot));
    assert(Math.abs(slot.restart - slot.live) <= 30 && slot.restart > 40 && slot.restart < 140,
      "swapping back mid-run starts from the live height", JSON.stringify(slot));
  }
  assert(slot.end === 40 && !slot.inline && !slot.overflow && !slot.hint, "settled, the slot carries no inline geometry", JSON.stringify(slot));

  phase(`navPush is a critically damped spring that carries a seeded velocity${tag}`);
  const push = await page.evaluate(async () => {
    const { navPush } = window.RepForgeMotion.vocabulary;
    const run = (velocity, retargetAt) => new Promise((resolve) => {
      const v = window.Motion.motionValue(0);
      const start = performance.now();
      let peak = 0, at = null, resumed = null;
      v.on("change", (value) => { peak = Math.max(peak, value); if (at !== null && resumed === null) resumed = value; });
      const anim = window.Motion.animate(v, 390, { ...navPush, velocity });
      if (retargetAt) setTimeout(() => {
        at = v.get();
        v.stop();
        window.Motion.animate(v, 0, { ...navPush }).then(() => resolve({ at, resumed, end: v.get(), ms: Math.round(performance.now() - start) }));
      }, retargetAt);
      else anim.then(() => resolve({ peak: Math.round(peak * 10) / 10, end: v.get(), ms: Math.round(performance.now() - start) }));
    });
    return { rest: await run(0), seeded: await run(1500), retarget: await run(0, 70) };
  });
  assert(push.rest.end === 390 && push.seeded.end === 390, "it lands exactly on the target", JSON.stringify(push));
  assert(push.rest.peak <= 390.5, "released from rest it never overshoots", JSON.stringify(push.rest));
  assert(push.rest.ms >= 120 && push.rest.ms <= 420 && push.seeded.ms <= 420, "and comes to rest inside the time a push may take", JSON.stringify(push));
  assert(push.retarget.at > 20 && push.retarget.at < 380 && push.retarget.end === 0 && Math.abs(push.retarget.resumed - push.retarget.at) < 90,
    "retargeted mid-flight it continues from where it is, without a jump", JSON.stringify(push.retarget));

  phase(`the short fixed beats stay inside their budgets and have a reduced-motion path${tag}`);
  const beats = await page.evaluate(() => {
    const out = {};
    const probe = (name, className, { parent = "", style = "" } = {}) => {
      const host = document.createElement("div");
      if (parent) host.className = parent;
      const el = document.createElement("div");
      el.className = className;
      el.style.cssText = style;
      el.textContent = "x";
      host.append(el);
      document.getElementById("vocabStage").append(host);
      const cs = getComputedStyle(el);
      const animations = el.getAnimations().map((a) => ({
        frames: a.effect.getKeyframes().map((k) => ({ transform: k.transform, opacity: k.opacity, clipPath: k.clipPath })),
      }));
      out[name] = { animationName: cs.animationName, duration: cs.animationDuration, delay: cs.animationDelay, iteration: cs.animationIterationCount,
        transition: cs.transitionDuration, opacity: cs.opacity, transform: cs.transform, animations };
      host.remove();
    };
    probe("rise", "motion-rise");
    probe("up", "motion-value-up");
    probe("down", "motion-value-down");
    probe("fade", "motion-value-fade");
    probe("clip", "motion-clip-reveal");
    probe("build3", "motion-build-item", { parent: "motion-build", style: "--build-i:3" });
    const host = document.createElement("div");
    host.className = "motion-hairline is-pending";
    host.innerHTML = '<span class="motion-hairline__label">Saving</span>';
    document.getElementById("vocabStage").append(host);
    const after = getComputedStyle(host, "::after");
    out.hairline = { after: after.animationName, iteration: after.animationIterationCount, duration: after.animationDuration,
      label: getComputedStyle(host.querySelector(".motion-hairline__label")).display };
    host.remove();
    const idle = document.createElement("div");
    idle.className = "motion-hairline";
    document.getElementById("vocabStage").append(idle);
    out.hairlineIdleAfter = getComputedStyle(idle, "::after").animationName;
    idle.remove();
    return out;
  });
  const ms = (value) => parseFloat(value) * (/ms$/.test(value) ? 1 : 1000);
  if (reduced) {
    assert(["rise", "up", "down", "fade", "clip", "build3"].every((k) => beats[k].animationName === "none"),
      "under reduced motion every beat is switched off and the element sits at its end state", JSON.stringify(beats));
    assert(beats.hairline.after === "none" && beats.hairline.label === "block" && beats.hairlineIdleAfter === "none",
      "the hairline sweep is replaced by its text label", JSON.stringify(beats.hairline));
  } else {
    const rise = (beat) => {
      const frame = beat.animations[0]?.frames[0]?.transform || "";
      const m = /translateY\((-?[\d.]+)px\)/.exec(frame);
      return m ? Number(m[1]) : NaN;
    };
    assert(beats.rise.animationName === "taurifer-rise" && ms(beats.rise.duration) <= 160 && Math.abs(rise(beats.rise)) <= 12 && Math.abs(rise(beats.rise)) > 0,
      "the rise is at most 12px inside 160ms", JSON.stringify(beats.rise));
    assert(ms(beats.up.duration) <= 120 && ms(beats.down.duration) <= 120 &&
      Math.abs(rise(beats.up)) <= 6 && rise(beats.up) === -rise(beats.down) && rise(beats.up) !== 0,
    "the directional value change is at most 6px inside 120ms, and the two directions are opposite", JSON.stringify([beats.up, beats.down]));
    assert(ms(beats.fade.duration) === 80 && beats.fade.animations[0].frames.every((f) => !f.transform || f.transform === "none"),
      "the crossfade fallback is 80ms and does not travel", JSON.stringify(beats.fade));
    assert(ms(beats.clip.duration) === 360 && beats.clip.animations[0].frames.some((f) => /inset\(0px 100% 0px 0px\)/.test(f.clipPath || "")),
      "the clip reveal is about 360ms", JSON.stringify(beats.clip));
    assert(beats.build3.animationName === "taurifer-build-in" && Math.round(ms(beats.build3.delay)) === 165,
      "the build staggers each item by 55ms", JSON.stringify(beats.build3));
    assert(beats.hairline.after === "taurifer-hairline" && beats.hairline.iteration === "infinite" && beats.hairlineIdleAfter === "none" && beats.hairline.label === "none",
      "the hairline runs only while pending, and its label is hidden while it does", JSON.stringify([beats.hairline, beats.hairlineIdleAfter]));
  }
  assert(errors.length === 0, `no page errors in the vocabulary run${tag}`, errors.join(" | "));
  await context.close();
}

/* ---- Focus: the owner-approved picks T1, L2, L4 and M1 (Plan 064 R3e) ------------------
   These run against the real Motion runtime in the real Focus workout. Each pick
   is a travelling outline or a short beat, and none of them may delay or disable
   the shelf's action: the proofs log a set while an outline is still in flight. */

const WEIGHT = "2555c6f170d8805cafa6d16d3fdddbaa";
const REPS = "2555c6f170d88072bbf6d9ad3f16ea86";
/** The shelf's field ids: the seed movements log the catalog Weight and Reps metrics, then RIR. */
const SHELF = { load: `metric_${WEIGHT}`, reps: `metric_${REPS}`, rir: "rir" };

/** The seed program with its first slot at `sets` working sets in every cycle: the canonical
 *  prescriptions and the row projection agree. */
function seedWithFirstSlotSets(sets) {
  const program = seedProgram().map((e, i) => (i === 0 ? { ...e, sets } : e));
  const meta = seedProgramMeta();
  const slot = meta.programDefinition.days.find((d) => d.kind === "training").slots[0];
  for (const cycle of slot.prescriptionsByCycle) {
    const template = cycle.sets[0];
    cycle.sets = Array.from({ length: sets }, (_, i) => ({ ...structuredClone(template),
      id: `manual-${slot.id}-${cycle.cycleIndex}-${i + 1}`, setIndex: i + 1 }));
  }
  return { program, meta };
}

/** A fresh Focus workout on the seed program, with the first exercise at `sets` sets. */
async function focusPage(browser, { reducedMotion = "no-preference", sets = 4, prefill = true, withoutMotion = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion,
    ...(withoutMotion ? { serviceWorkers: "block" } : {}) });
  if (withoutMotion) await context.route("**/vendor/motion/motion.js", route => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.evaluate((d) => {
    for (const key of Object.keys(localStorage)) if (key === d || key.startsWith(`${d}:`)) localStorage.removeItem(key);
  }, FOCUS_DRAFT);
  await mutateDurableState(page, `
    s.settings = { ...(s.settings || {}), lang: "en", rirMode: "numeric" };
    s.program = ${JSON.stringify(seedWithFirstSlotSets(sets).program)};
    s.programMeta = ${JSON.stringify(seedWithFirstSlotSets(sets).meta)};
    s.log = [];`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await settle(page);
  // The seed program's prescriptions are manual, so nothing prefills a set. Type every set's weight and
  // reps through the draft first, the way a lifter would, so each measured beat logs a complete set.
  await page.evaluate(async ({ weight, reps, prefill }) => {
    await window.__repforgeEnterWorkout({});
    const draft = window.__repforgeWorkoutDraft.current();
    for (const id of prefill ? draft.exerciseOrder : []) {
      const exercise = draft.exercises[id];
      for (const setId of exercise.setOrder) {
        for (const [metricId, value] of [[weight, "100"], [reps, "8"]]) {
          await window.__repforgeWorkoutDraft.dispatch("editMetricValue", { exerciseInstanceId: id, setId, metricId, value });
        }
      }
    }
    await window.__repforgeWorkoutDraft.flush();
    window.__repforgeFocus.to(0);
  }, { weight: WEIGHT, reps: REPS, prefill });
  await page.waitForSelector("#workout.is-focus .exercise.is-current .focus-shelf", { state: "attached", timeout: 5000 });
  await deckLanded(page, 0);
  await motionDone(page, "#workout");
  await page.evaluate(SAMPLER);
  return { context, page, errors };
}

/** Per-frame samples of one selector, taken in the page so they share the animation's clock. */
const SAMPLER = `
window.__fm = {
  shelf: ${JSON.stringify(SHELF)},
  /** The shelf field's name in the test's vocabulary: load, reps or rir. */
  fieldName(el) {
    if (!el) return undefined;
    const id = el.dataset.metric ? "metric_" + el.dataset.metric : el.dataset.field;
    return Object.keys(window.__fm.shelf).find((k) => window.__fm.shelf[k] === id) || id;
  },
  rect(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; },
  sample(sel, ms, after) {
    return new Promise((resolve) => {
      const out = [], t0 = performance.now();
      const frame = () => {
        const el = document.querySelector(sel);
        out.push({ t: performance.now() - t0, rect: window.__fm.rect(el) });
        if (performance.now() - t0 < ms) requestAnimationFrame(frame); else resolve(out);
      };
      if (after) after();
      frame();
    });
  },
};
`;

const CARD = "#workout .exercise.is-current";

/** Type the open set's weight on the shelf. */
async function fillSet(page, { load = "100" } = {}) {
  await page.locator(`${CARD} .focus-shelf .shelf__input[data-metric-id="${WEIGHT}"]`).first().fill(String(load));
}

async function focusMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const { context, page, errors } = await focusPage(browser, { reducedMotion, sets: 4 });

  // ---- T1: the shelf's field outline travels ---------------------------------
  phase(`T1: one outline travels between Carga, Reps and RIR${tag}`);
  const fieldRects = await page.evaluate((card) => {
    const r = (id) => window.__fm.rect(document.querySelector(`${card} [data-shelf-field="${window.__fm.shelf[id]}"]`)?.closest(".shelf__field"));
    return { load: r("load"), reps: r("reps"), rir: r("rir") };
  }, CARD);
  // A manual prescription opens on its first field (Weight); start the measured travel from Reps.
  await page.evaluate((card) => {
    if (window.__fm.fieldName(document.querySelector(`${card} .shelf__field.is-sel`)) !== "reps")
      document.querySelector(`${card} [data-shelf-field="${window.__fm.shelf.reps}"]`).click();
  }, CARD);
  await page.waitForFunction((card) => window.__fm.fieldName(document.querySelector(`${card} .shelf__field.is-sel`)) === "reps" &&
    !document.querySelector(`${card} .shelf__ring, ${card} .is-ring-travel`), CARD, { timeout: 3000 });
  const t1 = await page.evaluate(async (card) => {
    const select = (id) => document.querySelector(`${card} [data-shelf-field="${window.__fm.shelf[id]}"]`).click();
    const before = window.__fm.fieldName(document.querySelector(`${card} .shelf__field.is-sel`));
    const samples = await window.__fm.sample(`${card} .shelf__ring`, 420, () => select("load"));
    const first = samples.find((s) => s.rect);
    const dest = document.querySelector(`${card} .shelf__field.is-sel`);
    return { before, samples, first, selected: window.__fm.fieldName(dest), pressed: dest?.querySelector("[data-shelf-field]")?.getAttribute("aria-pressed"),
      afterRing: document.querySelectorAll(`${card} .shelf__ring`).length, afterTravel: document.querySelectorAll(`${card} .is-ring-travel`).length,
      shadow: getComputedStyle(dest.querySelector("[data-shelf-field]")).boxShadow };
  }, CARD);
  assert(t1.before === "reps" && t1.selected === "load" && t1.pressed === "true",
    "selecting Carga moves the selection to it", JSON.stringify({ before: t1.before, selected: t1.selected, pressed: t1.pressed }));
  if (reduced) {
    assert(!t1.first && t1.afterRing === 0 && /inset/.test(t1.shadow),
      "the outline is at the selected field on the first frame and nothing travels", JSON.stringify({ first: t1.first, ring: t1.afterRing, shadow: t1.shadow }));
  } else {
    const lefts = t1.samples.filter((s) => s.rect).map((s) => s.rect.left);
    assert(t1.first && Math.abs(t1.first.rect.left - fieldRects.reps.left) < 12 && lefts.some((l) => l > fieldRects.load.left + 4 && l < fieldRects.reps.left - 4),
      "the outline starts on the field it left and passes between the two fields", JSON.stringify({ lefts: lefts.slice(0, 8), reps: fieldRects.reps.left, load: fieldRects.load.left }));
    assert(lefts.length > 0 && Math.abs(lefts.at(-1) - fieldRects.load.left) < 24,
      "it arrives on the selected field", JSON.stringify({ last: lefts.at(-1), load: fieldRects.load.left }));
    assert(t1.afterRing === 0 && t1.afterTravel === 0 && /inset/.test(t1.shadow),
      "afterwards the travelling element is gone and the field wears its own outline again", JSON.stringify({ ring: t1.afterRing, travel: t1.afterTravel, shadow: t1.shadow }));
    const seen = t1.samples.filter((s) => s.rect);
    const travelMs = seen.length ? seen.at(-1).t : 0;
    assert(travelMs > 40 && travelMs < 400, "the travel is a short spring, not a slow glide", String(travelMs));

    const mid = await page.evaluate(async (card) => {
      const select = (id) => document.querySelector(`${card} [data-shelf-field="${window.__fm.shelf[id]}"]`).click();
      const ringDone = async () => {
        const deadline = performance.now() + 3000;
        while (document.querySelector(`${card} .shelf__ring, ${card} .is-ring-travel`) && performance.now() < deadline) {
          await new Promise(requestAnimationFrame);
        }
      };
      select("reps");
      await ringDone();
      const repsLeft = window.__fm.rect(document.querySelector(`${card} [data-shelf-field="${window.__fm.shelf.reps}"]`)?.closest(".shelf__field")).left;
      select("rir");
      const midDeadline = performance.now() + 2000;
      let live = window.__fm.rect(document.querySelector(`${card} .shelf__ring`));
      while (live && Math.abs(live.left - repsLeft) <= 2 && performance.now() < midDeadline) {
        await new Promise(requestAnimationFrame);
        live = window.__fm.rect(document.querySelector(`${card} .shelf__ring`));
      }
      select("load");
      const restart = window.__fm.rect(document.querySelector(`${card} .shelf__ring`));
      const action = document.querySelector(`${card} .saveset`);
      const c = action.getBoundingClientRect();
      const hit = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
      const state = { live, restart, actionDisabled: action.disabled, actionHit: action.contains(hit) };
      await ringDone();
      return state;
    }, CARD);
    assert(mid.live && mid.restart && Math.abs(mid.restart.left - mid.live.left) < 3,
      "retargeting mid-flight starts the next travel from where the outline is on screen", JSON.stringify(mid));
    assert(!mid.actionDisabled && mid.actionHit, "the shelf action stays enabled and reachable while the outline travels", JSON.stringify(mid));
  }

  // ---- L2: the open-row outline travels on advance and on correction ------------
  phase(`L2: the ledger's open-row outline travels on advance and on correction${tag}`);
  const logOne = async ({ load = "100" } = {}) => {
    await fillSet(page, { load });
    return page.evaluate(async (card) => {
      const openBefore = document.querySelector(`${card} .ledgerline--open`)?.getBoundingClientRect().top ?? null;
      // Layout D draws logged sets behind the table's disclosure, so the count is the draft's.
      const committedBefore = (() => { const id = document.querySelector(card)?.dataset.ex, ex = window.__repforgeWorkoutDraft.current()?.exercises?.[id];
        return ex ? ex.setOrder.filter((sid) => ex.sets[sid].completion !== "pending").length : 0; })();
      const samples = await window.__fm.sample(`${card} .ledgerline__ring`, 520, () => document.querySelector(`${card} .saveset`).click());
      // Read what is left only once the travelling outline has been removed (travelOutline drops it when its animation
      // settles), never at the end of a fixed window: on a loaded runner the spring outlasts it. Bounded, so a stuck one fails.
      await new Promise((resolve) => {
        const left = () => document.querySelectorAll(`${card} .ledgerline__ring`).length;
        if (!left()) return resolve();
        const stop = () => { observer.disconnect(); clearTimeout(timer); resolve(); };
        const observer = new MutationObserver(() => { if (!left()) stop(); });
        observer.observe(document.querySelector(card), { childList: true, subtree: true });
        const timer = setTimeout(stop, 2000);
      });
      const openAfter = document.querySelector(`${card} .ledgerline--open`);
      return { openBefore, committedBefore, committedAfter: (() => { const id = document.querySelector(card)?.dataset.ex, ex = window.__repforgeWorkoutDraft.current()?.exercises?.[id];
        return ex ? ex.setOrder.filter((sid) => ex.sets[sid].completion !== "pending").length : 0; })(),
        samples, openAfterTop: openAfter?.getBoundingClientRect().top ?? null,
        ringAfter: document.querySelectorAll(`${card} .ledgerline__ring`).length, travelAfter: document.querySelectorAll(`${card} .is-ring-travel`).length,
        surface: openAfter ? getComputedStyle(openAfter).backgroundColor : "", shadow: openAfter ? getComputedStyle(openAfter).boxShadow : "",
        // The rows whose marker carries the open row's own fill: that row, and no other.
        marked: openAfter ? [...document.querySelectorAll(`${card} .ledgerline__idx`)].filter((mark) => getComputedStyle(mark).backgroundColor === getComputedStyle(openAfter.querySelector(".ledgerline__idx")).backgroundColor)
          .map((mark) => mark.closest(".ledgerline") === openAfter) : [] };
    }, CARD);
  };
  // The first set of an install brings up its own guide and re-flows the card, which would move
  // the rows under the measurement; log it first so the travels below are the only thing moving.
  await logOne();
  await page.waitForFunction((card) => {
    const rows = document.querySelector(`${card} .ledger__rows`);
    return !document.querySelector(`${card} .ledgerline__ring, ${card} .is-ring-travel`) && (!rows || !rows.style.height);
  }, CARD, { timeout: 5000 });
  await motionDone(page, CARD);
  await frames(page, 2);
  const adv = await logOne();
  assert(adv.committedAfter === adv.committedBefore + 1, "logging a set commits it", JSON.stringify({ before: adv.committedBefore, after: adv.committedAfter }));
  if (reduced) {
    assert(!adv.samples.some((s) => s.rect) && adv.ringAfter === 0, "no outline travels: the open row simply wears its ring", JSON.stringify(adv.samples.filter((s) => s.rect).slice(0, 3)));
  } else {
    const tops = adv.samples.filter((s) => s.rect).map((s) => s.rect.top);
    // #517: the logged set stays in the table where it fits, so the outline travels once from it to the next set,
    // downward and without overshoot, and settles on the row that opened.
    const rising = tops.every((v, i) => i === 0 || v >= tops[i - 1] - 0.5);
    assert(adv.openAfterTop > adv.openBefore + 1 && Math.abs(tops[0] - adv.openBefore) < 1 && rising
      && tops.every((v) => v <= adv.openAfterTop + 0.5),
      "on advance the outline travels once from the logged set down to the next one", JSON.stringify({ tops: tops.slice(0, 12), from: adv.openBefore, to: adv.openAfterTop }));
    // The open row is the one raised surface on the list and the one filled in the accent on its rail (owner request, 2026-12-23).
    assert(adv.ringAfter === 0 && adv.travelAfter === 0 && adv.surface !== "rgba(0, 0, 0, 0)" && adv.shadow !== "none" && adv.marked.length === 1 && adv.marked[0],
      "afterwards the open row wears its own surface and marker and nothing is left over", JSON.stringify({ ring: adv.ringAfter, travel: adv.travelAfter, surface: adv.surface, shadow: adv.shadow, marked: adv.marked }));
  }

  // Logging does not wait for the outline: the next set goes in while the last one is still moving.
  const queued = await page.evaluate(async (card) => {
    const count = () => (() => { const id = document.querySelector(card)?.dataset.ex, ex = window.__repforgeWorkoutDraft.current()?.exercises?.[id];
        return ex ? ex.setOrder.filter((sid) => ex.sets[sid].completion !== "pending").length : 0; })();
    const start = count();
    const t0 = performance.now();
    document.querySelector(`${card} .saveset`).click();
    let landed = null;
    while (performance.now() - t0 < 700) {
      await new Promise((r) => requestAnimationFrame(r));
      if (count() === start + 1) { landed = performance.now() - t0; break; }
    }
    // The travelling outline is removed when its own animation settles (travelOutline: animateIndicator(...).then(done)),
    // so wait for that animation to finish and the frame after it, never a guessed duration: on a loaded runner the
    // spring's last frames land later than any fixed wait. A bound only turns a stuck outline into a clear failure.
    const rings = () => [...document.querySelectorAll(`${card} .ledgerline__ring`)];
    const t1 = performance.now();
    // An outline can exist before its animation has started (nothing to await yet), so the event is its removal.
    await new Promise((resolve) => {
      if (!rings().length) return resolve();
      const host = document.querySelector(card), stop = () => { observer.disconnect(); clearTimeout(timer); resolve(); };
      const observer = new MutationObserver(() => { if (!rings().length) stop(); });
      observer.observe(host, { childList: true, subtree: true });
      const timer = setTimeout(stop, 2000);
    });
    return { start, now: count(), landed, ringLeft: rings().length, ringGoneAfter: Math.round(performance.now() - t1) };
  }, CARD);
  assert(queued.now === queued.start + 1 && queued.landed != null && queued.landed < 500,
    "a set logged straight after another commits at once: nothing queues behind the outline", JSON.stringify(queued));
  assert(queued.ringLeft === 0, "and no outline is left behind", JSON.stringify(queued));

  // Correction: tap a logged row (opening the disclosure first if it folds it); the outline goes to it, and back when
  // the edit is cancelled.
  const folded = page.locator(`${CARD} [data-ledgermore]:not([hidden])`);
  if (await folded.count()) await folded.click();
  await page.waitForFunction((card) => {
    const rows = document.querySelector(`${card} .ledger__rows`);
    return document.querySelector(`${card} [data-editn="1"]`) && rows && !rows.style.height && !document.querySelector(`${card} .ledgerline__ring`);
  }, CARD, { timeout: 3000 });
  const corr = await page.evaluate(async (card) => {
    const row1 = document.querySelector(`${card} [data-editn="1"]`);
    const openBefore = document.querySelector(`${card} .ledgerline--open`)?.getBoundingClientRect().top ?? null;
    const row1Top = row1.getBoundingClientRect().top;
    const samples = await window.__fm.sample(`${card} .ledgerline__ring`, 520, () => row1.click());
    // Read what is left only once the travelling outline has been removed (travelOutline drops it when its animation
    // settles), never at the end of a fixed window: on a loaded runner the spring outlasts it. Bounded, so a stuck one fails.
    await new Promise((resolve) => {
      const left = () => document.querySelectorAll(`${card} .ledgerline__ring`).length;
      if (!left()) return resolve();
      const stop = () => { observer.disconnect(); clearTimeout(timer); resolve(); };
      const observer = new MutationObserver(() => { if (!left()) stop(); });
      observer.observe(document.querySelector(card), { childList: true, subtree: true });
      const timer = setTimeout(stop, 2000);
    });
    const open = document.querySelector(`${card} .ledgerline--open`);
    return { openBefore, row1Top, samples, openN: open?.dataset.lrow, current: open?.getAttribute("aria-current"),
      ringAfter: document.querySelectorAll(`${card} .ledgerline__ring`).length };
  }, CARD);
  assert(corr.openN === "1" && corr.current === "true", "tapping a logged row reopens it as the open row", JSON.stringify({ openN: corr.openN, current: corr.current }));
  if (!reduced) {
    const tops = corr.samples.filter((s) => s.rect).map((s) => s.rect.top);
    assert(tops.length > 1 && Math.abs(tops[0] - corr.openBefore) < 14 && tops.some((v) => v < corr.openBefore - 3 && v > corr.row1Top + 3) && corr.ringAfter === 0,
      "on correction the outline travels from the open row to the corrected one", JSON.stringify({ tops: tops.slice(0, 10), from: corr.openBefore, to: corr.row1Top }));
  } else {
    assert(!corr.samples.some((s) => s.rect) && corr.ringAfter === 0, "under reduced motion the correction row is open with no travel", JSON.stringify(corr.samples.filter((s) => s.rect).slice(0, 2)));
  }
  await page.evaluate(() => document.querySelector("#workout .exercise.is-current [data-fcancel]")?.click());
  await page.waitForFunction((card) => {
    const open = document.querySelector(`${card} .ledgerline--open`);
    return open && open.dataset.lrow !== "1" && !document.querySelector(`${card} .ledgerline__ring, ${card} .is-ring-travel`);
  }, CARD, { timeout: 5000 });

  // ---- M1: the shelf value on a pad tap ------------------------------------------
  phase(`M1: the shelf value moves with the pad tap${tag}`);
  await page.evaluate(() => window.__repforgeFocus.to(1));
  await deckLanded(page, 1);
  await page.evaluate(() => window.__repforgeFocus.to(0));
  await deckLanded(page, 0);
  // The sets logged above armed a rest; end it so the tab's frames do not run under M1's samples.
  await page.evaluate(() => RestDialUi.stopRest());
  await page.waitForFunction((card) => !document.querySelector("#restTab") && document.querySelector(`${card} .shelf__pads .shelf__pad`) &&
    !document.querySelector(`${card} .motion-fade-out`), CARD, { timeout: 3000 });
  const pad = async (dir) => page.evaluate(async ({ card, dir }) => {
    const val0 = document.querySelector(`${card} .shelf__field.is-sel .shelf__val`);
    const before = val0.textContent;
    document.querySelector(`${card} .shelf__pad[data-dir="${dir}"]`).click();
    const frames = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 260) {
      await new Promise((r) => requestAnimationFrame(r));
      const v = document.querySelector(`${card} .shelf__field.is-sel .shelf__val`);
      const cs = getComputedStyle(v);
      frames.push({ t: performance.now() - t0, text: v.textContent, cls: [...v.classList].filter((c) => c.startsWith("motion-")), name: cs.animationName, dur: cs.animationDuration, matrix: cs.transform });
    }
    return { before, frames, end: document.querySelector(`${card} .shelf__field.is-sel .shelf__val`).className };
  }, { card: CARD, dir });
  const up = await pad(1);
  assert(up.frames.some((f) => f.text !== up.before), "a pad tap changes the value at once", JSON.stringify({ before: up.before, last: up.frames.at(-1) }));
  const down = await pad(-1);
  if (reduced) {
    assert([...up.frames, ...down.frames].every((f) => f.cls.length === 0 || f.name === "none"),
      "under reduced motion the value changes with no animation", JSON.stringify([up.frames[0], down.frames[0]]));
  } else {
    const dy = (m) => (m && m !== "none" ? Number(m.replace(/^matrix\((.*)\)$/, "$1").split(",")[5]) : 0);
    const upBeat = up.frames.find((f) => f.cls.includes("motion-value-up"));
    const downBeat = down.frames.find((f) => f.cls.includes("motion-value-down"));
    assert(upBeat && downBeat && upBeat.name === "taurifer-value-up" && downBeat.name === "taurifer-value-down",
      "+ arrives from below and - from above", JSON.stringify({ up: upBeat, down: downBeat }));
    assert(upBeat && downBeat && upBeat.dur === "0.12s" && Math.abs(dy(upBeat.matrix)) <= 6 && Math.abs(dy(downBeat.matrix)) <= 6,
      "the beat is at most 6px over 120ms", JSON.stringify({ up: upBeat, down: downBeat }));
    assert(!/motion-value/.test(up.end), "the beat leaves no class behind", up.end);
    // The one switch: the 80ms crossfade replaces the travel.
    await page.evaluate(() => window.__repforgeShelfValueBeat?.("fade"));
    const fade = await pad(1);
    const fadeBeat = fade.frames.find((f) => f.cls.includes("motion-value-fade"));
    assert(fadeBeat && fadeBeat.name === "taurifer-value-fade" && fadeBeat.dur === "0.08s" && !fade.frames.some((f) => f.cls.includes("motion-value-up")),
      "the switch selects the 80ms crossfade instead", JSON.stringify(fadeBeat));
    await page.evaluate(() => window.__repforgeShelfValueBeat?.("directional"));
  }
  const chain = await page.evaluate(async (card) => {
    // Thirty taps in a row: every one lands, none is lost behind a beat.
    const val = () => document.querySelector(`${card} .shelf__field.is-sel .shelf__val`);
    // The selected field's own step (2.5 kg on a weight, one rep on reps).
    const before = Number(val().textContent) || 0;
    document.querySelector(`${card} .shelf__pad[data-dir="1"]`).click();
    const waitBeatDone = async (pred = () => true) => {
      const deadline = performance.now() + 3000;
      while (performance.now() < deadline) {
        const el = val();
        if (pred(el) && !/motion-value/.test(el.className) && el.getAnimations().every((a) => a.playState !== "running")) break;
        await new Promise(requestAnimationFrame);
      }
    };
    await waitBeatDone((el) => (Number(el.textContent) || 0) !== before);
    const start = Number(val().textContent) || 0, step = start - before;
    for (let i = 0; i < 30; i++) {
      document.querySelector(`${card} .shelf__pad[data-dir="1"]`).click();
      await new Promise((r) => requestAnimationFrame(r));
    }
    await window.__repforgeWorkoutDraft?.flush?.();
    await waitBeatDone();
    return { start, step, end: Number(val().textContent) };
  }, CARD);
  assert(chain.step > 0 && Math.abs(chain.end - (chain.start + 30 * chain.step)) < 1e-9,
    "thirty quick taps land thirty steps", JSON.stringify(chain));

  assert(errors.length === 0, `no page errors in the Focus run${tag}`, errors.join(" | "));
  await context.close();

  // ---- L4: exercise complete: the completion actions rise ---------------------------
  phase(`L4: the completion actions rise while fading in${tag}`);
  const done = await focusPage(browser, { reducedMotion, sets: 2 });
  await fillSet(done.page);
  await done.page.locator(`${CARD} .focus-shelf .saveset`).first().click();
  await done.page.waitForFunction((card) => {
    const id = document.querySelector(card)?.dataset.ex;
    const ex = window.__repforgeWorkoutDraft.current()?.exercises?.[id];
    const logged = ex ? ex.setOrder.filter((sid) => ex.sets[sid].completion !== "pending").length : 0;
    return logged === 1 && !document.querySelector(`${card} .ledgerline__ring`);
  }, CARD, { timeout: 5000 });
  await fillSet(done.page);
  const fin = await done.page.evaluate(async (card) => {
    document.querySelector(`${card} .saveset`).click();
    const t0 = performance.now();
    while (performance.now() - t0 < 900) {
      await new Promise((r) => requestAnimationFrame(r));
      if (document.querySelector(`${card} .focus-shelf.is-done`)) break;
    }
    const shelf = document.querySelector(`${card} .focus-shelf.is-done`);
    const out = { landed: !!shelf };
    if (!shelf) return out;
    const rise = [...shelf.querySelectorAll(".motion-rise")];
    const cta = shelf.querySelector("[data-fnext]");
    const c = cta.getBoundingClientRect();
    const hit = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
    Object.assign(out, { rise: rise.length, names: rise.map((el) => getComputedStyle(el).animationName), dur: rise.map((el) => getComputedStyle(el).animationDuration),
      ctaDisabled: cta.disabled, ctaHit: cta.contains(hit), ctaPointer: getComputedStyle(cta).pointerEvents });
    cta.click();
    const deadline = performance.now() + 5000;
    while (performance.now() < deadline) {
      const cur = document.querySelector("#workout .exercise.is-current")?.dataset.ex;
      const busy = document.querySelector("#focusDeck.is-swiping, #workout .is-settling, #workout .is-swiping");
      if (cur && cur !== "seed-ex-1" && !busy) break;
      await new Promise(requestAnimationFrame);
    }
    out.moved = document.querySelector("#workout .exercise.is-current")?.dataset.ex;
    return out;
  }, CARD);
  assert(fin.landed && !fin.ctaDisabled && fin.ctaHit && fin.ctaPointer !== "none",
    "the completion action is enabled and takes a tap from the first frame", JSON.stringify(fin));
  if (reduced) {
    assert((fin.names || []).every((n) => n === "none"), "under reduced motion the completion actions are simply there", JSON.stringify(fin));
  } else {
    assert(fin.rise >= 1 && fin.names.every((n) => n === "taurifer-rise") && fin.dur.every((d) => d === "0.16s"),
      "the completion actions rise 12px or less over 160ms", JSON.stringify(fin));
  }
  assert(fin.moved && fin.moved !== "seed-ex-1", "a tap during the rise goes to the next exercise", JSON.stringify(fin));
  await done.page.evaluate(() => window.__repforgeFocus.to(0));
  await deckLanded(done.page, 0);
  await nextFrame(done.page);
  const rest = await done.page.evaluate((card) => document.querySelectorAll(`${card} .focus-shelf.is-done .motion-rise`).length, CARD);
  assert(rest === 0, "a later render draws the finished exercise at rest", String(rest));
  assert(done.errors.length === 0, `no page errors in the exercise-complete run${tag}`, done.errors.join(" | "));
  await done.context.close();
}

/**
 * The rest timer redesign (owner-approved mock, 2026-10-23; audit entries R1 and R2): the shelf's edge and the tab's ring
 * drain continuously from the real end time (a transform written each frame, no CSS transition), the second rolls in
 * ~150ms, the bell plays one soft light flick (600ms) and nothing loops. Under reduced motion the progress still steps
 * with the clock, with no roll and no flick.
 */
async function restMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const { context, page, errors } = await focusPage(browser, { reducedMotion, sets: 4 });
  phase(`R1: the light drains continuously, by its dash, with no transition${tag}`);
  await page.evaluate(() => RestDialUi.startRest(90));
  await page.waitForSelector("#restTab");
  const drain = await page.evaluate(async () => {
    // The light along the contour (owner, 2026-10-28): its reach is the dash on the mask's halves.
    const half = document.querySelector(".restlight__half");
    const frames = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 600) {
      await new Promise((r) => requestAnimationFrame(r));
      frames.push({ reach: half.style.strokeDasharray });
    }
    const cs = getComputedStyle(half);
    return { frames: frames.length, distinct: new Set(frames.map((f) => f.reach)).size, transition: cs.transitionDuration };
  });
  if (reduced) assert(drain.distinct <= 4 && drain.transition === "0s", "under reduced motion the light steps with the clock's ticks, with no frame loop", JSON.stringify(drain));
  else assert(drain.distinct >= Math.min(10, drain.frames - 2) && drain.transition === "0s",
    "the light changes on almost every frame, by its dash, with no transition", JSON.stringify(drain));

  phase(`R1: the second rolls quietly${tag}`);
  const roll = await page.evaluate(async () => {
    const time = document.querySelector("#restTab .resttab__time"), start = time.textContent;
    const t0 = performance.now();
    while (time.textContent === start && performance.now() - t0 < 1500) await new Promise((r) => requestAnimationFrame(r));
    const runs = time.getAnimations();
    return { changed: time.textContent !== start, runs: runs.length, duration: runs[0]?.effect.getTiming().duration ?? null };
  });
  if (reduced) assert(roll.changed && roll.runs === 0, "under reduced motion the figures change in place", JSON.stringify(roll));
  else assert(roll.changed && roll.runs === 1 && roll.duration === 150, "a new second rolls in over 150ms", JSON.stringify(roll));
  const loops = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === Infinity).length);
  assert(loops === 0, "nothing in the rest loops: the glow never pulses", String(loops));

  phase(`R2: the bell plays one soft flick${tag}`);
  const bell = await page.evaluate(async () => {
    const seen = [], runs = [];
    const origin = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const run = origin.apply(this, args);
      queueMicrotask(() => {
        if (run.id === "rest-flick") {
          seen.push({ duration: run.effect.getTiming().duration, on: this.getAttribute("class") || "" });
          runs.push(run);
        }
      });
      return run;
    };
    window.__repforgeRest.expire(0);
    document.dispatchEvent(new Event("visibilitychange"));
    const deadline = performance.now() + 5000;
    while (!document.querySelector("#restTab")?.classList.contains("is-done") && performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await Promise.allSettled(runs.map((r) => r.finished));
    Element.prototype.animate = origin;
    return { seen, done: document.querySelector("#restTab")?.classList.contains("is-done"), cta: document.querySelector("#workout .exercise.is-current .saveset")?.disabled };
  });
  if (reduced) assert(bell.seen.length === 0 && bell.done, "under reduced motion the tab says Rest done at once, with no flick", JSON.stringify(bell));
  else assert(bell.seen.length === 1 && bell.seen[0].duration === 600 && bell.seen[0].on === "restlight__lit" && bell.done,
    "one 600ms flick along the shelf's edge, then Rest done", JSON.stringify(bell));
  assert(bell.cta === false, "the shelf's action stays enabled through the rest and the bell", JSON.stringify(bell));
  await page.evaluate(() => RestDialUi.stopRest());
  assert(errors.length === 0, `no page errors in the rest timer run${tag}`, errors.join(" | "));
  await context.close();
}

/* ---- System and first-run motion: S1, O1, O3 (Plan 064 R3, packet R3s) -------------------
   S1 is the one continuous loop outside the rest timer, so its proofs are about the loop
   stopping: the hairline exists only while a retry's durable write is in flight and is gone
   the moment that write is applied, fails or is refused. The write is held in flight with
   the storage lock the app itself takes, so the in-flight window is real and not a timer. */

/** The banner's whole motion state in one read. */
const BANNER_STATE = `
window.__banner = () => {
  const root = document.querySelector("#draftRecovery");
  const after = getComputedStyle(root, "::after");
  const label = root.querySelector(".motion-hairline__label");
  const loops = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === Infinity);
  return {
    hidden: root.classList.contains("hidden"),
    pending: root.classList.contains("is-pending"), hairline: root.classList.contains("motion-hairline"),
    animation: after.animationName, iterations: after.animationIterationCount, height: after.height,
    label: label ? { text: label.textContent, display: getComputedStyle(label).display } : null,
    loops: loops.length,
    loopProps: [...new Set(loops.flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !["offset", "easing", "composite", "computedOffset"].includes(p)))))],
    buttons: [...root.querySelectorAll("button:not(.hidden)")].map((b) => ({ id: b.id, disabled: b.disabled })),
  };
};
`;

async function retryBannerMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const bannerPage = async () => {
    const run = await focusPage(browser, { reducedMotion, sets: 4 });
    await run.page.evaluate(BANNER_STATE);
    await run.page.evaluate(() => { window.__repforgeDraftFault = "persist-failure"; });
    await fillSet(run.page);
    await run.page.waitForSelector("#draftRecovery:not(.hidden)", { timeout: 5000 });
    return run;
  };
  /** Hold the lock every durable write takes, so the retry stays in flight until released. */
  const holdWrites = (page) => page.evaluate(async (name) => {
    await new Promise((resolve) => { navigator.locks.request(name, () => new Promise((release) => { window.__releaseWrites = release; resolve(); })); });
    window.__repforgeDraftFault = null;
  }, STATE_LOCK);

  phase(`S1: the persist-retry banner sweeps a hairline only while its retry is in flight${tag}`);
  const { context, page, errors } = await bannerPage();
  const rest = await page.evaluate(() => window.__banner());
  assert(!rest.pending && !rest.hairline && rest.animation === "none" && rest.loops === 0 && rest.label === null,
    "the banner at rest has no hairline, no label and no loop", JSON.stringify(rest));

  await holdWrites(page);
  await page.click("#draftRecoveryRetry");
  await page.waitForSelector("#draftRecovery.is-pending", { timeout: 3000 }).catch(() => {});
  const flight = await page.evaluate(() => window.__banner());
  assert(flight.pending && flight.hairline && !flight.hidden, "a retry in flight marks the banner pending", JSON.stringify(flight));
  assert(flight.buttons.length > 0 && flight.buttons.every((b) => !b.disabled), "no control on the banner is disabled while it is pending", JSON.stringify(flight.buttons));
  if (reduced) {
    assert(flight.animation === "none" && flight.loops === 0, "under reduced motion nothing sweeps", JSON.stringify(flight));
    assert(flight.label?.display === "block" && flight.label.text === "Saving…", "the text label says the write is in flight instead", JSON.stringify(flight.label));
  } else {
    assert(flight.animation === "taurifer-hairline" && flight.iterations === "infinite" && flight.height === "1px" && flight.loops === 1,
      "the sweep is the one 1px hairline loop", JSON.stringify(flight));
    assert(flight.loopProps.length === 1 && flight.loopProps[0] === "transform", "and it animates a transform and nothing else", JSON.stringify(flight.loopProps));
    assert(flight.label?.display === "none", "the text label is not shown beside the sweep", JSON.stringify(flight.label));
  }
  await page.evaluate(() => window.__releaseWrites());
  await page.waitForSelector("#draftRecovery", { state: "hidden", timeout: 5000 });
  const applied = await page.evaluate(() => window.__banner());
  assert(!applied.pending && !applied.hairline && applied.loops === 0 && applied.label === null,
    "when the write is applied the class, the label and the loop are gone", JSON.stringify(applied));
  assert((await page.evaluate(() => window.__repforgeWorkoutDraft.recovery())) === null, "and the retry cleared the recovery as it always did");
  assert(errors.length === 0, `no page errors in the applied retry${tag}`, errors.join(" | "));
  await context.close();

  // A retry that is refused: the draft moved on while the write waited, so the banner stays and reads "stale".
  const failed = await bannerPage();
  await holdWrites(failed.page);
  await failed.page.click("#draftRecoveryRetry");
  await failed.page.waitForSelector("#draftRecovery.is-pending", { timeout: 3000 }).catch(() => {});
  await failed.page.evaluate(() => {
    const key = "repforge_draft_v1", draft = JSON.parse(localStorage.getItem(key));
    draft.revision += 1;
    localStorage.setItem(key, JSON.stringify(draft));
    window.__releaseWrites();
  });
  await failed.page.waitForFunction(() => window.__repforgeWorkoutDraft.recovery()?.status === "stale", undefined, { timeout: 5000 });
  const refused = await failed.page.evaluate(() => window.__banner());
  assert(!refused.hidden && !refused.pending && !refused.hairline && refused.loops === 0 && refused.label === null,
    "when the write is refused the banner stays and the hairline stops", JSON.stringify(refused));
  assert(refused.buttons.every((b) => !b.disabled), "and its controls are enabled", JSON.stringify(refused.buttons));
  assert(failed.errors.length === 0, `no page errors in the refused retry${tag}`, failed.errors.join(" | "));
  await failed.context.close();
}

/**
 * The landing proof's phone (owner, 2026-10-29: the landing-anim prototype's direction A). On screen it plays a 16 s
 * timeline whose every frame changes transforms and opacities only (and the rest tab's words when the clock ticks);
 * under reduced motion nothing plays and the chapters switch stills; closing the landing leaves nothing behind.
 */
async function landingProofMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  phase(`The landing proof's phone${tag}`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.waitForSelector("#firstRun:not(.hidden)", { timeout: 8000 });
  await page.evaluate(() => { const root = document.querySelector("#firstRun"); root.scrollTop += document.querySelector(".firstrun-proof__device").getBoundingClientRect().top - 16; });
  if (reduced) await frames(page, 2);
  else await page.waitForFunction(() => window.__repforgeLandingProof()?.playing === true, undefined, { timeout: 5000 });
  // Every style the phone writes while it plays, by property, across two seconds that cross a chapter.
  const written = await page.evaluate(async () => {
    const screen = document.querySelector("#firstRunDemo"), props = new Set();
    const seen = new WeakMap();
    for (const node of screen.querySelectorAll("*")) seen.set(node, new Map([...node.style].map((name) => [name, node.style.getPropertyValue(name)])));
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const node = record.target, before = seen.get(node) || new Map(), now = new Map([...node.style].map((name) => [name, node.style.getPropertyValue(name)]));
        for (const name of new Set([...before.keys(), ...now.keys()])) if (before.get(name) !== now.get(name)) props.add(name);
        seen.set(node, now);
      }
    });
    observer.observe(screen, { subtree: true, attributes: true, attributeFilter: ["style"] });
    window.__repforgeLandingSeek(3.2);
    window.__repforgeLandingSeek(null);
    if (window.__repforgeLandingProof().playing) {
      const deadline = performance.now() + 8000;
      while (window.__repforgeLandingProof().time < 5.4 && performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
      }
    } else {
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
    }
    observer.disconnect();
    return { props: [...props].sort(), proof: window.__repforgeLandingProof() };
  });
  if (reduced) {
    assert(!written.proof.playing && written.proof.frames === 0 && written.props.length === 0, "under reduced motion the phone does not play", JSON.stringify(written));
    // On a phone the chapters are reached with the title line's next button (the stepper rows show from 900px).
    if (await page.locator('[data-chapter="4"]').isVisible()) await page.click('[data-chapter="4"]');
    else for (let step = 0; step < 4; step++) await page.click('.firstrun-proof__stage .firstrun-step-head [data-step-nav="1"]');
    const still = await page.evaluate(() => ({ proof: window.__repforgeLandingProof(),
      sheet: getComputedStyle(document.querySelector(".firstrun-demo__sheet")).transform, frames: window.__repforgeLandingProof().frames }));
    assert(still.proof.chapter === 4 && still.frames === 0 && /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/.test(still.sheet),
      "a chapter switches to its still (the next-session sheet is up)", JSON.stringify(still));
  } else {
    assert(written.proof.playing && written.props.length > 0 && written.props.every((name) => name === "transform" || name === "opacity"),
      "playing, the phone changes transforms and opacities only", JSON.stringify(written));
  }
  await page.evaluate(() => window.closeFirstRun());
  const gone = await page.evaluate(() => window.__repforgeLandingProof());
  assert(gone.observers === 0 && gone.frames === 0 && gone.listeners === 0, "closing the landing takes the player, its observers and frames away", JSON.stringify(gone));
  assert(errors.length === 0, `no page errors in the landing${tag}`, errors.join(" | "));
  await context.close();
}

/**
 * O3, the generated program appears. A fresh generation draws the program in reading order, 55ms apart, once; a
 * program that is only being shown again (back and forward, or the saved draft reopened after a reload) is drawn
 * at rest, and nothing the lifter can press is held back.
 */
async function generatedProgramMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  const walk = async () => {
    await page.evaluate(() => window.startOnboarding("settings"));
    // Stop on an optional question: its Build my program generates the program.
    await answerRecommend(page, {
      lifting: "6_to_24m", days: 4, minutes: 60, environment: "commercial_gym", goal: "muscle_growth",
      skipBasics: true, until: "abilities",
    });
  };
  phase(`O3: a freshly generated program is drawn in reading order${tag}`);
  await walk();
  const built = await page.evaluate(async () => {
    const out = { frames: [] };
    const t0 = performance.now();
    document.querySelector("#onbBuild").click();
    let busy = true;
    // The window is timed from the first built frame, so a slow generation on
    // the runner does not eat into the build being measured.
    let builtAt = null;
    while (performance.now() - (builtAt ?? t0) < 1800 && performance.now() - t0 < 8000) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const review = document.querySelector("#entryCandidateReview");
      if (!review) continue;
      const items = [...document.querySelectorAll("#onbBody .motion-build-item")];
      if (busy && items.length) {
        busy = false;
        builtAt = performance.now();
        out.first = {
          names: items.map((el) => el.className.split(" ").filter((c) => !c.startsWith("motion-")).join(" ") + "|" + el.tagName),
          animation: items.map((el) => getComputedStyle(el).animationName), duration: items.map((el) => getComputedStyle(el).animationDuration),
          delay: items.map((el) => parseFloat(getComputedStyle(el).animationDelay) * 1000), index: items.map((el) => el.style.getPropertyValue("--build-i")),
          order: items.every((el, i, all) => i === 0 || (all[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0),
          activateInside: !!document.querySelector("#entryActivate")?.closest(".motion-build-item"),
          controlsInside: items.some((el) => el.matches("button,input,select,a") || el.querySelector(":scope button:not(summary),:scope input")),
        };
        // Another day opens at once when its tab is pressed: nothing waits on the build.
        const tabs = document.querySelectorAll("#entryReview [data-review-tab]");
        tabs[2]?.click();
        out.toggled = tabs[2] ? document.querySelector('#entryReview [data-review-tab="2"]')?.getAttribute("aria-selected") === "true" : null;
        document.querySelector('#entryReview [data-review-tab="0"]')?.click();
        out.activateDisabled = document.querySelector("#entryActivate")?.disabled;
        out.activatePointer = getComputedStyle(document.querySelector("#entryActivate")).pointerEvents;
      }
      out.frames.push({ t: Math.round(performance.now() - t0), hosts: document.querySelectorAll("#onbBody .motion-build").length, items: items.length });
    }
    out.opacity = [...document.querySelectorAll("#entryReview .review__row, #entryReview .review__facts, #entryReview .review__kicker")].map((el) => Number(getComputedStyle(el).opacity));
    return out;
  });
  if (reduced) {
    assert(!built.first && built.frames.length > 0 && built.frames.every((f) => f.items === 0 && f.hosts === 0), "under reduced motion the whole program is drawn at once with no build", JSON.stringify(built.frames.slice(0, 3)));
  } else {
    const first = built.first;
    assert(first && first.animation.every((n) => n === "taurifer-build-in") && first.duration.every((d) => d === "0.2s"),
      "each block rises into place over 200ms", JSON.stringify(first));
    assert(first?.index.every((v, i) => v === String(i)) && first?.delay.every((d, i) => Math.round(d) === i * 55),
      "each block is 55ms after the one before it, counted in reading order", JSON.stringify(first));
    assert(first?.order && first.names.length >= 5, "in document order, from the source line through the day's exercises", JSON.stringify(first?.names));
    assert(first && !first.activateInside && !first.controlsInside, "no button or field is part of the build", JSON.stringify(first));
    assert(built.toggled === true && built.activateDisabled === false && built.activatePointer !== "none",
      "a day's tab opens it on the first press and the activate action is enabled while the build runs", JSON.stringify(built));
    assert(built.frames.at(-1).items === 0 && built.frames.at(-1).hosts === 0, "the build takes its classes off when the last block lands", JSON.stringify(built.frames.at(-1)));
    assert(built.opacity.every((o) => o === 1), "and every block is at rest", JSON.stringify(built.opacity));
  }
  const originalFingerprint = await page.evaluate(() => window.__repforgeEntryState?.()?.result?.fingerprint);

  phase(`O3: showing the same program again does not build it again${tag}`);
  await page.click("#onbBack");
  await page.waitForFunction(() => !document.querySelector("#entryCandidateReview") && !!document.querySelector("#onbNext"), undefined, { timeout: 5000 });
  await page.evaluate(() => {
    const probe = window.__motionRepeatBuildProbe = { max: 0, review: false, done: false, quietFrames: 0 };
    const sample = () => {
      const items = document.querySelectorAll("#onbBody .motion-build-item").length;
      probe.max = Math.max(probe.max, items);
      probe.review = !!document.querySelector("#entryCandidateReview");
      probe.quietFrames = probe.review && items === 0 ? probe.quietFrames + 1 : 0;
      if (probe.quietFrames >= 2) {
        probe.done = true;
        return;
      }
      requestAnimationFrame(sample);
    };
    // Back from the result is the last optional question: Build my program goes forward again.
    document.querySelector("#onbBuild").click();
    requestAnimationFrame(sample);
  });
  await page.waitForFunction(() => window.__motionRepeatBuildProbe?.done === true, undefined, { timeout: 5000 });
  const again = await page.evaluate(() => {
    const { max, review } = window.__motionRepeatBuildProbe;
    delete window.__motionRepeatBuildProbe;
    return { max, review };
  });
  assert(again.review && again.max === 0, "going back and forward draws the program at rest", JSON.stringify(again));
  phase(`O3: a fresh result after a changed answer keeps its first reveal${tag}`);
  // Back past the Basics to the abilities question.
  while (await page.evaluate(() => window.__repforgeEntryState?.()?.step) !== "abilities") {
    const before = await page.evaluate(() => window.__repforgeEntryState?.()?.step);
    await page.click("#onbBack");
    await page.waitForFunction((step) => window.__repforgeEntryState?.()?.step !== step, before, { timeout: 5000 });
  }
  await page.locator('[data-entry-pick="competencyAnswer"][data-entry-val="pullups5|yes"]').click();
  await page.evaluate(() => {
    const probe = window.__motionFreshBuildProbe = { max: 0, review: false, done: false, quietFrames: 0, fingerprint: null };
    const sample = () => {
      const items = document.querySelectorAll("#onbBody .motion-build-item").length;
      probe.max = Math.max(probe.max, items);
      probe.review = !!document.querySelector("#entryCandidateReview");
      probe.fingerprint = window.__repforgeEntryState?.()?.result?.fingerprint || null;
      probe.quietFrames = probe.review && items === 0 ? probe.quietFrames + 1 : 0;
      if (probe.quietFrames >= 2) {
        probe.done = true;
        return;
      }
      requestAnimationFrame(sample);
    };
    document.querySelector("#onbBuild").click();
    requestAnimationFrame(sample);
  });
  await page.waitForFunction(() => window.__motionFreshBuildProbe?.done === true, undefined, { timeout: 20000 });
  const fresh = await page.evaluate(() => {
    const { max, review, fingerprint } = window.__motionFreshBuildProbe;
    delete window.__motionFreshBuildProbe;
    return { max, review, fingerprint };
  });
  assert(fresh.review && fresh.fingerprint && fresh.fingerprint !== originalFingerprint &&
    (reduced ? fresh.max === 0 : fresh.max > 0),
    reduced ? "a changed answer creates a distinct result without motion under reduced motion" :
      "a changed answer creates a distinct result and keeps the first reveal", JSON.stringify({ originalFingerprint, ...fresh }));
  // An answer chip re-renders the review, and applying a changed answer rebuilds the program in place: neither plays the build.
  const edited = await page.evaluate(async () => {
    let max = 0;
    const watch = async (ms) => {
      const t0 = performance.now();
      while (performance.now() - t0 < ms) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        max = Math.max(max, document.querySelectorAll("#onbBody .motion-build-item").length);
      }
    };
    document.querySelector('[data-entry-chip="days"]').click();
    await watch(300);
    const opened = !!document.querySelector("#entryEditor");
    document.querySelector('#entryEditor [data-entry-pick="daysPerWeek"][data-entry-val="3"]').click();
    await watch(150);
    document.querySelector("#entryChipApply").click();
    await watch(900);
    const days = (window.__repforgeEntryState?.()?.result?.preview?.days || []).length;
    return { max, opened, days, editorClosed: !document.querySelector("#entryEditor") };
  });
  assert(edited.opened && edited.editorClosed && edited.days === 3 && edited.max === 0,
    "opening an answer chip and applying a changed answer draw the program at rest", JSON.stringify(edited));

  // The saved draft, reopened after a reload, is a saved preview.
  await page.waitForFunction(() => !!localStorage.getItem("repforge_program_setup_draft_v1"), undefined, { timeout: 5000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.evaluate(() => { window.closeFirstRun?.(); window.startOnboarding("settings"); });
  await page.waitForSelector("#entryResumeContinue", { timeout: 8000 });
  const reopened = await page.evaluate(async () => {
    document.querySelector("#entryResumeContinue").click();
    let max = 0, seen = false;
    const t0 = performance.now();
    while (performance.now() - t0 < 900) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      max = Math.max(max, document.querySelectorAll("#onbBody .motion-build-item").length);
      seen = seen || !!document.querySelector("#entryCandidateReview");
    }
    return { max, seen };
  });
  assert(reopened.seen && reopened.max === 0, "reopening the saved preview draws it at rest", JSON.stringify(reopened));
  assert(errors.length === 0, `no page errors in the generated program run${tag}`, errors.join(" | "));
  await context.close();
}

/**
 * Progress motion (Plan 064 R3, owner picks N3, C1, C2 and D4), against the real Motion runtime in the real
 * Progress tab and exercise chart. The table, the readout and the figures are the accessible alternative
 * and must be written at once; the plot is what moves. Reduced motion draws every end state on the first frame.
 */
/** The charted lift: the seed program's Incline chest press, with saved rows in the metric shape a finished workout commits. */
const PROGRESS_LIFT = "seed-ex-3";
const PROGRESS_META = seedProgramMeta({ id: "progress-motion", started: "2026-09-14" });
const progressRows = (() => {
  const lift = seedProgram().find((row) => row.id === PROGRESS_LIFT);
  const mk = (session, date, load) => metricLogRow(PROGRESS_META, lift, { session, date, day: "Day 1", set: 1, load, reps: 8, rir: 2 });
  return [mk("h0", "2026-09-05", 50), mk("h1", "2026-09-07", 52.5), mk("b1", "2026-09-14", 55), mk("b2", "2026-09-15", 57.5), mk("b3", "2026-09-16", 60)];
})();

async function progressPage(browser, { reducedMotion = "no-preference" } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "UTC", reducedMotion });
  await context.addInitScript(() => {
    globalThis.__repforgeTestNow = "2026-09-17T12:00:00.000Z";
    const Native = Date;
    class Fixed extends Native {
      constructor(...args) { super(...(args.length ? args : [globalThis.__repforgeTestNow])); }
      static now() { return new Native(globalThis.__repforgeTestNow).getTime(); }
    }
    globalThis.Date = Fixed;
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  await mutateDurableState(page, `
    s.settings = { ...(s.settings || {}), lang: "en", unit: "kg" };
    s.program = ${JSON.stringify(seedProgram())};
    s.programMeta = ${JSON.stringify(PROGRESS_META)};
    s.programHistory = [];
    s.log = ${JSON.stringify(progressRows)};`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await settle(page);
  await page.evaluate(() => document.querySelector('nav button[data-view="stats"]')?.click());
  await page.waitForSelector("#stats.view.active", { timeout: 5000 });
  await motionDone(page);
  return { context, page, errors };
}

/** Open the lift's chart the way Progress does, and let the opening wipe finish. */
async function openProgressChart(page, { wait = true } = {}) {
  await page.evaluate((lift) => openExerciseView(window.__repforgeProgressEvidence.keyForExerciseId(lift), "stats"), PROGRESS_LIFT);
  await page.waitForSelector("#exercise.view.active .exchart__plot", { timeout: 5000 });
  if (wait) await page.waitForFunction(() => !document.querySelector("#exercise .motion-clip-reveal"));
}

/** In-page per-frame samples of whatever `read()` returns, starting from the frame `after` runs in. */
const PROGRESS_SAMPLER = `
window.__pm = {
  rect(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; },
  frames(read, ms, after) {
    return new Promise((resolve) => {
      const out = [], t0 = performance.now();
      const frame = () => {
        out.push({ t: performance.now() - t0, v: read() });
        if (performance.now() - t0 < ms) requestAnimationFrame(frame); else resolve(out);
      };
      if (after) after();
      frame();
    });
  },
};
`;

async function progressMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const { context, page, errors } = await progressPage(browser, { reducedMotion });
  await page.evaluate(PROGRESS_SAMPLER);

  // Progress now uses pushed pages; its retired tab indicator has no flight to test.
  // ---- C1: the line wipes in on open, and only the new stretch on extension -------
  phase(`C1: the chart line wipes in on open${tag}`);
  const c1 = await page.evaluate(async (lift) => {
    const lineClip = () => { const g = document.querySelector(".exchart__svg .ch-trace"); return g ? { cls: g.getAttribute("class"), clip: getComputedStyle(g).clipPath } : null; };
    window.openExerciseView(window.__repforgeProgressEvidence.keyForExerciseId(lift), "stats");
    const first = lineClip();
    const frames = await window.__pm.frames(lineClip, 520);
    const svg = document.querySelector(".exchart__svg");
    return { first, frames, rows: document.querySelectorAll(".exrow").length, readout: !!document.querySelector(".exchart__readout").textContent,
      axesClipped: !!svg.querySelector(".ch-axes")?.getAttribute("class")?.includes("clip"), cursorClipped: getComputedStyle(svg.querySelector(".ex-cursor")).clipPath };
  }, PROGRESS_LIFT);
  assert(c1.rows === 3 && c1.readout, "the table and the readout are written at once, whatever the line is doing", JSON.stringify({ rows: c1.rows }));
  if (reduced) {
    assert(c1.first && !/motion-clip-reveal/.test(c1.first.cls) && c1.first.clip === "none" && c1.frames.every((f) => f.v && f.v.clip === "none"),
      "the line is fully drawn on the first frame and nothing wipes", JSON.stringify(c1.first));
  } else {
    const right = (clip) => parseFloat((/inset\([^)]*?\s([\d.]+)%/.exec(clip) || [])[1]);
    const clips = c1.frames.filter((f) => f.v && /motion-clip-reveal/.test(f.v.cls)).map((f) => right(f.v.clip));
    assert(c1.first && /motion-clip-reveal/.test(c1.first.cls) && right(c1.first.clip) > 90,
      "on open the line starts fully clipped from the right", JSON.stringify(c1.first));
    assert(clips.length > 4 && clips.every((v, i) => i === 0 || v <= clips[i - 1] + 0.01) && clips.at(-1) < 5,
      "the clip opens left to right and nothing else moves", JSON.stringify(clips.filter((_, i) => i % 3 === 0)));
    const last = c1.frames.at(-1).v || { cls: "", clip: "(no trace)" };
    assert(!/motion-clip-reveal/.test(last.cls) && last.clip === "none", "afterwards the line is at rest with the beat's class gone", JSON.stringify(last));
    assert(c1.cursorClipped === "none" && !c1.axesClipped, "the axes and the cursor are never covered by the wipe", JSON.stringify({ cursor: c1.cursorClipped }));
  }
  const again = await page.evaluate(async () => {
    window.render();
    let reveal = 0, ghost = 0;
    for (let i = 0; i < 3; i++) {
      await new Promise(requestAnimationFrame);
      reveal = Math.max(reveal, document.querySelectorAll(".motion-clip-reveal").length);
      ghost = Math.max(ghost, document.querySelectorAll(".exchart__ghost").length);
    }
    return { reveal, ghost };
  });
  assert(again.reveal === 0 && again.ghost === 0, "a re-render of the unchanged chart plays nothing", JSON.stringify(again));
  const pick = await page.evaluate(async () => {
    document.querySelector('.exrow[data-pt="0"]').click();
    let reveal = 0;
    for (let i = 0; i < 3; i++) {
      await new Promise(requestAnimationFrame);
      reveal = Math.max(reveal, document.querySelectorAll(".motion-clip-reveal").length);
    }
    return reveal;
  });
  assert(pick === 0, "choosing a session does not replay the line", String(pick));
  await page.evaluate(() => document.querySelector('.exrow[data-pt="2"]').click());

  phase(`C1: a session added while the chart is open wipes in only its own stretch${tag}`);
  const ext = await page.evaluate(async () => {
    const before = document.querySelectorAll(".exchart__svg .ex-pt").length;
    const probe = () => [...document.querySelectorAll(".exchart__svg .ch-trace")].map((g) => ({ reveal: g.classList.contains("motion-clip-reveal"), pts: g.querySelectorAll(".ex-pt").length,
      clip: g.classList.contains("motion-clip-reveal") ? getComputedStyle(g).clipPath : "none" }));
    const next = structuredClone(state.log.find((r) => r.session === "b3"));
    Object.assign(next, { session: "b4", date: "2026-09-17", created: "2026-09-17T12:00:00.000Z", load: 62.5 });
    for (const value of next.metricValues) if (next.metricDefinitions.find((d) => d.id === value.metricId)?.semantic === "loadKg") value.value = 62.5;
    state.log.push(next);
    window.render();
    const first = probe();
    const frames = await window.__pm.frames(probe, 520);
    return { before, first, frames, rows: document.querySelectorAll(".exrow").length, after: document.querySelectorAll(".exchart__svg .ex-pt").length };
  });
  assert(ext.rows === 4 && ext.after === ext.before + 1, "the new session is in the table and on the plot at once", JSON.stringify({ rows: ext.rows, before: ext.before, after: ext.after }));
  if (reduced) {
    assert(ext.first.length === 1 && !ext.first[0].reveal, "under reduced motion the extended line is drawn whole on the first frame", JSON.stringify(ext.first));
  } else {
    assert(ext.first.length === 2 && !ext.first[0].reveal && ext.first[1].reveal && ext.first[0].pts === ext.before && ext.first[1].pts === 1,
      "the line up to the last session is at rest and only the new stretch and its point wipe", JSON.stringify(ext.first));
    const clips = ext.frames.map((f) => f.v.find((g) => g.reveal)?.clip).filter(Boolean);
    assert(clips.length > 3 && /inset\([^)]*100%/.test(clips[0]), "the new stretch opens from the left", JSON.stringify(clips.filter((_, i) => i % 3 === 0)));
    assert(ext.frames.at(-1).v.every((g) => !g.reveal), "and is at rest afterwards", JSON.stringify(ext.frames.at(-1).v));
  }
  // A comparison control: the same repaint with nothing added plays nothing.
  const quiet = await page.evaluate(async () => {
    window.render();
    let reveal = 0;
    for (let i = 0; i < 3; i++) {
      await new Promise(requestAnimationFrame);
      reveal = Math.max(reveal, document.querySelectorAll(".motion-clip-reveal").length);
    }
    return reveal;
  });
  assert(quiet === 0, "a repaint after the extension plays nothing", String(quiet));

  // ---- C2: a scope change carries the shared sessions; a metric change crossfades --
  phase(`C2: a scope change carries the sessions both scopes have${tag}`);
  const geometry = await page.evaluate(() => {
    const out = {};
    // The plot's own list of where each session rests, written with the render.
    for (const scope of ["all-history", "current-block"]) {
      document.querySelector(`#exDetail [data-scope="${scope}"]`).click();
      out[scope] = document.querySelector(".exchart__plot").dataset.xs.split(",").map(Number);
    }
    return out;
  });
  await chartSettled(page, geometry["current-block"]);
  const shared = geometry["current-block"].length;
  const offset = geometry["all-history"].length - shared;
  const toAll = await page.evaluate(async () => {
    const read = () => ({
      pts: [...document.querySelectorAll(".exchart__svg .ex-pt")].map((c) => ({ i: c.dataset.i, x: +c.getAttribute("cx"), y: +c.getAttribute("cy"), op: c.getAttribute("opacity") })),
      lines: [...document.querySelectorAll(".exchart__svg .ch-line")].map((p) => p.getAttribute("d")),
      ghost: document.querySelectorAll(".exchart__ghost").length,
    });
    const tableNow = () => ({ rows: document.querySelectorAll(".exrow").length, fig: document.querySelector(".exchart__figs div:last-child b").textContent, scope: document.querySelector('#exDetail [data-scope="all-history"]').getAttribute("aria-pressed") });
    let table = null;
    const frames = await window.__pm.frames(read, 520, () => { document.querySelector('#exDetail [data-scope="all-history"]').click(); table = tableNow(); });
    return { frames, table, blockRule: !!document.querySelector(".exchart__svg .ch-block"), sel: document.querySelectorAll(".exchart__svg .ex-pt--sel").length };
  });
  assert(toAll.table.rows === offset + shared && toAll.table.scope === "true", "the table and the figures change at once", JSON.stringify(toAll.table));
  if (reduced) {
    const f0 = toAll.frames[0].v;
    assert(f0.pts.length === offset + shared && f0.pts.every((p) => !p.op) && f0.ghost === 0 && f0.pts.every((p, i) => Math.abs(p.x - geometry["all-history"][i]) < 0.06),
      "every session is at its new place on the first frame, nothing fades and nothing is left behind", JSON.stringify(f0.pts));
  } else {
    const at = (f, i) => f.v.pts.find((p) => +p.i === i);
    const track = toAll.frames.map((f) => at(f, offset)?.x).filter((v) => v != null);
    assert(Math.abs(track[0] - geometry["current-block"][0]) < 12 && Math.abs(track.at(-1) - geometry["all-history"][offset]) < 0.06 && track.some((x) => x > track[0] + 20 && x < track.at(-1) - 20),
      "a session in both scopes travels from where it was to where it now sits", JSON.stringify(track.filter((_, i) => i % 4 === 0)));
    const ys = toAll.frames.map((f) => at(f, offset)?.y).filter((v) => v != null);
    assert(track.length > 3 && ys.every((y) => y <= Math.max(ys[0], ys.at(-1)) + 0.5 && y >= Math.min(ys[0], ys.at(-1)) - 0.5) && track.every((x) => x >= track[0] - 0.5 && x <= track.at(-1) + 0.5),
      "it moves straight between the two places and does not overshoot", JSON.stringify({ x: track.slice(-5), y: ys.slice(-5) }));
    const fadeIn = toAll.frames.map((f) => at(f, 0)?.op).filter((v) => v != null).map(Number);
    assert(fadeIn.length > 3 && fadeIn[0] < 0.2 && fadeIn.every((v, i) => i === 0 || v >= fadeIn[i - 1] - 0.001) && toAll.frames.at(-1).v.pts.every((p) => !p.op),
      "a session only the new scope has fades in and is at full strength afterwards", JSON.stringify(fadeIn.filter((_, i) => i % 3 === 0)));
    assert(toAll.frames.every((f) => f.v.lines.every((d) => /^[MHV0-9. -]+$/.test(d))),
      "the line is rebuilt as a step on every frame, never a slanted run between the sessions", JSON.stringify(toAll.frames[4].v.lines));
    const end = toAll.frames.at(-1).v;
    assert(end.lines.length === 1 && end.ghost === 0 && toAll.sel === 1 && toAll.blockRule,
      "afterwards one line, no copy of the old axes, one selected point and the block rule", JSON.stringify({ lines: end.lines.length, ghost: end.ghost, sel: toAll.sel }));
    const cross = toAll.frames.some((f) => f.v.ghost === 1);
    assert(cross, "the axes crossfade while the sessions travel");

    phase("C2: sessions only the old scope has fade out as the rest travel back");
    const toBlock = await page.evaluate(async () => {
      const read = () => ({
        pts: [...document.querySelectorAll(".exchart__svg .ex-pt")].map((c) => ({ i: c.dataset.i ?? null, x: +c.getAttribute("cx"), op: c.getAttribute("opacity") })),
        lines: document.querySelectorAll(".exchart__svg .ch-line").length,
      });
      const frames = await window.__pm.frames(read, 520, () => document.querySelector('#exDetail [data-scope="current-block"]').click());
      return { frames, end: read() };
    });
    const leaving = toBlock.frames.map((f) => f.v.pts.filter((p) => p.i == null).map((p) => (p.op == null ? 1 : Number(p.op)))).filter((o) => o.length);
    assert(leaving.length > 3 && leaving[0].every((v) => v > 0.8) && leaving.at(-1).every((v) => v < 0.2),
      "the sessions that leave fade out in place", JSON.stringify(leaving.filter((_, i) => i % 4 === 0)));
    assert(toBlock.end.pts.length === shared && toBlock.end.pts.every((p) => p.i != null && !p.op) && toBlock.end.lines === 1,
      "and only the block's sessions are left, drawn at rest", JSON.stringify(toBlock.end));
    const mid = await page.evaluate(async ({ startX, offsetIndex }) => {
      const xAt = (idx) => +document.querySelector(`.exchart__svg .ex-pt[data-i="${idx}"]`)?.getAttribute("cx");
      document.querySelector('#exDetail [data-scope="all-history"]').click();
      const midDeadline = performance.now() + 2000;
      while (!(xAt(offsetIndex) > startX + 10) && performance.now() < midDeadline) {
        await new Promise(requestAnimationFrame);
      }
      document.querySelector('#exDetail [data-scope="current-block"]').click();
      // The block's first session is drawn where it was in the air, not snapped to where it will rest.
      const restart = xAt(0);
      const settleDeadline = performance.now() + 5000;
      while (performance.now() < settleDeadline) {
        const pts = [...document.querySelectorAll(".exchart__svg .ex-pt")];
        const settled = Math.abs(xAt(0) - startX) < 0.06
          && !document.querySelector(".exchart__ghost, .motion-fade-in, .motion-fade-out")
          && pts.every((p) => p.getAttribute("opacity") == null);
        if (settled) break;
        await new Promise(requestAnimationFrame);
      }
      return { restart, end: xAt(0) };
    }, { startX: geometry["current-block"][0], offsetIndex: offset });
    assert(mid.restart > geometry["current-block"][0] + 5 && Math.abs(mid.end - geometry["current-block"][0]) < 0.06,
      "a second change mid-flight carries on from where the sessions are drawn and ends at rest", JSON.stringify(mid));
  }

  phase(`C2: a metric change crossfades and never travels${tag}`);
  await page.evaluate(() => document.querySelector('#exDetail [data-scope="current-block"]').click());
  await chartSettled(page, geometry["current-block"]);
  const metric = await page.evaluate(async () => {
    const read = () => {
      const svg = document.querySelector(".exchart__svg"), ghost = document.querySelector(".exchart__ghost");
      const sel = svg.querySelector(".ex-pt--sel");
      return { ghost: !!ghost, ghostOp: ghost ? +getComputedStyle(ghost).opacity : null, newOp: +getComputedStyle(svg).opacity, y: +sel.getAttribute("cy"), x: +sel.getAttribute("cx"),
        n: svg.querySelectorAll(".ex-pt").length };
    };
    // The crossfade, read off its own animations at their start, middle and end (paused, seeked, then put back where
    // they were), so a runner that drops frames still sees it whole.
    let fade = null;
    const probe = () => {
      const ghost = document.querySelector(".exchart__ghost"), svg = document.querySelector(".exchart__svg");
      const anims = ghost ? [...ghost.getAnimations(), ...svg.getAnimations()] : [];
      if (fade || anims.length < 2) return;
      const at = anims.map((a) => [a, a.currentTime, a.playState]);
      fade = [0, 0.5, 0.98].map((u) => {
        for (const [a] of at) { a.pause(); a.currentTime = a.effect.getComputedTiming().activeDuration * u; }
        return [+getComputedStyle(svg).opacity, +getComputedStyle(ghost).opacity];
      });
      for (const [a, t, state] of at) { a.currentTime = t; if (state === "running") a.play(); }
    };
    const before = { ...read(), fig: document.querySelector(".exchart__figs div b").textContent };
    let table = null;
    const frames = await window.__pm.frames(() => { probe(); return read(); }, 400, () => { document.querySelector('#exDetail [data-metric="e1rm"]').click(); table = document.querySelector(".exchart__figs div b").textContent; });
    return { before, frames, fade, table, liveGhosts: document.querySelectorAll(".exchart__ghost").length, ticksInGhost: document.querySelectorAll(".exchart__svg .ex-tick").length };
  });
  assert(metric.table && metric.table !== metric.before.fig, "the figures change at once", JSON.stringify({ now: metric.table, before: metric.before.fig }));
  const ys = metric.frames.map((f) => f.v.y);
  assert(ys.every((y) => Math.abs(y - ys[0]) < 0.06) && metric.frames.every((f) => Math.abs(f.v.x - metric.before.x) < 0.06),
    "no point travels: the new metric is drawn where it belongs from the first frame", JSON.stringify(ys.filter((_, i) => i % 5 === 0)));
  if (reduced) {
    assert(metric.frames.every((f) => !f.v.ghost && f.v.newOp === 1), "under reduced motion the new metric replaces the old on the first frame");
  } else {
    const [start, middle, end] = metric.fade || [];
    assert(start && start[0] < 0.2 && start[1] > 0.8 && middle[0] > start[0] && middle[1] < start[1] && end[0] > 0.8 && end[1] < 0.2,
      "the old drawing fades out as the new one fades in", JSON.stringify(metric.fade));
    const last = metric.frames.at(-1).v;
    assert(!last.ghost && last.newOp === 1 && metric.liveGhosts === 0, "afterwards only the new drawing is left, at full strength", JSON.stringify(last));
  }

  // ---- D4: the marker snaps to the nearest session and travels --------------------
  phase(`D4: the chart marker snaps to a session and travels there${tag}`);
  await page.evaluate(() => document.querySelector('#exDetail [data-metric="top"]').click());
  await chartSettled(page, geometry["current-block"]);
  const d4 = await page.evaluate(async () => {
    const selRect = () => window.__pm.rect(document.querySelector(".exchart__svg .ex-pt--sel"));
    const start = selRect();
    let now = null;
    const frames = await window.__pm.frames(() => ({ dot: window.__pm.rect(document.querySelector(".exchart__marker")), line: window.__pm.rect(document.querySelector(".exchart__scrub")) }), 480, () => {
      document.querySelector('.exrow[data-pt="0"]').click();
      now = { readout: document.querySelector(".exchart__readout").textContent, pressed: document.querySelector('.exrow[data-pt="0"]').getAttribute("aria-pressed"),
        sel: document.querySelector(".exchart__svg .ex-pt--sel")?.dataset.i, cursor: document.querySelector(".exchart__svg .ex-cursor")?.getAttribute("x1"),
        pt0: document.querySelector('.exchart__svg .ex-pt[data-i="0"]')?.getAttribute("cx"), r: document.querySelector(".exchart__svg .ex-pt--sel").getAttribute("r"),
        hidden: getComputedStyle(document.querySelector(".exchart__svg .ex-pt--sel")).visibility };
    });
    return { start, now, frames, dest: selRect(), left: document.querySelectorAll(".exchart__marker,.exchart__scrub").length,
      visible: getComputedStyle(document.querySelector(".exchart__svg .ex-pt--sel")).visibility, plotCls: document.querySelector(".exchart__plot").className };
  });
  assert(/Sep 14/.test(d4.now.readout) && d4.now.pressed === "true" && d4.now.sel === "0" && d4.now.cursor === d4.now.pt0 && d4.now.r === "5",
    "the readout, the table row, the selected point and the cursor are the new session's in the same tick", JSON.stringify(d4.now));
  if (reduced) {
    assert(d4.frames.every((f) => !f.v.dot && !f.v.line) && d4.now.hidden === "visible",
      "under reduced motion the marker is on the new session on the first frame and nothing travels", JSON.stringify(d4.now));
  } else {
    const seen = d4.frames.filter((f) => f.v.dot);
    const lefts = seen.map((f) => f.v.dot.left);
    assert(d4.now.hidden === "hidden" && seen.length > 3 && Math.abs(lefts[0] - d4.start.left) < 14,
      "the marker starts on the session it left, with the destination's own point set aside", JSON.stringify({ first: lefts[0], start: d4.start.left, hidden: d4.now.hidden }));
    assert(lefts.some((l) => l < d4.start.left - 40 && l > d4.dest.left + 40) && Math.abs(lefts.at(-1) - d4.dest.left) < 12,
      "it passes between the two sessions and arrives on the chosen one", JSON.stringify(lefts.filter((_, i) => i % 3 === 0)));
    assert(lefts.length > 3 && lefts.every((l, i) => i === 0 || l <= lefts[i - 1] + 0.01) && lefts.every((l) => l >= d4.dest.left - 1.5),
      "it only ever moves toward the session: no overshoot and no inertia carrying it past", JSON.stringify(lefts.slice(-6)));
    const dur = seen.at(-1)?.t ?? 0;
    assert(dur > 40 && dur < 420, "the travel is a short spring", String(dur));
    assert(seen.length > 3 && seen.every((f) => f.v.line && Math.abs(f.v.line.left + 0.5 - (f.v.dot.left + f.v.dot.width / 2)) < 1.6),
      "the cursor line travels with the marker", JSON.stringify(seen.slice(0, 3)));
    assert(d4.left === 0 && d4.visible === "visible" && !/is-marker-travel/.test(d4.plotCls),
      "afterwards the travelling marker is gone and the selected point is drawn by the plot", JSON.stringify({ left: d4.left, visible: d4.visible, cls: d4.plotCls }));

    const scrub = await page.evaluate(async () => {
      const read = (el) => (el ? +el.getBoundingClientRect().left.toFixed(1) : null);
      const origin = read(document.querySelector('.exchart__svg .ex-pt[data-i="0"]'));
      document.querySelector('.exrow[data-pt="2"]').click();
      const midDeadline = performance.now() + 2000;
      let live = read(document.querySelector(".exchart__marker"));
      while (live != null && Math.abs(live - origin) <= 5 && performance.now() < midDeadline) {
        await new Promise(requestAnimationFrame);
        live = read(document.querySelector(".exchart__marker"));
      }
      document.querySelector('.exrow[data-pt="1"]').click();
      const restart = read(document.querySelector(".exchart__marker"));
      const one = document.querySelectorAll(".exchart__marker").length;
      const settleDeadline = performance.now() + 5000;
      while (document.querySelector(".exchart__marker, .exchart__scrub") && performance.now() < settleDeadline) {
        await new Promise(requestAnimationFrame);
      }
      return { live, restart, one, left: document.querySelectorAll(".exchart__marker").length, sel: document.querySelector(".exchart__svg .ex-pt--sel").dataset.i };
    });
    assert(scrub.live != null && Math.abs(scrub.restart - scrub.live) < 3 && scrub.one === 1 && scrub.left === 0 && scrub.sel === "1",
      "a second snap mid-flight carries on from where the marker is drawn", JSON.stringify(scrub));

    const drag = await page.evaluate(() => { const p = document.querySelector(".exchart__plot").getBoundingClientRect(); return { l: p.left, t: p.top, w: p.width, h: p.height }; });
    await page.mouse.move(drag.l + 20, drag.t + drag.h / 2);
    await page.mouse.down();
    const picked = new Set();
    for (let x = 20; x < drag.w - 10; x += 14) {
      await page.mouse.move(drag.l + x, drag.t + drag.h / 2);
      picked.add(await page.evaluate(() => document.querySelector(".exchart__svg .ex-pt--sel").dataset.i));
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    }
    const during = await page.evaluate(() => ({ marker: document.querySelectorAll(".exchart__marker").length, readout: document.querySelector(".exchart__readout").textContent,
      sel: document.querySelector(".exchart__svg .ex-pt--sel").dataset.i, row: document.querySelector('.exrow[aria-pressed="true"]').dataset.pt }));
    await page.mouse.up();
    await page.waitForFunction(() => !document.querySelector(".exchart__marker,.exchart__scrub"));
    assert(picked.size >= 3 && during.sel === during.row, "dragging across the plot snaps to each session in turn, the table agreeing at every step", JSON.stringify({ picked: [...picked], during }));
    assert((await page.evaluate(() => document.querySelectorAll(".exchart__marker,.exchart__scrub").length)) === 0, "and leaves no marker behind");
  }
  assert(errors.length === 0, `no page errors in the Progress run${tag}`, errors.join(" | "));
  await context.close();
}

/* ---- S2, the restored draft on Today (Plan 064 R3, packet R3b2; option A, owner 2026-10-23) ----------------
   Today with an unfinished session draws one live card under the program block (the session's name, "Exercise 1 of 6
   · 0 of 18 sets" and Resume). The card measures open by the R1c disclosure semantics on the render that adds it; the
   floating Start control leaves in that same render; reduced motion draws the card at once. The card is read from the
   draft and writes nothing. */
const RESUME_READ = `
window.__resume = () => {
  const host = document.querySelector("#todayLive"), band = host?.querySelector(".today-live");
  const rx = document.querySelector("#todaySession");
  const top = (el) => (el ? el.getBoundingClientRect().top : null);
  const start = document.querySelector("#startWorkout");
  return {
    host: !!host, band: !!band, h: host ? host.getBoundingClientRect().height : 0,
    inlineH: host?.style.height || "", inlineOverflow: host?.style.overflow || "", willChange: host?.style.willChange || "",
    role: band?.getAttribute("role") || null,
    title: band?.querySelector(".today-live__name")?.textContent ?? null,
    where: band?.querySelector('[data-live="where"]')?.textContent ?? null,
    resume: band?.querySelector("#todayLiveResume")?.textContent ?? null,
    cta: start && start.getClientRects().length ? start.querySelector("span")?.textContent ?? null : null,
    above: band ? top(band) < top(rx) : null,
    visible: !!host && host.getClientRects().length > 0,
  };
};
`;

async function resumeBandMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  // Nothing typed: the draft starts empty, so Today has no band until a set is filled.
  const { context, page, errors } = await focusPage(browser, { reducedMotion, sets: 4, prefill: false });
  await page.evaluate(RESUME_READ);
  const leave = async () => {
    await page.click("#leaveWorkout");
    await page.waitForFunction(() => !document.querySelector("#todayDash")?.classList.contains("hidden"), undefined, { timeout: 5000 });
  };
  const enter = async () => {
    // Start with nothing open; with a session open, the live card's Resume.
    await page.locator("#todayLiveResume, #startWorkout:not(.hidden)").first().click();
    await page.waitForSelector("#workout.is-focus .exercise.is-current .focus-shelf", { state: "attached", timeout: 5000 });
    await page.waitForFunction(() => document.querySelector("#todayDash")?.classList.contains("hidden"), undefined, { timeout: 5000 });
  };

  phase(`S2: Today has no card while the draft holds nothing${tag}`);
  await leave();
  await motionDone(page);
  const none = await page.evaluate(() => window.__resume());
  assert(!none.band && none.h === 0 && none.cta === "Start workout",
    "no logged or filled set: no card, no height, and the CTA still says Start workout", JSON.stringify(none));

  phase(`S2: the card measures in on the render that adds it, and the floating CTA leaves at once${tag}`);
  await enter();
  await fillSet(page);
  const run = await page.evaluate(async () => {
    const out = [], t0 = performance.now();
    document.querySelector("#leaveWorkout").click();
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    while (performance.now() - t0 < 900) { await frame(); out.push({ t: Math.round(performance.now() - t0), ...window.__resume() }); }
    return out;
  });
  const shown = run.filter((f) => f.band);
  const last = run.at(-1);
  assert(shown.length > 0 && last.band, "leaving the session with a filled set draws the card", JSON.stringify(last));
  assert(last.role === "group" && last.title === "Day 1" && /^Exercise 1 of 6 · 0 of \d+ sets$/.test(last.where || "") && last.resume === "Resume workout",
    "it is a named group: the session's name, where the lifter is, and Resume workout", JSON.stringify(last));
  assert(last.above === true && last.visible, "it stands above the prescription", JSON.stringify(last));
  assert(shown[0].cta === null, "the floating CTA is gone on the same frame the card first appears", JSON.stringify(shown[0]));
  assert(last.inlineH === "" && last.inlineOverflow === "" && last.willChange === "" && last.h > 40,
    "settled, the card is its natural height with no inline height, overflow or layer hint", JSON.stringify(last));
  if (reduced) {
    assert(shown[0].h === last.h && shown[0].inlineH === "", "the card is at its full height on its first frame", JSON.stringify(shown[0]));
  } else {
    // The runtime writes its first height on the frame after the band is drawn, so a sample can land on the one frame
    // before it (the same for every disclosure); the run itself starts at the first frame that is short of the end.
    const start = shown.findIndex((f) => f.h < last.h - 1);
    assert(start >= 0 && start <= 2 && shown[start].inlineOverflow === "hidden", "the card starts shorter than it ends and is clipped while it grows", JSON.stringify(shown.slice(0, 4)));
    const heights = shown.slice(Math.max(0, start)).map((f) => f.h);
    assert(heights.every((h, i) => i === 0 || h >= heights[i - 1] - 0.5), "and only grows", JSON.stringify(heights));
    const done = shown.find((f, i) => i > start && f.h >= last.h - 0.5);
    assert(done && done.t - shown[0].t <= 420, "inside the disclosure's reveal time", JSON.stringify({ first: shown[0].t, done: done?.t }));
  }

  phase(`S2: a render that finds the card there keeps it${tag}`);
  const kept = await page.evaluate(async () => {
    const settled = async (viewId) => {
      const deadline = performance.now() + 5000;
      while (performance.now() < deadline) {
        const view = document.getElementById(viewId);
        const nav = document.querySelector("nav");
        const active = view?.classList.contains("active");
        const idle = nav?.dataset.lens !== "travel" && !document.body.classList.contains("is-pushing")
          && document.getAnimations().every((a) => a.playState !== "running" || !Number.isFinite(a.effect?.getComputedTiming().endTime));
        if (active && idle) break;
        await new Promise(requestAnimationFrame);
      }
    };
    const band = document.querySelector("#todayLive .today-live");
    band.__mark = true; // a property, not an attribute: the card is kept and only its words are rewritten
    document.querySelector('nav button[data-view="stats"]').click();
    await settled("stats");
    document.querySelector('nav button[data-view="log"]').click();
    await settled("log");
    return { ...window.__resume(), marked: document.querySelector("#todayLive .today-live")?.__mark === true };
  });
  assert(kept.band && kept.marked && kept.inlineH === "", "coming back to Today leaves the same card, drawn at rest", JSON.stringify(kept));

  phase(`S2: the card goes when the lifter re-enters the session, and measures in again on the next return${tag}`);
  await enter();
  const inside = await page.evaluate(() => window.__resume());
  assert(!inside.band && inside.h === 0, "inside the session the card is not drawn", JSON.stringify(inside));
  const again = await page.evaluate(async () => {
    const out = [], t0 = performance.now();
    document.querySelector("#leaveWorkout").click();
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    while (performance.now() - t0 < 700) { await frame(); out.push(window.__resume()); }
    return out;
  });
  const first = again.find((f) => f.band), end = again.at(-1);
  assert(first && end.band && (reduced ? first.h === end.h : again.some((f) => f.band && f.h < end.h - 1)), "returning to Today draws it again, measuring in the same way", JSON.stringify({ first, end }));
  assert(errors.length === 0, `no page errors in the live card run${tag}`, errors.join(" | "));
  await context.close();
}

/* ---- O2, the onboarding choice rows: the mark carries the selection (native UI kit §5, owner 2026-10-24) -------
   The owner's 2026-10-24 decision replaces Q-E's ink ring: a choice is a plain row and its trailing mark is the selection, an
   `--accent-deep` ring and centre. The row itself and its identity glyph paint no accent and draw no ring, and a selection does
   not lift or resize the row. */
const ENTRY_READ = `
window.__entrySel = () => {
  const root = getComputedStyle(document.documentElement), probe = document.createElement("i");
  document.body.append(probe);
  const rgb = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
  const trip = (c) => (String(c).match(/\\d+/g) || []).slice(0, 3).join(",");
  const ink = rgb(root.getPropertyValue("--ink").trim());
  const accents = ["--accent", "--accent-deep", "--entry-tint"].map((n) => trip(rgb(root.getPropertyValue(n).trim())));
  probe.remove();
  const paints = (el) => {
    const cs = getComputedStyle(el), out = [];
    for (const p of ["borderTopColor", "borderLeftColor", "backgroundColor", "color", "boxShadow", "outlineColor"]) {
      const style = p.replace("Color", "Style"), width = p.replace("Color", "Width");
      if (p.startsWith("border") && (cs[style] === "none" || cs[width] === "0px")) continue;
      if (p === "outlineColor" && (cs.outlineStyle === "none" || cs.outlineWidth === "0px")) continue;
      const found = (String(cs[p]).match(/rgba?\\([^)]*\\)/g) || []).some((c) => accents.includes(trip(c)));
      if (found) out.push(p);
    }
    return out;
  };
  const cards = [...document.querySelectorAll("#onbBody .radio-card.is-selected")].map((card) => {
    const cs = getComputedStyle(card), mark = card.querySelector(".radio-card__mark"), icon = card.querySelector(".radio-card__icon");
    const dur = cs.transitionDuration.split(",").map((d) => parseFloat(d));
    return {
      role: card.getAttribute("role"), shadow: cs.boxShadow, transform: cs.transform,
      transition: cs.transitionProperty, maxDuration: Math.max(...dur),
      cardPaints: paints(card), markPaints: mark ? paints(mark) : [], iconPaints: icon ? paints(icon) : [],
    };
  });
  return { ink, cards };
};
window.__entryRects = () => [...document.querySelectorAll("#onbBody .radio-card")].map((c) => { const r = c.getBoundingClientRect(); return [Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10]; });
`;

async function entrySelectionInk(browser, { reducedMotion = "no-preference", colorScheme = "light" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = `${reduced ? " under reduced motion" : ""}${colorScheme === "dark" ? " in the dark theme" : ""}`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion, colorScheme });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.addInitScript(ENTRY_READ);
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  const step = (name) => page.waitForFunction((n) => window.__repforgeEntryState?.()?.step === n, name, { timeout: 15000 });
  await page.evaluate(() => window.startOnboarding("settings"));
  await answerRecommend(page, { skipBasics: true, until: "environment", lifting: "6_to_24m" });
  const returnToEnvironment = async () => {
    await step("equipment");
    await page.click("#onbBack");
    await step("environment");
    await page.waitForFunction(() => !document.querySelector("#onbBody .is-push-over, #onbBody .is-push-under"));
  };

  phase(`O2: a chosen row is marked by its accent mark alone and nothing about the row moves${tag}`);
  // "schedule" (days + minutes on one screen) is gone; "environment" is now
  // the nearest single-choice radiogroup step to carry this proof.
  await page.click('[data-entry-pick="environment"][data-entry-val="commercial_gym"]');
  await returnToEnvironment();
  const list = await page.evaluate(() => window.__entrySel());
  assert(list.cards.length === 1, "the chosen row is a selected row", String(list.cards.length));
  assert(list.cards.every((c) => c.shadow === "none"), "the selected row draws no ring", JSON.stringify(list.cards.map((c) => c.shadow)));
  assert(list.cards.every((c) => c.markPaints.includes("boxShadow") && !c.cardPaints.length && !c.iconPaints.length),
    "its mark rings in the accent, and the row and its icon paint none", JSON.stringify(list.cards.map((c) => [c.cardPaints, c.markPaints, c.iconPaints])));
  assert(list.cards.every((c) => c.transform === "none"), "a selected card does not lift", JSON.stringify(list.cards.map((c) => c.transform)));
  const sizes = await page.evaluate(() => window.__entryRects());
  await page.click('[data-entry-pick="environment"][data-entry-val="warehouse_gym"]');
  await returnToEnvironment();
  const resized = await page.evaluate(() => window.__entryRects());
  assert(sizes.length > 0 && sizes.length === resized.length && sizes.every((r, i) => r[0] === resized[i][0] && r[1] === resized[i][1]),
    "choosing a different row leaves every card the same size", JSON.stringify({ sizes, resized }));
  if (reduced) assert(list.cards.every((c) => c.maxDuration === 0), "under reduced motion the card has no transition", JSON.stringify(list.cards.map((c) => c.maxDuration)));
  else assert(list.cards.every((c) => c.maxDuration <= 0.16),
    "the row's own transitions take 160ms or less", JSON.stringify(list.cards.map((c) => [c.transition, c.maxDuration])));
  // Home leaves most equipment groups unticked, so the checkbox run below
  // has rows to choose.
  await page.click('[data-entry-pick="environment"][data-entry-val="limited_home"]');
  await step("equipment");

  phase(`O2: a chosen checkbox is an accent disc with a check, and the row stays plain${tag}`);
  // The equipment groups are B's checkbox cards. Three that start unticked
  // are chosen, so the click is what selects them.
  const offGroups = await page.evaluate(() => [...document.querySelectorAll('[data-entry-pick="equipmentGroup"][aria-checked="false"]')]
    .slice(0, 3).map((el) => el.dataset.entryVal));
  assert(offGroups.length === 3, "at least three equipment groups start unselected to click", JSON.stringify(offGroups));
  for (const group of offGroups) await page.click(`[data-entry-pick="equipmentGroup"][data-entry-val="${group}"]`);
  const boxes = await page.evaluate(() => window.__entrySel());
  const checks = boxes.cards.filter((c) => c.role === "checkbox");
  assert(checks.length >= 3, "the three chosen equipment groups are selected checkbox cards", String(checks.length));
  assert(checks.every((c) => c.markPaints.includes("backgroundColor") && !c.cardPaints.length && !c.iconPaints.length),
    "each chosen checkbox mark is an accent disc, and no row or icon paints the accent", JSON.stringify(checks.map((c) => [c.cardPaints, c.markPaints, c.iconPaints])));
  assert(boxes.cards.every((c) => c.shadow === "none"),
    "and no selected row on the step draws a ring", JSON.stringify(boxes.cards.map((c) => c.shadow)));
  assert(errors.length === 0, `no page errors in the choice card run${tag}`, errors.join(" | "));
  await context.close();
}

/**
 * N4 drill-downs and N5 Today to Focus are one interruptible push on `navPush`
 * (`RepForgeMotion.animatePush`), Back is the same push the other way, and the
 * pages a push can leave take an interactive edge swipe back in standalone. Every
 * run is sampled frame by frame on the production app; nothing here reads a
 * constant.
 */
const PUSH_PROBE = `
window.__standalone = false;
{
  const real = window.matchMedia.bind(window);
  window.matchMedia = (query) => /display-mode:\\s*standalone/.test(query)
    ? { matches: window.__standalone, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
    : real(query);
}
window.__push = {
  x(sel) { const el = document.querySelector(sel); return el ? Math.round(new DOMMatrixReadOnly(getComputedStyle(el).transform).m41 * 10) / 10 : null; },
  frame() {
    return {
      views: [...document.querySelectorAll(".view")].filter((v) => v.classList.contains("active")).map((v) => v.id),
      under: [...document.querySelectorAll(".is-push-under")].map((e) => e.id || e.tagName),
      over: [...document.querySelectorAll(".is-push-over")].map((e) => e.id || e.tagName),
      underShown: [...document.querySelectorAll(".is-push-under")].every((e) => getComputedStyle(e).display !== "none"),
      overShown: [...document.querySelectorAll(".is-push-over")].every((e) => getComputedStyle(e).display !== "none"),
      pushing: document.body.classList.contains("is-pushing"),
    };
  },
  /** Hold the real push's completion so sparse observations cannot miss its mounted layers. */
  async held(sel, act) {
    const motion = window.RepForgeMotion;
    const original = motion.animatePush;
    let release, finished;
    const gate = new Promise((resolve) => { release = resolve; });
    motion.animatePush = (...args) => {
      finished = original(...args);
      const held = finished.then(async (arrived) => { await gate; return arrived; });
      held.cancel = finished.cancel;
      return held;
    };
    const samples = [];
    const t0 = performance.now();
    const sample = () => samples.push({ t: performance.now() - t0, x: this.x(sel), ...this.frame() });
    try {
      act();
      sample();
      if (!finished) throw new Error("the preview did not call the production push");
      if (!await finished) throw new Error("the preview push did not arrive");
      sample();
      // The app cannot unmount either layer until this held continuation is released.
      const cleaned = new Promise((resolve) => {
        const watch = new MutationObserver(() => {
          if (!document.body.classList.contains("is-pushing")) { watch.disconnect(); resolve(); }
        });
        watch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      });
      release();
      await cleaned;
      sample();
      return samples;
    } finally {
      release();
      motion.animatePush = original;
    }
  },
  /** Run \`act\`, then sample \`sel\`'s x and the mounted layers on every frame for \`ms\`. */
  run(sel, act, ms = 700) {
    return new Promise((resolve) => {
      const samples = [];
      // Whether any push layer was ever written, even for less than a frame.
      let ever = false;
      const el = document.querySelector(sel);
      // The offset the push writes as it mounts its layers is where the ride starts, in either direction. This runs
      // before the next frame; a frame sample can land well into the ride when the route change or the runner is busy.
      const watch = new MutationObserver((records) => {
        for (const r of records) if (r.target.classList?.contains("is-push-over") || r.target.classList?.contains("is-push-under")) ever = true;
        if (samples.origin == null && el?.classList.contains("is-push-over"))
          samples.origin = Math.round(new DOMMatrixReadOnly(el.style.transform).m41 * 10) / 10;
      });
      watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
      const t0 = performance.now();
      const step = () => {
        const t = performance.now() - t0;
        samples.push({ t: Math.round(t * 10) / 10, x: this.x(sel), ...this.frame(), ever, origin: samples.origin ?? null });
        if (t < ms) requestAnimationFrame(step); else { watch.disconnect(); resolve(samples); }
      };
      act();
      requestAnimationFrame(step);
    });
  },
};
`;

/** A past session so History has a row to open (ids match the seed program's). */
function seedLogRows() {
  const rows = [];
  const program = seedProgram(), meta = seedProgramMeta();
  for (const [date, day] of [["2026-09-20", "Day 1"], ["2026-09-27", "Day 1"]]) {
    for (const id of ["seed-ex-1", "seed-ex-2"]) {
      for (const set of [1, 2]) {
        rows.push(metricLogRow(meta, program.find((row) => row.id === id), {
          session: `${date}_${day}_seed`, date, day, set, load: 80 + set * 5, reps: 6, rir: 2 }));
      }
    }
  }
  return rows;
}

/** What a recorded push run says about the page that moved. */
function pushRun(samples) {
  const layered = samples.filter((s) => s.over.length);
  const xs = layered.map((s) => s.x);
  const first = samples.findIndex((s) => s.over.length);
  const arrived = first < 0 ? null : samples.slice(first).find((s) => !s.over.length);
  return {
    layered, xs, frames: layered.length,
    never: first < 0 && !samples.at(-1).ever,
    start: xs[0], min: Math.min(...xs), max: Math.max(...xs),
    // The first offset the push wrote (see __push.run), whatever frame the first sample landed on.
    origin: samples.find((s) => s.origin != null)?.origin ?? null,
    // The page is parked at its resting offset on the frame the layers come off.
    ms: arrived ? Math.round(arrived.t - samples[first].t) : null,
    mounted: layered.every((s) => s.overShown && s.underShown),
    single: samples.every((s) => s.views.length === 1),
    leftover: samples.at(-1).over.length + samples.at(-1).under.length + (samples.at(-1).pushing ? 1 : 0),
  };
}
/**
 * Runs `record` with the page's clock stopped and moved on one 16 ms frame at a time. The push and its recorder then
 * see every frame of the ride. In real time a busy runner drops frames, so the first and the last sample can land mid-ride.
 */
async function frameByFrame(page, record) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
  let done = false;
  const run = page.evaluate(record).finally(() => { done = true; });
  try {
    while (!done) await page.clock.runFor(16);
    return await run;
  } finally {
    await page.clock.resume();
  }
}
const monotone = (xs, dir) => xs.every((x, i) => i === 0 || (dir === "in" ? x <= xs[i - 1] + 0.6 : x >= xs[i - 1] - 0.6));

async function pageMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.addInitScript(PUSH_PROBE);
  await page.clock.install();
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.evaluate((rows) => {
    const state = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
    state.log = rows;
    localStorage.setItem("repforge_v1", JSON.stringify(state));
  }, seedLogRows());
  await installSeedProgram(page, { waitFor: settle });
  await page.waitForSelector("#todayExList [data-exopen], #startWorkout", { timeout: 10000 });
  await motionDone(page);

  phase(`N4: a Today row pushes the exercise page in from the right${tag}`);
  const opened = pushRun(await frameByFrame(page, () => window.__push.run("#exercise", () => document.querySelector("#todayExList [data-exopen]").click())));
  const afterOpen = await page.evaluate(() => ({
    views: [...document.querySelectorAll(".view.active")].map((v) => v.id), transform: document.querySelector("#exercise").style.transform,
    hint: document.querySelector("#exercise").style.willChange, focus: document.activeElement?.className || "", scroll: Math.round(scrollY),
    pushing: document.body.classList.contains("is-pushing") }));
  assert(afterOpen.views.join() === "exercise" && afterOpen.scroll === 0, "the route has changed and the scroll is reset on the first frame", JSON.stringify(afterOpen));
  assert(/exdet__name|exview-head__title/.test(afterOpen.focus), "focus lands on the new page's heading", afterOpen.focus);
  assert(!afterOpen.transform && !afterOpen.hint && !afterOpen.pushing && opened.leftover === 0,
    "and the page is handed back clean: no transform, layer hint, push layers or class", JSON.stringify({ afterOpen, left: opened.leftover }));
  if (reduced) {
    assert(opened.never, "reduced motion changes the route and mounts no push layers at all", JSON.stringify(opened.frames));
  } else {
    assert(opened.frames >= 5 && opened.origin >= 300 && opened.origin <= 390.5,
      "the page starts at the right edge", JSON.stringify({ frames: opened.frames, origin: opened.origin, start: opened.start }));
    assert(monotone(opened.xs, "in") && opened.min >= -0.6 && opened.xs.at(-1) <= 1,
      "it moves left only, lands on 0 and never overshoots", JSON.stringify(opened.xs));
    assert(opened.mounted && opened.single && opened.layered.every((s) => s.under.includes("log") && s.over.includes("exercise")),
      "both pages are mounted for the whole run (Today under, the exercise page over) and exactly one view is active", JSON.stringify(opened.layered[0]));
    console.log(`  · measured push settle (navPush, 390px, click to layers off): ${opened.ms} ms; offsets ${opened.xs.slice(0, 8).map(Math.round).join(" ")} …`);
    assert(opened.ms >= 150 && opened.ms <= 520, "and it comes to rest inside the time a push may take", String(opened.ms));
  }

  phase(`N4: Back is the same push run the other way${tag}`);
  const closed = pushRun(await frameByFrame(page, () => window.__push.run("#exercise", () => document.querySelector("#exBack").click())));
  const afterClose = await page.evaluate(() => ({
    views: [...document.querySelectorAll(".view.active")].map((v) => v.id), focus: document.activeElement?.dataset?.exopen || document.activeElement?.id || "",
    transform: document.querySelector("#exercise").style.transform, hidden: !document.querySelector("#exercise").classList.contains("active") }));
  assert(afterClose.views.join() === "log" && afterClose.hidden && !afterClose.transform, "the route is Today again and the page is put away clean", JSON.stringify(afterClose));
  assert(afterClose.focus === "seed-ex-1" || /^seed-ex-/.test(afterClose.focus), "focus is back on the row that opened it", afterClose.focus);
  if (reduced) assert(closed.never, "reduced motion puts it away with no push layers");
  else {
    assert(closed.frames >= 5 && closed.origin !== null && closed.origin <= 40 && monotone(closed.xs, "out") && closed.max <= 390.5,
      "the page carries off to the right and never past the edge", JSON.stringify({ origin: closed.origin, xs: closed.xs }));
    assert(closed.leftover === 0 && closed.single && closed.mounted, "with Today live beneath it and no layers left behind", JSON.stringify({ left: closed.leftover, single: closed.single }));
  }

  if (!reduced) {
    phase("N4: a push is interruptible: Back mid-flight reverses from where the page is");
    const flip = await frameByFrame(page, () => window.__push.run("#exercise", () => {
      document.querySelector("#todayExList [data-exopen]").click();
      setTimeout(() => document.querySelector("#exBack").click(), 90);
    }, 900));
    const turn = flip.findIndex((s) => s.views.join() === "log");
    const before = flip[turn - 1], at = flip[turn];
    assert(turn > 2 && before.x > 20 && before.x < 360, "Back landed while the page was part-way in", JSON.stringify({ turn, before: before?.x }));
    assert(Math.abs(at.x - before.x) < 90, "and the page carries on from its live offset, not from a jump to either end", JSON.stringify({ before: before.x, at: at.x }));
    const end = flip.at(-1);
    assert(end.over.length === 0 && end.under.length === 0 && flip.every((s) => s.x == null || s.x >= -0.6), "it ends away with no layers and no overshoot", JSON.stringify(end));
  }

  phase(`N4: Program pushes the library, and the library its exercise preview${tag}`);
  await page.click('nav button[data-view="program"]');
  await page.waitForSelector("#program.view.active", { timeout: 5000 });
  await motionDone(page);
  const lib = pushRun(await frameByFrame(page, () => window.__push.run("#library", () => window.__repforgeOpenLibrary({}))));
  const libState = await page.evaluate(() => ({ views: [...document.querySelectorAll(".view.active")].map((v) => v.id), focus: document.activeElement?.id }));
  assert(libState.views.join() === "library" && libState.focus === "libSearch", "the library is the active view with its search focused", JSON.stringify(libState));
  if (reduced) assert(lib.never, "no push layers under reduced motion");
  else assert(lib.frames >= 5 && lib.mounted && lib.leftover === 0 && lib.layered.every((s) => s.under.includes("program")),
    "it pushes in over the Program tab, both mounted", JSON.stringify({ frames: lib.frames, mounted: lib.mounted, leftover: lib.leftover, under: lib.layered.map((s) => s.under), ms: lib.ms }));
  await page.waitForSelector("#libList [data-lib-preview]", { timeout: 5000 });
  const preview = pushRun(await page.evaluate((reduced) => window.__push[reduced ? "run" : "held"](
    "#exercisePreview", () => document.querySelector("#libList [data-lib-preview]").click()), reduced));
  if (reduced) assert(preview.never, "no push layers for the preview under reduced motion");
  else {
    assert(preview.frames === 2 && preview.mounted && preview.single && preview.layered.every((s) =>
      s.over.join() === "exercisePreview" && s.under.join() === "library") && preview.leftover === 0,
    "the preview pushes in over the library", JSON.stringify({ samples: preview.frames, mounted: preview.mounted,
      leftover: preview.leftover, under: preview.layered.map((s) => s.under) }));
    assert(preview.start >= 300 && preview.start <= 390.5 && preview.xs.at(-1) === 0,
      "the preview travels from the right edge to rest before its held completion releases the layers",
      JSON.stringify({ xs: preview.xs }));
  }
  const previewBack = pushRun(await frameByFrame(page, () => window.__push.run("#exercisePreview", () => document.querySelector("#previewBack").click())));
  const toLibrary = await page.evaluate(() => [...document.querySelectorAll(".view.active")].map((v) => v.id).join());
  assert(toLibrary === "library", "Back from the preview returns to the library", toLibrary);
  if (!reduced) assert(previewBack.frames >= 5 && previewBack.leftover === 0, "as the reverse push", JSON.stringify({ frames: previewBack.frames }));
  const libOut = pushRun(await frameByFrame(page, () => window.__push.run("#library", () => document.querySelector("#libBack").click())));
  assert(await page.evaluate(() => document.querySelector("#program").classList.contains("active")), "and Back from the library returns to Program");
  if (!reduced) assert(libOut.frames >= 5 && libOut.leftover === 0, "as the reverse push", JSON.stringify({ frames: libOut.frames }));

  phase(`N4: a History session pushes in over the list, and Back carries it out${tag}`);
  await page.click('nav button[data-view="history"]');
  await page.waitForSelector("#sessions [data-edit]", { timeout: 5000 });
  await motionDone(page);
  const read = pushRun(await frameByFrame(page, () => window.__push.run("#history", () => document.querySelector("#sessions [data-edit]").click())));
  const readState = await page.evaluate(() => ({ page: document.querySelector("#history").classList.contains("is-session-page"),
    ghosts: document.querySelectorAll("#history").length, focus: document.activeElement?.hasAttribute("data-history-selection-heading") || document.activeElement?.className || "" }));
  assert(readState.page && readState.ghosts === 1, "the session page is open and the still copy of the list is gone", JSON.stringify(readState));
  if (reduced) assert(read.never, "no push layers under reduced motion");
  else {
    assert(read.frames >= 5 && read.origin >= 300 && monotone(read.xs, "in") && read.xs.at(-1) <= 1 && read.leftover === 0,
      "the session page rides in from the right and lands on 0", JSON.stringify({ origin: read.origin, xs: read.xs }));
    assert(read.mounted && read.layered.every((s) => s.under.length === 1), "with the list, still, mounted beneath it", JSON.stringify(read.layered[0]));
  }
  const back = pushRun(await frameByFrame(page, () => window.__push.run("#history", () => document.querySelector("[data-history-back]").click(), 900)));
  const listState = await page.evaluate(() => ({ page: document.querySelector("#history").classList.contains("is-session-page"), ghosts: document.querySelectorAll("#history").length }));
  assert(!listState.page && listState.ghosts === 1, "Back returns to the list and leaves no copy behind", JSON.stringify(listState));
  if (!reduced) assert(back.frames >= 5 && back.leftover === 0 && back.layered.every((s) => s.over.length === 1), "as the reverse push", JSON.stringify({ frames: back.frames, left: back.leftover }));

  phase(`N5: Today pushes Focus in like a drill-down, and Back keeps the draft${tag}`);
  await page.click('nav button[data-view="log"]');
  await page.waitForSelector("#startWorkout", { state: "visible", timeout: 5000 });
  await motionDone(page);
  const enter = pushRun(await frameByFrame(page, () => window.__push.run("#workoutShell", () => document.querySelector("#startWorkout").click(), 2000)));
  const inFocus = await page.evaluate(() => ({ focus: document.activeElement?.id, draft: !!window.__repforgeWorkoutDraft.current(),
    dash: document.querySelector("#todayDash").classList.contains("hidden"), transform: document.querySelector("#workoutShell").style.transform,
    left: document.querySelectorAll(".is-push-over,.is-push-under").length }));
  assert(inFocus.focus === "woDayTitle" && inFocus.draft && inFocus.dash && !inFocus.transform && inFocus.left === 0,
    "Focus is open on its day title with a draft, and nothing is left transformed or layered", JSON.stringify(inFocus));
  if (reduced) assert(enter.never, "reduced motion opens Focus with no push layers");
  else {
    assert(enter.frames >= 5 && enter.origin >= 300 && monotone(enter.xs, "in") && enter.xs.at(-1) <= 1 && enter.min >= -0.6,
      "Focus rides in from the right and lands without overshoot", JSON.stringify({ origin: enter.origin, xs: enter.xs }));
    assert(enter.mounted && enter.single && enter.layered.every((s) => s.under.includes("todayDash") && s.over.includes("workoutShell")),
      "with Today mounted beneath it for the whole run", JSON.stringify(enter.layered[0]));
    console.log(`  · measured Focus push settle: ${enter.ms} ms`);
  }
  const exitFocus = pushRun(await frameByFrame(page, () => window.__push.run("#workoutShell", () => document.querySelector("#leaveWorkout").click(), 2000)));
  const outFocus = await page.evaluate(() => ({ focus: document.activeElement?.id, draft: !!window.__repforgeWorkoutDraft.current(),
    dash: !document.querySelector("#todayDash").classList.contains("hidden"), left: document.querySelectorAll(".is-push-over,.is-push-under").length }));
  assert(outFocus.draft && outFocus.dash && outFocus.left === 0, "Back from Focus keeps the draft (G-43) and shows Today", JSON.stringify(outFocus));
  assert(outFocus.focus === "startWorkout" || outFocus.focus === "reviewTodaySession", "focus returns to Today's leading control", outFocus.focus);
  if (!reduced) assert(exitFocus.frames >= 5 && exitFocus.origin !== null && exitFocus.origin <= 40 && monotone(exitFocus.xs, "out") && exitFocus.leftover === 0,
    "Focus carries off to the right as the reverse push", JSON.stringify({ origin: exitFocus.origin, xs: exitFocus.xs }));

  assert(errors.length === 0, `no page errors in the push run${tag}`, errors.join(" | "));
  await context.close();
}

/** Synthetic touch pointer events at the page's left edge, the way sheet-swipe-dismiss drives the owner. */
const EDGE_PROBE = `
window.__edge2 = {
  fire(sel, type, x, y = 400, id = 11) {
    document.querySelector(sel).dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y }));
  },
  /** The element a finger at (x, y) really lands on: pointerdown goes to it, not to the page the test names. */
  lastHit: "",
  fireAtPoint(type, x, y = 400, id = 11) {
    const hit = document.elementFromPoint(x, y);
    this.lastHit = hit ? (hit.id ? "#" + hit.id : hit.tagName.toLowerCase()) : "none";
    hit?.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y }));
  },
  async drag(sel, xs, { start = 4, end = "pointerup", hold = 0, real = false } = {}) {
    if (real) this.fireAtPoint("pointerdown", start);
    else this.fire(sel, "pointerdown", start);
    const seen = [];
    for (const x of xs) {
      this.fire(sel, "pointermove", x);
      await new Promise(requestAnimationFrame);
      const el = document.querySelector(sel);
      seen.push({ x: window.__push.x(sel), swiping: el.classList.contains("is-edge-swiping"), inline: el.style.transform,
        under: [...document.querySelectorAll(".is-push-under")].map((e) => e.id), underShown: [...document.querySelectorAll(".is-push-under")].every((e) => getComputedStyle(e).display !== "none"),
        underInert: [...document.querySelectorAll(".is-push-under")].every((e) => e.inert) });
    }
    if (hold) {
      const t0 = performance.now();
      while (performance.now() - t0 <= hold) await new Promise(requestAnimationFrame);
    }
    if (end) this.fire(sel, end, xs[xs.length - 1]);
    return seen;
  },
};
`;

async function edgeBack(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.addInitScript(PUSH_PROBE + EDGE_PROBE);
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.evaluate((rows) => {
    const state = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
    state.log = rows;
    localStorage.setItem("repforge_v1", JSON.stringify(state));
  }, seedLogRows());
  await installSeedProgram(page, { waitFor: settle });
  await page.waitForSelector("#todayExList [data-exopen]", { timeout: 10000 });
  const openExercise = async () => {
    await page.evaluate(() => document.querySelector("#todayExList [data-exopen]").click());
    await page.waitForFunction(() => document.querySelector("#exercise").classList.contains("active") && !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  };
  const state = () => page.evaluate(() => ({ views: [...document.querySelectorAll(".view.active")].map((v) => v.id),
    inline: document.querySelector("#exercise").style.transform, swiping: !!document.querySelector(".is-edge-swiping"),
    layers: document.querySelectorAll(".is-push-over,.is-push-under").length, hint: document.querySelector("#exercise").style.willChange }));

  const openerKey = await page.evaluate(() => document.querySelector("#todayExList [data-exopen]").dataset.exopen);
  phase(`edge swipe: a pushed page opts in and takes the horizontal drag${tag}`);
  await openExercise();
  const touchAction = await page.evaluate(() => getComputedStyle(document.querySelector("#exercise")).touchAction);
  assert(touchAction === "pan-y pinch-zoom", "the pushed page keeps vertical scroll and pinch", touchAction);

  phase(`edge swipe: in a browser tab the left edge is left to the browser${tag}`);
  const tab = await page.evaluate(() => window.__edge2.drag("#exercise", [30, 90, 160, 240]));
  await frames(page, 2);
  await motionDone(page);
  assert(tab.every((s) => !s.inline && !s.swiping) && (await state()).views.join() === "exercise", "nothing follows the thumb and the page stays", JSON.stringify(tab));

  await page.evaluate(() => { window.__standalone = true; });
  phase(`edge swipe: standalone, the page follows the thumb with Today mounted beneath it${tag}`);
  const pull = await page.evaluate(() => window.__edge2.drag("#exercise", [6, 20, 60, 120], { hold: 120, end: null }));
  assert(pull[0].x === 0 && !pull[0].swiping, "a movement under the lock does not start it", JSON.stringify(pull[0]));
  assert(pull[2].x > 0 && pull[3].x - pull[2].x === 60 && pull.slice(1).every((s) => s.swiping), "once past the lock it moves exactly as far as the thumb", JSON.stringify(pull.map((s) => s.x)));
  assert(pull.slice(1).every((s) => s.under.includes("log") && s.underShown && s.underInert),
    "and the page it will return to is mounted, shown and inert beneath it", JSON.stringify(pull.slice(1).map((s) => [s.under, s.underShown, s.underInert])));
  await page.evaluate(() => window.__edge2.fire("#exercise", "pointerup", 120));
  await page.waitForFunction(() => {
    const el = document.querySelector("#exercise");
    return !el.style.transform && !el.style.willChange && !document.querySelector(".is-edge-swiping,.is-push-over,.is-push-under");
  }, undefined, { timeout: 5000 });
  const homed = await state();
  assert(homed.views.join() === "exercise" && !homed.inline && !homed.swiping && homed.layers === 0 && !homed.hint,
    "a short, slow pull settles home and leaves no layer, transform or hint", JSON.stringify(homed));

  phase(`edge swipe: a long pull runs the visible Back control's path once, with no second push${tag}`);
  const samples = await page.evaluate(() => window.__push.run("#exercise", () => { window.__edge2.drag("#exercise", [40, 120, 220, 310]); }, 1100));
  const done = await state();
  assert(done.views.join() === "log" && !done.inline && done.layers === 0 && !done.swiping, "Today is back, with nothing transformed or layered", JSON.stringify(done));
  const afterCommit = samples.slice(samples.findIndex((s) => s.views.join() === "log"));
  assert(afterCommit.length > 0 && afterCommit.every((s) => !s.over.length && !s.under.length),
    "the route did not push the page out a second time", JSON.stringify(afterCommit.slice(0, 3)));
  // R7 J-22: the commit hands focus to the row that opened the page, exactly as the tap on Back does.
  const focus = await page.evaluate(() => document.activeElement?.dataset?.exopen || document.activeElement?.id || document.activeElement?.tagName || "");
  assert(focus === openerKey, "and focus is where the Back control would have put it: the row that opened the page", `${focus} vs ${openerKey}`);

  phase(`edge swipe: History's session page is a pushed page too${tag}`);
  await page.click('nav button[data-view="history"]');
  await page.waitForSelector("#sessions [data-edit]", { timeout: 5000 });
  await page.evaluate(() => document.querySelector("#sessions [data-edit]").click());
  await page.waitForFunction(() => document.querySelector("#history").classList.contains("is-session-page") && !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  await frames(page, 2);
  await motionDone(page);
  await page.evaluate(() => window.__edge2.drag("#history", [40, 120, 220, 310]));
  await page.waitForFunction(() => !document.querySelector("#history").classList.contains("is-session-page")
    && !document.querySelector("#history").style.transform
    && !document.querySelector(".is-edge-swiping,.is-push-over,.is-push-under")
    && !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  const listBack = await page.evaluate(() => ({ session: document.querySelector("#history").classList.contains("is-session-page"),
    inline: document.querySelector("#history").style.transform, swiping: !!document.querySelector(".is-edge-swiping") }));
  assert(!listBack.session && !listBack.inline && !listBack.swiping, "a long pull returns to the History list", JSON.stringify(listBack));

  phase(`edge swipe: a swipe that starts at x=4 commits on all four pushed pages${tag}`);
  // The pointer lands where a finger would: on whatever is at x=4, which on three of these pages is the
  // inset <main>, not the page. Each page must still take it and run its own Back control (R7 J-11).
  const swipeFromEdge = async (label, expectBack) => {
    // The app registers the shown page for the gesture on the next animation frame after the route changes
    // (syncEdgeSwipe is rAF-scheduled). Under reduced motion there is no is-pushing phase to wait out, so wait
    // two frames: the registration frame has then run, and the swipe cannot reach the page before it is armed.
    await frames(page, 2);
    const seen = await page.evaluate(() => window.__edge2.drag("#" + document.querySelector(".view.active").id, [40, 120, 220, 310], { real: true }));
    const hit = await page.evaluate(() => window.__edge2.lastHit);
    await page.waitForFunction(() => {
      const active = document.querySelector(".view.active");
      return !document.querySelector(".is-edge-swiping,.is-push-over,.is-push-under")
        && !document.body.classList.contains("is-pushing")
        && (!active || !active.style.transform);
    }, undefined, { timeout: 5000 });
    await frames(page, 2);
    const after = await page.evaluate(() => ({ views: [...document.querySelectorAll(".view.active")].map((v) => v.id),
      session: document.querySelector("#history").classList.contains("is-session-page"), swiping: !!document.querySelector(".is-edge-swiping"),
      layers: document.querySelectorAll(".is-push-over,.is-push-under").length }));
    assert(seen.some((s) => s.swiping), `${label}: the swipe from x=4 (landing on ${hit}) takes the page`, JSON.stringify({ hit, seen: seen.map((s) => s.x) }));
    assert(expectBack(after) && !after.swiping && after.layers === 0, `${label}: it commits and runs the Back control's path`, JSON.stringify(after));
  };
  await page.click('nav button[data-view="log"]');
  await openExercise();
  await swipeFromEdge("exercise page", (a) => a.views.join() === "log");
  await page.click('nav button[data-view="program"]');
  await page.waitForSelector("#program.view.active", { timeout: 5000 });
  await motionDone(page);
  await page.evaluate(() => window.__repforgeOpenLibrary({}));
  await page.waitForFunction(() => document.querySelector("#library").classList.contains("active") && !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  await page.waitForSelector("#libList [data-lib-preview]", { timeout: 5000 });
  await page.evaluate(() => document.querySelector("#libList [data-lib-preview]").click());
  await page.waitForFunction(() => document.querySelector("#exercisePreview").classList.contains("active") && !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  await frames(page, 2);
  await motionDone(page);
  await swipeFromEdge("exercise preview", (a) => a.views.join() === "library");
  await motionDone(page);
  await swipeFromEdge("library", (a) => a.views.join() === "program");
  await page.click('nav button[data-view="history"]');
  await page.waitForSelector("#sessions [data-edit]", { timeout: 5000 });
  await page.evaluate(() => document.querySelector("#sessions [data-edit]").click());
  await page.waitForFunction(() => document.querySelector("#history").classList.contains("is-session-page") && !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  await frames(page, 2);
  await motionDone(page);
  await swipeFromEdge("History session page", (a) => !a.session && a.views.join() === "history");

  phase(`edge swipe: never in Focus${tag}`);
  await page.click('nav button[data-view="log"]');
  await page.waitForSelector("#startWorkout", { state: "visible", timeout: 5000 });
  await page.evaluate(() => document.querySelector("#startWorkout").click());
  await page.waitForFunction(() => !document.querySelector("#workoutShell").classList.contains("hidden") && !document.body.classList.contains("is-pushing"), undefined, { timeout: 8000 });
  await frames(page, 2);
  await motionDone(page);
  const inFocus = await page.evaluate(() => window.__edge2.drag("#workoutShell", [30, 90, 160, 240]));
  await frames(page, 2);
  await motionDone(page);
  assert(inFocus.every((s) => !s.swiping && !s.inline) && !(await page.evaluate(() => !!document.querySelector(".is-edge-swiping"))),
    "Focus keeps its horizontal axis for the deck: no edge pull starts", JSON.stringify(inFocus));
  assert(await page.evaluate(() => !document.querySelector("#workoutShell").classList.contains("hidden")), "and Focus is still open");

  assert(errors.length === 0, `no page errors in the edge-swipe run${tag}`, errors.join(" | "));
  await context.close();
}

/**
 * Dock motion (Plan 064 R6, owner pick N1): the selected tab's lens is one element that travels between the four
 * tabs. At rest it sits exactly on the active button and the button paints no lens of its own. A change while the
 * dock is hidden, a resize and a text-size change re-snap it with no travel.
 */
const DOCK_PROBE = `
window.__dock = {
  rect(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; },
  read() {
    const nav = document.querySelector("nav"), lens = nav.querySelector(".dock-lens"), act = nav.querySelector("button.active");
    return { lens: this.rect(lens), active: this.rect(act), view: act?.dataset.view || null, count: document.querySelectorAll(".dock-lens").length,
      transform: lens?.style.transform || "", hint: lens?.style.willChange || "", shown: nav.getClientRects().length > 0,
      mode: nav.dataset.lens || "", buttonRing: act ? getComputedStyle(act).borderTopColor : "", lensRing: lens ? getComputedStyle(lens, "::after").display : "" };
  },
  // A sample is taken just after a frame is rendered (rAF, then a task), which is where the page's observers have
  // run and the frame has been painted: it is what a person sees, not a half-built frame.
  frames(ms, after) {
    return new Promise((resolve) => {
      const out = [], t0 = performance.now();
      const frame = () => requestAnimationFrame(() => setTimeout(() => {
        out.push({ t: performance.now() - t0, ...this.read() });
        if (performance.now() - t0 < ms) frame(); else resolve(out);
      }, 0));
      if (after) after();
      frame();
    });
  },
  // The app marks the dock data-lens="on" when the travel's completion callback runs, which can land a frame or
  // two after the spring has visibly arrived (#377).
  settled() { const s = this.read(); return s.mode === "on" && s.transform === ""; },
  // Frames for at least ms and on until the lens has settled. A lens that never settles stops sampling at the
  // bound and fails the end-state checks rather than hanging the page.
  travel(ms, after, bound = 3000) {
    return new Promise((resolve) => {
      const out = [], t0 = performance.now();
      const frame = () => requestAnimationFrame(() => setTimeout(() => {
        const t = performance.now() - t0;
        out.push({ t, ...this.read() });
        if ((t < ms || !this.settled()) && t < bound) frame(); else resolve(out);
      }, 0));
      if (after) after();
      frame();
    });
  },
  click(view) { document.querySelector('nav button[data-view="' + view + '"]').click(); },
};
`;
/** The lens sits on the active button, to a subpixel. */
const onButton = (s, tol = 0.5) => !!s.lens && !!s.active && ["left", "top", "width", "height"].every((k) => Math.abs(s.lens[k] - s.active[k]) < tol);

async function dockMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.addInitScript(DOCK_PROBE);
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.evaluate((rows) => {
    const state = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
    state.log = rows;
    localStorage.setItem("repforge_v1", JSON.stringify(state));
  }, seedLogRows());
  await installSeedProgram(page, { waitFor: settle });
  await page.waitForSelector("#todayExList [data-exopen], #startWorkout", { timeout: 10000 });
  await page.waitForFunction(() => window.__dock.settled(), undefined, { timeout: 5000 });
  await motionDone(page);
  // REPFORGE_MOTION_CPU_THROTTLE=<rate> runs the dock section on a slowed CPU, as a slow phone would (#404).
  const throttle = Number(process.env.REPFORGE_MOTION_CPU_THROTTLE || 1);
  if (throttle > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: throttle });
  const views = ["log", "stats", "history", "program"];
  const rectOf = (view) => page.evaluate((v) => window.__dock.rect(document.querySelector('nav button[data-view="' + v + '"]')), view);

  phase(`N1: at rest there is one lens, on the active tab, and the button paints no pill of its own${tag}`);
  const rest = await page.evaluate(() => {
    const nav = document.querySelector("nav"), button = nav.querySelector("button.active"), cs = getComputedStyle(button), lens = nav.querySelector(".dock-lens");
    const token = document.createElement("div");
    token.style.cssText = "background:var(--dock-pill);box-shadow:var(--elevation-nav-indicator-shadow);display:none";
    document.body.append(token);
    const ls = getComputedStyle(lens), want = getComputedStyle(token);
    const paint = { background: ls.backgroundColor === want.backgroundColor, shadow: ls.boxShadow === want.boxShadow, radius: parseFloat(ls.borderTopLeftRadius) >= 20 };
    token.remove();
    const inactive = [...nav.querySelectorAll("button:not(.active)")].map((b) => getComputedStyle(b).backgroundColor);
    return { ...window.__dock.read(), parent: lens.parentElement === nav, hidden: lens.getAttribute("aria-hidden"), mounted: nav.dataset.lens, tabbable: lens.tabIndex,
      button: { bg: cs.backgroundColor, shadow: cs.boxShadow, border: cs.borderTopColor }, paint, inactive, ring: getComputedStyle(lens, "::after").display };
  });
  assert(rest.count === 1 && rest.parent && rest.hidden === "true" && rest.mounted === "on", "one aria-hidden lens lives inside the dock", JSON.stringify({ n: rest.count, aria: rest.hidden, mounted: rest.mounted }));
  assert(onButton(rest), "and at rest it is exactly the active button's box", JSON.stringify({ lens: rest.lens, active: rest.active }));
  assert(rest.button.bg === "rgba(0, 0, 0, 0)" && rest.button.shadow === "none",
    "the active button paints no pill or shadow of its own while the lens is mounted", JSON.stringify(rest.button));
  // State cues (contract, 2026-10-23): the lens fill and the orange icon and label carry the selection, with no ring.
  assert(rest.button.border === "rgba(0, 0, 0, 0)" && rest.ring === "none" && rest.mode === "on",
    "at rest neither the tab nor the lens draws a ring: the filled lens is the selection", JSON.stringify({ border: rest.button.border, lensRing: rest.ring, mode: rest.mode }));
  assert(rest.paint.background && rest.paint.shadow && rest.paint.radius,
    "the lens carries the dock's lens paint: the pill, its shadow and the pill radius", JSON.stringify(rest.paint));
  assert(rest.inactive.every((c) => c === "rgba(0, 0, 0, 0)") && rest.transform === "" && rest.hint === "", "the other tabs stay bare, and the lens carries no transform or layer hint at rest", JSON.stringify(rest.inactive));
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  const dark = await page.evaluate(() => {
    const lens = document.querySelector(".dock-lens"), token = document.createElement("div");
    token.style.cssText = "background:var(--dock-pill);display:none";
    document.body.append(token);
    const same = getComputedStyle(lens).backgroundColor === getComputedStyle(token).backgroundColor;
    token.remove();
    return { same, bg: getComputedStyle(lens).backgroundColor };
  });
  await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  assert(dark.same, "in dark the lens takes the dark dock-pill token (a token swap, nothing else)", dark.bg);

  phase(`N1: choosing a tab travels the lens from the old tab to the new one${tag}`);
  const before = { log: await rectOf("log"), history: await rectOf("history") };
  const go = await page.evaluate(() => window.__dock.travel(520, () => window.__dock.click("history")));
  assert(go[0].view === "history", "the tab is selected on the first frame; nothing waits on the travel", go[0].view);
  assert(go.every((f) => f.count === 1), "there is one lens on every frame", JSON.stringify([...new Set(go.map((f) => f.count))]));
  const last = go.at(-1);
  assert(onButton(last) && last.transform === "" && last.hint === "", "it ends exactly on the new tab with no transform left behind", JSON.stringify({ lens: last.lens, active: last.active, t: last.transform }));
  assert(last.mode === "on" && last.buttonRing === "rgba(0, 0, 0, 0)" && last.lensRing === "none", "and it settles there with no ring on the tab or the lens", JSON.stringify({ mode: last.mode, ring: last.buttonRing, lens: last.lensRing }));
  if (reduced) {
    assert(go.every((f) => onButton(f) && f.transform === "" && f.mode === "on" && f.buttonRing === "rgba(0, 0, 0, 0)"), "under reduced motion it is on the new tab from the first frame and never in between", JSON.stringify(go.slice(0, 3).map((f) => f.lens)));
  } else {
    const air = go.filter((f) => f.transform);
    assert(air.length > 3 && air.every((f) => f.mode === "travel" && f.buttonRing === "rgba(0, 0, 0, 0)" && f.lensRing === "none"),
      "while it is in the air no ring rides with it: the filled lens travels alone", JSON.stringify(air.slice(0, 2).map((f) => ({ m: f.mode, b: f.buttonRing, l: f.lensRing }))));
    const lefts = go.map((f) => f.lens.left);
    assert(go.length > 6 && lefts[0] < before.log.left + (before.history.left - before.log.left) * 0.4, "it starts on the tab it left", JSON.stringify({ first: lefts[0], from: before.log.left }));
    assert(lefts.some((l) => l > before.log.left + 40 && l < before.history.left - 40), "it passes between the two tabs", JSON.stringify(lefts.filter((_, i) => i % 3 === 0).map(Math.round)));
    assert(lefts.every((l, i) => i === 0 || l >= lefts[i - 1] - 0.6), "moving one way only", JSON.stringify(lefts.map(Math.round)));
    assert(!lefts.some((l) => l > before.history.left + 1.5), "and it does not overshoot the tab it is going to", JSON.stringify(lefts.slice(-6)));
    assert(go.every((f) => Math.abs(f.lens.height - before.log.height) < 1.5 && Math.abs(f.lens.top - before.log.top) < 1.5), "it stays the height of a tab the whole way", JSON.stringify(go.slice(2, 5).map((f) => f.lens)));

    phase("N1: a tab chosen mid-flight sends the lens on from where it is");
    const stats = await rectOf("stats"), program = await rectOf("program");
    const history = await rectOf("history");
    const mid = await page.evaluate(async ({ statsLeft, historyLeft }) => {
      window.__dock.click("stats");
      const deadline = performance.now() + 2000;
      let live = window.__dock.read();
      while (performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        live = window.__dock.read();
        if (live.lens && live.lens.left > statsLeft + 3 && live.lens.left < historyLeft - 3) break;
      }
      window.__dock.click("program");
      const restart = window.__dock.read();
      return { live, restart };
    }, { statsLeft: stats.left, historyLeft: history.left });
    await page.waitForFunction(() => window.__dock.settled());
    const end = await page.evaluate(() => window.__dock.read());
    assert(mid.live.lens.left > stats.left + 3 && mid.live.lens.left < history.left - 3, "the first flight was in the air", JSON.stringify({ live: mid.live.lens, stats }));
    assert(Math.abs(mid.restart.lens.left - mid.live.lens.left) < 3 && mid.restart.count === 1,
      "the second choice starts from the live position, not a jump to either end, still one lens", JSON.stringify({ live: mid.live.lens.left, restart: mid.restart.lens.left, n: mid.restart.count }));
    assert(onButton(end) && end.view === "program" && end.count === 1 && end.transform === "" && Math.abs(end.lens.left - program.left) < 0.5, "and it lands on the last tab chosen", JSON.stringify(end));

    // A slow phone is still busy after the tap when the travel has been handed to the motion layer (#404). That
    // time is held on the main thread here: the first frame a person sees must still show the lens on the tab
    // it left, not most of the way across.
    phase("N1: on a busy main thread the first painted frame still shows the lens on the tab it left");
    const log = await rectOf("log");
    const busy = await page.evaluate(() => window.__dock.travel(520, () => {
      window.__dock.click("log");
      queueMicrotask(() => { const until = performance.now() + 200; while (performance.now() < until); });
    }));
    const busyLefts = busy.map((f) => f.lens.left);
    assert(busyLefts[0] > program.left - (program.left - log.left) * 0.4, "it starts on the tab it left", JSON.stringify({ first: busyLefts[0], from: program.left }));
    assert(busyLefts.some((l) => l < program.left - 40 && l > log.left + 40), "it passes between the two tabs", JSON.stringify(busyLefts.filter((_, i) => i % 3 === 0).map(Math.round)));
    assert(onButton(busy.at(-1)) && busy.at(-1).view === "log", "and it lands on the tab chosen", JSON.stringify(busy.at(-1)));
  }
  await page.evaluate(() => window.__dock.click("history"));
  await page.waitForFunction(() => window.__dock.settled());

  phase(`N1: Settings and back: the lens is in place when the dock returns, with no travel${tag}`);
  await page.evaluate(() => document.querySelector("#openSettings").click());
  await page.waitForSelector("#restSecRow", { timeout: 10000 });
  await page.waitForFunction(() => !window.__dock.read().shown, undefined, { timeout: 5000 });
  await motionDone(page);
  const inSettings = await page.evaluate(() => window.__dock.read());
  assert(!inSettings.shown, "the dock is hidden in Settings", JSON.stringify(inSettings.shown));
  const back = await page.evaluate(() => window.__dock.frames(560, () => document.querySelector("#settingsBack").click()));
  assert(back[0].shown && back.every((f) => f.view === "log" && onButton(f) && f.transform === "" && f.count === 1),
    "on every frame from the first the dock is visible the lens is already on Today", JSON.stringify(back.slice(0, 3).map((f) => ({ v: f.view, l: f.lens, a: f.active, s: f.shown }))));

  phase(`N1: a tab changed while the dock is hidden does not animate${tag}`);
  const hiddenChange = await page.evaluate(async () => {
    const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    document.body.classList.add("is-focus-wo");
    const hideDeadline = performance.now() + 2000;
    while (window.__dock.read().shown && performance.now() < hideDeadline) await new Promise(requestAnimationFrame);
    await twoFrames();
    window.returnToTab("stats");
    const tabDeadline = performance.now() + 2000;
    while (window.__dock.read().view !== "stats" && performance.now() < tabDeadline) await new Promise(requestAnimationFrame);
    await twoFrames();
    return window.__dock.frames(560, () => document.body.classList.remove("is-focus-wo"));
  });
  assert(hiddenChange[0].shown && hiddenChange.every((f) => f.view === "stats" && onButton(f) && f.transform === ""),
    "the lens is on Progress on the first frame the dock is seen again", JSON.stringify(hiddenChange.slice(0, 3).map((f) => ({ l: f.lens, a: f.active }))));

  phase(`N1: Focus and back leaves the lens in place${tag}`);
  await page.evaluate(() => window.__dock.click("log"));
  await page.waitForFunction(() => window.__dock.settled() && window.__dock.read().view === "log", undefined, { timeout: 5000 });
  await page.waitForSelector("#startWorkout", { state: "visible", timeout: 5000 });
  await page.evaluate(() => document.querySelector("#startWorkout").click());
  await page.waitForFunction(() => !document.querySelector("#workoutShell").classList.contains("hidden") && !document.body.classList.contains("is-pushing"), undefined, { timeout: 8000 });
  await page.waitForFunction(() => !window.__dock.read().shown, undefined, { timeout: 5000 });
  await motionDone(page);
  assert(!(await page.evaluate(() => window.__dock.read().shown)), "the dock is hidden in Focus");
  const outOfFocus = await page.evaluate(() => window.__dock.frames(900, () => document.querySelector("#leaveWorkout").click()));
  const settled = outOfFocus.filter((f) => f.shown);
  assert(settled.length > 3 && settled.every((f) => f.view === "log" && onButton(f) && f.transform === "" && f.count === 1), "back from Focus the lens is on Today on every frame the dock shows", JSON.stringify(settled.slice(0, 2).map((f) => ({ l: f.lens, a: f.active }))));

  phase(`N1: a pushed page and back leaves the lens in place${tag}`);
  const key = await page.evaluate(() => document.querySelector("#todayExList [data-exopen]")?.dataset.exopen);
  await page.evaluate((k) => window.openExerciseView(k, "stats"), key);
  await page.waitForSelector("#exercise.view.active", { timeout: 5000 });
  await page.waitForFunction(() => !window.__dock.read().shown && !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
  await motionDone(page);
  assert(!(await page.evaluate(() => window.__dock.read().shown)), "the dock is hidden on the pushed page");
  const outOfPage = await page.evaluate(() => window.__dock.frames(900, () => document.querySelector("#exBack").click()));
  const shownFrames = outOfPage.filter((f) => f.shown);
  assert(shownFrames.length > 3 && shownFrames.every((f) => f.view === "stats" && onButton(f) && f.transform === "" && f.count === 1),
    "back from the page the lens is on the tab it returns to on every frame the dock shows, with no travel", JSON.stringify(shownFrames.slice(0, 2).map((f) => ({ v: f.view, l: f.lens, a: f.active }))));

  // Plan 074 (ADR 0021 decision 7): the Program editor hides the dock and pins its own Apply, so there is no
  // edit bar left for the lens to paint; test/program-editor-a.mjs asserts the dock is hidden while editing.


  phase(`N1: a resize or a text-size change re-snaps the lens without animation${tag}`);
  await page.setViewportSize({ width: 320, height: 700 });
  const narrow = await page.evaluate(() => window.__dock.frames(420));
  const narrowEnd = narrow.at(-1);
  assert(onButton(narrowEnd) && narrow.every((f) => f.transform === "" && f.count === 1), "at 320 the lens is on the active tab and was never in flight", JSON.stringify({ end: narrowEnd.lens, active: narrowEnd.active }));
  assert(narrow.slice(1).every((f) => onButton(f)), "from the second frame on every frame has it there", JSON.stringify(narrow.slice(0, 3).map((f) => ({ l: f.lens, a: f.active }))));
  await page.setViewportSize({ width: 430, height: 844 });
  const wide = await page.evaluate(() => window.__dock.frames(420));
  assert(onButton(wide.at(-1)) && wide.every((f) => f.transform === ""), "and at 430", JSON.stringify({ end: wide.at(-1).lens, active: wide.at(-1).active }));
  await page.setViewportSize({ width: 390, height: 844 });
  const navBefore = await page.evaluate(() => document.querySelector("nav").getBoundingClientRect().height);
  const big = await page.evaluate(() => window.__dock.frames(480, () => { document.documentElement.style.fontSize = "200%"; }));
  const navAfter = await page.evaluate(() => document.querySelector("nav").getBoundingClientRect().height);
  // Plan 075 phase 5: the dock keeps one row and its height at 200% (capped labels, the large-content viewer).
  assert(Math.abs(navAfter - navBefore) < 0.5, "200% text keeps the one-row dock at its height", JSON.stringify({ navBefore, navAfter }));
  assert(onButton(big.at(-1)) && big.every((f) => f.transform === "" && f.count === 1), "the lens is on the active tab of the large-text dock and was never in flight", JSON.stringify({ end: big.at(-1).lens, active: big.at(-1).active }));
  const second = await page.evaluate(async () => {
    const out = await window.__dock.travel(560, () => window.__dock.click("program"));
    return out;
  });
  assert(onButton(second.at(-1)) && second.at(-1).view === "program" && second.every((f) => f.count === 1), "and a tab chosen in the large-text dock lands on its tile", JSON.stringify({ end: second.at(-1).lens, active: second.at(-1).active }));
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });

  assert(errors.length === 0, `no page errors in the dock run${tag}`, errors.join(" | "));
  await context.close();
}

/**
 * R7 V-15: reduced motion reaches pseudo-elements. `*` does not match `::before` / `::after`, so the landing FAQ and
 * disclosure marks (`i::after`) and any other drawn mark kept their transition. Under emulated reduced motion every
 * generated box on the landing, Today and Settings has a computed transition-duration and animation-duration of at most
 * 10ms; with motion welcome the FAQ mark does transition (a control, so the sweep is not vacuous).
 */
const PSEUDO_SWEEP = () => {
  const seconds = (list) => String(list).split(",").map((part) => { const value = parseFloat(part); return /ms\s*$/.test(part) ? value / 1000 : value; });
  const offenders = [];
  let checked = 0;
  for (const el of document.querySelectorAll("*")) {
    for (const pseudo of ["::before", "::after"]) {
      const cs = getComputedStyle(el, pseudo);
      if (cs.content === "none" || cs.content === "normal") continue;
      checked++;
      const transition = Math.max(...seconds(cs.transitionDuration)), animation = cs.animationName === "none" ? 0 : Math.max(...seconds(cs.animationDuration));
      if (transition > 0.01 || animation > 0.01) {
        const id = el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`;
        offenders.push(`${id}${pseudo} transition ${cs.transitionDuration} animation ${cs.animationName} ${cs.animationDuration}`);
      }
    }
  }
  return { checked, offenders };
};

async function pseudoElementMotion(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  phase(`Pseudo-elements follow the motion preference${tag}`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.waitForSelector("#firstRun:not(.hidden)", { timeout: 8000 });
  const landing = await page.evaluate(PSEUDO_SWEEP);
  const faq = await page.evaluate(() => {
    const mark = document.querySelector(".firstrun-qa summary i");
    return mark ? getComputedStyle(mark, "::after").transitionDuration : null;
  });
  if (reduced) {
    assert(landing.checked > 20 && landing.offenders.length === 0, "no landing ::before or ::after transitions or animates", JSON.stringify(landing.offenders.slice(0, 5)));
    assert(faq !== null && parseFloat(faq) < 0.001, "the FAQ mark's ::after has no transition", String(faq));
  } else {
    assert(faq !== null && parseFloat(faq) >= 0.2, "with motion welcome the FAQ mark's ::after transitions (the sweep is not vacuous)", String(faq));
  }
  await settle(page);
  const today = await page.evaluate(PSEUDO_SWEEP);
  await openSettings(page);
  const settings = await page.evaluate(PSEUDO_SWEEP);
  if (reduced) {
    assert(today.offenders.length === 0, "no Today ::before or ::after transitions or animates", JSON.stringify(today.offenders.slice(0, 5)));
    assert(settings.offenders.length === 0, "no Settings ::before or ::after transitions or animates", JSON.stringify(settings.offenders.slice(0, 5)));
  }
  assert(errors.length === 0, `no page error${tag}`, errors.join(" | "));
  await context.close();
}

/**
 * R7 V-13: a programmatic scroll never asks for `behavior: "smooth"` unless motion is welcome. The app's own scroll
 * helper routes through RepForgeMotion.reducedMotion(), so reduced motion jumps. Proven on the real go-to-exercise path,
 * and by a sweep that no production script writes the smooth literal anywhere else.
 */
async function programmaticScroll(browser, { reducedMotion = "no-preference" } = {}) {
  const reduced = reducedMotion === "reduce";
  const tag = reduced ? " under reduced motion" : "";
  phase(`Programmatic scrolls${tag}`);
  const { context, page, errors } = await focusPage(browser, { reducedMotion, sets: 2 });
  const seen = await page.evaluate(async () => {
    const calls = [];
    const real = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) { calls.push(options && options.behavior ? options.behavior : "default"); return real.call(this, options); };
    const id = document.querySelector("#workout .exercise.is-current")?.dataset.ex;
    await window.__repforgeGoToLogExercise(id);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    Element.prototype.scrollIntoView = real;
    return { id, calls, matches: matchMedia("(prefers-reduced-motion: reduce)").matches, layer: window.RepForgeMotion?.reducedMotion?.() };
  });
  assert(!!seen.id && seen.calls.length > 0, `going to an exercise scrolls it into view${tag}`, JSON.stringify(seen));
  assert(seen.matches === reduced && seen.layer === reduced, `the page${reduced ? " is" : " is not"} in reduced motion, in the browser and in the motion layer`, JSON.stringify(seen));
  assert(seen.calls.every((behavior) => behavior === (reduced ? "auto" : "smooth")),
    reduced ? "reduced motion scrolls instantly (behavior auto)" : "motion welcome keeps the smooth scroll", JSON.stringify(seen.calls));
  assert(errors.length === 0, `no page error${tag}`, errors.join(" | "));
  await context.close();
}

async function run() {
  const browser = await launchChromium();

  // REPFORGE_MOTION_ONLY=dock runs only the dock lens section: the seeded-failure proofs.
  if (process.env.REPFORGE_MOTION_ONLY === "dock") {
    await dockMotion(browser);
    await dockMotion(browser, { reducedMotion: "reduce" });
    await browser.close();
    console.log(`\nmotion integration (dock): ${results.passed} passed, ${results.failed} failed`);
    process.exit(results.failed ? 1 : 0);
  }

  // REPFORGE_MOTION_ONLY=pages runs only the page push and edge swipe sections: the seeded-failure proofs.
  if (process.env.REPFORGE_MOTION_ONLY === "pages") {
    await pageMotion(browser);
    await pageMotion(browser, { reducedMotion: "reduce" });
    await edgeBack(browser);
    await edgeBack(browser, { reducedMotion: "reduce" });
    await browser.close();
    console.log(`\nmotion integration (pages): ${results.passed} passed, ${results.failed} failed`);
    process.exit(results.failed ? 1 : 0);
  }

  // REPFORGE_MOTION_ONLY=progress runs only the Progress chart sections: the crossfade and travel proofs.
  if (process.env.REPFORGE_MOTION_ONLY === "progress") {
    await progressMotion(browser);
    await progressMotion(browser, { reducedMotion: "reduce" });
    await browser.close();
    console.log(`\nmotion integration (progress): ${results.passed} passed, ${results.failed} failed`);
    process.exit(results.failed ? 1 : 0);
  }

  // REPFORGE_MOTION_ONLY=generated runs O3 alone: production generation,
  // one-time reveal, unchanged-result re-entry, and reduced-motion paths.
  if (process.env.REPFORGE_MOTION_ONLY === "generated") {
    await generatedProgramMotion(browser);
    await generatedProgramMotion(browser, { reducedMotion: "reduce" });
    await browser.close();
    console.log(`\nmotion integration (generated): ${results.passed} passed, ${results.failed} failed`);
    process.exit(results.failed ? 1 : 0);
  }

  // ---- the runtime is live -----------------------------------------------------
  phase("the vendored runtime loads and animates");
  const { context, page, errors } = await scenario(browser);
  const boot = await page.evaluate(() => ({
    runtime: typeof window.Motion?.animate === "function" && typeof window.Motion?.motionValue === "function",
    layer: window.RepForgeMotion?.available() === true,
    reduced: window.RepForgeMotion?.reducedMotion(),
    vocabulary: Object.keys(window.RepForgeMotion?.vocabulary || {}),
  }));
  assert(boot.runtime, "the vendored Motion bundle exposes animate and motionValue");
  assert(boot.layer, "the integration layer reports the runtime available");
  assert(boot.reduced === false, "reduced motion is off in this context", String(boot.reduced));
  assert(boot.vocabulary.join(",") === "gestureSettle,gestureExit,layoutShift,navPush,pressRelease,profileFill,revealIn,revealOut,restRoll,restFlick",
    "the motion vocabulary is published for inspection", boot.vocabulary.join(", "));

  // A spring that ignored the velocity handed to it would be a fixed-duration
  // transition wearing a spring's name — this is the property the whole
  // adoption rests on, so it is measured rather than assumed.
  const physics = await page.evaluate(async () => {
    // A sheet 60px down, released at rest and released still travelling
    // downwards. The thrown one has to keep going before it comes back; that
    // extra travel is the velocity transfer the whole adoption rests on.
    const sample = velocity => new Promise(resolve => {
      const v = window.Motion.motionValue(60);
      const start = performance.now();
      let peak = 60;
      v.on("change", value => { peak = Math.max(peak, value); });
      window.Motion.animate(v, 0, { ...window.RepForgeMotion.vocabulary.gestureSettle, velocity })
        .then(() => resolve({ peak: Math.round(peak), ms: Math.round(performance.now() - start), end: v.get() }));
    });
    return { still: await sample(0), thrown: await sample(900) };
  });
  // Frame sampling and integer rounding can report the same physical run as a
  // 5px or 6px separation. The contract is directional velocity transfer,
  // not a particular overshoot amplitude.
  assert(physics.thrown.peak >= physics.still.peak + 3,
    "a spring given velocity travels further than one released at rest",
    JSON.stringify(physics));
  assert(physics.still.end === 0 && physics.thrown.end === 0,
    "and both land exactly on the target however they got there",
    JSON.stringify(physics));
  assert(physics.still.ms < 420 && physics.thrown.ms < 480,
    "and both settle inside the time a lifter will wait for a gesture",
    JSON.stringify(physics));

  // ---- disclosures: interruption and final state -------------------------------
  phase("a settings disclosure survives being toggled faster than it animates");
  await openSettings(page);
  const closed = await page.evaluate(() => window.__disc("#restSecRow", "#restSecPanel"));
  assert(closed.expanded === "false" && closed.display === "none" && !closed.inlineHeight,
    "it starts closed with no inline geometry", JSON.stringify(closed));

  await page.click("#restSecRow");
  const opening = await page.evaluate(() => new Promise(resolve => {
    // One frame in: the height animation has started, so the panel is part-way
    // open rather than having appeared at full size.
    requestAnimationFrame(() => requestAnimationFrame(() =>
      resolve({ ...window.__disc("#restSecRow", "#restSecPanel"),
        full: (() => { const p = document.querySelector("#restSecPanel"); return p.scrollHeight; })() })));
  }));
  assert(opening.expanded === "true" && opening.hidden === "false",
    "the accessibility tree changes at the tap, not when the animation ends",
    JSON.stringify(opening));
  // The reveal curve is deliberately front-loaded. On a busy runner the
  // second animation frame can already be close to the target, but an inline
  // height below the measured target plus clipped overflow still proves that
  // the panel is animating rather than appearing at full height.
  assert(opening.inlineOverflow === "hidden" && opening.inlineHeight &&
    opening.height <= opening.full - 1,
    "the panel measures itself open rather than appearing at full height",
    JSON.stringify(opening));
  await disclosureSettled(page, "#restSecPanel", true);
  const opened = await page.evaluate(() => window.__disc("#restSecRow", "#restSecPanel"));
  assert(opened.open && opened.height > 40 && !opened.inlineHeight && !opened.inlineOverflow && !opened.willChange,
    "settled open, it carries no inline height, overflow or layer hint",
    JSON.stringify(opened));

  // Open → immediately close. The close must reverse from the height the panel
  // has now, and the open animation's clean-up must not wipe it on the way out.
  await page.evaluate(async () => {
    const row = document.querySelector("#restSecRow");
    row.click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    row.click();
  });
  await disclosureSettled(page, "#restSecPanel", true);
  const flapped = await page.evaluate(() => window.__disc("#restSecRow", "#restSecPanel"));
  assert(flapped.expanded === "true" && flapped.open && flapped.height > 40,
    "close-then-reopen inside one animation ends open",
    JSON.stringify(flapped));
  assert(!flapped.inlineHeight && !flapped.inlineOverflow,
    "and leaves no inline geometry behind", JSON.stringify(flapped));

  // Two taps before the first frame: the close has not moved, so the reopen has no distance to animate, and it must still
  // end the close. The second panel starts last and takes longer, so once it settles a leftover close has run its course.
  await page.evaluate(() => {
    const row = document.querySelector("#restSecRow");
    row.click();
    row.click();
    document.querySelector("#progressionRow").click();
  });
  await disclosureSettled(page, "#progressionDetails", true);
  const tappedTwice = await page.evaluate(() => window.__disc("#restSecRow", "#restSecPanel"));
  assert(tappedTwice.expanded === "true" && tappedTwice.open && tappedTwice.height > 40 && !tappedTwice.inlineHeight && !tappedTwice.inlineOverflow,
    "two taps before the first frame leave the panel open at its full height", JSON.stringify(tappedTwice));

  // Seven taps, each faster than the animation they interrupt. A disclosure is
  // a toggle, so the only correct answer is the one the taps add up to — an odd
  // count from open has to end shut, however many animations were cut short.
  const beforeTaps = await page.evaluate(() => window.__disc("#restSecRow", "#restSecPanel"));
  await page.evaluate(async () => {
    const row = document.querySelector("#restSecRow");
    for (let i = 0; i < 7; i++) {
      row.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
  await disclosureSettled(page, "#restSecPanel", !beforeTaps.open);
  const hammered = await page.evaluate(() => window.__disc("#restSecRow", "#restSecPanel"));
  assert(hammered.open === !beforeTaps.open && hammered.expanded === String(!beforeTaps.open) &&
    hammered.display === (beforeTaps.open ? "none" : "block"),
    "an odd number of taps faster than the animation still lands on the opposite state",
    JSON.stringify({ beforeTaps, hammered }));
  assert(!hammered.inlineHeight && !hammered.inlineOverflow,
    "the interface is never stranded between two visual states",
    JSON.stringify(hammered));

  // Two panels at once must not share state through the layer.
  await page.evaluate(() => {
    for (const [row, panel] of [["#restSecRow", "#restSecPanel"], ["#progressionRow", "#progressionDetails"]]) {
      if (document.querySelector(panel).classList.contains("is-open")) document.querySelector(row).click();
    }
  });
  await Promise.all([
    disclosureSettled(page, "#restSecPanel", false),
    disclosureSettled(page, "#progressionDetails", false),
  ]);
  await page.click("#restSecRow");
  await page.click("#progressionRow");
  await Promise.all([
    disclosureSettled(page, "#restSecPanel", true),
    disclosureSettled(page, "#progressionDetails", true),
  ]);
  const both = await page.evaluate(() => [
    window.__disc("#restSecRow", "#restSecPanel"),
    window.__disc("#progressionRow", "#progressionDetails"),
  ]);
  assert(both.every(p => p.open && p.height > 20 && !p.inlineHeight),
    "two disclosures opened together both settle correctly",
    JSON.stringify(both));

  // ---- sheets: a gesture torn down mid-flight ----------------------------------
  phase("a sheet closed out from under a live gesture does not stay half-open");
  await installSeedProgram(page, { waitFor: settle });
  await page.click('nav button[data-view="program"]');
  await page.waitForSelector("#exportProgramText", { timeout: 10000 });
  await page.click("#exportProgramText");
  await page.waitForSelector("#programTextSheet.is-open", { timeout: 5000 });
  await sheetAtRest(page, "#programTextSheet");
  const rail = await page.locator("#programTextSheet .sheetband").boundingBox();
  const gx = Math.round(rail.x + rail.width / 2), gy = Math.round(rail.y + rail.height / 2);
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  for (const dy of [30, 70, 110]) { await page.mouse.move(gx, gy + dy); await nextFrame(page); }
  // Escape while the thumb is still down: the sheet closes, and the animation
  // that was following the thumb has to be stopped rather than left running.
  await page.keyboard.press("Escape");
  await sheetClosed(page, "#programTextSheet");
  await page.mouse.up();
  await frames(page, 2);
  await motionDone(page);
  const torn = await page.evaluate(() => {
    const el = document.querySelector("#programTextSheet");
    return { hidden: el.hidden === true, inline: el.style.transform, willChange: el.style.willChange,
      locked: document.body.classList.contains("is-sheet-open") };
  });
  assert(torn.hidden && !torn.inline && !torn.willChange && !torn.locked,
    "the sheet is closed, untransformed and the page is released",
    JSON.stringify(torn));
  // Grabbing a sheet again while it is still springing back: the spring has to
  // let go of the transform, or the sheet fights the thumb and lands wherever
  // the loser finished.
  await page.click("#exportProgramText");
  await page.waitForSelector("#programTextSheet.is-open", { timeout: 5000 });
  await sheetAtRest(page, "#programTextSheet");
  {
    const rail2 = await page.locator("#programTextSheet .sheetband").boundingBox();
    const x2 = Math.round(rail2.x + rail2.width / 2), y2 = Math.round(rail2.y + rail2.height / 2);
    // A short push, released — the sheet starts springing home.
    await page.mouse.move(x2, y2);
    await page.mouse.down();
    for (const dy of [20, 44, 50]) { await page.mouse.move(x2, y2 + dy); await nextFrame(page); }
    await velocityExpired(page);
    await page.mouse.up();
    // Re-grab while that spring is mid-flight, and push it out.
    await frames(page, 2);
    const liveRail = await page.locator("#programTextSheet .sheetband").boundingBox();
    const gx2 = Math.round(liveRail.x + liveRail.width / 2), gy2 = Math.round(liveRail.y + liveRail.height / 2);
    await page.mouse.move(gx2, gy2);
    await page.mouse.down();
    for (const dy of [30, 90, 170, 240]) { await page.mouse.move(gx2, gy2 + dy); await nextFrame(page); }
    await page.mouse.up();
    await sheetClosed(page, "#programTextSheet");
  }
  const regrabbed = await page.evaluate(() => {
    const el = document.querySelector("#programTextSheet");
    return { hidden: el.hidden === true, inline: el.style.transform };
  });
  assert(regrabbed.hidden && !regrabbed.inline,
    "a sheet re-grabbed mid-spring follows the second gesture, not the first",
    JSON.stringify(regrabbed));

  // …and reopening it starts from rest, not from where the thumb was.
  await page.click("#exportProgramText");
  await page.waitForSelector("#programTextSheet.is-open", { timeout: 5000 });
  await sheetAtRest(page, "#programTextSheet");
  const reopened = await page.evaluate(() => {
    const el = document.querySelector("#programTextSheet");
    return { y: Math.round(new DOMMatrixReadOnly(getComputedStyle(el).transform).m42), inline: el.style.transform };
  });
  assert(Math.abs(reopened.y) < 2 && !reopened.inline,
    "it reopens fully up rather than part-way down", JSON.stringify(reopened));
  await page.keyboard.press("Escape");
  await sheetClosed(page, "#programTextSheet");

  // ---- the gesture handoff ------------------------------------------------------
  // The layer takes the sheet and focus-deck gestures over from app.js at boot by
  // removing app.js's own pointer listeners by function reference. If that removal
  // ever silently fails — a rename, a capture flag, a load-order change — both
  // controllers drive the same surface at once and nothing else would notice,
  // because both move it the same way. Counting app.js's entry into the layer is
  // what makes that failure visible: after the handoff it must never be reached.
  phase("app.js's own gesture path is retired once the layer takes over");
  const handoff = await page.evaluate(() => ({
    installed: window.__tauriferFluidControllersInstalled === true,
    replaced: typeof window.focusAnimateTo === "function",
  }));
  assert(handoff.installed, "the fluid controllers report themselves installed", JSON.stringify(handoff));
  assert(handoff.replaced, "and focusAnimateTo is the layer's, so chevrons and keys share one path");

  await page.evaluate(() => {
    window.__appTrackCalls = 0;
    const real = window.RepForgeMotion.trackSheetGesture;
    // Only app.js reaches the gesture tracker through this property; the layer
    // holds its own closure reference, so a call here is app.js's alone.
    window.RepForgeMotion.trackSheetGesture = (...args) => {
      window.__appTrackCalls++;
      return real(...args);
    };
  });
  await page.click("#exportProgramText");
  await page.waitForSelector("#programTextSheet.is-open", { timeout: 5000 });
  await sheetAtRest(page, "#programTextSheet");
  {
    const rail3 = await page.locator("#programTextSheet .sheetband").boundingBox();
    const x3 = Math.round(rail3.x + rail3.width / 2), y3 = Math.round(rail3.y + rail3.height / 2);
    // A push, pulled back and held still before release: the last samples are a
    // zero and an upward delta, so the release velocity cannot read as a flick
    // whatever the machine did to the samples in between. The threshold itself
    // is sheet-swipe-dismiss.mjs's subject; this phase is about the handoff and
    // must not depend on timing to stay on one side of it.
    //
    // A slow drag this long is also what turned up the pointercancel bug the
    // layer now handles — the browser claims the gesture for a native pan and
    // the release path ran anyway, projecting a stale velocity into a dismissal
    // nobody asked for. Leaving the gesture at this length keeps that covered.
    await page.mouse.move(x3, y3);
    await page.mouse.down();
    for (const dy of [20, 40, 52, 40, 40, 40]) { await page.mouse.move(x3, y3 + dy); await frames(page, 2); }
    await velocityExpired(page);
    await page.mouse.up();
    await sheetAtRest(page, "#programTextSheet");
  }
  const doubled = await page.evaluate(() => window.__appTrackCalls);
  assert(doubled === 0,
    "a sheet drag runs through one controller, not two",
    `app.js entered the tracker ${doubled} time(s)`);
  const stillOpen = await page.evaluate(() => {
    const el = document.querySelector("#programTextSheet");
    return { open: el.classList.contains("is-open"), hidden: el.hidden === true };
  });
  assert(stillOpen.open && !stillOpen.hidden,
    "and that short push left the sheet open", JSON.stringify(stillOpen));
  await page.keyboard.press("Escape");
  await sheetClosed(page, "#programTextSheet");

  // A gesture the browser takes away is not a gesture the lifter finished. When
  // a native pan claims the pointer mid-swipe, `pointercancel` arrives instead
  // of `pointerup` — with whatever velocity the last sample happened to hold.
  // Projecting that is how a sheet dismisses itself out from under someone who
  // never let go, so the cancel path returns it to rest instead.
  phase("a cancelled pointer abandons the swipe rather than committing it");
  await page.click("#exportProgramText");
  await page.waitForSelector("#programTextSheet.is-open", { timeout: 5000 });
  await sheetAtRest(page, "#programTextSheet");
  {
    const rail4 = await page.locator("#programTextSheet .sheetband").boundingBox();
    const x4 = Math.round(rail4.x + rail4.width / 2), y4 = Math.round(rail4.y + rail4.height / 2);
    // The cancel has to carry the live gesture's own pointerId, the way the
    // browser's would, or the handler is right to ignore it.
    await page.evaluate(() => {
      window.__pid = null;
      window.addEventListener("pointermove", e => { window.__pid = e.pointerId; }, { capture: true, passive: true });
    });
    await page.mouse.move(x4, y4);
    await page.mouse.down();
    // Fast and far enough that a release here would unambiguously dismiss.
    for (const dy of [20, 70, 130]) { await page.mouse.move(x4, y4 + dy); await nextFrame(page); }
    await page.evaluate(() =>
      window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: window.__pid ?? 1, bubbles: true })));
    await sheetAtRest(page, "#programTextSheet");
    await page.mouse.up();
  }
  const cancelled = await page.evaluate(() => {
    const el = document.querySelector("#programTextSheet");
    return { open: el.classList.contains("is-open"), hidden: el.hidden === true, inline: el.style.transform };
  });
  assert(cancelled.open && !cancelled.hidden,
    "a throw the browser cancels leaves the sheet open", JSON.stringify(cancelled));
  assert(!cancelled.inline,
    "and it comes back to rest rather than staying where the thumb was",
    JSON.stringify(cancelled));
  await page.keyboard.press("Escape");
  await sheetClosed(page, "#programTextSheet");

  assert(errors.length === 0, "no page errors in the animated run", errors.join(" | "));
  await context.close();

  phase("Focus carries the deck with its CSS transition when the optional runtime is absent");
  const fallback = await focusPage(browser, { withoutMotion: true, prefill: false });
  try {
    const carry = await fallback.page.evaluate(() => {
      const deadlines = [];
      const schedule = window.setTimeout;
      window.setTimeout = (callback, delay, ...args) => {
        deadlines.push(delay);
        return schedule(callback, delay, ...args);
      };
      try {
        const moved = window.focusAnimateTo(1);
        const track = document.querySelector("#focusTrack");
        return { moved, available: window.RepForgeMotion.available(), deadlines,
          settling: track.classList.contains("is-settling"), transform: track.style.transform };
      } finally {
        window.setTimeout = schedule;
      }
    });
    assert(carry.moved && !carry.available && carry.settling && carry.deadlines.includes(210) && carry.transform.includes("translate3d("),
      "the gesture owner starts the tracked 210ms CSS carry", JSON.stringify(carry));
    await deckLanded(fallback.page, 1);
    assert(fallback.errors.length === 0, "the CSS carry lands on the next exercise without a page error", fallback.errors.join(" | "));
  } finally {
    await fallback.context.close();
  }

  // ---- reduced motion ----------------------------------------------------------
  phase("under prefers-reduced-motion the state changes without the movement");
  const reduced = await scenario(browser, { reducedMotion: "reduce" });
  assert(await reduced.page.evaluate(() => window.RepForgeMotion.reducedMotion() === true),
    "the layer reports reduced motion from the media query");
  await openSettings(reduced.page);
  await reduced.page.click("#restSecRow");
  // No settle wait at all: the panel must already be at its final state.
  const instant = await reduced.page.evaluate(() => window.__disc("#restSecRow", "#restSecPanel"));
  assert(instant.expanded === "true" && instant.open && instant.height > 40,
    "the disclosure is fully open on the very next frame", JSON.stringify(instant));
  assert(!instant.inlineHeight && !instant.inlineOverflow && !instant.willChange,
    "with no height animation and no layer promotion at all", JSON.stringify(instant));
  await reduced.page.click("#restSecRow");
  const instantShut = await reduced.page.evaluate(() => window.__disc("#restSecRow", "#restSecPanel"));
  assert(instantShut.expanded === "false" && !instantShut.open && instantShut.display === "none",
    "and closes the same way — the information changes, the movement does not happen",
    JSON.stringify(instantShut));

  await installSeedProgram(reduced.page, { waitFor: settle });
  await reduced.page.click('nav button[data-view="program"]');
  await reduced.page.waitForSelector("#exportProgramText", { timeout: 10000 });
  await reduced.page.click("#exportProgramText");
  await reduced.page.waitForSelector("#programTextSheet.is-open", { timeout: 5000 });
  await sheetAtRest(reduced.page, "#programTextSheet");
  const rrail = await reduced.page.locator("#programTextSheet .sheetband").boundingBox();
  const rx = Math.round(rrail.x + rrail.width / 2), ry = Math.round(rrail.y + rrail.height / 2);
  await reduced.page.mouse.move(rx, ry);
  await reduced.page.mouse.down();
  for (const dy of [20, 40, 46]) { await reduced.page.mouse.move(rx, ry + dy); await nextFrame(reduced.page); }
  // A pause before lifting is what tells a reconsidered push from a throw.
  await velocityExpired(reduced.page);
  await reduced.page.mouse.up();
  // A short push is still a change of mind, and the sheet is still open — it
  // just gets there without a spring.
  await sheetAtRest(reduced.page, "#programTextSheet");
  const rSettled = await reduced.page.evaluate(() => {
    const el = document.querySelector("#programTextSheet");
    return { open: el.classList.contains("is-open"), hidden: el.hidden === true, inline: el.style.transform };
  });
  assert(rSettled.open && !rSettled.hidden && !rSettled.inline,
    "an abandoned swipe returns the sheet to rest immediately",
    JSON.stringify(rSettled));
  assert(reduced.errors.length === 0, "no page errors in the reduced-motion run", reduced.errors.join(" | "));
  await reduced.context.close();

  // ---- the discipline pass is still in force -----------------------------------
  phase("Motion did not re-lengthen anything the discipline pass shortened");
  const disc = await scenario(browser);
  const timings = await disc.page.evaluate(() => {
    const read = (el, prop) => getComputedStyle(el)[prop];
    const view = document.querySelector(".view");
    const probe = document.createElement("button");
    probe.className = "btn";
    document.body.appendChild(probe);
    const out = {
      view: read(view, "animationDuration"),
      button: read(probe, "transitionDuration"),
      release: getComputedStyle(document.documentElement).getPropertyValue("--press-release-duration").trim(),
      sheet: read(document.querySelector(".sheet"), "transitionDuration"),
    };
    probe.remove();
    return out;
  });
  assert(timings.view === "0.14s", "view navigation is still the 140ms the discipline pass set", timings.view);
  // ADR 0023: the press comes in instantly and its release is the pressRelease spring's own length, not the old 100ms.
  assert(timings.release && Math.abs(parseFloat(timings.button) * 1000 - parseFloat(timings.release)) < 1,
    "button press feedback releases over the pressRelease spring's length", JSON.stringify(timings));
  assert(timings.sheet === "0.26s", "the sheet's own open/close transition is untouched", timings.sheet);
  await disc.context.close();

  await vocabularyHelpers(browser);
  await vocabularyHelpers(browser, { reducedMotion: "reduce" });

  await focusMotion(browser);
  await focusMotion(browser, { reducedMotion: "reduce" });
  await restMotion(browser);
  await restMotion(browser, { reducedMotion: "reduce" });
  await progressMotion(browser);
  await progressMotion(browser, { reducedMotion: "reduce" });

  await retryBannerMotion(browser);
  await retryBannerMotion(browser, { reducedMotion: "reduce" });
  await landingProofMotion(browser);
  await landingProofMotion(browser, { reducedMotion: "reduce" });
  await generatedProgramMotion(browser);
  await generatedProgramMotion(browser, { reducedMotion: "reduce" });
  await resumeBandMotion(browser);
  await resumeBandMotion(browser, { reducedMotion: "reduce" });
  await entrySelectionInk(browser);
  await entrySelectionInk(browser, { reducedMotion: "reduce" });
  await entrySelectionInk(browser, { colorScheme: "dark" });

  await pageMotion(browser);
  await pageMotion(browser, { reducedMotion: "reduce" });
  await edgeBack(browser);
  await edgeBack(browser, { reducedMotion: "reduce" });

  await dockMotion(browser);
  await dockMotion(browser, { reducedMotion: "reduce" });

  await pseudoElementMotion(browser);
  await pseudoElementMotion(browser, { reducedMotion: "reduce" });
  await programmaticScroll(browser);
  await programmaticScroll(browser, { reducedMotion: "reduce" });

  await browser.close();
  console.log(`\nmotion integration:${results.passed} passed, ${results.failed} failed`);
  process.exit(results.failed ? 1 : 0);
}

run().catch(err => { console.error(err); process.exit(1); });
