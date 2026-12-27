#!/usr/bin/env node
/** Run isolated suites with terse default output; full logs always go to .ci-results. */
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SUITES, FULL_SUITES, INVENTORY, BROWSER_LANES, browserEntries, commandArgs, inventoryErrors, parseShard, shardSuites, suiteId, suiteSeconds } from "../test/suites.mjs";
import { changedFilesForTests, changedFilesForEdit, changedFilesForPacket, formatAffected, fullLaneEntries, parseFullSelection, selectBranch, selectPacket, selectEdit } from "./test-selection.mjs";
import { maybeStartLocalPreview } from "./local-preview.mjs";
import { DETERMINISTIC_MARKER } from "./ci-captures.mjs";
export { maybeStartLocalPreview } from "./local-preview.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_FAILURE_EXCERPT = 12 * 1024;

export function execute(suite, { cwd = ROOT, outputDir, env = process.env, timeoutMs = suite.timeoutMs || 600000, verbose = false } = {}) {
  mkdirSync(outputDir, { recursive: true });
  const log = openSync(join(outputDir, "output.log"), "w");
  const started = Date.now();
  return new Promise((resolveResult) => {
    let tail = "", timedOut = false, interrupted = false, done = false, spawnError = null, forceTimer;
    const child = spawn(process.execPath, commandArgs(suite), {
      cwd, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"],
      env: { ...env, ...suite.env, REPFORGE_ARTIFACT_DIR: outputDir },
    });
    const capture = (destination) => (chunk) => {
      if (verbose) destination.write(chunk);
      writeSync(log, chunk);
      tail = (tail + chunk.toString("utf8")).slice(-MAX_FAILURE_EXCERPT);
    };
    child.stdout.on("data", capture(process.stdout));
    child.stderr.on("data", capture(process.stderr));
    const kill = (signal) => {
      if (!child.pid) return;
      try {
        if (process.platform === "win32") child.kill(signal);
        else process.kill(-child.pid, signal);
      } catch (error) { if (error.code !== "ESRCH") spawnError ||= error.message; }
    };
    const stop = () => {
      kill("SIGTERM");
      forceTimer ||= setTimeout(() => kill("SIGKILL"), 3000);
      forceTimer.unref();
    };
    const interrupt = () => { interrupted = true; stop(); };
    process.once("SIGINT", interrupt);
    process.once("SIGTERM", interrupt);
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    const finish = (code, signal) => {
      if (done) return;
      done = true;
      clearTimeout(timer); clearTimeout(forceTimer);
      process.removeListener("SIGINT", interrupt); process.removeListener("SIGTERM", interrupt);
      closeSync(log);
      resolveResult({
        command: ["node", ...commandArgs(suite)], startedAt: new Date(started).toISOString(),
        durationMs: Date.now() - started, exitCode: code, signal: signal || null,
        timedOut, interrupted, error: spawnError, tail,
        status: !timedOut && !interrupted && !spawnError && code === 0 ? "passed" : "failed",
      });
    };
    child.once("error", (error) => { spawnError = error.message; finish(null, null); });
    child.once("close", finish);
  });
}

function sourceIdentity(cwd, env) {
  const fromEnv = env.CI_SOURCE_SHA || env.GITHUB_SHA || null;
  try {
    const gitOptions = { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] };
    const head = fromEnv || execFileSync("git", ["rev-parse", "HEAD"], gitOptions).trim();
    const status = execFileSync("git", ["status", "--porcelain=v1", "--untracked-files=all"], gitOptions).trim();
    return { head, dirty: Boolean(status) };
  } catch {
    return { head: fromEnv, dirty: null };
  }
}

function writeBrowserEvidence({ suiteDir, row, source }) {
  const log = readFileSync(join(suiteDir, "initial", "output.log"));
  const evidence = {
    schemaVersion: 1, kind: "browser-contract-execution", source,
    command: row.command, result: row.status, startedAt: row.initial.startedAt,
    durationMs: row.initial.durationMs,
    outputSha256: createHash("sha256").update(log).digest("hex"),
    rerun: row.command.join(" "),
  };
  const path = join(suiteDir, "evidence.json");
  writeFileSync(path, JSON.stringify(evidence, null, 2) + "\n");
  return path;
}

