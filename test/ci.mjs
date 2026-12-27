import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { BROWSER_LANES, CI_SHARDS, FULL_SHARDS, FULL_SUITES, INVENTORY, RUNNER_SLOTS, SUITES, SUPPORT, UI_SYSTEM_SHARDS, UI_SYSTEM_STATE_SECONDS, VISUAL_SHARDS, browserEntries, commandArgs, inventoryErrors, parseShard, shardSuites, suiteId, suiteSeconds } from "./suites.mjs";
import { changedFiles, selectVisuals } from "../tools/ci-selection.mjs";
import { classifyChange, classifyVisualOnly, findProof, gateFullResults, gateResults, mergeFullUiSystemReports, planOutputs, proofName, pullRequestFiles, resolvePlan, shardMatrix } from "../tools/ci-plan.mjs";
import { placeCiCaptures } from "../tools/fetch-ci-captures.mjs";
import { markDeterministicFailure, recordCiCaptures } from "../tools/ci-captures.mjs";
import { deterministicAuditFailure, findShardReports, mergeShardReports, shardCaptures } from "../tools/ui-system-core.mjs";
import { roleFrames } from "../tools/check-ui-system.mjs";
import { mergeUiSystemReports } from "../tools/ci-plan.mjs";
import { criticalCaptures, deterministicCriticalFailure, validateCriticalReport } from "../tools/critical-ui.mjs";
import { selectCaptures, verifyCatalog } from "../tools/capture-ui-screens.mjs";
import { captureKey, capturePath, expandCaptures, loadManifest, roleAuditCaptures, roleAuditFrames } from "../tools/ui-screens/manifest.mjs";
import { domainsForAppDiff, visualDomains } from "../tools/visual-domains.mjs";
import { resetSheetScroll, stabilizeShareUrlForCapture } from "../tools/ui-screens/screens-app.mjs";
import { captureStripes, changedFilesForTests, changedFilesForEdit, changedFilesForPacket, fullLaneEntries, fullShardCount, selectAffected, selectEdit, selectFullLane, selectPacket } from "../tools/test-selection.mjs";
import { execute, maybeStartLocalPreview, runLane, shardPlan, suiteSlots } from "../tools/run-tests.mjs";
import { checkRemovedReferences } from "../tools/check-doc-references.mjs";
import { summarizeBenchmark } from "../tools/benchmark-tests.mjs";
import { parseArgs as parseRevisionArgs, planRevision, revisionOf, stateFromTrees } from "../tools/next-revision.mjs";
import { maskCacheRevision, maskRevisionTokens, parseCacheDeclaration, parseIndexHtml, parseServiceWorker, readReleaseInventory } from "../tools/release-inventory.mjs";
import { stripAppBootCall } from "../tools/app-runtime-harness.mjs";
import { mimeType, startStaticServer } from "./lib/static-server.mjs";
import { loadFreshModule, loadRootScripts } from "./lib/load-root.mjs";
import "./local-preview.mjs";
import * as storageNames from "./lib/storage-names.mjs";
import { mutateDurableState, readDurableReplicas, seedDurableState } from "./lib/seed-state.mjs";
import { holdLock, releaseLock, waitForNoPendingLocks, waitForPendingLocks } from "./lib/locks.mjs";
import { createChecker } from "./lib/check.mjs";
import { suiteSections } from "./lib/sections.mjs";
import { acceptedMutations, arrayOf, assertShape, declaredPaths, literal, matchesShape, object, oneOf, record, ShapeError, unseenPaths } from "./lib/shape.mjs";

/** A fixture lane's progress lines stay out of this file's stdout: under node --test that stream is also the runner's
 *  message channel, and a progress line written into it could split a frame ("Unable to deserialize cloned data"). */
const quiet = () => {};


test("an unknown lane is refused at the preview call; a known pure-Node lane still needs no preview (#462)", async () => {
  await assert.rejects(() => maybeStartLocalPreview([{ lane: "visual" }]), /Unknown lane: visual/);
  await assert.rejects(() => maybeStartLocalPreview([{ lane: "state" }, { lane: "visual" }]), /Unknown lane: visual/);
  assert.equal(await maybeStartLocalPreview([{ lane: "fast" }]), null);
  assert.equal(await maybeStartLocalPreview([{ lane: "service" }, { lane: "full-fast" }]), null);
});

test("paired benchmark reports complete scope and refuses missing, duplicate, or failed evidence", () => {
  const inventory = ["fast:a", "service:b", "entry:c", "visual:d"].map(id => ({ id, file: `${id}.mjs` }));
  const worker = (scope, ids) => ({ scope, base: "a".repeat(40), head: "b".repeat(40), seed: "147443",
    phases: ["before", "after"].map((phase) => ({ phase, durationMs: phase === "before" ? 100 : 80,
      inventory, expected: ids, rows: ids.map(id => ({ id, status: "passed", durationMs: phase === "before" ? 90 : 70 })),
      commandsPassed: true })) });
  const records = [worker("fast", ["fast:a"]), worker("service", ["service:b"]), worker("1/2", ["entry:c"]), worker("2/2", ["visual:d"])];
  const gates = { before: { passed: true, durationMs: 0, source: "a".repeat(40) }, after: { passed: true, durationMs: 0, source: "b".repeat(40) } };
  assert.throws(() => summarizeBenchmark(records, 2), /catalog-wide/);
  assert.throws(() => summarizeBenchmark(records, 2, { ...gates, before: { ...gates.before, passed: false } }), /catalog-wide/);
  const summary = summarizeBenchmark(records, 2, gates);
  assert.equal(summary.before.commands, 4);
  assert.equal(summary.after.commands, 4);
  assert.equal(summary.after.files, 4);
  assert.equal(summary.before.runnerMs, 360);
  assert.equal(summary.after.runnerMs, 280);
  assert.equal(summary.before.executionWallMs, 100);
  assert.equal(summary.after.executionWallMs, 80);
  assert.equal(summary.runtimeRatio, 0.8);
  assert.equal(summarizeBenchmark(records, 2, { ...gates, before: { ...gates.before, durationMs: 3 } }).before.executionWallMs, 103);
  assert.throws(() => summarizeBenchmark(records.slice(1), 2), /scope/);
  const duplicate = structuredClone(records);
  duplicate[3].phases[0].rows[0].id = "entry:c";
  assert.throws(() => summarizeBenchmark(duplicate, 2), /inventory|duplicate/);
  const omitted = structuredClone(records);
  omitted[0].phases[1].rows = [];
  assert.throws(() => summarizeBenchmark(omitted, 2), /inventory/);
  const failed = structuredClone(records);
  failed[0].phases[0].rows[0].status = "failed";
  assert.throws(() => summarizeBenchmark(failed, 2), /passed/);
  const differentSeed = structuredClone(records);
  differentSeed[1].seed = "2";
  assert.throws(() => summarizeBenchmark(differentSeed, 2), /identity/);
  const missingEverywhere = structuredClone(records);
  missingEverywhere[0].phases[0].expected = [];
  missingEverywhere[0].phases[0].rows = [];
  assert.throws(() => summarizeBenchmark(missingEverywhere, 2), /complete inventory/);
});

const manifest = { screens: [{ flow: "app", id: "today" }, { flow: "onboarding", id: "start" }] };
const scratch = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "taurifer-ci-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
function serviceWorkerFixture(t) {
  const cwd = scratch(t);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "--quiet");
  git("config", "user.name", "CI fixture");
  git("config", "user.email", "ci-fixture@example.invalid");
  const source = readFileSync(join(process.cwd(), "sw.js"), "utf8");
  writeFileSync(join(cwd, "sw.js"), source);
  git("add", "sw.js");
  git("commit", "-qm", "service worker baseline");
  return { cwd, base: git("rev-parse", "HEAD").trim(), source,
    write: (next) => writeFileSync(join(cwd, "sw.js"), next) };
}
function replaceOnce(source, before, after) {
  assert.ok(source.includes(before), `fixture contains ${before}`);
  return source.replace(before, after);
}
const suiteFiles = (plan) => [...new Set(plan.entries.map(({ suite }) => suite.file))].sort();
const lanes = (plan) => [...new Set(plan.entries.map(({ lane }) => lane))].sort();
const commandKeys = (plan) => plan.entries.map(({ lane, suite }) => `${lane}:${JSON.stringify(commandArgs(suite))}`).sort();
const allCommands = Object.values(SUITES).flat().length;

// ------------------------------------------------------------------ inventory

test("inventory schedules each command once and classifies support explicitly", () => {
  const files = [...new Set(Object.values(INVENTORY).flat().map((s) => s.file))];
  files.push(...Object.keys(SUPPORT).filter((f) => !f.endsWith("/")));
  assert.deepEqual(inventoryErrors(files), []);
  assert.match(inventoryErrors([...files, "test/forgotten.mjs"]).join("\n"), /Unclassified/);
  assert.match(inventoryErrors(files.filter((f) => f !== "test/shared-setup-unit.mjs")).join("\n"), /Missing suite/);
  assert.match(inventoryErrors(files, { ...SUITES, duplicate: [SUITES.fast[0]] }).join("\n"), /Duplicate command/);
  assert.match(inventoryErrors(files, { ...INVENTORY, "full-fast": [...FULL_SUITES["full-fast"], SUITES.fast[0]] }).join("\n"), /Duplicate command/,
    "a command lives in exactly one of the pull-request and full lanes");
  assert.match(inventoryErrors(files, SUITES).join("\n"), /Unclassified test file: test\/simulation\.mjs/,
    "full-lane suites are classified by the full inventory, not by being forgotten");
  assert.match(inventoryErrors(files, { ...INVENTORY, "full-browser": FULL_SUITES["full-browser"].filter((suite) => suite.file !== "test/focus-geometry.mjs") })
    .join("\n"), /Good test no longer scheduled: test\/focus-geometry\.mjs \(caught: /, "a test that caught a real mistake cannot leave the lanes unnoticed");
  assert.match(inventoryErrors(files, { ...INVENTORY, "full-browser": FULL_SUITES["full-browser"].filter((suite) => !suite.args.includes("--touch-targets-320")) })
    .join("\n"), /Good test no longer scheduled: test\/accessibility\.mjs --touch-targets-320 /, "nor can one of its argument variants");
  const variant = { ...FULL_SUITES["full-browser"].find((suite) => suite.file === "test/accessibility.mjs"), args: ["--new-pass"] };
  assert.match(inventoryErrors(files, { ...INVENTORY, "full-browser": [...FULL_SUITES["full-browser"], variant] }).join("\n"),
    /Command of a good test without a line in GOOD_TESTS: test\/accessibility\.mjs --new-pass/, "a new variant is listed too");
  assert.match(inventoryErrors(files, { hidden: [SUITES.fast[0]] }).join("\n"), /Unknown lane: hidden/,
    "a new inventory lane must not disappear outside the workflow's known execution owners");
  assert.ok(SUITES.fast.some((s) => s.file === "test/shared-setup-unit.mjs"));
  assert.equal(Object.values(SUITES).flat().filter((s) => s.file === "test/vendor-runtimes.mjs").length, 1);
  assert.deepEqual(SUITES.service.map((s) => s.file), ["test/install-transfer-service.mjs"]);
  assert.equal(Object.values(SUITES).flat().some((s) => s.file === "tools/build-vendor-runtimes.mjs"), false);
  assert.deepEqual(commandArgs({ file: "test/x.mjs", args: ["--self-test"], nodeArgs: ["--test"] }), ["--test", "test/x.mjs", "--self-test"]);
  assert.ok(Object.values(SUITES).flat().every((s) => s.domains.length && s.cost && s.tier));
  assert.match(inventoryErrors(files, { fast: [{ ...SUITES.fast[0], domains: ["imaginary"] }] }).join("\n"), /Invalid domains/);
  assert.match(inventoryErrors(files, { fast: [{ ...SUITES.fast[0], seconds: -1 }] }).join("\n"), /Invalid seconds/);
  assert.ok(SUITES.fast.some((s) => s.file === "tools/build-i18n.mjs" && s.args.includes("--check")), "generated i18n drift is a CI contract");
});

/** The sections a suite declares through test/lib/sections.mjs, or null. */
function sectionsOf(file) {
  const declared = readFileSync(file, "utf8").match(/= suiteSections\((\[[^\]]*\])\)/);
  return declared && JSON.parse(declared[1]);
}

test("a split suite's commands run each of its sections exactly once", () => {
  const files = new Set(Object.values(INVENTORY).flat().map(({ file }) => file).filter(sectionsOf));
  assert.ok(files.has("test/workout-finish-boundary.mjs"), "the split suites are found from their own declarations");
  for (const file of files) {
    for (const lanes of [SUITES, FULL_SUITES]) {
      const scheduled = Object.values(lanes).flat().filter((suite) => suite.file === file);
      if (!scheduled.length) continue;
      assert.ok(scheduled.every(({ args }) => args.length === 2 && args[0] === "--only"), `${file}: every command names its sections`);
      assert.deepEqual(scheduled.flatMap(({ args }) => args[1].split(",")).sort(), [...sectionsOf(file)].sort(), `${file}: scheduled sections`);
    }
  }
  const all = suiteSections(["a", "b"], []), one = suiteSections(["a", "b"], ["--only", "b"]);
  assert.deepEqual([all("a"), all("b"), one("a"), one("b")], [true, true, false, true]);
  assert.throws(() => suiteSections(["a"], ["--only", "c"]), /Unknown section c/);
  assert.throws(() => suiteSections(["a"], ["b"]), /Usage/);
  assert.throws(() => all("c"), /Undeclared section/, "a mistyped guard cannot silently skip its section");
});

