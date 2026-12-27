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
import { fetchBranches, pushedClaims } from "./next-revision.mjs";
import { parseCacheDeclaration } from "./release-inventory.mjs";
import { askedForHelp } from "./usage.mjs";

const STUDIO_ASSETS = "studio/studio-assets.js", STUDIO_TEST = "studio/test/sw.test.mjs";
const STUDIO_REVISION = /^(\s*REVISION: )(\d+)(,)/m;
const STUDIO_RECORD = /(const RECORDED = \{ revision: )(\d+)(, sha256: ")([0-9a-f]{64})(" \};)/;

const git = (args, input) => execFileSync("git", args, { cwd: ROOT, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
const disk = (file) => readFileSync(join(ROOT, file), "utf8");

/** The lowest revision above main that no other branch holds; `own` is kept when it is already one. */
export function freeRevision({ main, own, others }) {
  const taken = new Set(others);
  if (own > main && !taken.has(own)) return own;
  return Math.max(main, ...taken) + 1;
}

/**
 * index.html and sw.js with every versioned asset at its right URL: `next` for the `changed` files, main's for the ones
 * this branch left alone (`shipped`, file to revision). A merge can leave either side of any of these lines.
 */
export function moveShell({ index, sw, changed, shipped, next }) {
  for (const { file, url, revision } of shellAssets(index).filter((asset) => asset.revision != null)) {
    const right = `${file}?v=${changed.has(file) ? next : shipped.get(file) ?? revision}`;
    index = index.replaceAll(`"${url}"`, `"${right}"`);
    sw = sw.replace(new RegExp(`"\\./${file.replace(/[.]/g, "\\.")}\\?v=\\d+"`, "g"), `"./${right}"`);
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

/** What must change: `{ writes: Map(file, text), notes: [line] }`. */
function plan() {
  const unmerged = git(["diff", "--name-only", "--diff-filter=U"]).trim();
  if (unmerged) throw new Error(`Resolve these conflicts first; on a revision line take either side, this command renumbers it:\n${unmerged}`);
  fetchBranches();
  const base = forkPoint(), read = gitReader(base);
  const index = disk("index.html"), sw = disk("sw.js"), before = shellAssets(read(base, "index.html"));
  const shipped = new Map(before.filter((asset) => asset.revision != null).map((asset) => [asset.file, asset.revision]));
  const changed = new Set(shellAssets(index).map(({ file }) => file).filter((file) => shipped.has(file) && read(base, file) !== disk(file)));
  const main = parseCacheDeclaration(git(["show", "origin/main:sw.js"])).cacheRevision, own = parseCacheDeclaration(sw).cacheRevision;
  // A branch that changed no versioned asset keeps its number, but a merge must not leave it below main's.
  const next = changed.size ? freeRevision({ main, own, others: pushedClaims().map((claim) => claim.revision) }) : Math.max(own, parseCacheDeclaration(read(base, "sw.js")).cacheRevision);
  const writes = new Map(), notes = changed.size ? [`app v${next} (main is v${main}): ${[...changed].join(", ")}`] : [];
  const moved = moveShell({ index, sw, changed, shipped, next });
  if (moved.index !== index) writes.set("index.html", moved.index);
  if (moved.sw !== sw) writes.set("sw.js", moved.sw);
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
