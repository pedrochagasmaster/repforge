#!/usr/bin/env node
/**
 * The landing's feature tabs (owner, 2026-10-30): five scenes built from the app's own strings and markup.
 *
 * Part 1, translation contracts and the rendered scenes:
 *   1. every expected feature key exists, non-empty, in both catalogs;
 *   2. every key the rendered scenes and section markup use is on that list;
 *   3. the library tab states the library's real size: its copy is a {count} template and carries no typed number.
 * Part 2, browser (REPFORGE_URL):
 *   4. across sampled frames of every scene, in EN and PT, no text in the section reads NaN, undefined, null,
 *      Infinity or an unfilled {placeholder}, and every transform and opacity the frames write is finite;
 *   5. the same holds when the platform hands requestAnimationFrame a missing timestamp and performance.now() returns
 *      NaN (what broke the proof on iOS Safari): the tabs keep playing on their own frame deltas;
 *   6. the player runs only while the panel is on screen, a tab tap jumps to its scene, and under reduced motion
 *      nothing plays and each tab is a still.
 *
 * Run: node test/landing-features.mjs   (with a static server on REPFORGE_URL)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launchChromium, waitForAppBoot } from "./browser.mjs";
import { readLandingCopy } from "./lib/landing-copy.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const catalogs = Object.fromEntries(["en", "pt"].map((lang) =>
  [lang, JSON.parse(readFileSync(new URL(`../i18n-${lang}.json`, import.meta.url), "utf8"))]));
const { EXERCISE_LIBRARY } = await import(new URL("../exercises.js", import.meta.url)).then((m) => m.default || m);
let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`  ✓ ${name}`); } catch (error) { failed++; console.error(`  ✗ ${name}\n    ${error.message}`); }
}
const MUSCLES=["Chest","Lats","Front delts","Triceps","Rear delts","Glutes","Quads","Hamstrings","Biceps"];
const DAYS=["strength_4_d1","strength_4_d2","strength_4_d3","strength_4_d4"];
const KEYS=["landing.features.title","landing.features.sub",
  ...["progress","program","library","share","gym"].flatMap(k=>[`landing.features.${k}.title`,`landing.features.${k}.text`]),
  "landing.features.gym.note1","landing.features.gym.note2","landing.features.gym.note3","landing.features.gym.note4",
  "landing.features.chat.name","landing.features.chat.online","landing.features.chat.reply","landing.features.chat.forward","landing.features.chat.copy",
  ...["calendar","clock","notes","maps","reminders","files","stocks","home","fitness","settings"].map(k=>`landing.features.home.${k}`),
  "nav.stats","stats.hero.eyebrow","stats.hero.up","stats.hero.records","stats.hero.sessions","stats.hero.this_week","review.week_of",
  "stats.hero.review_last","stats.hero.last_week","stats.overview.strength","stats.overview.see_strength","stats.row.since",
  "nav.program","program.day.strength_4_d2","program.day.count","entry.catalogue.sets_exact","dialog.cancel","program.editor.title",
  "dialog.done","entry.review.sheet.swap","picker.search_placeholder",
  "library.back","library.title","dialog.close","library.step","library.search_placeholder","picker.tab.search","picker.tab.browse",
  "picker.tab.yours","picker.filter_all","picker.group.chest","picker.group.back","picker.group.shoulders","picker.group.arms",
  "picker.equipment.barbell","picker.equipment.dumbbell","picker.equipment.machine","picker.equipment.cable","picker.equipment.smith",
  "program.volume_audit.title","program.effective_sets","program.see_audit","program.export_text","program.export_text.sub",
  "program.share_setup","program.share_setup_sub","program.share_setup_title","program.share_setup_body","program.share_setup_building",
  "program.share_setup_copy","program.share_setup_share","toast.setup_link_copied","history.session.edit",
  "landing.ways.paste.time","landing.ways.paste.message","import.heading","import.count_linked",
  "import.count_review","import.count_custom","import.status.exact","import.status.probable",
  "history.title","history.month_title","history.month_summary","count.sessions","count.sets","history.week",
  "history.sets.one","history.prs","history.prs_many","rest.inline.label","minibar.next","rest.sheet.plus","minibar.resume",
  "nav.log","nav.history","month.9",...[0,1,2,3,4,5,6].map(d=>`weekday.${d}`),
  ...MUSCLES.map(m=>`muscle.${m}`),...DAYS.map(d=>`program.day.${d}`)];

await check("every listed key exists, non-empty, in both catalogs", () => {
  assert(KEYS.length > 60, `expected more than 60 feature keys, found ${KEYS.length}`);
  for (const lang of ["en", "pt"]) {
    const missing = KEYS.filter((key) => typeof catalogs[lang][key] !== "string" || !catalogs[lang][key].trim());
    assert.deepEqual(missing, [], `[${lang}] missing or empty`);
  }
});
await check("the library tab states the library's real size through {count}, never a typed number", () => {
  for (const lang of ["en", "pt"]) for (const key of ["landing.features.library.title", "landing.features.library.text"]) {
    const copy = catalogs[lang][key];
    assert(copy.includes("{count}") && !/\d/.test(copy.replace("{count}", "")), `[${lang}] ${key}: ${copy}`);
  }
  assert(EXERCISE_LIBRARY.length >= 1300, `the library holds ${EXERCISE_LIBRARY.length}`);
});

// ---- Part 2 ----------------------------------------------------------------
// Camera beats to sample, in seconds from each scene's start.
const SHOTS = [[0, 0.35, 3.2], [0, 0.35, 1.25, 2.05, 4.55], [0, 0.3, 1.35],
  [0, 0.7, 3.55, 6.3], [0, 1.35, 2.65, 4.75]];

async function sceneLengths(page) {
  const starts = await page.evaluate(() => {
    const hosts = [...document.querySelectorAll('[data-landing-section="features"] [data-feature-screen]')];
    // Seeking the index past the last screen gives the end of the loop.
    return Array.from({ length: hosts.length + 1 }, (_, i) => {
      window.__repforgeLandingFeatureSeek(i, 0);
      const { feature, featureTime } = window.__repforgeLandingProof();
      return { feature, featureTime };
    });
  });
  assert.deepEqual(starts.map(start => start.feature), [0, 1, 2, 3, 4, 0], "the timeline visits all five rendered scenes and loops");
  const lengths = starts.slice(1).map(({ featureTime }, i) => (Math.round(featureTime * 1000) - Math.round(starts[i].featureTime * 1000)) / 1000);
  assert(lengths.every((len, i) => len > SHOTS[i].at(-1) + 0.6), "each scene reaches its last held shot");
  return lengths;
}

async function landing(browser, { lang = "en", reducedMotion = "no-preference", hostileClock = false, clock = false, width = 390, height = 844 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: lang === "pt" ? "pt-BR" : "en-US", reducedMotion });
  const page = await context.newPage();
  if (clock) await page.clock.install();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  if (hostileClock) await page.addInitScript(() => {
    // The platform gives no usable clock: a frame callback without a timestamp and a performance.now() of NaN.
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (fn) => raf(() => fn(undefined));
    performance.now = () => NaN;
  });
  await page.goto(BASE);
  await waitForAppBoot(page, { base: BASE });
  if (!(await page.locator("#firstRun:not(.hidden)").count())) await page.evaluate(() => window.openFirstRun());
  await page.waitForSelector('#firstRun:not(.hidden) [data-landing-section="features"] [data-feature-screen] .firstrun-fx', { timeout: 20000 });
  if (lang === "pt" && (await page.evaluate(() => window.I18N?.getLang?.())) !== "pt") await page.evaluate(() => window.I18N?.setLang?.("pt"));
  return { context, page, errors };
}
/** Runs in the page: every text the section shows and every transform/opacity its frames wrote that is not a number. */
function readBad() {
  const root = document.querySelector('[data-landing-section="features"]');
  const texts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.nodeValue);
  const badText = texts.filter((value) => /NaN|undefined|null|Infinity|\{\w+\}/.test(value));
  const badStyle = [...root.querySelectorAll("[style]")].flatMap((node) =>
    ["transform", "opacity", "--feature-progress"].map((prop) => node.style.getPropertyValue(prop)).filter((value) => /NaN|Infinity|undefined/.test(value)));
  return { badText, badStyle };
}
const scrollToPanel = (page) => page.evaluate(() => {
  const root = document.querySelector("#firstRun"), panel = document.querySelector("#firstRunFeatPanel");
  root.scrollTop += panel.getBoundingClientRect().top - 40;
});

