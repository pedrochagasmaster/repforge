#!/usr/bin/env node
/**
 * Cloudflare Pages deploy output. Never publish the repository root.
 * dist/ holds exactly the files the app references: the service worker's
 * release inventory (ASSETS), index.html's scripts, stylesheets, icons and
 * images, the public landing pages and their images, the manifest icons,
 * stylesheet url()s, catalog media, and the service worker itself. plans/,
 * docs/, test/, tools/, services/, research data and markdown are never
 * referenced, so they are never published.
 *
 * Run after scripts/generate-posthog-config.mjs, which writes
 * posthog-config.js and its index.html tag; both are copied when present.
 *
 * This is a deployment boundary, not a license/provenance remediation:
 * the runtime exercise catalog itself still needs separate legal review.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { renderPublicLanding } from "./render-public-landing.mjs";
import { readReleaseInventory } from "../tools/release-inventory.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "dist");
const allowedExtension = /\.(?:js|json|css|html|webmanifest|svg|png|webp|gif|woff2)$/i;
const read = (file) => readFileSync(join(ROOT, file), "utf8");

function localPath(url) {
  if (/^(?:[a-z]+:|\/\/|#)/i.test(url)) return null;
  const path = new URL(url, "https://app.test/").pathname.slice(1);
  return path === "" ? "index.html" : decodeURIComponent(path);
}

const html = read("index.html");
// Required files fail the build when missing; optional ones are copied when present.
const required = new Set(["index.html", "sw.js", "manifest.webmanifest", "landing/entry.js", "landing/public.css"]);
const optional = new Set();
const inventory = readReleaseInventory(ROOT);
for (const asset of inventory.assets) (asset.required ? required : optional).add(localPath(asset.url));
for (const url of [...inventory.scripts.map((script) => script.src), ...inventory.stylesheets.map((sheet) => sheet.href)]) required.add(localPath(url));
const media = [
  ...[...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(m => m[1]),
  ...JSON.parse(read("manifest.webmanifest")).icons.map(icon => icon.src),
  ...["styles.css", "motion-polish.css"].flatMap(file => [...read(file).matchAll(/url\(\s*["']?([^"')]+)/g)].map(m => m[1])),
  ...[...read("exercises.js").matchAll(/"media":"([^"]+)"/g)].map(m => m[1]),
  // A still's animation is never written out: app.js (exerciseAnimation) derives it
  // from the still's dataset id, so publish it from the same rule.
  ...[...read("exercises.js").matchAll(/"media":"assets\/exercise-stills\/(\d{4})\.webp"/g)].map(m => `assets/exercise-gifs/${m[1]}.gif`),
];
const publicPages = {
  "index.html": renderPublicLanding(ROOT, "pt", { appShell: html }),
  "en/index.html": renderPublicLanding(ROOT, "en"),
};
// The public pages show illustrations that the app itself no longer loads.
for (const page of Object.values(publicPages)) {
  for (const [, url] of page.matchAll(/<img src="([^"]+)"/g)) required.add(localPath(url));
  // Its link preview names the picture by absolute URL, because crawlers need one.
  for (const [, url] of page.matchAll(/<meta property="og:image" content="([^"]+)"/g)) required.add(new URL(url).pathname.slice(1));
}
for (const url of media) {
  const path = localPath(url);
  if (path && !required.has(path)) optional.add(path);
}
required.delete(null);
// posthog-config.js is precached as optional but must ship whenever index.html loads it.
if (/<script src="posthog-config\.js\?/.test(html)) { optional.delete("posthog-config.js"); required.add("posthog-config.js"); }

// The managed-import Worker (services/program-import) answers this URL on the apex
// once deployed. Until then, and on every preview, Pages serves this disabled default,
// so the app's availability probe is a quiet 200 instead of a 404 or the app shell.
const serviceDefaults = new Set(["api/program-import/config"]);
for (const file of serviceDefaults) required.add(file);

// Host crawl-control, true-404 and Cloudflare Pages header files published at site root.
const hostControlFiles = new Set(["robots.txt", "sitemap.xml", "404.html", "_headers"]);
for (const file of hostControlFiles) required.add(file);

const present = (relative) => existsSync(join(ROOT, relative)) && statSync(join(ROOT, relative)).isFile();
function copyFile(relative) {
  if (!allowedExtension.test(relative) && !serviceDefaults.has(relative) && !hostControlFiles.has(relative)) {
    throw new Error("Unexpected public asset: " + relative);
  }
  mkdirSync(dirname(join(OUT, relative)), { recursive: true });
  copyFileSync(join(ROOT, relative), join(OUT, relative));
}

if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const file of required) {
  if (!present(file)) throw new Error("Missing required asset: " + file);
  copyFile(file);
}
for (const file of optional) {
  if (present(file)) copyFile(file);
  else if (file !== "posthog-config.js") console.warn("Referenced file not in the repository, not published: " + file);
}
for (const [file, page] of Object.entries(publicPages)) {
  mkdirSync(dirname(join(OUT, file)), { recursive: true });
  writeFileSync(join(OUT, file), page);
}

// Enforce the private evidence boundary after assembling the artifact.
for (const sensitive of ["plans", "docs", "test", "tools", "services", ".github", "scripts", "AGENTS.md", "README.md"]) {
  if (existsSync(join(OUT, sensitive))) throw new Error("Sensitive repository path in public output: " + sensitive);
}
const count = (dir) => readdirSync(dir, { withFileTypes: true })
  .reduce((n, entry) => n + (entry.isDirectory() ? count(join(dir, entry.name)) : 1), 0);
console.log(`Prepared Cloudflare Pages dist/ with ${count(OUT)} runtime files`);
