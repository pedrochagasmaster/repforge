/** Replays recent pull-request heads through this checkout's planner and records every file that widens the full lane. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { selectFullLane, fullLaneEntries, fullShardCount } from "../tools/test-selection.mjs";
import { BROWSER_LANES, suiteSeconds } from "../test/suites.mjs";
const git = (args, input) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 29, input, stdio: ["pipe", "pipe", "pipe"] });
const heads = JSON.parse(readFileSync("lab/heads.json", "utf8")).filter((r) => r.base);
const PATCHED = ["app.js", "styles.css", "sw.js", "index.html", "i18n-en.json", "i18n-pt.json", "i18n.js", "test/suites.mjs", "tools/visual-domains.mjs", "tools/test-selection.mjs", "docs/ui-screens/manifest.json", "tools/ui-role-inventory.json"];
const have = (sha) => { try { git(["cat-file", "-e", `${sha}^{commit}`]); return true; } catch { return false; } };
const missing = [...new Set(heads.flatMap((r) => [r.sha, r.base]))].filter((sha) => !have(sha));
for (let i = 0; i < missing.length; i += 100) git(["fetch", "-q", "--no-tags", "--filter=blob:none", "origin", ...missing.slice(i, i + 100)]);
const oids = new Set();
for (const commit of new Set(heads.flatMap((r) => [r.sha, r.base]))) for (const line of git(["ls-tree", commit, ...PATCHED]).split("\n")) if (line) oids.add(line.split(/\s+/)[2]);
git(["-c", "fetch.negotiationAlgorithm=noop", "fetch", "-q", "origin", "--no-tags", "--no-write-fetch-head", "--recurse-submodules=no", "--filter=blob:none", "--stdin"], [...oids].join("\n") + "\n");
console.log(`${heads.length} heads, ${missing.length} commits and ${oids.size} blobs fetched`);
const SOURCES = new Set(["app.js", "styles.css"]), memo = new Map(), out = [];
for (const r of heads) {
  const z = git(["diff", "--name-status", "-M", "-z", r.base, r.sha]).split("\0").filter(Boolean), files = [];
  for (let i = 0; i < z.length;) { if (/^[RC]/.test(z[i++])) files.push(z[i++], z[i++]); else files.push(z[i++]); }
  const patches = {}, sources = {};
  for (const file of files) if (PATCHED.includes(file)) {
    const diff = git(["diff", "--no-ext-diff", "-U3", r.base, r.sha, "--", file]), at = diff.indexOf("\n@@");
    if (at >= 0) patches[file] = diff.slice(at + 1);
    if (SOURCES.has(file)) try { sources[file] = git(["show", `${r.sha}:${file}`]); } catch {}
  }
  const causes = [];
  for (const file of new Set(files)) {
    let one = PATCHED.includes(file) ? null : memo.get(file);
    if (!one) { one = selectFullLane([file], { patches, sources }); if (!PATCHED.includes(file)) memo.set(file, one); }
    if (one.mode === "all") causes.push(one.reasons[0]);
  }
  const whole = selectFullLane(files, { patches, sources }), entries = fullLaneEntries(whole);
  const browser = entries.filter(({ lane }) => BROWSER_LANES.has(lane));
  out.push({ ...r, nfiles: files.length, files: files.slice(0, 320), causes, now: whole.mode, ids: whole.ids, screens: whole.screens,
    seconds: Math.round(entries.reduce((sum, { suite }) => sum + suiteSeconds(suite), 0)), shards: browser.length ? fullShardCount(browser) : 0 });
}
mkdirSync("lab-out", { recursive: true }); writeFileSync("lab-out/replay.json", JSON.stringify(out));
const count = (key) => out.reduce((m, r) => (m[r[key]] = (m[r[key]] || 0) + 1, m), {});
console.log("planner then", count("mode"), "planner now", count("now"));
