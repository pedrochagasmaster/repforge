#!/usr/bin/env node
/**
 * Strict TypeScript (`--checkJs --strict`) ratchet over handwritten root scripts.
 * Uses `tools/tsconfig.checkjs.json` and the pinned `typescript` package under `test/`.
 *
 *   node tools/check-types.mjs                  exit 1 on new/grown diagnostics or stale baseline entries
 *   node tools/check-types.mjs --prune          drop stale entries and lower counts; never adds or raises
 *   node tools/check-types.mjs --record         write the initial baseline (refuses if entries already exist)
 *   node tools/check-types.mjs --file <path>    print every diagnostic for one file (fast local loop)
 *   node tools/check-types.mjs --optional-env   skip with a note locally if test/node_modules is absent; always required in CI
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const TSCONFIG_PATH = "tools/tsconfig.checkjs.json";
export const TYPE_BASELINE_PATH = "tools/typecheck-baseline.json";
export const LEGACY_TYPECHECK_BASELINE_FILES = Object.freeze([
  "app.js",
  "calibration-gauge.js",
  "effort-calibration.js",
  "exercise-catalog.js",
  "exercise-metrics.js",
  "freeform-import-ui.js",
  "guide-registry.js",
  "history-ui.js",
  "install-policy.js",
  "install-transfer-contract.js",
  "install-transfer.js",
  "landing-ui.js",
  "motion-layer.js",
  "notify.js",
  "posthog-init.js",
  "program-editor.js",
  "program-entry.js",
  "program-import.js",
  "program-review.js",
  "program-transition.js",
  "progress-model.js",
  "progression-engine.js",
  "qr-code.js",
  "rest-timer.js",
  "schedule.js",
  "share-cards.js",
  "shared-setup.js",
  "starting-loads.js",
  "state-schema.js",
  "sw.js",
  "telemetry.js",
  "trainer-documents.js",
  "trainer-relay-contract.js",
  "trainer-relay.js",
  "unsupported-workout-grammar.js",
  "warmup-suggestions.js",
  "why-sheet.js",
  "workout-draft.js",
]);
const BASELINE_COMMENT =
  "Strict TypeScript (--checkJs --strict) baseline for root scripts (tools/check-types.mjs). " +
  "Each entry allows `count` (default 1) occurrences of `code` in `file`. This list may only shrink: " +
  "fix errors and run `node tools/check-types.mjs --prune`. Never add or raise an entry.";

/** Load pinned TypeScript from `test/node_modules`, or null when test deps are not installed. */
export function loadTypeScript(root = ROOT) {
  if (!existsSync(resolve(root, "test/node_modules/typescript/package.json"))) return null;
  return createRequire(resolve(root, "test/package.json"))("typescript");
}

/**
 * Run TypeScript `--checkJs --strict` over `tsconfigPath` (or an explicit file list) and return sorted diagnostics
 * `{ file, line, column, code, message }`.
 */
export function runTypeCheck({ root = ROOT, tsconfigPath = TSCONFIG_PATH, files = null, filterFiles = null, ts = loadTypeScript(root) } = {}) {
  if (!ts) throw new Error("TypeScript is not installed under test/node_modules; run `npm ci --prefix test`");
  const configFile = resolve(root, tsconfigPath);
  const parsed = ts.readConfigFile(configFile, ts.sys.readFile);
  if (parsed.error) throw new Error(ts.flattenDiagnosticMessageText(parsed.error.messageText, "\n"));
  const cfg = ts.parseJsonConfigFileContent(parsed.config, ts.sys, dirname(configFile));
  if (cfg.errors.length) throw new Error(cfg.errors.map((e) => ts.flattenDiagnosticMessageText(e.messageText, "\n")).join("\n"));

  const fileNames = files ? files.map((file) => resolve(root, file)) : cfg.fileNames;
  const program = ts.createProgram({ rootNames: fileNames, options: cfg.options });
  const wanted = filterFiles ? filterFiles.map((file) => resolve(root, file)) : null;
  const targetSet = new Set((wanted || fileNames).map((file) => relative(root, file).replaceAll("\\", "/")));
  const rawDiagnostics = wanted
    ? wanted.flatMap((file) => {
      const sf = program.getSourceFile(file);
      return sf ? ts.getPreEmitDiagnostics(program, sf) : [];
    })
    : ts.getPreEmitDiagnostics(program);
  const diagnostics = [];
  for (const diag of rawDiagnostics) {
    const file = diag.file ? relative(root, diag.file.fileName).replaceAll("\\", "/") : "(global)";
    if (diag.file && !targetSet.has(file)) continue;
    const pos = diag.file && diag.start != null ? diag.file.getLineAndCharacterOfPosition(diag.start) : { line: 0, character: 0 };
    diagnostics.push({
      file,
      line: pos.line + 1,
      column: pos.character + 1,
      code: `TS${diag.code}`,
      message: ts.flattenDiagnosticMessageText(diag.messageText, " "),
    });
  }
  return diagnostics.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column || a.code.localeCompare(b.code));
}

