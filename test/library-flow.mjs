#!/usr/bin/env node
/**
 * The library flow: quick add on a day, the full browse it opens into,
 * previewing a definition, configuring several at once, and managing custom
 * exercises through the UI rather than through a test hook.
 *
 * Also holds the artwork contract to its promise — exactly the mapped
 * exercises show an image, everything else shows an empty tile, and nothing
 * issues a request for a file that is not there.
 *
 * Run: node test/library-flow.mjs   (requires the app served over HTTP)
 */
import { createRequire } from "module";
import { pathToFileURL } from "url";
import { applyInstalledEditor, openInstalledEditor } from "./fixtures/installed-editor.mjs";
import { launchChromium } from "./browser.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";

import { loadManifest } from "../tools/ui-screens/manifest.mjs";
import { APP_SCENARIOS, appState } from "../tools/ui-screens/screens-app.mjs";
import { dismissChrome, openPage } from "../tools/ui-screens/session.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT } from "./lib/storage-names.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";

const results = { passed: 0, failed: 0 };
/* Catalog identities the journey addresses. Chin-up and Barbell bench press
   both carry licensed artwork; MAPPED is how many catalog movements do. */
const CHIN_UP = "1a15c6f170d880b6adcbff83e8bb6b0f";
const BARBELL_BENCH = "19f5c6f170d8808bb424e98de4472a7e";
const SMITH_BENCH = "1a05c6f170d88058a3a0c07e098a9605";
const MAPPED = createRequire(import.meta.url)("../exercises.js").EXERCISE_LIBRARY.filter(exercise => exercise.media).length;
function assert(cond, name, detail) {
  if (cond) { results.passed++; console.log(`  ✓ ${name}`); }
  else { results.failed++; console.log(`  ✗ ${name}`); if (detail != null) console.log(`    ${detail}`); }
}

async function waitForApp(page) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.evaluate(() => {
    const el = document.querySelector("#onboarding");
    window.closeFirstRun?.();
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function") window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function") window.closeTour();
  });
  await page.waitForFunction(() => typeof window.__repforgeExerciseLibrary === "object", { timeout: 15000 });
}

