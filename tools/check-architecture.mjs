#!/usr/bin/env node
/**
 * The repository architecture checker (ADR 0027, decision 5; Plan 087 packet T1). It owns the structural rules of the
 * layer map in docs/architecture/README.md that a static reading can decide. Pure static analysis: it reads files and
 * never executes them.
 *
 *   node tools/check-architecture.mjs            exit 1 on a violation outside the baseline or a stale baseline entry
 *   node tools/check-architecture.mjs --prune    rewrite the baseline without stale entries and with lowered counts
 *                                                (it never adds an entry: a new violation is fixed, not baselined)
 *   node tools/check-architecture.mjs --seams    rewrite tools/test-seams.json from the seams the tree assigns
 *
 * Each rule is a function of a read-only repository model that returns violations
 * `{ rule, file, line, match, message }`. `match` is the stable key a baseline entry names (a global, a key, a token),
 * never a line number. Today's violations live in tools/architecture-baseline.json, one entry per (file, match) with
 * the number of occurrences it allows; the baseline may only shrink. test/architecture-check.mjs holds the negative
 * controls: each rule fires on a minimal violating input and stays quiet on a conforming one.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseIndexHtml, parseServiceWorker } from "./release-inventory.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BASELINE_PATH = "tools/architecture-baseline.json";
export const SEAM_MANIFEST_PATH = "tools/test-seams.json";

// ------------------------------------------------------------------------------------------------ lexical scanning

const REGEX_PREFIX_WORDS = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "instanceof", "yield", "await"]);

/**
 * `code` is the source with comments and the contents of strings, templates and regexes replaced by spaces (newlines
 * and offsets kept, delimiters kept, template `${}` expressions kept as code). `strings` lists each string literal and
 * each static template chunk with its value and offset.
 */
export function scanSource(source) {
  const text = String(source ?? "");
  const out = text.split("");
  const strings = [];
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " "; };
  const templateDepth = []; // brace depth at which each open `${` returns to its template
  let depth = 0;
  let last = ""; // last significant code character, for the regex/division decision
  let lastWord = "";
  let i = 0;
  const readTemplateChunk = (start) => {
    let j = start, value = "";
    while (j < text.length) {
      const c = text[j];
      if (c === "\\") { value += text[j + 1] ?? ""; j += 2; continue; }
      if (c === "`") { if (value) strings.push({ value, index: start, kind: "template" }); blank(start, j); return { end: j + 1, open: false }; }
      if (c === "$" && text[j + 1] === "{") { if (value) strings.push({ value, index: start, kind: "template" }); blank(start, j); return { end: j + 2, open: true }; }
      value += c; j++;
    }
    blank(start, j);
    return { end: j, open: false };
  };
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") { const end = text.indexOf("\n", i); const stop = end < 0 ? text.length : end; blank(i, stop); i = stop; continue; }
    if (c === "/" && text[i + 1] === "*") { const end = text.indexOf("*/", i + 2); const stop = end < 0 ? text.length : end + 2; blank(i, stop); i = stop; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, value = "";
      while (j < text.length && text[j] !== c && text[j] !== "\n") { if (text[j] === "\\") { value += text[j + 1] ?? ""; j += 2; } else value += text[j++]; }
      strings.push({ value, index: i, kind: "string" });
      blank(i + 1, j); i = j + 1; last = "a"; lastWord = ""; continue;
    }
    if (c === "`") {
      const chunk = readTemplateChunk(i + 1);
      if (chunk.open) { templateDepth.push(depth); depth++; last = "{"; } else last = "a";
      i = chunk.end; lastWord = ""; continue;
    }
    if (c === "/" && (!last || "(,=:[!&|?{};+-*%<>~^".includes(last) || REGEX_PREFIX_WORDS.has(lastWord))) {
      let j = i + 1, inClass = false;
      while (j < text.length && text[j] !== "\n") {
        if (text[j] === "\\") { j += 2; continue; }
        if (text[j] === "[") inClass = true; else if (text[j] === "]") inClass = false;
        else if (text[j] === "/" && !inClass) break;
        j++;
      }
      blank(i + 1, j);
      i = j + 1;
      while (/[a-z]/i.test(text[i] ?? "")) i++;
      last = "a"; lastWord = ""; continue;
    }
    if (c === "{") depth++;
    if (c === "}") {
      if (templateDepth.length && templateDepth[templateDepth.length - 1] === depth - 1) {
        templateDepth.pop(); depth--;
        const chunk = readTemplateChunk(i + 1);
        if (chunk.open) { templateDepth.push(depth); depth++; last = "{"; } else last = "a";
        i = chunk.end; lastWord = ""; continue;
      }
      depth--;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i; while (/[\w$]/.test(text[j] ?? "")) j++;
      lastWord = text.slice(i, j); last = "a"; i = j; continue;
    }
    if (!/\s/.test(c)) { last = c; lastWord = ""; }
    i++;
  }
  return { code: out.join(""), strings };
}