/**
 * Slots shared by every lane of one invocation: up to `limit` commands run at once, the longest first, so a runner's
 * cores are not idle while one browser waits on a timer. An `exclusive` command (a diagnostic replay) waits for the
 * others to finish and then has the machine to itself.
 */
export function suiteSlots(limit) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`Suite concurrency must be a positive integer, got ${limit}`);
  const waiting = [];
  let running = 0, alone = false;
  const pump = () => {
    while (waiting.length && !alone) {
      const next = waiting[0];
      if (next.exclusive ? running > 0 : running >= limit) return;
      waiting.shift();
      running += 1;
      alone = next.exclusive;
      next.start();
    }
  };
  return {
    limit,
    /** Set by an interrupted or fail-fast command: nothing that is still waiting starts. */
    stopped: false,
    acquire({ seconds = 0, exclusive = false } = {}) {
      return new Promise((start) => {
        waiting.push({ seconds, exclusive, start });
        waiting.sort((a, b) => a.exclusive - b.exclusive || b.seconds - a.seconds);
        // Every lane queues its commands before the first one starts.
        queueMicrotask(pump);
      });
    },
    release() { running -= 1; alone = false; pump(); },
  };
}

export async function runLane(lane, entries, {
  cwd = ROOT, outputDir = join(ROOT, ".ci-results", lane), env = process.env,
  diagnosticReplay = false, browser = BROWSER_LANES.has(lane), summaryPath = env.GITHUB_STEP_SUMMARY, verbose = false,
  failFast = false, source = null, slots = suiteSlots(1),
  // Where the lane's progress lines go. A test that runs a fixture lane under node --test passes its own sink: the
  // child's stdout is also the runner's message channel, and a progress line written into it can split a frame.
  log = console.log,
} = {}) {
  mkdirSync(outputDir, { recursive: true });
  const executionSource = source || sourceIdentity(cwd, env);
  const report = { lane, revision: executionSource.head, results: [] };
  const save = () => writeFileSync(join(outputDir, "results.json"), JSON.stringify(report, null, 2) + "\n");
  const runSuite = async (suite) => {
    const id = suiteId(suite);
    const suiteDir = join(outputDir, id);
    rmSync(suiteDir, { recursive: true, force: true });
    const row = { id, command: ["node", ...commandArgs(suite)], status: "running" };
    report.results.push(row); save();
    if (verbose) log(`\n=== ${row.command.join(" ")} ===`);
    row.initial = await execute(suite, { cwd, outputDir: join(suiteDir, "initial"), env, verbose });
    row.status = row.initial.status;
    if (row.status === "failed") row.failureClass = row.initial.timedOut ? "timeout" : row.initial.error ? "workflow/infrastructure" : "product/test assertion or test-harness synchronization";
    if (browser) row.evidence = relative(outputDir, writeBrowserEvidence({ suiteDir, row, source: executionSource })).replaceAll("\\", "/");
    save();
    const seconds = (row.initial.durationMs / 1000).toFixed(2);
    log(`${row.status === "passed" ? "✓" : "✗"} ${row.command.join(" ")}  ${seconds}s`);
    if (row.status === "failed" && !verbose && row.initial.tail.trim()) {
      console.error(`--- failure excerpt (full log: ${join(suiteDir, "initial/output.log")}) ---\n${row.initial.tail.trim()}\n--- end excerpt ---`);
      if (row.initial.tail.includes("ERR_MODULE_NOT_FOUND") && !existsSync(join(cwd, "test", "node_modules"))) {
        console.error("Hint: test/node_modules is not installed in this checkout. Run pure-Node suites directly (e.g. node tools/check-architecture.mjs, node test/<suite>.mjs) or install test deps (`npm ci --prefix test`) before running the full fast/browser lanes.");
      }
    }
    if (row.initial.interrupted || (failFast && row.status === "failed")) slots.stopped = true;
    return { suite, row, suiteDir };
  };
  const replay = async ({ suite, row, suiteDir }) => {
    const marker = join(suiteDir, "initial", DETERMINISTIC_MARKER);
    if (row.status === "failed" && existsSync(marker)) {
      row.deterministicFailure = JSON.parse(readFileSync(marker, "utf8")).reason;
      log(`  no diagnostic replay: ${row.id} failed deterministically (${row.deterministicFailure})`);
      save();
    } else if (row.status === "failed" && browser && diagnosticReplay && !row.initial.timedOut && !row.initial.interrupted) {
      await slots.acquire({ exclusive: true });
      try {
        log(`↻ diagnostic replay: ${row.id} (cannot change the gate result)`);
        row.diagnostic = await execute(suite, {
          cwd, outputDir: join(suiteDir, "diagnostic"), env: { ...env, REPFORGE_TRACE: "1" }, verbose,
        });
      } finally { slots.release(); }
      log(`  diagnostic ${row.diagnostic.status} in ${(row.diagnostic.durationMs / 1000).toFixed(2)}s; original remains FAILED`);
      row.suspectedFlake = row.diagnostic.status === "passed";
      if (row.suspectedFlake) console.warn(`Suspected synchronization flake: ${row.id}; initial failed, diagnostic passed. Gate remains red.`);
      if (row.diagnostic.interrupted) slots.stopped = true;
      save();
    }
  };
  const inSlot = async (suite) => {
    await slots.acquire({ seconds: suiteSeconds(suite) });
    try { return slots.stopped ? null : await runSuite(suite); } finally { slots.release(); }
  };
  if (slots.limit === 1) {
    for (const suite of entries) {
      if (slots.stopped) break;
      await replay(await inSlot(suite));
    }
  } else {
    await Promise.all(entries.map(async (suite) => {
      const outcome = await inSlot(suite);
      if (outcome) await replay(outcome);
    }));
    const order = new Map(entries.map((suite, index) => [suiteId(suite), index]));
    report.results.sort((a, b) => order.get(a.id) - order.get(b.id));
  }
  const started = new Set(report.results.map(({ id }) => id));
  report.notRun = entries.length - started.size;
  for (const suite of entries) if (!started.has(suiteId(suite))) report.results.push({
    id: suiteId(suite), command: ["node", ...commandArgs(suite)], status: "not-run-after-failure",
  });
  report.failed = report.results.filter((r) => r.status === "failed").length;
  save();
  const lines = [
    `## Tests: ${lane}`, "", "| Suite | Result | Initial time | Diagnostic time |", "| --- | --- | ---: | ---: |",
    ...report.results.map((r) => `| \`${r.command.join(" ").replaceAll("|", "\\|")}\` | ${r.status} | ${r.initial ? (r.initial.durationMs / 1000).toFixed(2) + "s" : "—"} | ${r.diagnostic ? (r.diagnostic.durationMs / 1000).toFixed(2) + "s (diagnostic only)" : "—"} |`),
    "", `${report.failed} failed (${report.results.filter((r) => r.deterministicFailure).length} deterministic, not replayed); ${report.notRun} not run; ${report.results.filter((r) => r.suspectedFlake).length} suspected synchronization flake(s). Diagnostic replays never make a failed gate pass.`, "",
  ];
  if (summaryPath) appendFileSync(summaryPath, lines.join("\n"));
  log(`${lane}: ${entries.length - report.failed - report.notRun}/${entries.length} passed`);
  return report;
}

