#!/usr/bin/env node
/* Negative controls for tools/check-architecture.mjs: each rule fires on a minimal violating input and stays quiet on
 * a conforming one, and the baseline can only shrink. Synthetic repositories are plain { path: text } maps. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { RULES, applyBaseline, createModel, scanSource } from "../tools/check-architecture.mjs";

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
  const dnd = (body) => run("runtime-doors", { ...SHELL, "app.js": body });
  assert.deepEqual(dnd("function mountSessionSorting(list) {\n  const D = window.DndKit || window.RepForgeDndRuntime;\n}\nfunction teardownSessionSorting() { window.DndKit = null; }"), []);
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

test("ownership-table: every root script is named in the CLAUDE.md Application ownership table", () => {
  const claude = "# CLAUDE.md\n\n## Application ownership\n\n| Owner | Responsibility |\n| --- | --- |\n| `a.js`, `sw.js` | x |\n| `i18n-en.json` | generated `i18n.js` |\n\n## Next\n\n`b.js` mentioned outside the table.\n";
  const fired = run("ownership-table", { ...SHELL, "CLAUDE.md": claude, "i18n.js": "" });
  assert.deepEqual(fired.map((v) => [v.file, v.match]), [["CLAUDE.md", "b.js"]]);
  assert.deepEqual(run("ownership-table", { ...SHELL, "CLAUDE.md": claude.replace("`a.js`, `sw.js`", "`a.js`, `b.js`, `sw.js`") }), []);
});

test("draft-store-owner: app.js may not mutate the DraftV2 checkpoint the durable owner holds", () => {
  const app = readFileSync(`${ROOT}app.js`, "utf8"), durable = readFileSync(`${ROOT}durable-state.js`, "utf8");
  assert.deepEqual(run("draft-store-owner", { "app.js": app, "durable-state.js": durable }), []);
  const fired = run("draft-store-owner", { "app.js": `${app}\nasync function legacyCheckpointMutation(){\n  DraftStore.writeV2Checkpoint({});\n}\n`, "durable-state.js": durable });
  assert.equal(fired.length, 1);
  assert.match(fired[0].message, /app\.js still mutates DraftV2 checkpoint state/);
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