const lineStarts = new Map();
/** 1-based line of an offset. */
function lineOf(text, index) {
  let starts = lineStarts.get(text);
  if (!starts) {
    starts = [0];
    for (let k = 0; k < text.length; k++) if (text.charCodeAt(k) === 10) starts.push(k + 1);
    lineStarts.set(text, starts);
  }
  let low = 0, high = starts.length - 1;
  while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid] <= index) low = mid; else high = mid - 1; }
  return low + 1;
}

const BLOCK_KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "with"]);

/**
 * Function bodies in code-only text: `{ start, end, literal }` where [start, end) is the body (a braced body, or the
 * expression of a concise arrow) and `literal` is where the function literal begins. A `{` is a function body when it
 * follows `=>`, or follows `)` whose `(` is not the head of if/for/while/switch/catch/with.
 */
function functionBodies(code) {
  const parens = new Map(), braces = new Map();
  const stack = [];
  for (let k = 0; k < code.length; k++) {
    const c = code[k];
    if (c === "(" || c === "{" || c === "[") stack.push([c, k]);
    else if (c === ")" || c === "}" || c === "]") {
      const open = stack.pop();
      if (!open) continue;
      if (c === ")") parens.set(k, open[1]); else if (c === "}") braces.set(open[1], k);
    }
  }
  const previous = (k) => { let j = k - 1; while (j >= 0 && /\s/.test(code[j])) j--; return j; };
  const wordBefore = (k) => { let j = previous(k); const end = j + 1; while (j >= 0 && /[\w$]/.test(code[j])) j--; return [code.slice(j + 1, end), j + 1]; };
  const literalStart = (paramsOpen) => {
    const [word, at] = wordBefore(paramsOpen);
    if (!word) return paramsOpen;
    if (word === "function") return at;
    const [before, beforeAt] = wordBefore(at);
    if (before === "function" || before === "get" || before === "set" || before === "async") return beforeAt;
    return at;
  };
  const bodies = [];
  for (let k = 0; k < code.length; k++) {
    if (code[k] === "=" && code[k + 1] === ">") {
      let j = k + 2; while (/\s/.test(code[j] ?? "")) j++;
      const p = previous(k);
      const literal = code[p] === ")" ? parens.get(p) ?? p : wordBefore(k)[1];
      if (code[j] === "{") { if (braces.has(j)) bodies.push({ start: j, end: braces.get(j) + 1, literal }); continue; }
      let d = 0, e = j;
      for (; e < code.length; e++) {
        const c = code[e];
        if ("([{".includes(c)) d++;
        else if (")]}".includes(c)) { if (d === 0) break; d--; }
        else if ((c === "," || c === ";") && d === 0) break;
      }
      bodies.push({ start: j, end: e, literal });
      continue;
    }
    if (code[k] !== "{" || !braces.has(k)) continue;
    const p = previous(k);
    if (code[p] !== ")" || !parens.has(p)) continue;
    const open = parens.get(p);
    const [word] = wordBefore(open);
    if (BLOCK_KEYWORDS.has(word)) continue;
    bodies.push({ start: k, end: braces.get(k) + 1, literal: literalStart(open) });
  }
  return bodies;
}

/**
 * Predicate: does the code at an offset run when the script loads? Top-level code runs; so does the body of a
 * top-level function literal written as an expression after `(` or `,` (the module IIFE and the factory argument of
 * its wrapper). Every other function body runs only when called. A nested IIFE is treated as call-time: the check
 * may miss such a read, it never invents one.
 */
function loadTimePredicate(code) {
  const bodies = functionBodies(code);
  const enclosing = (pos) => bodies.filter((b) => b.start <= pos && pos < b.end);
  const immediate = bodies.filter((body) => {
    if (bodies.some((outer) => outer !== body && outer.start <= body.literal && body.literal < outer.end)) return false;
    let j = body.literal - 1; while (j >= 0 && /\s/.test(code[j])) j--;
    return code[j] === "(" || code[j] === ",";
  });
  const immediateSet = new Set(immediate);
  return (pos) => enclosing(pos).every((body) => immediateSet.has(body));
}

/** The body range [start, end) of `function <name>(...) {...}` in code-only text, or null. */
function namedFunctionBody(code, name) {
  const at = code.search(new RegExp(`\\bfunction\\s+${name}\\s*\\(`));
  if (at < 0) return null;
  return functionBodies(code).find((body) => body.literal === at) ?? null;
}

// --------------------------------------------------------------------------------------------- the repository model

/** A model over `{ path: text }`; every path is tracked. Tests feed synthetic repositories through it. */
export function createModel(files) {
  const map = new Map(Object.entries(files));
  return modelOver([...map.keys()].sort(), (path) => map.get(path) ?? null);
}

function modelOver(tracked, read) {
  const cache = new Map();
  const text = (path) => { if (!cache.has(path)) cache.set(path, read(path)); return cache.get(path); };
  const scans = new Map();
  const scan = (path) => { if (!scans.has(path)) scans.set(path, scanSource(text(path) ?? "")); return scans.get(path); };
  let inventory;
  return {
    tracked,
    text,
    scan,
    has: (path) => tracked.includes(path),
    rootScripts: tracked.filter((path) => !path.includes("/") && path.endsWith(".js")),
    get inventory() {
      if (!inventory) {
        const worker = text("sw.js"), index = text("index.html");
        inventory = { ...(worker == null ? { assets: [] } : parseServiceWorker(worker)), ...parseIndexHtml(index ?? "") };
      }
      return inventory;
    },
  };
}

