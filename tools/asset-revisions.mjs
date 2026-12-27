#!/usr/bin/env node
/* Release revisions of Taurifer's query-versioned shell assets (owner bug, 2026-11-06).
 *
 * A browser (its HTTP cache, or an older service worker's cache) can answer an unchanged URL with the previous
 * release's bytes during an update. A script or stylesheet whose content changes must therefore change URL: its
 * `?v=` revision in index.html (and the exact precache URL in sw.js). This check compares the branch with its fork
 * point on main: every versioned asset whose bytes changed must carry a revision above the one it had there.
 *
 *   node tools/asset-revisions.mjs [base-ref]   exit 1 when a changed asset kept its revision
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseIndexHtml } from "./release-inventory.mjs";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Every local script and stylesheet index.html loads, with its `?v=` revision or null. */
export function shellAssets(index = readFileSync(join(ROOT, "index.html"), "utf8")) {
  const { scripts, stylesheets } = parseIndexHtml(index);
  const asset = (url, revision, kind) => ({ file: url.split("?")[0], url, revision, kind });
  return [
    ...stylesheets.filter((sheet) => !sheet.external).map((sheet) => asset(sheet.href, sheet.revision, "style")),
    ...scripts.filter((script) => !script.external).map((script) => asset(script.src, script.revision, "script")),
  ];
}

/** The versioned assets whose content changed since `base` without a revision above the one they had there.
 *  `read(ref, file)` returns a file's text at a ref (null when absent); `head` is the working copy. */
export function staleRevisions({ read, base }) {
  const now = shellAssets(read("head", "index.html"));
  const before = new Map(shellAssets(read(base, "index.html") || "").map((asset) => [asset.file, asset.revision]));
  const problems = [];
  for (const asset of now.filter((item) => item.revision != null)) {
    const previous = read(base, asset.file);
    if (previous == null || previous === read("head", asset.file)) continue;
    const had = before.get(asset.file);
    if (had != null && !(asset.revision > had)) {
      problems.push(`${asset.file} changed but is still ?v=${asset.revision} (it was ?v=${had} on main): its index.html URL, its sw.js precache URL and CACHE ` +
        `need the next free revision; node tools/bump-revisions.mjs writes all three`);
    }
  }
  return problems;
}

// app.js is larger than Node's default 1 MiB output buffer.
const git = (args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
/** The fork point with main, or null where there is no history to compare with. While a merge is open it is the one
 *  the finished merge will have, so what main brought in does not read as this branch's change. */
export function forkPoint(requested) {
  for (const ref of requested ? [requested] : ["origin/main", "main"]) {
    for (const heads of [["HEAD", "MERGE_HEAD"], ["HEAD"]]) {
      try { return git(["merge-base", ref, ...heads]).trim(); } catch {}
    }
  }
  return null;
}
/** A file's text at `ref`, or null when the ref has no such file. Any other git failure stops the check. */
export function readAt(ref, file) {
  try { return git(["show", `${ref}:${file}`]); }
  catch (error) {
    if (error.status === 128) return null;
    throw error;
  }
}
/** The tracked paths `base` and the working copy disagree on. One git process answers for every asset. */
function changedSince(base) {
  return new Set(git(["diff", "--name-only", "--no-renames", "--no-ext-diff", "-z", base]).split("\0").filter(Boolean));
}
/** Reads files at `base` and in the working copy. An unchanged file is read from disk, so git starts only for the rest.
 *  An untracked file reads as unchanged; staleRevisions skips it either way, as it had no revision at `base`. */
export function gitReader(base) {
  const changed = changedSince(base);
  return (ref, file) => {
    if (ref === "head" || !changed.has(file)) return readFileSync(join(ROOT, file), "utf8");
    return readAt(base, file);
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = forkPoint(process.argv[2]);
  if (!base) { console.error("asset revisions: no fork point with main to compare with"); process.exit(1); }
  const problems = staleRevisions({ read: gitReader(base), base });
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  console.log(`asset revisions: every changed versioned asset moved its revision since ${base.slice(0, 8)}`);
}
