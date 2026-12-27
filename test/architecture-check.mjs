#!/usr/bin/env node
/* Negative controls for tools/check-architecture.mjs: each rule fires on a minimal violating input and stays quiet on
 * a conforming one, and the baseline can only shrink. Synthetic repositories are plain { path: text } maps. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_SOURCE_READERS, CONTRACT_CHECKERS, MANUAL_TOOLS, MEMBER_CONTRACT_SKIPPED, RULES, applyBaseline, createModel, moduleMembers, pruneBaseline, readRepository, recordRule,
  notRun, runContractCheckers, scanSource, uiCatalogReaders }
  from "../tools/check-architecture.mjs";
import { topLevelState } from "../tools/app-coupling.mjs";
import { LEGACY_TYPECHECK_BASELINE_FILES, applyTypeBaseline, checkTypeBaselineFiles, loadTypeScript, pruneTypeBaseline, recordTypeBaseline, runTypeCheck }
  from "../tools/check-types.mjs";
import { freeRevision, moveShell, moveStudio } from "../tools/bump-revisions.mjs";
import { checkAllDocReferences } from "../tools/check-doc-references.mjs";
import { claimErrors, cssErrors } from "../tools/check-inventories.mjs";
import { findSuites } from "../tools/run-tests.mjs";
import { setupWorktree } from "../tools/setup-worktree.mjs";
import { headerComment } from "../tools/usage.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const run = (id, files) => {
  const rule = RULES.find((candidate) => candidate.id === id);
  assert.ok(rule, `rule ${id} exists`);
  return rule.check(createModel(files));
};
const SHELL = {
  "index.html": '<script src="a.js?v=2"></script>\n<script src="b.js"></script>\n<link rel="stylesheet" href="s.css?v=1">',
  "sw.js": 'const CACHE = "repforge-v1";\nconst ASSETS = ["./a.js?v=2", "./b.js", "./s.css?v=1"];',
  "a.js": "", "b.js": "", "s.css": "",
};

test("lexical scan blanks comments, strings, templates and regexes but keeps offsets and string values", () => {
  const source = 'const a = "x//y"; // window.Motion\nconst b = `k_${id}`; /* fetch( */ const r = /"[a-z]/g; c(1 / 2);';
  const { code, strings } = scanSource(source);
  assert.equal(code.length, source.length);
  assert.equal(code.split("\n").length, source.split("\n").length);
  assert.doesNotMatch(code, /Motion|fetch|x\/\/y|\[a-z\]/);
  assert.match(code, /\$\{id\}/, "template expressions stay code");
  assert.match(code, /c\(1 \/ 2\)/, "division is not a regex");
  assert.deepEqual(strings.map((s) => s.value), ["x//y", "k_"]);
});

test("release-inventory: a page script must be precached with its exact URL and every root script must be a page script", () => {
  assert.deepEqual(run("release-inventory", SHELL), []);
  const stale = run("release-inventory", { ...SHELL, "sw.js": 'const CACHE = "repforge-v1";\nconst ASSETS = ["./a.js?v=1", "./b.js", "./s.css?v=1"];' });
  assert.equal(stale.length, 1);
  assert.equal(stale[0].file, "index.html");
  assert.match(stale[0].message, /a\.js\?v=2/);
  const stray = run("release-inventory", { ...SHELL, "c.js": "" });
  assert.deepEqual(stray.map((v) => [v.file, v.match]), [["c.js", "c.js"]]);
  const missing = run("release-inventory", { ...SHELL, "index.html": `${SHELL["index.html"]}\n<script src="gone.js"></script>`,
    "sw.js": 'const CACHE = "repforge-v1";\nconst ASSETS = ["./a.js?v=2", "./b.js", "./s.css?v=1", "./gone.js"];' });
  assert.deepEqual(missing.map((v) => v.match), ["gone.js"]);
  const loadedWorker = run("release-inventory", { ...SHELL, "index.html": `${SHELL["index.html"]}\n<script src="sw.js"></script>`,
    "sw.js": 'const CACHE = "repforge-v1";\nconst ASSETS = ["./a.js?v=2", "./b.js", "./s.css?v=1", "./sw.js"];' });
  assert.deepEqual(loadedWorker.map((v) => v.match), ["sw.js"], "a 'not a page script' entry that index.html loads is stale");
});

test("kg-per-lb-owner: only starting-loads.js contains the exact conversion literal in production code", () => {
  const files = {
    "starting-loads.js": "const KG_PER_LB = 0.45359237;",
    "app.js": 'const { KG_PER_LB } = window.RepForgeStartingLoads;\n' +
      'const other = 0.453592371, text = "0.45359237"; // 0.45359237',
    "test/starting-loads.mjs": "const expected = 0.45359237;",
  };
  assert.deepEqual(run("kg-per-lb-owner", files), []);
  const duplicate = run("kg-per-lb-owner", { ...files, "app.js": "\nconst KG_PER_LB = 0.45359237;" });
  assert.deepEqual(duplicate.map(({ file, line }) => [file, line]), [["app.js", 2]]);
});

test("local-host-owner: only shared-setup.js defines loopback host checks in root and studio scripts", () => {
  const files = {
    "shared-setup.js": 'const isLocalHost = (h) => h === "127.0.0.1" || h === "[::1]" || h === "::1";',
    "app.js": 'const relayLocalHost = () => !!SharedSetup?.isLocalHost?.(location.hostname);\n// "127.0.0.1" /[::1]/',
    "install-transfer.js": 'const url = "http://localhost/";\nconst localHost = (h) => sharedSetup().isLocalHost(h);',
    "studio/studio-boot.js": 'const localHost = () => root.RepForgeSharedSetup.isLocalHost(root.location.hostname);',
    "test/shared-setup-unit.mjs": 'const h = "127.0.0.1";',
  };
  assert.deepEqual(run("local-host-owner", files), []);
  const violations = run("local-host-owner", {
    ...files,
    "app.js": '\nconst re = /^(localhost|127(?:\\.\\d{1,3}){3}|\\[::1\\])$/i;',
    "install-transfer.js": 'const local = host === "127.0.0.1" || host === "::1";',
    "studio/studio-boot.js": 'const ok = ["localhost", "127.0.0.1"].includes(host);',
  });
  assert.deepEqual(violations.map(({ file, line }) => [file, line]), [
    ["app.js", 2],
    ["install-transfer.js", 1],
    ["install-transfer.js", 1],
    ["studio/studio-boot.js", 1],
  ]);
});

test("load-order: a load-time read of a global defined by a later script fires; call-time reads do not", () => {
  const page = (aSource) => ({ ...SHELL, "a.js": aSource, "b.js": "(function (root) { root.RepForgeB = {}; })(this);" });
  const eager = run("load-order", page("(function (root) {\n  const B = root.RepForgeB;\n  root.RepForgeA = { B };\n})(this);"));
  assert.equal(eager.length, 1);
  assert.deepEqual([eager[0].file, eager[0].line, eager[0].match], ["a.js", 2, "RepForgeB"]);
  assert.match(eager[0].message, /b\.js/);
  const factory = run("load-order", page("(function (root, factory) { root.RepForgeA = factory(root); })(this, function (root) {\n  return { b: root.RepForgeB };\n});"));
  assert.deepEqual(factory.map((v) => [v.line, v.match]), [[2, "RepForgeB"]], "a factory argument of the wrapper runs at load");
  const lazy = run("load-order", page([
    "(function (root) {",
    "  function get() { return root.RepForgeB; }",
    "  const arrow = () => root.RepForgeB;",
    "  const obj = { method() { return RepForgeB; } };",
    "  if (root) { root.RepForgeA = { get, arrow, obj }; }",
    "})(typeof globalThis !== 'undefined' ? globalThis : this);",
  ].join("\n")));
  assert.deepEqual(lazy, []);
  const blockRead = run("load-order", page("(function (root) {\n  if (root) { const B = root.RepForgeB; }\n  root.RepForgeA = {};\n})(this);"));
  assert.deepEqual(blockRead.map((v) => v.line), [2], "an if block at load time still runs at load");
  const commented = run("load-order", page("(function (root) {\n  // root.RepForgeB\n  const s = 'RepForgeB';\n  root.RepForgeA = {};\n})(this);"));
  assert.deepEqual(commented, []);
});

test("runtime-doors: Motion, the analytics SDK and @dnd-kit are reached only through their declared doors", () => {
  assert.equal(run("runtime-doors", { ...SHELL, "a.js": "const m = window.Motion;\nm.animate();" }).length, 1);
  assert.equal(run("runtime-doors", { ...SHELL, "a.js": "Motion.animate(el, {});" }).length, 1);
  assert.deepEqual(run("runtime-doors", { ...SHELL, "motion-layer.js": "const m = window.Motion;" }), []);
  assert.deepEqual(run("runtime-doors", { ...SHELL, "a.js": "// window.Motion\nconst s = 'window.posthog';\nconst x = { owner: 'RepForgeDndRuntime' };" }), []);
  assert.deepEqual(run("runtime-doors", { ...SHELL, "telemetry.js": "window.posthog.capture('x');" }).map((v) => v.match), ["posthog"]);
  assert.deepEqual(run("runtime-doors", { ...SHELL, "posthog-init.js": "browser.posthog.init();" }), []);
  const dnd = (body) => run("runtime-doors", { ...SHELL, "session-sheet-ui.js": body });
  assert.deepEqual(dnd("function mountSessionSorting(list) {\n  const D = window.DndKit || window.RepForgeDndRuntime;\n}\nfunction teardownSessionSorting() { window.DndKit = null; }"), []);
  assert.equal(run("runtime-doors", { ...SHELL, "app.js": "function mountSessionSorting() { return window.DndKit; }" }).length, 1);
  assert.deepEqual(dnd("function other() {\n  return window.DndKit;\n}").map((v) => [v.line, v.match]), [[2, "DndKit"]]);
  assert.deepEqual(run("runtime-doors", { ...SHELL, "program-editor.js": "const D = window.DndKit;" }), []);
  assert.equal(run("runtime-doors", { ...SHELL, "history-ui.js": "const D = root.RepForgeDndRuntime;" }).length, 1);
});

test("storage-key-ownership: a storage name literal outside its owner fires; owners, comments and copy do not", () => {
  const fired = run("storage-key-ownership", { ...SHELL, "app.js": 'localStorage.getItem("repforge_v1");\nlocalStorage.getItem(`repforge_draft_v1:${id}`);' });
  assert.deepEqual(fired.map((v) => [v.line, v.match]), [[1, "repforge_v1"], [2, "repforge_draft_v1"]]);
  assert.match(fired[0].message, /durable-state\.js/);
  assert.deepEqual(run("storage-key-ownership", { ...SHELL, "durable-state.js": 'const KEY = "repforge_v1"; const LOCK = "repforge:state-write";' }), []);
  assert.deepEqual(run("storage-key-ownership", { ...SHELL, "app.js": '// "repforge_v1"\nconst x = 1;', "i18n.js": 'const EN = { a: "the repforge_setup_v1 cookie" };' }), []);
  const unknown = run("storage-key-ownership", { ...SHELL, "app.js": 'localStorage.setItem("repforge_brand_new_v1", "1");' });
  assert.deepEqual(unknown.map((v) => v.match), ["repforge_brand_new_v1"]);
  assert.match(unknown[0].message, /owner table/);
  assert.deepEqual(run("storage-key-ownership", { ...SHELL, "app.js": 'navigator.locks.request("repforge:draft-write", f);' }).map((v) => v.match), ["repforge:draft-write"]);
});