function repositoryFiles() {
  return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", "test", "tools", "scripts"],
    { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean).filter((file) => existsSync(resolve(ROOT, file)));
}


const USAGE = `usage: node tools/run-tests.mjs <suite file, name or id>          run one suite in the lane that owns it
       node tools/run-tests.mjs fast|state|entry|workout|privacy|service|full-fast|full-browser|all [--suite <file or name> | --suite-id <id>]
       node tools/run-tests.mjs edit|packet|branch|affected|candidate [--base <ref>]
       node tools/run-tests.mjs shard|full-shard|full-verify <k/n>
       node tools/run-tests.mjs --check                             reconcile the inventory
options: --list --explain --verbose --fail-fast --keep-going --evidence <path>`;

/** A mistake in the command line: main prints it without a stack trace. */
class UsageError extends Error {}

/** Every scheduled command a person may mean by `name`: its id, its file, its file name or its stem, with or without "test-". */
export function findSuites(name, inventory = INVENTORY) {
  const plain = (value) => value.toLowerCase().replace(/^(?:\.\/)?(?:test[/-])?/, "").replace(/[.-]mjs$/, "");
  const all = Object.entries(inventory).flatMap(([lane, suites]) => suites.map((suite) => ({ lane, suite, id: suiteId(suite) })));
  const exact = all.filter(({ id }) => id === name);
  return exact.length ? exact : all.filter(({ suite, id }) => plain(suite.file) === plain(name) || plain(id) === plain(name) || suite.file.split("/").at(-1) === name);
}

