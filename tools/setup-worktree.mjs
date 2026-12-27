#!/usr/bin/env node
/**
 * Give this checkout the pinned test packages (TypeScript, Playwright, fast-check) that the checks and suites import.
 *
 *   node tools/setup-worktree.mjs          link test/node_modules; the first run for a lockfile installs it once
 *
 * One install per test/package-lock.json lives in the user cache, and every worktree links to it. A link to another
 * worktree's folder breaks when that worktree goes; one install per worktree costs disk and minutes. A real
 * test/node_modules folder (CI, `npm ci --prefix test`) is left as it is. Browsers are not installed.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { askedForHelp } from "./usage.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFESTS = ["package.json", "package-lock.json"];

/** Where the packages of this checkout's lockfile live, whether or not they are installed yet. */
export function sharedPackages(root = ROOT, cache = process.env.XDG_CACHE_HOME || join(homedir(), ".cache")) {
  const hash = createHash("sha256");
  for (const file of MANIFESTS) hash.update(readFileSync(join(root, "test", file)));
  return join(cache, "taurifer-test-packages", hash.digest("hex").slice(0, 16), "node_modules");
}

function npmInstall(cwd) {
  execFileSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"], { cwd, stdio: ["ignore", "ignore", "inherit"] });
}

/** Installs into a temporary sibling and renames it into place, so a stopped or concurrent run leaves no half install. */
function installShared(root, shared, install) {
  const home = dirname(shared);
  mkdirSync(dirname(home), { recursive: true });
  const staging = mkdtempSync(`${home}-`);
  try {
    for (const file of MANIFESTS) copyFileSync(join(root, "test", file), join(staging, file));
    install(staging);
    if (existsSync(shared)) return;
    renameSync(staging, home);
    chmodSync(shared, 0o555); // `ln -s <other> test/node_modules` follows our link and would write into every worktree's packages
  } finally { rmSync(staging, { recursive: true, force: true }); }
}

/** Returns what test/node_modules is now: `kept` (a real folder), `linked`, or `already linked`. */
export function setupWorktree({ root = ROOT, shared = sharedPackages(root), install = npmInstall } = {}) {
  const target = join(root, "test", "node_modules");
  const current = lstatSync(target, { throwIfNoEntry: false });
  if (current && !current.isSymbolicLink()) return "kept";
  if (!existsSync(shared)) installShared(root, shared, install);
  if (current && readlinkSync(target) === shared) return "already linked";
  if (current) rmSync(target);
  symlinkSync(shared, target, "dir");
  return "linked";
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (askedForHelp(import.meta.url)) process.exit(0);
  console.log(`test/node_modules: ${setupWorktree()}`);
}
