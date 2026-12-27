#!/usr/bin/env node
/**
 * Do the release bookkeeping of this branch: every revision that must move because a shipped file changed.
 *
 *   node tools/bump-revisions.mjs           write the revisions
 *   node tools/bump-revisions.mjs --check   exit 1 and name what is missing, write nothing
 *
 * It moves the `?v=` of each changed script or stylesheet in index.html, its precache URL and CACHE in sw.js, and, when
 * a file the trainer site ships changed, REVISION in studio/studio-assets.js with its fingerprint in
 * studio/test/sw.test.mjs. The number is the next one above main and above every branch pushed in the last two weeks,
 * so a branch without a pull request counts too. A number this branch already holds alone is kept. Run it again after
 * merging main: it moves only what still needs to move.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { studioFiles } from "../scripts/build-studio-dist.mjs";
import { ROOT, forkPoint, gitReader, shellAssets } from "./asset-revisions.mjs";
import { parseCacheDeclaration } from "./release-inventory.mjs";
import { askedForHelp } from "./usage.mjs";

const STUDIO_ASSETS = "studio/studio-assets.js", STUDIO_TEST = "studio/test/sw.test.mjs";
const STUDIO_REVISION = /^(\s*REVISION: )(\d+)(,)/m;
const STUDIO_RECORD = /(const RECORDED = \{ revision: )(\d+)(, sha256: ")([0-9a-f]{64})(" \};)/;
const RECENT_DAYS = 14;

const git = (args, input) => execFileSync("git", args, { cwd: ROOT, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
const disk = (file) => readFileSync(join(ROOT, file), "utf8");

/** The lowest revision above main that no other branch holds; `own` is kept when it is already one. */
export function freeRevision({ main, own, others }) {
  const taken = new Set(others);
  if (own > main && !taken.has(own)) return own;
  return Math.max(main, ...taken) + 1;
}

/** index.html and sw.js with the changed assets and CACHE at `next`. `assets` are the index's changed versioned assets. */
export function moveShell({ index, sw, assets, next }) {
  for (const asset of assets) {
    const url = `${asset.file}?v=${next}`;
    index = index.replaceAll(`"${asset.url}"`, `"${url}"`);
    sw = sw.replaceAll(`"./${asset.url}"`, `"./${url}"`);
  }
  return { index, sw: sw.replace(/^const CACHE = "repforge-v\d+";/m, `const CACHE = "repforge-v${next}";`) };
}

/** The fingerprint of everything the trainer site ships except the inventory file, which carries the revision itself. */
export function studioFingerprint(files = studioFiles(createRequire(import.meta.url)(join(ROOT, STUDIO_ASSETS)))) {
  const hash = createHash("sha256");
  for (const [from, to] of [...files].sort(([, a], [, b]) => a.localeCompare(b))) {
    if (from === STUDIO_ASSETS) continue;
    hash.update(to).update("\0").update(readFileSync(join(ROOT, from))).update("\0");
  }
  return hash.digest("hex");
}

/** The studio files at a new fingerprint: one revision above main's, or null when the record already matches. */
export function moveStudio({ assets, record, mainRevision, sha256 }) {
  const [, , revision] = STUDIO_REVISION.exec(assets), recorded = STUDIO_RECORD.exec(record);
  if (recorded[4] === sha256 && recorded[2] === revision) return null;
  const next = Math.max(Number(revision), mainRevision + 1);
  return { next, assets: assets.replace(STUDIO_REVISION, `$1${next}$3`), record: record.replace(STUDIO_RECORD, `$1${next}$3${sha256}$5`) };
}

/** CACHE revisions held by recently pushed branches other than this one. */
function claims(branch) {
  const oldest = Date.now() / 1000 - RECENT_DAYS * 86400;
  const refs = git(["for-each-ref", "--format=%(refname:lstrip=3) %(committerdate:unix) %(objectname)", "refs/remotes/origin"])
    .trim().split("\n").map((line) => line.split(" ")).filter(([name, date]) => name !== "HEAD" && name !== "main" && name !== branch && Number(date) > oldest);
  if (!refs.length) return [];
  const merged = new Set(git(["for-each-ref", "--merged", "origin/main", "--format=%(refname:lstrip=3)", "refs/remotes/origin"]).trim().split("\n"));
  const blobs = git(["cat-file", "--batch-check=%(objectname)"], refs.filter(([name]) => !merged.has(name)).map(([, , sha]) => `${sha}:sw.js`).join("\n") + "\n")
    .split("\n").filter((line) => /^[0-9a-f]{40}$/.test(line));
  return [...new Set(blobs)].map((sha) => parseCacheDeclaration(git(["cat-file", "blob", sha])).cacheRevision).filter(Boolean);
}

/** What must change: `{ writes: Map(file, text), notes: [line] }`. */
function plan() {
  const unmerged = git(["diff", "--name-only", "--diff-filter=U"]).trim();
  if (unmerged) throw new Error(`Resolve these conflicts first; on a revision line take either side, this command renumbers it:\n${unmerged}`);
  try { git(["fetch", "-q", "origin"]); } catch { console.warn("bump-revisions: could not reach origin; using the branches fetched last"); }
  const base = forkPoint(), read = gitReader(base);
  const index = disk("index.html"), sw = disk("sw.js");
  const assets = shellAssets(index).filter((asset) => asset.revision != null && read(base, asset.file) !== disk(asset.file) && read(base, asset.file) != null);
  const writes = new Map(), notes = [];
  if (assets.length) {
    const main = parseCacheDeclaration(git(["show", "origin/main:sw.js"])).cacheRevision;
    const own = parseCacheDeclaration(sw).cacheRevision;
    const next = freeRevision({ main, own, others: claims(git(["rev-parse", "--abbrev-ref", "HEAD"]).trim()) });
    const moved = moveShell({ index, sw, assets, next });
    if (moved.index !== index) writes.set("index.html", moved.index);
    if (moved.sw !== sw) writes.set("sw.js", moved.sw);
    notes.push(`app v${next} (main is v${main}): ${assets.map((asset) => asset.file).join(", ")}`);
  }
  const studio = moveStudio({ assets: disk(STUDIO_ASSETS), record: disk(STUDIO_TEST), sha256: studioFingerprint(),
    mainRevision: Number(STUDIO_REVISION.exec(git(["show", `origin/main:${STUDIO_ASSETS}`]))[2]) });
  if (studio) {
    writes.set(STUDIO_ASSETS, studio.assets); writes.set(STUDIO_TEST, studio.record);
    notes.push(`trainer site revision ${studio.next}`);
  }
  return { writes, notes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [arg] = process.argv.slice(2);
  if (askedForHelp(import.meta.url)) process.exit(0);
  if (arg && arg !== "--check") { console.error(`unknown argument ${arg}; see --help`); process.exit(1); }
  try {
    const { writes, notes } = plan();
    for (const note of notes) console.log(note);
    if (!writes.size) console.log("revisions: nothing to move");
    else if (arg === "--check") { console.error(`revisions: ${[...writes.keys()].join(", ")} must move; run node tools/bump-revisions.mjs`); process.exit(1); }
    else { for (const [file, text] of writes) writeFileSync(join(ROOT, file), text); console.log(`wrote ${[...writes.keys()].join(", ")}`); }
  } catch (error) { console.error(`bump-revisions: ${error.message}`); process.exit(1); }
}