test("browser suites use the shared preview origin and never own fixed-port servers", () => {
  const browserSuites = [...BROWSER_LANES].flatMap((lane) => INVENTORY[lane] || []);
  for (const suite of browserSuites) {
    assert.equal(suite.env?.REPFORGE_URL, undefined, `${suite.file} must inherit the runner-owned REPFORGE_URL`);
    const source = readFileSync(join(process.cwd(), suite.file), "utf8");
    const fallbacks = [...source.matchAll(/process\.env\.REPFORGE_URL\s*\|\|\s*["'](https?:\/\/(?:localhost|127\.0\.0\.1):(\d+)\/)["']/g)];
    for (const [, origin, port] of fallbacks) {
      assert.equal(port, "8000", `${suite.file} has a noncanonical REPFORGE_URL fallback: ${origin}`);
    }
    const documentedOrigins = [...source.matchAll(/REPFORGE_URL=http:\/\/(?:localhost|127\.0\.0\.1):(\d+)/g)];
    for (const [, port] of documentedOrigins) {
      assert.equal(port, "8000", `${suite.file} documents a stale fixed-port REPFORGE_URL example: ${port}`);
    }
    assert.doesNotMatch(source, /spawn\(\s*["']python3["'][\s\S]{0,240}http\.server/,
      `${suite.file} must not start its own static server; the shared runner owns browser preview lifecycle`);
  }
});

/** The first argument of every `.waitForFunction(` call, skipping comments, strings, templates and regex literals. */
function waitForFunctionPredicates(source) {
  const found = [];
  const call = /\.waitForFunction\(/g;
  for (let match; (match = call.exec(source));) {
    let depth = 0, index = call.lastIndex, previous = "(";
    const start = index;
    for (; index < source.length; index++) {
      const char = source[index];
      if (char === "/" && source[index + 1] === "/") { index = source.indexOf("\n", index); if (index < 0) break; continue; }
      if (char === "/" && source[index + 1] === "*") { index = source.indexOf("*/", index + 2) + 1; continue; }
      if (char === '"' || char === "'" || char === "`") {
        for (index++; index < source.length && source[index] !== char; index++) if (source[index] === "\\") index++;
        previous = char;continue;
      }
      if (char === "/" && /[(,=:[!&|?{};+\-*%<>~^]/.test(previous)) {
        for (let inClass = false, at = index + 1; at < source.length; at++) {
          if (source[at] === "\\") { at++;continue; }
          if (source[at] === "[") inClass = true;
          else if (source[at] === "]") inClass = false;
          else if (source[at] === "/" && !inClass) { index = at;break; }
        }
        previous = "/";continue;
      }
      if ("([{".includes(char)) depth++;
      else if (")]}".includes(char)) { if (depth === 0) break; depth--; }
      else if (char === "," && depth === 0) break;
      if (!/\s/.test(char)) previous = char;
    }
    found.push({ line: source.slice(0, match.index).split("\n").length, predicate: source.slice(start, index).trim() });
  }
  return found;
}

const PROMISE_PREDICATE = /^async\b|\bawait\b|\bcaches\.|\bnavigator\.locks\b|\bindexedDB\b|\bserviceWorker\.(?:ready|getRegistrations?)\b|\.then\(|\bnew Promise\b|\bfetch\(/;

test("waitForFunction predicates are synchronous, so every wait really waits", () => {
  // Playwright takes the promise an async predicate returns as a truthy result:
  // such a wait resolves on its first poll (#348, #361). Await-needing
  // conditions go through waitForAsyncCondition in test/browser.mjs.
  // The samples spell the call through a placeholder so this file's own scan skips them.
  const scan = (text) => waitForFunctionPredicates(text.replaceAll("WFF(", "waitForFunction("));
  assert.deepEqual(scan("page.WFF(() => /isn't|é/.test(x), undefined, { timeout: 1 })"),
    [{ line: 1, predicate: "() => /isn't|é/.test(x)" }], "a regex literal with a quote stays inside the predicate");
  assert.match(scan("p.WFF(\n  async () => (await caches.keys()).length,\n  undefined)")[0].predicate, PROMISE_PREDICATE);
  assert.match(scan("p.WFF((c) => caches.has(c), name)")[0].predicate, PROMISE_PREDICATE);
  assert.doesNotMatch(scan("p.WFF(() => window.ready === true /* not async */)")[0].predicate, PROMISE_PREDICATE);

  const sources = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(process.cwd(), dir))) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(join(process.cwd(), path)).isDirectory()) walk(path);
      else if (/\.m?js$/.test(name)) sources.push(path);
    }
  };
  walk("test");walk("tools");
  const offenders = sources.flatMap((file) => waitForFunctionPredicates(readFileSync(join(process.cwd(), file), "utf8"))
    .filter(({ predicate }) => PROMISE_PREDICATE.test(predicate))
    .map(({ line, predicate }) => `${file}:${line}: ${predicate.split("\n")[0]}`));
  assert.deepEqual(offenders, [], "an async waitForFunction predicate never waits; use waitForAsyncCondition");
});

// --------------------------------------------------------------------- shards

test("shards partition the whole browser inventory deterministically and evenly", () => {
  const entries = browserEntries();
  const bins = shardSuites(entries, CI_SHARDS);
  const ids = bins.flatMap((bin) => bin.entries.map(({ lane, suite }) => `${lane}:${suiteId(suite)}`));
  assert.equal(ids.length, entries.length, "every browser command lands in exactly one shard");
  assert.deepEqual([...new Set(ids)].sort(), entries.map(({ lane, suite }) => `${lane}:${suiteId(suite)}`).sort());
  assert.equal(SUITES.fast.some((s) => ids.includes(`fast:${suiteId(s)}`)), false, "pure-node commands are not sharded");
  assert.deepEqual(bins, shardSuites(entries, CI_SHARDS), "packing is deterministic");
  const total = entries.reduce((sum, entry) => sum + suiteSeconds(entry.suite), 0);
  const heaviest = Math.max(...entries.map((entry) => suiteSeconds(entry.suite)));
  const ceiling = Math.max(heaviest, total / CI_SHARDS) * 1.35;
  for (const bin of bins) assert.ok(bin.seconds <= ceiling, `shard of ${bin.seconds}s exceeds the balance ceiling ${ceiling.toFixed(0)}s`);
  assert.ok(bins.every((bin) => bin.entries.length), "no shard is empty");
  assert.deepEqual(shardPlan({ index: 1, count: CI_SHARDS }).entries, bins[0].entries);
  const last = shardPlan({ index: CI_SHARDS, count: CI_SHARDS });
  assert.match(last.reasons.join(" "), /Browser shard/);
  assert.ok(last.entries.length, "the last one-based shard has work");
  assert.throws(() => shardPlan({ index: entries.length + 1, count: entries.length + 1 }), /non-empty shards/,
    "an oversized matrix must not report a successful empty runner");
  assert.deepEqual(parseShard("3/16"), { index: 3, count: 16 });
  for (const bad of ["0/4", "5/4", "1", "1/0", "a/b", "", undefined]) assert.throws(() => parseShard(bad), /Shard must be k\/n/);
  assert.throws(() => shardSuites(entries, 0), /positive integer/);
});

test("the PR browser packing keeps its two longest suites apart and every shard within seconds of the others", () => {
  const entries = browserEntries();
  const bins = shardSuites(entries, CI_SHARDS);
  const [first, second] = [...entries].sort((a, b) => suiteSeconds(b.suite) - suiteSeconds(a.suite));
  assert.equal(bins.some((bin) => bin.entries.includes(first) && bin.entries.includes(second)), false,
    `${first.suite.file} and ${second.suite.file} share a shard`);
  const loads = bins.map(bin => bin.seconds);
  assert.ok(Math.max(...loads) - Math.min(...loads) <= 6,
    "calibrated shard loads diverged: " + loads.join(", ") + "; review the measured timings");
});

test("full-lane shards partition every full browser command apart from the PR shards", () => {
  const entries = browserEntries(FULL_SUITES);
  assert.ok(entries.length && entries.every(({ lane }) => lane === "full-browser"));
  const bins = shardSuites(entries, FULL_SHARDS);
  const ids = bins.flatMap((bin) => bin.entries.map(({ suite }) => JSON.stringify(commandArgs(suite))));
  assert.deepEqual([...ids].sort(), entries.map(({ suite }) => JSON.stringify(commandArgs(suite))).sort(), "every full browser command lands in exactly one shard");
  assert.ok(bins.every((bin) => bin.entries.length), "no full shard is empty");
  const prIds = new Set(browserEntries().map(({ suite }) => JSON.stringify(commandArgs(suite))));
  assert.equal(ids.some((id) => prIds.has(id)), false, "no command runs in both lanes");
  const plan = shardPlan({ index: 1, count: FULL_SHARDS }, FULL_SUITES);
  assert.deepEqual(plan.entries, bins[0].entries);
  assert.match(plan.reasons.join(" "), /Full-lane browser shard 1\//);
  assert.ok(FULL_SUITES["full-browser"].some((suite) => suite.file === "test/simulation.mjs" && suite.env?.REPFORGE_SIM_WEEKS === "52"),
    "the year-long emergent simulation runs in the full lane");
  for (const file of ["test/direction-d-gate.mjs", "test/rules-only-gate.mjs", "test/accessibility.mjs"]) {
    assert.ok(FULL_SUITES["full-browser"].some((suite) => suite.file === file), `${file} runs in the full lane`);
  }
  assert.ok(FULL_SUITES["full-fast"].every((suite) => !BROWSER_LANES.has("full-fast") && suite.file), "full-fast is a pure-node lane");
});

test("Focus geometry sections are independent full-lane commands with headroom (#765)", () => {
  const expected = ["stability", "large", "smallest", "context", "effort", "test-set", "guess", "dismissal", "gestures"];
  const entries = FULL_SUITES["full-browser"].filter(suite => suite.file === "test/focus-geometry.mjs");
  assert.deepEqual(entries.map(suite => suite.args), expected.map(section => ["--only", section]),
    "every section runs exactly once; smallest retains its standing-ledger checks");
  assert.ok(entries.every(suite => suiteSeconds(suite) < 300), "each section has a separate sub-300s planner weight");
  assert.ok(entries.every(suite => (suite.timeoutMs || 600000) === 600000), "the existing command cap stays unchanged");
  const selection = selectFullLane(["test/focus-geometry.mjs"]);
  assert.deepEqual([...selection.ids].sort(), entries.map(suiteId).sort(), "a geometry change selects all sections");
});

test("the entire declared critical matrix is required, with source and failure provenance", (t) => {
  const keys = criticalCaptures().map(captureKey), source = "a".repeat(40);
  const report = { schemaVersion: 1, kind: "critical-ui", source, status: "passed",
    cells: keys.map(key => ({ key, status: "passed", pixelComparison: true, semanticComparison: true,
      pixelDigest: "b".repeat(64), roleMeasurements: 1, problems: [] })) };
  const check = r => validateCriticalReport(r, { source, keys });
  assert.deepEqual(check(report), []);
  for (const mutate of [
    r => r.cells.pop(), r => r.cells.push(r.cells[0]), r => r.cells[0].key = "foreign",
    r => r.source = "foreign", r => r.source = "not-a-sha", r => r.status = "failed", r => r.cells[0].pixelComparison = false,
    r => r.cells[0].semanticComparison = false, r => r.cells[0].pixelDigest = "",
    r => r.cells[0].roleMeasurements = 0, r => r.cells[0].problems.push("injected defect"),
  ]) { const bad = structuredClone(report); mutate(bad); assert.ok(check(bad).length); }
  const root = scratch(t), dir = join(root, "workout", "test-ui-system-mjs", "initial");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "ui-critical-report.json");
  assert.ok(mergeUiSystemReports(root, { source, keys }).problems.length);
  writeFileSync(path, JSON.stringify(report));
  assert.ok(mergeUiSystemReports(root, { source, keys }).problems.length, "metadata alone cannot stand in for actual frame/execution evidence");
  const manifest = loadManifest();
  for (const capture of criticalCaptures(manifest)) {
    const bytes = readFileSync(capturePath(manifest, capture));
    const target = capturePath(manifest, capture, join(dir, "frames"));
    mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, bytes);
    report.cells.find(c => c.key === captureKey(capture)).pixelDigest = createHash("sha256").update(bytes).digest("hex");
  }
  writeFileSync(path, JSON.stringify(report));
  const evidencePath = join(dir, "..", "evidence.json");
  const execution = { kind: "browser-contract-execution", result: "passed", source: { head: source, dirty: false }, command: ["node", "test/ui-system.mjs"] };
  writeFileSync(evidencePath, JSON.stringify(execution));
  assert.deepEqual(mergeUiSystemReports(root, { source, keys }).problems, []);
  const pairedReports = scratch(t);
  symlinkSync(root, join(pairedReports, "0"), "dir");
  assert.deepEqual(mergeUiSystemReports(pairedReports, { source, keys }).problems, [],
    "paired benchmark phase directories retain frame and execution evidence through artifact links");
  const firstFrame = capturePath(manifest, criticalCaptures(manifest)[0], join(dir, "frames"));
  const originalBytes = readFileSync(firstFrame);
  writeFileSync(firstFrame, "tampered frame");
  assert.ok(mergeUiSystemReports(root, { source, keys }).problems.some(p => p.includes("digest mismatch")));
  writeFileSync(firstFrame, originalBytes);
  const invalidSource = { ...report, source: "not-a-sha" };
  writeFileSync(path, JSON.stringify(invalidSource));
  assert.ok(mergeUiSystemReports(root, { source: "not-a-sha", keys }).problems.length, "matching malformed identities still fail the real gate");
  writeFileSync(path, JSON.stringify(report));
  writeFileSync(evidencePath, JSON.stringify({ ...execution, result: "failed" }));
  assert.ok(mergeUiSystemReports(root, { source, keys }).problems.length);
  writeFileSync(evidencePath, JSON.stringify(execution));
  const duplicate = join(root, "duplicate"); mkdirSync(duplicate);
  writeFileSync(join(duplicate, "ui-critical-report.json"), JSON.stringify(report));
  assert.ok(mergeUiSystemReports(root, { source, keys }).problems.length);
  const scheduled = Object.values(SUITES).flat();
  assert.equal(scheduled.filter(s => s.file === "test/ui-system.mjs").length, 1);
  assert.equal(scheduled.some(s => ["tools/check-ui-system.mjs", "tools/capture-ui-screens.mjs"].includes(s.file)), false,
    "the exhaustive sweeps are full-lane commands, not PR evidence");
});

test("each UI-system shard's renders fit under 85% of its timeout at the measured per-state cost (#456)", () => {
  const states = roleAuditCaptures(loadManifest()).length;
  for (const suite of FULL_SUITES["full-browser"].filter((entry) => entry.file === "tools/check-ui-system.mjs")) {
    const shard = parseShard(suite.args[1]);
    const renders = shardCaptures(Array.from({ length: states }, (_, i) => i), shard).length;
    const projected = renders * UI_SYSTEM_STATE_SECONDS;
    const budget = 0.85 * suite.timeoutMs / 1000;
    assert.ok(projected <= budget, `UI-system shard ${shard.index}/${shard.count} renders ${renders} states ≈ ${projected.toFixed(0)} s, over 85% of its ` +
      `${suite.timeoutMs / 1000} s timeout (${budget.toFixed(0)} s): raise UI_SYSTEM_SHARDS`);
  }
});

test("the full lane splits the two catalog sweeps into commands whose shards cover every render once", () => {
  const uiSystem = FULL_SUITES["full-browser"].filter((suite) => suite.file === "tools/check-ui-system.mjs");
  assert.equal(uiSystem.length, UI_SYSTEM_SHARDS);
  assert.deepEqual(uiSystem.map((suite) => suite.args), Array.from({ length: UI_SYSTEM_SHARDS }, (_, i) => ["--shard", `${i + 1}/${UI_SYSTEM_SHARDS}`, "--frames"]));
  const manifestForRoles = loadManifest();
  const roleKeys = roleAuditCaptures(manifestForRoles).map(captureKey);
  assert.deepEqual(roleKeys, manifestForRoles.screens.flatMap(({ flow, id }) =>
    [`${flow}/${id}__phone-390-light-en`, `${flow}/${id}__phone-390-dark-pt`]), "every state is audited in both themes and both locales");
  assert.equal(roleAuditCaptures(manifestForRoles, { theme: "dark" }).length, manifestForRoles.screens.length * 2, "--theme still renders both locales");
  const renders = roleKeys.map((_, i) => ({ i }));
  const parts = uiSystem.map((suite) => shardCaptures(renders, parseShard(suite.args[1])));
  assert.deepEqual(parts.flat().map((r) => r.i).sort((a, b) => a - b), renders.map((r) => r.i));
  assert.ok(Math.max(...parts.map((p) => p.length)) - Math.min(...parts.map((p) => p.length)) <= 1, "striping is even");
  assert.ok(parts.every((part) => part.length > 0), "no UI-system shard is empty for the committed catalog");
  assert.throws(() => shardCaptures(renders, parseShard(`${renders.length + 1}/${renders.length + 1}`)), /non-empty shards/);
  assert.deepEqual(shardCaptures(renders, null), renders);

  const visual = FULL_SUITES["full-browser"].filter((suite) => suite.file === "tools/capture-ui-screens.mjs");
  assert.equal(visual.length, VISUAL_SHARDS);
  assert.ok(visual.every((suite) => suite.args[0] === "--verify" && suite.args[1] === "--shard" && suite.args[3] === "--without-role-frames"),
    "every visual command verifies a shard of the frames the role audit does not compare");
  const frames = expandCaptures(loadManifest());
  const captured = visual.map((suite) => selectCaptures({ shard: parseShard(suite.args[2]), withoutRoleFrames: true }));
  const shared = roleAuditFrames(manifestForRoles);
  assert.ok(shared.size > 0 && [...shared].every((key) => !key.startsWith("onboarding")), "onboarding frames stay with verify");
  assert.deepEqual([...captured.flat().map(captureKey), ...roleKeys.filter((key) => shared.has(key))].sort(), frames.map(captureKey).sort(),
    "every committed frame is compared once: by the audit stripe that renders it, or by one verify stripe");
  assert.ok(Math.max(...captured.map((c) => c.length)) - Math.min(...captured.map((c) => c.length)) <= 1);
  assert.ok(captured.every((part) => part.length > 0), "no visual shard is empty for the committed frame catalog");
  assert.equal(selectCaptures({}).length, frames.length);
});

test("full-lane UI-system shard reports merge into the catalog-wide never-rendered rule", (t) => {
  const inventory = {
    components: [{ id: "a", selector: ".a" }, { id: "b", selector: ".b", sourceOnly: true }, { id: "c", selector: ".c" }],
    exceptions: [{ selector: ".x" }, { selector: ".y", sourceOnlyReason: "documented" }],
  };
  const one = { schemaVersion: 2, shard: { index: 1, count: 2 }, screens: 3, captureKeys: ["state/a", "state/b", "state/c"], matched: ["a"], matchedExceptions: [".x"], problems: 0 };
  const two = { schemaVersion: 2, shard: { index: 2, count: 2 }, screens: 2, captureKeys: ["state/d", "state/e"], matched: ["c"], matchedExceptions: [], problems: 0 };
  const expected = { expectedShardCount: 2, expectedScreenCount: 5, expectedCaptureKeysByShard: [one.captureKeys, two.captureKeys] };
  assert.deepEqual(mergeShardReports([one, two], inventory, expected), { problems: [], shards: 2, screens: 5 });
  assert.match(mergeShardReports([one], inventory, expected).problems.join("\n"), /shard 2\/2 reported 0 time\(s\)/);
  assert.match(mergeShardReports([one, one, two], inventory, expected).problems.join("\n"), /shard 1\/2 reported 2 time\(s\)/);
  assert.match(mergeShardReports([one, { ...two, shard: { index: 2, count: 3 } }], inventory, expected).problems.join("\n"), /disagree/);
  assert.match(mergeShardReports([one, { ...two, problems: 4 }], inventory, expected).problems.join("\n"), /shard\(s\) 2\/2 reported role problems/);
  assert.deepEqual(mergeShardReports([one, { ...two, matched: [] }], inventory, expected).problems, ["inventory selector never rendered: .c"]);
  assert.deepEqual(mergeShardReports([{ ...one, matchedExceptions: [] }, two], inventory, expected).problems, ["inventory exception never rendered: .x"]);
  assert.match(mergeShardReports([], inventory, expected).problems.join("\n"), /expected 2 reports, got 0/);
  assert.match(mergeShardReports([{ ...one, shard: { index: 1, count: 1 }, matched: ["a", "c"], matchedExceptions: [".x"], screens: 5 }], inventory, expected).problems.join("\n"), /declared 1 shards, expected 2/,
    "a self-consistent partial report must not lower the required catalog sweep");
  assert.match(mergeShardReports([{ ...one, schemaVersion: 1 }, two], inventory, expected).problems.join("\n"), /unsupported schemaVersion/);
  assert.match(mergeShardReports([one, { ...two, screens: 1 }], inventory, expected).problems.join("\n"), /rendered 4 catalog states, expected 5/);
  assert.match(mergeShardReports([one, { ...two, matched: "c" }], inventory, expected).problems.join("\n"), /matched must be an array/);
  assert.match(mergeShardReports([one, { ...two, captureKeys: ["state/c", "state/e"] }], inventory, expected).problems.join("\n"), /capture keys do not match shard/,
    "equal screen counts cannot conceal a cross-shard substitution");
  assert.match(mergeShardReports([one, { ...two, captureKeys: ["state/d"] }], inventory, expected).problems.join("\n"), /capture key\(s\), but reports 2 rendered states/,
    "a report cannot claim more rendered states than its capture evidence identifies");
  const root = scratch(t);
  const realManifest = loadManifest();
  const roleCaptureKeys = roleAuditCaptures(realManifest).map(captureKey);
  const roleKeysByShard = Array.from({ length: UI_SYSTEM_SHARDS }, (_, index) =>
    shardCaptures(roleCaptureKeys, { index: index + 1, count: UI_SYSTEM_SHARDS }));
  const expectedScreens = roleCaptureKeys.length;
  const perShard = Array.from({ length: UI_SYSTEM_SHARDS }, (_, index) => ({
    schemaVersion: 2,
    shard: { index: index + 1, count: UI_SYSTEM_SHARDS },
    screens: roleKeysByShard[index].length,
    captureKeys: roleKeysByShard[index],
    matched: index === 0 ? ["a"] : index === 1 ? ["c"] : [],
    matchedExceptions: index === 0 ? [".x"] : [],
    problems: 0,
  }));
  for (const [index, report] of perShard.entries()) {
    const name = `full-shard-${index}/full-browser/x-${index}/initial`;
    mkdirSync(join(root, name), { recursive: true });
    writeFileSync(join(root, name, "ui-system-shard.json"), JSON.stringify(report));
    writeFileSync(join(root, name, "output.log"), "noise");
  }
  assert.equal(findShardReports(root).length, UI_SYSTEM_SHARDS);
  assert.deepEqual(findShardReports(join(root, "missing")), []);
  const gateMerge = mergeFullUiSystemReports(root, { inventory, manifest: realManifest });
  assert.equal(gateMerge.shards, UI_SYSTEM_SHARDS, "the gate requires the complete declared sweep");
  assert.equal(gateMerge.problems.some((p) => /never rendered/.test(p)), false);

  // CI artifacts are named shard-<job index>-<run attempt>, and the gate downloads
  // every attempt. Re-running a failed job must replace its earlier report, not
  // count twice; a re-run that wrote no report must not fall back to the stale one.
  const attempts = scratch(t);
  const writeAttempt = (job, attempt, report) => {
    const dir = join(attempts, `full-shard-${job}-${attempt}`, "full-browser", `x-${job}`, "initial");
    mkdirSync(dir, { recursive: true });
    if (report) writeFileSync(join(dir, "ui-system-shard.json"), JSON.stringify(report));
  };
  for (const [index, report] of perShard.entries()) writeAttempt(index * 2, 1, { ...report, problems: index === 0 ? 3 : 0 });
  writeAttempt(0, 2, perShard[0]);
  const rerun = mergeFullUiSystemReports(attempts, { inventory, manifest: realManifest });
  const mergeProblems = (problems) => problems.filter((p) => /duplicates capture key|reported \d+ time|expected \d+ reports|catalog states, expected|reported role problems/.test(p));
  assert.deepEqual(mergeProblems(rerun.problems), [], "a re-run job's report replaces its earlier attempt");
  assert.equal(rerun.shards, UI_SYSTEM_SHARDS);
  writeAttempt(2, 2, null);
  assert.match(mergeFullUiSystemReports(attempts, { inventory, manifest: realManifest }).problems.join("\n"), /expected \d+ reports, got \d+/,
    "a re-run that wrote no report leaves its shard missing instead of reviving the stale report");
});

test("verify mode compares a staged capture with the committed catalog and keeps evidence for failures", (t) => {
  const real = loadManifest();
  const dir = scratch(t);
  const stagingRoot = join(dir, "staging");
  const committedRoot = join(process.cwd(), real.artifactRoot);
  for (const capture of expandCaptures(real)) {
    const target = capturePath(real, capture, stagingRoot);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(capturePath(real, capture, committedRoot), target);
  }
  const semantic = JSON.parse(readFileSync(join(process.cwd(), "docs/ui-screens/entry-semantics.json"), "utf8"));
  const artifactDir = join(dir, "artifacts");
  assert.equal(verifyCatalog({ stagingRoot, semanticArtifact: semantic, artifactDir, manifest: real }), true);
  assert.equal(JSON.parse(readFileSync(join(artifactDir, "visual-report.json"), "utf8")).ok, true);
  assert.equal(existsSync(join(artifactDir, "visual-failures")), false);

  const [victim] = expandCaptures(real).filter((capture) => capture.flow === "workout");
  const [impostor] = expandCaptures(real).filter((capture) => capture.flow === "progress" && capture.viewport === victim.viewport
    && capture.theme === victim.theme && capture.locale === victim.locale && capture.text === victim.text);
  const victimPath = capturePath(real, victim, stagingRoot);
  rmSync(victimPath);
  cpSync(capturePath(real, impostor, committedRoot), victimPath);
  const committedBytes = readFileSync(capturePath(real, victim, committedRoot));
  assert.equal(verifyCatalog({ stagingRoot, semanticArtifact: semantic, artifactDir, manifest: real }), false);
  const relativePath = relative(stagingRoot, victimPath);
  assert.ok(existsSync(join(artifactDir, "visual-failures", "current", relativePath)), "the failing capture is retained");
  assert.ok(existsSync(join(artifactDir, "visual-failures", "baseline", relativePath)), "its committed baseline is retained beside it");
  const report = JSON.parse(readFileSync(join(artifactDir, "visual-report.json"), "utf8"));
  assert.equal(report.ok, false);
  assert.deepEqual(report.comparison.failures.map((f) => f.path), [relativePath]);
  assert.deepEqual(readFileSync(capturePath(real, victim, committedRoot)), committedBytes, "the committed catalog is never rewritten");
});

test("catalog verify rejects the stale 430 execution-mode endpoint control (#779)", (t) => {
  const real = loadManifest();
  const dir = scratch(t), baselineRoot = join(dir, "baseline"), stagingRoot = join(dir, "staging");
  const committedRoot = join(process.cwd(), real.artifactRoot);
  const frames = expandCaptures(real);
  const victim = frames.find(c => captureKey(c) === "onboarding-recommend/review-sheet-execution-mode__phone-430-light-en");
  assert.ok(victim, "the 430 EN variant is registered");
  const visual = FULL_SUITES["full-browser"].filter(s => s.file === "tools/capture-ui-screens.mjs");
  assert.equal(visual.flatMap(s => selectCaptures({ shard: parseShard(s.args[2]), withoutRoleFrames: true }))
    .filter(c => captureKey(c) === captureKey(victim)).length, 1, "exactly one verify shard renders this variant");
  for (const frame of frames) {
    for (const targetRoot of [baselineRoot, stagingRoot]) {
      const target = capturePath(real, frame, targetRoot);
      mkdirSync(dirname(target), { recursive: true });
      symlinkSync(capturePath(real, frame, committedRoot), target);
    }
  }
  const baselineSemanticPath = join(process.cwd(), "docs/ui-screens/entry-semantics.json");
  const semanticArtifact = JSON.parse(readFileSync(baselineSemanticPath, "utf8"));
  const artifactDir = join(dir, "artifacts");
  const options = { stagingRoot, semanticArtifact, artifactDir, manifest: real, baselineRoot, baselineSemanticPath };
  const stalePath = capturePath(real, victim, baselineRoot);
  rmSync(stalePath);
  // The current CI frame with only y=1670..1697, x=350..839 restored from e16f48a50's old two-stepper baseline.
  // All artwork and every other pixel stay current, isolating the small control change the sampled grid missed.
  cpSync(join(process.cwd(), "test/fixtures/catalog/stale-execution-mode-430.png"), stalePath);
  assert.equal(verifyCatalog(options), false, "a stale endpoint control must fail the real catalog verify gate");
  const report = JSON.parse(readFileSync(join(artifactDir, "visual-report.json"), "utf8"));
  assert.deepEqual(report.comparison.failures.map(f => f.path), [relative(baselineRoot, stalePath)]);
  cpSync(capturePath(real, victim, committedRoot), stalePath);
  assert.equal(verifyCatalog(options), true, "repairing only the deliberately stale fixture restores green");
});


// -------------------------------------------------------------------- CI plan

test("nothing the app, its tests or its tools load depends on the design mocks the selectors skip", () => {
  // The selectors skip docs/design/native-fidelity-mocks/ because nothing executable reads it. If a test, tool or app
  // file starts to, a change there could alter a result while CI skips it, so the only files that may name the folder
  // are the selectors that skip it, this contract and prose.
  const allowed = new Set(["tools/ci-plan.mjs", "tools/ci-selection.mjs", "tools/test-selection.mjs", "test/ci.mjs"]);
  const referencing = execFileSync("git", ["grep", "-l", "native-fidelity-mocks"], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
  const executable = referencing.filter((file) => !file.startsWith("docs/design/native-fidelity-mocks/") && !/\.md$/.test(file) && !allowed.has(file));
  assert.deepEqual(executable, [], `executable files that reference the skipped design mocks: ${executable.join(", ")}`);
});

test("standalone native-fidelity design mocks are inert across CI and local selectors", () => {
  const mockFiles = [
    "docs/design/native-fidelity-mocks/after/equipment-dark.png",
    "docs/design/native-fidelity-mocks/compare/equipment-light.png",
    "docs/design/native-fidelity-mocks/capture.mjs",
    "docs/design/native-fidelity-mocks/kit.css",
    "docs/design/native-fidelity-mocks/equipment.html",
  ];
  assert.equal(classifyChange(mockFiles).run, false, "only nonproduction mock changes may skip PR jobs");
  assert.equal(selectFullLane(mockFiles).mode, "none", "standalone design references cannot require the full lane");
  assert.equal(selectAffected(mockFiles).mode, "none", "local selectors agree with the PR planner");
  assert.equal(selectVisuals(mockFiles, manifest).mode, "none", "standalone prototypes do not alter production captures");

  const mixed = [...mockFiles, "app.js"];
  assert.equal(classifyChange(mixed).run, true, "real application changes still require the PR lane");
  assert.equal(selectFullLane(mixed).mode, "all", "an unbounded production change cannot be hidden by mock assets");
  assert.equal(selectAffected(mixed).mode !== "none", true);
  assert.equal(selectVisuals(mixed, manifest).mode, "full");
  for (const path of [
    "docs/design/prototype.html", "docs/design/unreviewed-example.js",
    "docs/ui-screens/screens/history/session__phone-390-light-en.png",
    "docs/ui-screens/entry-semantics.json", "docs/ui-screens/manifest.json",
  ]) {
    assert.equal(classifyChange([path]).run, true, path + " remains an executable/unknown input");
    assert.equal(selectFullLane([path]).mode !== "none", true, path + " is not allowlisted");
  }
});

test("CI runs everything unless a change is provably prose-only", () => {
  assert.equal(classifyChange(null).run, true);
  assert.equal(classifyChange([]).run, true);
  assert.equal(classifyChange(["docs/backlog.md", "plans/062.md", ".gitignore", "LICENSE", "docs/ui-screens/README.md"]).run, false);
  for (const document of ["README.md", "NOTICE.md", "docs/recovery-week-policy.md", "tools/README.md"]) {
    assert.equal(classifyChange([document]).run, true, `${document} is an input to a verification contract`);
  }
  for (const fixture of ["test/fixtures/coach-program.txt", "docs/fixtures/catalog-notes.md"]) {
    assert.equal(classifyChange([fixture]).run, true, `${fixture} can be executable test input despite its prose extension`);
  }
  for (const file of ["app.js", "docs/design/prototype.html", "test/fixtures/x.json", ".github/workflows/ci.yml", "docs/ui-screens/screens/app/today__phone-390-light-en.png", "mystery.bin", "tools/serve.py"]) {
    const plan = classifyChange(["docs/note.md", file]);
    assert.equal(plan.run, true, file);
    assert.match(plan.reason, new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.deepEqual(shardMatrix(3), ["1/3", "2/3", "3/3"]);
  assert.equal(shardMatrix().length, CI_SHARDS);
});

test("pull-request file lists use GitHub first-page comparison and fail open on incomplete data", async (t) => {
  // GitHub returns up to 300 changed files ONLY on page 1, independently of commit pagination.
  const first = { files: [
    ...Array.from({ length: 100 }, (_, i) => ({ filename: "src/" + i + ".js", ...(i === 3
      ? { status: "renamed", previous_filename: "src/old.js" } : {}) })),
    { filename: "docs/a.md" },
    { filename: "app.js", patch: "@@ -1 +1 @@\n-old\n+new" },
  ] };
  const urls = [];
  const fetchImpl = async (url) => { urls.push(url); return { ok: true, json: async () => first }; };
  const patches = {};
  const files = await pullRequestFiles({ apiUrl: "https://api.example", repository: "o/r", base: "b".repeat(40),
    head: "h".repeat(40), token: "t", fetchImpl, patches });
  assert.equal(files.length, 103);
  assert.ok(files.includes("src/old.js") && files.includes("app.js"));
  assert.equal(patches["app.js"], "@@ -1 +1 @@\n-old\n+new");
  assert.equal(urls.length, 1, "commit pagination must not trigger further file-list requests");
  assert.match(urls[0], /\/repos\/o\/r\/compare\/b{40}\.\.\.h{40}\?per_page=100&page=1$/);

  const answer = (body) => async () => ({ ok: true, json: async () => body });
  const args = { apiUrl: "x", repository: "o/r", base: "b", head: "h" };
  assert.equal(await pullRequestFiles({ ...args, fetchImpl: answer({
    files: Array.from({ length: 300 }, (_, i) => ({ filename: "f" + i })) }) }), null,
    "300 files may be a truncated comparison and must run the full suite");
  for (const payload of [{}, { files: [] }, { files: [{}] },
    { files: [{ filename: "" }] }, { files: [{ filename: "new.js", status: "renamed" }] }]) {
    assert.equal(await pullRequestFiles({ ...args, fetchImpl: answer(payload) }), null,
      "malformed or empty diff must not suppress the full lane: " + JSON.stringify(payload));
  }
  await assert.rejects(pullRequestFiles({ ...args, fetchImpl: async () => ({ ok: false, status: 403 }) }), /HTTP 403/);

  const dir = scratch(t);
  const eventPath = join(dir, "event.json");
  writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: "b".repeat(40) }, head: { sha: "h".repeat(40) } } }));
  const env = { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath, GITHUB_REPOSITORY: "o/r", GITHUB_API_URL: "https://api.example" };
  const prose = await resolvePlan(env, { fetchImpl: answer({ files: [{ filename: "docs/a.md" }] }) });
  assert.equal(prose.run, false);
  assert.equal(prose.head, "h".repeat(40));
  const code = await resolvePlan(env, { fetchImpl: answer({ files: [{ filename: "app.js" }] }) });
  assert.equal(code.run, true);
  for (const payload of [{ files: [] }, {}]) {
    const incomplete = await resolvePlan(env, { fetchImpl: answer(payload) });
    assert.equal(incomplete.run, true);
    assert.equal(incomplete.full.mode, "all", "unavailable file evidence must run every full-lane test");
  }
  const broken = await resolvePlan(env, { fetchImpl: async () => { throw new Error("offline"); } });
  assert.equal(broken.run, true);
  assert.equal(broken.files, null);
  const push = await resolvePlan({ GITHUB_EVENT_NAME: "push", GITHUB_SHA: "m".repeat(40) });
  assert.equal(push.run, true);
  assert.equal(push.head, "m".repeat(40));
  const manual = await resolvePlan({ GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_SHA: "d".repeat(40) });
  assert.equal(manual.run, true, "manual dispatch cannot select a weaker scope");
  assert.equal(manual.head, "d".repeat(40));
});

test("the gate accepts skipped jobs only when the plan skipped them", () => {
  const fullShards = JSON.stringify(shardMatrix(CI_SHARDS));
  const selected = { plan: { result: "success", outputs: { run: "true", shards: fullShards } }, fast: { result: "success" }, browser: { result: "success" }, service: { result: "success" } };
  assert.doesNotThrow(() => gateResults(selected, { log() {} }));
  assert.throws(() => gateResults({ ...selected, browser: { result: "failure" } }, { log() {} }), /browser: expected success, got failure/);
  assert.throws(() => gateResults({ ...selected, service: { result: "skipped" } }, { log() {} }), /service: expected success, got skipped/);
  assert.throws(() => gateResults({ ...selected, browser: { result: "cancelled" } }, { log() {} }), /browser: expected success, got cancelled/);
  const prose = { plan: { result: "success", outputs: { run: "false", reason: "Only prose changed", shards: fullShards } }, fast: { result: "skipped" }, browser: { result: "skipped" }, service: { result: "skipped" } };
  assert.doesNotThrow(() => gateResults(prose, { log() {} }));
  assert.throws(() => gateResults({ ...prose, fast: { result: "success" } }, { log() {} }), /fast: expected skipped, got success/);
  assert.throws(() => gateResults({ ...prose, fast: { result: "cancelled" } }, { log() {} }), /fast: expected skipped, got cancelled/);
  assert.throws(() => gateResults({ ...selected, plan: { result: "failure" } }, { log() {} }), /plan job failure/);
  assert.throws(() => gateResults({}, { log() {} }), /missing required job plan/);
  const missingService = { ...selected };
  delete missingService.service;
  assert.throws(() => gateResults(missingService, { log() {} }), /missing required job service/);
  const unplanned = { ...prose, plan: { result: "success", outputs: {} } };
  assert.throws(() => gateResults(unplanned, { log() {} }), /run output must be "true" or "false"/);
  for (const run of ["yes", "", null]) {
    assert.throws(() => gateResults({ ...prose, plan: { result: "success", outputs: { run } } }, { log() {} }), /run output must be "true" or "false"/);
  }
  for (const shards of [undefined, "not-json", JSON.stringify(shardMatrix(CI_SHARDS).slice(1)), JSON.stringify(["1/14", "1/14"])]) {
    assert.throws(() => gateResults({ ...selected, plan: { result: "success", outputs: { run: "true", shards } } }, { log() {} }), /plan shards output/);
  }
});

test("runners that compare history use blobless checkout without losing historical commits", () => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
  const section = (name) => {
    const start = workflow.indexOf(`\n  ${name}:\n`);
    assert.ok(start !== -1, `${name} exists`);
    return workflow.slice(start + 1).split(/\n  (?=[a-z][a-z0-9-]*:\n)/)[0];
  };
  for (const name of ["fast", "browser", "full-fast", "full-browser"]) {
    const body = section(name);
    assert.match(body, /uses: actions\/checkout@(?:[0-9a-f]{40}(?:\s+#\s+v5)?|v5)\n\s+with:\n\s+ref: .*\n\s+persist-credentials: false\n\s+filter: blob:none\n(?:\s*#.*\n)*\s+fetch-depth: 0/,
      `${name} fetches all historical commits but only needed file blobs`);
    assert.equal((body.match(/fetch-depth: 0/g) || []).length, 1, `${name} keeps exactly one full-history checkout`);
  }
  assert.doesNotMatch(section("plan"), /filter: blob:none/, "the planner keeps its ordinary shallow checkout");
});

test("the planner, the gates and the service lane check out the repository without its reviewed images", () => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
  const jobs = workflow.slice(workflow.indexOf("\njobs:\n")).split(/\n  (?=[a-z][a-z0-9-]*:\n)/);
  const sparse = jobs.filter((body) => /sparse-checkout: \|/.test(body));
  assert.deepEqual(sparse.map((body) => body.split(":")[0]).sort(), ["ci", "ci-full", "plan", "service"],
    "a job that renders, compares or scans the tree keeps every file");
  const patterns = ["/*", "!/docs/**/*.png", "!/docs/**/*.jpg", "!/docs/**/*.webp", "!/assets/exercise-gifs/"];
  for (const body of sparse) {
    const listed = body.match(/sparse-checkout: \|\n((?: {12}\S+\n)+) {10}sparse-checkout-cone-mode: false\n/)?.[1];
    assert.deepEqual(listed?.trim().split(/\s+/), patterns, "only images stay out: the trainer site's tests import a module from docs/design");
  }
});

test("the workflow stages the targeted full lane behind a passing PR lane", () => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
  assert.match(workflow, /shard: \$\{\{ fromJSON\(needs\.plan\.outputs\.shards\) \}\}/, "the shard list comes from the inventory, not the YAML");
  assert.match(workflow, /node tools\/run-tests\.mjs shard "\$\{\{ matrix\.shard \}\}" --keep-going/);
  assert.match(workflow, /node tools\/ci-plan\.mjs gate\n/);
  const jobsSection = workflow.split(/^jobs:\s*$/m)[1] || "";
  const job = (name) => jobsSection.slice(jobsSection.indexOf(`\n  ${name}:\n`) + 1).split(/\n  (?=[a-z][a-z0-9-]*:\n)/)[0];
  const gateJob = job("ci");
  const guard = gateJob.indexOf('if [ "$RUN" != "true" ] && [ "$RUN" != "false" ]; then');
  assert.ok(guard > 0 && guard < gateJob.indexOf("uses: actions/checkout"),
    "the gate rejects a missing run decision in YAML, before it trusts any checked-out planner code");
  assert.match(gateJob, /RUN: \$\{\{ needs\.plan\.outputs\.run \}\}/);
  assert.match(workflow, /node tools\/ci-plan\.mjs merge-ui-system /);
  assert.match(gateJob, /needs: \[plan, fast, browser, service\]\n\s+if: \$\{\{ always\(\) \}\}/, "the gate evaluates cancelled and unexpectedly skipped jobs as failures");
  const declaredJobs = [...jobsSection.matchAll(/^  ([a-z][a-z0-9-]*):$/gm)].map(([, name]) => name);
  const needsOf = (name) => job(name).match(/^    needs: \[([^\]]+)\]$/m)?.[1].split(",").map((value) => value.trim()) || [];
  assert.deepEqual([...new Set([...needsOf("ci"), ...needsOf("ci-full")])].sort(), declaredJobs.filter((name) => name !== "ci-full").sort(),
    "the two aggregates together wait for every workflow job, including any newly added verification lane");
  assert.deepEqual(needsOf("ci-full"), ["plan", "ci", "full-fast", "full-browser", "full-capture"]);
  assert.match(workflow, /^  schedule:\n    - cron: "[^"]+"$/m, "the full lane also runs nightly");
  assert.match(workflow, /^  push:\n    branches: \[main\]$/m, "the full lane runs on every push to main");
  for (const [name, output] of [["full-fast", "full_fast"], ["full-browser", "full_browser"]]) {
    const body = job(name);
    assert.deepEqual(needsOf(name), ["plan", "ci"], `${name} waits for the PR lane`);
    assert.ok(body.includes(`if: \${{ !cancelled() && needs.plan.outputs.${output} == 'true' && (github.event_name != 'pull_request' || needs.ci.result == 'success') }}`),
      `${name} starts on a PR only after the PR lane passed, and always on main and nightly`);
    assert.match(body, /REPFORGE_FULL_SELECTION: \$\{\{ needs\.plan\.outputs\.full_selection \}\}/, `${name} runs the planned selection`);
  }
  const fullGate = job("ci-full");
  assert.match(fullGate, /if: \$\{\{ always\(\) \}\}/, "even cancellation reaches the full aggregate instead of silently skipping it");
  assert.match(fullGate, /EVENT: \$\{\{ github\.event_name \}\}/);
  assert.match(fullGate, /node tools\/ci-plan\.mjs gate-full/);
  assert.match(fullGate, /node tools\/ci-plan\.mjs merge-ui-system-full/);
  assert.match(workflow, /shard: \$\{\{ fromJSON\(needs\.plan\.outputs\.full_shards\) \}\}/);
  assert.match(workflow, /node tools\/run-tests\.mjs full-shard "\$\{\{ matrix\.shard \}\}" --keep-going/);
  assert.match(workflow, /node tools\/run-tests\.mjs full-fast --keep-going/);
  assert.equal((workflow.match(/if: needs\.plan\.outputs\.run == 'true'/g) || []).length >= 3, true, "test jobs obey the plan");
  assert.match(workflow, /cancel-in-progress: \$\{\{ github\.ref != 'refs\/heads\/main' \}\}/, "a newer push cancels both lanes of any branch run; main never cancels");
  assert.doesNotMatch(workflow, /expected_sha|simulation-feedback|candidate/, "there is one mode");
  for (const name of ["browser", "full-browser"]) {
    const body = job(name);
    assert.match(body, /REPFORGE_CI_CAPTURES_DIR: \$\{\{ github\.workspace \}\}\/\.ci-captures/, `${name} publishes changed frames`);
    assert.match(body, /name: ci-captures-\$\{\{ github\.job \}\}-\$\{\{ strategy\.job-index \}\}-\$\{\{ github\.run_attempt \}\}\n\s+path: \.ci-captures\/\n\s+include-hidden-files: true\n\s+if-no-files-found: ignore/,
      "the dot-directory is uploaded (upload-artifact skips hidden paths by default)");
    assert.match(body, /uses: actions\/cache@(?:[0-9a-f]{40}(?:\s+#\s+v4)?|v4)\n\s+with:\n\s+path: \|\n\s+~\/\.cache\/ms-playwright\n\s+~\/\.cache\/playwright-apt/,
      `${name} reuses the browser and its system packages instead of a slow mirror`);
  }
});

// ------------------------------------------------------------ visual selection

test("share-link visual fixtures pin random preview origins without changing the payload", () => {
  const hash = "#setup=v3.fixture-payload";
  assert.equal(stabilizeShareUrlForCapture(`http://127.0.0.1:43129/index.html${hash}`),
    `http://localhost:8765/index.html${hash}`);
  const production = "https://taurifer.com/index.html#setup=v3.fixture-payload";
  assert.equal(stabilizeShareUrlForCapture(production), production);
});

test("a captured sheet starts at its top left corner, even after a retried click scrolled it sideways", async () => {
  const body = { scrollTop: 240, scrollLeft: 16 };
  const page = { locator: () => ({ evaluate: async (reset) => reset(body) }), evaluate: async () => {} };
  await resetSheetScroll(page, ".sheet");
  assert.deepEqual(body, { scrollTop: 0, scrollLeft: 0 });
});

test("local visual selection ignores non-rendering tests/tools but remains conservative for real inputs", () => {
  for (const file of ["README.md", "docs/backlog.md", "plans/060.md", "docs/example.md", "test/accessibility.mjs", "test/ci.mjs", "tools/run-tests.mjs", "tools/test-selection.mjs", "tools/ci-plan.mjs", "tools/check-production-syntax.mjs", "tools/check-test-syntax.mjs", ".github/workflows/ci.yml"]) {
    assert.equal(selectVisuals([file], manifest).mode, "none", file);
  }
  for (const file of ["app.js", "index.html", "styles.css", "i18n-en.json", "sw.js", "shared-setup.js", "fonts/new.woff2", "assets/exercises/foo.png", "test/browser.mjs", "test/fixtures/shared-setup.mjs", "tools/ui-screens/session.mjs", "tools/ui-screens/screens-app.mjs", "tools/capture-ui-screens.mjs", "docs/ui-screens/manifest.json", "docs/ui-screens/entry-semantics.json", "unknown.txt"]) {
    assert.equal(selectVisuals([file], manifest).mode, "full", file);
  }
  for (const file of ["test/fixtures/seed-program.mjs", "test/fixtures/telemetry.mjs", "test/fixtures/README.md", "test/fixtures/nested/AGENTS.md"]) {
    assert.equal(selectVisuals([file], manifest).mode, "none", file);
  }
  assert.equal(selectVisuals(null, manifest).mode, "full");
  assert.equal(selectVisuals([], manifest, { force: true }).mode, "full");
});

test("annotated app hunks select visual domains and unknown regions widen", () => {
  const source = ["const boot = 1;", "// @ci-domain progress", "const stats = 2;", "// @ci-domain history", "const history = 3;", "// @ci-domain global", "const shared = 4;"].join("\n");
  assert.deepEqual([...domainsForAppDiff(source, "@@ -3 +3 @@\n-const stats = 1;\n+const stats = 2;\n")], ["progress"]);
  assert.deepEqual([...domainsForAppDiff(source, "@@ -5 +5 @@\n-const history = 1;\n+const history = 3;\n")], ["history"]);
  assert.deepEqual([...domainsForAppDiff(source, "@@ -1 +1 @@\n-const boot = 0;\n+const boot = 1;\n")], ["global"]);
  assert.deepEqual([...domainsForAppDiff(source, "@@ -3 +3 @@\n-old\n+new\n@@ -5 +5 @@\n-old\n+new\n")].sort(), ["history", "progress"]);
  assert.throws(() => domainsForAppDiff("// @ci-domain imaginary\n", "@@ -1 +1 @@\n-old\n+new\n"), /invalid/);
  assert.deepEqual([...domainsForAppDiff(source, "@@ -5 +5 @@\n-// @ci-domain history\n+// @ci-domain progress\n")], ["global"]);
  const sample = { screens: [{ flow: "history", id: "edit" }, { flow: "progress", id: "overview" }] };
  assert.deepEqual(selectVisuals(["app.js"], sample, { appSource: source, appDiff: "@@ -5 +5 @@\n-old\n+new\n" }).screens, ["history/edit"]);
});

test("deletions at an annotation boundary retain the deleted region's tests", () => {
  // Context can advance the new-file pointer onto the next domain's marker.
  const source = ["// @ci-domain history", "// @ci-domain progress", "function progress() {}"].join("\n");
  const patch = "@@ -1,4 +1,3 @@\n // @ci-domain history\n-function history() {}\n // @ci-domain progress\n function progress() {}";
  assert.ok(domainsForAppDiff(source, patch).has("history"), "deleted History code requires History verification");
  // A deletion at EOF has no successor: keep its known owner, not global.
  const endSource = ["// @ci-domain history", "const kept = 1;"].join("\n");
  const endPatch = "@@ -1,3 +1,2 @@\n // @ci-domain history\n const kept = 1;\n-const deleted = 2;";
  assert.deepEqual([...domainsForAppDiff(endSource, endPatch)], ["history"]);

  const selection = selectFullLane(["app.js"], { sources: { "app.js": source }, patches: { "app.js": patch } });
  assert.equal(selection.mode, "selected");
  assert.ok(selection.screens.some((key) => key.startsWith("history/")), "affected History frames must be selected");

  const css = ["/* @ci-domain history */", "/* @ci-domain progress */", ".progress { color: inherit; }"].join("\n");
  const cssPatch = "@@ -1,4 +1,3 @@\n /* @ci-domain history */\n-.history { color: inherit; }\n /* @ci-domain progress */\n .progress { color: inherit; }";
  const cssSelection = selectFullLane(["styles.css"], { sources: { "styles.css": css }, patches: { "styles.css": cssPatch } });
  assert.ok(cssSelection.screens.some((key) => key.startsWith("history/")), "deleted History CSS requires History verification");
});

test("app.js hunks after the reviewed History block never inherit History", () => {
  const source = readFileSync(join(process.cwd(), "app.js"), "utf8");
  for (const [marker, expected] of [["function exerciseSessionsDetail", ["global"]], ["function renderProgramHeader", ["program"]],
    ["function renderCatalogueStep", ["entry", "program"]], ["function init()", ["global"]]]) {
    const line = source.split("\n").findIndex((value) => value.startsWith(marker)) + 1;
    assert.ok(line > 0, `production app contains ${marker}`);
    const diff = `@@ -${line} +${line} @@\n-old\n+new\n`;
    assert.deepEqual([...domainsForAppDiff(source, diff)].sort(), expected, marker);
  }
});

test("reviewed source spans select impacted flows while neighboring foundations stay global", () => {
  const sources = Object.fromEntries(["app.js", "styles.css"].map((file) =>
    [file, readFileSync(join(process.cwd(), file), "utf8")]));
  const patchAt = (file, marker) => {
    const n = sources[file].split("\n").findIndex((line) => line.startsWith(marker)) + 1;
    assert.ok(n > 0, file + " contains " + marker);
    return "@@ -" + n + " +" + n + " @@\n-old\n+new";
  };
  for (const [file, marker, expected] of [
    ["app.js", "function startScheduleRepair(", ["entry", "history", "program", "progress"]],
    ["app.js", "function renderReviewFlow(", ["entry", "history", "program", "progress"]],
    ["styles.css", ".program-editor__day{", ["entry", "library", "program"]],
    ["styles.css", ".entry-body .onb__opts.onb__grid{", ["entry", "program"]],
    ["styles.css", ".entry__exercise-results{", ["entry", "program"]],
  ]) {
    const patch = patchAt(file, marker);
    assert.deepEqual([...visualDomains(file, { source: sources[file], diff: patch })].sort(), expected, marker);
    const plan = selectFullLane([file], { patches: { [file]: patch }, sources: { [file]: sources[file] } });
    assert.equal(plan.mode, "selected", marker + ": " + plan.reasons.join("; "));
    if (file === "app.js") {
      assert.equal(selectVisuals([file], loadManifest(), { appSource: sources[file], appDiff: patch }).mode, "screens", marker);
    }
  }
  for (const [file, marker] of [
    ["app.js", "async function continueScheduleDiagnosis("],
    ["app.js", "function init()"],
    ["app.js", "const exerciseMediaBg="],
    ["app.js", "const ExerciseLibraryUi="],
    ["styles.css", "nav{"],
    ["styles.css", ".radio-card.is-disabled,.radio-card:disabled{"],
    ["styles.css", ".exview-head{"],
    ["styles.css", "  --color-ink:"],
  ]) {
    const patch = patchAt(file, marker);
    assert.equal(selectFullLane([file], { patches: { [file]: patch } }).mode, "all", marker);
  }
  const entryPatch = patchAt("styles.css", ".entry__exercise-results{");
  const reviewPatch = patchAt("app.js", "function renderReviewFlow(");
  // Historical PR #513 also changed the screen-capture harness. That input
  // rightfully overrides these focused domains, so no time savings are claimed.
  assert.equal(selectFullLane(["app.js", "styles.css", "tools/ui-screens/screens-app.mjs"], {
    patches: { "app.js": reviewPatch, "styles.css": entryPatch },
  }).mode, "all", "capture harness changes must remain all-lane");
  const selectedTogether = selectFullLane(["app.js", "styles.css"], {
    patches: { "app.js": reviewPatch, "styles.css": entryPatch },
  });
  assert.equal(selectedTogether.mode, "selected", "only the reviewed app/CSS hunks can narrow");
  assert.ok(selectedTogether.ids.length < Object.values(FULL_SUITES).flat().length,
    "an isolated review + entry edit materially reduces command count");
  const mixed = patchAt("styles.css", ".entry__exercise-results{") + "\n" + patchAt("styles.css", "nav{");
  assert.equal(selectFullLane(["styles.css"], { patches: { "styles.css": mixed } }).mode, "all",
    "any shared hunk overrides localized hunks");
});

test("baseline-only selection recaptures whole screens, never isolated variants", () => {
  const plan = selectVisuals(["docs/ui-screens/screens/app/today__phone-390-light-en.png", "docs/ui-screens/README.md"], manifest);
  assert.equal(plan.mode, "screens");
  assert.deepEqual(plan.screens, ["app/today"]);
  assert.equal(selectVisuals(["docs/ui-screens/screens/app/unknown__phone.png"], manifest).mode, "full");
  assert.equal(selectVisuals(["docs/ui-screens/screens/app/today__phone.png", "styles.css"], manifest).mode, "full");
});

// ------------------------------------------------------- targeted full lane

const realLine = (path, startsWith) => {
  const line = readFileSync(join(process.cwd(), path), "utf8").split("\n").findIndex((value) => value.startsWith(startsWith)) + 1;
  assert.ok(line > 0, `${path} contains ${startsWith}`);
  return line;
};
const hunkAt = (line) => `@@ -${line} +${line} @@\n-old\n+new`;
const revisionPatch = (before, after) => `@@ -1 +1 @@\n-${before}\n+${after}`;
const fullIds = (selection) => fullLaneEntries(selection).map(({ suite }) => suiteId(suite));
const fullFiles = (selection) => [...new Set(fullLaneEntries(selection).map(({ suite }) => suite.file))].sort();
const flowsOf = (selection) => [...new Set(selection.screens.map((key) => key.split("/")[0]))].sort();

test("a Focus-only change runs the Focus flows and their full-lane journeys, nothing unrelated", () => {
  const files = ["app.js", "styles.css", "sw.js", "index.html", "docs/ui-screens/screens/workout/focus__phone-390-light-en.png", "docs/design/note.md"];
  const patches = {
    "app.js": hunkAt(realLine("app.js", "function renderWorkout(")),
    "styles.css": hunkAt(realLine("styles.css", "article.exercise--focus{")),
    "sw.js": [revisionPatch('const CACHE = "repforge-v510";', 'const CACHE = "repforge-v511";'),
      revisionPatch('  "./app.js", "./app.js?v=510",', '  "./app.js", "./app.js?v=511",')].join("\n"),
    "index.html": revisionPatch('  <script src="app.js?v=510"></script>', '  <script src="app.js?v=511"></script>'),
  };
  const selection = selectFullLane(files, { patches });
  assert.equal(selection.mode, "selected", selection.reasons.join(" "));
  const flows = flowsOf(selection);
  for (const flow of ["workout", "session"]) assert.ok(flows.includes(flow), `${flow} screens are verified`);
  for (const flow of ["progress", "settings", "install", "library", "program", "onboarding-recommend", "onboarding-start", "programlab"]) {
    assert.equal(flows.includes(flow), false, `${flow} screens are not touched by a Focus change`);
  }
  const selectedFiles = fullFiles(selection);
  for (const file of ["test/focus-mode.mjs", "test/focus-geometry.mjs", "test/why-sheet.mjs", "test/focus-space-summary.mjs",
    "tools/check-ui-system.mjs", "tools/capture-ui-screens.mjs"]) assert.ok(selectedFiles.includes(file), `${file} runs`);
  for (const file of ["test/programlab-ui.mjs", "test/install-modes.mjs", "test/settings-groups.mjs", "test/library-flow.mjs",
    "test/program-editor-sorting.mjs", "test/entry-chooser.mjs", "test/programlab-archive.mjs"]) assert.equal(selectedFiles.includes(file), false, `${file} is not selected`);
  const catalog = fullLaneEntries(selection).filter(({ suite }) => suite.file === "tools/check-ui-system.mjs" || suite.file === "tools/capture-ui-screens.mjs");
  assert.ok(catalog.length && catalog.every(({ suite }) => suite.env?.REPFORGE_CATALOG_SCREENS === selection.screens.join(",")),
    "every catalog sweep is restricted to the selected states");
  assert.ok(fullLaneEntries(selection).length < Object.values(FULL_SUITES).flat().length);
});

test("foundations, unknown inputs and unmappable diffs run the complete full lane", () => {
  const tokens = selectFullLane(["styles.css"], { patches: { "styles.css": hunkAt(realLine("styles.css", "  --color-ink:")) } });
  assert.equal(tokens.mode, "all", "a token change selects everything");
  assert.equal(tokens.screens, null);
  assert.deepEqual(fullIds(tokens), Object.values(FULL_SUITES).flat().map(suiteId));
  const shellHunk = { "app.js": hunkAt(realLine("app.js", "function init()")) };
  assert.equal(selectFullLane(["app.js"], { patches: shellHunk }).mode, "all", "unannotated app.js widens");
  for (const file of ["motion-layer.js", "motion-polish.css", "durable-state.js", "workout-draft.js", "i18n-en.json", "exercises.js",
    "vendor/x.js", "fonts/a.woff2", "test/browser.mjs", "tools/ui-screens/session.mjs", "docs/ui-screens/manifest.json",
    "tools/ui-role-inventory.json", ".github/workflows/ci.yml", "tools/test-selection.mjs", "test/suites.mjs", "mystery.bin",
    "tools/capture-ui-screens.mjs", "tools/check-ui-system.mjs", "tools/ci-selection.mjs"]) {
    assert.equal(selectFullLane([file], { patches: {} }).mode, "all", file);
  }
  assert.equal(selectFullLane(["sw.js"], { patches: { "sw.js": revisionPatch('  "./app.js",', '  "./app.js", "./new.js",') } }).mode, "all",
    "a changed precache inventory is not a revision bump");
  assert.equal(selectFullLane(["index.html"], { patches: { "index.html": revisionPatch("<main>", "<main class=x>") } }).mode, "all");
  assert.equal(selectFullLane(["app.js"], { patches: {} }).mode, "all", "a missing patch cannot be narrowed");
  assert.equal(selectFullLane(null).mode, "all");
  assert.equal(selectFullLane(["styles.css"], { patches: { "styles.css": "@@ -1 +1 @@\n-/* @ci-domain workout */\n+/* @ci-domain history */" } }).mode, "all",
    "moving an ownership marker widens");
});

test("full-lane selection is exact for suite, fixture, prose and Program Lab changes", () => {
  assert.equal(selectFullLane(["docs/backlog.md", "plans/080.md"]).mode, "none");
  assert.equal(selectFullLane([]).mode, "none");
  const history = selectFullLane(["test/history.mjs"]);
  assert.equal(history.mode, "selected");
  assert.deepEqual(fullFiles(history), ["test/history.mjs"]);
  assert.deepEqual(history.screens, []);
  assert.equal(selectFullLane(["test/native-feel.mjs"]).mode, "none", "a pull-request suite already ran in the PR lane");
  const readme = selectFullLane(["README.md"]);
  assert.deepEqual(fullFiles(readme), ["test/simulation.mjs"], "README.md is a full-lane input despite being prose");
  const lab = selectFullLane(["programlab/ui.js"]);
  assert.equal(lab.mode, "selected");
  assert.ok(fullFiles(lab).includes("test/programlab-ui.mjs"));
  assert.deepEqual(flowsOf(lab), ["programlab"]);
  const baseline = selectFullLane(["docs/ui-screens/screens/history/conflict__phone-390-light-en.png"]);
  assert.deepEqual(baseline.screens, ["history/conflict"]);
});

test("targeted catalog sweeps re-stripe only the selected states and the plan sizes the matrix from data", () => {
  const real = loadManifest();
  const screens = real.screens.filter((screen) => screen.flow === "workout").map((screen) => `${screen.flow}/${screen.id}`);
  const selection = { mode: "selected", ids: [suiteId(FULL_SUITES["full-browser"].find((suite) => suite.file === "test/focus-mode.mjs"))], screens };
  const entries = fullLaneEntries(selection);
  const uiSystem = entries.filter(({ suite }) => suite.file === "tools/check-ui-system.mjs");
  const visual = entries.filter(({ suite }) => suite.file === "tools/capture-ui-screens.mjs");
  assert.ok(uiSystem.length >= 1 && uiSystem.length <= UI_SYSTEM_SHARDS && visual.length >= 1 && visual.length <= VISUAL_SHARDS);
  const roleKeys = roleAuditCaptures(real, { screens }).length;
  const roleParts = uiSystem.map(({ suite }) => shardCaptures(Array.from({ length: roleKeys }, (_, i) => i), parseShard(suite.args[1])));
  assert.equal(roleParts.flat().length, roleKeys);
  assert.ok(roleParts.every((part) => part.length), "no targeted UI-system stripe is empty");
  const frames = visual.map(({ suite }) => selectCaptures({ screens, shard: parseShard(suite.args[2]), withoutRoleFrames: true }));
  const shared = roleAuditFrames(real);
  assert.deepEqual([...frames.flat().map(captureKey), ...roleAuditCaptures(real, { screens }).map(captureKey).filter((key) => shared.has(key))].sort(),
    selectCaptures({ screens }).map(captureKey).sort(), "the role audit and the verify stripes compare every selected frame once");
  assert.ok(frames.every((part) => part.length), "no targeted verify stripe is empty");
  // A targeted stripe never costs more than a full one; it costs the same when the selection is exactly one full
  // stripe's worth of states (the workout flow's 32 states against 224 / 7, 2026-10-24).
  assert.ok(suiteSeconds(uiSystem[0].suite) <= suiteSeconds(FULL_SUITES["full-browser"].find((suite) => suite.file === "tools/check-ui-system.mjs")));
  const browser = entries.filter(({ lane }) => lane === "full-browser");
  const count = fullShardCount(browser);
  assert.ok(count >= 1 && count <= FULL_SHARDS && count <= browser.length);
  const bins = shardSuites(browser, count);
  assert.equal(bins.flatMap((bin) => bin.entries).length, browser.length);
  assert.equal(fullShardCount(browserEntries(FULL_SUITES)), FULL_SHARDS, "the complete lane keeps its full matrix");
  assert.deepEqual(fullLaneEntries({ mode: "none", ids: [], screens: [] }), []);
  assert.deepEqual(fullLaneEntries(JSON.parse(JSON.stringify(selection))), entries, "the plan output round-trips to the same commands");
  const planned = shardPlan({ index: 1, count }, FULL_SUITES, selection);
  assert.deepEqual(planned.entries, bins[0].entries, "a runner computes the same targeted split as the plan");
});

test("the plan publishes the targeted full lane for pull requests and the complete one elsewhere", async (t) => {
  const dir = scratch(t);
  const eventPath = join(dir, "event.json");
  writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: "b".repeat(40) }, head: { sha: "h".repeat(40) } } }));
  const env = { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath, GITHUB_REPOSITORY: "o/r", GITHUB_API_URL: "https://api.example" };
  const answer = (files) => async () => ({ ok: true, json: async () => ({ files }) });
  const suite = await resolvePlan(env, { fetchImpl: answer([{ filename: "test/history.mjs", patch: "@@ -1 +1 @@\n-a\n+b" }]) });
  assert.equal(suite.full.mode, "selected");
  assert.deepEqual(fullFiles(suite.full), ["test/history.mjs"]);
  const outputs = planOutputs(suite);
  assert.equal(outputs.full_run, "true");
  assert.equal(outputs.full_fast, "false");
  assert.equal(outputs.full_browser, "true");
  assert.deepEqual(JSON.parse(outputs.full_shards), ["1/1"]);
  assert.deepEqual(JSON.parse(outputs.full_selection), { mode: suite.full.mode, ids: suite.full.ids, screens: suite.full.screens });
  const prose = planOutputs(await resolvePlan(env, { fetchImpl: answer([{ filename: "docs/a.md" }]) }));
  assert.equal(prose.full_run, "false");
  assert.equal(prose.full_browser, "false");
  const push = planOutputs(await resolvePlan({ GITHUB_EVENT_NAME: "push", GITHUB_SHA: "m".repeat(40) }));
  assert.equal(JSON.parse(push.full_selection).mode, "all", "main never narrows");
  assert.deepEqual(JSON.parse(push.full_shards), shardMatrix(FULL_SHARDS));
  assert.equal(push.full_fast, "true");
  const broken = planOutputs(await resolvePlan(env, { fetchImpl: async () => { throw new Error("offline"); } }));
  assert.equal(JSON.parse(broken.full_selection).mode, "all", "an unknown change list runs everything");
});