/** The working tree at `root`: the files git tracks plus untracked files it does not ignore (a new, uncommitted
 *  script is checked before its first commit). */
export function readRepository(root = ROOT) {
  const tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0").filter(Boolean);
  return modelOver([...new Set(tracked)].sort(), (path) => { try { return readFileSync(join(root, path), "utf8"); } catch { return null; } });
}

const violation = (rule, file, line, match, message) => ({ rule, file, line, match, message });
const lineOfTag = (html, needle) => { const at = html.indexOf(needle); return at < 0 ? 1 : lineOf(html, at); };

// ------------------------------------------------------------------------------------------------------- the rules

/** Root scripts that are not page scripts, each with its reason. Everything else at the root is loaded by index.html. */
export const NOT_PAGE_SCRIPTS = new Map([
  ["sw.js", "the service worker: app.js registers it, it is never a page script"],
]);

/** Every root module the release ships: the page scripts index.html loads, and the declared non-page scripts. */
export function expectedRootModules(model) {
  const pageScripts = model.inventory.scripts.filter((s) => !s.external && !s.path.slice(1).includes("/")).map((s) => s.path.slice(1));
  return [...new Set([...pageScripts, ...NOT_PAGE_SCRIPTS.keys()])].sort();
}

function releaseInventory(model) {
  const id = "release-inventory", out = [];
  const html = model.text("index.html") ?? "";
  const { scripts, stylesheets, assets } = model.inventory;
  const precached = new Set(assets.map((asset) => asset.path + asset.search));
  const local = [...scripts.map((s) => ({ url: s.src, path: s.path, search: s.search, external: s.external })),
    ...stylesheets.map((s) => ({ url: s.href, path: s.path, search: s.search, external: s.external }))].filter((s) => !s.external);
  for (const tag of local) {
    const file = tag.path.slice(1);
    if (!precached.has(tag.path + tag.search)) {
      out.push(violation(id, "index.html", lineOfTag(html, `"${tag.url}"`), tag.url,
        `index.html loads ${tag.url} but sw.js ASSETS does not precache "./${tag.url}"; add that exact URL (same ?v=) to ASSETS, or the offline shell misses it`));
    }
    if (!model.has(file)) {
      out.push(violation(id, "index.html", lineOfTag(html, `"${tag.url}"`), file,
        `index.html loads ${file}, which git does not track; commit the file or remove the tag`));
    }
  }
  const loaded = new Set(scripts.filter((s) => !s.external).map((s) => s.path.slice(1)));
  for (const file of model.rootScripts) {
    if (loaded.has(file) || NOT_PAGE_SCRIPTS.has(file)) continue;
    out.push(violation(id, file, 1, file,
      `${file} is a root script that index.html does not load; add its <script> tag (and its sw.js precache URL), or, if it is not a page script, add it with a reason to NOT_PAGE_SCRIPTS in tools/check-architecture.mjs`));
  }
  for (const [file] of NOT_PAGE_SCRIPTS) {
    if (!model.has(file) || loaded.has(file)) {
      out.push(violation(id, "tools/check-architecture.mjs", 1, file,
        `NOT_PAGE_SCRIPTS lists ${file}, but ${model.has(file) ? "index.html loads it" : "git does not track it"}; remove the entry`));
    }
  }
  return out;
}

/** The globals a script defines: `<root>.<Name> = ...` at any depth (the export assignment). */
function definedGlobals(code) {
  const names = new Set();
  for (const [, name] of code.matchAll(/\b(?:root|global|globalThis|window|self)\.([A-Za-z_$][\w$]*)\s*=(?![=>])/g)) {
    if (/^[A-Z]/.test(name) || name === "mountProgramEditor") names.add(name);
  }
  return names;
}

/** The pages whose script order is a dependency order. Their `src` paths are repository paths (the sibling sites are
 *  assembled with the root scripts beside their own directory). */
const PAGES = ["index.html", "studio/index.html", "programlab/index.html"];

function loadOrder(model) {
  const id = "load-order", out = [];
  for (const page of PAGES) {
    const html = model.text(page);
    if (html == null) continue;
    const files = parseIndexHtml(html).scripts.filter((s) => !s.external).map((s) => s.path.slice(1))
      .filter((file) => file.endsWith(".js") && !file.startsWith("vendor/") && model.text(file) != null);
    const firstDefiner = new Map();
    files.forEach((file, index) => {
      for (const name of definedGlobals(model.scan(file).code)) if (!firstDefiner.has(name)) firstDefiner.set(name, index);
    });
    files.forEach((file, index) => {
      const code = model.scan(file).code;
      const own = definedGlobals(code);
      const later = [...firstDefiner].filter(([name, at]) => at > index && !own.has(name)).map(([name]) => name.replace(/\$/g, "\\$"));
      if (!later.length) return;
      const atLoad = loadTimePredicate(code);
      const pattern = new RegExp(`(?<![\\w$])(${later.join("|")})(?![\\w$])`, "g");
      for (const match of code.matchAll(pattern)) {
        if (/^\s*=(?![=>])/.test(code.slice(match.index + match[1].length, match.index + match[1].length + 3))) continue;
        if (!atLoad(match.index)) continue;
        const definer = files[firstDefiner.get(match[1])];
        out.push(violation(id, file, lineOf(code, match.index), match[1],
          `${file} reads ${match[1]} while it loads, but ${match[1]} is defined by ${definer}, which ${page} loads after ${file}; read it inside the function that needs it (call time), or move the dependency above ${file}`));
      }
    });
  }
  return out;
}