const getState = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), KEY);
async function settleMotion(page) {
  await page.waitForFunction(() => !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 }).catch(() => {});
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const animations = document.documentElement.getAnimations({ subtree: true })
      .filter((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}
const flow = (page) => page.evaluate(() => window.__repforgeLibraryFlow());

async function reset(page) {
  await page.evaluate(async ({ k, d }) => {
    localStorage.removeItem(k);
    localStorage.removeItem(d);
    await new Promise((res) => {
      const req = indexedDB.deleteDatabase("repforge");
      req.onsuccess = req.onerror = req.onblocked = () => res();
    });
  }, { k: KEY, d: DRAFT });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  // A cleared device has no program; the editor these cases open needs one.
  await installSeedProgram(page, { key: KEY, waitFor: waitForApp });
}

async function openEditor(page) {
  await page.evaluate(() => document.querySelector('nav button[data-view="program"]')?.click());
  await page.waitForSelector("#program.active", { timeout: 5000 });
  if (await page.locator("#programEditorWrap.is-hidden").count()) await openInstalledEditor(page);
  await page.waitForSelector('#programEditor [data-role="exercise-row"]', { timeout: 5000 });
}

async function finishEditor(page) {
  await applyInstalledEditor(page);
}

/** Toggles a library row by its exact displayed name. */
const toggleRow = (page, name) => page.evaluate((n) => {
  const row = [...document.querySelectorAll("#libList .librow")]
    .find((r) => (r.querySelector(".librow__name")?.textContent || "").trim() === n);
  if (!row) return false;
  row.querySelector("[data-lib-toggle]").click();
  return true;
}, name);

async function assertBlankArtwork(page, selector, surface) {
  const tiles = await page.locator(selector).evaluateAll(nodes => nodes.map(node => {
    const style = getComputedStyle(node), box = node.getBoundingClientRect();
    const generatedContent = ["::before", "::after"].some(pseudo => {
      const content = getComputedStyle(node, pseudo).content;
      return !["none", "normal", '""'].includes(content);
    });
    return { blank: node.childElementCount === 0 && !node.textContent.trim() && !node.getAttribute("src") &&
        style.backgroundImage === "none" && style.maskImage === "none" && !generatedContent,
      hidden: node.getAttribute("aria-hidden") === "true", width: box.width, height: box.height };
  }));
  assert(tiles.length > 0 && tiles.every(tile => tile.blank && tile.hidden && tile.width > 0 && tile.height > 0),
    `${surface}: missing artwork is a sized, decorative, completely empty tile`, JSON.stringify({ count: tiles.length, invalid: tiles.filter(tile => !tile.blank || !tile.hidden || tile.width <= 0 || tile.height <= 0).slice(0, 3) }));
}

async function checkFocusAndExerciseArtwork(browser) {
  const manifest = loadManifest(), state = "workout/swap-alternates";
  const capture = { flow: "workout", screen: "swap-alternates", viewport: "phone-390", theme: "light", locale: "en", text: "normal", motion: "normal" };
  const opened = await openPage(browser, manifest, capture, appState(state, "en"));
  const page = opened.page;
  try {
    await dismissChrome(page);
    await APP_SCENARIOS[state](page);
    await assertBlankArtwork(page, "#exPickSheet.is-open .exthumb--empty", "Focus swap picker");
    await page.locator("#exPickCancel").click();
    await page.locator("#exPickSheet.is-open").waitFor({ state: "hidden" });
    const targets = await page.evaluate(() => {
      const program = JSON.parse(localStorage.getItem("repforge_v1")).program;
      const mapped = program.find(row => window.__repforgeLibraryEntry(row.libraryId)?.media);
      const missing = program.find(row => row.libraryId && !window.__repforgeLibraryEntry(row.libraryId)?.media);
      if (!mapped || !missing) throw new Error("Artwork fixture needs both mapped and unmapped program exercises");
      return { mapped, missing };
    });
    await page.evaluate(id => window.openExerciseView(id, "log"), targets.missing.id);
    await page.locator("#exercise.active #exDetail").waitFor();
    const missing = await page.evaluate(() => ({
      artwork: document.querySelectorAll("#exDetail .exdet-art, #exDetail .exthumb, #exDetail .icon-mask--dumbbell").length,
      title: document.querySelector("#exDetail .exdet__name")?.textContent,
    }));
    assert(missing.artwork === 0 && missing.title === targets.missing.name,
      "an unillustrated exercise page omits the artwork area and adds no substitute icon", JSON.stringify(missing));
    await page.evaluate(id => window.openExerciseView(id, "log"), targets.mapped.id);
    const art = page.locator("#exDetail .exdet-art__img");
    await art.waitFor();
    assert(!!await art.getAttribute("src") && !!await art.getAttribute("alt"),
      "a mapped exercise page retains its licensed image and descriptive alt");
  } finally { await opened.context.close(); }
}

async function checkExerciseAnimation(page) {
  // An animated movement: the page starts on the still and plays the animation
  // once it has loaded; under reduced motion it stays on the still.
  const animated = await page.evaluate(() => {
    const program = JSON.parse(localStorage.getItem("repforge_v1")).program;
    for (const row of program) {
      const media = window.__repforgeLibraryEntry(row.libraryId)?.media || "";
      if (/^assets\/exercise-stills\//.test(media))
        return { slot: row.id, still: media, gif: media.replace("exercise-stills", "exercise-gifs").replace(".webp", ".gif") };
    }
    return null;
  });
  if (!animated) throw new Error("Animation fixture needs a seeded program exercise with a vendored animation");
  const art = page.locator("#exDetail .exdet-art__img");
  await page.evaluate(id => window.openExerciseView(id, "log"), animated.slot);
  await art.waitFor();
  const played = await page.waitForFunction(gif => document.querySelector("#exDetail .exdet-art__img")?.getAttribute("src") === gif,
    animated.gif, { timeout: 8000 }).then(() => true, () => false);
  const figure = await page.evaluate(() => {
    const img = document.querySelector("#exDetail .exdet-art__img");
    return { src: img.getAttribute("src"), width: img.getAttribute("width"), animated: !!img.closest(".exdet-art--animation"),
      shown: img.getBoundingClientRect().width, natural: img.naturalWidth, alt: img.getAttribute("alt") };
  });
  assert(played && figure.animated && figure.width === "180" && figure.natural === 180 && figure.shown <= 270 && /^Animation of /.test(figure.alt),
    "an animated exercise page plays its 180px animation, drawn no larger than 270px", JSON.stringify(figure));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => document.querySelector("#exBack").click());
  await page.waitForFunction(() => !document.querySelector("#exercise")?.classList.contains("active"), undefined, { timeout: 5000 });
  await page.evaluate(id => window.openExerciseView(id, "log"), animated.slot);
  await art.waitFor();
  await page.waitForFunction(() => {
    const img = document.querySelector("#exDetail .exdet-art__img");
    return !!img && img.complete;
  }, undefined, { timeout: 5000 });
  await settleMotion(page);
  assert(await art.getAttribute("src") === animated.still, "reduced motion keeps the still", String(await art.getAttribute("src")));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => document.querySelector("#exBack").click());
}