/** Reject baseline files outside the closed legacy list and legacy files with no remaining entries. */
export function checkTypeBaselineFiles(baseline, legacyFiles = LEGACY_TYPECHECK_BASELINE_FILES) {
  const files = new Set((baseline?.entries ?? []).map((entry) => entry.file));
  const legacy = new Set(legacyFiles);
  const errors = [];
  for (const file of files) {
    if (!legacy.has(file)) errors.push(`${file} is not a legacy typecheck baseline file; remove its baseline entries and fix its type errors`);
  }
  for (const file of legacy) {
    if (!files.has(file)) errors.push(`${file} has no typecheck baseline entries; remove it from LEGACY_TYPECHECK_BASELINE_FILES in tools/check-types.mjs`);
  }
  return errors;
}

/** Compare diagnostics against baseline `{ entries: [{ file, code, count = 1 }] }`. Baseline may only shrink. */
export function applyTypeBaseline(diagnostics, baseline, legacyFiles = LEGACY_TYPECHECK_BASELINE_FILES) {
  const contractErrors = checkTypeBaselineFiles(baseline, legacyFiles);
  if (contractErrors.length) throw new Error(contractErrors.join("\n"));
  const entries = baseline?.entries ?? [];
  const groups = new Map();
  for (const diag of diagnostics) {
    const key = `${diag.file}\0${diag.code}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(diag);
  }
  const failures = [], stale = [], used = new Set();
  for (const entry of entries) {
    const key = `${entry.file}\0${entry.code}`;
    const found = groups.get(key)?.length ?? 0;
    const allowed = entry.count ?? 1;
    used.add(key);
    if (found === 0) {
      stale.push({ file: TYPE_BASELINE_PATH, line: 1, code: entry.code,
        message: `baseline entry ${entry.file} ${entry.code} no longer matches anything; run \`node tools/check-types.mjs --prune\`` });
    } else if (found < allowed) {
      stale.push({ file: TYPE_BASELINE_PATH, line: 1, code: entry.code,
        message: `baseline entry ${entry.file} ${entry.code} allows ${allowed} but ${found} remain; lower to ${found} (\`node tools/check-types.mjs --prune\`)` });
    } else if (found > allowed) {
      for (const diag of groups.get(key)) {
        failures.push({ ...diag, message: `${diag.message} [${found} found, baseline allows ${allowed}: fix the new error]` });
      }
    }
  }
  for (const [key, list] of groups) if (!used.has(key)) failures.push(...list);
  return { failures, stale };
}

function baselineEntry(file, code, count) {
  const row = { file, code };
  if (count > 1) row.count = count;
  return row;
}