/** Third-party runtimes and their doors. `inside` names the functions of an allowed file the access must sit in. */
const RUNTIME_DOORS = [
  { name: "Motion", runtime: "the Motion runtime", pattern: /(?:\b(?:window|root|globalThis|self|global)\.Motion\b|(?<![\w$.])Motion\s*\.)/g,
    doors: [{ file: "motion-layer.js" }], instead: "call the motion layer (RepForgeMotion) instead" },
  { name: "posthog", runtime: "the analytics SDK", pattern: /(?<![\w$])posthog(?![\w$])/g,
    doors: [{ file: "posthog-init.js" }], instead: "emit through RepForgeTelemetry, which forwards to posthog-init.js" },
  { name: "DndKit", runtime: "@dnd-kit", pattern: /(?<![\w$])(?:DndKit|RepForgeDndRuntime)(?![\w$])/g,
    doors: [{ file: "program-editor.js" }, { file: "app.js", inside: ["mountSessionSorting", "teardownSessionSorting"] }],
    instead: "mount sorting through program-editor.js, or through mountSessionSorting in app.js (the two callers AGENTS.md names)" },
];

function runtimeDoors(model) {
  const id = "runtime-doors", out = [];
  for (const file of model.rootScripts) {
    const { code } = model.scan(file);
    for (const door of RUNTIME_DOORS) {
      const allowed = door.doors.find((d) => d.file === file);
      if (allowed && !allowed.inside) continue;
      const ranges = (allowed?.inside ?? []).map((name) => namedFunctionBody(code, name)).filter(Boolean);
      for (const match of code.matchAll(door.pattern)) {
        if (ranges.some((r) => r.start <= match.index && match.index < r.end)) continue;
        out.push(violation(id, file, lineOf(code, match.index), door.name,
          `${file} reaches ${door.runtime} directly (${match[0].trim()}); only ${door.doors.map((d) => d.inside ? `${d.file} (${d.inside.join(", ")})` : d.file).join(" and ")} may; ${door.instead}`));
      }
    }
  }
  return out;
}

/**
 * Storage names and their owners: from where each name is defined today and from AGENTS.md's storage paragraphs.
 * Names are frozen forever (older tabs and installed builds still use them); a new key gets a row here.
 */
export const STORAGE_OWNERS = new Map([
  ["repforge_v1", "durable-state.js"], ["repforge_draft_v1", "durable-state.js"], ["repforge_pending_v1", "durable-state.js"],
  ["repforge", "durable-state.js"], ["kv", "durable-state.js"],
  ["repforge:state-write", "durable-state.js"], ["repforge:draft-write", "durable-state.js"],
  ["repforge_telemetry_enabled_v1", "telemetry.js"], ["repforge_telemetry_identity_v1", "telemetry.js"],
  ["repforge_telemetry_install_transfer_emitted_v1", "telemetry.js"],
  ["repforge_setup_v1", "shared-setup.js"],
  ["repforge_transfer_v1", "install-transfer.js"], ["repforge_transfer_credentials_v1", "install-transfer.js"],
  ["install-transfer", "install-transfer.js"],
  ["repforge_ui_v1", "app.js"], ["repforge_rest_v1", "app.js"], ["repforge_rest_ended_v1", "app.js"],
  ["repforge_freeform_session_v1", "app.js"], ["repforge_import_source_v1", "app.js"], ["repforge_import_ranges_v1", "app.js"],
  ["repforge_entry_review_v1", "app.js"], ["repforge_program_setup_draft_v1", "app.js"], ["repforge_notify_v1", "app.js"],
  ["repforge_share_attribution_v1", "app.js"], ["repforge_install_import_v1", "app.js"],
  ["repforge_install_transfer_v1", "app.js"], ["repforge_install_transfer_freeze_v1", "app.js"],
  ["repforge_transfer_inbound_v1", "app.js"], ["repforge_transfer_outbound_v1", "app.js"],
]);
/** Exact-literal names (database, store, locks); every other name is found as a `repforge_*` prefix of a literal. */
const EXACT_STORAGE_NAMES = new Set(["repforge", "kv", "repforge:state-write", "repforge:draft-write", "install-transfer"]);
/** Files whose literals are not storage access. index.html's pre-paint script is outside the rule (root *.js only). */
const STORAGE_EXEMPT = new Map([["i18n.js", "generated translated copy: a key named there is text shown to the user"]]);