const TREE = "a".repeat(40);
const GREEN = { conclusion: "success", run_attempt: 1 };
/** The Actions API as findProof reads it: artifacts by name, then the run that uploaded one. */
const actionsApi = (artifacts, runs = {}, asked = []) => async (url) => {
  asked.push(url);
  const name = /artifacts\?name=([\w-]+)/.exec(url)?.[1];
  return { ok: true, json: async () => (name ? { artifacts: artifacts.filter((artifact) => artifact.name === name) } : runs[/\/actions\/runs\/(\d+)$/.exec(url)[1]]) };
};
const proofOf = (lane, id, extra = {}) => ({ name: `proven-${lane}-${TREE}`, expired: false, workflow_run: { id, repository_id: 1, head_repository_id: 1 }, ...extra });
const planFor = async (event, artifacts = [], asked = []) => planOutputs(await resolvePlan(
  { GITHUB_EVENT_NAME: event, GITHUB_SHA: "m".repeat(40), GITHUB_REPOSITORY: "o/r", GITHUB_API_URL: "https://api.example" },
  { tree: TREE, fetchImpl: actionsApi(artifacts, { 7: GREEN, 8: GREEN }, asked) }));
/** Both gates over a plan whose browser jobs ended as given (skipped where the plan skipped them), and the proofs they record. */
const gateProofs = (event, outputs, { browser = "success", full = "success" } = {}) => {
  const plan = { result: "success", outputs }, passed = { result: "success" }, log = () => {};
  const ended = (selected, result) => ({ result: selected === "true" ? result : "skipped" });
  const pr = { plan, fast: passed, service: passed, browser: ended(outputs.browser, browser) };
  const complete = { plan, ci: passed, "full-fast": ended(outputs.full_fast, "success"), "full-browser": ended(outputs.full_browser, full) };
  gateResults(pr, { event, log });
  gateFullResults(complete, { event, log });
  return [proofName("ci", pr), proofName("ci-full", complete)];
};
const BOTH = [`proven-ci-${TREE}`, `proven-ci-full-${TREE}`];

