#!/usr/bin/env node
/**
 * Cloudflare Pages deploy output for the trainer site (studio.taurifer.com).
 * dist-studio/ holds exactly the files studio/studio-assets.js names, copied
 * byte for byte: the page at the root, the site's modules under studio/, and
 * the app's shared modules at their repository paths. Nothing is transformed
 * and nothing is fetched. A missing file, a file outside the inventory, a
 * private repository path or one of the app's own shell files fails the build.
 *
 * Usage: node scripts/build-studio-dist.mjs [--out <directory>]
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const allowedExtension = /\.(?:js|json|css|html|webmanifest|svg|png|webp|woff2)$/i;
/** Never published by the trainer site: repository sources, and the app's own shell, entry and worker. */
export const PRIVATE = Object.freeze(["plans", "docs", "test", "tools", "services", "scripts", "programlab", "advisor-plans",
  ".git", ".github", ".claude", ".agents", "node_modules", "studio/test", "AGENTS.md", "README.md", "CLAUDE.md",
  "app.js", "sw.js", "manifest.webmanifest", "durable-state.js", "state-schema.js", "telemetry.js", "posthog-init.js", "posthog-config.js"]);

function safePath(name) {
  if (typeof name !== "string" || !name || name.startsWith("/") || name.includes("\\") || /[:?#]/.test(name)
    || name.split("/").some((part) => part === "" || part === "." || part === "..")) throw new Error("Not a local source path: " + name);
  if (!allowedExtension.test(name)) throw new Error("Unexpected public asset: " + name);
  return name;
}

const allowedHostFiles = new Set(["robots.txt", "404.html", "_headers"]);
function safeHostPath(name) {
  if (typeof name !== "string" || !allowedHostFiles.has(name)) throw new Error("Unexpected host control file: " + name);
  return name;
}

/** [source path in the repository, published path] for every file of the site. */
export function studioFiles(assets = require(join(ROOT, "studio/studio-assets.js"))) {
  const files = [
    ...assets.root.map((name) => ["studio/" + safePath(name), name]),
    ...(assets.host || []).map((name) => ["studio/" + safeHostPath(name), name]),
    ...assets.own.map((name) => [safePath(name), name]),
    ...(assets.lazy || []).map((name) => [safePath(name), name]),
    ...assets.shared.map((name) => [safePath(name), name]),
  ];
  for (const name of [...assets.own, ...(assets.lazy || [])]) if (!name.startsWith("studio/") || name.startsWith("studio/test/")) throw new Error("A site module must live in studio/: " + name);
  for (const name of assets.shared) if (name.startsWith("studio/")) throw new Error("A shared file must not live in studio/: " + name);
  const published = files.map(([, target]) => target);
  const repeated = published.filter((target, index) => published.indexOf(target) !== index);
  if (repeated.length) throw new Error("Published twice: " + repeated.join(", "));
  for (const name of assets.shared) {
    if (PRIVATE.some((blocked) => name === blocked || name.startsWith(blocked + "/"))) throw new Error("Private path in the trainer site: " + name);
  }
  return files;
}

function walk(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name), base) : [relative(base, join(dir, entry.name)).split(sep).join("/")]);
}

export function buildStudioDist({ outDir = join(ROOT, "dist-studio"), sourceDir = ROOT, assets } = {}) {
  const out = resolve(outDir);
  const source = resolve(sourceDir);
  if (out === source || source.startsWith(out + sep)) throw new Error("Output must not contain the source checkout");
  for (const reserved of ["dist", "studio"]) {
    const path = join(source, reserved);
    if (out === path || out.startsWith(path + sep)) throw new Error("Trainer site output must stay outside " + reserved + "/");
  }
  const files = studioFiles(assets || require(join(source, "studio/studio-assets.js")));
  for (const [from] of files) {
    if (!existsSync(join(source, from)) || !statSync(join(source, from)).isFile()) throw new Error("Missing required asset: " + from);
  }
  if (existsSync(out)) rmSync(out, { recursive: true, force: true });
  for (const [from, to] of files) {
    mkdirSync(dirname(join(out, to)), { recursive: true });
    copyFileSync(join(source, from), join(out, to));
  }
  const written = walk(out).sort();
  const expected = files.map(([, to]) => to).sort();
  if (JSON.stringify(written) !== JSON.stringify(expected)) throw new Error("dist-studio does not match the inventory");
  return { outDir: out, files: written };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flag = process.argv.indexOf("--out");
  const result = buildStudioDist(flag > 0 ? { outDir: process.argv[flag + 1] } : {});
  console.log(`Prepared Cloudflare Pages dist-studio/ with ${result.files.length} files`);
}