async function checkExerciseMediaFallback(browser) {
  // Offline / uncached exercise media fallback: a failed thumbnail still degrades
  // to a blank .exthumb--empty tile, a failed exercise-detail still hides .exdet-art,
  // and a failed animation GIF leaves the loaded still intact with no page errors.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await installSeedProgram(page, { key: KEY, waitFor: waitForApp });

    const targets = await page.evaluate((chinUpId) => {
      const program = JSON.parse(localStorage.getItem("repforge_v1")).program;
      const animated = [];
      for (const row of program) {
        const media = window.__repforgeLibraryEntry(row.libraryId)?.media || "";
        if (/^assets\/exercise-stills\/\d{4}\.webp$/.test(media) && !animated.some((item) => item.still === media)) {
          animated.push({
            slot: row.id,
            name: row.name,
            still: media,
            gif: media.replace("exercise-stills", "exercise-gifs").replace(".webp", ".gif"),
          });
        }
      }
      const chinUp = window.__repforgeLibraryEntry(chinUpId);
      return {
        thumb: chinUp && /^assets\/exercise-stills\/\d{4}\.webp$/.test(chinUp.media || "")
          ? { id: chinUpId, name: chinUp.name, still: chinUp.media }
          : null,
        detailStill: animated[0] || null,
        detailGif: animated[1] || animated[0] || null,
      };
    }, CHIN_UP);
    if (!targets.thumb || !targets.detailStill || !targets.detailGif) {
      throw new Error(`Media fallback fixture missing animated exercises: ${JSON.stringify(targets)}`);
    }

    // 1) Failed library thumbnail still -> blank decorative .exthumb--empty tile.
    let thumbAborted = false;
    await page.route(`**/${targets.thumb.still}`, (route) => {
      thumbAborted = true;
      return route.abort();
    });
    await page.evaluate(() => window.__repforgeOpenLibrary({}));
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await page.fill("#libSearch", targets.thumb.name);
    const thumbSelector = `#libList .librow:has([data-lib-preview="${targets.thumb.id}"]) .exthumb`;
    await page.waitForSelector(thumbSelector, { timeout: 5000 });
    await page.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      return !!el && el.classList.contains("exthumb--empty") && !el.hasAttribute("src");
    }, thumbSelector, { timeout: 5000 });
    const thumbFallback = await page.locator(thumbSelector).first().evaluate((node) => {
      const style = getComputedStyle(node), box = node.getBoundingClientRect();
      return {
        tag: node.tagName,
        emptyClass: node.classList.contains("exthumb--empty"),
        hasSrc: node.hasAttribute("src"),
        alt: node.getAttribute("alt"),
        ariaHidden: node.getAttribute("aria-hidden"),
        naturalWidth: node.naturalWidth,
        width: box.width,
        height: box.height,
        display: style.display,
      };
    });
    assert(
      thumbAborted && thumbFallback.tag === "IMG" && thumbFallback.emptyClass && !thumbFallback.hasSrc &&
        thumbFallback.alt === "" && thumbFallback.ariaHidden === "true" && thumbFallback.naturalWidth === 0 &&
        thumbFallback.width > 0 && thumbFallback.height > 0 && thumbFallback.display !== "none",
      "offline/failed thumbnail still degrades to a blank decorative .exthumb--empty tile",
      JSON.stringify({ thumbAborted, thumbFallback })
    );
    await assertBlankArtwork(page, thumbSelector, "failed library thumbnail");
    await page.click("#libBack");
    await page.waitForFunction(() => !document.querySelector("#library")?.classList.contains("active"), undefined, { timeout: 5000 });
    await page.unroute(`**/${targets.thumb.still}`);

    // 2) Failed exercise-detail still (offline, uncached) -> hides .exdet-art container cleanly.
    let detailStillAborted = false;
    await page.route(`**/${targets.detailStill.still}`, (route) => {
      detailStillAborted = true;
      return route.abort();
    });
    await page.route(`**/${targets.detailStill.gif}`, (route) => route.abort());
    await page.evaluate((id) => window.openExerciseView(id, "log"), targets.detailStill.slot);
    await page.locator("#exercise.active #exDetail").waitFor();
    await page.waitForFunction(() => {
      const art = document.querySelector("#exDetail .exdet-art");
      const img = document.querySelector("#exDetail .exdet-art__img");
      return !!art && art.hidden === true && !!img && !img.hasAttribute("src");
    }, undefined, { timeout: 5000 });
    const detailStillFallback = await page.evaluate(() => {
      const art = document.querySelector("#exDetail .exdet-art");
      const img = document.querySelector("#exDetail .exdet-art__img");
      return {
        artHidden: art?.hidden === true,
        hasSrc: img?.hasAttribute("src") ?? null,
        alt: img?.getAttribute("alt"),
        ariaHidden: img?.getAttribute("aria-hidden"),
        title: document.querySelector("#exDetail .exdet__name")?.textContent?.trim(),
      };
    });
    assert(
      detailStillAborted && detailStillFallback.artHidden && detailStillFallback.hasSrc === false &&
        detailStillFallback.alt === "" && detailStillFallback.ariaHidden === "true" &&
        detailStillFallback.title === targets.detailStill.name,
      "offline/failed exercise-detail still hides the artwork container and keeps the exercise view intact",
      JSON.stringify({ detailStillAborted, detailStillFallback })
    );
    await page.evaluate(() => document.querySelector("#exBack").click());
    await page.waitForFunction(() => !document.querySelector("#exercise")?.classList.contains("active"), undefined, { timeout: 5000 });
    await page.unroute(`**/${targets.detailStill.still}`);
    await page.unroute(`**/${targets.detailStill.gif}`);

    // 3) Failed animation GIF while still loads -> keeps the loaded still visible and throws no errors.
    let gifAborted = false;
    await page.route(`**/${targets.detailGif.gif}`, (route) => {
      gifAborted = true;
      return route.abort();
    });
    const gifFailed = page.waitForEvent("requestfailed", {
      predicate: (req) => new URL(req.url()).pathname.endsWith(`/${targets.detailGif.gif}`),
      timeout: 5000,
    });
    await page.evaluate((id) => window.openExerciseView(id, "log"), targets.detailGif.slot);
    await page.locator("#exercise.active #exDetail .exdet-art__img").waitFor();
    await Promise.all([
      gifFailed,
      page.waitForFunction((still) => {
        const img = document.querySelector("#exDetail .exdet-art__img");
        return !!img && img.getAttribute("src") === still && img.complete && img.naturalWidth === 180;
      }, targets.detailGif.still, { timeout: 5000 }),
    ]);
    await settleMotion(page);
    await page.unroute(`**/${targets.detailGif.gif}`);
    const detailGifFallback = await page.evaluate(() => {
      const art = document.querySelector("#exDetail .exdet-art");
      const img = document.querySelector("#exDetail .exdet-art__img");
      return {
        src: img?.getAttribute("src"),
        naturalWidth: img?.naturalWidth,
        artHidden: art?.hidden === true,
        imgHidden: img?.hidden === true,
        title: document.querySelector("#exDetail .exdet__name")?.textContent?.trim(),
      };
    });
    assert(
      gifAborted && detailGifFallback.src === targets.detailGif.still && detailGifFallback.naturalWidth === 180 &&
        !detailGifFallback.artHidden && !detailGifFallback.imgHidden &&
        detailGifFallback.title === targets.detailGif.name,
      "a failed animation GIF keeps the loaded still in place without breaking the exercise view",
      JSON.stringify({ gifAborted, detailGifFallback })
    );
    assert(pageErrors.length === 0, "failed exercise media causes no uncaught page errors", JSON.stringify(pageErrors));
  } finally {
    await context.close();
  }
}