test("only a finished, green, first-attempt run of this repository proves a tree", async () => {
  const find = (run, extra, lane = "ci-full") => findProof(lane, TREE, { apiUrl: "https://api.example", repository: "o/r", token: "t",
    fetchImpl: actionsApi([proofOf("ci-full", 7, extra)], { 7: run }) });
  assert.equal(await find(GREEN), 7);
  for (const [why, run] of [
    ["a cancelled run, even if this lane had already passed", { conclusion: "cancelled", run_attempt: 1 }],
    ["a red run, even if this lane had already passed", { conclusion: "failure", run_attempt: 1 }],
    ["a run that has not finished", { conclusion: null, run_attempt: 1 }],
    ["a run that went green when it was re-run", { conclusion: "success", run_attempt: 2 }],
  ]) assert.equal(await find(run), null, `${why} is no proof`);
  assert.equal(await find(GREEN, { expired: true }), null, "a proof ages out with its artifact");
  assert.equal(await find(GREEN, { workflow_run: { id: 7, repository_id: 1, head_repository_id: 2 } }), null, "a fork's pull request can upload any artifact name");
  assert.equal(await find(GREEN, { workflow_run: null }), null);
  assert.equal(await find(GREEN, {}, "ci"), null, "each lane needs its own proof");
  const two = actionsApi([proofOf("ci", 7), proofOf("ci", 8)], { 7: { conclusion: "failure", run_attempt: 1 }, 8: GREEN });
  assert.equal(await findProof("ci", TREE, { apiUrl: "https://api.example", repository: "o/r", fetchImpl: two }), 8, "another run may still prove it");
  await assert.rejects(findProof("ci", TREE, { apiUrl: "x", repository: "o/r", fetchImpl: async () => ({ ok: false, status: 403 }) }), /HTTP 403/);
});

test("a targeted full lane never proves the complete one", async (t) => {
  const eventPath = join(scratch(t), "event.json");
  writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: "b".repeat(40) }, head: { sha: "h".repeat(40) } } }));
  const pullRequest = async (files) => planOutputs(await resolvePlan(
    { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: eventPath, GITHUB_REPOSITORY: "o/r", GITHUB_API_URL: "https://api.example" },
    { tree: TREE, fetchImpl: async () => ({ ok: true, json: async () => ({ files }) }) }));
  const targeted = await pullRequest([{ filename: "test/history.mjs", patch: "@@ -1 +1 @@\n-a\n+b" }]);
  assert.equal(JSON.parse(targeted.full_selection).mode, "selected");
  assert.deepEqual(gateProofs("pull_request", targeted), [BOTH[0], ""], "it passed its gate, and proves only the PR lane");
  assert.deepEqual(gateProofs("pull_request", await pullRequest([{ filename: "tools/ci-plan.mjs", patch: "@@ -1 +1 @@\n-a\n+b" }])), BOTH,
    "a pull request that ran the complete full lane proves both");
  const push = await planFor("push", [proofOf("ci", 7)]);
  assert.deepEqual([push.browser, push.full_browser, push.proven_full], ["false", "true", ""], "so the push to main skips only the PR lane's browser jobs");
  assert.deepEqual(JSON.parse(push.full_shards), shardMatrix(FULL_SHARDS), "and runs every full-lane shard");
});

test("a push to main skips only the browser jobs its exact tree already passed", async () => {
  const proven = await planFor("push", [proofOf("ci", 7), proofOf("ci-full", 8)]);
  assert.deepEqual([proven.tree, proven.proven_ci, proven.proven_full], [TREE, "7", "8"]);
  assert.deepEqual([proven.browser, proven.full_browser], ["false", "false"]);
  assert.deepEqual([proven.run, proven.full_run, proven.full_fast], ["true", "true", "true"],
    "the Node lanes still run: the generative suite draws new cases from each commit");
  assert.equal(JSON.parse(proven.full_selection).mode, "all", "the selection itself never narrows");
  const unproven = await planFor("push");
  assert.deepEqual([unproven.browser, unproven.full_browser], ["true", "true"]);
  for (const event of ["schedule", "workflow_dispatch"]) {
    const asked = [], complete = await planFor(event, [proofOf("ci", 7), proofOf("ci-full", 8)], asked);
    assert.deepEqual([complete.browser, complete.full_browser, complete.proven_ci, complete.proven_full], ["true", "true", "", ""], `${event} always runs everything`);
    assert.deepEqual(asked, [], `${event} does not even look for a proof`);
  }
  const offline = planOutputs(await resolvePlan({ GITHUB_EVENT_NAME: "push", GITHUB_REPOSITORY: "o/r" }, { tree: TREE, fetchImpl: async () => { throw new Error("offline"); } }));
  assert.deepEqual([offline.browser, offline.full_browser, offline.proven_ci], ["true", "true", ""], "an unanswered question runs everything");
});

test("every proof is a real run: a skipped, cancelled, failed or replayed lane records none", async (t) => {
  assert.deepEqual(gateProofs("schedule", await planFor("schedule")), BOTH, "a green nightly run may prove a later push");
  const push = await planFor("push");
  assert.deepEqual(gateProofs("push", push), BOTH, "so may a push that ran everything");
  assert.deepEqual(gateProofs("push", await planFor("push", [proofOf("ci", 7), proofOf("ci-full", 8)])), ["", ""], "a push that skipped them may not");
  for (const result of ["cancelled", "failure", "skipped"]) {
    assert.throws(() => gateProofs("push", push, { browser: result }), new RegExp(`browser: expected success, got ${result}`));
    assert.throws(() => gateProofs("push", push, { full: result }), new RegExp(`full-browser: expected success, got ${result}`));
  }
  const cwd = scratch(t);
  writeFileSync(join(cwd, "flips.mjs"), 'process.exitCode = process.env.REPFORGE_TRACE === "1" ? 0 : 9;\n');
  const shard = await runLane("fixture", [{ file: "flips.mjs", args: [] }], { cwd, outputDir: join(cwd, "results"), env: { ...process.env, REPFORGE_TRACE: "0" },
    browser: true, diagnosticReplay: true, source: { head: "fixture-clean-head", dirty: false }, log: quiet });
  assert.deepEqual([shard.results[0].diagnostic.exitCode, shard.failed], [0, 1], "a suite that passes only on its replay leaves its shard failed");
});

test("the gates accept a skipped browser lane only on a push with a proof", () => {
  const log = () => {};
  const shards = JSON.stringify(shardMatrix(CI_SHARDS));
  const pr = (outputs, browser) => ({ plan: { result: "success", outputs: { run: "true", shards, ...outputs } }, fast: { result: "success" }, browser: { result: browser }, service: { result: "success" } });
  assert.doesNotThrow(() => gateResults(pr({ browser: "false", proven_ci: "7" }, "skipped"), { event: "push", log }));
  assert.throws(() => gateResults(pr({ browser: "false", proven_ci: "" }, "skipped"), { event: "push", log }), /browser: expected success, got skipped/);
  assert.throws(() => gateResults(pr({ browser: "false", proven_ci: "7" }, "failure"), { event: "push", log }), /browser: expected skipped, got failure/);
  assert.throws(() => gateResults({ ...pr({ browser: "false", proven_ci: "7" }, "skipped"), fast: { result: "skipped" } }, { event: "push", log }), /fast: expected success/);
  assert.throws(() => gateResults(pr({ browser: "false", proven_ci: "yes" }, "skipped"), { event: "push", log }), /cannot reuse proof/);
  const full = { full_run: "true", full_fast: "true", full_shards: JSON.stringify(shardMatrix(FULL_SHARDS)), full_selection: '{"mode":"all","ids":null,"screens":null}' };
  const main = (outputs, browser) => ({ plan: { result: "success", outputs: { ...full, ...outputs } }, ci: { result: "success" }, "full-fast": { result: "success" }, "full-browser": { result: browser } });
  assert.doesNotThrow(() => gateFullResults(main({ full_browser: "false", proven_full: "8" }, "skipped"), { event: "push", log }));
  assert.throws(() => gateFullResults(main({ full_browser: "false", proven_full: "" }, "skipped"), { event: "push", log }), /full_browser output disagrees/);
  assert.throws(() => gateFullResults(main({ full_browser: "true", proven_full: "8" }, "success"), { event: "push", log }), /full_browser output disagrees/);
  for (const event of ["pull_request", "schedule", "workflow_dispatch"]) {
    assert.throws(() => gateResults(pr({ browser: "false", proven_ci: "7" }, "skipped"), { event, log }), /cannot reuse proof/);
    assert.throws(() => gateFullResults(main({ full_browser: "false", proven_full: "8" }, "skipped"), { event, log }), /cannot reuse proof/);
  }
});