const rerun = ({ lane, id }) => `  node tools/run-tests.mjs ${lane} --suite-id ${id}`;
function unknownSuite(name) {
  const found = findSuites(name);
  if (found.length) return new UsageError(`${JSON.stringify(name)} names ${found.length} commands; run one:\n${found.map(rerun).join("\n")}`);
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3 && word !== "test");
  const near = Object.entries(INVENTORY).flatMap(([lane, suites]) => suites.map((suite) => ({ lane, id: suiteId(suite) }))).filter(({ id }) => words.some((word) => id.includes(word)));
  return new UsageError(`No suite matches ${JSON.stringify(name)}.${near.length ? ` Close names:\n${near.slice(0, 8).map(rerun).join("\n")}` : " List them with node tools/run-tests.mjs all --list"}`);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) { console.log(USAGE); return; }
  if (argv.length === 1 && argv[0] === "--check") {
    const errors = inventoryErrors(repositoryFiles());
    if (errors.length) throw new Error(errors.join("\n"));
    console.log(`Inventory: ${Object.values(SUITES).flat().length} pull-request and ${Object.values(FULL_SUITES).flat().length} full-lane commands; every test script classified.`);
    return;
  }
  let target = argv.shift();
  if (target && !target.startsWith("-") && !Object.hasOwn(INVENTORY, target)) {
    const found = findSuites(target);
    if (found.length > 1) throw unknownSuite(target);
    if (found.length) { target = found[0].lane; argv.unshift("--suite-id", found[0].id); }
  }
  if (!["all", "affected", "edit", "packet", "branch", "candidate", "shard", "full-shard", "full-verify"].includes(target) && !Object.hasOwn(INVENTORY, target || "")) {
    throw new UsageError(`${target ? `Unknown lane or suite ${JSON.stringify(target)}.\n` : ""}${USAGE}`);
  }
  // `shard k/n` is the PR CI unit: the whole pull-request browser inventory, balanced
  // across n runners. `full-shard k/n` is the same unit for the full lane's browser commands.
  // `full-verify k/n` is one runner's share of the catalog verify stripes in the planned full-lane selection: the capture run a
  // visual-only red PR lane gets, so one fetch takes every affected frame.
  const shard = ["shard", "full-shard", "full-verify"].includes(target) ? parseShard(argv.shift()) : null;
  let list = false, explain = false, verbose = false, filter, filterId, ids, base, failurePolicy, evidence;
  while (argv.length) {
    const arg = argv.shift();
    if (arg === "--list") list = true;
    else if (arg === "--explain") explain = true;
    else if (arg === "--verbose") verbose = true;
    else if (arg === "--fail-fast" || arg === "--keep-going") failurePolicy = arg === "--fail-fast";
    else if (arg === "--suite" && argv[0] && !argv[0].startsWith("--")) filter = argv.shift();
    else if (arg === "--suite-id" && argv[0] && !argv[0].startsWith("--")) filterId = argv.shift();
    else if (arg === "--suite-ids" && argv[0] && !argv[0].startsWith("--")) ids = argv.shift().split(",").filter(Boolean);
    else if (arg === "--base" && argv[0] && !argv[0].startsWith("--")) base = argv.shift();
    else if (arg === "--evidence" && argv[0] && !argv[0].startsWith("--")) evidence = resolve(argv.shift());
    else throw new UsageError(`Unknown or incomplete argument: ${arg}\n${USAGE}`);
  }

  // A suite named by its path, or under a lane that does not own it, still means that one suite.
  const named = filterId || filter;
  const direct = (suite) => (filterId ? suiteId(suite) === named : suite.file === named || suite.file.endsWith(`/${named}.mjs`));
  if (named && INVENTORY[target] && !INVENTORY[target].some(direct)) {
    const found = findSuites(named);
    if (found.length !== 1) throw unknownSuite(named);
    if (found[0].lane !== target) console.log(`${named} runs in the ${found[0].lane} lane`);
    target = found[0].lane; filterId = found[0].id; filter = undefined;
  }

  let groups;
  const invocationStarted = Date.now();
  if (evidence && (list || ids || ["all", "candidate", "branch", "packet", "affected", "edit", "shard", "full-shard", "full-verify"].includes(target))) {
    throw new Error("--evidence requires an executing exact lane with --suite");
  }
  let sourceBefore, evidenceFd;
  if (evidence) {
    if (!filter && !filterId) throw new Error("--evidence requires --suite or --suite-id");
    const parent = resolve(dirname(evidence));
    const fromRoot = relative(ROOT, parent);
    if (fromRoot === "" || (!isAbsolute(fromRoot) && fromRoot !== ".." && !fromRoot.startsWith("../"))) {
      throw new Error("Evidence report must be outside the worktree");
    }
    sourceBefore = sourceAtHead();
    if (sourceBefore.status) throw new Error("--evidence requires a clean source worktree");
  }
  if (["affected", "branch", "edit", "packet", "candidate", "shard", "full-shard", "full-verify"].includes(target)) {
    if (filter || filterId) throw new UsageError(`${target} already selects suites. For one suite: node tools/run-tests.mjs ${filter || filterId}`);
    if (target === "affected") console.warn("affected is the branch-wide compatibility alias; use edit or packet for local feedback.");
    const changed = target === "edit" ? changedFilesForEdit({ cwd: ROOT })
      : target === "packet" ? changedFilesForPacket({ cwd: ROOT, base: base || process.env.REPFORGE_PACKET_BASE })
      : ["candidate", "shard", "full-shard", "full-verify"].includes(target) ? { base: "HEAD", files: null }
      : changedFilesForTests({ cwd: ROOT, base });
    const selectionBase = changed.base === "HEAD (working tree)" ? "HEAD" : changed.base;
    const plan = target === "candidate"
      ? { mode: "all", entries: Object.entries(SUITES).filter(([lane]) => lane !== "service").flatMap(([lane, suites]) => suites.map((suite) => ({ lane, suite }))), files: [], reasons: ["Complete local candidate gate; service requires its external environment."] }
      : target === "full-verify"
      ? shardPlan(shard, FULL_SUITES, plannedFullSelection(), { only: "tools/capture-ui-screens.mjs" })
      : target === "shard" || target === "full-shard"
      ? shardPlan(shard, target === "full-shard" ? FULL_SUITES : SUITES, target === "full-shard" ? plannedFullSelection() : null)
      : (target === "edit" ? selectEdit : target === "packet" ? selectPacket : selectBranch)(changed.files, { cwd: ROOT, base: selectionBase });
    const selectionDurationMs = Date.now() - invocationStarted;
    console.log(`${target} base: ${changed.base || "unavailable"}`);
    console.log(formatAffected(plan));
    if (target === "candidate") console.log("SKIPPED — external/environment gate: install-transfer service requires service credentials and infrastructure.");
    if (explain) {
      console.log(`Changed files: ${changed.files?.join(", ") || "(none or complete gate)"}`);
      for (const reason of plan.reasons) console.log(`Reason: ${reason}`);
    }
    if (list) {
      for (const { lane, suite } of plan.entries) console.log(`${lane}\tnode ${commandArgs(suite).join(" ")}`);
      return;
    }
    if (!plan.entries.length) return;
    groups = Object.entries(INVENTORY).map(([lane]) => [lane, plan.entries.filter((entry) => entry.lane === lane).map((entry) => entry.suite)]).filter(([, entries]) => entries.length);
    const source = sourceIdentity(ROOT, process.env);
    const preview = await maybeStartLocalPreview(plan.entries, { cwd: ROOT });
    try {
      const reports = await runGroups(groups, { verbose, env: preview?.env || process.env, failFast: failurePolicy ?? !["candidate", "shard", "full-shard", "full-verify"].includes(target), source });
      writeInvocation(target, plan.entries, reports, selectionDurationMs, invocationStarted);
    } finally { preview?.cleanup?.(); }
    return;
  }

  const fullSelection = target === "full-fast" ? plannedFullSelection() : null;
  if (fullSelection && fullSelection.mode !== "all" && !filter && !filterId && !ids) {
    const planned = new Set(fullLaneEntries(fullSelection).filter(({ lane }) => lane === "full-fast").map(({ suite }) => suiteId(suite)));
    if (!planned.size) { console.log("full-fast: the planned full-lane selection runs no pure-Node command."); return; }
    ids = [...planned];
  }
  groups = (target === "all" ? Object.entries(SUITES) : [[target, INVENTORY[target]]]).map(([lane, entries]) => [lane,
    entries.filter((suite) => ids ? ids.includes(suiteId(suite)) : filterId ? suiteId(suite) === filterId
      : !filter || suite.file === filter || suite.file.split("/").at(-1).replace(/\.mjs$/, "") === filter)]);
  const selected = groups.reduce((sum, [, entries]) => sum + entries.length, 0);
  if (ids && (selected !== ids.length || new Set(ids).size !== ids.length)) throw new Error("--suite-ids must resolve uniquely to commands in this lane");
  if (!selected) throw unknownSuite(named);
  if (evidence && selected !== 1) throw new Error("--evidence requires exactly one inventory command; use --suite-id for variants");
  if (list) {
    for (const [lane, entries] of groups) for (const suite of entries) console.log(`${lane}\tnode ${commandArgs(suite).join(" ")}`);
    return;
  }
  const previewEntries = groups.flatMap(([lane, entries]) => entries.map((suite) => ({ lane, suite })));
  const source = sourceIdentity(ROOT, process.env);
  let preview, failure, reports;
  const startedAt = new Date().toISOString();
  try {
    if (evidence) evidenceFd = openSync(evidence, "wx", 0o600);
    preview = await maybeStartLocalPreview(previewEntries, { cwd: ROOT });
    reports = await runGroups(groups, { verbose, env: preview?.env || process.env, failFast: failurePolicy ?? Boolean(filter), source });
  }
  catch (error) { failure = error; throw error; }
  finally {
    try { preview?.cleanup?.(); }
    catch (error) { failure ||= error; }
    if (evidenceFd !== undefined) {
      const after = sourceAtHead();
      const outcome = after.head !== sourceBefore.head || after.tree !== sourceBefore.tree || after.status
        ? "source-changed" : failure || process.exitCode ? "command-failed" : "command-passed";
      writeFileSync(evidenceFd, JSON.stringify({ schemaVersion: 1,
        meaning: "Command execution provenance only; semantic coverage and owner approval require review.",
        root: ROOT, command: ["node", "tools/run-tests.mjs", target, "--suite-id", suiteId(groups.flatMap(([, entries]) => entries)[0])],
        runtime: { node: process.version, platform: process.platform, arch: process.arch },
        startedAt, finishedAt: new Date().toISOString(), sourceBefore, sourceAfter: after,
        execution: reports?.[0]?.results?.[0] || null, outcome,
      }, null, 2) + "\n");
      closeSync(evidenceFd);
      if (outcome !== "command-passed") process.exitCode = 1;
    }
    if (failure) throw failure;
  }
}

