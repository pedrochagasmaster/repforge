#!/usr/bin/env node
/**
 * STD-2: the landing is the boot surface until onboarding, so every image it
 * can show must be in the installed shell. Its two real-app shots load lazily
 * and follow the language and the theme (the proof is the app's own markup and
 * needs no image), so a first launch that goes offline before scrolling would otherwise
 * find them missing. This installs the real worker, goes offline without
 * visiting the lower bands, and fetches every image the landing's own markup
 * can ask for, in both languages and both themes.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { launchChromium, waitForAppBoot, waitForWorkerTakeover } from "./browser.mjs";
import { parseCacheDeclaration } from "../tools/release-inventory.mjs";
import { startStaticServer } from "./lib/static-server.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const currentCache = parseCacheDeclaration(readFileSync(join(ROOT, "sw.js"), "utf8")).cacheName ?? undefined;
assert(currentCache, "the worker names its cache");

const host = await startStaticServer();
const base = host.base;

const browser = await launchChromium();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
let failures = 0;
try {
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base });
  await waitForWorkerTakeover(page, { cache: currentCache, timeout: 20000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 10000 });
  await waitForAppBoot(page, { base });
  assert.equal(await page.evaluate(() => !document.querySelector("#firstRun")?.classList.contains("hidden")), true,
    "a fresh device boots into the landing");

  // Every image the landing's markup can request, read from that markup.
  const wanted = await page.evaluate(() => {
    const out = new Set(["assets/brand/mark.png"]);
    const shots = new Set([...document.querySelectorAll("#firstRun [data-shot]")].map((el) => el.dataset.shot));
    for (const lang of ["en", "pt"]) {
      for (const shot of shots) for (const theme of ["light", "dark"]) out.add(`assets/brand/${shot}-${lang}-${theme}.webp`);
    }
    return { urls: [...out], shots: [...shots] };
  });
  // One capture since the feature tabs replaced the chart image (2026-10-30): the paste review.
  assert(wanted.shots.length >= 1, `the landing names its shots: ${JSON.stringify(wanted)}`);

  await context.setOffline(true);
  const results = await page.evaluate(async (urls) => {
    const out = [];
    for (const url of urls) {
      try {
        const response = await fetch(url);
        const blob = response.ok ? await response.blob() : null;
        out.push({ url, ok: response.ok, type: blob?.type || "", size: blob?.size || 0 });
      } catch (error) {
        out.push({ url, ok: false, error: String(error) });
      }
    }
    return out;
  }, wanted.urls);
  for (const result of results) {
    const good = result.ok && result.size > 0 && /^image\//.test(result.type);
    if (!good) failures += 1;
    console.log(`  ${good ? "✓" : "✗"} STD-2: ${result.url} is served offline by the installed worker${good ? "" : ` (${JSON.stringify(result)})`}`);
  }
} finally {
  await context.close();
  await browser.close();
  host.close();
}
console.log(`Landing offline images: ${failures === 0 ? "all" : `${failures} missing of the`} landing images served offline`);
if (failures) process.exit(1);