test("layer-purity: a layer 0 or 1 module that touches a platform API fires; injected hosts and the root expression do not", () => {
  const module = (body) => `(function (root) {\n${body}\n  root.RepForgeExerciseMetrics = {};\n})(typeof window !== "undefined" ? window : this);`;
  assert.deepEqual(run("layer-purity", { ...SHELL, "exercise-metrics.js": module("  const f = (deps) => deps.fetch(url) && host.document;") }), []);
  assert.deepEqual(run("layer-purity", { ...SHELL, "exercise-metrics.js": module("  function wrap(document) { return document.kind; }\n  const options = { navigator: null, fetch: null };") }), [],
    "a parameter or object key named like a platform global is not the global");
  const fired = run("layer-purity", { ...SHELL, "exercise-metrics.js": module("  const a = document.body;\n  fetch(url);\n  window.alert(1);\n  root.localStorage.getItem('x');") });
  assert.deepEqual(fired.map((v) => [v.line, v.match]), [[2, "document"], [3, "fetch("], [4, "window."], [5, "localStorage"]]);
  assert.deepEqual(run("layer-purity", { ...SHELL, "app.js": "document.body;" }), [], "the coordinator is not a layer 0 or 1 module");
});

test("test-seams: an assigned seam must be in the manifest and read somewhere; a manifest seam must still exist", () => {
  const manifest = (seams) => JSON.stringify({ seams });
  const base = { ...SHELL, "app.js": "window.__repforgeFoo = () => 1;" };
  assert.deepEqual(run("test-seams", { ...base, "tools/test-seams.json": manifest([{ name: "__repforgeFoo", file: "app.js" }]),
    "test/foo.mjs": "await page.evaluate(() => window.__repforgeFoo());" }), []);
  const unlisted = run("test-seams", { ...base, "tools/test-seams.json": manifest([]), "test/foo.mjs": "window.__repforgeFoo()" });
  assert.deepEqual(unlisted.map((v) => [v.file, v.match]), [["app.js", "__repforgeFoo"]]);
  assert.match(unlisted[0].message, /node tools\/check-architecture\.mjs --seams/, "the fix command is named");
  const unread = run("test-seams", { ...base, "tools/test-seams.json": manifest([{ name: "__repforgeFoo", file: "app.js" }]) });
  assert.deepEqual(unread.map((v) => [v.file, v.match]), [["app.js", "__repforgeFoo"]]);
  assert.match(unread[0].message, /no reader/);
  assert.deepEqual(run("test-seams", { ...SHELL, "app.js": "window.__repforgeFoo = () => 1;\nasync function use() { return window.__repforgeFoo(); }",
    "tools/test-seams.json": manifest([{ name: "__repforgeFoo", file: "app.js" }]) }), [],
    "a production read in the defining file, apart from the assignment, is a consumer");
  assert.deepEqual(run("test-seams", { ...SHELL, "app.js": "// window.__repforgeFoo() is for tests\nwindow.__repforgeFoo = () => 1;\nconst s = '__repforgeFoo';",
    "tools/test-seams.json": manifest([{ name: "__repforgeFoo", file: "app.js" }]) }).map((v) => v.match), ["__repforgeFoo"],
    "a comment or a string in the defining file is not a reader");
  const gone = run("test-seams", { ...SHELL, "app.js": "", "tools/test-seams.json": manifest([{ name: "__repforgeFoo", file: "app.js" }]) });
  assert.deepEqual(gone.map((v) => [v.file, v.match]), [["tools/test-seams.json", "__repforgeFoo"]]);
  assert.match(gone[0].message, /node tools\/check-architecture\.mjs --seams/);
  assert.deepEqual(run("test-seams", { ...SHELL, "app.js": 'Object.defineProperty(window, "__repforgeBar", { get });',
    "tools/test-seams.json": manifest([]), "test/bar.mjs": "__repforgeBar" }).map((v) => v.match), ["__repforgeBar"]);
});

test("agent-prose-budget: AGENTS.md stays within byte budget and pruned agent prose trees stay deleted", () => {
  assert.deepEqual(run("agent-prose-budget", { ...SHELL, "AGENTS.md": "# Taurifer\nMinimal.\n" }), []);
  const bloated = run("agent-prose-budget", { ...SHELL, "AGENTS.md": "x".repeat(3000) });
  assert.deepEqual(bloated.map((v) => [v.file, v.match]), [["AGENTS.md", "AGENTS.md-size"]]);
  const resurrected = run("agent-prose-budget", {
    ...SHELL,
    "CLAUDE.md": "dup",
    ".agents/skills/foo/SKILL.md": "skill",
    "docs/agents/hard-rules.md": "prose",
  });
  assert.deepEqual(resurrected.map((v) => v.file), [".agents/skills/foo/SKILL.md", "CLAUDE.md", "docs/agents/hard-rules.md"]);
});

test("draft-assignment-point: app.js assigns the active draft only inside setActiveWorkoutDraft", () => {
  const app = readFileSync(`${ROOT}app.js`, "utf8");
  assert.deepEqual(run("draft-assignment-point", { "app.js": app }), []);
  const stray = run("draft-assignment-point", { "app.js": `${app}\nfunction adoptElsewhere(d){activeWorkoutDraft=d;activeWorkoutDraftRaw ??= "x"}\n` });
  assert.deepEqual(stray.map((v) => v.match), ["activeWorkoutDraft", "activeWorkoutDraftRaw"]);
  assert.ok(stray.every((v) => v.line > app.split("\n").length));
  const quiet = run("draft-assignment-point", { "app.js": `${app}\n// activeWorkoutDraft=null\nconst same=activeWorkoutDraft===null,s="activeWorkoutDraft=1";\n` });
  assert.deepEqual(quiet, [], "comments, strings and comparisons are not assignments");
  const missing = run("draft-assignment-point", { "app.js": "let activeWorkoutDraft=null,activeWorkoutDraftRaw=null;\n" });
  assert.deepEqual(missing.map((v) => v.match), ["setActiveWorkoutDraft"]);
});

test("no-draft-mirror-collections: app.js forbids top-level collections mirroring draft fields", () => {
  const app = readFileSync(`${ROOT}app.js`, "utf8");
  assert.deepEqual(run("no-draft-mirror-collections", { "app.js": app }), []);
  const retired = run("no-draft-mirror-collections", {
    "app.js": "const committed = new Set();\nconst skipped = new Set();\nconst substituted = new Map();\n",
  });
  assert.deepEqual(retired.map((v) => v.match), ["committed", "skipped", "substituted"]);
  const renamed = run("no-draft-mirror-collections", {
    "app.js": [
      "const doneMirror = new Set();",
      "const warmMirror = new Set();",
      "const subMirror = new Map();",
      "function syncDraft(d) { doneMirror.clear(); (d.__done || []).forEach(k => doneMirror.add(k)); }",
      "function syncProjection() { const p = workoutDraftProjection(); warmMirror.add(p.__warm[0]); }",
      "function hydrateDraftCollections(d) { subMirror.set('a', 'b'); }",
    ].join("\n"),
  });
  assert.deepEqual(renamed.map((v) => v.match), ["doneMirror", "warmMirror", "subMirror"]);
  const quiet = run("no-draft-mirror-collections", {
    "app.js": [
      "// const committed = new Set();",
      'const s = "const skipped = new Set();";',
      "const uiCache = new Map();",
      "function localOnly(d) {",
      "  const committed = new Set(d.__done || []);",
      "  const uiCache = new Map();",
      "  uiCache.set('k', d.__done);",
      "  return committed;",
      "}",
      "function rememberUi(id, v) { uiCache.set(id, v); }",
    ].join("\n"),
  });
  assert.deepEqual(quiet, [], "comments, strings, local shadows, and non-draft UI caches stay quiet");
});

test("draft-store-owner: app.js may not mutate the DraftV2 checkpoint or recovery key, and durable-state.js may not call bare workoutDraftFault", () => {
  const app = readFileSync(`${ROOT}app.js`, "utf8"), durable = readFileSync(`${ROOT}durable-state.js`, "utf8");
  assert.deepEqual(run("draft-store-owner", { "app.js": app, "durable-state.js": durable }), []);
  const fired = run("draft-store-owner", { "app.js": `${app}\nasync function legacyCheckpointMutation(){\n  DraftStore.writeV2Checkpoint({});\n}\n`, "durable-state.js": durable });
  assert.equal(fired.length, 1);
  assert.match(fired[0].message, /app\.js still mutates DraftV2 checkpoint state/);
  const recoveryById = run("draft-store-owner", { "app.js": `${app}\nlocalStorage.setItem(DRAFT_RECOVERY, "{}");\n`, "durable-state.js": durable });
  assert.equal(recoveryById.length, 1);
  assert.equal(recoveryById[0].file, "app.js");
  assert.match(recoveryById[0].message, /DRAFT_RECOVERY/);
  const recoveryByProp = run("draft-store-owner", { "app.js": `${app}\nlocalStorage.setItem(DurableState.DRAFT_RECOVERY, "{}");\n`, "durable-state.js": durable });
  assert.equal(recoveryByProp.length, 1);
  assert.match(recoveryByProp[0].message, /DRAFT_RECOVERY/);
  const recoveryByLiteral = run("draft-store-owner", { "app.js": `${app}\nlocalStorage.setItem("repforge_draft_v1:recovery", "{}");\n`, "durable-state.js": durable });
  assert.equal(recoveryByLiteral.length, 1);
  assert.match(recoveryByLiteral[0].message, /DRAFT_RECOVERY/);
  assert.deepEqual(run("draft-store-owner", {
    "app.js": `${app}\n// localStorage.setItem(DRAFT_RECOVERY, "{}");\nDraftStore.retainRecovery(raw, "reason");\n`,
    "durable-state.js": durable,
  }), [], "forwarding through DraftStore.retainRecovery and comments stay quiet");
  const bareFault = run("draft-store-owner", { "app.js": app, "durable-state.js": `${durable}\nif (workoutDraftFault("before-canonical-write")) return;\n` });
  assert.equal(bareFault.length, 1);
  assert.equal(bareFault[0].file, "durable-state.js");
  assert.match(bareFault[0].message, /workoutDraftFault/);
  assert.deepEqual(run("draft-store-owner", {
    "app.js": app,
    "durable-state.js": `${durable}\n// workoutDraftFault("comment")\nconst s = "workoutDraftFault(string)";\nif (host?.workoutDraftFault("before-canonical-write")) return;\n`,
  }), [], "host property call, comments and strings stay quiet");
});

test("draft-store-owner: durable-state.js owns change rebase without a host callback", () => {
  const app = readFileSync(`${ROOT}app.js`, "utf8"), durable = readFileSync(`${ROOT}durable-state.js`, "utf8");
  const fired = run("draft-store-owner", {
    "app.js": app,
    "durable-state.js": `${durable}\nfunction legacyRebase(base, proposal, target) {\n  return hostFunction ( 'rebaseStateChange' )(base, proposal, target);\n}\n`,
  });
  assert.deepEqual(fired.map(v => v.file), ["durable-state.js"]);
  assert.match(fired[0].message, /rebaseStateChange/);
  assert.deepEqual(run("draft-store-owner", {
    "app.js": app,
    "durable-state.js": `${durable}\n// hostFunction("rebaseStateChange")\n`,
  }), []);
});

test("app-top-level-state: counts declarations without mistaking local or literal text for state", () => {
  const id = "app-top-level-state";
  const source = `let a = 1, b = 2;
    let { x, y: renamed } = value;
    const bag = {};
    // let comment = 1;
    /* let block = 2; */
    const text = "let quoted = 1;";
    const template = ` + "`let template = 1;`" + `;
    function local() { let inner = 0; return inner; }
    for (let i = 0; i < 2; i++) { let nested = i; }
  `;
  assert.deepEqual(topLevelState(source), { lets: [{ line: 1 }, { line: 2 }], stateNames: 5 });
  assert.deepEqual(run(id, { "app.js": source }).map((v) => v.line), [1, 2]);
  assert.deepEqual(run(id, { "other.js": "let ignored = 0;" }), []);
});

