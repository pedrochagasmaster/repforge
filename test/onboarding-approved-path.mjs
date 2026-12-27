/** Approved first-open routes, driven through shipped controls on fresh devices. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchChromium, selectEntryRoute, waitForAppBoot } from "./browser.mjs";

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
// The narrow cells are a real short phone, so long questions scroll under the bar.
const HEIGHTS = { 390: 844, 320: 568 };

const near = (a, b) => Math.abs(a - b) <= .5;
const overlaps = (a, b) => a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5;
const settled = page => page.waitForFunction(() => !document.querySelector(".is-push-over,.is-push-under"));

/** The bar, its buttons and the answers on the current question, at rest and with the page scrolled to its end. */
const readBar = page => page.evaluate(async () => {
  const root = document.querySelector("#onboarding"), nav = root.querySelector(".onb__nav"),
    body = root.querySelector("#onbBody"), next = nav.querySelector("#onbNext");
  await Promise.all(nav.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  const laidOut = element => element.getClientRects().length > 0;
  const box = element => {
    const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
    return { left, right, top, bottom, width, height };
  };
  const bar = { viewport: window.innerHeight,
    nav: laidOut(nav) ? { ...box(nav), padding: parseFloat(getComputedStyle(nav).paddingBottom) } : null,
    // A button's own display, so a hidden bar cannot hide the fact that it holds one.
    offered: [...nav.querySelectorAll("button")].filter(button => getComputedStyle(button).display !== "none")
      .map(button => ({ id: button.id, ...box(button) })),
    next: null,
    answers: [...body.querySelectorAll("[data-entry-pick]")].filter(laidOut).map(box) };
  if (laidOut(next)) {
    const rect = box(next), radius = Math.min(parseFloat(getComputedStyle(next).borderTopLeftRadius) || 0,
      rect.height / 2, rect.width / 2);
    // Just inside each corner, on the rounded end rather than in the square around it.
    const inset = radius * (1 - Math.SQRT1_2) + 1;
    const points = [[rect.left + rect.width / 2, rect.top + rect.height / 2],
      [rect.left + inset, rect.top + inset], [rect.right - inset, rect.top + inset],
      [rect.left + inset, rect.bottom - inset], [rect.right - inset, rect.bottom - inset]];
    const label = document.createRange(); label.selectNodeContents(next);
    bar.next = { ...rect, lines: new Set([...label.getClientRects()].map(line => Math.round(line.top))).size,
      covered: points.filter(([x, y]) => !next.contains(document.elementFromPoint(x, y)))
        .map(([x, y]) => `${Math.round(x)},${Math.round(y)}`) };
  }
  const scrollTop = root.scrollTop;
  root.scrollTop = root.scrollHeight;
  const step = body.querySelector(":scope > .entry-motion-page") || body;
  const last = [...step.children].filter(child => laidOut(child) && !child.classList.contains("visually-hidden")).at(-1);
  bar.end = { last: last.getBoundingClientRect().bottom,
    navTop: laidOut(nav) ? nav.getBoundingClientRect().top : null,
    // What the page still scrolls past the body's own box.
    beyond: root.scrollHeight > root.clientHeight
      ? root.scrollHeight - (body.getBoundingClientRect().bottom + root.scrollTop) : 0,
    margin: parseFloat(getComputedStyle(body).marginBottom) };
  root.scrollTop = scrollTop;
  return bar;
});

/** Continue rests on the bottom edge in one rectangle on every question of a walk. Returns the per-question check,
 *  which collects what is wrong so the walk carries on; `assert` fails once, with all of it. */
function barCheck(page, cell) {
  let first = null, previous = null;
  const unanswered = [], problems = [];
  const check = async step => {
    const bar = await readBar(page);
    const expect = (holds, problem) => { if (!holds) problems.push(`${cell}: ${step}: ${problem}`); };
    expect((bar.nav !== null) === bar.offered.length > 0,
      `the bar is visible exactly when it holds a button (visible ${bar.nav !== null}, buttons ${bar.offered.length})`);
    const next = bar.next, build = bar.offered.find(button => button.id === "onbBuild");
    if (next) {
      first ??= next;
      expect(near(next.bottom, bar.viewport - bar.nav.padding),
        `Continue rests at the bottom of the screen (bottom ${next.bottom}, screen ${bar.viewport}, padding ${bar.nav.padding})`);
      const where = box => `bottom ${box.bottom}, left ${box.left}, width ${box.width}`;
      expect(near(next.bottom, first.bottom) && near(next.left, first.left) && near(next.width, first.width),
        `Continue keeps its place (${where(next)} against ${where(first)})`);
      if (next.lines === 1 && first.lines === 1) expect(near(next.height, first.height),
        `Continue keeps its height (${next.height} against ${first.height})`);
      expect(!next.covered.length, `nothing lies over Continue (covered at ${next.covered.join(" ")})`);
    } else unanswered.push({ step, answers: bar.answers });
    if (build) {
      expect(next && build.bottom <= next.top + .5, "Build my program sits above Continue");
      if (previous) expect(!overlaps(build, previous), "Build my program is clear of where Continue just was");
    }
    if (first) for (const button of bar.offered) if (button.id !== "onbNext") expect(!overlaps(button, first),
      `#${button.id} is clear of Continue's place`);
    expect(bar.end.last <= (bar.end.navTop ?? bar.viewport) + .5,
      `the end of the scroll shows the last row whole (${bar.end.last} against ${bar.end.navTop ?? bar.viewport})`);
    if (!bar.nav) expect(bar.end.beyond <= bar.end.margin + 1,
      `with no bar, only the body's margin follows the last row (${bar.end.beyond} against ${bar.end.margin})`);
    previous = next;
  };
  check.assert = () => assert.ok(!problems.length, `${problems.length} problems with setup's bar:\n${problems.join("\n")}`);
  // Allowed, and reported: with no Continue yet, an answer may lie where Continue will be.
  check.report = () => {
    const under = unanswered.filter(({ answers }) => answers.some(answer => overlaps(answer, first))).map(({ step }) => step);
    if (under.length) console.log(`${cell}: an answer lies where Continue will be on ${under.join(", ")}`);
  };
  return check;
}

/** Walk the fast path (Build on the first optional screen) and the full path
 *  (every optional screen at its default) for each cell, from a fresh device to
 *  the first set screen. Returns the number of walks. */
async function verifyApprovedPath(browser, cells) {
  let walks = 0;
  for (const { width, theme, language } of cells) {
    let baseline;
    for (const full of [false, true]) {
      const cell = `${full ? "full" : "fast"}-${width}-${theme}-${language}${text200 ? "-text200" : ""}`;
      const context = await browser.newContext({ guides: "live", effortChoice: "live", viewport: { width, height: HEIGHTS[width] },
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
        const checkBar = barCheck(page, cell);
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
          await checkBar(step);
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
        checkBar.report();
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
        checkBar.assert();
        if (output) writeFileSync(join(output, cell, "walk.json"), JSON.stringify({ cell, taps, screens }, null, 2));
        console.log(`${cell}: ${taps} taps, ${screens.length} screens: ${screens.join(", ")}`);
        walks++;
      } finally { await context.close(); }
    }
  }
  return walks;
}

/** A fresh device answered up to `target`, with motion on: the pushes between questions run. */
async function onGenerate(browser, target, run, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ guides: "live", effortChoice: "live", viewport,
    locale: "en-US", isMobile: true, hasTouch: true, reducedMotion: "no-preference", serviceWorkers: "block" });
  try {
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(BASE); await waitForAppBoot(page, { base: BASE });
    await page.locator("#firstRunCreate").click();
    await page.waitForFunction(() => window.__repforgeEntryState?.()?.step === "desired_result");
    await settled(page);
    for (const step of required) {
      if (step === target) break;
      const [key, value] = picks[step] || [];
      await page.locator(key ? `[data-entry-pick="${key}"][data-entry-val="${value}"]` : "#onbNext").click();
      await page.waitForFunction(previous => window.__repforgeEntryState?.()?.step !== previous, step);
      await settled(page);
    }
    await run(page);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

/** A single choice moves on by itself, so its bar first shows on the way Back. The answers stay where they were. */
const verifyAnswersStayPut = browser => onGenerate(browser, "desired_result", async page => {
  const read = () => page.evaluate(async () => {
    const root = document.querySelector("#onboarding"), body = root.querySelector("#onbBody");
    await Promise.all(body.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
    return { bar: root.querySelector(".onb__nav").getClientRects().length > 0, scrollTop: root.scrollTop,
      answers: [...body.querySelectorAll("[data-entry-pick]")].map(answer => {
        const { left, top, width, height } = answer.getBoundingClientRect();
        return [answer.dataset.entryVal, ...[left, top, width, height].map(side => side.toFixed(1))].join(" ");
      }) };
  });
  const unanswered = await read();
  assert.equal(unanswered.bar, false, "an unanswered single choice has no bar");
  assert.equal(unanswered.scrollTop, 0);
  await page.locator('[data-entry-pick="desiredResult"][data-entry-val="strength"]').click();
  await page.waitForFunction(() => window.__repforgeEntryState?.()?.step === "background");
  await settled(page);
  await page.locator("#onbBack").click();
  await page.waitForFunction(() => window.__repforgeEntryState?.()?.step === "desired_result");
  await settled(page);
  const answered = await read();
  assert.equal(answered.bar, true, "the answered question has its bar");
  assert.equal(answered.scrollTop, 0);
  assert.deepEqual(answered.answers, unanswered.answers, "the bar appearing does not move the answers");
});

/** Tab meets the two buttons in the order they are on screen. */
const verifyTabOrder = browser => onGenerate(browser, "equipment", async page => {
  await page.locator("#onbNext").click();
  await page.waitForFunction(() => window.__repforgeEntryState?.()?.step === "split");
  await settled(page);
  await page.locator("#onbBuild").focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "onbNext", "Tab goes from Build my program to Continue");
});

/** Two quick taps where Continue is move on two questions, and never reach Build my program. */
const verifyDoubleTap = browser => onGenerate(browser, "equipment", async page => {
  await page.evaluate(() => {
    window.__taps = { clicks: 0, steps: [] };
    document.addEventListener("click", () => window.__taps.clicks++, true);
    const body = document.querySelector("#onbBody");
    new MutationObserver(() => {
      const step = body.className.match(/entry-body--(\w+)/)?.[1];
      if (step && window.__taps.steps.at(-1) !== step) window.__taps.steps.push(step);
    }).observe(body, { attributes: true, attributeFilter: ["class"] });
  });
  const questions = [...required, ...optional];
  for (let at = questions.indexOf("equipment"); at + 2 < questions.length; at += 2) {
    const from = questions[at], expected = questions.slice(at + 1, at + 3);
    const { x, y } = await page.evaluate(() => {
      window.__taps.clicks = 0; window.__taps.steps = [];
      const { left, top, width, height } = document.querySelector("#onbNext").getBoundingClientRect();
      return { x: left + width / 2, y: top + height / 2 };
    });
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    await page.waitForFunction(() => window.__taps.clicks === 2);
    await settled(page);
    const seen = await page.evaluate(() => window.__taps.steps);
    assert.deepEqual(seen, expected, `two taps on Continue from ${from} move on to ${expected.join(", then ")}; ` +
      `they reached ${seen.join(", then ") || "nothing"}`);
    console.log(`double tap: ${from} -> ${seen.join(" -> ")}`);
  }
});

/** With the keyboard up, a bar without Build my program follows the content, so Continue stays above the keys. */
const verifyKeyboardUp = browser => onGenerate(browser, "desired_result", async page => {
  await selectEntryRoute(page, "build");
  await page.waitForFunction(() => window.__repforgeEntryState?.()?.step === "build_setup");
  await settled(page);
  await page.locator("#entryProgramName").focus();
  await page.keyboard.type("Keyboard program");
  // The keyboard is modelled on the live visual viewport: it shrinks, the layout viewport does not.
  const keyboard = height => page.evaluate(height => {
    for (const [key, value] of Object.entries({ height, offsetTop: 0, scale: 1 })) {
      if (height === null) delete visualViewport[key];
      else Object.defineProperty(visualViewport, key, { configurable: true, value });
    }
    visualViewport.dispatchEvent(new Event("resize"));
  }, height);
  const read = () => page.evaluate(() => {
    const nav = document.querySelector("#onboarding .onb__nav");
    return { viewport: window.innerHeight, padding: parseFloat(getComputedStyle(nav).paddingBottom),
      bottom: nav.querySelector("#onbNext").getBoundingClientRect().bottom };
  });
  const band = await page.evaluate(() => window.innerHeight - 346);
  await keyboard(band);
  await page.waitForFunction(() => document.documentElement.dataset.keyboard === "up");
  const typing = await read();
  assert.ok(typing.bottom <= band + .5, `Continue ends above the keyboard (${typing.bottom} against ${band})`);
  await keyboard(null);
  await page.locator("#entryProgramName").blur();
  await page.waitForFunction(() => !document.documentElement.dataset.keyboard);
  const rest = await read();
  assert.ok(near(rest.bottom, rest.viewport - rest.padding),
    `with the keyboard gone Continue rests at the bottom again (${rest.bottom}, screen ${rest.viewport}, padding ${rest.padding})`);
}, { width: 430, height: 932 });

/** The focused checks (not under `--text200`) and the walks for `cells`. Each runs even when an earlier one failed,
 *  so one run names every broken contract. Returns the number of walks. */
export async function verifyOnboarding(browser, cells = MATRIX) {
  let walks = 0;
  const failed = [];
  const checks = [...(text200 ? [] : [verifyDoubleTap, verifyAnswersStayPut, verifyTabOrder, verifyKeyboardUp]),
    async () => { walks = await verifyApprovedPath(browser, cells); }];
  for (const check of checks) await check(browser).catch(error => { console.error(error); failed.push(error); });
  if (failed.length) throw new AggregateError(failed, failed.map(error => error.message).join("\n"));
  return walks;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const browser = await launchChromium({ guides: "live" });
  try { await verifyOnboarding(browser); } finally { await browser.close(); }
}