/**
 * One CI shard: deterministic from the committed inventory (and, for a targeted
 * full lane, the plan's published selection), so every runner computes the same split.
 */
export function shardPlan({ index, count }, suites = SUITES, selection = null, { only = null } = {}) {
  const targeted = Boolean(selection && selection.mode !== "all");
  const all = (targeted ? fullLaneEntries(selection).filter(({ lane }) => BROWSER_LANES.has(lane)) : browserEntries(suites))
    .filter(({ suite }) => !only || suite.file === only);
  const bins = shardSuites(all, count);
  const { entries, seconds } = bins[index - 1];
  return { mode: "shard", entries, files: [],
    reasons: [`${suites === FULL_SUITES ? `${targeted ? "Targeted full-lane" : "Full-lane"} browser` : "Browser"} shard ${index}/${count}: ${entries.length} of ${all.length} browser command(s), about ${Math.round(seconds)}s measured (heaviest shard ${Math.round(Math.max(...bins.map((bin) => bin.seconds)))}s).`] };
}

/** The selection tools/ci-plan.mjs published for this run's full lane; unset means the complete lane. */
function plannedFullSelection(env = process.env) {
  return env.REPFORGE_FULL_SELECTION ? parseFullSelection(env.REPFORGE_FULL_SELECTION) : null;
}