test("the workflow records the proof a gate names, after the lane's last check", () => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
  const jobsSection = workflow.split(/^jobs:\s*$/m)[1] || "";
  const job = (name) => jobsSection.slice(jobsSection.indexOf(`\n  ${name}:\n`) + 1).split(/\n  (?=[a-z][a-z0-9-]*:\n)/)[0];
  for (const [name, gate, last] of [["ci", "gate", "merge-ui-system"], ["ci-full", "gate-full", "merge-ui-system-full"]]) {
    const steps = job(name).split(/\n(?=      - )/).slice(1).map((step) => step.replace(/\n\s+#.*/g, ""));
    const at = (pattern) => steps.findIndex((step) => pattern.test(step));
    const upload = at(/name: \$\{\{ steps\.gate\.outputs\.proof \}\}/);
    assert.match(steps[at(new RegExp(`ci-plan\\.mjs ${gate}$`, "m"))], /^ {6}- id: gate\n/);
    assert.ok(at(new RegExp(`ci-plan\\.mjs ${last} `)) > 0 && upload > at(new RegExp(`ci-plan\\.mjs ${last} `)), `${name} records its proof after its last check`);
    assert.match(steps[upload], /^ {6}- if: steps\.gate\.outputs\.proof != ''\n {8}continue-on-error: true\n/, "a failed upload is not a red gate");
    assert.match(steps[upload], /\n {10}retention-days: 7(?:\n|$)/, "a proof lives seven days");
  }
  assert.match(job("browser"), /if: needs\.plan\.outputs\.run == 'true' && needs\.plan\.outputs\.browser != 'false'\n/);
  assert.match(job("plan"), /permissions:\n\s+contents: read\n(?:\s+#.*\n)*\s+actions: read\n/);
  assert.equal((workflow.match(/actions: read/g) || []).length, 1, "only the planner reads other runs");
});

test("the full gate is staged behind the PR lane and accepts only what the plan skipped", () => {
  const selection = { mode: "selected", ids: [suiteId(FULL_SUITES["full-browser"].find((suite) => suite.file === "test/history.mjs"))], screens: [] };
  const plan = (outputs) => ({ result: "success", outputs: { full_run: "true", full_fast: "false", full_browser: "true", full_shards: '["1/1"]', full_selection: JSON.stringify(selection), ...outputs } });
  const targeted = { plan: plan(), ci: { result: "success" }, "full-fast": { result: "skipped" }, "full-browser": { result: "success" } };
  assert.doesNotThrow(() => gateFullResults(targeted, { event: "pull_request", log() {} }));
  assert.throws(() => gateFullResults({ ...targeted, ci: { result: "failure" } }, { event: "pull_request", log() {} }), /PR lane/);
  assert.throws(() => gateFullResults({ ...targeted, "full-fast": { result: "success" } }, { event: "pull_request", log() {} }), /full-fast: expected skipped/);
  assert.throws(() => gateFullResults({ ...targeted, "full-browser": { result: "skipped" } }, { event: "pull_request", log() {} }), /full-browser: expected success/);
  assert.throws(() => gateFullResults({ ...targeted, "full-browser": { result: "cancelled" } }, { event: "pull_request", log() {} }), /full-browser: expected success, got cancelled/);
  assert.throws(() => gateFullResults({ ...targeted, ci: { result: "cancelled" } }, { event: "pull_request", log() {} }), /PR lane/);
  const nothing = { plan: plan({ full_run: "false", full_browser: "false", full_selection: '{"mode":"none","ids":[],"screens":[]}' }),
    ci: { result: "success" }, "full-fast": { result: "skipped" }, "full-browser": { result: "skipped" } };
  assert.doesNotThrow(() => gateFullResults(nothing, { event: "pull_request", log() {} }));
  assert.throws(() => gateFullResults(targeted, { event: "push", log() {} }), /complete/, "main and nightly never accept a narrowed lane");
  const complete = { plan: plan({ full_fast: "true", full_shards: JSON.stringify(shardMatrix(FULL_SHARDS)), full_selection: '{"mode":"all","ids":null,"screens":null}' }), ci: { result: "failure" },
    "full-fast": { result: "success" }, "full-browser": { result: "success" } };
  assert.doesNotThrow(() => gateFullResults(complete, { event: "push", log() {} }), "a red PR lane on main still lets the full lane report");
  assert.throws(() => gateFullResults({ ...complete, plan: { result: "failure" } }, { event: "push", log() {} }), /plan job/);
});

test("targeted UI-system reports merge against the selected states without the catalog-wide rule", () => {
  const inventory = { components: [{ id: "a", selector: ".a" }, { id: "b", selector: ".b" }], exceptions: [] };
  const real = loadManifest();
  const screens = ["workout/focus", "workout/rest-running"];
  const selection = { mode: "selected", ids: [], screens };
  const sweeps = fullLaneEntries(selection).filter(({ suite }) => suite.file === "tools/check-ui-system.mjs");
  const keys = roleAuditCaptures(real, { screens }).map(captureKey);
  const reports = sweeps.map(({ suite }) => {
    const shard = parseShard(suite.args[1]);
    const captureKeys = shardCaptures(keys, shard);
    return { schemaVersion: 2, shard, screens: captureKeys.length, captureKeys, matched: ["a"], matchedExceptions: [], problems: 0 };
  });
  const dir = mkdtempSync(join(tmpdir(), "taurifer-targeted-ui-"));
  try {
    reports.forEach((report, index) => { mkdirSync(join(dir, `full-shard-${index}-1`, "x"), { recursive: true });
      writeFileSync(join(dir, `full-shard-${index}-1`, "x", "ui-system-shard.json"), JSON.stringify(report)); });
    // The synthetic inventory fails the real catalog's metadata rules; only the merge's own verdict matters here.
    const mergeProblems = (problems) => problems.filter((p) => /never rendered|duplicates capture key|reported \d+ time|expected \d+ reports|catalog states, expected|capture keys do not match|reported role problems/.test(p));
    const merged = mergeFullUiSystemReports(dir, { inventory, manifest: real, selection });
    assert.equal(merged.shards, sweeps.length);
    assert.deepEqual(mergeProblems(merged.problems), [], "selector b is not required in a targeted sweep");
    const complete = mergeFullUiSystemReports(dir, { inventory, manifest: real });
    assert.ok(mergeProblems(complete.problems).length, "the same reports cannot pass as the complete sweep");
    const short = mergeFullUiSystemReports(dir, { inventory, manifest: real, selection: { ...selection, screens: [...screens, "workout/why-manual"] } });
    assert.ok(mergeProblems(short.problems).length, "a targeted sweep must render every selected state");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CI-captured frames are published with a manifest and placed only onto registered catalog paths", (t) => {
  const real = loadManifest();
  const dir = scratch(t);
  const [capture] = expandCaptures(real).filter((value) => value.flow === "workout");
  const relativePath = relative(process.cwd(), capturePath(real, capture)).replaceAll("\\", "/");
  const rendered = join(dir, "rendered.png");
  writeFileSync(rendered, "new-pixels");
  const published = join(dir, "published");
  recordCiCaptures({ dir: published, producer: "verify-1-6", source: "a".repeat(40),
    frames: [{ path: relativePath, file: rendered, state: `${capture.flow}/${capture.screen}`, reasons: ["pixels differ"] }] });
  assert.equal(recordCiCaptures({ dir: undefined, producer: "x", source: "a".repeat(40), frames: [] }), null, "local runs publish nothing");
  const changes = JSON.parse(readFileSync(join(published, "changes-verify-1-6.json"), "utf8"));
  assert.deepEqual(changes.frames.map((frame) => frame.path), [relativePath]);
  const download = join(dir, "download");
  cpSync(published, join(download, "ci-captures-full-browser-0-1"), { recursive: true });
  const target = join(dir, "repo");
  const placed = placeCiCaptures({ downloadRoot: download, targetRoot: target, manifest: real, expectedSource: "a".repeat(40) });
  assert.deepEqual(placed.written, [relativePath]);
  assert.deepEqual(placed.states, [`${capture.flow}/${capture.screen}`]);
  assert.equal(readFileSync(join(target, relativePath), "utf8"), "new-pixels");
  assert.throws(() => placeCiCaptures({ downloadRoot: download, targetRoot: target, manifest: real, expectedSource: "b".repeat(40) }), /source/,
    "frames rendered from another commit are refused");
  const forged = join(dir, "forged");
  mkdirSync(join(forged, "ci-captures-x", "frames"), { recursive: true });
  writeFileSync(join(forged, "ci-captures-x", "frames", "app.js"), "x");
  writeFileSync(join(forged, "ci-captures-x", "changes-x.json"), JSON.stringify({ schemaVersion: 1, kind: "ci-captures", source: "a".repeat(40), producer: "x",
    frames: [{ path: "app.js", state: "workout/focus", reasons: [] }] }));
  assert.throws(() => placeCiCaptures({ downloadRoot: forged, targetRoot: target, manifest: real, expectedSource: "a".repeat(40) }), /registered catalog/);
});

test("verify publishes the changed frames it rendered when CI asks for captures", (t) => {
  const real = loadManifest();
  const dir = scratch(t);
  const stagingRoot = join(dir, "staging");
  const committedRoot = join(process.cwd(), real.artifactRoot);
  for (const capture of expandCaptures(real)) {
    const target = capturePath(real, capture, stagingRoot);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(capturePath(real, capture, committedRoot), target);
  }
  const [victim] = expandCaptures(real).filter((capture) => capture.flow === "workout");
  const [impostor] = expandCaptures(real).filter((capture) => capture.flow === "progress" && capture.viewport === victim.viewport
    && capture.theme === victim.theme && capture.locale === victim.locale && capture.text === victim.text);
  const victimPath = capturePath(real, victim, stagingRoot);
  rmSync(victimPath);
  cpSync(capturePath(real, impostor, committedRoot), victimPath);
  const semantic = JSON.parse(readFileSync(join(process.cwd(), "docs/ui-screens/entry-semantics.json"), "utf8"));
  const captures = join(dir, "captures");
  assert.equal(verifyCatalog({ stagingRoot, semanticArtifact: semantic, artifactDir: join(dir, "artifacts"), manifest: real,
    captures: { dir: captures, producer: "verify-test", source: "c".repeat(40) } }), false);
  const changes = JSON.parse(readFileSync(join(captures, "changes-verify-test.json"), "utf8"));
  const repoPath = `${real.artifactRoot}/${relative(stagingRoot, victimPath).replaceAll("\\", "/")}`;
  assert.deepEqual(changes.frames.map((frame) => frame.path), [repoPath]);
  assert.deepEqual(readFileSync(join(captures, "frames", repoPath)), readFileSync(capturePath(real, impostor, committedRoot)));
});


const AREA_CASES = [
  // [area, file, line that starts with, flows that must be verified, flows that must not]
  ["Today", "today-ui.js", "  function renderToday(", ["today"], ["progress", "settings", "install", "library", "onboarding-start"]],
  ["Today", "styles.css", ".today-session{", ["today"], ["workout", "progress", "history", "settings"]],
  ["History", "app.js", "function historySessionOutcome(", ["history"], ["today", "workout", "settings", "onboarding-start"]],
  ["History", "styles.css", "/* ---- History session page", ["history"], ["today", "progress", "settings"]],
  ["Progress", "app.js", "function renderStrengthDash(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Progress exercise chart", "progress-ui.js", "    function chartSvg(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Progress exercise chart detail", "progress-ui.js", "    function chartDetailHtml(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Exercise detail records", "progress-ui.js", "    function exerciseRecordsHtml(", ["progress", "library"], ["today", "workout", "history", "settings"]],
  ["Exercise detail recent sessions", "progress-ui.js", "    function exerciseSessionRowsHtml(", ["progress", "library"], ["today", "workout", "history", "settings"]],
  ["Exercise detail presentation", "progress-ui.js", "    function exerciseDetailHtml(", ["progress", "library"], ["today", "workout", "history", "settings"]],
  ["Progress Review outcomes", "progress-ui.js", "    function reviewOutcomesHtml(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Progress Strength rows", "progress-ui.js", "    function renderStrengthRows(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Progress records", "progress-ui.js", "function renderPRTimeline(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Progress Hero", "progress-ui.js", "function renderProgressHero(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Progress Overview strength", "progress-ui.js", "function renderOverviewStrength(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Progress Overview volume", "progress-ui.js", "function renderOverviewVolume(", ["progress"], ["today", "workout", "history", "settings"]],
  ["Progress", "styles.css", "/* ---- Progress: the exercise chart", ["progress"], ["today", "workout", "history", "settings"]],
  ["Program", "app.js", "function renderProgramHeader(", ["program"], ["today", "workout", "progress", "onboarding-start"]],
  ["Program", "styles.css", "/* ---- Program overview as a ledger", ["program"], ["today", "workout", "progress", "settings"]],
  ["Editor navigation", "app.js", "function attemptProgramEditorDismiss(", ["program", "onboarding-build"], ["today", "workout", "progress", "settings"]],
  ["Editor sheet", "program-editor.js", "    function enterProgramEditorSheet(", ["program", "onboarding-build"], ["today", "workout", "progress", "settings"]],
  ["Onboarding", "app.js", "function renderOnboarding(", ["onboarding-start", "onboarding-recommend", "program"], ["today", "workout", "progress", "settings"]],
  ["Onboarding", "styles.css", "/* ---- Plan 064 R4b: Recommend", ["onboarding-recommend"], ["today", "workout", "progress", "settings"]],
  ["Landing", "app.js", "function setFirstRunOffer(", ["onboarding-start", "install"], ["today", "workout", "progress"]],
  ["Settings", "app.js", "const SettingsUi=", ["settings"], ["today", "workout", "progress", "onboarding-start"]],
  ["Settings", "styles.css", "/* ---- Cards (rare", ["settings"], ["today", "workout", "progress", "onboarding-start"]],
  ["Summary", "session-summary-ui.js", "  function renderSessionSummary(", ["session", "today"], ["progress", "settings", "onboarding-start"]],
  ["Library", "app.js", "function openLibrary(", ["library", "program"], ["today", "progress", "settings"]],
];

test("each mapped UI area narrows the full lane to its own flows", () => {
  for (const [area, file, startsWith, must, mustNot] of AREA_CASES) {
    const selection = selectFullLane([file], { patches: { [file]: hunkAt(realLine(file, startsWith)) } });
    const label = `${area} (${file}: ${startsWith})`;
    assert.equal(selection.mode, "selected", `${label}: ${selection.reasons.join(" ")}`);
    const flows = flowsOf(selection);
    for (const flow of must) assert.ok(flows.includes(flow), `${label} verifies ${flow}`);
    for (const flow of mustNot) assert.equal(flows.includes(flow), false, `${label} leaves ${flow} alone`);
    assert.ok(fullLaneEntries(selection).length < Object.values(FULL_SUITES).flat().length, `${label} runs less than the complete lane`);
  }
});

test("shared, durable and core app.js lines between the areas still run the complete lane", () => {
  for (const startsWith of ["function render(){", "async function commitProgramEditorProposal(", "const SETUP_DRAFT_KEY", "function detectPRs(",
    "async function activateEntryPreview(", "async function commitSharedSetup(", "function summaries(", "function setFieldVals(", "function referencedCustomExercises(",
    "async function commitImportReview(", "const sameDefinition="]) {
    assert.equal(selectFullLane(["app.js"], { patches: { "app.js": hunkAt(realLine("app.js", startsWith)) } }).mode, "all", startsWith);
  }
  assert.equal(selectFullLane(["styles.css"], { patches: { "styles.css": hunkAt(realLine("styles.css", ".btn--cta.btn--noarrow:disabled")) } }).mode, "all",
    "a shared button rule inside the entry block stays global");
});

// ------------------------------------------------ deterministic failures and one-round visuals

test("a failure its suite marks deterministic is not replayed; any other browser failure still is", async (t) => {
  const cwd = scratch(t);
  writeFileSync(join(cwd, "frames.mjs"), [
    'import { markDeterministicFailure } from ' + JSON.stringify(join(process.cwd(), "tools/ci-captures.mjs")) + ";",
    'if (process.env.REPFORGE_TRACE === "1") { process.exitCode = 0; } else { markDeterministicFailure("catalog frames differ"); process.exitCode = 1; }',
  ].join("\n"));
  writeFileSync(join(cwd, "flips.mjs"), 'process.exitCode = process.env.REPFORGE_TRACE === "1" ? 0 : 9;\n');
  const report = await runLane("fixture", [{ file: "frames.mjs", args: [] }, { file: "flips.mjs", args: [] }], {
    cwd, outputDir: join(cwd, "results"), env: { ...process.env, REPFORGE_TRACE: "0" }, browser: true,
    diagnosticReplay: true, summaryPath: join(cwd, "summary.md"), source: { head: "fixture-clean-head", dirty: false }, log: quiet,
  });
  assert.equal(report.results[0].status, "failed");
  assert.equal(report.results[0].diagnostic, undefined, "a deterministic mismatch is not replayed");
  assert.equal(report.results[0].deterministicFailure, "catalog frames differ");
  assert.notEqual(report.results[0].suspectedFlake, true);
  assert.ok(report.results[1].diagnostic, "an unmarked failure keeps its diagnostic replay");
  assert.equal(report.results[1].suspectedFlake, true);
  assert.match(readFileSync(join(cwd, "summary.md"), "utf8"), /deterministic/);
  assert.equal(markDeterministicFailure("x", { dir: null }), null, "nothing is written without an artifact directory");
});

test("only pure frame, semantic and role findings count as deterministic", () => {
  const frame = { key: "a", status: "failed", pixelComparison: false, semanticComparison: true, problems: ["changed-cell ratio 5% exceeds 4.5%"], frameProblems: 1 };
  const passed = { key: "b", status: "passed", pixelComparison: true, semanticComparison: true, problems: [], frameProblems: 0 };
  assert.match(deterministicCriticalFailure([frame, passed]), /1 critical frame/);
  assert.equal(deterministicCriticalFailure([passed]), null);
  assert.equal(deterministicCriticalFailure([{ ...frame, problems: [...frame.problems, "TimeoutError: waiting for #x"] }]), null, "a scenario error keeps the replay");
  assert.equal(deterministicCriticalFailure([{ ...frame, problems: [...frame.problems, "x: has no inventory role"] }]), null, "a live role finding in the PR matrix keeps the replay");
  assert.match(deterministicAuditFailure(["workout/focus [en/light]: .x contrast 3.1 below 4.5"]), /role/);
  assert.equal(deterministicAuditFailure(["workout/focus: scenario failed: Timeout 5000ms exceeded"]), null);
  assert.equal(deterministicAuditFailure([]), null);
});

test("verify marks a catalog mismatch deterministic", (t) => {
  const real = loadManifest();
  const dir = scratch(t);
  const stagingRoot = join(dir, "staging");
  const committedRoot = join(process.cwd(), real.artifactRoot);
  for (const capture of expandCaptures(real)) {
    const target = capturePath(real, capture, stagingRoot);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(capturePath(real, capture, committedRoot), target);
  }
  const semantic = JSON.parse(readFileSync(join(process.cwd(), "docs/ui-screens/entry-semantics.json"), "utf8"));
  const artifactDir = join(dir, "artifacts");
  assert.equal(verifyCatalog({ stagingRoot, semanticArtifact: semantic, artifactDir, manifest: real }), true);
  assert.equal(existsSync(join(artifactDir, "deterministic-failure.json")), false);
  const [victim] = expandCaptures(real).filter((capture) => capture.flow === "workout");
  const [impostor] = expandCaptures(real).filter((capture) => capture.flow === "progress" && capture.viewport === victim.viewport
    && capture.theme === victim.theme && capture.locale === victim.locale && capture.text === victim.text);
  rmSync(capturePath(real, victim, stagingRoot));
  cpSync(capturePath(real, impostor, committedRoot), capturePath(real, victim, stagingRoot));
  assert.equal(verifyCatalog({ stagingRoot, semanticArtifact: semantic, artifactDir, manifest: real }), false);
  assert.match(JSON.parse(readFileSync(join(artifactDir, "deterministic-failure.json"), "utf8")).reason, /1 catalog frame/);
});

test("a PR lane red only on deterministic critical frames is visual-only", (t) => {
  const root = scratch(t);
  const write = (job, rows) => {
    mkdirSync(join(root, `shard-${job}-1`, "workout"), { recursive: true });
    writeFileSync(join(root, `shard-${job}-1`, "workout", "results.json"), JSON.stringify({ lane: "workout", results: rows }));
  };
  const ok = (id) => ({ id, command: ["node", id], status: "passed" });
  write(0, [ok("test/native-feel.mjs")]);
  write(1, [{ id: "test-ui-system-mjs", command: ["node", "test/ui-system.mjs"], status: "failed", deterministicFailure: "2 critical frame(s) differ" }]);
  const needs = { plan: { result: "success", outputs: { run: "true" } }, fast: { result: "success" }, service: { result: "success" }, browser: { result: "failure" } };
  assert.equal(classifyVisualOnly(needs, root), true);
  assert.equal(classifyVisualOnly({ ...needs, fast: { result: "failure" } }, root), false, "a red fast lane is not a visual change");
  assert.equal(classifyVisualOnly({ ...needs, browser: { result: "success" } }, root), false, "a green PR lane needs no capture run");
  write(2, [{ id: "test-persistence-mjs", command: ["node", "test/persistence.mjs"], status: "failed" }]);
  assert.equal(classifyVisualOnly(needs, root), false, "any behavioural failure keeps the normal path");
  rmSync(join(root, "shard-2-1"), { recursive: true });
  write(1, [{ id: "test-ui-system-mjs", command: ["node", "test/ui-system.mjs"], status: "failed" }]);
  assert.equal(classifyVisualOnly(needs, root), false, "an unmarked ui-system failure is not visual-only");
});

test("a visual-only PR lane runs the targeted verify stripes so one fetch takes every affected frame", () => {
  const real = loadManifest();
  const screens = real.screens.filter((screen) => screen.flow === "workout").map((screen) => `${screen.flow}/${screen.id}`);
  const selection = { mode: "selected", ids: [], screens };
  const outputs = planOutputs({ run: true, reason: "x", full: selection });
  const verify = captureStripes(selection);
  assert.deepEqual(verify.flatMap(({ suite }) => {
    assert.ok(!suite.args.includes("--without-role-frames") && suite.env.REPFORGE_CATALOG_SCREENS === screens.join(","));
    return selectCaptures({ screens, shard: parseShard(suite.args[2]) }).map(captureKey);
  }).sort(), selectCaptures({ screens }).map(captureKey).sort(), "no role audit runs there, so the stripes take its frames too");
  assert.deepEqual(JSON.parse(outputs.capture_shards), shardMatrix(Math.ceil(verify.length / RUNNER_SLOTS)), "each capture runner fills its slots");
  const planned = JSON.parse(outputs.capture_shards).map((shard) => shardPlan(parseShard(shard), FULL_SUITES, selection, { capture: true }).entries);
  assert.deepEqual(planned.flat().map(({ suite }) => suiteId(suite)).sort(), verify.map(({ suite }) => suiteId(suite)).sort(), "the capture runners verify every stripe once");
  const complete = planOutputs({ run: true, reason: "x", full: { mode: "all", ids: null, screens: null } });
  assert.deepEqual(JSON.parse(complete.capture_shards), shardMatrix(Math.ceil(VISUAL_SHARDS / RUNNER_SLOTS)));
  assert.ok(captureStripes(null).every(({ suite }) => !suite.args.includes("--without-role-frames") && !suite.env.REPFORGE_CATALOG_SCREENS), "a complete capture run takes the whole catalog");
  assert.deepEqual(captureStripes({ mode: "selected", ids: [], screens: ["no/such-state"] }), [], "a stripe without frames is never planned");
  const none = planOutputs({ run: true, reason: "x", full: { mode: "none", ids: [], screens: [] } });
  assert.deepEqual(JSON.parse(none.capture_shards), []);
  const fullShards = JSON.stringify(shardMatrix(1));
  const sel = JSON.stringify({ mode: "selected", ids: [suiteId(FULL_SUITES["full-browser"].find((suite) => suite.file === "test/history.mjs"))], screens: [] });
  const red = { plan: { result: "success", outputs: { full_run: "true", full_fast: "false", full_browser: "true", full_shards: fullShards, full_selection: sel } },
    ci: { result: "failure", outputs: { visual_only: "true" } }, "full-fast": { result: "skipped" }, "full-browser": { result: "skipped" }, "full-capture": { result: "success" } };
  assert.throws(() => gateFullResults(red, { event: "pull_request", log() {} }), /fetch-ci-captures/, "the gate stays red and says how to take the frames");
});

test("the workflow runs the capture stripes only for a visual-only red PR lane", () => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
  const jobsSection = workflow.split(/^jobs:\s*$/m)[1] || "";
  const job = (name) => jobsSection.slice(jobsSection.indexOf(`\n  ${name}:\n`) + 1).split(/\n  (?=[a-z][a-z0-9-]*:\n)/)[0];
  const capture = job("full-capture");
  assert.match(capture, /needs: \[plan, ci\]/);
  assert.ok(capture.includes("if: ${{ !cancelled() && github.event_name == 'pull_request' && needs.ci.outputs.visual_only == 'true' && needs.plan.outputs.capture_shards != '[]' }}"));
  assert.match(capture, /shard: \$\{\{ fromJSON\(needs\.plan\.outputs\.capture_shards\) \}\}/);
  assert.match(capture, /node tools\/run-tests\.mjs full-verify "\$\{\{ matrix\.shard \}\}" --keep-going/);
  assert.match(capture, /REPFORGE_CI_CAPTURES_DIR: \$\{\{ github\.workspace \}\}\/\.ci-captures/);
  const ci = job("ci");
  assert.match(ci, /visual_only: \$\{\{ steps\.visual\.outputs\.visual_only \}\}/);
  assert.ok(ci.indexOf("node tools/ci-plan.mjs visual-only") < ci.indexOf("node tools/ci-plan.mjs gate\n"), "the classification runs before the gate can stop the job");
});

test("every plan or job output the workflow reads is declared and published", () => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
  const jobsSection = workflow.split(/^jobs:\s*$/m)[1] || "";
  const job = (name) => jobsSection.slice(jobsSection.indexOf(`\n  ${name}:\n`) + 1).split(/\n  (?=[a-z][a-z0-9-]*:\n)/)[0];
  const declared = (name) => new Set([...(job(name).match(/^    outputs:\n((?:      .+\n)+)/m)?.[1] || "").matchAll(/^      ([a-z_]+):/gm)].map(([, key]) => key));
  for (const [, name, key] of workflow.matchAll(/needs\.([a-z][a-z0-9-]*)\.outputs\.([a-z_]+)/g)) {
    assert.ok(declared(name).has(key), `${name} declares the ${key} output the workflow reads`);
  }
  const published = Object.keys(planOutputs({ run: true, reason: "x", full: { mode: "all", ids: null, screens: null } }));
  assert.deepEqual([...declared("plan")].filter((key) => key !== "reason" && key !== "run" && key !== "shards").sort(),
    published.filter((key) => !["reason", "run", "shards"].includes(key)).sort(), "the plan job maps every output tools/ci-plan.mjs publishes");
});

test("the role audit compares the catalog frames it renders, with the tries and the evidence of a verify stripe", async (t) => {
  const real = loadManifest(), dir = scratch(t);
  const env = { REPFORGE_ARTIFACT_DIR: join(dir, "evidence"), REPFORGE_CI_CAPTURES_DIR: join(dir, "published") };
  const before = Object.keys(env).map((name) => [name, process.env[name]]);
  Object.assign(process.env, env);
  t.after(() => before.forEach(([name, value]) => { if (value === undefined) delete process.env[name]; else process.env[name] = value; }));
  const captures = roleAuditCaptures(real), shared = roleAuditFrames(real);
  const [same, other] = captures.filter((capture) => shared.has(captureKey(capture)));
  let retakes = 0;
  const audit = roleFrames(real, { shard: { index: 2, count: 21 },
    observe: async (page, _capture, { out }) => { if (!page) throw new Error("viewport moved"); cpSync(page, out); },
    retake: async (_browser, capture, { out }) => { if (++retakes === 1) return "viewport moved"; cpSync(capturePath(real, capture), out); return null; } });
  assert.deepEqual(await audit.check(null, null, captures.find(({ flow }) => flow.startsWith("onboarding"))), [], "verify keeps the onboarding frames");
  assert.deepEqual(await audit.check(null, capturePath(real, same), same), []);
  assert.deepEqual(await audit.check(null, null, same), [], "a frame that lost a race is taken again");
  assert.equal(retakes, 2);
  const [changed] = await audit.check(null, capturePath(real, same), other);
  assert.ok(changed.startsWith(`${captureKey(other)}: catalog frame differs: `), changed);
  assert.ok(deterministicAuditFailure([changed]), "a replay would only repeat a changed frame");
  audit.finish();
  const published = JSON.parse(readFileSync(join(env.REPFORGE_CI_CAPTURES_DIR, "changes-verify-roles-2-21.json"), "utf8"));
  assert.deepEqual(published.frames.map(({ path }) => path), [relative(process.cwd(), capturePath(real, other)).replaceAll("\\", "/")]);
  for (const label of ["baseline", "current"]) assert.ok(existsSync(capturePath(real, other, join(env.REPFORGE_ARTIFACT_DIR, "visual-failures", label))), `the ${label} frame is kept as evidence`);

  const broken = roleFrames(real, { observe: async () => { throw new Error("no route"); }, retake: async () => "no route" });
  const [problem] = await broken.check(null, null, same);
  broken.finish();
  assert.match(problem, /scenario failed: no route/);
  assert.equal(deterministicAuditFailure([problem]), null, "a broken scenario keeps its diagnostic replay");
});

test("frames rendered by both the critical matrix and a verify stripe resolve to the verify render", (t) => {
  const real = loadManifest();
  const dir = scratch(t);
  const [capture] = expandCaptures(real).filter((value) => value.flow === "workout");
  const path = relative(process.cwd(), capturePath(real, capture)).replaceAll("\\", "/");
  const publish = (artifact, producer, bytes) => {
    const file = join(dir, `${producer}.png`);
    writeFileSync(file, bytes);
    recordCiCaptures({ dir: join(dir, "download", artifact), producer, source: "a".repeat(40), frames: [{ path, file, state: "workout/focus", reasons: [] }] });
  };
  publish("ci-captures-browser-4-1", "critical-ui", "critical-render");
  publish("ci-captures-full-capture-0-1", "verify-1-2", "verify-render");
  const placed = placeCiCaptures({ downloadRoot: join(dir, "download"), targetRoot: join(dir, "repo"), manifest: real, expectedSource: "a".repeat(40) });
  assert.deepEqual(placed.written, [path]);
  assert.equal(readFileSync(join(dir, "repo", path), "utf8"), "verify-render");
  publish("ci-captures-full-capture-1-1", "verify-2-2", "other-render");
  assert.throws(() => placeCiCaptures({ downloadRoot: join(dir, "download"), targetRoot: join(dir, "repo"), manifest: real, expectedSource: "a".repeat(40) }), /different bytes/);
});

// ------------------------------------------------------------- local selection

test("pure service-worker cache revision selects only cache relationship contracts", (t) => {
  const fixture = serviceWorkerFixture(t);
  const context = { cwd: fixture.cwd, base: fixture.base };
  const cache = fixture.source.match(/^const CACHE = "repforge-v(\d+)";$/m);
  assert.ok(cache, "baseline worker has one canonical cache declaration");
  const bumped = fixture.source.replace(cache[0], cache[0].replace(cache[1], String(Number(cache[1]) + 1)));
  fixture.write(bumped);

  const packet = selectPacket(["sw.js"], context);
  const owners = ["test/exercise-library.mjs", "test/sw-upgrade.mjs", "test/vendor-runtimes.mjs"];
  assert.deepEqual(suiteFiles(packet), owners);
  assert.deepEqual(lanes(packet), ["fast", "state"]);
  assert.deepEqual(suiteFiles(selectEdit(["sw.js"], context)), owners);
  assert.match(packet.reasons.join(" "), /cache revision/i);
  assert.equal(selectVisuals(["sw.js"], manifest, context).mode, "none");

  const uiPacket = selectPacket(["styles.css"], context);
  const combined = selectPacket(["styles.css", "sw.js"], context);
  assert.deepEqual(commandKeys(combined), [...new Set([...commandKeys(uiPacket), ...commandKeys(packet)])].sort());
  const uiEdit = selectEdit(["styles.css"], context);
  const combinedEdit = selectEdit(["styles.css", "sw.js"], context);
  const revisionEdit = selectEdit(["sw.js"], context);
  assert.deepEqual(commandKeys(combinedEdit), [...new Set([...commandKeys(uiEdit), ...commandKeys(revisionEdit)])].sort());
  assert.ok(combined.entries.length < allCommands);
});

test("substantive or unprovable service-worker changes retain the full SW owner set", (t) => {
  const fixture = serviceWorkerFixture(t);
  const context = { cwd: fixture.cwd, base: fixture.base };
  const cache = fixture.source.match(/^const CACHE = "repforge-v(\d+)";$/m);
  assert.ok(cache, "baseline worker has one canonical cache declaration");
  const appQuery = fixture.source.match(/"\.\/app\.js\?v=(\d+)"/);
  assert.ok(appQuery, "baseline worker has a protected app.js query revision");
  const substantive = [
    ["release asset expansion", replaceOnce(fixture.source, '"./program-editor.js"', '"./program-editor.js", "./new-shell.js"')],
    ["ASSETS", replaceOnce(fixture.source, '"./styles.css"', '"./styles.css", "./new.css"')],
    ["install behavior", replaceOnce(fixture.source, "if (!self.registration?.active) return self.skipWaiting();", "return self.skipWaiting();")],
    ["activate behavior", replaceOnce(fixture.source, ".then(() => self.clients.claim())", ".then(() => self.skipWaiting())")],
    ["fetch behavior", replaceOnce(fixture.source, 'if (event.request.method !== "GET") return;', 'if (event.request.method !== "GET") { event.respondWith(fetch(event.request)); return; }')],
    ["protected runtime query", replaceOnce(fixture.source, appQuery[0], appQuery[0].replace(appQuery[1], String(Number(appQuery[1]) + 1)))],
    ["malformed cache declaration", replaceOnce(fixture.source, cache[0], cache[0].replace(cache[1], "X"))],
    ["cache downgrade", replaceOnce(fixture.source, cache[0], cache[0].replace(cache[1], "120"))],
  ];
  const expectedLanes = ["fast", "state", "workout"];
  for (const [name, next] of substantive) {
    fixture.write(next);
    const plan = selectPacket(["sw.js"], context);
    assert.deepEqual(lanes(plan), expectedLanes, name);
    assert.ok(suiteFiles(plan).includes("test/exercise-library.mjs"), name);
    assert.ok(suiteFiles(plan).includes("test/vendor-runtimes.mjs"), name);
    assert.equal(selectVisuals(["sw.js"], manifest, context).mode, "full", name);
  }
});

test("affected selection is narrow when proven and fail-safe when it is not", () => {
  assert.equal(selectAffected(["docs/ci.md"]).mode, "none");
  assert.equal(selectAffected(["docs/backlog.md"]).mode, "none");
  // A layer 3 module that left app.js keeps the narrowing its @ci-domain region had (Plan 088 section 4).
  const share = selectAffected(["share-cards.js"]);
  assert.equal(share.mode, "selected");
  assert.deepEqual([...new Set(share.entries.map(({ lane }) => lane))].sort(), ["fast", "workout"]);
  assert.equal(selectFullLane(["share-cards.js"], { patches: {} }).mode, "selected", "share-cards.js maps to session and today");
  // The Why sheet left a global region, so it keeps the app shell's lanes rather than the whole matrix.
  const why = selectAffected(["why-sheet.js"]);
  assert.equal(why.mode, "selected");
  assert.deepEqual([...new Set(why.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "privacy", "state", "workout"]);
  // The calibration profile and the max set left global regions of app.js.
  const profileUi = selectAffected(["profile-ui.js"]);
  assert.equal(profileUi.mode, "selected");
  assert.deepEqual([...new Set(profileUi.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "privacy", "state", "workout"]);
  const maxSetUi = selectAffected(["max-set-ui.js"]);
  assert.equal(maxSetUi.mode, "selected");
  assert.deepEqual([...new Set(maxSetUi.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "workout"]);
  const todayUi = selectAffected(["today-ui.js"]);
  assert.equal(todayUi.mode, "selected");
  assert.deepEqual([...new Set(todayUi.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "workout"]);
  assert.equal(selectFullLane(["today-ui.js"], { patches: {} }).mode, "selected", "today-ui.js maps to today, workout, session and history");
  const warmupUi = selectAffected(["warmup-ui.js"]);
  assert.equal(warmupUi.mode, "selected");
  assert.deepEqual([...new Set(warmupUi.entries.map(({ lane }) => lane))].sort(), ["fast", "state", "workout"]);
  const sessionSummaryUi = selectAffected(["session-summary-ui.js"]);
  assert.equal(sessionSummaryUi.mode, "selected");
  assert.deepEqual([...new Set(sessionSummaryUi.entries.map(({ lane }) => lane))].sort(), ["fast", "workout"]);
  assert.equal(selectFullLane(["session-summary-ui.js"], { patches: {} }).mode, "selected", "session-summary-ui.js maps to session, today and history");
  const restDialUi = selectAffected(["rest-dial-ui.js"]);
  assert.equal(restDialUi.mode, "selected");
  assert.deepEqual([...new Set(restDialUi.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "state", "workout"]);
  // The landing left an entry,install region; it emits landing telemetry, so the privacy lane comes too.
  const landing = selectAffected(["landing-ui.js"]);
  assert.equal(landing.mode, "selected");
  assert.deepEqual([...new Set(landing.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "privacy", "state"]);
  assert.equal(selectFullLane(["landing-ui.js"], { patches: {} }).mode, "selected", "landing-ui.js maps to entry and install");
  const library = selectAffected(["exercise-library-ui.js"]);
  assert.equal(library.mode, "selected");
  assert.deepEqual([...new Set(library.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "state", "workout"]);
  assert.equal(selectFullLane(["exercise-library-ui.js"], { patches: {} }).mode, "selected", "exercise-library-ui.js maps to library, program, entry and workout");
  const progress = selectAffected(["progress-ui.js"]);
  assert.equal(progress.mode, "selected");
  assert.deepEqual([...new Set(progress.entries.map(({ lane }) => lane))].sort(), ["fast", "workout"]);
  const deviceGuides = selectAffected(["device-guides-ui.js"]);
  assert.equal(deviceGuides.mode, "selected");
  assert.deepEqual([...new Set(deviceGuides.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "privacy", "state", "workout"]);
  assert.equal(selectFullLane(["device-guides-ui.js"], { patches: {} }).mode, "selected", "device-guides-ui.js maps to install, settings, entry and workout");
  const settingsUi = selectAffected(["settings-ui.js"]);
  assert.equal(settingsUi.mode, "selected");
  assert.deepEqual([...new Set(settingsUi.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "privacy", "state", "workout"]);
  assert.equal(selectFullLane(["settings-ui.js"], { patches: {} }).mode, "selected", "settings-ui.js maps to settings, today, workout and history");
  const devicePrefsUi = selectAffected(["device-prefs-ui.js"]);
  assert.equal(devicePrefsUi.mode, "selected");
  assert.deepEqual([...new Set(devicePrefsUi.entries.map(({ lane }) => lane))].sort(), ["entry", "fast", "privacy", "state", "workout"]);
  assert.equal(selectFullLane(["device-prefs-ui.js"], { patches: {} }).mode, "all", "device-prefs-ui.js owns global theme and device prefs, so it widens the full lane");
  const direct = selectAffected(["test/focus-pending-field.mjs"]);
  assert.equal(direct.mode, "selected");
  assert.ok(direct.entries.some(({ suite }) => suite.file === "test/focus-pending-field.mjs"));
  const runner = selectAffected(["tools/run-tests.mjs"]);
  assert.ok(runner.entries.some(({ suite }) => suite.file === "test/ci.mjs"));
  assert.ok(runner.entries.length < allCommands);
  const workflow = selectAffected([".github/workflows/ci.yml", "tools/ci-plan.mjs"]);
  assert.deepEqual(suiteFiles(workflow), ["test/ci.mjs"]);
  const telemetry = selectAffected(["telemetry.js"]);
  assert.deepEqual(lanes(telemetry), ["fast", "privacy"]);
  const telemetryFixture = selectAffected(["test/fixtures/telemetry.mjs"]);
  assert.equal(telemetryFixture.mode, "selected");
  assert.deepEqual(suiteFiles(telemetryFixture), ["test/telemetry-leakage.mjs", "test/telemetry-unit.mjs"]);
  const generativeProperty = selectAffected(["test/generative/properties/malformed-inputs.mjs"]);
  assert.equal(generativeProperty.mode, "selected");
  assert.deepEqual(suiteFiles(generativeProperty), ["test/generative/run.mjs", "test/generative/self-test.mjs"]);
  const captureScenario = selectAffected(["tools/ui-screens/screens-app.mjs"]);
  assert.equal(captureScenario.mode, "selected");
  assert.ok(suiteFiles(captureScenario).includes("test/ui-system.mjs"), "capture scenarios select the fresh representative checker");
  assert.ok(suiteFiles(captureScenario).every(file => existsSync(join(process.cwd(), file))));
  const captureTool = selectAffected(["tools/compare-ui-screens.mjs"]);
  assert.ok(suiteFiles(captureTool).includes("test/ui-screens.mjs"));
  assert.ok(suiteFiles(captureTool).includes("test/ui-system.mjs"), "the representative checker depends on the comparison it runs");
  const manifestInput = selectAffected(["docs/ui-screens/manifest.json"]);
  assert.equal(manifestInput.mode, "selected");
  assert.deepEqual(suiteFiles(manifestInput), ["test/ui-screens.mjs", "test/ui-system.mjs", "tools/check-ui-screens.mjs"]);
  const baselineInput = selectAffected(["docs/ui-screens/screens/app/today__phone-390-light-en.png"]);
  assert.equal(baselineInput.mode, "selected");
  assert.deepEqual(suiteFiles(baselineInput), ["test/ui-screens.mjs", "test/ui-system.mjs", "tools/check-ui-screens.mjs"]);
  const semanticInput = selectAffected(["docs/ui-screens/entry-semantics.json"]);
  assert.equal(semanticInput.mode, "selected");
  assert.deepEqual(suiteFiles(semanticInput), ["test/ui-screens.mjs", "test/ui-system.mjs"]);
  const roleInventory = selectAffected(["tools/ui-role-inventory.json"]);
  assert.equal(roleInventory.mode, "selected");
  assert.deepEqual(suiteFiles(roleInventory), ["test/ui-system-checker.mjs", "test/ui-system.mjs"]);
  const fullOnly = selectAffected(["test/simulation.mjs"]);
  assert.deepEqual(suiteFiles(fullOnly), ["test/simulation.mjs"], "a directly changed full-lane suite selects itself");
  assert.equal(fullOnly.mode, "selected");
  const fullTool = selectAffected(["tools/check-direction-d.mjs"]);
  assert.deepEqual(suiteFiles(fullTool), ["test/direction-d-gate.mjs", "test/rules-only-gate.mjs"],
    "a tool only full-lane suites import selects them instead of widening to everything");
  const app = selectAffected(["app.js"]);
  assert.equal(app.entries.length, allCommands - SUITES.service.length, "application changes select every retained application proof");
  const service = selectAffected(["services/install-transfer/src/index.js"]);
  assert.deepEqual(lanes(service), ["service"]);
  for (const file of ["services/trainer-relay/src/index.js", "trainer-relay.js", "trainer-relay-contract.js", "trainer-documents.js"]) {
    assert.deepEqual(lanes(selectAffected([file])), ["service"], `${file} selects the relay service gate`);
  }
  for (const file of ["studio/studio-model.js", "studio/index.html", "studio/test/model.test.mjs", "scripts/build-studio-dist.mjs"]) {
    const studio = selectAffected([file]);
    assert.equal(studio.mode, "selected", `${file} does not widen to everything`);
    for (const owner of ["test/install-transfer-service.mjs", "test/studio-shell-browser.mjs", "test/pages-deploy-boundary.mjs"]) {
      assert.ok(suiteFiles(studio).includes(owner), `${file} selects ${owner}`);
    }
  }
  assert.equal(selectAffected(["mystery.bin"]).mode, "all");
});

test("git selection includes working-tree and untracked changes, and visual diff includes rename sides", (t) => {
  const cwd = scratch(t);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "--quiet"); git("config", "user.name", "CI fixture"); git("config", "user.email", "ci-fixture@example.invalid");
  writeFileSync(join(cwd, "note with spaces.md"), "content\n"); git("add", "."); git("commit", "-qm", "before");
  const base = git("rev-parse", "HEAD").trim();
  git("mv", "note with spaces.md", "runtime.js"); git("commit", "-qm", "rename");
  writeFileSync(join(cwd, "runtime.js"), "changed\n");
  writeFileSync(join(cwd, "untracked.mjs"), "export {};\n");
  assert.deepEqual(changedFiles(base, { cwd }).sort(), ["note with spaces.md", "runtime.js"]);
  assert.deepEqual(changedFilesForTests({ cwd, base }).files.sort(), ["note with spaces.md", "runtime.js", "untracked.mjs"]);
  assert.equal(changedFiles("0".repeat(40), { cwd }), null);
  assert.equal(changedFilesForTests({ cwd, base: "does-not-exist" }).files, null);
});

test("edit selects a directly changed suite without scheduling its whole lane", () => {
  const plan = selectEdit(["test/shared-setup-unit.mjs"]);
  assert.deepEqual(plan.entries.map(({ suite }) => suite.file), ["test/shared-setup-unit.mjs"]);
});

test("edit and packet resolve their distinct Git boundaries", (t) => {
  const cwd = scratch(t);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q"); git("config", "user.email", "test@example.com"); git("config", "user.name", "Test");
  writeFileSync(join(cwd, "initial.js"), "initial\n"); git("add", "."); git("commit", "-qm", "initial");
  const base = git("rev-parse", "HEAD");
  writeFileSync(join(cwd, "committed.js"), "committed\n"); git("add", "."); git("commit", "-qm", "second");
  assert.deepEqual(changedFilesForEdit({ cwd }).files, ["committed.js"]);
  writeFileSync(join(cwd, "dirty.js"), "dirty\n");
  assert.deepEqual(changedFilesForEdit({ cwd }).files, ["dirty.js"]);
  assert.deepEqual(changedFilesForPacket({ cwd, base }).files, ["committed.js", "dirty.js"]);
  assert.throws(() => changedFilesForPacket({ cwd }), /requires --base/);
  assert.throws(() => changedFilesForPacket({ cwd, base: "missing" }), /common ancestor/);
});

// --------------------------------------------------------------------- runner

test("runner records full output while returning only a bounded diagnostic tail", async (t) => {
  const cwd = scratch(t);
  writeFileSync(join(cwd, "fixture.mjs"), 'console.log("stdout marker"); console.error("stderr marker"); process.exitCode = 7;\n');
  const outputDir = join(cwd, "result");
  const result = await execute({ file: "fixture.mjs", args: [] }, { cwd, outputDir });
  assert.equal(result.status, "failed"); assert.equal(result.exitCode, 7);
  assert.ok(result.durationMs >= 0); assert.match(result.tail, /stderr marker/);
  const log = readFileSync(join(outputDir, "output.log"), "utf8");
  assert.match(log, /stdout marker/); assert.match(log, /stderr marker/);
});

test("runner retains output beyond the terminal excerpt bound", async (t) => {
  const cwd = scratch(t);
  const outputSize = 20 * 1024 * 1024 + 257;
  writeFileSync(join(cwd, "fixture.mjs"), `process.stdout.write("x".repeat(${outputSize}));\n`);
  const outputDir = join(cwd, "result");
  const result = await execute({ file: "fixture.mjs", args: [] }, { cwd, outputDir });
  const log = readFileSync(join(outputDir, "output.log"));
  assert.equal(result.status, "passed");
  assert.equal(log.length, outputSize);
  assert.ok(result.tail.length <= 12 * 1024);
});

test("existing runner evidence exits without leaking preview files or the outer lock", async (t) => {
  const temp = scratch(t), cwd = join(temp, "repo");
  mkdirSync(cwd);
  for (const file of ["tools/run-tests.mjs", "tools/local-preview.mjs", "tools/test-selection.mjs",
    "tools/ci-captures.mjs", "tools/visual-domains.mjs", "tools/revision-diff.mjs", "tools/release-inventory.mjs",
    "tools/ui-screens/manifest.mjs", "test/suites.mjs", "scripts/generate-posthog-config.mjs"]) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    cpSync(file, join(cwd, file));
  }
  const originalIndex = '  <script src="posthog-init.js"></script>\n';
  writeFileSync(join(cwd, "index.html"), originalIndex);
  writeFileSync(join(cwd, ".gitignore"), ".ci-results/\nposthog-config.js\n");
  writeFileSync(join(cwd, "test/workout-draft-parity.mjs"), 'console.log("fixture suite ran");\n');
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" });
  git("init", "--quiet");
  git("config", "user.name", "Runner fixture");
  git("config", "user.email", "runner@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", "/dev/null");
  git("add", "."); git("commit", "-qm", "runner fixture");
  const evidence = join(temp, "existing.json"), lock = join(temp, "browser.lock");
  const originalEvidence = '{"preserve":"existing evidence"}\n';
  writeFileSync(evidence, originalEvidence);
  const launcher = join(temp, "locked-runner.mjs");
  writeFileSync(launcher, `import { spawnSync } from "node:child_process";
const result = spawnSync("flock", [process.argv[2], process.execPath, "tools/run-tests.mjs", ...process.argv.slice(3)], { stdio: "inherit" });
process.exitCode = result.status ?? 1;
`);
  const result = await execute({ file: launcher, args: [lock, "workout", "--suite-id", "test-workout-draft-parity-mjs", "--evidence", evidence] }, {
    cwd, outputDir: join(temp, "output"), timeoutMs: 5000, env: { ...process.env, REPFORGE_URL: "" },
  });
  assert.match(result.tail, /EEXIST/);
  assert.equal(existsSync(join(cwd, ".ci-results/workout/test-workout-draft-parity-mjs/initial/output.log")), false);
  assert.equal(readFileSync(evidence, "utf8"), originalEvidence);
  assert.equal(readFileSync(join(cwd, "index.html"), "utf8"), originalIndex);
  assert.equal(existsSync(join(cwd, "posthog-config.js")), false);
  execFileSync("flock", ["-n", lock, "true"]);
  assert.equal(result.timedOut, false, "EEXIST must exit without intervention and release its preview child and outer lock");
  assert.equal(result.exitCode, 1);

  const freshEvidence = join(temp, "fresh.json");
  const fresh = await execute({ file: launcher, args: [lock, "workout", "--suite-id", "test-workout-draft-parity-mjs", "--evidence", freshEvidence] }, {
    cwd, outputDir: join(temp, "fresh-output"), timeoutMs: 5000, env: { ...process.env, REPFORGE_URL: "" },
  });
  assert.equal(fresh.status, "passed", fresh.tail);
  const report = JSON.parse(readFileSync(freshEvidence, "utf8"));
  assert.match(report.execution.initial.tail, /fixture suite ran/);
  assert.equal(report.outcome, "command-passed");
  assert.deepEqual(report.sourceAfter, report.sourceBefore);
  assert.equal(readFileSync(join(cwd, "index.html"), "utf8"), originalIndex);
  assert.equal(existsSync(join(cwd, "posthog-config.js")), false);
  execFileSync("flock", ["-n", lock, "true"]);
});

test("temporary preview disables analytics and restores generated files on interruption", async (t) => {
  const cwd = scratch(t);
  const indexPath = join(cwd, "index.html");
  const configPath = join(cwd, "posthog-config.js");
  const originalIndex = Buffer.from("original index bytes\n");
  writeFileSync(indexPath, originalIndex);
  const signalSource = new EventEmitter();
  const killSignals = [];
  let calls = 0;
  let generatedEnv;
  const child = { pid: 1234, once() { return this; }, kill(signal) { killSignals.push(signal); } };
  const fakeExecFileSync = (_file, _args, options) => {
    generatedEnv = options.env;
    writeFileSync(indexPath, "generated index bytes\n");
    writeFileSync(configPath, "generated config bytes\n");
  };
  const fakeFetch = async () => {
    calls += 1;
    if (calls === 1) throw new Error("preview is not running");
    signalSource.emit("SIGINT");
    return { ok: true };
  };
  await assert.rejects(
    () => maybeStartLocalPreview([{ lane: "entry" }], {
      cwd,
      env: { ...process.env, REPFORGE_URL: "", CF_PAGES_BRANCH: "main", POSTHOG_ENABLE_PREVIEWS: "true", POSTHOG_PROJECT_TOKEN: "phc_secret" },
      signalSource,
      fetchImpl: fakeFetch,
      execFileSyncImpl: fakeExecFileSync,
      spawnImpl: () => child,
      killGroup: (_pid, signal) => killSignals.push(signal),
    }),
    /interrupted/
  );
  assert.equal(generatedEnv.CF_PAGES_BRANCH, "");
  assert.equal(generatedEnv.POSTHOG_ENABLE_PREVIEWS, "false");
  assert.equal(generatedEnv.POSTHOG_PROJECT_TOKEN, "");
  assert.deepEqual(killSignals, ["SIGTERM"]);
  assert.deepEqual(readFileSync(indexPath), originalIndex);
  assert.equal(existsSync(configPath), false);
});

test("temporary preview bounds every hanging readiness request and cleans up", async (t) => {
  const cwd = scratch(t);
  const indexPath = join(cwd, "index.html");
  const configPath = join(cwd, "posthog-config.js");
  const originalIndex = Buffer.from("original index bytes\n");
  writeFileSync(indexPath, originalIndex);
  const signalSource = new EventEmitter();
  const killSignals = [];
  const timeoutDelays = [];
  let fetchCalls = 0;
  let deadlineAborts = 0;
  const child = { pid: 5678, once() { return this; } };
  const fakeExecFileSync = () => {
    writeFileSync(indexPath, "generated index bytes\n");
    writeFileSync(configPath, "generated config bytes\n");
  };
  const fakeFetch = async (_url, { signal }) => {
    fetchCalls += 1;
    if (fetchCalls === 1) throw new Error("preview is not running");
    if (signal.aborted) deadlineAborts += 1;
    return new Promise((_, reject) => {
      if (signal.aborted) return;
      signal.addEventListener("abort", () => {
        deadlineAborts += 1;
        if (signal.reason?.message !== "Local preview readiness request timed out") reject(new Error("request aborted"));
      }, { once: true });
    });
  };
  const startup = maybeStartLocalPreview([{ lane: "entry" }], {
    cwd,
    env: { ...process.env, REPFORGE_URL: "" },
    signalSource,
    fetchImpl: fakeFetch,
    execFileSyncImpl: fakeExecFileSync,
    spawnImpl: () => child,
    killGroup: (_pid, signal) => killSignals.push(signal),
    setTimeoutImpl: (callback, milliseconds) => {
      timeoutDelays.push(milliseconds);
      callback();
      return Symbol("deadline");
    },
    clearTimeoutImpl: () => {},
    wait: async () => {},
  });
  const outcome = await Promise.race([
    startup.then(() => ({ kind: "resolved" }), (error) => ({ kind: "rejected", error })),
    new Promise((resolveOutcome) => setImmediate(() => resolveOutcome({ kind: "pending" }))),
  ]);
  if (outcome.kind === "pending") {
    signalSource.emit("SIGINT");
    await startup.catch(() => {});
  }
  assert.equal(outcome.kind, "rejected");
  assert.match(outcome.error.message, /Could not start the temporary local preview/);
  assert.equal(fetchCalls, 40);
  assert.equal(deadlineAborts, 39);
  assert.deepEqual(timeoutDelays, Array.from({ length: 40 }, () => 500));
  assert.deepEqual(killSignals, ["SIGTERM"]);
  assert.deepEqual(readFileSync(indexPath), originalIndex);
  assert.equal(existsSync(configPath), false);
});

test("temporary preview exports its isolated origin to browser suites", async (t) => {
  const cwd = scratch(t);
  writeFileSync(join(cwd, "index.html"), "original index bytes\n");
  const signalSource = new EventEmitter();
  const spawned = [];
  const child = { pid: 4321, once() { return this; }, kill() {} };
  const fakeExecFileSync = () => {};
  const fakeFetch = async (url) => ({
    ok: true,
    async text() {
      const marker = readFileSync(join(cwd, new URL(url).pathname), "utf8");
      return marker;
    },
  });
  const preview = await maybeStartLocalPreview([{ lane: "entry" }], {
    cwd,
    env: { ...process.env, REPFORGE_URL: "" },
    signalSource,
    fetchImpl: fakeFetch,
    execFileSyncImpl: fakeExecFileSync,
    spawnImpl: (...args) => { spawned.push(args); return child; },
    killGroup: () => {},
    allocatePort: async () => 29341,
    identityToken: "fixture-preview-token",
  });
  assert.equal(preview.env.REPFORGE_URL, "http://127.0.0.1:29341/");
  assert.deepEqual(spawned[0][1], ["-m", "http.server", "29341", "--bind", "127.0.0.1", "--directory", cwd]);
  preview.cleanup();
});

test("standalone artifact preview preserves shipped bytes without app preparation", async (t) => {
  const cwd = scratch(t);
  const index = Buffer.from('<!doctype html><title>Standalone packaged lab</title>\n');
  writeFileSync(join(cwd, "index.html"), index);
  const child = { pid: 4322, once() { return this; } };
  const preview = await maybeStartLocalPreview([{ lane: "entry" }], {
    cwd, prepareApp: false,
    env: { ...process.env, REPFORGE_URL: "" },
    signalSource: new EventEmitter(),
    execFileSyncImpl: () => { throw new Error("Artifact preview must not generate application config"); },
    fetchImpl: async url => ({ ok: true, text: async () => readFileSync(join(cwd, new URL(url).pathname), "utf8") }),
    spawnImpl: () => child, killGroup: () => {}, allocatePort: async () => 29342,
    identityToken: "fixture-artifact-token",
  });
  assert.equal(preview.env.REPFORGE_URL, "http://127.0.0.1:29342/");
  assert.deepEqual(readFileSync(join(cwd, "index.html")), index);
  assert.equal(existsSync(join(cwd, "posthog-config.js")), false);
  preview.cleanup();
  assert.deepEqual(readFileSync(join(cwd, "index.html")), index);
});

test("explicit loopback preview must prove current-worktree identity", async (t) => {
  const cwd = scratch(t);
  writeFileSync(join(cwd, "index.html"), "original index bytes\n");
  const signalSource = new EventEmitter();
  await assert.rejects(
    () => maybeStartLocalPreview([{ lane: "state" }], {
      cwd,
      env: { ...process.env, REPFORGE_URL: "http://127.0.0.1:8658/" },
      signalSource,
      fetchImpl: async () => ({ ok: false, async text() { return ""; } }),
      identityToken: "wrong-worktree-proof",
    }),
    /is not serving this worktree/
  );
});

test("runner continues after failure and cannot replay a failed suite to green", async (t) => {
  const cwd = scratch(t);
  writeFileSync(join(cwd, "flips.mjs"), 'process.exitCode = process.env.REPFORGE_TRACE === "1" ? 0 : 9;\n');
  writeFileSync(join(cwd, "later.mjs"), 'import { writeFileSync } from "node:fs"; writeFileSync("later-ran", "yes");\n');
  const report = await runLane("fixture", [{ file: "flips.mjs", args: [] }, { file: "later.mjs", args: [] }], {
    cwd, outputDir: join(cwd, "results"), env: { ...process.env, REPFORGE_TRACE: "0" }, browser: true,
    diagnosticReplay: true, summaryPath: join(cwd, "summary.md"),
    source: { head: "fixture-clean-head", dirty: false }, log: quiet,
  });
  assert.equal(report.failed, 1); assert.equal(report.notRun, 0);
  assert.equal(report.results[0].initial.exitCode, 9); assert.equal(report.results[0].diagnostic.exitCode, 0);
  assert.equal(report.results[0].status, "failed");
  assert.equal(report.results[0].suspectedFlake, true);
  const evidence = JSON.parse(readFileSync(join(cwd, "results", "flips-mjs", "evidence.json"), "utf8"));
  assert.equal(evidence.kind, "browser-contract-execution");
  assert.equal(evidence.result, "failed");
  assert.match(evidence.outputSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(evidence.command, ["node", "flips.mjs"]);
  assert.deepEqual(evidence.source, { head: "fixture-clean-head", dirty: false });
  assert.equal(evidence.rerun, "node flips.mjs");
  assert.equal(report.results[1].status, "passed"); assert.ok(existsSync(join(cwd, "later-ran")));
  assert.equal(JSON.parse(readFileSync(join(cwd, "results/results.json"), "utf8")).failed, 1);
  assert.match(readFileSync(join(cwd, "summary.md"), "utf8"), /diagnostic only/);
});

test("the workflow gives the concurrent jobs the inventory's slot count", () => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
  const jobs = workflow.split(/^jobs:\s*$/m)[1].split(/\n(?= {2}[a-z][a-z0-9-]*:\n)/);
  const slots = Object.fromEntries(jobs.map((job) => [job.match(/^\n? {2}([a-z][a-z0-9-]*):\n/)?.[1], job.match(/REPFORGE_SUITE_CONCURRENCY: "(\d+)"/)?.[1]])
    .filter(([, value]) => value));
  assert.deepEqual(slots, Object.fromEntries(["fast", "browser", "full-browser", "full-capture"].map((job) => [job, String(RUNNER_SLOTS)])));
});

test("suite slots start the longest command first, stay within their limit and give an exclusive command the machine", async () => {
  const slots = suiteSlots(2), started = [], finish = new Map();
  let running = 0, peak = 0;
  const command = async (name, options) => {
    await slots.acquire(options);
    started.push(name); running += 1; peak = Math.max(peak, running);
    if (options.exclusive) assert.equal(running, 1, "an exclusive command runs alone");
    await new Promise((done) => finish.set(name, done));
    running -= 1; slots.release();
  };
  const settled = Promise.all([command("short", { seconds: 1 }), command("alone", { exclusive: true }),
    command("long", { seconds: 90 }), command("middle", { seconds: 30 })]);
  const reaches = async (names) => {
    while (started.length < names.length) await new Promise((next) => setImmediate(next));
    assert.deepEqual(started, names);
  };
  await reaches(["long", "middle"]);
  finish.get("middle")();
  await reaches(["long", "middle", "short"]);
  finish.get("short")(); finish.get("long")();
  await reaches(["long", "middle", "short", "alone"]);
  finish.get("alone")();
  await settled;
  assert.equal(peak, 2);
  for (const limit of [0, -1, 1.5, NaN]) assert.throws(() => suiteSlots(limit), /positive integer/);
});

test("a concurrent lane runs commands side by side, reports them in inventory order and replays a failure alone", async (t) => {
  const cwd = scratch(t);
  // Each half waits for the other's file, so the lane can only pass when both run at once.
  const half = (mine, other) => `import { existsSync, watch, writeFileSync } from "node:fs";
    const seen = watch(".", () => { if (existsSync("${other}")) seen.close(); });
    writeFileSync("${mine}", ""); if (existsSync("${other}")) seen.close();\n`;
  writeFileSync(join(cwd, "flips.mjs"), 'process.exitCode = process.env.REPFORGE_TRACE === "1" ? 0 : 9;\n');
  writeFileSync(join(cwd, "left.mjs"), half("left-ran", "right-ran"));
  writeFileSync(join(cwd, "right.mjs"), half("right-ran", "left-ran"));
  const entries = [{ file: "flips.mjs", args: [], seconds: 1 }, { file: "left.mjs", args: [], seconds: 2 }, { file: "right.mjs", args: [], seconds: 3 }];
  const report = await runLane("fixture", entries, {
    cwd, outputDir: join(cwd, "results"), env: { ...process.env, REPFORGE_TRACE: "0" }, browser: true, diagnosticReplay: true,
    summaryPath: join(cwd, "summary.md"), source: { head: "fixture-clean-head", dirty: false }, slots: suiteSlots(3), log: quiet,
  });
  assert.deepEqual(report.results.map(({ id, status }) => [id, status]),
    [["flips-mjs", "failed"], ["left-mjs", "passed"], ["right-mjs", "passed"]]);
  assert.equal(report.results[0].suspectedFlake, true, "a failure keeps its replay and stays red");
  assert.equal(report.failed, 1); assert.equal(report.notRun, 0);
  const alone = Date.parse(report.results[0].diagnostic.startedAt);
  assert.ok(report.results.slice(1).every(({ initial }) => Date.parse(initial.startedAt) + initial.durationMs <= alone + 1),
    "the replay waits for the other commands");
});

test("a hung suite is bounded and remains a failure", async (t) => {
  const cwd = scratch(t);
  writeFileSync(join(cwd, "hang.mjs"), 'setInterval(() => {}, 1000);\n');
  const result = await execute({ file: "hang.mjs", args: [] }, { cwd, outputDir: join(cwd, "result"), timeoutMs: 100 });
  assert.equal(result.status, "failed"); assert.equal(result.timedOut, true);
  assert.ok(result.durationMs < 10000);
});

test("fail-fast records unexecuted commands while keep-going runs them", async (t) => {
  const cwd = scratch(t);
  writeFileSync(join(cwd, "fail.mjs"), "process.exit(2)\n");
  writeFileSync(join(cwd, "later.mjs"), 'import { writeFileSync } from "node:fs"; writeFileSync("later-ran", "yes")\n');
  const entries = [{ file: "fail.mjs", args: [] }, { file: "later.mjs", args: [] }];
  const first = await runLane("fixture", entries, { cwd, outputDir: join(cwd, "one"), failFast: true, log: quiet });
  assert.equal(first.failed, 1); assert.equal(first.notRun, 1);
  assert.equal(first.results[1].status, "not-run-after-failure");
  assert.equal(existsSync(join(cwd, "later-ran")), false);
  const second = await runLane("fixture", entries, { cwd, outputDir: join(cwd, "two"), failFast: false, log: quiet });
  assert.equal(second.failed, 1); assert.equal(second.notRun, 0);
  assert.equal(existsSync(join(cwd, "later-ran")), true);
});

test("a red main opens or updates one main-red issue, and only a green run of both browser lanes closes it", (t) => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows/main-red.yml"), "utf8");
  const ciName = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8").match(/^name: (.+)$/m)?.[1];
  assert.match(workflow, new RegExp(`on:\\n  workflow_run:\\n    workflows: \\[${ciName}\\]\\n    types: \\[completed\\]\\n    branches: \\[main\\]\\n`),
    "it follows completed CI runs on main only");
  const permissions = workflow.match(/^permissions:\n((?: {2}\S.*\n)+)/m)?.[1].trim().split("\n").map((line) => line.trim()).sort();
  assert.deepEqual(permissions, ["actions: read", "issues: write"], "issues to write the alert; actions only to read the run's jobs");
  assert.match(workflow, /if: github\.event\.workflow_run\.head_branch == 'main' && \(github\.event\.workflow_run\.conclusion == 'failure' \|\| github\.event\.workflow_run\.conclusion == 'success'\)/,
    "cancelled or skipped runs change nothing");
  const script = workflow.split("        run: |\n")[1].split("\n").map((line) => line.replace(/^ {10}/, "")).join("\n");
  assert.doesNotMatch(script, /\$\{\{/, "event values reach the shell through env, never interpolated into it");

  // Run the real script against a fake gh that records each call.
  const dir = scratch(t);
  const fake = join(dir, "gh");
  writeFileSync(fake, `#!/bin/bash
args="$*"; printf '%s\\n' "\${args//$'\\n'/ / }" >> "$GH_LOG"
case "$1 $2" in
  "issue list") [ -n "$OPEN_ISSUE" ] && echo "$OPEN_ISSUE" || true ;;
  "run view") case "$*" in *'"success"'*) echo "$PASSED_JOBS" ;; *) echo "browser (2/5), full-browser (7/12)" ;; esac ;;
esac
`, { mode: 0o755 });
  const complete = ["plan", "fast", "browser (1/5)", "service", "ci", "full-fast", "full-browser (1/14)", "ci-full"];
  const run = (conclusion, open, passed = complete) => {
    const log = join(dir, `log-${conclusion}-${open || "none"}`);
    writeFileSync(log, "");
    execFileSync("bash", ["-c", script], { env: { PATH: `${dir}:${process.env.PATH}`, GH_LOG: log, OPEN_ISSUE: open || "", PASSED_JOBS: passed.join("\n"),
      CONCLUSION: conclusion, RUN_ID: "41", RUN_URL: "https://github.com/o/r/actions/runs/41", HEAD_SHA: "abc1234" } });
    return readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  };
  const created = run("failure", "");
  assert.ok(created.some((call) => call.startsWith("issue create --title CI is failing on main --label main-red --body CI failed on main.")),
    created.join("\n"));
  const body = created.find((call) => call.startsWith("issue create"));
  for (const part of ["https://github.com/o/r/actions/runs/41", "browser (2/5), full-browser (7/12)", "abc1234"]) assert.ok(body.includes(part), `the issue names ${part}`);
  const updated = run("failure", "17");
  assert.ok(updated.some((call) => call.startsWith("issue comment 17 --body CI failed on main.")) && !updated.some((call) => call.startsWith("issue create")),
    "a second failure comments on the open issue instead of opening another");
  const closed = run("success", "17");
  assert.ok(closed.some((call) => call.startsWith("issue comment 17 --body CI is green on main again.")) && closed.includes("issue close 17"),
    "a green main comments and closes the open issue");
  for (const skipped of [["browser"], ["full-browser"], ["browser", "full-browser"]]) {
    const left = run("success", "17", complete.filter((name) => !skipped.includes(name.split(" ")[0])));
    assert.ok(!left.some((call) => /^issue (create|comment|close|reopen)/.test(call)),
      `a push that skipped its ${skipped.join(" and ")} shards on an earlier proof leaves the issue as it is`);
  }
  const quiet = run("success", "");
  assert.ok(!quiet.some((call) => /^issue (create|comment|close)/.test(call)), "a green main with nothing open writes nothing");
});

// ---------------------------------------------------- the release-inventory reader

const check = (condition, name, detail) => assert.ok(condition, detail === undefined ? name : `${name}: ${JSON.stringify(detail)}`);

test("release-inventory: ASSETS and CACHE are read from literal text, strings and owner objects alike", () => {
  const assert = check;
  const worker = [
    'const CACHE = "repforge-v12";',
    "const ASSETS = [",
    '  "./", "./app.js", "./app.js?v=7", "./styles.css?v=3", "./odd];name.png",',
    '  { url: "./vendor/x.js", owner: "RepForgeX", required: false, immutable: true },',
    "  // a comment between entries",
    "  { url: './posthog-config.js', owner: 'RepForgeTelemetry', required: false }",
    "];",
    "const AFTER = [];",
  ].join("\n");
  const parsed = parseServiceWorker(worker);
  assert(parsed.cacheName === "repforge-v12" && parsed.cacheRevision === 12, "the cache name and its numeric revision are read", parsed);
  assert(parsed.assets.length === 7, "every entry is read: plain strings and owner objects, comments skipped, a `];` inside a string kept", parsed.assets.map((a) => a.url));
  const byUrl = (url) => parsed.assets.find((a) => a.url === url);
  assert(byUrl("./app.js?v=7").revision === 7 && byUrl("./app.js?v=7").path === "/app.js" && byUrl("./app.js?v=7").search === "?v=7",
    "an asset with ?v= carries its numeric revision, resolved path and query", byUrl("./app.js?v=7"));
  assert(byUrl("./app.js").revision === null && byUrl("./app.js").search === "", "the same asset without ?v= has no revision", byUrl("./app.js"));
  assert(byUrl("./").path === "/", "the root entry resolves to /", byUrl("./"));
  assert(byUrl("./app.js").required === true && byUrl("./app.js").owner === null && byUrl("./app.js").immutable === false,
    "a plain string entry is required, unowned and mutable", byUrl("./app.js"));
  assert(byUrl("./vendor/x.js").required === false && byUrl("./vendor/x.js").owner === "RepForgeX" && byUrl("./vendor/x.js").immutable === true,
    "an owner object keeps its policy fields", byUrl("./vendor/x.js"));
  assert(byUrl("./posthog-config.js")?.owner === "RepForgeTelemetry", "single-quoted values read the same as double-quoted ones", parsed.assets);

});

test("release-inventory: a malformed CACHE or a non-literal ASSETS is named, never guessed", () => {
  const assert = check;
  const noRevision = parseCacheDeclaration('const CACHE = "repforge-vX";\n');
  assert(noRevision.cacheName === "repforge-vX" && noRevision.cacheRevision === null, "a malformed CACHE keeps its name and yields no revision", noRevision);
  assert(parseCacheDeclaration("const ASSETS = [];").cacheName === null, "a worker with no CACHE has no name", parseCacheDeclaration("const ASSETS = [];"));
  assert(parseCacheDeclaration("").cacheRevision === null, "an empty file has no revision");
  assert(parseCacheDeclaration("const CACHE = 'legacy-cache';").cacheName === "legacy-cache", "an older worker's differently quoted, differently named CACHE is read", parseCacheDeclaration("const CACHE = 'legacy-cache';"));
  const throws = (text) => { try { parseServiceWorker(text); return null; } catch (error) { return error.message; } };
  assert(/ASSETS/.test(throws('const CACHE = "repforge-v1";') || ""), "a worker with no ASSETS inventory is an error, not an empty list");
  assert(/ASSETS/.test(throws('const ASSETS = [ "./a.js" + suffix ];') || ""), "an entry that is not a literal is refused rather than guessed");
  assert(/ASSETS/.test(throws('const ASSETS = [ { url: "./a.js", required: maybe } ];') || ""), "an object field that is not a literal is refused");
  assert(/ASSETS/.test(throws('const ASSETS = [ "./a.js"') || ""), "an unterminated inventory is refused");
  assert(parseServiceWorker('const CACHE = "repforge-v1";\nconst ASSETS = [];\n').assets.length === 0, "an empty inventory is valid");

});

test("release-inventory: index.html scripts and stylesheets keep their order, revision and optional owner", () => {
  const assert = check;
  const page = [
    '<link rel="stylesheet" href="styles.css?v=5"><link href="print.css" rel="stylesheet">',
    '<link rel="icon" href="icons/icon.svg">',
    "<script>inline()</script>",
    '<script src="i18n.js?v=9"></script><script src="notify.js"></script>',
    '<script src="vendor/motion/motion.js" data-optional-runtime="RepForgeMotion"></script>',
    '<script defer data-optional-runtime="RepForgeDndRuntime" src="vendor/dnd-kit/dnd-kit.js"></script>',
    '<script src="https://cdn.example.test/lib.js?v=3"></script>',
  ].join("\n");
  const doc = parseIndexHtml(page);
  assert(doc.scripts.map((s) => s.src).join() === "i18n.js?v=9,notify.js,vendor/motion/motion.js,vendor/dnd-kit/dnd-kit.js,https://cdn.example.test/lib.js?v=3",
    "scripts come back in document order and an inline script is not one", doc.scripts.map((s) => s.src));
  assert(doc.scripts[0].revision === 9 && doc.scripts[0].path === "/i18n.js" && doc.scripts[0].search === "?v=9", "a script with ?v= carries its revision", doc.scripts[0]);
  assert(doc.scripts[1].revision === null && doc.scripts[1].optionalRuntime === null, "a script without ?v= or an owner has neither", doc.scripts[1]);
  assert(doc.scripts[2].optionalRuntime === "RepForgeMotion" && doc.scripts[3].optionalRuntime === "RepForgeDndRuntime",
    "an optional-runtime tag names its owner whatever the attribute order", doc.scripts.slice(2, 4));
  assert(doc.scripts[4].external === true && doc.scripts.slice(0, 4).every((s) => s.external === false), "a remote script is flagged external", doc.scripts[4]);
  assert(doc.stylesheets.map((s) => `${s.href}|${s.revision}`).join() === "styles.css?v=5|5,print.css|null",
    "stylesheets are read whatever the attribute order and the icon link is not one", doc.stylesheets);
  assert(parseIndexHtml("").scripts.length === 0 && parseIndexHtml("").stylesheets.length === 0, "an empty page has no scripts or stylesheets");

});

test("release-inventory: revision masks compare two workers or two diff lines without a second regex", () => {
  const assert = check;
  const masked = maskCacheRevision('x\nconst CACHE = "repforge-v41";\ny');
  assert(masked?.revision === "41" && masked.masked === 'x\nconst CACHE = "repforge-vREVISION";\ny', "the CACHE revision can be masked to compare two workers", masked);
  assert(maskCacheRevision('const CACHE = "repforge-vX";') === null && maskCacheRevision("") === null, "a malformed or missing CACHE cannot be masked");
  assert(maskCacheRevision('const CACHE = "repforge-v1";\nconst CACHE = "repforge-v2";') === null, "two CACHE declarations are ambiguous, so they cannot be masked");
  assert(maskRevisionTokens('<script src="a.js?v=12"></script> const CACHE = "repforge-v9";') === '<script src="a.js?v=REVISION"></script> const CACHE = "repforge-vREVISION";',
    "revision tokens in a line of a diff mask to one placeholder");

});

test("release-inventory: the working tree's inventory is read in full", () => {
  const assert = check;
  const ROOT = process.cwd();
  const cache = parseCacheDeclaration(readFileSync("sw.js", "utf8")).cacheRevision;
  const live = readReleaseInventory(ROOT);
  assert(live.cacheName === `repforge-v${live.cacheRevision}` && live.cacheRevision === cache, "the live inventory's cache revision is the one sw.js declares", live.cacheRevision);
  assert(live.assets.length > 100 && live.assets.some((a) => a.url === "./index.html"), "the live ASSETS list is read in full", live.assets.length);
  assert(live.scripts.some((s) => s.src.startsWith("app.js?v=") && s.revision > 0) && live.stylesheets.some((s) => s.href.startsWith("styles.css?v=")),
    "the live index.html scripts and stylesheets are read", live.scripts.length);
});

test("the test syntax gate fails a broken module with node's own message and passes a valid one", () => {
  const dir = mkdtempSync(join(tmpdir(), "taurifer-syntax-gate-"));
  const write = (name, source) => { const file = join(dir, name); writeFileSync(file, source); return file; };
  const good = write("good.mjs", "import data from \"./x.json\" with { type: \"json\" };\nawait data;\nexport const url = import.meta.url;\n");
  const broken = write("broken.mjs", "const twice = 1;\nlet twice = 2;\n");
  const badExport = write("bad-export.mjs", "export { missing };\n");
  const gate = (...files) => spawnSync(process.execPath, ["tools/check-test-syntax.mjs", ...files], { encoding: "utf8" });
  const passing = gate(good);
  assert.equal(passing.status, 0, passing.stderr);
  assert.match(passing.stdout, /1 test\/tool\/script files, 0 failures/);
  const failing = gate(good, broken, badExport);
  assert.equal(failing.status, 1);
  assert.match(failing.stdout, /3 test\/tool\/script files, 2 failures/);
  assert.ok(failing.stderr.includes(`${broken}:2`) && /already been declared/.test(failing.stderr), "it names the line and the error");
  assert.ok(failing.stderr.includes(`Syntax failed: ${badExport}`));
  assert.ok(!failing.stderr.includes("ExperimentalWarning"), "the module flag adds no noise");
  rmSync(dir, { recursive: true, force: true });
});

const revisionTree = (cache, ...scripts) => ({
  sw: `const CACHE = "repforge-v${cache}";\nconst ASSETS = [];\n`,
  index: scripts.map(([file, v]) => `<script src="${file}?v=${v}"></script>`).join("\n"),
});

test("next-revision: the shipped tree's revision is its CACHE, at or above every script query", () => {
  const sw = readFileSync("sw.js", "utf8");
  const index = readFileSync("index.html", "utf8");
  const { cacheRevision } = parseCacheDeclaration(sw);
  assert.equal(revisionOf({ sw, index }), cacheRevision);
});

test("next-revision: a script query above CACHE still counts as the tree's claim", () => {
  assert.equal(revisionOf(revisionTree(629, ["app.js", 631])), 631);
  assert.equal(revisionOf({ sw: "", index: "" }), null);
});

test("next-revision: next is above main and every open claim; stale branches claim nothing", () => {
  const plan = planRevision({
    main: revisionTree(629, ["app.js", 627]),
    prs: [
      { number: 630, branch: "front-1", ...revisionTree(630) },
      { number: 631, branch: "front-3", ...revisionTree(629, ["app.js", 631]) },
      { number: 590, branch: "stale", ...revisionTree(612) },
    ],
  });
  assert.equal(plan.main, 629);
  assert.deepEqual(plan.claims.map((c) => [c.number, c.revision]), [[630, 630], [631, 631]]);
  assert.deepEqual(plan.collisions, []);
  assert.equal(plan.next, 632);
});

test("next-revision: a PR keeps a unique claim and moves off a shared one", () => {
  const main = revisionTree(629);
  const prs = [{ number: 1, ...revisionTree(630) }, { number: 2, ...revisionTree(631) }, { number: 3, ...revisionTree(631) }];
  assert.deepEqual(planRevision({ main, prs, self: 1 }), {
    main: 629, self: 1, keep: true, next: 630,
    claims: [{ number: 1, branch: null, revision: 630 }, { number: 2, branch: null, revision: 631 }, { number: 3, branch: null, revision: 631 }],
    pushed: [], collisions: [{ revision: 631, prs: [2, 3] }],
  });
  assert.equal(planRevision({ main, prs, self: 3 }).next, 632);
  assert.equal(planRevision({ main, prs, self: 3 }).keep, false);
  assert.equal(planRevision({ main, prs, self: 9 }).next, 632, "a PR with no claim yet takes the next free one");
});

test("next-revision: a new number skips a pushed branch without a PR, and a PR's own claim is not lost to one", () => {
  const main = revisionTree(629), prs = [{ number: 1, branch: "one", ...revisionTree(630) }];
  const branches = [{ branch: "one", revision: 630 }, { branch: "no-pr", revision: 631 }, { branch: "merged", revision: 629 }];
  const plan = planRevision({ main, prs, branches });
  assert.deepEqual([plan.pushed, plan.next], [[{ branch: "no-pr", revision: 631 }], 632]);
  assert.equal(planRevision({ main, prs, branches: [{ branch: "copy", revision: 630 }], self: 1 }).next, 630);
});

test("next-revision: main without a CACHE declaration is an error, not a guess", () => {
  assert.throws(() => planRevision({ main: { sw: "", index: "" } }), /no CACHE revision/);
});

test("next-revision: one GitHub response gives main and every open PR, and a cut file is an error", () => {
  const blob = (text, isTruncated = false) => ({ object: { text, isTruncated } });
  const commit = ({ sw, index }) => ({ sw: blob(sw), index: blob(index) });
  const pr = (number, headRefName, tree) => ({ number, headRefName, commits: { nodes: [{ commit: tree }] } });
  const response = (...nodes) => ({ data: { repository: { main: commit(revisionTree(629)), pullRequests: { nodes } } } });
  const state = stateFromTrees(response(
    pr(630, "front-1", commit(revisionTree(630, ["app.js", 631]))),
    pr(12, "before-the-worker", { sw: null, index: null }),
  ));
  assert.deepEqual(state.main, revisionTree(629));
  assert.deepEqual(state.prs[1], { number: 12, branch: "before-the-worker", sw: "", index: "" });
  assert.deepEqual(planRevision(state).claims, [{ number: 630, branch: "front-1", revision: 631 }]);
  const cut = pr(640, "cut", { ...commit(revisionTree(640)), index: blob("<script", true) });
  assert.throws(() => stateFromTrees(response(cut)), /#640 index\.html/);
});

test("next-revision: the CLI prints the plan from a recorded state without calling gh", () => {
  const dir = mkdtempSync(join(tmpdir(), "next-revision-"));
  const input = join(dir, "state.json");
  writeFileSync(input, JSON.stringify({ main: revisionTree(629), prs: [{ number: 7, branch: "b", ...revisionTree(630) }] }));
  const out = execFileSync(process.execPath, ["tools/next-revision.mjs", "--input", input, "--pr", "8"], { encoding: "utf8" });
  assert.equal(out.trim(), "main: v629\n#7 b: v630\nnext: v631");
  const json = JSON.parse(execFileSync(process.execPath, ["tools/next-revision.mjs", "--input", input, "--json"], { encoding: "utf8" }));
  assert.equal(json.next, 631);
  assert.throws(() => parseRevisionArgs(["--pr", "x"]), /--pr needs a PR number/);
  assert.throws(() => parseRevisionArgs(["--bogus"]), /unknown argument/);
});


test("document removals reject live relative and code references, then accept repaired consumers", () => {
  const root = mkdtempSync(join(tmpdir(), "taurifer-doc-references-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  try {
    mkdirSync(join(root, "docs", "nested"), { recursive: true });
    writeFileSync(join(root, "docs", "retired.md"), "Old work list\n");
    writeFileSync(join(root, "docs", "backlog.md"), "Current work\n");
    git("init", "-q");
    git("add", ".");
    git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture");
    rmSync(join(root, "docs", "retired.md"));
    writeFileSync(join(root, "docs", "nested", "consumer.md"), "[work](../retired.md#queue)\n");
    writeFileSync(join(root, "consumer.mjs"), 'const source = "docs/retired.md";\n');
    const bad = checkRemovedReferences(root, "HEAD");
    assert.equal(bad.removed, 1);
    assert.equal(bad.problems.length, 2);
    assert.ok(bad.problems.some(problem => problem.includes("docs/nested/consumer.md:1")));
    assert.ok(bad.problems.some(problem => problem.includes("consumer.mjs:1")));
    writeFileSync(join(root, "docs", "nested", "consumer.md"), "[work](../backlog.md)\n");
    writeFileSync(join(root, "consumer.mjs"), 'const source = "docs/backlog.md";\n');
    assert.deepEqual(checkRemovedReferences(root, "HEAD"), { removed: 1, problems: [] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the shared static server serves the root with the right types, honours an intercept, answers 404 and closes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "static-server-"));
  const host = await startStaticServer({
    root: dir,
    intercept: async ({ pathname, send, headers, response }) => {
      if (pathname === "/__faulted__") return send(503, "text/plain", "fail");
      if (pathname === "/__raw__") { response.writeHead(200, headers("text/x-raw")); response.end("raw"); return true; }
      return false;
    },
  });
  try {
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>root</title>");
    writeFileSync(join(dir, "app.js"), "globalThis.served = true;");
    writeFileSync(join(dir, "data.bin"), "x");
    assert.match(host.base, /^http:\/\/127\.0\.0\.1:\d+\/$/, "an ephemeral loopback port");
    assert.equal(host.origin + "/", host.base);
    const root = await fetch(host.base);
    assert.equal(root.status, 200);
    assert.equal(root.headers.get("content-type"), "text/html");
    assert.equal(root.headers.get("cache-control"), "no-store", "the default header set keeps the HTTP cache out of the way");
    assert.match(await root.text(), /<title>root<\/title>/);
    const script = await fetch(`${host.base}app.js?v=3`);
    assert.equal(script.headers.get("content-type"), "text/javascript", "the query string never reaches the file lookup");
    assert.equal((await fetch(`${host.base}data.bin`)).headers.get("content-type"), "application/octet-stream");
    const faulted = await fetch(`${host.base}__faulted__`);
    assert.equal(faulted.status, 503, "an intercept answers before the root is consulted");
    assert.equal(faulted.headers.get("cache-control"), "no-store");
    assert.equal(await (await fetch(`${host.base}__raw__`)).text(), "raw", "an intercept may write the response itself");
    const missing = await fetch(`${host.base}nope.js`);
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), "Not found");
    assert.equal((await fetch(`${host.base}..%2Fpackage.json`)).status, 404, "a path leaving the root is never served");
  } finally {
    await host.close();
    rmSync(dir, { recursive: true, force: true });
  }
  await assert.rejects(() => fetch(host.base), "a closed server accepts no more requests");
  assert.equal(mimeType(".webmanifest"), "application/manifest+json");
  assert.equal(mimeType(".woff2"), "font/woff2");
});

test("the shared static server sends only the headers it is given, and serves the repository by default", async () => {
  const host = await startStaticServer({ headers: {} });
  try {
    const shell = await fetch(host.base);
    assert.equal(shell.status, 200);
    assert.equal(shell.headers.get("cache-control"), null, "an empty header set sends no cache policy");
    assert.match(await shell.text(), /<title>/);
    assert.equal((await fetch(`${host.base}sw.js`)).headers.get("content-type"), "text/javascript");
  } finally {
    await host.close();
  }
});

test("a change to a shared test helper selects the suites that import it, through support files too", () => {
  const selected = suiteFiles(selectAffected(["test/lib/static-server.mjs"]));
  for (const file of ["test/sw-upgrade.mjs", "test/sw-error-responses.mjs", "test/workout-draft-sw-upgrade.mjs", "test/ci.mjs"]) {
    assert.ok(selected.includes(file), `${file} imports the helper and must be selected`);
  }
  assert.ok(selected.includes("test/sw-launch-redirect.mjs"), "redirect-host.mjs imports the helper, so its consumers are selected");
});

test("the root-script loader evaluates scripts in order in a fresh context and isolates realms", () => {
  const dir = mkdtempSync(join(tmpdir(), "load-root-"));
  try {
    writeFileSync(join(dir, "first.js"), "var order = ['first']; var seenWindow = typeof window !== 'undefined' && window === globalThis;");
    writeFileSync(join(dir, "second.js"), "order.push('second'); var fromGlobals = injected + 1;");
    writeFileSync(join(dir, "late.js"), "order.push('late');");
    writeFileSync(join(dir, "spin.js"), "while (true) {}");
    const calls = [];
    const globals = { injected: 41, record: (name) => calls.push(name) };
    const realm = loadRootScripts(["first.js", "second.js"], { root: dir, globals, window: true });
    assert.equal(realm, globals, "the globals object is the context, so the caller sees what the scripts assign");
    assert.deepEqual([...realm.order], ["first", "second"], "scripts run in the order given");
    assert.equal(realm.fromGlobals, 42, "scripts see the globals");
    assert.equal(realm.seenWindow, true, "window is the context's own global when asked for");
    assert.equal(loadRootScripts(["late.js"], { root: dir, context: realm }), realm);
    assert.deepEqual([...realm.order], ["first", "second", "late"], "a later script joins the same realm");
    const other = loadRootScripts(["first.js"], { root: dir });
    assert.deepEqual([...other.order], ["first"], "a second context does not see the first one's state");
    assert.equal(other.seenWindow, false, "window is absent unless asked for");
    assert.throws(() => loadRootScripts(["late.js"], { root: dir, context: realm, globals: {} }), /globals belong to a new context/);
    assert.throws(() => loadRootScripts(["spin.js"], { root: dir, timeout: 50 }), /timed out/);
    const real = loadRootScripts(["exercise-metrics.js", "progression-engine.js"]);
    assert.equal(typeof real.RepForgeProgression.recommendSets, "function", "a real root script publishes its browser global");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a root module evaluated fresh is a new instance, from the file or from given source", () => {
  const dir = mkdtempSync(join(tmpdir(), "load-fresh-"));
  try {
    writeFileSync(join(dir, "sibling.js"), "module.exports = { from: 'sibling' };");
    writeFileSync(join(dir, "mod.js"), "module.exports = { id: {}, sibling: require('./sibling.js').from };");
    const first = loadFreshModule("mod.js", { root: dir });
    const second = loadFreshModule("mod.js", { root: dir });
    assert.notEqual(first.id, second.id, "each evaluation runs the module again");
    assert.equal(first.sibling, "sibling", "require resolves from the module's own directory");
    assert.equal(loadFreshModule("mod.js", { root: dir, source: "module.exports = { id: 'revision' };" }).id, "revision",
      "given source text replaces the file, keeping the module's directory for require");
    const production = loadFreshModule("program-compiler.js");
    assert.notEqual(production, createRequire(import.meta.url)("../program-compiler.js"), "the production module is evaluated again, not taken from the require cache");
    assert.equal(typeof production.generateProgram, "function");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the shared storage names equal the production owners' and the app-owned literals are still declared by app.js", () => {
  const durable = createRequire(import.meta.url)("../durable-state.js");
  const literalNames = new Set(["UI_KEY", "DRAFT_WRITE_LOCK", "INSTALLED_EDITOR_DRAFT_KEY", "HISTORY_EDIT_DRAFT_KEY"]);
  assert.deepEqual(
    { STATE_KEY: durable.KEY, DRAFT_KEY: durable.DRAFT, DRAFT_CHECKPOINT_KEY: durable.DRAFT_V2_CHECKPOINT,
      DRAFT_PENDING_PREFIX: durable.DRAFT_PENDING_PREFIX, DRAFT_CLOSE_PREFIX: durable.DRAFT_CLOSE_PREFIX,
      PENDING_KEY: durable.PENDING, PENDING_PREFIX: durable.PENDING_PREFIX,
      DB_NAME: durable.DB, STORE_NAME: durable.STORE, STATE_WRITE_LOCK: durable.STORAGE_LOCK },
    Object.fromEntries(Object.entries(storageNames).filter(([name]) => !literalNames.has(name))),
    "every exported name except the app/lock literals is read from durable-state.js");
  assert.equal(storageNames.STATE_KEY, "repforge_v1", "persisted names are compatibility contracts: an installed device keeps its data under them");
  assert.equal(storageNames.DRAFT_KEY, "repforge_draft_v1");
  const appSource = readFileSync(join(process.cwd(), "app.js"), "utf8");
  assert.match(appSource, /INSTALL_UI_KEY\s*=\s*"repforge_ui_v1"/,
    "UI_KEY is a literal in the helper because app.js does not export it; this fails the day the owner changes it");
  assert.equal(storageNames.UI_KEY, "repforge_ui_v1");
  assert.match(appSource, /INSTALLED_EDITOR_DRAFT_KEY\s*=\s*"repforge_installed_editor_draft_v1"/,
    "INSTALLED_EDITOR_DRAFT_KEY is declared by app.js");
  assert.equal(storageNames.INSTALLED_EDITOR_DRAFT_KEY, "repforge_installed_editor_draft_v1");
  assert.match(appSource, /HISTORY_EDIT_DRAFT_KEY\s*=\s*"repforge_history_edit_draft_v1"/,
    "HISTORY_EDIT_DRAFT_KEY is declared by app.js");
  assert.equal(storageNames.HISTORY_EDIT_DRAFT_KEY, "repforge_history_edit_draft_v1");
  assert.match(readFileSync(join(process.cwd(), "durable-state.js"), "utf8"), /DRAFT_WRITE_LOCK\s*=\s*"repforge:draft-write"/,
    "DRAFT_WRITE_LOCK is a literal in the helper because durable-state.js does not export it; this fails the day the owner changes it");
  assert.equal(storageNames.DRAFT_WRITE_LOCK, "repforge:draft-write");
  assert.equal(storageNames.STATE_WRITE_LOCK, "repforge:state-write");
});

/** Runs a helper's in-page function in this process against a fake localStorage and a minimal IndexedDB, so the
 *  order of its steps and the arguments it receives can be checked without a browser (the browser proof is in
 *  history-edit.mjs). The fake database reports what was opened, created and put, in order. */
async function inFakePage(run) {
  const events = [];
  const local = new Map();
  const stores = new Map();
  const fakeWindow = { marker: "window" };
  const indexedDB = {
    open(name, version) {
      const request = {};
      queueMicrotask(() => {
        events.push(`open:${name}@${version}`);
        const db = {
          get objectStoreNames() { return { contains: (store) => stores.has(store) }; },
          createObjectStore(store) { events.push(`create:${store}`); stores.set(store, new Map()); },
          transaction(store, mode) {
            events.push(`transaction:${store}:${mode}`);
            const transaction = {
              objectStore: () => ({
                put(value, key) { events.push(`put:${key}`); stores.get(store).set(key, value); },
                get(key) {
                  const get = {};
                  queueMicrotask(() => { get.result = stores.get(store).get(key); get.onsuccess?.(); });
                  return get;
                },
              }),
            };
            queueMicrotask(() => transaction.oncomplete?.());
            return transaction;
          },
          close() { events.push("close"); },
        };
        request.result = db;
        if (!stores.has("kv")) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
  const localStorage = {
    getItem: (key) => (local.has(key) ? local.get(key) : null),
    setItem(key, value) { events.push(`set:${key}`); local.set(key, value); },
    removeItem(key) { events.push(`remove:${key}`); local.delete(key); },
  };
  const page = {
    evaluate: async (fn, arg) => {
      const saved = { localStorage: globalThis.localStorage, indexedDB: globalThis.indexedDB, window: globalThis.window };
      Object.assign(globalThis, { localStorage, indexedDB, window: fakeWindow });
      try { return await fn(arg); } finally { Object.assign(globalThis, saved); }
    },
  };
  await run(page, { events, local, stores });
}

test("seedDurableState writes both replicas by default, drops the named keys between them and waits for the transaction", async () => {
  await inFakePage(async (page, { events, local, stores }) => {
    const state = { _storageRevision: 4, log: [{ set: 1 }] };
    await seedDurableState(page, state, { removeKeys: [storageNames.DRAFT_KEY] });
    assert.deepEqual(events, [
      `set:${storageNames.STATE_KEY}`, `remove:${storageNames.DRAFT_KEY}`,
      `open:${storageNames.DB_NAME}@1`, `create:${storageNames.STORE_NAME}`,
      `transaction:${storageNames.STORE_NAME}:readwrite`, `put:${storageNames.STATE_KEY}`, "close",
    ], "localStorage first, then the removals, then one IndexedDB transaction that is closed after it completes");
    assert.equal(local.get(storageNames.STATE_KEY), JSON.stringify(state), "localStorage holds the JSON text");
    assert.deepEqual(stores.get(storageNames.STORE_NAME).get(storageNames.STATE_KEY), state, "IndexedDB holds the object itself");
  });
});

test("seedDurableState writes only the replica asked for, under the key asked for", async () => {
  await inFakePage(async (page, { events, local, stores }) => {
    await seedDurableState(page, { a: 1 }, { replicas: "local", key: "custom_key" });
    assert.deepEqual(events, ["set:custom_key"], "a local-only seed never opens IndexedDB");
    assert.equal(local.get("custom_key"), '{"a":1}');
    assert.equal(stores.size, 0);
  });
  await inFakePage(async (page, { events, local, stores }) => {
    await seedDurableState(page, { b: 2 }, { replicas: "idb" });
    assert.ok(!events.some((event) => event.startsWith("set:")), "an IndexedDB-only seed leaves localStorage alone");
    assert.equal(local.size, 0);
    assert.deepEqual(stores.get(storageNames.STORE_NAME).get(storageNames.STATE_KEY), { b: 2 });
  });
  await assert.rejects(() => seedDurableState({ evaluate: async () => {} }, {}, { replicas: "both-ish" }), /replicas must be/);
  await assert.rejects(() => seedDurableState({ evaluate: async () => {} }, {}, { removeKeys: "x" }), /removeKeys must be an array/);
});

test("mutateDurableState changes the stored state inside the page and writes both replicas; readDurableReplicas reads them back", async () => {
  await inFakePage(async (page, { local }) => {
    local.set(storageNames.STATE_KEY, JSON.stringify({ settings: { unit: "lb" }, log: [1] }));
    await mutateDurableState(page, "s.settings.unit = 'kg'; s.log = []; s.sawWindow = w.marker;");
    const expected = { settings: { unit: "kg" }, log: [], sawWindow: "window" };
    assert.deepEqual(JSON.parse(local.get(storageNames.STATE_KEY)), expected, "the body receives the parsed state and the page's window");
    assert.deepEqual(await readDurableReplicas(page), { local: expected, idb: expected });
    assert.deepEqual(await readDurableReplicas(page, { key: "absent" }), { local: null, idb: null });
  });
  await inFakePage(async (page, { local }) => {
    await mutateDurableState(page, "s.created = true;", { replicas: "local" });
    assert.deepEqual(JSON.parse(local.get(storageNames.STATE_KEY)), { created: true }, "no stored state starts from an empty object");
  });
  await assert.rejects(() => mutateDurableState({ evaluate: async () => {} }, (s) => s), /string body/);
  await assert.rejects(() => readDurableReplicas({ evaluate: async () => {} }, { onError: "ignore" }), /onError must be/);
});

/** A page whose `navigator.locks` grants in request order, as the Web Locks manager does: an exclusive request waits for
 *  every earlier holder, a shared one only for an exclusive holder or an earlier queued request. */
function fakeLockPage() {
  const held = [];
  const pending = [];
  const pump = () => {
    while (pending.length) {
      const next = pending[0];
      const blocked = held.some((entry) => entry.name === next.name && (next.mode === "exclusive" || entry.mode === "exclusive"));
      if (blocked) return;
      pending.shift();
      held.push(next);
      Promise.resolve(next.callback()).finally(() => { held.splice(held.indexOf(next), 1); pump(); next.settle(); });
    }
  };
  const locks = {
    request: (name, options, callback) => new Promise((settle) => { pending.push({ name, mode: options.mode, callback, settle }); pump(); }),
    query: async () => ({ held: held.map(({ name }) => ({ name })), pending: pending.map(({ name }) => ({ name })) }),
  };
  const fakeWindow = {};
  const bind = (fn, arg) => {
    const saved = { window: globalThis.window, navigator: globalThis.navigator };
    Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true, writable: true });
    globalThis.window = fakeWindow;
    try { return fn(arg); } finally { globalThis.window = saved.window; Object.defineProperty(globalThis, "navigator", { value: saved.navigator, configurable: true, writable: true }); }
  };
  return {
    held, pending,
    evaluate: async (fn, arg) => bind(fn, arg),
    waitForFunction: async (fn, arg) => { for (let tries = 0; tries < 200; tries += 1) { if (bind(fn, arg)) return; await new Promise((resolve) => setImmediate(resolve)); } throw new Error("waitForFunction: condition never held"); },
  };
}

test("holdLock returns once the lock is granted, queues later requests behind it and frees them on release", async () => {
  const page = fakeLockPage();
  const lock = await holdLock(page, storageNames.STATE_WRITE_LOCK);
  assert.deepEqual(page.held.map(({ name, mode }) => [name, mode]), [[storageNames.STATE_WRITE_LOCK, "exclusive"]], "the page holds the lock when holdLock returns");
  let writerRan = false;
  const writer = page.evaluate(() => navigator.locks.request("repforge:state-write", { mode: "exclusive" }, async () => { writerRan = true; }));
  await waitForPendingLocks(page, storageNames.STATE_WRITE_LOCK);
  assert.equal(writerRan, false, "a write that needs the lock waits behind the hold");
  await waitForPendingLocks(page, storageNames.STATE_WRITE_LOCK, { atLeast: 1 });
  await assert.rejects(() => waitForPendingLocks(page, storageNames.STATE_WRITE_LOCK, { atLeast: 2, timeout: 120 }), /not met within 120ms/);
  await lock.release();
  await writer;
  assert.equal(writerRan, true, "release lets the queued request run");
  assert.equal(page.held.length, 0, "release returns once the page has let the lock go");
  await waitForNoPendingLocks(page, storageNames.STATE_WRITE_LOCK);
  await lock.release();
  await releaseLock(page, storageNames.STATE_WRITE_LOCK);
});

test("releaseLock frees the hold made under that name, shared holds coexist, and a second lock name is independent", async () => {
  const page = fakeLockPage();
  await holdLock(page, "repforge:state-write");
  await holdLock(page, "repforge:draft-write");
  assert.deepEqual(page.held.map(({ name }) => name).sort(), ["repforge:draft-write", "repforge:state-write"]);
  await releaseLock(page, "repforge:draft-write");
  assert.deepEqual(page.held.map(({ name }) => name), ["repforge:state-write"], "only the named hold is released");
  await releaseLock(page, "repforge:state-write");
  assert.equal(page.held.length, 0);
  const first = await holdLock(page, "shared-name", { mode: "shared" });
  const second = await holdLock(page, "shared-name", { mode: "shared" });
  assert.equal(page.held.length, 2, "two shared holds are granted together");
  await first.release();
  await second.release();
  assert.equal(page.held.length, 0);
});

test("the lock helpers refuse a missing name or an unknown mode before touching the page", async () => {
  const untouched = { evaluate: async () => { throw new Error("the page must not be reached"); } };
  await assert.rejects(() => holdLock(untouched, ""), /lock name is required/);
  assert.throws(() => releaseLock(untouched), /lock name is required/, "a release that names no lock fails loudly instead of doing nothing");
  await assert.rejects(() => holdLock(untouched, storageNames.STATE_WRITE_LOCK, { mode: "weak" }), /mode must be/);
});

test("createChecker records passes and failures with byte-exact output lines, detail formatting and live counts", () => {
  const out = [], err = [];
  const checker = createChecker("Suite", { out: (line) => out.push(line), err: (line) => err.push(line) });
  const { check, failures } = checker;
  check(true, "first passes");
  check(false, "fails without detail");
  check(false, "fails with string detail", "raw text");
  check(false, "fails with object detail", { ok: false, count: 2 });
  check(false, "fails with falsy detail", 0);
  check(false, "fails with null detail", null);
  check(false, "fails with empty string detail", "");
  assert.equal(checker.passed, 1);
  assert.deepEqual(failures, [
    "fails without detail", "fails with string detail", "fails with object detail",
    "fails with falsy detail", "fails with null detail", "fails with empty string detail",
  ]);
  assert.deepEqual(out, ["  ✓ first passes"]);
  assert.deepEqual(err, [
    "  ✗ fails without detail",
    "  ✗ fails with string detail", "    raw text",
    "  ✗ fails with object detail", '    {"ok":false,"count":2}',
    "  ✗ fails with falsy detail", "    0",
    "  ✗ fails with null detail", "    null",
    "  ✗ fails with empty string detail", "    ",
  ]);

  const capped = [];
  const longString = "s".repeat(2500);
  const longObject = { pad: "x".repeat(2500) };
  const cDefault = createChecker("", { out: () => {}, err: (line) => capped.push(line) });
  cDefault.check(false, "long string", longString);
  cDefault.check(false, "long object", longObject);
  assert.equal(capped[1], `    ${longString}`, "string details print verbatim without slicing");
  assert.equal(capped[3], `    ${JSON.stringify(longObject).slice(0, 2000)}`, "default maxDetail slices JSON detail to 2000 chars");

  const custom = [];
  createChecker("", { maxDetail: 10, out: () => {}, err: (line) => custom.push(line) }).check(false, "short", { value: 123456789 });
  assert.equal(custom[1], `    ${JSON.stringify({ value: 123456789 }).slice(0, 10)}`);

  const unlimited = [];
  createChecker("", { maxDetail: Infinity, out: () => {}, err: (line) => unlimited.push(line) }).check(false, "full", longObject);
  assert.equal(unlimited[1], `    ${JSON.stringify(longObject)}`, "maxDetail Infinity keeps the full JSON detail");
});

test("createChecker finish prints the named or unnamed summary and sets process.exitCode only on failure", () => {
  const savedExitCode = process.exitCode;
  try {
    process.exitCode = undefined;
    const passOut = [], passErr = [];
    const passing = createChecker("P067 adaptive result", { out: (line) => passOut.push(line), err: (line) => passErr.push(line) });
    passing.check(true, "one");
    passing.check(true, "two");
    assert.equal(passing.finish(), true);
    assert.deepEqual(passOut, ["  ✓ one", "  ✓ two", "\nP067 adaptive result: 2 passed, 0 failed"]);
    assert.deepEqual(passErr, []);
    assert.equal(process.exitCode, undefined, "a passing finish leaves process.exitCode unset");

    process.exitCode = 1;
    assert.equal(passing.finish(), true);
    assert.equal(process.exitCode, 1, "a passing finish never clears an earlier failure exit code");

    process.exitCode = undefined;
    const failOut = [], failErr = [];
    const failing = createChecker(undefined, { out: (line) => failOut.push(line), err: (line) => failErr.push(line) });
    failing.check(true, "ok");
    failing.check(false, "broken", { a: 1 });
    failing.failures.push("caught error");
    assert.equal(failing.finish(), false);
    assert.deepEqual(failOut, ["  ✓ ok", "\n1 passed, 2 failed"]);
    assert.deepEqual(failErr, ["  ✗ broken", '    {"a":1}']);
    assert.equal(process.exitCode, 1, "a failing finish sets process.exitCode to 1");
  } finally {
    process.exitCode = savedExitCode;
  }
});

test("app-runtime-harness strips top-level runBoot()/boot() even with trailing declarations (#881)", () => {
  const synthetic = [
    "let booted = false;",
    "function runBoot() { booted = true; }",
    "runBoot();",
    "",
    "function trailingHelper(x) { return x + 1; }",
  ].join("\n");
  const stripped = stripAppBootCall(synthetic);
  const result = new Function(`${stripped}\nreturn { booted, value: trailingHelper(41) };`)();
  assert.deepEqual(result, { booted: false, value: 42 });

  const legacyCrlf = "let booted = false;\r\nfunction boot() { booted = true; }\r\nboot();  \r\nconst after = 7;\r\n";
  const strippedLegacy = stripAppBootCall(legacyCrlf);
  const legacyResult = new Function(`${strippedLegacy}\nreturn { booted, after };`)();
  assert.deepEqual(legacyResult, { booted: false, after: 7 });

  const realApp = readFileSync(join(process.cwd(), "app.js"), "utf8");
  const strippedApp = stripAppBootCall(realApp);
  assert.notEqual(strippedApp, realApp);
  assert.doesNotMatch(strippedApp, /^(?:runBoot|boot)\(\);[ \t]*$/m);
});

test("app-runtime-harness fails loudly when top-level boot call is missing or duplicated (#881)", () => {
  assert.throws(
    () => stripAppBootCall("function runBoot() {}\nfunction trailing() { return 1; }\n"),
    /expected exactly 1 top-level runBoot\(\)\/boot\(\) call, found 0/,
  );
  assert.throws(
    () => stripAppBootCall("function wrapper() {\n  runBoot();\n}\n"),
    /expected exactly 1 top-level runBoot\(\)\/boot\(\) call, found 0/,
  );
  assert.throws(
    () => stripAppBootCall("runBoot();\nboot();\n"),
    /expected exactly 1 top-level runBoot\(\)\/boot\(\) call, found 2/,
  );
  assert.throws(
    () => stripAppBootCall(null),
    TypeError,
  );
});

test("shape contracts: closed objects, alternatives, abstract coverage paths and the mutation control", () => {
  const Entry = object({ id: "text", sets: arrayOf("integer", { min: 1 }), kind: literal("a", "b") },
    { note: oneOf("string", "null"), byDay: record(object({ n: "number" })), gone: "undefined" });
  const seen = assertShape({ id: "x", sets: [1, 2], kind: "a", byDay: { mon: { n: 1.5 } } }, Entry);
  assert.deepEqual([...seen].sort(), ["$.byDay", "$.byDay{}.n", "$.id", "$.kind", "$.sets"]);
  assert.deepEqual(unseenPaths(Entry, seen), ["$.gone", "$.note"]);
  assert.deepEqual([...declaredPaths(Entry)].sort(), ["$.byDay", "$.byDay{}.n", "$.gone", "$.id", "$.kind", "$.note", "$.sets"]);
  assert.equal(matchesShape({ id: "x", sets: [1], kind: "a", gone: undefined }, Entry), true, "an undefined-valued key is a present key");
  for (const [value, path] of [
    [{ sets: [1], kind: "a" }, /^\$\.id: required field is missing/],
    [{ id: "", sets: [1], kind: "a" }, /^\$\.id: expected text/],
    [{ id: "x", sets: [], kind: "a" }, /^\$\.sets: expected at least 1/],
    [{ id: "x", sets: [1.5], kind: "a" }, /^\$\.sets\[\]: expected integer/],
    [{ id: "x", sets: [1], kind: "c" }, /^\$\.kind: expected one of/],
    [{ id: "x", sets: [1], kind: "a", extra: 1 }, /^\$\.extra: field is not in the contract/],
    [{ id: "x", sets: [1], kind: "a", note: 1 }, /^\$\.note: matched no alternative/],
    [{ id: "x", sets: [1], kind: "a", byDay: { mon: { n: Infinity } } }, /^\$\.byDay\{\}\.n: expected number/],
  ]) assert.throws(() => assertShape(value, Entry), (error) => error instanceof ShapeError && path.test(error.message));
  assert.equal(matchesShape({ any: 1 }, object({}, {}, { open: true })), true, "an open object keeps unknown keys");
  assert.equal(matchesShape([1, 2], arrayOf("any", { max: 1 })), false);
  // A failed alternative does not record the paths it visited.
  const partial = assertShape({ b: 1 }, oneOf(object({ a: "text" }, { b: "number" }), object({ b: "number" })));
  assert.deepEqual([...partial], ["$.b"]);
  assert.deepEqual(acceptedMutations({ id: "x", sets: [1], kind: "a" }, Entry, [
    ["drop id", (value) => { delete value.id; }], ["harmless note", (value) => { value.note = null; }],
  ]), ["harmless note"], "the control reports exactly the mutations a contract accepts");
  assert.throws(() => object({ a: "nope" }), /unknown primitive/);
  assert.throws(() => object({ a: "text" }, { a: "text" }), /both required and optional/);
});

test("Plan 088 C3: a domain module or its shape contract selects the fast owner that runs the contract", () => {
  for (const [module, shape, owner] of [
    ["progression-engine.js", "test/progression-engine-shape.mjs", "test/progression-engine-plan067.mjs"],
    ["program-compiler.js", "test/program-compiler-shape.mjs", "test/program-compiler-plan067.mjs"],
    ["workout-draft.js", "test/workout-draft-shape.mjs", "test/workout-draft.mjs"],
    ["state-schema.js", "test/state-schema-shape.mjs", "test/durable-outcome-contract.mjs"],
  ]) {
    assert.ok(SUITES.fast.some((suite) => suite.file === owner), `${owner} is a fast-lane command`);
    assert.ok(Object.hasOwn(SUPPORT, shape), `${shape} is inventoried as a support file`);
    assert.ok(suiteFiles(selectAffected([module])).includes(owner), `${module} selects ${owner}`);
    assert.ok(suiteFiles(selectAffected([shape])).includes(owner), `${shape} selects ${owner}`);
  }
  assert.ok(suiteFiles(selectAffected(["test/lib/shape.mjs"])).includes("test/progression-engine-plan067.mjs"), "the shared helper selects its importers");
});