test("app-top-level-state: current coordinator passes, growth fails and shrinkage requires pruning", () => {
  const id = "app-top-level-state";
  const source = readFileSync(join(ROOT, "app.js"), "utf8");
  const baseline = JSON.parse(readFileSync(join(ROOT, "tools/architecture-baseline.json"), "utf8"));
  const entries = { rules: { [id]: baseline.rules[id] } };
  const check = (text) => run(id, { "app.js": text });
  const current = check(source);
  assert.deepEqual(applyBaseline(current, entries), { failures: [], stale: [] });
  const counts = topLevelState(source);
  assert.equal(current.length, counts.lets.length);
  const grown = check(`${source}\nlet additionalState = 0;\n`);
  assert.ok(applyBaseline(grown, entries).failures.length > 0);
  const unchanged = check(`${source}\n// let comment;\nconst text = "let string;";\nfunction local() { let binding; }\n`);
  assert.deepEqual(applyBaseline(unchanged, entries), { failures: [], stale: [] });
  const firstLine = counts.lets[0].line;
  const lines = source.split("\n");
  lines[firstLine - 1] = lines[firstLine - 1].replace(/\blet\b/, "const");
  const smaller = check(lines.join("\n"));
  assert.equal(smaller.length, current.length - 1);
  assert.equal(applyBaseline(smaller, entries).stale.length, 1);
  const pruned = pruneBaseline(smaller, entries);
  assert.deepEqual(applyBaseline(smaller, pruned), { failures: [], stale: [] });
  assert.ok(applyBaseline(current, pruned).failures.length > 0);
  assert.throws(() => recordRule(id, grown, entries, "reason"), /already has a baseline/);
});

test("fixed-sleeps: a test file may not wait a fixed time beyond its baseline; observable-state waits and zero-delay yields do not count", () => {
  const sleeps = (body, file = "test/x.mjs") => run("fixed-sleeps", { ...SHELL, [file]: body });
  assert.deepEqual(sleeps("await page.waitForFunction(() => window.ready);\nawait expectVisible(page, '#a');"), []);
  const fired = sleeps("await page.waitForTimeout(300);\nawait page.waitForTimeout(50);");
  assert.deepEqual(fired.map((v) => [v.file, v.line, v.match]), [["test/x.mjs", 1, "fixed sleep"], ["test/x.mjs", 2, "fixed sleep"]]);
  assert.match(fired[0].message, /test\/browser\.mjs/, "the message names the helpers");
  assert.match(fired[0].message, /no arbitrary sleeps/);
  const promised = sleeps("await new Promise((r) => setTimeout(r, 200));\nawait new Promise(resolve=>setTimeout(resolve,400));\nawait new Promise((resolve) => { setTimeout(resolve, ms); });");
  assert.deepEqual(promised.map((v) => v.line), [1, 2, 3], "a promise whose resolver goes straight to setTimeout is a sleep");
  assert.deepEqual(sleeps("await new Promise((resolve) => setTimeout(resolve, 0));\nawait new Promise((r) => setTimeout(r, 0));"), [], "a zero-delay yield is not a guess about timing");
  assert.deepEqual(sleeps("const deadline = new Promise((_, reject) => setTimeout(() => reject(new Error('x')), 5000));\nconst t = setTimeout(stop, 2000);\nwindow.setTimeout = (fn) => fn();"), [],
    "a deadline, a timer and a stub are not sleeps");
  assert.deepEqual(sleeps("// await page.waitForTimeout(300)\nconst s = 'new Promise((r) => setTimeout(r, 200))';"), [], "comments and strings do not count");
  const helper = sleeps("const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));\nawait wait(100);\nawait wait(200);");
  assert.deepEqual(helper.map((v) => v.line), [1, 2, 3], "a local sleep helper counts at its definition and at every call");
  const declared = sleeps("function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }\nawait sleep(5);");
  assert.deepEqual(declared.map((v) => v.line), [1, 2]);
  const timers = sleeps("import { setTimeout as pause } from 'node:timers/promises';\nawait pause(100);");
  assert.deepEqual(timers.map((v) => v.line), [2], "the promise form of node:timers counts at each call");
  assert.deepEqual(sleeps("await page.waitForTimeout(10);", "test/browser.mjs"), [], "test/browser.mjs owns the sanctioned waiting helpers");
  assert.deepEqual(sleeps("await page.waitForTimeout(10);", "tools/local-preview.mjs"), [], "only test files are in scope");
  assert.equal(sleeps("await page.waitForTimeout(10);", "studio/test/x.test.mjs").length, 1, "every test directory is in scope");
  // The baseline counts per file: growth fails, an equal count passes, a smaller count makes the entry stale.
  const entry = (count) => ({ rules: { "fixed-sleeps": [{ file: "test/x.mjs", match: "fixed sleep", count, reason: "r" }] } });
  const found = sleeps("await page.waitForTimeout(1);\nawait page.waitForTimeout(2);");
  assert.deepEqual(applyBaseline(found, entry(2)), { failures: [], stale: [] });
  assert.equal(applyBaseline([...found, ...sleeps("await page.waitForTimeout(3);")], entry(2)).failures.length, 3);
  assert.equal(applyBaseline(found.slice(0, 1), entry(2)).stale.length, 1);
  const clock = (predicate) => run("fixed-sleeps", { "test/a.mjs": `await page.waitForFunction(${predicate});` }).length;
  assert.equal(clock("(at) => Date.now() >= at, soon"), 1, "waiting for the clock to reach a time is a sleep");
  assert.equal(clock("(start) => performance.now() - start > 300, begun"), 1);
  assert.equal(clock("(at) => document.body.dataset.ready && Date.now() >= at, soon"), 0, "a predicate that also reads the page is not");
  assert.equal(clock("() => window.__ticks > 2"), 0);
});