function storageKeyOwnership(model) {
  const id = "storage-key-ownership", out = [];
  for (const file of model.rootScripts) {
    if (STORAGE_EXEMPT.has(file)) continue;
    const text = model.text(file) ?? "";
    for (const literal of model.scan(file).strings) {
      const names = EXACT_STORAGE_NAMES.has(literal.value) ? [literal.value]
        : [...literal.value.matchAll(/(?<![\w-])repforge_[a-z0-9_]*[a-z0-9]/g)].map((m) => m[0]);
      for (const name of names) {
        const owner = STORAGE_OWNERS.get(name);
        if (owner === file) continue;
        out.push(violation(id, file, lineOf(text, literal.index), name, owner
          ? `${file} names the storage key ${name}, which ${owner} owns; import the constant or call ${owner}'s interface instead of repeating the name`
          : `${file} names the storage key ${name}, which has no row in the owner table; add it to STORAGE_OWNERS in tools/check-architecture.mjs with the module that owns it`));
      }
    }
  }
  return out;
}

/**
 * Layer 0 (primitives) and layer 1 (domain) modules of the layer map (docs/architecture/README.md, Plan 087; keep
 * this list in step with the map's table). They take time, storage and the network as arguments.
 */
export const PURE_LAYERS = new Map([
  ...["exercise-metrics", "engine-policy", "generation-identity", "generation-candidates", "generation-layout", "calibration-gauge",
    "effort-calibration", "starting-loads", "warmup-suggestions", "schedule", "rest-timer", "qr-code", "unsupported-workout-grammar",
    "trainer-relay-contract", "install-policy", "guide-registry"].map((name) => [`${name}.js`, 0]),
  ...["exercise-catalog", "program-compiler", "program-entry", "program-entry-adapter", "program-transition", "program-review",
    "workout-draft", "progression-engine", "progress-model", "shared-setup", "trainer-documents", "install-transfer-contract",
    "telemetry"].map((name) => [`${name}.js`, 1]),
]);
const PLATFORM = [
  { token: "document", pattern: /(?:(?<![\w$.])|\b(?:root|window|globalThis|self)\.)document(?![\w$])/g },
  { token: "localStorage", pattern: /(?:(?<![\w$.])|\b(?:root|window|globalThis|self)\.)localStorage(?![\w$])/g },
  { token: "sessionStorage", pattern: /(?:(?<![\w$.])|\b(?:root|window|globalThis|self)\.)sessionStorage(?![\w$])/g },
  { token: "indexedDB", pattern: /(?:(?<![\w$.])|\b(?:root|window|globalThis|self)\.)indexedDB(?![\w$])/g },
  { token: "navigator", pattern: /(?:(?<![\w$.])|\b(?:root|window|globalThis|self)\.)navigator(?![\w$])/g },
  { token: "fetch(", pattern: /(?:(?<![\w$.])|\b(?:root|window|globalThis|self)\.)fetch\s*\(/g },
  { token: "window.", pattern: /(?<![\w$.])window\s*\.(?!\s*(?:document|localStorage|sessionStorage|indexedDB|navigator|fetch)(?![\w$]))/g },
];

/**
 * Names a file binds itself (a const/let/var, or a parameter of one of its functions). A bare `document` in a file
 * that names a local `document` is that local, so only the `root.`/`window.` forms count there: the check may miss a
 * global access in such a file, it does not invent one.
 */
function localBindings(code) {
  const names = new Set();
  for (const [, name] of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) names.add(name);
  for (const body of functionBodies(code)) {
    for (const [name] of code.slice(body.literal, body.start).matchAll(/[A-Za-z_$][\w$]*/g)) names.add(name);
  }
  return names;
}

function layerPurity(model) {
  const id = "layer-purity", out = [];
  for (const file of model.rootScripts) {
    if (!PURE_LAYERS.has(file)) continue;
    const { code } = model.scan(file);
    const locals = localBindings(code);
    for (const { token, pattern } of PLATFORM) {
      for (const match of code.matchAll(pattern)) {
        const bare = !/\./.test(match[0].replace(/\.$/, "")) && token !== "window.";
        if (bare && locals.has(token.replace(/\($/, ""))) continue;
        const after = code.slice(match.index + match[0].length, match.index + match[0].length + 3);
        let before = match.index - 1; while (before >= 0 && /\s/.test(code[before])) before--;
        if (/^\s*:(?!:)/.test(after) && (code[before] === "{" || code[before] === ",")) continue; // an object key
        out.push(violation(id, file, lineOf(code, match.index), token,
          `${file} is a layer ${PURE_LAYERS.get(file)} module and touches ${token.replace(/[.(]$/, "")}; take the platform service as an argument or an injected host, or move the code to its adapter (layer 2)`));
      }
    }
  }
  return out;
}

const SEAM_ASSIGNMENT = /\b(?:window|globalThis|root|self|global)\.(__repforge\w+)\s*=(?![=>])|defineProperty\(\s*(?:window|globalThis|root)\s*,\s*["'](__repforge\w+)["']/g;
const SEAM_READER_SCOPE = /^(?:test|tools|programlab|studio)\/|^[^/]+\.(?:js|html)$/;
const SEAM_READER_EXCLUDED = new Set([SEAM_MANIFEST_PATH, BASELINE_PATH, "tools/check-architecture.mjs", "test/architecture-check.mjs"]);

/** Every seam root modules assign: `{ name, file, line }`, first assignment per (name, file). */
export function assignedSeams(model) {
  const seams = new Map();
  for (const file of model.rootScripts) {
    const text = model.text(file) ?? "", { code } = model.scan(file);
    for (const match of text.matchAll(SEAM_ASSIGNMENT)) {
      if (code[match.index] !== text[match.index]) continue; // inside a comment or a string
      const name = match[1] || match[2];
      const key = `${file}\0${name}`;
      if (!seams.has(key)) seams.set(key, { name, file, line: lineOf(text, match.index) });
    }
  }
  return [...seams.values()].sort((a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name));
}

/**
 * A read of a seam in the file that assigns it, other than the assignment itself, in code (not a comment or a string).
 * Such a seam has a production consumer: it is an interface in use, not dead (app.js calls
 * __repforgeStageGuidedManualRepair through its window name). The rule asks for a consumer, not for a test.
 */
function readInOwnFile(model, seam) {
  const { code } = model.scan(seam.file);
  const assignments = [...code.matchAll(SEAM_ASSIGNMENT)].filter((m) => (m[1] || m[2]) === seam.name).map((m) => [m.index, m.index + m[0].length]);
  const word = new RegExp(`(?<![\\w$])${seam.name}(?![\\w$])`, "g");
  return [...code.matchAll(word)].some((m) => !assignments.some(([from, to]) => from <= m.index && m.index < to));
}

function readSeamManifest(model) {
  const text = model.text(SEAM_MANIFEST_PATH);
  if (text == null) return { seams: [] };
  return JSON.parse(text);
}

function testSeams(model) {
  const id = "test-seams", out = [];
  const manifest = readSeamManifest(model);
  const listed = new Set(manifest.seams.map((s) => `${s.file}\0${s.name}`));
  const assigned = assignedSeams(model);
  const assignedKeys = new Set(assigned.map((s) => `${s.file}\0${s.name}`));
  for (const seam of assigned) {
    if (listed.has(`${seam.file}\0${seam.name}`)) continue;
    out.push(violation(id, seam.file, seam.line, seam.name,
      `${seam.file} exposes the test seam ${seam.name}, which ${SEAM_MANIFEST_PATH} does not list; add { "name": "${seam.name}", "file": "${seam.file}" } there (node tools/check-architecture.mjs --seams) and give it a reader, or remove the hook`));
  }
  const manifestText = model.text(SEAM_MANIFEST_PATH) ?? "";
  const readers = model.tracked.filter((path) => SEAM_READER_SCOPE.test(path) && !SEAM_READER_EXCLUDED.has(path) && /\.(?:m?js|html|json)$/.test(path));
  for (const seam of manifest.seams) {
    if (!assignedKeys.has(`${seam.file}\0${seam.name}`)) {
      out.push(violation(id, SEAM_MANIFEST_PATH, lineOfTag(manifestText, `"${seam.name}"`), seam.name,
        `${SEAM_MANIFEST_PATH} lists ${seam.name} in ${seam.file}, which no longer assigns it; remove the entry (node tools/check-architecture.mjs --seams)`));
      continue;
    }
    const word = new RegExp(`(?<![\\w$])${seam.name}(?![\\w$])`);
    const read = readers.some((path) => path !== seam.file && word.test(model.text(path) ?? "")) || readInOwnFile(model, seam);
    if (read) continue;
    const at = assigned.find((s) => s.file === seam.file && s.name === seam.name);
    out.push(violation(id, seam.file, at.line, seam.name,
      `${seam.file} exposes the test seam ${seam.name}, which has no reader in test/, tools/, programlab/, studio/, another root file or its own code outside the assignment; delete the hook, or add the test that needs it`));
  }
  return out;
}

/** Generated root scripts the ownership table covers through their source file. */
const GENERATED = new Map([["i18n.js", "i18n-en.json"], ["exercises.js", "tools/exercise-curation.json"]]);

function ownershipTable(model) {
  const id = "ownership-table", out = [];
  const text = model.text("CLAUDE.md") ?? "";
  const start = text.search(/^## Application ownership\b/m);
  const heading = start < 0 ? 1 : lineOf(text, start);
  const section = start < 0 ? "" : text.slice(start).split(/\n## /)[0];
  const named = new Set();
  for (const row of section.split("\n").filter((line) => line.startsWith("|"))) {
    const firstCell = row.split("|")[1] ?? "";
    for (const [, name] of firstCell.matchAll(/`([^`]+)`/g)) named.add(name);
  }
  for (const file of model.rootScripts) {
    const needed = GENERATED.get(file) ?? file;
    if (named.has(needed)) continue;
    out.push(violation(id, "CLAUDE.md", heading, file,
      `${file} is a root module that the CLAUDE.md "Application ownership" table does not name; add it to the first column of the row that owns it${GENERATED.has(file) ? ` (a generated file is named through its source, ${needed})` : ""}`));
  }
  return out;
}

/** The draft-store ownership rule moved out of tools/move-draft-store-owner.mjs --check, unchanged in what it asserts. */
export function draftStoreProblems(app, durable) {
  const problems = [];
  const fail = (message) => problems.push(message);
  if (!app.includes("const DraftStore=DurableState.DraftStore;")) fail("app.js does not use the durable owner");
  if (app.includes("const DraftStore={")) fail("app.js still defines DraftStore algorithms");
  if (!durable.includes("  const DraftStore={")) fail("durable-state.js does not define DraftStore");
  if (!durable.includes("    DraftStore,")) fail("durable-state.js does not export DraftStore");
  if (!durable.includes("  async function reconcileV2Checkpoint(read,label){") || !durable.includes("    reconcileV2Checkpoint,"))
    fail("durable-state.js does not own and export V2 checkpoint reconciliation");
  if (!/async function reconcileV2Checkpoint\(read,label\)\{\s*return DurableState\.reconcileV2Checkpoint\(read,label\)\}/.test(app))
    fail("app.js checkpoint reconciliation is not forwarding-only");
  if (/DraftStore\.(?:writeV2Checkpoint|publishCanonical|v2Tombstone)\(/.test(app)) fail("app.js still mutates DraftV2 checkpoint state");
  if (!durable.includes("function currentStateSnapshot()")) fail("live-state host boundary is missing");
  if (/localStorage\.removeItem\(KEY\)/.test(app) || /idbDel\(KEY\)/.test(app)) fail("app.js directly deletes a primary durable replica");
  if (/indexedDB\.open\(DB/.test(app)) fail("app.js still defines IndexedDB primitives");
  return problems;
}

function draftStoreOwner(model) {
  return draftStoreProblems(model.text("app.js") ?? "", model.text("durable-state.js") ?? "").map((problem) =>
    violation("draft-store-owner", problem.startsWith("durable-state.js") || problem.startsWith("live-state") ? "durable-state.js" : "app.js", 1, problem,
      `draft-store ownership: ${problem}; durable-state.js owns DraftStore and the DraftV2 checkpoint, and app.js only forwards to it`));
}

function uiPrimitives(model) {
  const id = "ui-primitives", file = "app.js", out = [];
  const { code, strings } = model.scan(file);
  const literals = new Map(strings.filter((literal) => literal.kind === "string").map((literal) => [literal.index, literal.value]));
  const names = new Map([...code.matchAll(/^(?:async )?(function\s+([\w$]+)\s*\()/gm)]
    .map((match) => [match.index + match[0].indexOf(match[1]), match[2]]));
  const bodies = functionBodies(code).filter((body) => names.has(body.literal));
  const ownerAt = (index) => names.get(bodies.find((body) => body.start <= index && index < body.end)?.literal);
  const report = (index, match, message) => out.push(violation(id, file, lineOf(code, index), match, message));

  for (const match of code.matchAll(/\.\s*execCommand\s*\(\s*(?=["'])/g)) {
    if (literals.get(match.index + match[0].length) === "copy" && ownerAt(match.index) !== "copyToClipboard") {
      report(match.index, "execCommand(copy)", "use copyToClipboard for the clipboard fallback");
    }
  }
  const modalChecks = [
    /\b([\w$]+)\s*\.\s*hidden\s*&&\s*!\(\s*activeModal\s*&&\s*activeModal\s*\.\s*el\s*===\s*\1(?![\w$.])/g,
    /\b([\w$]+)\s*\.\s*hidden\s*&&\s*activeModal\s*\?\.\s*el\s*!==\s*\1(?![\w$.])/g,
    /!\s*([\w$]+)\s*\.\s*hidden\s*\|\|\s*(?:activeModal\s*\?\.\s*el|\(\s*activeModal\s*&&\s*activeModal\s*\.\s*el)\s*===\s*\1(?![\w$.])/g,
  ];
  for (const pattern of modalChecks) {
    for (const match of code.matchAll(pattern)) {
      if (ownerAt(match.index) !== "modalShown") report(match.index, "modal-shown", "use modalShown for the modal visibility guard");
    }
  }
  for (const match of code.matchAll(/\bclassList\s*\.\s*add\s*\(\s*(?=["'])/g)) {
    if (literals.get(match.index + match[0].length) !== "is-sheet-open") continue;
    const owner = ownerAt(match.index);
    if (owner !== "openSheet") {
      report(match.index, owner ? `is-sheet-open in ${owner}` : "is-sheet-open", "use openSheet for the standard opening sequence");
    }
  }
  return out;
}

const inOrder = (check) => (model) => check(model).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
export const RULES = [
  { id: "release-inventory", check: inOrder(releaseInventory) },
  { id: "load-order", check: inOrder(loadOrder) },
  { id: "runtime-doors", check: inOrder(runtimeDoors) },
  { id: "storage-key-ownership", check: inOrder(storageKeyOwnership) },
  { id: "layer-purity", check: inOrder(layerPurity) },
  { id: "test-seams", check: inOrder(testSeams) },
  { id: "ownership-table", check: inOrder(ownershipTable) },
  { id: "draft-store-owner", check: inOrder(draftStoreOwner) },
  { id: "ui-primitives", check: inOrder(uiPrimitives) },
];

// ----------------------------------------------------------------------------------------------------- the baseline

/**
 * `{ failures, stale }`: the violations no baseline entry covers (all occurrences of a (file, match) whose count grew),
 * and the entries that cover less than they claim. An entry is `{ file, match, count = 1, reason }` under its rule.
 */
export function applyBaseline(violations, baseline) {
  const rules = baseline?.rules ?? {};
  const known = new Set(RULES.map((rule) => rule.id));
  const groups = new Map();
  for (const v of violations) {
    const key = `${v.rule}\0${v.file}\0${v.match}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }
  const failures = [], stale = [], used = new Set();
  const staleEntry = (rule, entry, message) => stale.push(violation(rule, BASELINE_PATH, 1, entry.match, message));
  for (const [rule, entries] of Object.entries(rules)) {
    for (const entry of entries) {
      if (!known.has(rule)) { staleEntry(rule, entry, `the baseline names the unknown rule ${rule}; remove the entry`); continue; }
      const key = `${rule}\0${entry.file}\0${entry.match}`;
      const found = groups.get(key)?.length ?? 0;
      const count = entry.count ?? 1;
      used.add(key);
      if (found === 0) staleEntry(rule, entry, `the baseline entry ${rule} ${entry.file} "${entry.match}" no longer matches anything; remove it (node tools/check-architecture.mjs --prune): the baseline only shrinks`);
      else if (found < count) staleEntry(rule, entry, `the baseline entry ${rule} ${entry.file} "${entry.match}" allows ${count} but ${found} remain; lower its count to ${found} (node tools/check-architecture.mjs --prune)`);
      else if (found > count) failures.push(...groups.get(key).map((v) => ({ ...v, message: `${v.message} [${found} found, the baseline allows ${count}: fix the new one]` })));
    }
  }
  for (const [key, list] of groups) if (!used.has(key)) failures.push(...list);
  return { failures, stale };
}

/** The baseline with stale entries removed and counts lowered to what remains. Never adds an entry. */
export function pruneBaseline(violations, baseline) {
  const counts = new Map();
  for (const v of violations) { const key = `${v.rule}\0${v.file}\0${v.match}`; counts.set(key, (counts.get(key) ?? 0) + 1); }
  const rules = {};
  for (const [rule, entries] of Object.entries(baseline.rules ?? {})) {
    const kept = entries.flatMap((entry) => {
      const found = counts.get(`${rule}\0${entry.file}\0${entry.match}`) ?? 0;
      if (!found) return [];
      const count = Math.min(entry.count ?? 1, found);
      if (count > 1) return [{ ...entry, count }]; // the key keeps its place
      const { count: _drop, ...rest } = entry;
      return [rest];
    });
    if (kept.length) rules[rule] = kept;
  }
  return { ...baseline, rules };
}

export const formatViolation = (v) => `${v.file}:${v.line}  ${v.rule}  ${v.message}`;

export function checkRepository(model = readRepository(), baseline = JSON.parse(model.text(BASELINE_PATH) ?? "{}")) {
  const violations = RULES.flatMap((rule) => rule.check(model));
  return { violations, ...applyBaseline(violations, baseline) };
}

function main(argv) {
  const started = Date.now();
  const model = readRepository();
  const baseline = JSON.parse(model.text(BASELINE_PATH) ?? "{}");
  if (argv.includes("--seams")) {
    const previous = model.text(SEAM_MANIFEST_PATH) ? JSON.parse(model.text(SEAM_MANIFEST_PATH)) : {};
    const seams = assignedSeams(model).map(({ name, file }) => ({ name, file }));
    writeFileSync(join(ROOT, SEAM_MANIFEST_PATH), `${JSON.stringify({ ...previous, seams }, null, 2)}\n`);
    console.log(`architecture: ${SEAM_MANIFEST_PATH} lists ${seams.length} seam(s)`);
    return 0;
  }
  const { violations, failures, stale } = checkRepository(model, baseline);
  if (argv.includes("--prune")) {
    writeFileSync(join(ROOT, BASELINE_PATH), `${JSON.stringify(pruneBaseline(violations, baseline), null, 2)}\n`);
    console.log(`architecture: pruned ${stale.length} stale baseline entr${stale.length === 1 ? "y" : "ies"}`);
    return 0;
  }
  for (const v of [...failures, ...stale]) console.error(formatViolation(v));
  const perRule = RULES.map((rule) => `${rule.id} ${violations.filter((v) => v.rule === rule.id).length}`).join(", ");
  if (failures.length || stale.length) {
    console.error(`architecture: ${failures.length} violation(s) outside the baseline, ${stale.length} stale baseline entr${stale.length === 1 ? "y" : "ies"}. ` +
      "Fix the code each line names; after adding or removing a window.__repforge* hook run node tools/check-architecture.mjs --seams, " +
      "and after fixing a baselined violation run node tools/check-architecture.mjs --prune. Never add a new violation to the baseline.");
    return 1;
  }
  console.log(`architecture: ${RULES.length} rules pass; baselined occurrences: ${perRule} (${Date.now() - started} ms)`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(main(process.argv.slice(2)));