function sourceAtHead() {
  const git = (args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trimEnd();
  return { head: git(["rev-parse", "HEAD"]), tree: git(["rev-parse", "HEAD^{tree}"]),
    status: git(["status", "--porcelain=v1", "--untracked-files=all"]) };
}

function writeInvocation(scope, entries, reports, selectionDurationMs, started) {
  mkdirSync(join(ROOT, ".ci-results"), { recursive: true });
  writeFileSync(join(ROOT, ".ci-results/invocation.json"), JSON.stringify({
    scope, selectionCount: entries.length,
    selectionByLane: Object.fromEntries(Object.keys(INVENTORY).map((lane) => [lane, entries.filter((entry) => entry.lane === lane).length])),
    selectionDurationMs, executionDurationMs: Date.now() - started - selectionDurationMs,
    failed: reports.reduce((sum, report) => sum + report.failed, 0),
    notRun: entries.length - reports.reduce((sum, report) => sum + report.results.filter((row) => row.initial).length, 0),
  }, null, 2) + "\n");
}

async function runGroups(groups, { verbose, env = process.env, failFast = false, source = null }) {
  let failed = false;
  const reports = [];
  // CI sets REPFORGE_SUITE_CONCURRENCY; without it, and in every fail-fast run, commands run one at a time.
  const slots = suiteSlots(failFast ? 1 : Number(env.REPFORGE_SUITE_CONCURRENCY || 1));
  const start = ([lane, entries]) => runLane(lane, entries, { env, diagnosticReplay: env.REPFORGE_DIAGNOSTIC_REPLAY === "1", verbose, failFast, source, slots });
  const selected = groups.filter(([, entries]) => entries.length);
  // Concurrent lanes share the slots, so they are all queued together.
  const running = slots.limit > 1 ? selected.map(start) : [];
  for (const [index, group] of selected.entries()) {
    const [lane] = group;
    const report = await (running[index] || start(group));
    reports.push(report);
    failed ||= report.failed > 0 || report.notRun > 0;
    if (report.failed) {
      const first = report.results.find((row) => row.status === "failed");
      console.error(`FAILED ${first.command.join(" ")}\nLog: .ci-results/${lane}/${first.id}/initial/output.log\nRerun only this contract:\n  node tools/run-tests.mjs ${lane} --suite-id ${first.id}`);
    }
    if (!running.length && (report.notRun || (failFast && report.failed))) break;
  }
  if (failed) process.exitCode = 1;
  return reports;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error instanceof UsageError ? error.message : error.stack || error); process.exitCode = 1; });
}