/**
 * Choose feature `to` the way a lifter on a phone does: the tabs are a stepper on wide screens; below 900px the phone
 * shows a title line with previous/next buttons over the panel, so the step is reached by pressing next.
 */
async function pickFeature(page, to) {
  if (await page.locator(`#firstRunFeatTab${to}`).isVisible()) return page.click(`#firstRunFeatTab${to}`);
  const next = page.locator('.firstrun-feat__side .firstrun-step-head [data-step-nav="1"]');
  for (let guard = 0; guard < 5; guard++) {
    const at = await page.evaluate(() => [...document.querySelectorAll(".firstrun-feat__tab")].findIndex((tab) => tab.classList.contains("is-current")));
    if (at === to) return;
    await next.click();
  }
  throw new Error(`the phone's next button did not reach feature ${to}`);
}

const browser = await launchChromium();
try {
  for (const lang of ["en", "pt"]) {
    await check(`[${lang}] sampled frames of all five scenes show only finite numbers and filled text`, async () => {
      const { context, page, errors } = await landing(browser, { lang });
      const { rendered, marked } = await readLandingCopy(page, '[data-landing-section="features"]');
      assert(rendered.length > 30 && marked.length >= 16, `found ${rendered.length} rendered keys and ${marked.length} markup keys`);
      const missingKeys = [...new Set([...rendered, ...marked])].filter(key => !KEYS.includes(key));
      assert.deepEqual(missingKeys, [], "the UI and translations agree on the scene keys");
      await scrollToPanel(page);
      const lengths = await sceneLengths(page);
      const bad = [];
      for (let i = 0; i < lengths.length; i++) {
        for (let u = 0; u <= lengths[i]; u += 0.2) {
          await page.evaluate(([scene, at]) => window.__repforgeLandingFeatureSeek(scene, at), [i, u]);
          const read = await page.evaluate(readBad);
          if (read.badText.length || read.badStyle.length) bad.push({ scene: i, at: Math.round(u * 10) / 10, ...read });
        }
      }
      const library = await page.locator('[data-feature-fill^="landing.features.library."]').allTextContents();
      await context.close();
      assert.deepEqual(errors, []);
      assert.deepEqual(bad.slice(0, 3), []);
      const shown = (Math.floor(EXERCISE_LIBRARY.length / 100) * 100).toLocaleString(lang === "pt" ? "pt-BR" : "en-US");
      assert.deepEqual(library, ["title", "text", "text"].map(part =>
        catalogs[lang][`landing.features.library.${part}`].replace("{count}", shown)));
    });
  }
  await check("at 390 the camera keeps the app's body text at 13 px or more once each establishing shot has passed", async () => {
    const { context, page } = await landing(browser);
    await scrollToPanel(page);
    const lengths = await sceneLengths(page);
    const low = [];
    for (let i = 0; i < lengths.length; i++) {
      // The establishing shot (the whole screen) and the move off it take the first two shots' time.
      const from = SHOTS[i][1] + 0.6;
      for (let u = from; u <= lengths[i]; u += 0.25) {
        await page.evaluate(([scene, at]) => window.__repforgeLandingFeatureSeek(scene, at), [i, u]);
        const zoom = await page.evaluate(() => window.__repforgeLandingProof().featureZoom);
        if (!(zoom * 16 >= 13)) low.push({ scene: i, at: Math.round(u * 100) / 100, zoom });
      }
    }
    await context.close();
    assert.deepEqual(low.slice(0, 5), []);
  });
  for (const [width, height] of [[390, 844], [1440, 900]]) for (const lang of ["en", "pt"]) {
    await check(`[${width} ${lang}] no frame edge cuts a text line or a control while a shot holds`, async () => {
      const { context, page } = await landing(browser, { lang, width, height });
      await scrollToPanel(page);
      const lengths = await sceneLengths(page);
      const cuts = [];
      for (let i = 0; i < lengths.length; i++) for (let k = 1; k < SHOTS[i].length; k++) {
        const rest = SHOTS[i][k] + 0.6, end = SHOTS[i][k + 1] ?? lengths[i];
        for (const u of [(rest + end) / 2, end - 0.05]) {
          if (u < rest) continue;
          await page.evaluate(([scene, at]) => window.__repforgeLandingFeatureSeek(scene, at), [i, u]);
          // a tab change cross-fades its window (a little scaled while it arrives): measure the window at rest
          await page.evaluate(() => Promise.all(document.querySelector(".firstrun-feat__win.is-current").getAnimations()
            .map((animation) => animation.finished.catch(() => {}))));
          const cut = await page.evaluate(() => {
            const win = document.querySelector(".firstrun-feat__win.is-current"), W = win.getBoundingClientRect(), out = [];
            const shown = (el) => { for (let n = el; n && n !== win; n = n.parentElement) if (+getComputedStyle(n).opacity < 0.05) return false; return true; };
            // A line a scrolling list clips away (History's list under its mini bar) is not on screen, so only the part
            // its clip leaves can be cut by the window's edge.
            const clipped = (el, q) => {
              let top = q.top, bottom = q.bottom;
              for (let n = el.parentElement; n && n !== win; n = n.parentElement) {
                if (getComputedStyle(n).overflowY === "visible") continue;
                const c = n.getBoundingClientRect(); top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom);
              }
              return { top, bottom, height: bottom - top };
            };
            const rects = [], walker = document.createTreeWalker(win, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              const t = walker.currentNode; if (!t.nodeValue.trim() || !shown(t.parentElement)) continue;
              const range = document.createRange(); range.selectNodeContents(t);
              for (const q of range.getClientRects()) rects.push([t.nodeValue.trim().slice(0, 24), clipped(t.parentElement, q)]);
            }
            for (const el of win.querySelectorAll(".pchip,.picktab,.firstrun-fx__pill,.minibar__go,.minibar__chip,.firstrun-fx__search,.firstrun-fx__seg span,.librow__check,.firstrun-fx__card,.firstrun-fx__res,.minibar,.firstrun-fx__dock"))
              if (shown(el)) rects.push([el.className.split(" ")[0], el.getBoundingClientRect()]);
            for (const [name, q] of rects) {
              if (q.height < 2) continue;
              const crosses = (edge) => q.top < edge - 0.5 && q.bottom > edge + 0.5;
              if (crosses(W.top) || crosses(W.bottom)) out.push(name);
            }
            return out;
          });
          if (cut.length) cuts.push({ scene: i, shot: k, at: Math.round(u * 100) / 100, cut: cut.slice(0, 3) });
        }
      }
      await context.close();
      assert.deepEqual(cuts.slice(0, 4), []);
    });
  }
  // Tab 5's bar is the app's (owner, iPhone, 2026-10-31): no ring, the +30s and Resume words centred in their pills, the
  // bar 8 px above the dock, and the list ending 8 px or more above the bar, so nothing runs behind it.
  for (const lang of ["en", "pt"]) {
    await check(`[${lang}] the rest-timer beat's bar: no ring, centred pill words, 8 px above the dock, nothing behind it`, async () => {
      const { context, page } = await landing(browser, { lang });
      await scrollToPanel(page);
      const bad = [];
      for (const u of [2.5, 4.1, 6]) {
        await page.evaluate(([scene, at]) => window.__repforgeLandingFeatureSeek(scene, at), [4, u]);
        const m = await page.evaluate(() => [...document.querySelectorAll(".firstrun-feat__win.is-current .firstrun-fx__hist")]
          .filter((h) => +getComputedStyle(h).opacity > .5).map((h) => {
            const bar = h.querySelector(".minibar"), dock = h.querySelector(".firstrun-fx__dock"), clip = h.querySelector(".firstrun-fx__hclip");
            const pills = [...bar.querySelectorAll(".minibar__chip,.minibar__go")].map((pill) => {
              const r = pill.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(pill); const w = range.getBoundingClientRect();
              const k = r.height / pill.offsetHeight;
              return Math.abs((w.top + w.height / 2 - (r.top + r.height / 2)) / k);
            });
            return { rings: h.querySelectorAll(".minibar__ring").length, line: !!bar.querySelector(".minibar__line .minibar__fill"), pills,
              gap: dock.offsetTop - (bar.offsetTop + bar.offsetHeight), clear: bar.offsetTop - (clip.offsetTop + clip.offsetHeight) };
          }));
        for (const x of m) if (x.rings || !x.line || x.pills.some((off) => off > 1) || x.gap !== 8 || x.clear < 8) bad.push({ u, ...x });
      }
      await context.close();
      assert.deepEqual(bad, []);
    });
  }
  await check("with no usable platform clock the tabs still play, on their own frame deltas, with finite text", async () => {
    const { context, page, errors } = await landing(browser, { hostileClock: true });
    await scrollToPanel(page);
    await page.waitForFunction(() => window.__repforgeLandingProof().featurePlaying === true, undefined, { timeout: 5000 }).catch(() => {});
    const first = await page.evaluate(() => window.__repforgeLandingProof());
    await page.waitForFunction((prev) => window.__repforgeLandingProof().featureTime > prev, first.featureTime, { timeout: 5000 }).catch(() => {});
    const later = await page.evaluate(() => window.__repforgeLandingProof());
    const read = await page.evaluate(readBad);
    await context.close();
    assert.deepEqual(errors, []);
    assert(Number.isFinite(later.featureTime), `the tabs' time is a number: ${later.featureTime}`);
    assert(later.featurePlaying && later.featureTime > first.featureTime, `the tabs advance: ${first.featureTime} -> ${later.featureTime}`);
    assert.deepEqual(read, { badText: [], badStyle: [] });
  });
  await check("the player runs only on screen, and a tab tap jumps to its scene", async () => {
    const { context, page } = await landing(browser);
    await page.waitForFunction(() => window.__repforgeLandingProof().observers > 0, undefined, { timeout: 5000 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const offscreen = await page.evaluate(() => window.__repforgeLandingProof());
    await scrollToPanel(page);
    await page.waitForFunction(() => window.__repforgeLandingProof().featurePlaying === true, undefined, { timeout: 5000 }).catch(() => {});
    const onscreen = await page.evaluate(() => window.__repforgeLandingProof());
    await pickFeature(page, 3);
    await page.waitForFunction(() => window.__repforgeLandingProof().feature === 3
      && document.querySelector('#firstRunFeatTab3')?.getAttribute('aria-selected') === 'true', undefined, { timeout: 5000 }).catch(() => {});
    const jumped = await page.evaluate(() => ({ live: window.__repforgeLandingProof(),
      selected: document.querySelector('[data-feature][aria-selected="true"]')?.id, panel: document.querySelector("#firstRunFeatPanel").getAttribute("aria-labelledby"),
      current: [...document.querySelectorAll(".firstrun-feat__win")].findIndex((win) => win.classList.contains("is-current")) }));
    await context.close();
    assert(!offscreen.featurePlaying, "off screen the tabs do not play");
    assert(onscreen.featurePlaying, "on screen the tabs play");
    assert.equal(jumped.live.feature, 3);
    assert.deepEqual([jumped.selected, jumped.panel, jumped.current], ["firstRunFeatTab3", "firstRunFeatTab3", 3]);
  });
  await check("under reduced motion nothing plays and each tab is a still", async () => {
    const { context, page } = await landing(browser, { reducedMotion: "reduce", clock: true });
    await scrollToPanel(page);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.clock.fastForward(600);
    await page.clock.resume();
    const live = await page.evaluate(() => window.__repforgeLandingProof());
    await pickFeature(page, 1);
    await page.waitForFunction(() => window.__repforgeLandingProof().feature === 1, undefined, { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => Promise.all((document.querySelector(".firstrun-feat__win.is-current")?.getAnimations() || [])
      .map((animation) => animation.finished.catch(() => {}))));
    const still = await page.evaluate(() => ({ live: window.__repforgeLandingProof(),
      progress: document.querySelector("#firstRunFeatTab1").style.getPropertyValue("--feature-progress"),
      swapped: getComputedStyle(document.querySelector('[data-feature-screen="1"] .firstrun-fx__swapb')).opacity }));
    await page.clock.fastForward(800);
    await page.clock.resume();
    const after = await page.evaluate(() => window.__repforgeLandingProof());
    await context.close();
    assert(!live.featurePlaying && !after.featurePlaying, "no clock runs");
    assert.equal(still.live.feature, 1);
    assert.equal(after.featureTime, still.live.featureTime, "the still does not move");
    assert.equal(still.progress, "1", "the tab's line is full");
    assert.equal(still.swapped, "1", "the still is the scene's end: the exercise replaced");
  });
} finally {
  await browser.close();
}
console.log(failed ? `\nlanding features: ${failed} failed` : "\nlanding features: all passed");
process.exit(failed ? 1 : 0);