test("app-source-scraping: coordinator and layer 3 source reads require a listed reason", () => {
  const reads = (body, file = "test/x.mjs") => run("app-source-scraping", { ...SHELL, [file]: body });
  const fired = reads('const app = readFileSync(join(ROOT, "app.js"), "utf8");\nconst again = readFileSync(new URL("../app.js", import.meta.url), "utf8");');
  assert.deepEqual(fired.map((v) => [v.file, v.line, v.match]), [["test/x.mjs", 1, "app.js source"], ["test/x.mjs", 2, "app.js source"]]);
  assert.match(fired[0].message, /test behavior through a tested module's interface/);
  assert.equal(reads("const app = read('app.js');").length, 1, "a local read helper counts");
  assert.equal(reads("const old = execFileSync('git', ['show', `${base}:app.js`]);").length, 1, "git show of a revision counts");
  assert.equal(reads("const files = ['app.js', 'styles.css'].map((f) => readFileSync(join(ROOT, f), 'utf8'));").length, 1, "a list of files read in one statement counts");
  assert.deepEqual(reads('["app.js"].map(file => readFileSync(file, "utf8"));').map(v => v.match), ["app.js source"],
    "an inline file list read by its callback counts");
  assert.deepEqual(reads('["app.js"].map(file => scriptName(file)); readFileSync("index.html");'), [],
    "an unrelated read after an inline file list does not count");
  assert.equal(reads("const files = ['app.js', 'index.html'];\nconst offenders = files.filter((f) => readFileSync(f, 'utf8').includes('x'));").length, 1, "a list read by the next statement counts");
  assert.deepEqual(reads("if (pathname === '/app.js') response.end(readFileSync(old));"), [], "a URL path is not a file read");
  assert.deepEqual(reads("const loaded = ['app.js', 'sw.js'];\nassert.ok(loaded.includes('app.js'));\nconst text = readFileSync(join(ROOT, 'index.html'));"), [],
    "naming app.js without reading it is not a read");
  assert.deepEqual(reads("// readFileSync('app.js')\nconst s = \"readFileSync('app.js')\";"), [], "comments and strings do not count");
  assert.deepEqual(reads('const app = readFileSync("app.js");', "tools/app-runtime-harness.mjs"), [], "a listed reader may read");
  assert.deepEqual(reads('const app = readFileSync("app.js");', "README.md"), [], "only test and tool code is in scope");
  assert.deepEqual(reads([
    'const landing = readFileSync(new URL("../landing-ui.js", import.meta.url), "utf8");',
    'const modules = ["history-ui.js", "progress-model.js"].map(file => readSource(file));',
    'const list = ["freeform-import-ui.js"];',
    'const ui = list.map(file => readFileSync(file));',
    'const old = execFileSync("git", ["show", `${base}:program-editor.js`]);',
  ].join("\n"))
    .map(v => [v.line, v.match]), [[1, "landing-ui.js source"], [2, "history-ui.js source"], [3, "freeform-import-ui.js source"], [5, "program-editor.js source"]]);
  assert.deepEqual(reads('loadRootScripts(["motion-layer.js"]); const fixture = readFileSync("motion-layer.fixture.js");'), []);
  assert.deepEqual(reads('evalModule(read("fixture.js"), { filename: "motion-layer.js" });'), []);
  assert.deepEqual(reads('const ui = read("landing-ui.js");', "tools/app-runtime-harness.mjs")
    .map(v => v.match).sort(), ["landing-ui.js source", "tools/app-runtime-harness.mjs"]);
  assert.deepEqual(reads('const src = read("app.js") + read("motion-layer.js");', "test/architecture-check.mjs"), []);
  const missingUiRead = reads('const src = read("app.js");', "test/architecture-check.mjs");
  assert.equal(missingUiRead.length, 1);
  assert.match(missingUiRead[0].message, /motion-layer\.js.*remove the entry/);
  const gone = run("app-source-scraping", { ...SHELL, "tools/app-runtime-harness.mjs": "export const x = 1;" });
  assert.deepEqual(gone.map((v) => [v.file, v.match]), [["tools/check-architecture.mjs", "tools/app-runtime-harness.mjs"]], "an allowed-table row whose file no longer reads app.js is stale");
  assert.match(gone[0].message, /remove the entry/);
  assert.ok([...APP_SOURCE_READERS.values()].every((reason) => reason.length > 20), "every allowed reader has a reason");
});

test("UI catalog readers follow literal and dynamic keys across modules and exclude the proof's own references", () => {
  const model = createModel({
    "app.js": 't("focus.literal"); t(`focus.cue.${move}`); // t("focus.comment")',
    "history-ui.js": 't(`focus.evidence.target${kind}`);',
    "landing-ui.js": 't("focus.retired");',
    "index.html": '<!-- <p data-i18n="focus.comment"> --><p data-i18n="focus.markup">',
  });
  const keys = ["focus.literal", "focus.cue.up", "focus.evidence.target", "focus.markup", "focus.retired", "focus.comment"];
  assert.deepEqual(uiCatalogReaders(keys, { excluding: "landing-ui.js", model }), keys.slice(0, 4));
});

test("motion layer owns named local springs and leaves acknowledgement and navigation to CSS", () => {
  const enforce = source => run("motion-layer-contract", { "motion-layer.js": source }).map(v => v.match);
  const wheel = "function wheelSpring(spring) { return spring.stiffness; }";
  const callers = ["animateIndicator", "animateCoordinates", "animatePush", "trackEdgeSwipe", "mountWheel"]
    .map(name => `function ${name}() { return VOCABULARY.rise; }`);
  const readers = ["function pressReleaseCurve() { return VOCABULARY.pressRelease; }", ...callers].join("\n");
  for (const declaration of ['const VOCABULARY = { rise: { type: "spring", stiffness: 600 } };',
    'let VOCABULARY\n = { rise: { type: "spring", stiffness: 600 } };']) {
    const clean = `${declaration}\n${readers}\nfunction animateSlot() { return VOCABULARY.rise; }\n// fetch("runtime");`;
    assert.deepEqual(enforce(`${clean}\n${wheel}\nconst intro = "scale(0.9, 1)";`), []);
    assert.deepEqual(enforce(clean), ["wheelSpring"], "the wheel must have a spring reader");
    for (const scale of ["0.8, 0.8", "1, .8"]) {
      assert.deepEqual(enforce(`${clean}\n${wheel}\nconst intro = "scale(${scale})";`), ["entry motion"],
        "the entry scale must meet the minimum on both axes");
    }
  }
  assert.deepEqual(enforce([
    readers,
    wheel,
    'fetch("https://example.com/motion.js");',
    'animateLedger();',
    'const extra = { type: "spring" };',
    'const spring = { damping: 20 };',
    'const options = { ease: "easeIn" };',
    'const intro = "scale(0.8)";',
    'const surface = ".toast";',
    'function animateSlot() { return { duration: 1 }; }',
  ].join("\n")), ["integration boundary", "integration boundary", "inline spring", "spring parameter",
    "entry motion", "entry motion", "CSS-owned surface", "animateSlot"]);
});

test("motion callers preserve CSS finish timing and the editor's drag boundary", () => {
  const files = {
    "app.js": 'window.RepForgeMotion.reducedMotion(); // element.style.setProperty("--i", 1);',
    "program-editor.js": 'root.RepForgeMotion?.animateExerciseReorder(rows, before);',
  };
  assert.deepEqual(run("motion-caller-contract", files), []);
  assert.deepEqual(run("motion-caller-contract", {
    "app.js": files["app.js"] + '\nfigure.style.setProperty("--i", 1);',
    "program-editor.js": 'element.setPointerCapture(id);',
  }).map(v => v.match), ["summary staging", "Motion caller", "manual exercise drag"]);
  assert.deepEqual(run("motion-caller-contract", {
    "session-summary-ui.js": 'figure.classList.add("is-played");',
  }).map(v => v.match), ["summary staging"]);
});

test("tool-inventory: a tools/ or scripts/ module is scheduled, called, or a listed manual tool", () => {
  const inventory = (files) => run("tool-inventory", { ...SHELL, ...files });
  assert.deepEqual(inventory({ "tools/orphan.mjs": "export const x = 1;" }).map((v) => [v.file, v.match]), [["tools/orphan.mjs", "no known caller"]]);
  const message = inventory({ "tools/orphan.mjs": "" })[0].message;
  assert.match(message, /suites\.mjs/);
  assert.match(message, /MANUAL_TOOLS/);
  assert.deepEqual(inventory({ "scripts/orphan.mjs": "" }).map((v) => v.file), ["scripts/orphan.mjs"], "scripts/ is in scope");
  assert.deepEqual(inventory({ "tools/a.mjs": "", "test/suites.mjs": 's("tools/a.mjs", [], {});' }), [], "scheduled in test/suites.mjs");
  assert.deepEqual(inventory({ "tools/a.mjs": "", "tools/b.mjs": 'import { x } from "./a.mjs";', "test/suites.mjs": 's("tools/b.mjs");' }), [], "imported by a scheduled tool");
  assert.deepEqual(inventory({ "tools/a.mjs": "", "test/t.mjs": 'execFileSync(process.execPath, ["tools/a.mjs"]);' }), [], "spawned by a test");
  assert.deepEqual(inventory({ "tools/a.mjs": "", ".github/workflows/ci.yml": "      - run: node tools/a.mjs --check" }), [], "invoked by a workflow");
  assert.deepEqual(inventory({ "tools/a.mjs": "", ".github/workflows/ci.yml": "      # node tools/a.mjs is mentioned here" }).map((v) => v.file), ["tools/a.mjs"], "a comment in a workflow is not a call");
  assert.deepEqual(inventory({ "tools/a.mjs": "", "tools/sibling-a.mjs": "", "tools/b.mjs": 'import "./sibling-a.mjs";', "test/suites.mjs": 's("tools/b.mjs");', "docs/x.md": "run tools/a.mjs" }).map((v) => v.file),
    ["tools/a.mjs"],
    "a similarly named tool and a document are not callers");
  assert.deepEqual(inventory({ "tools/a.mjs": '// "tools/a.mjs"\nconst me = "a.mjs";' }).map((v) => v.file), ["tools/a.mjs"], "a tool does not call itself");
  assert.deepEqual(inventory({ "tools/a.mjs": "", "tools/check-architecture.mjs": 'const t = "tools/a.mjs";', "test/architecture-check.mjs": 'const t = "tools/a.mjs";',
    "test/suites.mjs": 's("tools/check-architecture.mjs");' }).map((v) => v.file),
    ["tools/a.mjs"], "the checker and its test name tools in tables; that is not a call");
  assert.deepEqual(inventory({ "tools/a.mjs": "", "tools/ui-screens/gen.generated.mjs": '// GENERATED by tools/a.mjs\nexport const generator = "tools/a.mjs";' }).map((v) => v.file),
    ["tools/a.mjs"], "a generated file naming its generator is provenance, not a call");
  assert.deepEqual(inventory({ [CONTRACT_CHECKERS[0].file]: "" }), [], "a contract checker the checker runs is scheduled");
  const [manual] = [...MANUAL_TOOLS.keys()];
  assert.deepEqual(inventory({ [manual]: "" }), [], "a listed manual tool needs no caller");
  const stale = inventory({ [manual]: "", "tools/user.mjs": `import "./${manual.split("/").pop()}";`, "test/suites.mjs": 's("tools/user.mjs");' });
  assert.deepEqual(stale.map((v) => [v.file, v.match]), [["tools/check-architecture.mjs", manual]], "a manual tool that now has a caller leaves the table");
  assert.match(stale[0].message, /remove the entry/);
  assert.ok([...MANUAL_TOOLS.values()].every((row) => row.reason.length > 10 && row.user.length > 5), "every manual tool says why it is manual and who runs it");
  assert.equal(inventory({}).filter((v) => v.match === "no known caller").length, 0);
});

test("contract checkers: each runs once, a failure shows the checker's own output, and a pass is quiet", async () => {
  const dir = mkdtempSync(join(tmpdir(), "architecture-contracts-"));
  try {
    writeFileSync(join(dir, "good.mjs"), 'console.log("pass: all good");');
    writeFileSync(join(dir, "bad.mjs"), 'console.error("FAIL: the doc says X, the code says Y"); process.exit(1);');
    writeFileSync(join(dir, "args.mjs"), 'process.exit(process.argv.includes("--check") ? 0 : 1);');
    const checkers = [{ file: "good.mjs", args: [] }, { file: "bad.mjs", args: [] }, { file: "args.mjs", args: ["--check"] }, { file: "missing.mjs", args: [] }];
    for (const sideBySide of [true, false]) {
      const results = await runContractCheckers(dir, checkers, sideBySide);
      assert.deepEqual(results.map((r) => [r.file, r.ok]), [["good.mjs", true], ["bad.mjs", false], ["args.mjs", true], ["missing.mjs", false]]);
      assert.match(results[1].output, /FAIL: the doc says X, the code says Y/, "the checker's own output survives");
      assert.match(results[3].output, /missing\.mjs/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(new Set(CONTRACT_CHECKERS.map((c) => c.file)).size, CONTRACT_CHECKERS.length, "no checker runs twice");
});

test("a check that could not run says so on its own line, and is not counted as a pass", () => {
  assert.equal(notRun({ output: "not run: strict type check of app.js, because the test packages are not installed" }), "strict type check of app.js, because the test packages are not installed");
  assert.equal(notRun({ output: "typecheck: app.js adds no type error" }), null);
});

test("doc references: an installed-packages folder is not a missing file, a missing file still is", () => {
  const dir = mkdtempSync(join(tmpdir(), "doc-references-"));
  try {
    writeFileSync(join(dir, "README.md"), "Installed in `test/node_modules`; read `docs/gone.md`.\n");
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["add", "README.md"], { cwd: dir });
    assert.deepEqual(checkAllDocReferences(dir).problems, ["README.md:1 → docs/gone.md"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("setup-worktree: one install per lockfile, linked; a real folder is kept and a borrowed link replaced", () => {
  const dir = mkdtempSync(join(tmpdir(), "setup-worktree-"));
  try {
    const root = join(dir, "checkout"), shared = join(dir, "cache", "abc", "node_modules"), target = join(root, "test", "node_modules");
    mkdirSync(join(root, "test"), { recursive: true });
    for (const file of ["package.json", "package-lock.json"]) writeFileSync(join(root, "test", file), "{}");
    let installs = 0;
    const install = (cwd) => { installs++; mkdirSync(join(cwd, "node_modules")); };
    assert.equal(setupWorktree({ root, shared, install }), "linked");
    assert.equal(readlinkSync(target), shared);
    assert.equal(statSync(shared).mode & 0o222, 0, "nothing writes into the packages every worktree uses");
    assert.equal(setupWorktree({ root, shared, install }), "already linked");
    rmSync(target); symlinkSync(join(dir, "another-worktree"), target);
    assert.equal(setupWorktree({ root, shared, install }), "linked", "a link to another worktree is replaced");
    assert.equal(readlinkSync(target), shared);
    rmSync(target); mkdirSync(target);
    assert.equal(setupWorktree({ root, shared, install }), "kept");
    assert.equal(installs, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("bump-revisions: the number is free of every other branch, and moves the page, the precache and the trainer site together", () => {
  assert.equal(freeRevision({ main: 936, own: 936, others: [] }), 937);
  assert.equal(freeRevision({ main: 936, own: 938, others: [937] }), 938, "a number held alone is kept");
  assert.equal(freeRevision({ main: 936, own: 937, others: [937, 939] }), 940, "a shared one is left");
  assert.equal(freeRevision({ main: 940, own: 937, others: [] }), 941, "main passed it");
  const page = (styles, app) => `<link rel="stylesheet" href="styles.css?v=${styles}"><script src="app.js?v=${app}"></script>`;
  const worker = (cache, styles, app) => `const CACHE = "repforge-v${cache}";\nconst ASSETS = ["./styles.css?v=${styles}", "./app.js?v=${app}"];`;
  const move = (index, sw) => moveShell({ index, sw, changed: new Set(["styles.css"]), shipped: new Map([["styles.css", 930], ["app.js", 936]]), next: 937 });
  // The branch changed styles.css; main moved app.js to v936. A merge may leave main's or the branch's older side anywhere.
  for (const [index, sw] of [[page(930, 936), worker(936, 930, 936)], [page(936, 930), worker(936, 936, 930)], [page(936, 936), worker(935, 930, 930)]])
    assert.deepEqual(move(index, sw), { index: page(937, 936), sw: worker(937, 937, 936) });
  const [old, now] = ["a".repeat(64), "b".repeat(64)];
  const studio = { assets: "    REVISION: 30,\n", record: `const RECORDED = { revision: 30, sha256: "${old}" };`, mainRevision: 30 };
  assert.equal(moveStudio({ ...studio, sha256: old }), null);
  assert.deepEqual(moveStudio({ ...studio, sha256: now }), { next: 31, assets: "    REVISION: 31,\n", record: `const RECORDED = { revision: 31, sha256: "${now}" };` });
});

test("check-inventories: a revision this branch took that main or another pushed branch holds is named", () => {
  const other = { branch: "other", revision: 953 };
  const errors = (state) => claimErrors({ fork: 952, main: 952, claims: [other], ...state }).join();
  assert.match(errors({ revision: 953 }), /v953 is taken by the pushed branch other; run node tools\/bump-revisions\.mjs/);
  assert.equal(errors({ revision: 954 }), "");
  assert.equal(errors({ revision: 952, main: 960 }), "", "a branch that took no revision");
  assert.match(errors({ revision: 953, main: 953 }), /v953 is taken by main, which is at v953/);
});

test("check-inventories: names a raw CSS value", () => {
  assert.deepEqual(cssErrors("s.css", ".a { color:var(--color-ink); }"), []);
  assert.match(cssErrors("s.css", ".a {\n  color: #fff;\n}").join(), /^s\.css:2 \.a uses a raw value \(color: #fff\); use a token/);
});

test("run-tests: a suite is found by its path, name or id in whichever lane owns it", () => {
  const inventory = { fast: [{ file: "test/schedule.mjs", args: [] }], entry: [{ file: "test/a.mjs", args: ["--x"] }, { file: "test/a.mjs", args: ["--y"] }] };
  for (const name of ["test/schedule.mjs", "schedule.mjs", "schedule", "test-schedule-mjs"]) assert.deepEqual(findSuites(name, inventory).map(({ lane, id }) => [lane, id]), [["fast", "test-schedule-mjs"]], name);
  assert.equal(findSuites("a", inventory).length, 2, "variants are all returned, so the caller can ask which");
  assert.equal(findSuites("test-a-mjs---y", inventory).length, 1);
  assert.deepEqual(findSuites("nothing", inventory), []);
});

test("--help prints the tool's own header comment", () => {
  assert.equal(headerComment("#!/usr/bin/env node\n/**\n * Does a thing.\n *\n *   node x.mjs\n */\nimport a;"), "Does a thing.\n\n  node x.mjs");
  assert.equal(headerComment("// One.\n//   two\nimport a;"), "One.\n  two");
});

test("the allowed and manual tables name files git tracks", () => {
  const model = readRepository(ROOT);
  const missing = [...APP_SOURCE_READERS.keys(), ...MANUAL_TOOLS.keys(), ...CONTRACT_CHECKERS.map((c) => c.file)].filter((file) => !model.has(file));
  assert.deepEqual(missing, [], "a table row for a file that no longer exists is removed with it");
});

test("recordRule: introduces a rule's baseline once from today's violations; it never edits an existing one", () => {
  const v = (file, match, line) => ({ rule: "fixed-sleeps", file, match, line, message: "m" });
  const recorded = recordRule("fixed-sleeps", [v("test/a.mjs", "fixed sleep", 1), v("test/a.mjs", "fixed sleep", 9), v("test/b.mjs", "fixed sleep", 3)], { rules: {} }, "why");
  assert.deepEqual(recorded.rules["fixed-sleeps"], [{ file: "test/a.mjs", match: "fixed sleep", count: 2, reason: "why" }, { file: "test/b.mjs", match: "fixed sleep", reason: "why" }]);
  assert.throws(() => recordRule("fixed-sleeps", [v("test/a.mjs", "fixed sleep", 1)], recorded, "why"), /already has a baseline/);
  assert.throws(() => recordRule("no-such-rule", [], { rules: {} }, "why"), /unknown rule/);
});

test("ui-primitives: clipboard, modal visibility and sheet body markers belong to their helpers in app.js and the UI modules", () => {
  const app = (source) => run("ui-primitives", { "app.js": source });
  const helpers = [
    'async function copyToClipboard(text) { return document.execCommand("copy"); }',
    'function modalShown(el) { return !!el && (!el.hidden || activeModal?.el === el); }',
    'function openSheet(el) { document.body.classList.add("is-sheet-open"); }',
  ];
  assert.deepEqual(app([
    ...helpers,
    'const fake = "document.execCommand(\'copy\')";',
    '// if (sheet.hidden && !(activeModal && activeModal.el === sheet)) return;',
    'if (sheet.hidden && activeModal?.el !== other) return;',
    'document.execCommand("cut");',
    'document.body.classList.remove("is-sheet-open");',
    'copyToClipboard(text); if (!modalShown(sheet)) return; openSheet(sheet);',
  ].join("\n")), []);
  const violations = app([
    ...helpers,
    'function bypass() {',
    "  document.execCommand( /* fallback */ 'copy' );",
    '  if (sheet.hidden && !(activeModal && activeModal.el === sheet)) return;',
    '  if (!sheet || sheet.hidden && activeModal?.el !== sheet) return;',
    '  if (!sheet.hidden || activeModal?.el === sheet) return;',
    "  requestAnimationFrame(() => document.body.classList . add ( 'is-sheet-open' ));",
    '}',
    'document.body.classList.add("is-sheet-open");',
  ].join("\n"));
  assert.deepEqual(violations.map((v) => [v.line, v.match]), [
    [5, "execCommand(copy)"],
    [6, "modal-shown"],
    [7, "modal-shown"],
    [8, "modal-shown"],
    [9, "is-sheet-open in bypass"],
    [11, "is-sheet-open"],
  ]);
  // Code that leaves app.js for a layer 3 UI module stays under the rule; modules below the UI layers are not governed.
  const bypass = 'function openPanel() { document.body.classList.add("is-sheet-open"); }';
  assert.deepEqual(run("ui-primitives", { "share-cards.js": bypass, "program-editor.js": bypass })
    .map((v) => [v.file, v.match]), [["program-editor.js", "is-sheet-open in openPanel"], ["share-cards.js", "is-sheet-open in openPanel"]]);
  assert.deepEqual(run("ui-primitives", {
    "notify.js": 'document.execCommand("copy"); document.body.classList.add("is-sheet-open");',
  }), []);
});

test("no-direct-smooth-scroll: rejects behavior: smooth in handwritten modules and index.html while allowing reduced-motion decisions and comments", () => {
  const clean = {
    "app.js": [
      'const scrollBehavior = () => (window.RepForgeMotion?.reducedMotion?.() ? "auto" : "smooth");',
      'el.scrollIntoView({ behavior: scrollBehavior(), block: "center" });',
      'window.scrollTo({ top: 0, behavior: "auto" });',
      '// el.scrollIntoView({ behavior: "smooth" });',
      "/* window.scrollTo({ behavior: 'smooth' }); */",
      'const doc = "behavior: \\"smooth\\"";',
    ].join("\n"),
    "program-editor.js": 'row.scrollIntoView({ behavior: reduced() ? "auto" : "smooth" });',
    "motion-layer.js": readFileSync(`${ROOT}motion-layer.js`, "utf8"),
    "i18n.js": 'const EN = { tip: "behavior: \\"smooth\\"" }; const x = { behavior: "smooth" };',
    "exercises.js": 'const x = { behavior: "smooth" };',
    "index.html": '<!-- behavior: "smooth" --><script>// behavior: "smooth"\nwindow.scrollTo({ top: 0, behavior: "auto" });</script>',
  };
  assert.deepEqual(run("no-direct-smooth-scroll", clean), []);

  const fired = run("no-direct-smooth-scroll", {
    "app.js": 'el.scrollIntoView({ block: "center", behavior: "smooth" });',
    "program-editor.js": "row.scrollTo({ top: 0, behavior: 'smooth' });",
    "history-ui.js": 'panel.scrollIntoView({ behavior: /* ok */ "smooth" });',
    "program-review.js": 'bar.scrollTo({ behavior: "smooth" });',
    "index.html": '<button onclick="this.scrollIntoView({ behavior: \'smooth\' })"></button>\n<script>\nwindow.scrollTo({ behavior: "smooth" });\n</script>',
  });
  assert.deepEqual(fired.map((v) => [v.file, v.line, v.match]), [
    ["app.js", 1, 'behavior: "smooth"'],
    ["history-ui.js", 1, 'behavior: "smooth"'],
    ["index.html", 1, 'behavior: "smooth"'],
    ["index.html", 3, 'behavior: "smooth"'],
    ["program-editor.js", 1, 'behavior: "smooth"'],
    ["program-review.js", 1, 'behavior: "smooth"'],
  ]);
});

test("no-spring-literals: rejects inline spring parameters in app.js and layer-3 UI modules while allowing motion-layer.js and comments", () => {
  const clean = {
    "app.js": [
      'window.RepForgeMotion?.animateSlot(rows, apply);',
      'const opts = { type: "tween", duration: 0.2 };',
      '// { type: "spring", stiffness: 600 }',
      'const note = \'type: "spring" stiffness\';',
    ].join("\n"),
    "program-editor.js": 'root.RepForgeMotion?.animateExerciseReorder(rows, rects);',
    "motion-layer.js": 'const VOCABULARY = { gestureSettle: { type: "spring", stiffness: 600, damping: 40 } };',
    "schedule.js": 'const s = { type: "spring", stiffness: 500 };',
  };
  assert.deepEqual(run("no-spring-literals", clean), []);

  const fired = run("no-spring-literals", {
    "app.js": 'const s = { type: "spring", stiffness: 600 };',
    "program-editor.js": "const cfg = { type: 'spring' };",
    "history-ui.js": "const k = opts.stiffness;",
    "device-guides-ui.js": 'animate(el, { y: 0 }, { type: /* inline */ "spring", stiffness: 450 });',
  });
  assert.deepEqual(fired.map((v) => [v.file, v.line, v.match]), [
    ["app.js", 1, "stiffness"],
    ["app.js", 1, 'type: "spring"'],
    ["device-guides-ui.js", 1, "stiffness"],
    ["device-guides-ui.js", 1, 'type: "spring"'],
    ["history-ui.js", 1, "stiffness"],
    ["program-editor.js", 1, 'type: "spring"'],
  ]);
});

test("no-direct-motion-runtime: rejects direct Motion access in app.js and layer-3 UI modules while allowing motion-layer.js, RepForgeMotion, and comments", () => {
  const clean = {
    "app.js": [
      'window.RepForgeMotion?.animatePush(el, { direction: 1 });',
      'RepForgeMotion.animateSlot(rows, apply);',
      '// window.Motion.animate(el, { opacity: 1 });',
      'const s = "window.Motion root.Motion Motion.animate";',
    ].join("\n"),
    "program-editor.js": 'root.RepForgeMotion?.animateExerciseReorder(rows, before);',
    "motion-layer.js": 'const m = window.Motion || root.Motion; Motion.animate(el, { opacity: 1 });',
    "schedule.js": 'window.Motion?.animate(el, { opacity: 1 });',
  };
  assert.deepEqual(run("no-direct-motion-runtime", clean), []);

  const fired = run("no-direct-motion-runtime", {
    "app.js": "const m = window.Motion;\nMotion.animate(el, { opacity: 1 });",
    "program-editor.js": "const m = root.Motion;",
    "history-ui.js": "window.Motion.animate(el, { y: 0 });",
    "device-guides-ui.js": "Motion.animate(panel, { opacity: 1 });",
  });
  assert.deepEqual(fired.map((v) => [v.file, v.line, v.match]), [
    ["app.js", 1, "window.Motion"],
    ["app.js", 2, "Motion.animate"],
    ["device-guides-ui.js", 1, "Motion.animate"],
    ["history-ui.js", 1, "window.Motion"],
    ["program-editor.js", 1, "root.Motion"],
  ]);
});

test("baseline: known violations pass, a stale entry fails, and a grown count fails", () => {
  const violation = (line) => ({ rule: "load-order", file: "a.js", line, match: "RepForgeB", message: "m" });
  const entry = (count) => ({ file: "a.js", match: "RepForgeB", count, reason: "r" });
  const baseline = (count, extra = []) => ({ rules: { "load-order": [entry(count), ...extra] } });
  assert.deepEqual(applyBaseline([violation(1)], baseline(1)), { failures: [], stale: [] });
  const grown = applyBaseline([violation(1), violation(9)], baseline(1));
  assert.deepEqual(grown.failures.map((v) => v.line), [1, 9]);
  const fixed = applyBaseline([violation(1)], baseline(2));
  assert.equal(fixed.stale.length, 1);
  assert.match(fixed.stale[0].message, /lower its count to 1.*node tools\/check-architecture\.mjs --prune/);
  const gone = applyBaseline([], baseline(1, [{ file: "z.js", match: "Q", reason: "r" }]));
  assert.equal(gone.stale.length, 2);
  assert.ok(gone.stale.every((v) => /no longer matches.*node tools\/check-architecture\.mjs --prune/.test(v.message)));
  const unknownRule = applyBaseline([], { rules: { "no-such-rule": [{ file: "a.js", match: "x", reason: "r" }] } });
  assert.equal(unknownRule.stale.length, 1);
});

test("dead-css: selector names need a bare token or a live dynamic builder", () => {
  const files = {
    "styles.css": `/* .css-proof-comment */ @media (hover: hover) {
      .css-proof-used[data-label=".css-proof-quoted"], :is(.css-proof-lost, #css-proof-tool) { color: red }
      .css-proof-dynamic-small, .css-proof-dynamic-typo, .css-proof-longer, #css-proof-field-name { color: blue }
    }
    @keyframes proof { from { opacity: 0 } to { opacity: 1 } }`,
    "motion-polish.css": ".css-proof-used:not(.css-proof-excluded) { color: red }",
    "index.html": '<div class="css-proof-used css-proof-longer-extra"></div>',
    "tools/ui-screens/proof.mjs": 'page.locator("#css-proof-tool");',
    "app.js": 'el.className = `css-proof-dynamic-${size}`; el.id = `css-proof-field-${field}`;',
    "tools/css-dynamic-prefixes.json": JSON.stringify([
      { prefix: "css-proof-dynamic-", file: "app.js", matcher: 'className = `css-proof-dynamic-${size}`', reason: "size class", suffixes: ["small"] },
      { prefix: "css-proof-field-", kind: "id", file: "app.js", matcher: 'el.id = `css-proof-field-${field}`', reason: "field ID" },
    ]),
  };
  const matches = (violations) => violations.map(({ match }) => match).sort();
  assert.deepEqual(matches(run("dead-css", files)), [".css-proof-dynamic-typo", ".css-proof-excluded", ".css-proof-longer", ".css-proof-lost"]);
  assert.deepEqual(matches(run("dead-css", { ...files, "app.js": "" })), [
    "#css-proof-field-name", ".css-proof-dynamic-small", ".css-proof-dynamic-typo", ".css-proof-excluded", ".css-proof-longer", ".css-proof-lost",
  ]);
  const inventoryOnly = { ...files, "tools/ui-role-inventory.json": '{"selector": ".css-proof-lost"}' };
  assert.match(run("dead-css", inventoryOnly).find(({ match }) => match === ".css-proof-lost").message, /inventory/);
});

test("shadowed-css: only identical alternatives and at-rule chains override earlier declarations", () => {
  const results = run("shadowed-css", { "styles.css": `
    @media (hover: hover) {
      .css-proof-a, .css-proof-b { color: red; margin-top: 1px; background: red }
      .css-proof-fn:is(.left, .right) { border: none }
    }
    @media (hover: hover) {
      .css-proof-a { color: blue; margin: 0; background-color: blue }
      .css-proof-fn:is(.left,.right) { border: none }
    }
    .css-proof-a { color: green }
    .css-proof-b { color: orange }
    .css-proof-a { opacity: .2 !important; outline: none !important /* retains priority */; padding: 1px; width: 1px }
    .css-proof-a { opacity: .5; outline: auto !important; padding: 2px !important; width: 1px }
    .css-proof-fallback { display: -webkit-box; display: flex }
    .css-proof-fallback { display: grid }
    .css-proof-vendor { -webkit-user-select: none }
    .css-proof-vendor { user-select: none }
    :root { --css-proof-token: 1 }
    :root { --css-proof-token: 2 }
    @supports (display: grid) { .css-proof-a { width: 2px } }
    @layer { .css-proof-a { font-size: 1px } }
    @layer { .css-proof-a { font-size: 2px } }
    .css-proof-attr[data-name="a  b"] { height: 1px }
    .css-proof-attr[data-name="a b"] { height: 2px }
  ` });
  assert.equal(results.length, 3);
  for (const property of ["border", "outline !important", "width"]) {
    assert.ok(results.some(({ match }) => match.endsWith(` :: ${property}`)), property);
  }
});

test("draft-store-owner: durable-state.js reads validators from state-schema.js", () => {
  const app = readFileSync(`${ROOT}app.js`, "utf8"), durable = readFileSync(`${ROOT}durable-state.js`, "utf8");
  const callbacks = ["isValidStateShape", "isValidBlockId", "isValidRecoveryTransitions", "isBoundedTransitionValue",
    "classifyRecoveryCarrier", "carrierReadStatus"];
  const calls = callbacks.map(name => `hostFunction ( '${name}' )(value);`).join("\n");
  const fired = run("draft-store-owner", { "app.js": app, "durable-state.js": `${durable}\n${calls}` });
  assert.equal(fired.length, callbacks.length);
  callbacks.forEach((name, index) => {
    assert.equal(fired[index].file, "durable-state.js");
    assert.match(fired[index].message, new RegExp(name, "u"));
  });
  assert.deepEqual(run("draft-store-owner", { "app.js": app, "durable-state.js": `${durable}\n/* ${calls} */` }), []);
  const direct = "const status = host.carrierReadStatus(raw); const carrier = host?.classifyRecoveryCarrier(raw);";
  const directFired = run("draft-store-owner", { "app.js": app, "durable-state.js": `${durable}\n${direct}` });
  assert.equal(directFired.length, 2);
  assert.match(directFired[0].message, /carrierReadStatus/u);
  assert.match(directFired[1].message, /classifyRecoveryCarrier/u);
  assert.deepEqual(run("draft-store-owner", { "app.js": app, "durable-state.js": `${durable}\n/* ${direct} */` }), []);
});

test("layer-purity: state-schema.js cannot read storage or fetch", () => {
  const files = { ...SHELL, "state-schema.js": "function schema() { return localStorage.getItem(key) || fetch(url); }" };
  assert.deepEqual(run("layer-purity", files).map(v => [v.file, v.match]),
    [["state-schema.js", "localStorage"], ["state-schema.js", "fetch("]]);
});

test("module-layers: every root script must have a layer assignment", () => {
  assert.deepEqual(run("module-layers", { "schedule.js": "", "state-schema.js": "" }), []);
  const unlisted = run("module-layers", { "schedule.js": "", "mystery-module.js": "" });
  assert.deepEqual(unlisted.map((v) => [v.file, v.match]), [["mystery-module.js", "mystery-module.js"]]);
});

test("layer-direction: lower layers may not reference higher-layer globals", () => {
  const clean = {
    "schedule.js": "root.RepForgeSchedule = {};",
    "state-schema.js": "root.RepForgeStateSchema = { use: () => RepForgeSchedule };",
    "durable-state.js": "root.RepForgeDurableState = { use: () => RepForgeStateSchema };",
  };
  assert.deepEqual(run("layer-direction", clean), []);
  const upward = run("layer-direction", {
    ...clean,
    "schedule.js": "root.RepForgeSchedule = { bad: () => RepForgeStateSchema };",
    "state-schema.js": "root.RepForgeStateSchema = { bad: () => RepForgeDurableState };",
  });
  assert.deepEqual(upward.map((v) => [v.file, v.match]), [
    ["schedule.js", "RepForgeStateSchema"],
    ["state-schema.js", "RepForgeDurableState"],
  ]);
});

test("no-root-deps: root package manager and bundler config files are forbidden", () => {
  assert.deepEqual(run("no-root-deps", { "index.html": "", "test/package.json": "{}", "tools/vendor-runtimes/package.json": "{}" }), []);
  const fired = run("no-root-deps", { "package.json": "{}", "tsconfig.json": "{}" });
  assert.deepEqual(fired.map((v) => v.file), ["package.json", "tsconfig.json"]);
});

test("no-committed-posthog-config: index.html must not contain posthog-config.js", () => {
  assert.deepEqual(run("no-committed-posthog-config", { "index.html": '<script src="posthog-init.js"></script>' }), []);
  const fired = run("no-committed-posthog-config", { "index.html": '<script src="posthog-config.js?v=local"></script>' });
  assert.deepEqual(fired.map((v) => [v.file, v.match]), [["index.html", "posthog-config.js"]]);
});

test("frozen-repforge-identifiers: historical repforge identifiers may not be renamed or removed", () => {
  assert.deepEqual(run("frozen-repforge-identifiers", { "shared-setup.js": 'const COOKIE_NAME = "repforge_setup_v1"; root.RepForgeSharedSetup = api;' }), []);
  const renamed = run("frozen-repforge-identifiers", { "shared-setup.js": 'const COOKIE_NAME = "taurifer_setup_v1"; root.RepForgeSharedSetup = api;' });
  assert.deepEqual(renamed.map((v) => [v.file, v.match]), [["shared-setup.js", "repforge_setup_v1"]]);
});

test("frozen storage bindings reject renamed keys even when comments and longer keys keep the old text", () => {
  const file = "durable-state.js";
  const source = readFileSync(`${ROOT}${file}`, "utf8");
  assert.deepEqual(run("frozen-repforge-identifiers", { [file]: source }), []);
  const renamed = source
    .replace('const KEY = "repforge_v1";', 'const KEY = "taurifer_v1";')
    .replace('const DRAFT = "repforge_draft_v1";', 'const DRAFT = "taurifer_draft_v1";');
  const fired = run("frozen-repforge-identifiers", { [file]: renamed });
  assert.deepEqual(fired.map((v) => v.match), ["repforge_v1", "repforge_draft_v1"]);
});

test("brand-copy-no-repforge: user-facing copy says Taurifer while permitting technical repforge_* identifiers", () => {
  assert.deepEqual(run("brand-copy-no-repforge", {
    "i18n-en.json": JSON.stringify({ title: "Taurifer", cookie: "The repforge_setup_v1 cookie carries the proposal." }),
  }), []);
  const leak = run("brand-copy-no-repforge", {
    "i18n-en.json": JSON.stringify({ title: "Welcome to RepForge!" }),
    "i18n-pt.json": JSON.stringify({ sub: "Use o repforge no celular" }),
  });
  assert.deepEqual(leak.map((v) => [v.file, v.match]), [["i18n-en.json", "title"], ["i18n-pt.json", "sub"]]);
});

test("no-sensitive-console-logs: sensitive modules and sensitive console arguments are rejected", () => {
  assert.deepEqual(run("no-sensitive-console-logs", {
    "app.js": 'console.warn("program generation failed", error);',
    "shared-setup.js": "function decode(raw) { return raw; }",
  }), []);
  const fired = run("no-sensitive-console-logs", {
    "shared-setup.js": 'console.table(document.cookie); console["dir"](document.cookie);',
    "app.js": 'console.warn("bad", setupPayload, document.cookie);',
  });
  assert.deepEqual(fired.map((v) => [v.file, v.match]), [["app.js", "payload"], ["shared-setup.js", "console"], ["shared-setup.js", "console"]]);
});

test("no-model-names: model version identifiers are rejected while user-facing tool names stay allowed", () => {
  assert.deepEqual(run("no-model-names", {
    "app.js": 'const provider = "Claude"; // ChatGPT handoff',
    "AGENTS.md": "Keep instructions minimal.",
  }), []);
  const m1 = ["claude", "sonnet", "9"].join("-");
  const m2 = ["gpt", "9", "mini"].join("-");
  const fired = run("no-model-names", {
    "app.js": `// fixed by ${m1}`,
    "AGENTS.md": `Use ${m2} here.`,
  });
  assert.deepEqual(fired.map((v) => [v.file, v.match]), [["AGENTS.md", m2], ["app.js", m1]]);
});

test("module-member-contract: a read of Global.member must name a member the module exports", () => {
  const MODULE = [
    "(function (root) {",
    "  const EXTRA = { fromSpread: 1 };",
    "  function run() {}",
    '  const api = Object.freeze({ run, VERSION: 1, async load() {}, get size() { return 0; }, "quoted-key": 1, renamed: run, ...EXTRA });',
    "  api.late = 1;",
    "  if (typeof module !== \"undefined\" && module.exports) module.exports = api;",
    "  else root.RepForgeThing = api;",
    "})(globalThis);",
  ].join("\n");
  const check = (files) => run("module-member-contract", { "thing.js": MODULE, ...files });
  const matches = (files) => check(files).map((v) => [v.file, v.line, v.match]);
  const app = (body) => matches({ "app.js": body });

  assert.deepEqual(app("RepForgeThing.run(); window.RepForgeThing.load(); RepForgeThing?.VERSION; RepForgeThing.size; RepForgeThing.renamed(); RepForgeThing.fromSpread; RepForgeThing.late;"), [],
    "shorthand, methods, accessors, renamed keys, a spread constant and a later api.key assignment are all exports");
  const fired = check({ "app.js": "const a = 1;\nRepForgeThing.missing();\nwindow.RepForgeThing?.gone;" });
  assert.deepEqual(fired.map((v) => [v.file, v.line, v.match]), [["app.js", 2, "RepForgeThing.missing"], ["app.js", 3, "RepForgeThing.gone"]]);
  assert.match(fired[0].message, /thing\.js does not export missing/, "the message names the owner and the member");
  assert.deepEqual(app("// RepForgeThing.missing()\nconst s = 'RepForgeThing.missing'; const t = `RepForgeThing.missing`;"), [], "comments and strings are not reads");
  assert.deepEqual(app("RepForgeThing.toString(); RepForgeThing.hasOwnProperty('x'); RepForgeThing[name]; RepForgeThing?.[name];"), [], "members every object has, and computed access, are not checked");

  // Optional-feature probes cannot throw; a call guarded by one still names a member nobody exports.
  assert.deepEqual(app("if (typeof RepForgeThing.maybe === 'function') {}\nconst on = typeof window.RepForgeThing?.maybe;\nRepForgeThing.maybe?.();\nRepForgeThing?.maybe?.deep;"), [], "typeof Global.member and Global.member?. are probes");
  assert.deepEqual(app("if (typeof RepForgeThing.maybe === 'function') RepForgeThing.maybe();\nif (!RepForgeThing?.maybe) stop();"), [["app.js", 1, "RepForgeThing.maybe"], ["app.js", 2, "RepForgeThing.maybe"]],
    "the guarded call and a truthiness test are reads");

  // A write is not a read, and a file may read what it set or stubbed itself.
  assert.deepEqual(matches({ "test/x.mjs": "await page.evaluate(() => { window.RepForgeThing.patched = () => 1; return window.RepForgeThing.patched(); });" }), []);
  assert.deepEqual(matches({ "test/x.mjs": "window.RepForgeThing = { fake() {} };\nwindow.RepForgeThing.fake();\nwindow.RepForgeThing.missing();" }), [["test/x.mjs", 3, "RepForgeThing.missing"]]);
  assert.deepEqual(matches({ "test/x.mjs": "window.RepForgeThing = makeStub();\nwindow.RepForgeThing.anything();" }), [], "a stub the checker cannot read is not guessed at");

  // Local names that stand for the module.
  assert.deepEqual(app("const Thing = typeof window !== 'undefined' ? window.RepForgeThing : null;\nThing.run();\nThing?.missing();\nfunction f() { return Thing.gone; }"),
    [["app.js", 3, "RepForgeThing.missing"], ["app.js", 4, "RepForgeThing.gone"]], "a guarded alias is followed, into nested functions too");
  assert.deepEqual(app("function a() { const t = window.RepForgeThing; t.run(); }\nfunction b(t) { t.missing(); }\nconst t = other; t.missing();"), [], "an alias ends with its block");
  assert.deepEqual(app("const Thing = window.RepForgeThing;\nfunction f(Thing) { return Thing.missing; }\nconst g = () => { const Thing = other; return Thing.missing; };\nThing.missing;"),
    [["app.js", 4, "RepForgeThing.missing"]], "a function that binds the name again is left out");
  assert.deepEqual(app("let Thing = window.RepForgeThing;\nThing = other;\nThing.missing();"), [], "a reassigned alias is dropped: the check may miss, it never invents");
  assert.deepEqual(app("const Thing = window.RepForgeThing || { missing() {} };\nThing.missing();\nconst Other = pick(window.RepForgeThing);\nOther.missing();"), [], "an initializer that can hold another value is not an alias");
  assert.deepEqual(app("const x = 1, Thing = window.RepForgeThing, y = Thing.missing;\nconst { run, gone, maybe = null } = window.RepForgeThing;\nconst { VERSION, lost } = Thing;"),
    [["app.js", 1, "RepForgeThing.missing"], ["app.js", 2, "RepForgeThing.gone"], ["app.js", 3, "RepForgeThing.lost"]], "later declarators and destructured keys are reads; a key with a default is a probe");
  assert.deepEqual(app("const t = window.RepForgeThing;\nif (!t.flag) { t.flag = true; }"), [], "a write through an alias counts for the file");

  // Export shapes: the wrapper factory, a direct literal, several assigners, and what cannot be read.
  const wrapper = "(function (root, factory) {\n  const api = factory(root);\n  if (typeof module === 'object' && module.exports) module.exports = api;\n  else root.RepForgeWrapped = api;\n})(globalThis, function (root) {\n  function helper() { return { notExported: 1 }; }\n  return Object.freeze({ helper, create });\n});";
  assert.deepEqual(matches({ "wrapped.js": wrapper, "app.js": "RepForgeWrapped.helper(); RepForgeWrapped.create();\nRepForgeWrapped.notExported;" }), [["app.js", 2, "RepForgeWrapped.notExported"]],
    "the factory's own return is read, not the returns of its inner functions");
  const guard = "function wrap() { const inner = window.RepForgeThing; const guarded = { ...inner, extra() {} };\n  Object.defineProperty(guarded, '__marked', { value: true }); window.RepForgeThing = guarded; }\nRepForgeThing.extra(); RepForgeThing.run(); RepForgeThing.__marked;\nRepForgeThing.missing;";
  assert.deepEqual(app(guard), [["app.js", 4, "RepForgeThing.missing"]], "a second assigner adds to the union; a spread of the global itself adds nothing unknown");
  const unreadable = check({ "built.js": "root.RepForgeBuilt = build();", "app.js": "RepForgeBuilt.anything();" });
  assert.deepEqual(unreadable.map((v) => [v.file, v.match]), [["built.js", "RepForgeBuilt"]], "a module whose exports cannot be read is reported once, and its readers are not guessed at");
  assert.match(unreadable[0].message, /MEMBER_CONTRACT_SKIPPED/);
  assert.equal(check({ "computed.js": "root.RepForgeComputed = { [name]: 1 };" }).length, 1, "a computed key makes the list incomplete");
  assert.equal(check({ "assigned.js": "const api = { a: 1 }; Object.assign(api, more); root.RepForgeAssigned = api;" }).length, 1);
  assert.deepEqual(matches({ "program-editor.js": "(function (root) { const api = { mountProgramEditor() {} }; root.mountProgramEditor = api.mountProgramEditor; })(globalThis);", "app.js": "mountProgramEditor(host);" }), [],
    "a global the skip table lists with a reason is not reported");
  assert.deepEqual(check({ "index.html": "", "app.js": "boot();" }).map((v) => [v.file, v.match]), [["tools/check-architecture.mjs", "mountProgramEditor"]], "a skip-table row no module assigns is stale");
  assert.ok(MEMBER_CONTRACT_SKIPPED.get("mountProgramEditor").length > 20, "every skipped global carries its reason");

  // Node callers may get other names than the page (exercises.js): only a name that may hold require() sees them.
  const data = "(function(){ const LIBRARY = [];\nif (typeof window !== 'undefined') window.RepForgeData = { library: LIBRARY };\nif (typeof module !== 'undefined' && module.exports) module.exports = { LIBRARY };\n})();";
  assert.deepEqual(matches({ "data.js": data, "reader.js": "const source = root.RepForgeData || (typeof require === 'function' ? require('./data.js') : null);\nsource?.library ?? source?.LIBRARY;\nsource.missing;\nwindow.RepForgeData.LIBRARY;" }),
    [["reader.js", 3, "RepForgeData.missing"], ["reader.js", 4, "RepForgeData.LIBRARY"]]);

  // Scope: root scripts, test/, tools/, studio/ and programlab/; not vendored code, not services/.
  const scoped = (file) => matches({ [file]: "RepForgeThing.missing();" }).length;
  assert.deepEqual(["x.js", "test/x.mjs", "tools/x.mjs", "studio/x.js", "programlab/x.js", "studio/test/x.test.mjs"].map(scoped), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(["studio/vendor/lib/x.js", "services/x/src/index.mjs", "docs/x.js"].map(scoped), [0, 0, 0]);

  // The baseline keys on Global.member per file and only shrinks.
  const found = check({ "app.js": "RepForgeThing.missing();\nRepForgeThing.missing();" });
  const entry = (count) => ({ rules: { "module-member-contract": [{ file: "app.js", match: "RepForgeThing.missing", count, reason: "r" }] } });
  assert.deepEqual(applyBaseline(found, entry(2)), { failures: [], stale: [] });
  assert.equal(applyBaseline(found, entry(1)).failures.length, 2);
  assert.equal(applyBaseline(found.slice(0, 1), entry(2)).stale.length, 1);
});

test("module-member-contract: the real modules' exports are read from their source", () => {
  const globals = moduleMembers(readRepository(ROOT));
  const unreadable = [...globals].filter(([, entry]) => entry.unknown).map(([name]) => name);
  assert.deepEqual(unreadable.sort(), [...MEMBER_CONTRACT_SKIPPED.keys()].sort(), "only the listed globals are skipped");
  assert.ok(globals.get("RepForgeRestTimer").members.has("createRestClock"), "a wrapper factory's return is read");
  assert.ok(globals.get("RepForgeHistoryUi").members.has("create"), "a literal assigned to the global is read");
  assert.deepEqual(globals.get("RepForgeExercises").files, ["exercises.js", "program-engine.js"], "the worker's catalog stub is a second assigner");
  assert.ok(globals.get("RepForgeExercises").node.has("EXERCISE_LIBRARY") && !globals.get("RepForgeExercises").members.has("EXERCISE_LIBRARY"));
});

test("no-ts-directives: TypeScript suppression comments are forbidden while strings stay quiet", () => {
  assert.deepEqual(run("no-ts-directives", {
    "a.js": 'const msg = "@ts-ignore @ts-expect-error @ts-nocheck";\n// @ts-check is allowed\n',
  }), []);
  const fired = run("no-ts-directives", {
    "a.js": "// @ts-ignore\n/* @ts-expect-error legacy */\n// @ts-nocheck\n",
  });
  assert.deepEqual(fired.map((v) => [v.line, v.match]), [[1, "@ts-ignore"], [2, "@ts-expect-error"], [3, "@ts-nocheck"]]);
});

test("no-useless-catch, no-empty-catch, no-silent-catch: catch anti-patterns fire while explicit handling stays quiet", () => {
  const clean = {
    "a.js": [
      "try { work(); } catch (err) { return { ok: false, kind: 'io_error', err }; }",
      "try { work(); } catch (err) { throw new Error('wrapped', { cause: err }); }",
    ].join("\n"),
  };
  assert.deepEqual(run("no-useless-catch", clean), []);
  assert.deepEqual(run("no-empty-catch", clean), []);
  assert.deepEqual(run("no-silent-catch", clean), []);

  assert.deepEqual(run("no-useless-catch", { "a.js": "try { x(); } catch (err) { throw err; }" }).map((v) => v.match), ["useless catch"]);
  assert.deepEqual(run("no-empty-catch", { "a.js": "try { x(); } catch (e) { /* ignored */ }\ntry { y(); } catch {}" }).map((v) => v.line), [1, 2]);
  assert.deepEqual(run("no-silent-catch", {
    "a.js": "try { a(); } catch { return null; }\ntry { b(); } catch (e) { return []; }\ntry { c(); } catch { return false; }",
  }).map((v) => v.line), [1, 2, 3]);
});

test("no-conditional-empty-object-spread: spreading conditional {} fires while explicit branches stay quiet", () => {
  assert.deepEqual(run("no-conditional-empty-object-spread", {
    "a.js": "const o = { ...(cond ? { a: 1 } : { b: 2 }), ...(a?.b ? x : y) };",
  }), []);
  const fired = run("no-conditional-empty-object-spread", {
    "a.js": "const a = { ...(flag ? { x: fn(1) } : {}) };\nconst b = { ...(!flag ? {} : { y: 2 }) };",
  });
  assert.deepEqual(fired.map((v) => [v.line, v.match]), [[1, "conditional empty spread"], [2, "conditional empty spread"]]);
});

test("no-runtime-typeof: ad-hoc typeof function/undefined guards fire while environment guards and primitive narrowing stay quiet", () => {
  assert.deepEqual(run("no-runtime-typeof", {
    "a.js": [
      '(function (root) {',
      '  if (typeof window !== "undefined" && typeof module !== "undefined" && typeof crypto?.subtle === "object") {}',
      '  function parse(raw) { return typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean"; }',
      '})(typeof globalThis !== "undefined" ? globalThis : this);',
    ].join("\n"),
  }), []);
  const fired = run("no-runtime-typeof", {
    "a.js": [
      'if (typeof opts.onDone === "function") opts.onDone();',
      'const mod = typeof RepForgeSchedule !== "undefined" ? RepForgeSchedule : null;',
      'if ("function" === typeof cb) cb();',
    ].join("\n"),
  });
  assert.deepEqual(fired.map((v) => [v.line, v.match]), [[1, "typeof function"], [2, "typeof undefined"], [3, "typeof function"]]);
});

test("max-function-lines, max-nesting-depth, max-params, no-thin-wrapper: size and bloat rules fire on violations and stay quiet on clean modules", () => {
  const shortBody = Array.from({ length: 10 }, (_, i) => `  const v${i} = ${i};`).join("\n");
  const longBody = Array.from({ length: 82 }, (_, i) => `  const v${i} = ${i};`).join("\n");
  const wrapped = (inner) => `(function (root) {\n${inner}\n})(typeof globalThis !== "undefined" ? globalThis : this);`;

  assert.deepEqual(run("max-function-lines", { "a.js": wrapped(`function ok() {\n${shortBody}\n}`) }), [], "top-level module IIFE is exempt");
  assert.deepEqual(run("max-function-lines", { "a.js": wrapped(`function huge() {\n${longBody}\n}`) }).map((v) => v.match), ["function > 80 lines"]);

  assert.deepEqual(run("max-params", { "a.js": "function ok(a, b, c, d, e, f) { return a; }" }), []);
  assert.deepEqual(run("max-params", { "a.js": "function tooMany(a, b, c, d, e, f, g) { return a; }" }).map((v) => v.match), ["params > 6"]);

  const shallow = "function ok(a) { if (a) { if (a > 1) { if (a > 2) { if (a > 3) { if (a > 4) { return 1; } } } } } }";
  const elseIfChain = "function chain(x) { if (x === 1) { a(); } else if (x === 2) { b(); } else if (x === 3) { c(); } else if (x === 4) { d(); } else if (x === 5) { e(); } else if (x === 6) { f(); } }";
  const tooDeep = "function deep(a) { if (a) { for (const x of a) { while (x) { try { if (x > 1) { if (x > 2) { return x; } } } catch (e) { log(e); } } } } }";
  assert.deepEqual(run("max-nesting-depth", { "a.js": `${shallow}\n${elseIfChain}` }), []);
  assert.deepEqual(run("max-nesting-depth", { "a.js": tooDeep }).map((v) => v.match), ["nesting > 5"]);

  assert.deepEqual(run("no-thin-wrapper", {
    "a.js": "function transform(a, b) { return target(a, b + 1); }\nfunction reordered(a, b) { return target(b, a); }\nfunction defaulted(a = 1) { return target(a); }",
  }), []);
  const wrappers = run("no-thin-wrapper", {
    "a.js": [
      "function fwd(a, b) { return Mod.fwd(a, b); }",
      "const restFwd = (...args) => Mod.restFwd(...args);",
      "async function asyncFwd(x) { return Mod.asyncFwd(x); }",
    ].join("\n"),
  });
  assert.deepEqual(wrappers.map((v) => [v.line, v.match]), [[1, "thin wrapper"], [2, "thin wrapper"], [3, "thin wrapper"]]);
});

test("check-types: strict checkJs catches type errors and non-exhaustive unions, and its baseline only shrinks", (t) => {
  const ts = loadTypeScript(ROOT);
  if (!ts) {
    if (process.env.CI) assert.fail("test/node_modules/typescript must be installed in CI");
    t.skip("test/node_modules/typescript not installed locally");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "taurifer-typecheck-"));
  try {
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({
      compilerOptions: { allowJs: true, checkJs: true, noEmit: true, strict: true, noResolve: true, target: "ES2022", lib: ["ES2022"], skipLibCheck: true, types: [] },
      include: ["*.js"],
    }));
    writeFileSync(join(dir, "good.js"), [
      "(function () {",
      "  /** @typedef {{ kind: 'ok', value: number } | { kind: 'err', reason: string }} Outcome */",
      "  /** @param {never} x @returns {never} */",
      "  function assertNever(x) { throw new Error(String(x)); }",
      "  /** @param {Outcome} outcome @returns {number} */",
      "  function read(outcome) {",
      "    switch (outcome.kind) {",
      "      case 'ok': return outcome.value;",
      "      case 'err': return outcome.reason.length;",
      "      default: return assertNever(outcome);",
      "    }",
      "  }",
      "  read({ kind: 'ok', value: 1 });",
      "})();",
    ].join("\n"));
    assert.deepEqual(runTypeCheck({ root: dir, tsconfigPath: "tsconfig.json", ts }), []);

    writeFileSync(join(dir, "bad.js"), [
      "(function () {",
      "  /** @typedef {{ kind: 'ok', value: number } | { kind: 'err', reason: string }} Outcome */",
      "  /** @param {never} x @returns {never} */",
      "  function assertNever(x) { throw new Error(String(x)); }",
      "  /** @param {Outcome} outcome @returns {number} */",
      "  function incomplete(outcome) {",
      "    switch (outcome.kind) {",
      "      case 'ok': return outcome.value;",
      "      default: return assertNever(outcome);",
      "    }",
      "  }",
      "  /** @param {number} n */",
      "  function take(n) { return n; }",
      "  function implicitAny(x) { return take(x); }",
      "  incomplete({ kind: 'ok', value: 1 });",
      "  implicitAny(1);",
      "})();",
    ].join("\n"));
    const diags = runTypeCheck({ root: dir, tsconfigPath: "tsconfig.json", ts });
    assert.deepEqual(diags.map((d) => [d.file, d.code]), [["bad.js", "TS2345"], ["bad.js", "TS7006"]]);

    const recorded = recordTypeBaseline(diags);
    assert.deepEqual(applyTypeBaseline(diags, recorded, ["bad.js"]), { failures: [], stale: [] });
    assert.throws(() => recordTypeBaseline(diags, recorded), /already has entries/);
    assert.equal(applyTypeBaseline([...diags, { file: "bad.js", line: 99, column: 1, code: "TS7006", message: "extra" }], recorded, ["bad.js"]).failures.length, 2);
    assert.equal(applyTypeBaseline([diags[0]], recorded, ["bad.js"]).stale.length, 1);
    const pruned = pruneTypeBaseline([diags[0]], recorded);
    assert.deepEqual(pruned.entries, [{ file: "bad.js", code: "TS2345" }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("check-types: baseline file allowlist is closed and has no stale files", () => {
  const baseline = JSON.parse(readFileSync(join(ROOT, "tools/typecheck-baseline.json"), "utf8"));
  assert.ok(Object.isFrozen(LEGACY_TYPECHECK_BASELINE_FILES));
  assert.deepEqual(checkTypeBaselineFiles(baseline), []);
  const added = { ...baseline, entries: [...baseline.entries, { file: "new-screen-ui.js", code: "TS7006" }] };
  assert.match(checkTypeBaselineFiles(added).join("\n"), /new-screen-ui\.js.*not a legacy/);
  assert.throws(() => applyTypeBaseline([], added), /new-screen-ui\.js.*not a legacy/);
  const removed = LEGACY_TYPECHECK_BASELINE_FILES[0];
  const pruned = { ...baseline, entries: baseline.entries.filter((entry) => entry.file !== removed) };
  assert.match(checkTypeBaselineFiles(pruned).join("\n"), /has no typecheck baseline entries.*remove it/);
  assert.throws(() => applyTypeBaseline([], pruned), /has no typecheck baseline entries/);
});

test("page-global-contract: window.name in a test or tool must name something the page has", () => {
  const files = {
    "index.html": '<script src="app.js"></script>',
    "app.js": "function here(){}\nasync function later(){}\nvar old=1;\nconst hidden=()=>{};\n(function(){ function inner(){} })();\nwindow.Seam = {};\n",
  };
  const check = (source, extra = {}) => run("page-global-contract", { ...files, "test/t.mjs": source, ...extra }).map((v) => v.match);
  assert.deepEqual(check("window.here(); window.later?.(); if (window.old) {} typeof window.Seam; window.scrollTo(0, 0); window.__hook?.();"), []);
  assert.deepEqual(check("window.stub = () => 1; window.stub();"), [], "a name the file assigns itself");
  assert.deepEqual(check("// window.gone()\nconst s = 'window.gone()';"), [], "comments and strings are not reads");
  assert.deepEqual(check("window.gone();"), ["gone"]);
  assert.deepEqual(check("window.gone?.();"), ["gone"]);
  assert.deepEqual(check("if (window.gone) window.gone();"), ["gone", "gone"]);
  assert.deepEqual(check("const has = typeof window.gone;"), ["gone"]);
  assert.deepEqual(check("window.hidden?.(); window.inner?.();"), ["hidden", "inner"], "a const or a wrapped function is not on window");
  const exempt = { "test/workout-draft-storage.mjs": 'if (typeof RestDialUi !== "undefined") RestDialUi.stopRest(); else window.stopRest();\n' };
  assert.deepEqual(run("page-global-contract", { ...files, ...exempt }), []);
  const unguarded = { "test/workout-draft-storage.mjs": `${exempt["test/workout-draft-storage.mjs"]}window.stopRest?.();\n` };
  assert.deepEqual(run("page-global-contract", { ...files, ...unguarded }).map((v) => [v.line, v.match]), [[2, "stopRest"]],
    "the exemption covers only the line that also calls the module");
  assert.match(run("page-global-contract", { ...files, "test/workout-draft-storage.mjs": "" })[0].message, /remove the entry/);
});