async function main() {
  const browser = await launchChromium();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const dialogs = [];
  let nextDialogAction = "accept";
  page.on("dialog", async dialog => {
    dialogs.push({ type: dialog.type(), message: dialog.message() });
    const action = nextDialogAction;
    nextDialogAction = "accept";
    await dialog[action]();
  });
  const badRequests = [];
  const isExerciseArtwork = (url) => /\/assets\/exercise(s|-stills|-gifs)\//.test(new URL(url).pathname);
  // A lazy still whose row is redrawn while the catalog's chunks arrive is cancelled by the browser: that is an aborted
  // request for artwork that exists, not a request for missing artwork.
  page.on("requestfailed", (r) => {
    if (isExerciseArtwork(r.url()) && !/ERR_ABORTED/.test(r.failure()?.errorText || "")) badRequests.push(`${r.failure()?.errorText || "failed"} ${r.url()}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && isExerciseArtwork(r.url())) badRequests.push(`${r.status()} ${r.url()}`);
  });
  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await reset(page);
    await checkExerciseAnimation(page);
    await openEditor(page);
    const day = (await getState(page)).program[0].day;

    // ---- quick add ----
    await page.click(`#programEditor [data-role="add-exercise"][data-day="${day}"]`);
    await page.waitForSelector("#exPickSheet.is-open .pickrow", { timeout: 5000 });
    const tabs = await page.evaluate(() =>
      [...document.querySelectorAll("#exPickTabs .picktab")].map((b) => b.textContent.trim()));
    assert(
      JSON.stringify(tabs) === JSON.stringify(["Suggested", "Recent", "Yours"]),
      "the quick sheet offers Suggested, Recent and Yours",
      JSON.stringify(tabs)
    );
    const suggested = await page.evaluate(() =>
      [...document.querySelectorAll("#exPickList .pickrow__name")].map((n) => n.textContent.trim()));
    assert(suggested.length > 0 && suggested.length <= 6,
      "suggestions are a short list, not the whole library", `${suggested.length} rows`);
    const onDay = (await getState(page)).program.filter((e) => e.day === day).map((e) => e.name);
    assert(
      !suggested.some((n) => onDay.includes(n)),
      "the day's own exercises are not suggested back to it",
      JSON.stringify(suggested)
    );

    // ---- route into the full library ----
    await page.click("#exPickFull");
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await settleMotion(page);
    assert(
      await page.evaluate(() => getComputedStyle(document.querySelector("nav")).display === "none"),
      "the full library takes the screen instead of adding a nav tab"
    );

    // ---- Back from the library, reached through the picker (R7 J-19) ----
    await page.click("#libBack");
    await page.waitForFunction(() => !document.querySelector("#library")?.classList.contains("active"), undefined, { timeout: 5000 });
    await settleMotion(page);
    const backFocus = await page.evaluate((d) => {
      const el = document.activeElement;
      return {
        tag: el?.tagName, id: el?.id, role: el?.dataset?.role, text: (el?.textContent || "").trim().slice(0, 30),
        add: !!el?.matches?.(`[data-role="add-exercise"][data-day="${d}"]`),
        heading: !!el?.closest?.("#program") && !!el?.matches?.(".page-title,h1,h2"),
      };
    }, day);
    assert(backFocus.add || backFocus.heading,
      "Back from the library lands on the control that opened it, or the Program heading, never <body>", JSON.stringify(backFocus));
    await page.click(`#programEditor [data-role="add-exercise"][data-day="${day}"]`);
    await page.waitForSelector("#exPickSheet.is-open .pickrow", { timeout: 5000 });
    await page.click("#exPickFull");
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await settleMotion(page);

    // ---- artwork contract ----
    // The catalog's 1,345 rows arrive in chunks after the first screenfuls.
    await page.waitForFunction(() => document.querySelectorAll("#libList .librow").length >= 1345, undefined, { timeout: 15000 });
    const media = await page.evaluate(() => ({
      rows: document.querySelectorAll("#libList .librow").length,
      images: document.querySelectorAll("#libList img.exthumb").length,
      empties: document.querySelectorAll("#libList span.exthumb--empty").length,
      emptyHasNoSrc: [...document.querySelectorAll("#libList span.exthumb--empty")].every((s) => !s.getAttribute("src")),
      emptyIsHidden: [...document.querySelectorAll("#libList span.exthumb--empty")].every((s) => s.getAttribute("aria-hidden") === "true"),
      emptyIsBlank: [...document.querySelectorAll("#libList span.exthumb--empty")].every((s) => !s.textContent.trim() && !s.querySelector("img") &&
        s.children.length === 0),
      lazy: [...document.querySelectorAll("#libList img.exthumb")].every((i) => i.loading === "lazy"),
    }));
    assert(media.images === MAPPED, "exactly the mapped exercises show artwork", `${media.images} of ${media.rows}`);
    assert(media.empties === media.rows - MAPPED, "every other row shows an empty tile",
      `${media.empties} empties, ${media.rows} rows`);
    assert(media.emptyHasNoSrc && media.emptyIsBlank,
      "missing library artwork leaves an empty tile with no icon, image or text");
    assert(media.emptyIsHidden, "the empty tile is hidden from screen readers");
    assert(media.lazy, "artwork decodes lazily in a long list");
    await page.waitForFunction(() => [...document.querySelectorAll("#libList img.exthumb")]
      .filter((img) => {
        const rect = img.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight;
      })
      .every((img) => img.complete), undefined, { timeout: 10000 });
    await settleMotion(page);
    assert(
      badRequests.length === 0,
      "no request is issued for missing artwork",
      JSON.stringify(badRequests.slice(0, 4))
    );

    // A preview uses a separate large-artwork renderer from the library rows.
    const missingPreviewId = await page.locator("#libList .librow").filter({ has: page.locator(".exthumb--empty") }).first().locator("[data-lib-preview]").getAttribute("data-lib-preview");
    await page.locator(`[data-lib-preview="${missingPreviewId}"]`).click();
    await page.locator("#exercisePreview.active").waitFor();
    assert(await page.evaluate(id => !window.__repforgeLibraryEntry(id).media, missingPreviewId),
      "the missing-artwork preview uses an unmapped catalog exercise");
    await assertBlankArtwork(page, "#previewBody .exthumb--empty", "library preview");
    await page.locator("#previewBack").click();
    await page.locator("#library.active").waitFor();

    // ---- preview ----
    await page.locator(`#libList [data-lib-preview="${CHIN_UP}"]`).click();
    await page.waitForSelector("#exercisePreview.active", { timeout: 5000 });
    const preview = await page.evaluate(() => ({
      title: document.querySelector(".preview__title")?.textContent?.trim(),
      rows: [...document.querySelectorAll(".preview__row dd")].map((d) => d.textContent.trim()),
      art: !!document.querySelector(".preview .exthumb--lg:not(.exthumb--empty)"),
      alt: document.querySelector(".preview img.exthumb--lg")?.getAttribute("alt"),
      add: document.querySelector("#previewAdd")?.textContent?.trim(),
    }));
    assert(preview.title === "Chin-up", "preview shows the canonical name", JSON.stringify(preview));
    assert(preview.rows[0]?.split(" · ").includes("Lats"), "preview shows the definition's muscles", JSON.stringify(preview.rows));
    assert(preview.art && !!preview.alt,
      "a large illustration is described, unlike the list thumbnails", JSON.stringify([preview.art, preview.alt]));
    const previewPlays = await page.waitForFunction(() =>
      document.querySelector(".preview img.exthumb--lg")?.getAttribute("src") === "assets/exercise-gifs/1326.gif",
      undefined, { timeout: 8000 }).then(() => true, () => false);
    const rowThumb = await page.locator(`#libList .librow:has([data-lib-preview="${CHIN_UP}"]) img.exthumb`).first().getAttribute("src");
    assert(previewPlays && rowThumb === "assets/exercise-stills/1326.webp",
      "the preview plays the animation while its list row keeps the still", JSON.stringify({ previewPlays, rowThumb }));
    // A similar animation names what it shows differently under the picture.
    await page.click("#previewBack");
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await settleMotion(page);
    await page.fill("#libSearch", "Axle strict press");
    await page.waitForSelector('#libList [data-lib-preview="3a05c6f170d880acb429cc22116f4479"]', { timeout: 5000 });
    await page.locator('#libList [data-lib-preview="3a05c6f170d880acb429cc22116f4479"]').click();
    await page.waitForSelector("#exercisePreview.active", { timeout: 5000 });
    const shown = await page.evaluate(() => document.querySelector(".preview .exart-shown")?.textContent.trim());
    assert(shown === "Shown with a barbell, with another grip.",
      "a similar animation's preview names its differences under the picture", String(shown));
    await page.click("#previewBack");
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await settleMotion(page);
    await page.fill("#libSearch", "");
    await page.waitForSelector(`#libList [data-lib-preview="${CHIN_UP}"]`, { timeout: 5000 });
    await page.locator(`#libList [data-lib-preview="${CHIN_UP}"]`).click();
    await page.waitForSelector("#exercisePreview.active", { timeout: 5000 });
    assert(preview.add?.includes(day), "preview offers to add to the day being built", preview.add);
    await page.click("#previewAdd");
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await settleMotion(page);
    const previewFocus = await page.evaluate(() => document.activeElement?.getAttribute("data-lib-preview"));
    assert(previewFocus === CHIN_UP, "closing a preview returns focus to its library row", String(previewFocus));
    let model = await flow(page);
    assert(
      model.selected.includes(CHIN_UP),
      "adding from the preview selects it and returns to the library",
      JSON.stringify(model)
    );

    // ---- multi-select and batch configuration ----
    assert(await toggleRow(page, "Barbell bench press"), "selected a second exercise");
    await page.waitForFunction(() => document.querySelector("#libBarCount")?.textContent?.trim() === "2 selected", undefined, { timeout: 5000 });
    const barText = await page.evaluate(() => ({
      count: document.querySelector("#libBarCount")?.textContent?.trim(),
      cta: document.querySelector("#libPrimary")?.textContent?.trim(),
    }));
    assert(barText.count === "2 selected" && barText.cta === `Add 2 to ${day}`,
      "the action bar counts the selection", JSON.stringify(barText));

    await page.click("#libPrimary");
    await page.waitForFunction(() => window.__repforgeLibraryFlow?.()?.step === "configure"
      && document.querySelectorAll("#libConfigureRows .libcfg").length === 2, undefined, { timeout: 5000 });
    model = await flow(page);
    assert(model.step === "configure", "adding several moves to configuration, not straight into the day");
    const cfgRows = await page.evaluate(() => document.querySelectorAll("#libConfigureRows .libcfg").length);
    assert(cfgRows === 2, "every selected exercise gets a configuration row", `${cfgRows} rows`);

    await page.evaluate(() => {
      const set = (i, field, v) => {
        const el = document.querySelectorAll(`#libConfigureRows [data-cfg-field="${field}"]`)[i];
        if (el) { el.value = String(v); el.dispatchEvent(new Event("input", { bubbles: true })); }
      };
      set(0, "sets", 4); set(0, "min", 8); set(0, "max", 12);
    });
    await page.click("#libPrimary");
    await page.waitForSelector("#program.active", { timeout: 5000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    await settleMotion(page);

    const state = await getState(page);
    const added = state.program.filter((e) => e.day === day && [CHIN_UP, BARBELL_BENCH].includes(e.libraryId));
    assert(added.length === 2, "both exercises land on the day", JSON.stringify(added.map((e) => e.name)));
    const canonicalDay = state.programMeta?.programDefinition?.days?.find((d) => d.name === day);
    const canonicalIds = (canonicalDay?.slots || []).map((slot) => slot.exerciseId);
    assert(canonicalIds.includes(CHIN_UP) && canonicalIds.includes(BARBELL_BENCH),
      "both exercises are slots of the canonical program, not only display rows", JSON.stringify(canonicalIds));
    const configured = added.find((e) => e.libraryId === CHIN_UP);
    assert(
      configured && configured.sets === 4 && configured.min === 8 && configured.max === 12,
      "the configured sets and rep range are what gets saved",
      JSON.stringify(configured)
    );
    const landedOn = await page.evaluate(() =>
      [...document.querySelectorAll(".view.active")].map((v) => v.id).join(","));
    assert(landedOn === "program", "saving the day returns to the program", landedOn);

    // ---- custom exercises, through the UI ----
    await openEditor(page);
    await page.evaluate((d) => window.__repforgeOpenLibrary({ day: d }), day);
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await page.evaluate(() =>
      [...document.querySelectorAll("#libFilters .pchip")].find((b) => b.textContent.trim() === "Legs")?.click());
    await page.fill("#libSearch", "Belt squat");
    await page.waitForFunction(() => window.__repforgeLibraryFlow?.()?.query === "Belt squat", undefined, { timeout: 5000 });
    await page.click("#libCustom");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    assert((await page.inputValue("#exCustomName")) === "Belt squat",
      "the typed search names the new definition");
    await page.click("#exCustomCancel");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await settleMotion(page);
    let resumed = await flow(page);
    assert(resumed.query === "Belt squat" && resumed.muscle === "legs",
      "cancelling a custom detour restores full-library search and filters", JSON.stringify(resumed));
    await page.click("#libCustom");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    const startingEquipment = await page.evaluate(() =>
      document.querySelectorAll("#exCustomEquip .pchip.is-active").length);
    assert(startingEquipment === 0, "a new definition starts with no equipment assumed",
      `${startingEquipment} preselected`);

    // Required fields are actually required.
    await page.click("#exCustomSave");
    await settleMotion(page);
    assert(
      await page.evaluate(() => document.querySelector("#exCustomSheet")?.classList.contains("is-open")),
      "saving without equipment is refused"
    );
    await page.evaluate(() =>
      [...document.querySelectorAll("#exCustomEquip .pchip")].find((b) => b.textContent.trim() === "Machine")?.click());
    await page.click("#exCustomSave");
    await settleMotion(page);
    assert(
      await page.evaluate(() => document.querySelector("#exCustomSheet")?.classList.contains("is-open")),
      "saving without a primary muscle is refused"
    );
    await page.evaluate(() =>
      [...document.querySelectorAll("#exCustomPrimary .pchip")].find((b) => b.textContent.trim() === "Quads")?.click());
    await page.click("#exCustomSave");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    await settleMotion(page);

    model = await flow(page);
    const custom = (await getState(page)).customExercises[0];
    assert(!!custom && custom.name === "Belt squat", "the definition is stored", JSON.stringify(custom));
    assert(
      model && model.selected.includes(custom.id),
      "creating from the library returns to it with the new exercise selected",
      JSON.stringify(model)
    );
    assert(model.query === "Belt squat" && model.muscle === "legs",
      "creating a custom exercise does not reset the browse context", JSON.stringify(model));

    // Editing it is reachable from Yours.
    await page.evaluate(() => {
      [...document.querySelectorAll("#libTabs .picktab")].find((b) => b.textContent.trim() === "Yours")?.click();
    });
    await page.waitForFunction(() => window.__repforgeLibraryFlow?.()?.tab === "yours"
      && document.querySelectorAll("#libList .librow__edit").length >= 1, undefined, { timeout: 5000 });
    const editable = await page.evaluate(() => document.querySelectorAll("#libList .librow__edit").length);
    assert(editable >= 1, "custom exercises carry an edit affordance in Yours", `${editable} found`);
    await page.click("#libList .librow__edit");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    assert(
      (await page.inputValue("#exCustomName")) === "Belt squat",
      "editing opens the existing definition, not a blank form"
    );
    await page.fill("#exCustomName", "Belt squat (blue)");
    await page.click("#exCustomSave");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    await settleMotion(page);
    const editedList = (await getState(page)).customExercises;
    assert(
      editedList.length === 1 && editedList[0].name === "Belt squat (blue)",
      "editing changes the definition instead of adding another",
      JSON.stringify(editedList.map((e) => e.name))
    );
    resumed = await flow(page);
    assert(resumed.tab === "yours" && resumed.selected.includes(custom.id),
      "editing a custom exercise restores the Yours tab and selection", JSON.stringify(resumed));

    // A name that already exists offers the existing one.
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await page.fill("#libSearch", "Chin-up");
    await page.waitForFunction(() => window.__repforgeLibraryFlow?.()?.query === "Chin-up", undefined, { timeout: 5000 });
    await page.click("#libCustom");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    await page.evaluate(() => {
      [...document.querySelectorAll("#exCustomEquip .pchip")].find((b) => b.textContent.trim() === "Machine")?.click();
      [...document.querySelectorAll("#exCustomPrimary .pchip")].find((b) => b.textContent.trim() === "Lats")?.click();
    });
    await page.click("#exCustomSave");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    await settleMotion(page);
    const afterDup = (await getState(page)).customExercises;
    assert(
      afterDup.length === 1,
      "a duplicate name offers the existing exercise instead of forking it",
      JSON.stringify(afterDup.map((e) => e.name))
    );

    // Duplicate acknowledgement belongs to the exact existing entry, even
    // when custom creation starts from the ordinary library route.
    const standardBefore = await getState(page);
    const standardA = await page.evaluate((id) => window.__repforgeLibraryEntry(id), SMITH_BENCH);
    const standardB = await page.evaluate((id) => window.__repforgeLibraryEntry(id), BARBELL_BENCH);
    await page.fill("#libSearch", standardA.name);
    await page.click("#libCustom");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    await page.locator("#exCustomName").fill(standardA.name);
    let dialogCount = dialogs.length;
    nextDialogAction = "dismiss";
    await page.click("#exCustomSave");
    assert(dialogs.length === dialogCount + 1 && dialogs[dialogCount]?.type === "confirm" &&
      dialogs[dialogCount].message.includes(standardA.name),
      "ordinary custom creation confirms duplicate A before custom validation", JSON.stringify(dialogs.slice(dialogCount)));

    await page.locator("#exCustomName").fill(standardB.name);
    await page.locator('#exCustomEquip .pchip[aria-pressed="false"]').first().click();
    await page.locator('#exCustomPrimary .pchip[aria-pressed="false"]').first().click();
    dialogCount = dialogs.length;
    nextDialogAction = "accept";
    await page.click("#exCustomSave");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await page.waitForFunction(({ id, previousCustomIds }) => {
      const selected = window.__repforgeLibraryFlow()?.selected || [];
      return selected.includes(id) || selected.some(selectedId =>
        selectedId.startsWith("custom:") && !previousCustomIds.includes(selectedId));
    }, { id: standardB.id, previousCustomIds: (standardBefore.customExercises || []).map(entry => entry.id) }, { timeout: 5000 });
    assert(dialogs.length === dialogCount + 1 && dialogs[dialogCount]?.type === "confirm" &&
      dialogs[dialogCount].message.includes(standardB.name),
      "declining duplicate A does not suppress B's confirmation in ordinary custom creation", JSON.stringify(dialogs.slice(dialogCount)));
    const standardAfter = await getState(page);
    assert(JSON.stringify(standardAfter.customExercises || []) === JSON.stringify(standardBefore.customExercises || []),
      "accepting B in ordinary custom creation does not append a custom definition", JSON.stringify(standardAfter.customExercises));
    assert((await flow(page)).selected.includes(standardB.id),
      "ordinary custom creation routes the accepted duplicate to B's exact library identity", JSON.stringify(await flow(page)));

    const existingCustom = (standardBefore.customExercises || [])[0];
    const dialogsBeforeEdit = dialogs.length;
    await page.evaluate((id) => window.__repforgeEditCustom(id), existingCustom.id);
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    await page.locator("#exCustomName").fill(standardA.name);
    await page.click("#exCustomSave");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    const editedDuplicate = (await getState(page)).customExercises.find(entry => entry.id === existingCustom.id);
    assert(dialogs.length === dialogsBeforeEdit,
      "editing an existing custom definition does not enter new-definition duplicate confirmation", JSON.stringify(dialogs.slice(dialogsBeforeEdit)));
    assert(editedDuplicate?.id === existingCustom.id && editedDuplicate.name === standardA.name,
      "editing a custom name that matches a built-in preserves the existing custom identity", JSON.stringify(editedDuplicate));

    await page.evaluate((id) => window.__repforgeEditCustom(id), existingCustom.id);
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    await page.locator("#exCustomName").fill(existingCustom.name);
    await page.click("#exCustomSave");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });

    const beforeRapidSave = await getState(page);
    const rapidName = "Rapid save custom";
    await page.fill("#libSearch", rapidName);
    await page.click("#libCustom");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    await page.locator("#exCustomName").fill(rapidName);
    await page.locator('#exCustomEquip .pchip[aria-pressed="false"]').first().click();
    await page.locator('#exCustomPrimary .pchip[aria-pressed="false"]').first().click();
    const rapidSubmitState = await page.evaluate(() => {
      const save = document.querySelector("#exCustomSave");
      save.click();
      const state = {
        saveDisabled: save.disabled,
        saveLabel: save.textContent,
        cancelDisabled: document.querySelector("#exCustomCancel").disabled,
        sheetBusy: document.querySelector("#exCustomSheet").getAttribute("aria-busy") === "true",
      };
      document.querySelector("#exCustomCancel").click();
      save.click();
      return state;
    });
    assert(rapidSubmitState.saveDisabled && rapidSubmitState.cancelDisabled && rapidSubmitState.sheetBusy &&
      rapidSubmitState.saveLabel === "Saving…",
      "an asynchronous custom save disables repeat actions and announces its visible busy state", JSON.stringify(rapidSubmitState));
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await page.waitForFunction(() => {
      const toast = document.querySelector("#toast");
      return toast && !toast.classList.contains("hidden") && toast.textContent === "Exercise created.";
    }, undefined, { timeout: 5000 });
    await page.waitForFunction(() => document.querySelector("#toast")?.classList.contains("hidden"), undefined, { timeout: 5000 });
    const afterRapidSave = await getState(page);
    assert((afterRapidSave.customExercises || []).filter(entry => entry.name === rapidName).length === 1 &&
      (afterRapidSave.customExercises || []).length === (beforeRapidSave.customExercises || []).length + 1,
      "rapid repeated Save clicks create one custom definition", JSON.stringify(afterRapidSave.customExercises));

    // An unused definition is deleted through the visible editor action.
    await page.evaluate((id) => window.__repforgeEditCustom(id), editedList[0].id);
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    const deleteUi = await page.evaluate(() => ({
      inUse: !document.querySelector("#exCustomInUse")?.classList.contains("hidden"),
      button: document.querySelector("#exCustomDelete")?.textContent?.trim(),
      visible: !document.querySelector("#exCustomDelete")?.classList.contains("hidden"),
    }));
    assert(!deleteUi.inUse && deleteUi.visible && /delete/i.test(deleteUi.button),
      "an unused definition offers Delete without an in-use warning", JSON.stringify(deleteUi));
    await page.evaluate(() => {
      const io = window.RepForgeDurableState.storageIO;
      const writeIdb = io.writeIdb;
      io.writeIdb = snapshot => new Promise((resolve, reject) => {
        window.__releaseCustomDeleteWrite = () => writeIdb.call(io, snapshot).then(resolve, reject);
      });
    });
    await page.click("#exCustomDelete");
    await page.waitForFunction(() => typeof window.__releaseCustomDeleteWrite === "function", undefined, { timeout: 5000 });
    const deleting = await page.evaluate(() => ({
      saveLabel: document.querySelector("#exCustomSave")?.textContent?.trim(),
      saveDisabled: document.querySelector("#exCustomSave")?.disabled,
      deleteLabel: document.querySelector("#exCustomDelete")?.textContent?.trim(),
      deleteDisabled: document.querySelector("#exCustomDelete")?.disabled,
      cancelDisabled: document.querySelector("#exCustomCancel")?.disabled,
      sheetBusy: document.querySelector("#exCustomSheet")?.getAttribute("aria-busy") === "true",
    }));
    assert(deleting.saveLabel === "Save" && deleting.saveDisabled && deleting.deleteLabel === "Deleting…" &&
      deleting.deleteDisabled && deleting.cancelDisabled && deleting.sheetBusy,
      "an in-flight custom delete announces deletion and disables every competing action", JSON.stringify(deleting));
    await page.evaluate(() => window.__releaseCustomDeleteWrite());
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await page.evaluate(() => window.__repforgeStorage.flush());
    await settleMotion(page);
    const remains = (await getState(page)).customExercises.some((e) => e.id === editedList[0].id);
    assert(!remains, "the visible Delete action removes an unused definition");

    // The full Library's final Save must wait for both durable replicas before
    // closing or announcing a successful Program edit.
    await reset(page);
    const partialTarget = await page.evaluate(async () => {
      const saved = await window.__repforgeSaveCustomExercise({
        name: "Partial library add", equipment: ["machine"], primary: "Chest", secondary: "", notes: "",
      });
      return saved.entry?.id || null;
    });
    assert(!!partialTarget, "a custom definition is available for the partial library-write fixture");
    await page.evaluate(() => window.__repforgeOpenLibrary({}));
    await page.waitForSelector(`#libList [data-lib-toggle="${partialTarget}"]`, { timeout: 5000 });
    await page.locator(`#libList [data-lib-toggle="${partialTarget}"]`).click();
    await page.click("#libPrimary");
    await page.waitForSelector(`#libConfigureRows [data-cfg="${partialTarget}"]`, { timeout: 5000 });
    await page.evaluate(() => {
      const io = window.RepForgeDurableState.storageIO;
      window.__libraryWriteIdb = io.writeIdb;
      io.writeIdb = () => Promise.resolve(false);
    });
    await page.click("#libPrimary");
    await page.waitForFunction(() => {
      const toast = document.querySelector("#toast");
      return toast && !toast.classList.contains("hidden");
    }, undefined, { timeout: 10000 });
    const partialUi = await page.evaluate(() => ({
      libraryOpen: document.querySelector("#library")?.classList.contains("active") === true,
      toast: document.querySelector("#toast")?.textContent?.trim() || "",
    }));
    assert(partialUi.libraryOpen && !/exercises? added/.test(partialUi.toast),
      "a one-replica full-library Program write is not presented as success", JSON.stringify(partialUi));
    await page.evaluate(() => {
      const io = window.RepForgeDurableState.storageIO;
      if (window.__libraryWriteIdb) io.writeIdb = window.__libraryWriteIdb;
    });
    await checkFocusAndExerciseArtwork(browser);
    await checkExerciseMediaFallback(browser);
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(`\nlibrary flow: ${results.passed} passed, ${results.failed} failed`);
  if (results.failed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