/** Drop stale entries and lower counts to match current diagnostics. Never adds or raises an entry. */
export function pruneTypeBaseline(diagnostics, baseline) {
  const counts = new Map();
  for (const diag of diagnostics) {
    const key = `${diag.file}\0${diag.code}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const entries = (baseline?.entries ?? []).flatMap((entry) => {
    const found = counts.get(`${entry.file}\0${entry.code}`) ?? 0;
    if (!found) return [];
    return [baselineEntry(entry.file, entry.code, Math.min(entry.count ?? 1, found))];
  });
  return { $comment: baseline?.$comment ?? BASELINE_COMMENT, entries };
}

/** Build the first baseline from current diagnostics; refuses if the existing baseline already has entries. */
export function recordTypeBaseline(diagnostics, existing = { entries: [] }) {
  if ((existing?.entries ?? []).length) {
    throw new Error("typecheck baseline already has entries; fix new errors or run --prune after fixing old ones. The baseline only shrinks");
  }
  const counts = new Map();
  for (const diag of diagnostics) {
    const key = `${diag.file}\0${diag.code}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const entries = [...counts]
    .map(([key, count]) => { const [file, code] = key.split("\0"); return baselineEntry(file, code, count); })
    .sort((a, b) => a.file.localeCompare(b.file) || a.code.localeCompare(b.code));
  return { $comment: BASELINE_COMMENT, entries };
}

const formatDiag = (d) => `${d.file}:${d.line}  ${d.code}  ${d.message}`;

function main(argv) {
  const started = Date.now();
  const baselineFile = resolve(ROOT, TYPE_BASELINE_PATH);
  const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, "utf8")) : { entries: [] };
  const contractErrors = checkTypeBaselineFiles(baseline);
  if (contractErrors.length) {
    for (const error of contractErrors) console.error(`typecheck: ${error}`);
    return 1;
  }
  const ts = loadTypeScript(ROOT);
  if (!ts) {
    if (argv.includes("--optional-env") && !process.env.CI) {
      console.log("typecheck: skipped locally (run `npm ci --prefix test` to enable tsc --checkJs --strict)");
      return 0;
    }
    console.error("typecheck: test/node_modules/typescript is missing; run `npm ci --prefix test`");
    return 1;
  }

  const fileFlag = argv.indexOf("--file");
  if (fileFlag >= 0) {
    const target = argv[fileFlag + 1];
    if (!target) { console.error("typecheck: --file requires a path"); return 1; }
    const diags = runTypeCheck({ root: ROOT, filterFiles: [target], ts });
    for (const d of diags) console.log(formatDiag(d));
    console.log(`typecheck: ${target} has ${diags.length} diagnostic(s) (${Date.now() - started} ms)`);
    return diags.length ? 1 : 0;
  }

  const diagnostics = runTypeCheck({ root: ROOT, ts });

  if (argv.includes("--record")) {
    try {
      const next = recordTypeBaseline(diagnostics, baseline);
      const errors = checkTypeBaselineFiles(next);
      if (errors.length) throw new Error(errors.join("\n"));
      writeFileSync(baselineFile, `${JSON.stringify(next, null, 2)}\n`);
      console.log(`typecheck: recorded ${next.entries.length} entries (${diagnostics.length} diagnostics) in ${Date.now() - started} ms`);
      return 0;
    } catch (error) {
      console.error(`typecheck: ${error.message}`);
      return 1;
    }
  }

  const { failures, stale } = applyTypeBaseline(diagnostics, baseline);
  if (argv.includes("--prune")) {
    const next = pruneTypeBaseline(diagnostics, baseline);
    writeFileSync(baselineFile, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`typecheck: pruned ${stale.length} stale entr${stale.length === 1 ? "y" : "ies"} (${diagnostics.length} diagnostics remain)`);
    const errors = checkTypeBaselineFiles(next);
    for (const error of errors) console.error(`typecheck: ${error}`);
    return errors.length ? 1 : 0;
  }

  for (const item of [...failures, ...stale]) console.error(formatDiag(item));
  if (failures.length || stale.length) {
    console.error(`typecheck: ${failures.length} diagnostic(s) outside baseline, ${stale.length} stale baseline entr${stale.length === 1 ? "y" : "ies"}. ` +
      "Fix the new type errors (or run `node tools/check-types.mjs --prune` after reducing debt). Never raise the baseline.");
    return 1;
  }
  const filesWithDebt = new Set((baseline.entries ?? []).map((e) => e.file)).size;
  console.log(`typecheck: strict checkJs passes (${diagnostics.length} baselined diagnostics across ${filesWithDebt} files, ${Date.now() - started} ms)`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(main(process.argv.slice(2)));
}
