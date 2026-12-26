#!/usr/bin/env node
/* Renders assets/brand/social-{pt,en}.png: the 1200x630 picture that a chat app or a
   social network shows beside a shared taurifer.com link (og:image).

   Each card is the public landing's own hero, laid out again at 1200x630. The page comes
   from scripts/render-public-landing.mjs, so the headline, the exercise name and the
   engine's numbers are the ones on the site, and this file holds layout only. Re-run it
   when any of them changes. Like every other brand file, the output is replaced wholesale
   and never hand-edited.

     (cd test && npm ci && npx playwright install chromium)
     node tools/build-social-cards.mjs [out-dir]

   A maintenance script, not part of any build. */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { publicLandingLocales, renderPublicLanding, SOCIAL_CARD } from "../scripts/render-public-landing.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(process.argv[2] || join(ROOT, "assets", "brand"));
const ORIGIN = "https://taurifer.com";
const TYPES = { ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" };

const CARD_CSS = `
  html, body.public-landing { width: ${SOCIAL_CARD.width}px; height: ${SOCIAL_CARD.height}px; overflow: hidden; }
  .public-landing :is(nav, .top__about, .top__cta, .lede, .actions, .hero .plate, .tour, .data, .close, .foot) { display: none; }
  .public-landing .wrap { max-width: none; padding: 0; }
  .public-landing .top { position: absolute; left: 64px; top: 52px; border: 0; }
  .public-landing .top .wrap { min-height: 0; }
  .public-landing .brand { gap: 16px; min-height: 0; font-size: 34px; }
  .public-landing .brand img { width: 60px; height: 60px; padding: 4px; border-radius: 15px; }
  .public-landing main { height: 100%; }
  .public-landing .hero { height: 100%; }
  .public-landing .hero .wrap { display: block; }
  .public-landing .hero__copy { position: absolute; left: 64px; top: 158px; bottom: 56px; width: 580px; display: flex; flex-direction: column; justify-content: space-between; }
  .public-landing h1 { font-size: 66px; }
  .public-landing .chips { flex-direction: column; gap: 8px; margin: 0; font-size: 27px; line-height: 1.35; }
  .public-landing .chips li { gap: 12px; }
  .public-landing .chips li::before { width: 28px; height: 28px; }
  .public-landing .hero__stage { position: absolute; right: 56px; top: 56px; }
  .public-landing .phone { zoom: 1.6; width: 294px; height: 372px; margin: 0; }
`;

let chromium;
try {
  ({ chromium } = createRequire(join(ROOT, "test", "package.json"))("playwright"));
} catch {
  console.error("Chromium is missing. Install the browser suites' dependencies first:");
  console.error("  (cd test && npm ci && npx playwright install chromium)");
  process.exit(2);
}

const browser = await chromium.launch({
  headless: true,
  ...(process.env.REPFORGE_CHROME && existsSync(process.env.REPFORGE_CHROME)
    ? { executablePath: process.env.REPFORGE_CHROME }
    : {}),
});
try {
  for (const [language, { path }] of Object.entries(publicLandingLocales)) {
    const page = await browser.newPage({ viewport: SOCIAL_CARD, colorScheme: "light" });
    const html = renderPublicLanding(ROOT, language).replace("</head>", `<style>${CARD_CSS}</style></head>`);
    // Nothing leaves this machine: the page and its files are answered from the repository.
    await page.route("**/*", (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === path) return route.fulfill({ contentType: "text/html", body: html });
      const file = join(ROOT, pathname);
      const contentType = TYPES[extname(file)];
      return contentType && existsSync(file) ? route.fulfill({ contentType, body: readFileSync(file) }) : route.abort();
    });
    await page.goto(ORIGIN + path);
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot();
    writeFileSync(join(OUT, `social-${language}.png`), png);
    console.log(`social-${language}.png: ${SOCIAL_CARD.width}x${SOCIAL_CARD.height}, ${(png.length / 1024).toFixed(1)} kB`);
    await page.close();
  }
} finally {
  await browser.close();
}
