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
 *   node tools/check-architecture.mjs --record <rule>   write the first baseline of a debt-ratchet rule (it refuses a
 *                                                rule that already has one: the baseline only shrinks)
 *   node tools/check-architecture.mjs --no-contracts    skip the spawned contract checkers (the rules alone, about 2 s)
 *
 * It also runs the static contract checkers of CONTRACT_CHECKERS once each, so a doc, a policy or a fixture
 * that drifts fails the fast lane with that checker's own output.
 *
 * Each rule is a function of a read-only repository model that returns violations
 * `{ rule, file, line, match, message }`. `match` is the stable key a baseline entry names (a global, a key, a token),
 * never a line number. Today's violations live in tools/architecture-baseline.json, one entry per (file, match) with
 * the number of occurrences it allows; the baseline may only shrink. test/architecture-check.mjs holds the negative
 * controls: each rule fires on a minimal violating input and stays quiet on a conforming one.
 */
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseIndexHtml, parseServiceWorker } from "./release-inventory.mjs";
import { localBindings as tokenLocalBindings, tokenize, topLevelState, topLevelUnits } from "./app-coupling.mjs";
import { deadCss, shadowedCss } from "./architecture-css.mjs";
import {
  maxFunctionLines, maxNestingDepth, maxParams, noConditionalEmptyObjectSpread,
  noEmptyCatch, noRuntimeTypeof, noSilentCatch, noThinWrapper, noTsDirectives, noUselessCatch,
} from "./architecture-lint.mjs";
import { askedForHelp } from "./usage.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BASELINE_PATH = "tools/architecture-baseline.json";
export const SEAM_MANIFEST_PATH = "tools/test-seams.json";

// ------------------------------------------------------------------------------------------------ lexical scanning

const REGEX_PREFIX_WORDS = new Set(["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "instanceof", "yield", "await"]);
const REGEX_PREFIX_CHARS = "(,=:[!&|?{};+-*%<>~^";
const NEWLINE = 10, DOUBLE = 34, DOLLAR = 36, SINGLE = 39, STAR = 42, SLASH = 47, SQUARE_OPEN = 91, BACKSLASH = 92, SQUARE_CLOSE = 93, BACKTICK = 96, BRACE_OPEN = 123, BRACE_CLOSE = 125;
// The scanner reads tens of megabytes per run, so it classifies character codes by table: 1 starts a name, 2 continues one, 3 is a space.
const NAME_START = 1, NAME_PART = 2, SPACE = 3;
const CHAR_CLASS = Uint8Array.from({ length: 128 }, (_, code) => {
  const c = String.fromCharCode(code);
  if (/[A-Za-z_$]/.test(c)) return NAME_START;
  if (/\d/.test(c)) return NAME_PART;
  return /\s/.test(c) ? SPACE : 0;
});
const isSpaceCode = (code) => (code < 128 ? CHAR_CLASS[code] === SPACE : /\s/.test(String.fromCharCode(code)));
const isNameStart = (code) => code < 128 && CHAR_CLASS[code] === NAME_START;
const isNamePart = (code) => code < 128 && (CHAR_CLASS[code] === NAME_START || CHAR_CLASS[code] === NAME_PART);
const isLetter = (code) => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

/** Copies a source except the ranges it is told to blank, which become spaces with their newlines kept. Ranges only move forward. */
function blankingCopy(text) {
  const pieces = [];
  let copied = 0, newline = text.indexOf("\n");
  return {
    blank(from, end) {
      const to = Math.min(end, text.length);
      if (to <= from) return;
      pieces.push(text.slice(copied, from));
      let k = from;
      while (newline >= 0 && newline < to) {
        if (newline >= k) { pieces.push(" ".repeat(newline - k), "\n"); k = newline + 1; }
        newline = text.indexOf("\n", newline + 1);
      }
      pieces.push(" ".repeat(to - k));
      copied = to;
    },
    finish: () => { pieces.push(text.slice(copied)); return pieces.join(""); },
  };
}

/** The end of a regex literal's body that opens at `open`: the closing slash, or the line's end when it has none. */
function regexEnd(text, open) {
  let j = open + 1, inClass = false;
  for (; j < text.length; j++) {
    const code = text.charCodeAt(j);
    if (code === NEWLINE || (code === SLASH && !inClass)) break;
    if (code === BACKSLASH) j++;
    else if (code === SQUARE_OPEN) inClass = true;
    else if (code === SQUARE_CLOSE) inClass = false;
  }
  return j;
}

/** Reads quoted text from `start` until `stops(code, index)`: `{ end, value }`, with each escape reduced to its character. */
function quotedText(text, start, stops) {
  let value = "", from = start, j = start;
  while (j < text.length) {
    const code = text.charCodeAt(j);
    if (stops(code, j)) break;
    if (code !== BACKSLASH) { j++; continue; }
    value += text.slice(from, j) + (text[j + 1] ?? "");
    j += 2; from = j;
  }
  return { end: j, value: value + text.slice(from, j) };
}

/**
 * `code` is the source with comments and the contents of strings, templates and regexes replaced by spaces (newlines
 * and offsets kept, delimiters kept, template `${}` expressions kept as code). `strings` lists each string literal and
 * each static template chunk with its value and offset.
 */
export function scanSource(source) {
  const text = String(source ?? "");
  const out = blankingCopy(text);
  const strings = [], regexes = [], comments = [];
  const templateDepth = []; // brace depth at which each open `${` returns to its template
  let depth = 0, i = 0;
  let last = 0; // code of the last significant character, for the regex/division decision; a name or a literal counts as "a"
  let wordFrom = 0, wordTo = 0; // the last name, when nothing significant followed it
  const operand = () => { last = 97; wordTo = wordFrom = 0; };
  const comment = (stop) => { comments.push({ value: text.slice(i, stop), index: i }); out.blank(i, stop); i = stop; };
  const templateChunk = (start) => {
    const { end, value } = quotedText(text, start, (code, j) => code === BACKTICK || (code === DOLLAR && text.charCodeAt(j + 1) === BRACE_OPEN));
    if (value && end < text.length) strings.push({ value, index: start, kind: "template" });
    out.blank(start, end);
    if (end < text.length && text.charCodeAt(end) === DOLLAR) { templateDepth.push(depth); depth++; last = BRACE_OPEN; i = end + 2; }
    else { last = 97; i = end < text.length ? end + 1 : end; }
    wordTo = wordFrom = 0;
  };
  const startsRegex = () => !last || REGEX_PREFIX_CHARS.includes(String.fromCharCode(last)) || (wordTo > wordFrom && REGEX_PREFIX_WORDS.has(text.slice(wordFrom, wordTo)));
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (isNameStart(code)) {
      let j = i + 1; while (isNamePart(text.charCodeAt(j))) j++;
      operand(); wordFrom = i; wordTo = j; i = j; continue;
    }
    if (isSpaceCode(code)) { i++; continue; }
    if (code === SLASH) {
      const next = text.charCodeAt(i + 1);
      if (next === SLASH) { const end = text.indexOf("\n", i); comment(end < 0 ? text.length : end); continue; }
      if (next === STAR) { const end = text.indexOf("*/", i + 2); comment(end < 0 ? text.length : end + 2); continue; }
      if (startsRegex()) {
        const end = regexEnd(text, i);
        regexes.push({ value: text.slice(i + 1, end), index: i });
        out.blank(i + 1, end);
        i = end + 1;
        while (isLetter(text.charCodeAt(i))) i++;
        operand(); continue;
      }
    }
    if (code === DOUBLE || code === SINGLE) {
      const { end, value } = quotedText(text, i + 1, (c) => c === code || c === NEWLINE);
      strings.push({ value, index: i, kind: "string" });
      out.blank(i + 1, end); i = end + 1; operand(); continue;
    }
    if (code === BACKTICK) { templateChunk(i + 1); continue; }
    if (code === BRACE_OPEN) depth++;
    if (code === BRACE_CLOSE) {
      depth--;
      if (templateDepth.length && templateDepth[templateDepth.length - 1] === depth) { templateDepth.pop(); templateChunk(i + 1); continue; }
    }
    last = code; wordTo = wordFrom = 0;
    i++;
  }
  return { code: out.finish(), strings, regexes, comments };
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

const GLOBAL_HOLDER = "(?:root|global|globalThis|window|self)";
const GLOBAL_ASSIGNMENT = new RegExp(`\\b${GLOBAL_HOLDER}\\.([A-Za-z_$][\\w$]*)\\s*=(?![=>])`, "g");
const isModuleGlobalName = (name) => /^[A-Z]/.test(name) || name === "mountProgramEditor";

/** The globals a script defines: `<root>.<Name> = ...` at any depth (the export assignment). */
function definedGlobals(code) {
  const names = new Set();
  for (const [, name] of code.matchAll(GLOBAL_ASSIGNMENT)) if (isModuleGlobalName(name)) names.add(name);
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
    doors: [{ file: "program-editor.js" }, { file: "session-sheet-ui.js", inside: ["mountSessionSorting", "teardownSessionSorting"] }],
    instead: "mount sorting through program-editor.js or mountSessionSorting in session-sheet-ui.js" },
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
  ["repforge_freeform_session_v1", "install-transfer.js"], ["repforge_import_source_v1", "install-transfer.js"],
  ["repforge_rest_v1", "rest-timer.js"], ["repforge_rest_ended_v1", "rest-timer.js"],
  ["repforge_ui_v1", "app.js"],
  ["repforge_import_ranges_v1", "app.js"],
  ["repforge_entry_review_v1", "app.js"], ["repforge_program_setup_draft_v1", "app.js"], ["repforge_notify_v1", "app.js"],
  ["repforge_share_attribution_v1", "app.js"], ["repforge_install_import_v1", "app.js"],
  ["repforge_install_transfer_v1", "app.js"], ["repforge_install_transfer_freeze_v1", "app.js"],
  ["repforge_transfer_inbound_v1", "app.js"], ["repforge_transfer_outbound_v1", "app.js"],
  ["repforge_installed_editor_draft_v1", "app.js"], ["repforge_history_edit_draft_v1", "app.js"],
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
 * Authoritative layer map for every root JavaScript module (replaces duplicated prose tables).
 *   0 = Primitives (pure values & calculations; no DOM, storage, network, or upward refs)
 *   1 = Domain (pure business rules, validation, canonical codecs, generated static data)
 *   2 = Adapters (platform services: storage, locks, network, workers, notifications, analytics)
 *   3 = UI modules (self-contained surfaces mounted by coordinator; no app.js globals)
 *   4 = Coordinator (app.js: boot, routing, wiring)
 */
export const MODULE_LAYERS = new Map([
  ...["exercise-metrics", "engine-policy", "generation-identity", "generation-candidates", "generation-layout", "calibration-gauge",
    "effort-calibration", "starting-loads", "warmup-suggestions", "schedule", "rest-timer", "qr-code", "unsupported-workout-grammar",
    "trainer-relay-contract", "install-policy", "guide-registry"].map((name) => [`${name}.js`, 0]),
  ...["exercise-catalog", "program-compiler", "program-entry", "program-entry-adapter", "program-import", "program-transition", "program-review",
    "state-schema", "workout-draft", "progression-engine", "progress-model", "shared-setup", "trainer-documents", "install-transfer-contract",
    "telemetry", "i18n", "exercises"].map((name) => [`${name}.js`, 1]),
  ...["durable-state", "install-transfer", "trainer-relay", "program-engine", "notify", "posthog-init", "sw"].map((name) => [`${name}.js`, 2]),
  ...["motion-layer", "program-editor", "history-ui", "progress-ui", "share-cards", "why-sheet", "landing-ui", "freeform-import-ui", "entry-ui", "exercise-library-ui", "device-guides-ui", "settings-ui", "device-prefs-ui", "session-sheet-ui", "rest-dial-ui", "session-summary-ui", "focus-motion-ui", "focus-shelf-ui", "exercise-actions-ui", "profile-ui", "max-set-ui", "today-ui", "warmup-ui"].map((name) => [`${name}.js`, 3]),
  ["app.js", 4],
]);
const GENERATED_DATA_MODULES = new Set(["i18n.js", "exercises.js"]);
/** Layer 0 and 1 handwritten modules that must not touch platform globals directly. */
export const PURE_LAYERS = new Map(
  [...MODULE_LAYERS].filter(([file, layer]) => layer <= 1 && !GENERATED_DATA_MODULES.has(file)),
);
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

/** Maximum byte budget for root AGENTS.md; add executable rules here instead of growing prose. */
export const MAX_AGENTS_MD_BYTES = 2500;
const PRUNED_AGENT_PROSE_PREFIXES = [".agents/skills/", ".claude/skills/", ".claude/agents/", "docs/agents/"];
const PRUNED_AGENT_PROSE_FILES = new Set(["CLAUDE.md", "test/AGENTS.md", "tools/AGENTS.md"]);

function agentProseBudget(model) {
  const id = "agent-prose-budget", out = [];
  if (model.has("AGENTS.md")) {
    const bytes = Buffer.byteLength(model.text("AGENTS.md") ?? "", "utf8");
    if (bytes > MAX_AGENTS_MD_BYTES) {
      out.push(violation(id, "AGENTS.md", 1, "AGENTS.md-size",
        `AGENTS.md is ${bytes} bytes (budget: ${MAX_AGENTS_MD_BYTES}); convert enforceable rules into tools/check-architecture.mjs or tests instead of growing root prose`));
    }
  }
  for (const file of model.tracked) {
    if (PRUNED_AGENT_PROSE_FILES.has(file) || PRUNED_AGENT_PROSE_PREFIXES.some((prefix) => file.startsWith(prefix))) {
      out.push(violation(id, file, 1, file,
        `${file} is a pruned agent-prose/skill path that failed empirical ablation; enforce invariants in code/tests instead of adding agent prose`));
    }
  }
  return out;
}

function moduleLayers(model) {
  const id = "module-layers", out = [];
  for (const file of model.rootScripts) {
    if (!MODULE_LAYERS.has(file)) {
      out.push(violation(id, file, 1, file,
        `${file} is a root script with no layer assignment; add it to MODULE_LAYERS in tools/check-architecture.mjs (0=primitives, 1=domain, 2=adapters, 3=UI, 4=coordinator)`));
    }
  }
  if (model.has("app.js")) {
    for (const file of MODULE_LAYERS.keys()) {
      if (!model.has(file)) {
        out.push(violation(id, "tools/check-architecture.mjs", 1, file,
          `MODULE_LAYERS lists ${file}, which git does not track; remove the stale entry`));
      }
    }
  }
  return out;
}

function layerDirection(model) {
  const id = "layer-direction", out = [];
  const definer = new Map();
  const ordered = [...model.rootScripts].sort(
    (a, b) => (MODULE_LAYERS.get(a) ?? 99) - (MODULE_LAYERS.get(b) ?? 99) || a.localeCompare(b),
  );
  for (const file of ordered) {
    if (!MODULE_LAYERS.has(file)) continue;
    for (const name of definedGlobals(model.scan(file).code)) {
      if (!definer.has(name)) definer.set(name, file);
    }
  }
  for (const file of model.rootScripts) {
    const myLayer = MODULE_LAYERS.get(file);
    if (myLayer == null) continue;
    const { code } = model.scan(file);
    for (const [globalName, owner] of definer) {
      const ownerLayer = MODULE_LAYERS.get(owner);
      if (ownerLayer == null || ownerLayer <= myLayer || owner === file) continue;
      const pattern = new RegExp(`(?<![\\w$])${globalName.replace(/\$/g, "\\$")}(?![\\w$])`, "g");
      for (const match of code.matchAll(pattern)) {
        out.push(violation(id, file, lineOf(code, match.index), globalName,
          `${file} (layer ${myLayer}) references ${globalName} owned by ${owner} (layer ${ownerLayer}); dependencies must point downward — inject it as an argument or move the caller up`));
      }
    }
  }
  return out;
}

const FORBIDDEN_ROOT_BUILD_FILES = new Set([
  "package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb",
  "tsconfig.json", "vite.config.js", "vite.config.mjs", "webpack.config.js", "rollup.config.js", "esbuild.config.js",
]);

function noRootDeps(model) {
  const id = "no-root-deps", out = [];
  for (const file of model.tracked) {
    if (!file.includes("/") && FORBIDDEN_ROOT_BUILD_FILES.has(file)) {
      out.push(violation(id, file, 1, file,
        `${file} is forbidden at repository root: Taurifer ships with no root package manager or build step (test deps live in test/; offline runtime build deps in tools/vendor-runtimes/)`));
    }
  }
  return out;
}

function noCommittedPosthogConfig(model) {
  const id = "no-committed-posthog-config", out = [];
  const html = model.text("index.html");
  if (html == null) return out;
  for (const match of html.matchAll(/posthog-config\.js/gi)) {
    out.push(violation(id, "index.html", lineOf(html, match.index), "posthog-config.js",
      `index.html references posthog-config.js (injected by tools/local-preview.mjs); restore index.html before committing`));
  }
  return out;
}

/** Historical repforge identifiers that existing installs depend on and must never be renamed. */
const FROZEN_REPFORGE_IDENTIFIERS = {
  "durable-state.js": {
    KEY: "repforge_v1", DB: "repforge", STORAGE_LOCK: "repforge:state-write",
    DRAFT_WRITE_LOCK: "repforge:draft-write", PENDING: "repforge_pending_v1", DRAFT: "repforge_draft_v1",
  },
  "shared-setup.js": { COOKIE_NAME: "repforge_setup_v1", "root.RepForgeSharedSetup": null },
  "install-transfer.js": { COOKIE_NAME: "repforge_transfer_v1" },
  "telemetry.js": { PREFERENCE_KEY: "repforge_telemetry_enabled_v1", IDENTITY_KEY: "repforge_telemetry_identity_v1" },
  "app.js": { INSTALL_UI_KEY: "repforge_ui_v1" },
  "sw.js": { CACHE: /^repforge-v[0-9]+$/ },
  "i18n.js": { "root.RepForgeI18n": null },
  "schedule.js": { "root.RepForgeSchedule": null },
  "notify.js": { "root.RepForgeNotify": null },
};

function frozenRepforgeIdentifiers(model) {
  const id = "frozen-repforge-identifiers", out = [];
  for (const [file, bindings] of Object.entries(FROZEN_REPFORGE_IDENTIFIERS)) {
    if (!model.has(file)) continue;
    const { code } = model.scan(file);
    const source = model.text(file);
    for (const [binding, expected] of Object.entries(bindings)) {
      const target = binding.startsWith("root.") ? binding.replace(".", "\\.") : `const\\s+${binding}`;
      const assignments = [...code.matchAll(new RegExp(`\\b${target}\\s*=\\s*(?!=)`, "g"))];
      const [assignment] = assignments;
      const start = assignment ? assignment.index + assignment[0].length : 0;
      const initializer = /^("[ ]*"|'[ ]*')\s*;/.exec(code.slice(start));
      const value = initializer ? source.slice(start + 1, start + initializer[1].length - 1) : null;
      const valid = expected === null || (expected instanceof RegExp ? expected.test(value ?? "") : value === expected);
      if (assignments.length !== 1 || !valid) {
        const label = expected === null ? binding : String(expected);
        const requirement = expected === null ? `publish ${binding}` : `keep ${binding} assigned to ${expected}`;
        out.push(violation(id, file, lineOf(code, assignment?.index ?? 0), label,
          `${file} must ${requirement} so existing installs preserve data`));
      }
    }
  }
  return out;
}

function brandCopyNoRepforge(model) {
  const id = "brand-copy-no-repforge", out = [];
  for (const file of ["i18n-en.json", "i18n-pt.json"]) {
    if (!model.has(file)) continue;
    const raw = model.text(file) ?? "";
    let data;
    try { data = JSON.parse(raw); } catch { continue; }
    for (const [key, value] of Object.entries(data)) {
      if (typeof value !== "string") continue;
      // Exact technical cookie/storage identifiers (e.g. repforge_setup_v1) are permitted in privacy disclosures.
      const scrubbed = value.replace(/\brepforge_[a-z0-9_]+\b/g, "");
      if (/repforge/i.test(scrubbed)) {
        out.push(violation(id, file, lineOfTag(raw, `"${key}"`), key,
          `${file} key "${key}" exposes "RepForge" in user-facing copy; user-facing brand copy must say Taurifer`));
      }
    }
  }
  return out;
}

const SENSITIVE_NO_CONSOLE_MODULES = new Set([
  "shared-setup.js", "install-transfer.js", "trainer-relay.js", "trainer-documents.js", "program-import.js",
]);
const SENSITIVE_LOG_ARG_RE = /(?:cookie|payload|token|secret|relayKey|sealedToken|freeform|pasted|rawSetup|setupHash|setupLink|relayLink|credential|plaintext|ciphertext|privateKey|location\.hash|document\.cookie)/i;

function noSensitiveConsoleLogs(model) {
  const id = "no-sensitive-console-logs", out = [];
  for (const file of model.rootScripts) {
    if (GENERATED_DATA_MODULES.has(file)) continue;
    const { code } = model.scan(file);
    const methods = SENSITIVE_NO_CONSOLE_MODULES.has(file)
      ? /\bconsole\b/g
      : /\bconsole\s*\.\s*[\w$]+\s*\(/g;
    for (const match of code.matchAll(methods)) {
      if (SENSITIVE_NO_CONSOLE_MODULES.has(file)) {
        out.push(violation(id, file, lineOf(code, match.index), "console",
          `${file} references console inside a sensitive link/key/import/transfer boundary; never log keys, links, payloads, cookies, or pasted program text`));
        continue;
      }
      // Extract call argument span up to matching ')'
      let depth = 1, end = match.index + match[0].length;
      for (; end < code.length && depth > 0; end++) {
        if (code[end] === "(") depth++;
        else if (code[end] === ")") depth--;
      }
      const args = code.slice(match.index + match[0].length, Math.max(match.index + match[0].length, end - 1));
      const hit = SENSITIVE_LOG_ARG_RE.exec(args);
      if (hit) {
        out.push(violation(id, file, lineOf(code, match.index), hit[0].toLowerCase(),
          `${file} passes sensitive identifier "${hit[0]}" to console.*; never log keys, links, payloads, cookies, or pasted program text`));
      }
    }
  }
  return out;
}

const MODEL_VERSION_RE = /\b(?:claude-(?:opus|sonnet|haiku|fable)[\w.-]*|gpt-[3-9][\w.-]*|gemini-\d[\w.-]*|o[13]-(?:mini|pro|preview)[\w.-]*|llama-\d[\w.-]*|deepseek-[\w.-]+)\b/gi;

function noModelNames(model) {
  const id = "no-model-names", out = [];
  const targets = [
    ...model.rootScripts.filter((f) => !GENERATED_DATA_MODULES.has(f)),
    ...["index.html", "styles.css", "AGENTS.md", "CLAUDE.md"].filter((f) => model.has(f)),
  ];
  for (const file of targets) {
    const text = model.text(file) ?? "";
    for (const match of text.matchAll(MODEL_VERSION_RE)) {
      out.push(violation(id, file, lineOf(text, match.index), match[0].toLowerCase(),
        `${file} mentions model identifier "${match[0]}"; never put model names in code, comments, or living docs`));
    }
  }
  return out;
}

/** The draft-store ownership rule. tools/draft-store-owner-rule.mjs runs it alone. */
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
  const { code: appCode, strings: appStrings } = scanSource(app);
  const appRecoveryLiterals = new Set(appStrings.filter((s) => s.value === "repforge_draft_v1:recovery").map((s) => s.index));
  const appWritesRecovery = /\blocalStorage\s*\.\s*(?:setItem|removeItem)\s*\(\s*(?:[\w$.]*\bDRAFT_RECOVERY\b)/.test(appCode) ||
    [...appCode.matchAll(/\blocalStorage\s*\.\s*(?:setItem|removeItem)\s*\(\s*/g)]
      .some((m) => appRecoveryLiterals.has(m.index + m[0].length) || appRecoveryLiterals.has(m.index + m[0].length + 1));
  if (appWritesRecovery) fail("app.js directly writes DRAFT_RECOVERY to localStorage");
  const { code: durableCode, strings: durableStrings } = scanSource(durable);
  if (/(?<![\w$.])workoutDraftFault\s*\(/.test(durableCode)) fail("durable-state.js calls undeclared global workoutDraftFault directly");
  const forbiddenCallbacks = new Set(["rebaseStateChange", "isValidStateShape", "isValidBlockId",
    "isValidRecoveryTransitions", "isBoundedTransitionValue", "classifyRecoveryCarrier", "carrierReadStatus"]);
  const callbackArguments = new Map(durableStrings.filter(s => s.kind === "string" && forbiddenCallbacks.has(s.value))
    .map(s => [s.index, s.value]));
  for (const call of durableCode.matchAll(/(?<![\w$.])hostFunction\s*\(\s*(?=["']\s*["']\s*\))/g)) {
    const name = callbackArguments.get(call.index + call[0].length);
    if (name) fail(`durable-state.js resolves ${name} through a host callback`);
  }
  const forbiddenMemberPattern = new RegExp(`(?<![\\w$.])host\\s*(?:\\?\\.|\\.)\\s*(${[...forbiddenCallbacks].join("|")})\\b`, "g");
  for (const access of durableCode.matchAll(forbiddenMemberPattern)) {
    fail(`durable-state.js reads ${access[1]} directly from host`);
  }
  return problems;
}

function draftStoreOwner(model) {
  return draftStoreProblems(model.text("app.js") ?? "", model.text("durable-state.js") ?? "").map((problem) =>
    violation("draft-store-owner", problem.startsWith("durable-state.js") || problem.startsWith("live-state") ? "durable-state.js" : "app.js", 1, problem,
      `draft-store ownership: ${problem}; durable-state.js owns DraftStore and the DraftV2 checkpoint, and app.js only forwards to it`));
}

/**
 * Plan 088 M0/M5: app.js assigns the active workout draft only through setActiveWorkoutDraft so
 * `activeWorkoutDraft` and `activeWorkoutDraftRaw` stay paired.
 */
function draftAssignmentPoint(model) {
  const text = model.text("app.js");
  if (text == null) return [];
  const { code } = scanSource(text);
  const fail = (index, match, message) => violation("draft-assignment-point", "app.js", lineOf(text, index), match, message);
  const head = code.search(/(?<![\w$.])function setActiveWorkoutDraft\s*\(/);
  if (head < 0) return [fail(0, "setActiveWorkoutDraft", "app.js has no setActiveWorkoutDraft; the active draft needs one assignment point")];
  let depth = 0, end = -1;
  for (let i = code.indexOf("{", head); i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) { end = i; break; }
  }
  const declaration = code.indexOf("let activeWorkoutDraft=null,activeWorkoutDraftRaw=null;");
  const declared = (index) => declaration >= 0 && index >= declaration && index < declaration + 56;
  const out = [];
  for (const m of code.matchAll(/(?<![\w$.])(activeWorkoutDraft(?:Raw)?)\s*(?:\|\||&&|\?\?)?=(?!=)/g)) {
    if ((m.index > head && m.index < end) || declared(m.index)) continue;
    out.push(fail(m.index, m[1], `app.js assigns ${m[1]} outside setActiveWorkoutDraft; route it through that function so the active draft and raw snapshot stay paired`));
  }
  return out;
}

const RETIRED_DRAFT_MIRROR_NAMES = new Set(["committed", "warmups", "skipped", "substituted", "substitutedRef", "touched"]);
const DRAFT_MIRROR_FIELDS = new Set(["__done", "__warm", "__skipped", "__substituted", "__substitutedRef", "__touched"]);
const DRAFT_MIRROR_HOOKS = new Set(["hydrateDraftCollections", "deriveDraftCollections", "setActiveWorkoutDraft"]);

/**
 * Plan 088 Track M: app.js reads workout draft collections from the DraftV2 projection on demand rather than
 * maintaining top-level collections that mirror draft fields. Forbids re-declaring the retired mirror collections
 * and forbids any top-level Set/Map populated from draft projection fields or inside the draft lifecycle hooks.
 */
function noDraftMirrorCollections(model) {
  const text = model.text("app.js");
  if (text == null) return [];
  const { tokens } = tokenize(text);
  const units = topLevelUnits(tokens);
  const topCollections = new Map();
  const out = [];
  const reported = new Set();
  const report = (line, name, message) => {
    if (reported.has(name)) return;
    reported.add(name);
    out.push(violation("no-draft-mirror-collections", "app.js", line, name, message));
  };
  for (const unit of units) {
    if (unit.kind !== "state" || unit.declAt == null) continue;
    let k = unit.declAt;
    while (k < unit.to && !(tokens[k].depth === 0 && (tokens[k].text === "," || tokens[k].text === ";"))) {
      if (tokens[k].text === "=") {
        const next = tokens[k + 1]?.text, ctor = tokens[k + 2]?.text;
        const kind = next === "new" && (ctor === "Set" || ctor === "Map") ? ctor : (next === "{" ? "Object" : next === "[" ? "Array" : null);
        for (const name of unit.names) {
          const line = tokens[unit.declAt].line;
          if (kind === "Set" || kind === "Map") topCollections.set(name, { line, kind });
          if (kind && RETIRED_DRAFT_MIRROR_NAMES.has(name)) {
            report(line, name, `app.js declares top-level ${kind} "${name}", a retired draft mirror; read the DraftV2 projection on demand instead`);
          }
        }
        break;
      }
      if (tokens[k].pair > k && tokens[k].depth === 0) k = tokens[k].pair;
      k++;
    }
  }
  if (!topCollections.size) return out;
  const isLocalAt = (locals, name, index) => locals.get(name)?.some(([start, end]) => index >= start && index < end) ?? false;
  for (const unit of units) {
    let readsDraft = unit.names.some((name) => DRAFT_MIRROR_HOOKS.has(name));
    for (let k = unit.from; k < unit.to && !readsDraft; k++) {
      const t = tokens[k], prev = tokens[k - 1];
      if ((prev?.text === "." || prev?.text === "?.") && DRAFT_MIRROR_FIELDS.has(t.text)) readsDraft = true;
      else if (t.text === "workoutDraftProjection" && tokens[k + 1]?.text === "(" && prev?.text !== "function") readsDraft = true;
    }
    if (!readsDraft) continue;
    const locals = tokenLocalBindings(tokens, unit.from, unit.to);
    for (let k = unit.from; k < unit.to; k++) {
      const t = tokens[k];
      if (!topCollections.has(t.text) || reported.has(t.text)) continue;
      const prev = tokens[k - 1]?.text;
      if (prev === "." || prev === "?." || isLocalAt(locals, t.text, k)) continue;
      const mutates = tokens[k + 1]?.text === "." && (tokens[k + 2]?.text === "add" || tokens[k + 2]?.text === "set") && tokens[k + 3]?.text === "(";
      const reassigns = tokens[k + 1]?.text === "=" && tokens[k + 2]?.text === "new" && (tokens[k + 3]?.text === "Set" || tokens[k + 3]?.text === "Map");
      if (mutates || reassigns) {
        const entry = topCollections.get(t.text);
        report(entry.line, t.text,
          `app.js populates top-level ${entry.kind} "${t.text}" from draft projection fields (line ${t.line}); read the DraftV2 projection on demand instead`);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------ tools and scripts have callers

/**
 * The static contract checkers nothing ran before Plan 087 T3. Each reads documents, policies or fixtures and exits
 * non-zero on drift; none needs the network, a browser or test/node_modules, and together they take about 2 s. The
 * architecture checker runs them once each after its rules, so the fast lane that runs this file runs them too, with
 * their own output on failure (check-canonical-contradictions reaches check-canonical-hash-semantics through a pipe
 * that hides its message, so that one is listed here as well).
 */
export const CONTRACT_CHECKERS = [
  { file: "tools/check-canonical-contradictions.mjs", args: ["--check"], proves: "live docs agree on the canonical contracts, plan numbers and links; the transition proposal and clone fixture hash as documented" },
  { file: "tools/check-recovery-invariants.mjs", args: ["--check"], proves: "the approved recovery policy reproduces the 20 compiler fixtures, and every critical-rule mutation is rejected" },
  { file: "tools/check-canonical-hash-semantics.mjs", args: [], proves: "an independent serializer agrees with the proposal and clone hash helpers, and hostile keys are refused" },
  { file: "tools/check-transition-mapping-negative-controls.mjs", args: [], proves: "the transition mapping oracle accepts the repaired mapping and rejects each isolated corruption" },
  { file: "tools/check-doc-references.mjs", args: ["--all"], proves: "no living markdown document names a repository path that does not exist" },
  { file: "test/asset-revisions.mjs", args: [], proves: "every changed versioned script or stylesheet bumped its ?v= in index.html, matches sw.js ASSETS, and stays within sw.js CACHE" },
  { file: "tools/check-inventories.mjs", args: [], proves: "catalog states have a role inventory row, stylesheets use tokens, the branch's revision is on no other pushed branch, and the trainer site revision matches its files" },
  { file: "tools/check-types.mjs", args: ["--changed"], proves: "handwritten root scripts pass strict TypeScript (--checkJs --strict) without growing past tools/typecheck-baseline.json; the changed ones locally, all of them in CI" },
];

/** What a checker that passed says it could not check here, from its "not run:" line. */
export const notRun = (result) => /^not run: (.+)$/m.exec(result.output)?.[1] ?? null;

/** Runs one checker from `root`: `{ file, ok, ms, output }` with its stdout and stderr. */
function runContractChecker(root, { file, args = [] }) {
  const started = Date.now();
  return new Promise((settle) => {
    const run = spawn(process.execPath, [file, ...args], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    const output = { stdout: "", stderr: "" };
    for (const stream of ["stdout", "stderr"]) run[stream].setEncoding("utf8").on("data", (text) => { output[stream] += text; });
    const finish = (ok, note = "") => settle({ file, ok, ms: Date.now() - started, output: `${output.stdout}${output.stderr}${note}`.trim() });
    run.on("error", (error) => finish(false, `${error.message}\n`));
    run.on("close", (status) => finish(status === 0));
  });
}

/** Each checker is its own process, so on a small shared machine running them together costs memory and saves no time. */
const RUNS_SIDE_BY_SIDE = availableParallelism() >= 4;

/** Runs each checker once: their results in the order given. */
export async function runContractCheckers(root = ROOT, checkers = CONTRACT_CHECKERS, sideBySide = RUNS_SIDE_BY_SIDE) {
  if (sideBySide) return Promise.all(checkers.map((checker) => runContractChecker(root, checker)));
  const results = [];
  for (const checker of checkers) results.push(await runContractChecker(root, checker));
  return results;
}

/**
 * Tools that no test, tool, script or workflow calls and that are run by hand, each with why and who runs it. They are
 * regeneration tools (a generated file or fixture is committed; the tool is how it is rebuilt) and operator utilities.
 * A tool that gains a caller leaves this table. Everything else in tools/ and scripts/ is scheduled in test/suites.mjs,
 * run by the contract-checker step, imported, spawned or invoked by a workflow, or is a violation.
 */
export const MANUAL_TOOLS = new Map([
  ["tools/measure-interaction-cost.mjs", { reason: "profiles interaction costs on a local Chromium preview", user: "an author investigating interaction performance (tools/README.md)" }],
  ["tools/measure-boot-cost.mjs", { reason: "profiles boot costs on a local Chromium preview", user: "an author investigating boot performance (tools/README.md)" }],
  ["tools/build-brand-mark.mjs", { reason: "renders assets/brand/mark.png from icons/icon.svg without its ground", user: "the brand owner after icons/icon.svg changes (tools/README.md, assets/brand/README.md)" }],
  ["tools/build-clone-fixture.mjs", { reason: "regenerates test/fixtures/install-transfer-clone-v1.json through the real generator and storage writer", user: "an install-transfer author after the durable shape changes (tools/README.md, ADR 0013)" }],
  ["tools/build-seed-program-fixture.mjs", { reason: "regenerates test/fixtures/seed-program-v067.json, the program the browser suites install", user: "a test-kit author after the Build definition changes (tools/README.md)" }],
  ["tools/build-transition-fixture.mjs", { reason: "rebuilds the transition fixture from the compiler fixture so mapping and diff stay generated together", user: "a program-transition author after the compiler fixture changes (tools/README.md)" }],
  ["tools/generate-direction-d-fixture.mjs", { reason: "regenerates tools/ui-screens/direction-d-fixture.generated.mjs from the pinned prototype commit", user: "a catalog author refreshing the Direction D data (that generated file's header, tools/ui-screens/fixtures.mjs)" }],
  ["tools/sample-media-bg.mjs", { reason: "samples each illustration's paper colour into tools/exercise-media-bg.json", user: "the exercise-library owner after the artwork changes (tools/README.md, AGENTS.md)" }],
  ["tools/studio-capture.mjs", { reason: "draws the trainer site's catalog frames in the design's matrix and lays out its contact sheets for side-by-side review", user: "a trainer-site author before a visible change merges (studio/README.md, studio/HANDOFF-slice5.md)" }],
  ["tools/draft-store-owner-rule.mjs", { reason: "the draft-store-owner rule as a command, for one-off use against another checkout (TAURIFER_DRAFT_STORE_ROOT)", user: "an author editing app.js or durable-state.js who wants only this rule (tools/README.md)" }],
]);

const TOOL_PATH = /^(?:tools|scripts)\/[^/]+\.mjs$/;
const CALLER_SCOPE = /^(?:tools|test|scripts|studio|services|programlab)\/.+\.(?:m?js|cjs)$|^[^/]+\.js$|(?:^|\/)package\.json$/;
const NOT_CALLERS = new Set(["tools/check-architecture.mjs", "test/architecture-check.mjs", "test/suites.mjs"]);

function toolInventory(model) {
  const id = "tool-inventory", out = [];
  // The checker's own modules run whenever the checker runs: its static imports count as calls, the strings in its
  // tables (MANUAL_TOOLS, CONTRACT_CHECKERS) do not.
  const checkerImports = [...(model.text("tools/check-architecture.mjs") ?? "").matchAll(/^import\b[^;]*?from\s+["']\.\/([^"']+\.mjs)["']/gm)].map((m) => `tools/${m[1]}`);
  const scheduled = new Set([...(model.text("test/suites.mjs") == null ? [] : model.scan("test/suites.mjs").strings.map((s) => s.value)), ...CONTRACT_CHECKERS.map((c) => c.file), ...checkerImports]);
  const literals = new Map(); // caller file -> string values it holds
  for (const file of model.tracked) {
    if (NOT_CALLERS.has(file) || !CALLER_SCOPE.test(file) || /\.generated\./.test(file)) continue; // a generated file names its generator as provenance
    literals.set(file, /package\.json$/.test(file) ? [model.text(file) ?? ""] : model.scan(file).strings.map((s) => s.value));
  }
  for (const file of model.tracked) {
    if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(file)) literals.set(file, [(model.text(file) ?? "").split("\n").filter((line) => !/^\s*#/.test(line)).join("\n")]);
  }
  const named = (tool) => {
    const word = new RegExp(`(?<![\\w-])${tool.split("/").pop().replace(/\./g, "\\.")}(?![\\w-])`);
    return [...literals].some(([caller, values]) => caller !== tool && values.some((value) => word.test(value)));
  };
  for (const tool of model.tracked.filter((path) => TOOL_PATH.test(path))) {
    const called = scheduled.has(tool) || named(tool);
    if (MANUAL_TOOLS.has(tool)) {
      if (called) out.push(violation(id, "tools/check-architecture.mjs", 1, tool, `MANUAL_TOOLS lists ${tool}, which now has a caller; remove the entry`));
      continue;
    }
    if (!called) out.push(violation(id, tool, 1, "no known caller",
      `${tool} is run by nothing: it is not scheduled in test/suites.mjs, imported, spawned or invoked by another tool, test, script or workflow; schedule or call it, or, if people run it by hand, add it with a reason and its user to MANUAL_TOOLS in tools/check-architecture.mjs`));
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the debt ratchets

const SLEEP_SCOPE = /(?:^|\/)(?:test|tools\/ui-screens)\/.+\.m?js$/;
/** The file that owns the sanctioned waiting helpers: their polling interval is the one legitimate timer wait. */
const SLEEP_EXEMPT = new Set(["test/browser.mjs"]);
const SLEEP_PROMISE = /new\s+Promise\(\s*(?:\(\s*([\w$]+)\s*(?:,\s*[\w$]+\s*)?\)|([\w$]+))\s*=>\s*\{?\s*(?:[\w$.]+\s*=\s*)?(?:(?:window|globalThis|self)\.)?setTimeout\(\s*([\w$]+)\s*,\s*([^,)]*)/g;

/**
 * Fixed-time waits in code-only test text: `{ index, kind }`. It counts (a) `.waitForTimeout(` calls; (b) a promise whose
 * resolver is handed straight to `setTimeout` with a delay other than a literal 0 (a zero delay yields the event loop,
 * it does not guess at timing); (c) every call of a local helper that wraps (b), `const wait = (ms) => new Promise(...)`
 * or `function sleep(ms) { return new Promise(...) }`, and of a name imported from node:timers/promises. A deadline
 * (`reject` after a timeout), a bare timer and a stubbed `window.setTimeout` are not sleeps. It may miss a wait written
 * another way; it never invents one.
 */
export function fixedSleeps(code, text = code) {
  const found = [], helpers = new Set();
  for (const match of code.matchAll(/\.waitForTimeout\s*\(/g)) found.push({ index: match.index, kind: "waitForTimeout" });
  for (const match of code.matchAll(SLEEP_PROMISE)) {
    if ((match[1] || match[2]) !== match[3] || /^0+$/.test(match[4].trim())) continue;
    found.push({ index: match.index, kind: "promise sleep" });
    const before = code.slice(Math.max(0, match.index - 160), match.index);
    const name = /(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^()]*\)|[\w$]+)\s*=>\s*$/.exec(before)?.[1]
      ?? /function\s+([\w$]+)\s*\([^()]*\)\s*\{\s*return\s+$/.exec(before)?.[1];
    if (name) helpers.add(name);
  }
  for (const [, names] of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']node:timers\/promises["']/g)) {
    const alias = /\bsetTimeout\s+as\s+([\w$]+)/.exec(names)?.[1];
    if (alias) helpers.add(alias);
  }
  for (const name of helpers) {
    for (const call of code.matchAll(new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}\\s*\\(`, "g"))) {
      if (/function\s+$/.test(code.slice(Math.max(0, call.index - 10), call.index))) continue; // the declaration itself
      found.push({ index: call.index, kind: "sleep helper call" });
    }
  }
  for (const index of clockWaits(code)) found.push({ index, kind: "waits for the clock to reach a time" });
  return found.sort((a, b) => a.index - b.index);
}

/** A waitForFunction whose predicate reads only the clock and its own arguments is a sleep written another way. */
function clockWaits(code) {
  const found = [], clock = /\b(?:Date|performance)\.now\(\)/g;
  for (const match of code.matchAll(/\.waitForFunction\s*\(\s*(?:\(([^()]*)\)|([\w$]+))\s*=>\s*([^,;{}\n]+)/g)) {
    if (!clock.test(match[3])) continue;
    clock.lastIndex = 0;
    const known = new Set((match[1] ?? match[2]).split(/[^\w$]+/));
    const names = match[3].replace(clock, "0").match(/[A-Za-z_$][\w$.]*/g) ?? [];
    if (/[<>]/.test(match[3]) && names.every((name) => known.has(name))) found.push(match.index);
  }
  return found;
}

function fixedSleepRule(model) {
  const id = "fixed-sleeps", out = [];
  for (const file of model.tracked) {
    if (!SLEEP_SCOPE.test(file) || SLEEP_EXEMPT.has(file)) continue;
    const text = model.text(file) ?? "", { code } = model.scan(file);
    for (const sleep of fixedSleeps(code, text)) {
      out.push(violation(id, file, lineOf(code, sleep.index), "fixed sleep",
        `${file} waits a fixed time (${sleep.kind}); wait on an observable state with the helpers in test/browser.mjs instead (AGENTS.md: no arbitrary sleeps; a longer timeout is not a fix either). A test that waits a guessed duration passes or fails with machine speed`));
    }
  }
  return out;
}

const SOURCE_READER_SCOPE = /^(?:test|tools|scripts|studio|services|programlab)\/.+\.m?js$/;
const SOURCE_READ_CALL = /\b(?:readFileSync|readFile|readText|readSource|read)\s*\(/g;
const ARRAY_CALLBACK = /^\s*\.\s*(?:map|flatMap|filter|forEach|some|every|find|findIndex|reduce|reduceRight)\s*\(/;
const PROTECTED_SOURCE_FILES = new Set([...MODULE_LAYERS]
  .filter(([, layer]) => layer === 3 || layer === 4).map(([file]) => file));

/**
 * Tests and tools that read coordinator text to evaluate it or check an architecture boundary.
 */
export const APP_SOURCE_READERS = new Map([
  ["test/architecture-check.mjs", "the negative control of the draft-store-owner rule feeds the real app.js to the rule it proves"],
  ["tools/app-runtime-harness.mjs", "evaluates app.js in Node so fixture builders reach its normalizers; the harness is the supported door to app.js"],
  ["tools/check-production-syntax.mjs", "the syntax gate parses every production script, app.js included"],
  ["test/ci.mjs", "the selector tests feed the real app.js source and diffs to tools/test-selection.mjs and tools/ci-selection.mjs"],
  ["tools/draft-store-owner-rule.mjs", "the draft-store-owner rule as a command: it reads the two files that rule checks, app.js and durable-state.js"],
  ["tools/measure-ci-selection.mjs", "builds the selector matrix from the real app.js and its diffs: selection tooling"],
]);

const UI_SOURCE_READERS = new Map([
  ["test/architecture-check.mjs", new Map([["motion-layer.js", "checks the real integration layer against the smooth-scroll architecture rule"]])],
]);

/** A read names a protected file in a read call, in a list consumed by a read, or as a Git revision path. */
export function appSourceReads(code, strings) {
  const calls = [...code.matchAll(SOURCE_READ_CALL)].map((match) => {
    const start = match.index + match[0].length;
    let depth = 1, end = start;
    while (end < code.length && depth) {
      if (code[end] === "(") depth++;
      if (code[end] === ")") depth--;
      end++;
    }
    return { start, end };
  });
  const reads = [];
  for (const literal of strings) {
    const value = literal.value.trim();
    const target = value.split(/[/:]/).at(-1);
    if (!PROTECTED_SOURCE_FILES.has(target)) continue;
    let read = value.endsWith(`:${target}`) || calls.some(({ start, end }) => start <= literal.index && literal.index < end);
    const from = Math.max(0, code.lastIndexOf(";", literal.index), literal.index - 300);
    const end = code.indexOf(";", literal.index);
    const list = /(?:const|let|var)\s+([\w$]+)\s*=\s*\[[^\]]*$/.exec(code.slice(from, literal.index))?.[1];
    if (!read && calls.length) {
      const { enclosing, close } = structureOf(code);
      const arrayEnd = close.get(enclosing(literal.index, "["));
      const continuation = arrayEnd == null ? null : ARRAY_CALLBACK.exec(code.slice(arrayEnd + 1));
      if (continuation) {
        const callbackStart = arrayEnd + continuation[0].length;
        const callbackEnd = close.get(callbackStart);
        read = calls.some(({ start }) => callbackStart < start && start < callbackEnd);
      }
    }
    if (!read && list) {
      // A list read by its own statement or by the next statement.
      const ownEnd = end < 0 ? code.length : end;
      const nextEnd = end < 0 ? ownEnd : code.indexOf(";", end + 1);
      const next = code.slice(ownEnd, Math.min(nextEnd < 0 ? code.length : nextEnd, ownEnd + 500));
      const used = new RegExp(`(?<![\\w$.])${list.replace(/\$/g, "\\$")}(?![\\w$])`);
      read = calls.some(({ start }) => start > literal.index && start < ownEnd) ||
        (calls.some(({ start }) => ownEnd <= start && start < ownEnd + next.length) && used.test(next));
    }
    if (read) reads.push({ index: literal.index, target });
  }
  return reads;
}

function appSourceScraping(model) {
  const id = "app-source-scraping", out = [];
  for (const file of model.tracked) {
    if (!SOURCE_READER_SCOPE.test(file)) continue;
    const { code, strings } = model.scan(file);
    const reads = appSourceReads(code, strings);
    const allowed = new Set(UI_SOURCE_READERS.get(file)?.keys());
    if (APP_SOURCE_READERS.has(file)) allowed.add("app.js");
    for (const target of allowed) {
      if (!reads.some((read) => read.target === target)) out.push(violation(id, "tools/check-architecture.mjs", 1, file,
        `The source reader list includes ${file} for ${target}, which it no longer reads; remove the entry`));
    }
    for (const read of reads) {
      if (allowed.has(read.target)) continue;
      out.push(violation(id, file, lineOf(code, read.index), `${read.target} source`,
        `${file} reads the text of ${read.target}; test behavior through a tested module's interface, or use the architecture checker for a structural contract`));
    }
  }
  return out;
}

/** The files the UI-primitive helpers govern: the coordinator and every layer 3 UI module, so code that moves out of
 *  app.js into a UI module stays under the rule. */
export const UI_PRIMITIVE_FILES = [...MODULE_LAYERS].filter(([, layer]) => layer >= 3).map(([file]) => file);

/** Catalog references in the app shell and UI scripts, excluding copies inside a named surface.
 * This includes keys routed through helpers and branches, as well as dynamic translation families. */
export function uiCatalogReaders(keys, { excluding, model = readRepository() } = {}) {
  const literals = new Set(), families = new Set();
  for (const file of UI_PRIMITIVE_FILES) {
    if (file === excluding || !model.has(file)) continue;
    const { code, strings } = model.scan(file);
    for (const { value, kind, index } of strings) {
      literals.add(value);
      if (kind === "template" && code.slice(index + value.length).startsWith("${")) families.add(value);
    }
  }
  const markup = (model.text("index.html") ?? "").replace(/<!--[\s\S]*?-->/g, "");
  for (const match of markup.matchAll(/\bdata-i18n(?:-aria|-title|-alt|-placeholder)?\s*=\s*["']([\w.-]+)["']/g))
    literals.add(match[1]);
  return keys.filter(key => literals.has(key) || [...families].some(prefix => prefix && key.startsWith(prefix)));
}
/** Layer-3 UI modules and the coordinator, excluding motion-layer.js (the sole owner of Motion and spring physics). */
const MOTION_CALLER_FILES = UI_PRIMITIVE_FILES.filter((file) => file !== "motion-layer.js");
/** Handwritten root scripts in the layer map (excludes generated data files i18n.js and exercises.js). */
const HANDWRITTEN_LAYER_FILES = [...MODULE_LAYERS.keys()].filter((file) => !GENERATED_DATA_MODULES.has(file));

function noDirectSmoothScroll(model) {
  const id = "no-direct-smooth-scroll", out = [];
  const checkJs = (file, code, strings, text, baseOffset = 0) => {
    const literals = new Map(strings.filter((literal) => literal.kind === "string").map((literal) => [literal.index, literal.value]));
    for (const match of code.matchAll(/(?<![\w$.])behavior\s*:\s*(?=["'])/g)) {
      if (literals.get(match.index + match[0].length) !== "smooth") continue;
      out.push(violation(id, file, lineOf(text, baseOffset + match.index), 'behavior: "smooth"',
        `${file} writes behavior: "smooth" directly; route smooth scrolling through scrollBehavior() (or check reducedMotion()) so prefers-reduced-motion scrolls instantly`));
    }
  };
  for (const file of HANDWRITTEN_LAYER_FILES) {
    if (!model.has(file)) continue;
    const { code, strings } = model.scan(file);
    checkJs(file, code, strings, code);
  }
  if (model.has("index.html")) {
    const html = model.text("index.html") ?? "";
    const withoutComments = html.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
    const outsideScripts = withoutComments.replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi, (full, open, body, _close, offset) => {
      const { code, strings } = scanSource(body);
      checkJs("index.html", code, strings, html, offset + open.length);
      return full.replace(/[^\n]/g, " ");
    });
    for (const match of outsideScripts.matchAll(/(?<![\w$.])behavior\s*:\s*["']smooth["']/g)) {
      out.push(violation(id, "index.html", lineOf(html, match.index), 'behavior: "smooth"',
        'index.html writes behavior: "smooth" directly; route smooth scrolling through scrollBehavior() (or check reducedMotion()) so prefers-reduced-motion scrolls instantly'));
    }
  }
  return out;
}

function noSpringLiterals(model) {
  const id = "no-spring-literals", out = [];
  for (const file of MOTION_CALLER_FILES) {
    if (!model.has(file)) continue;
    const { code, strings } = model.scan(file);
    for (const match of code.matchAll(/\bstiffness\b/g)) {
      out.push(violation(id, file, lineOf(code, match.index), "stiffness",
        `${file} declares a spring parameter (stiffness); keep all spring physics in motion-layer.js VOCABULARY and call RepForgeMotion instead`));
    }
    const literals = new Map(strings.filter((literal) => literal.kind === "string").map((literal) => [literal.index, literal.value]));
    for (const match of code.matchAll(/(?<![\w$.])type\s*:\s*(?=["'])/g)) {
      if (literals.get(match.index + match[0].length) !== "spring") continue;
      out.push(violation(id, file, lineOf(code, match.index), 'type: "spring"',
        `${file} declares an inline spring (type: "spring"); keep all spring physics in motion-layer.js VOCABULARY and call RepForgeMotion instead`));
    }
  }
  return out;
}

function noDirectMotionRuntime(model) {
  const id = "no-direct-motion-runtime", out = [];
  const pattern = /\b(?:window|root)\s*\??\.\s*Motion\b|(?<![\w$.])Motion\s*\??\.\s*animate\b/g;
  for (const file of MOTION_CALLER_FILES) {
    if (!model.has(file)) continue;
    const { code } = model.scan(file);
    for (const match of code.matchAll(pattern)) {
      const token = match[0].replace(/\s+/g, "");
      out.push(violation(id, file, lineOf(code, match.index), token,
        `${file} bypasses motion-layer.js via ${token}; call RepForgeMotion instead of reaching the Motion runtime directly`));
    }
  }
  return out;
}

function motionLayerContract(model) {
  const id = "motion-layer-contract", file = "motion-layer.js";
  if (!model.has(file)) return [];
  const { code, strings } = model.scan(file);
  const out = [];
  const report = (index, match, message) => out.push(violation(id, file, lineOf(code, index), match, message));
  const vocabularyStart = /\b(?:const|let|var)\s+VOCABULARY\s*=\s*\{/.exec(code);
  const start = vocabularyStart && (vocabularyStart.index + vocabularyStart[0].length - 1);
  const vocabulary = start == null ? null : { start, end: structureOf(code).close.get(start) };
  const wheelSpring = namedFunctionBody(code, "wheelSpring");
  const springReaders = [namedFunctionBody(code, "pressReleaseCurve"), wheelSpring];
  const inside = (range, index) => range && range.start <= index && index < range.end;
  for (const match of code.matchAll(/\b(?:stiffness|damping|restDelta|restSpeed)\b/g)) {
    if (inside(vocabulary, match.index)) continue;
    if (springReaders.some(range => inside(range, match.index)) && !/^\s*:/.test(code.slice(match.index + match[0].length))) continue;
    report(match.index, "spring parameter", "Define spring parameters in the Motion vocabulary and pass the named spring to callers");
  }
  for (const { value, index } of strings) {
    if (value === "spring" && /\btype\s*:\s*["'`]?$/.test(code.slice(Math.max(0, index - 20), index)) && !inside(vocabulary, index))
      report(index, "inline spring", "Only the Motion vocabulary defines springs");
    if (/^ease-?in$/i.test(value) ||
        [...value.matchAll(/\bscale\(\s*([+-]?(?:\d*\.)?\d+)(?:\s*,\s*([+-]?(?:\d*\.)?\d+))?\s*\)/g)]
          .some(([, x, y]) => Number(x) < 0.9 || Number(y) < 0.9))
      report(index, "entry motion", "Motion entries and exits avoid ease-in and entry scales below 0.9");
    if (/\.(?:view|toast)\b|effortpop/.test(value))
      report(index, "CSS-owned surface", "CSS owns navigation, toasts and effort explanations");
  }
  for (const match of code.matchAll(/\b(?:fetch|import)\s*\(|\b(?:animateSetCompletion|animateLedger)\b|\banimate\([^\n]*ledger/gi))
    report(match.index, "integration boundary", "Motion is local and set completion is a CSS acknowledgement");
  if (!wheelSpring) report(0, "wheelSpring", "wheelSpring reads the named spring parameters for the wheel");
  for (const name of ["pressReleaseCurve", "animateIndicator", "animateCoordinates", "animateSlot", "animatePush", "trackEdgeSwipe", "mountWheel"]) {
    const body = namedFunctionBody(code, name);
    const reference = name === "pressReleaseCurve" ? /\bVOCABULARY\s*\.\s*pressRelease\b/ : /\bVOCABULARY\s*\./;
    if (!body || !reference.test(code.slice(body.start, body.end)))
      report(body?.start ?? 0, name, `${name} takes timing from the Motion vocabulary`);
  }
  return out;
}

function motionCallerContracts(model) {
  const id = "motion-caller-contract";
  const out = [];
  for (const file of ["app.js", "program-editor.js", "session-summary-ui.js"]) {
    if (!model.has(file)) continue;
    const { code, strings } = model.scan(file);
    const report = (index, match, message) => out.push(violation(id, file, lineOf(code, index), match, message));
    if (file !== "session-summary-ui.js" && !/\bRepForgeMotion\b/.test(code)) report(0, "Motion caller", "Use the RepForgeMotion integration boundary");
    if (file !== "program-editor.js") {
      for (const { value, index } of strings) {
        if (/\bis-played\b/.test(value) || value === "--i" && /\.setProperty\s*\(\s*$/.test(code.slice(index - 32, index)))
          report(index, "summary staging", "Finish counts animate their figure text without staged blocks or row stagger");
      }
    } else {
      // The Days sheet has its own day-order swipe and uses optional pointer capture.
      for (const match of code.matchAll(/\.\s*setPointerCapture\s*\(|\.\s*elementFromPoint\s*\?\.\s*\(|\bfunction\s+beginDrag\s*\(/g))
        report(match.index, "manual exercise drag", "The editor delegates exercise drag and collision detection to the drag library");
    }
  }
  return out;
}

function uiPrimitives(model) {
  return UI_PRIMITIVE_FILES.filter((file) => model.has(file)).flatMap((file) => uiPrimitivesIn(model, file));
}

function uiPrimitivesIn(model, file) {
  const id = "ui-primitives", out = [];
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

function kgPerLbOwnership(model) {
  const owner = "starting-loads.js", out = [];
  for (const file of model.rootScripts) {
    if (file === owner) continue;
    const { code } = model.scan(file);
    for (const { index } of code.matchAll(/(?<![\w$.])0\.45359237(?![\w$])/g)) {
      out.push(violation("kg-per-lb-owner", file, lineOf(code, index), "KG_PER_LB",
        `${file} repeats the kilograms-per-pound literal. Use KG_PER_LB from ${owner}`));
    }
  }
  return out;
}

function localHostOwnership(model) {
  const owner = "shared-setup.js", out = [];
  const files = [...model.rootScripts, ...model.tracked.filter((path) => /^studio\/[^/]+\.js$/.test(path))];
  for (const file of files) {
    if (file === owner) continue;
    const text = model.text(file) ?? "";
    const { strings, regexes } = model.scan(file);
    for (const literal of strings) {
      if (literal.value === "127.0.0.1" || literal.value === "[::1]" || literal.value === "::1") {
        out.push(violation("local-host-owner", file, lineOf(text, literal.index), literal.value,
          `${file} tests a loopback host literal directly (${literal.value}). Use isLocalHost from ${owner}`));
      }
    }
    for (const regex of regexes) {
      if (/(?:127\\\.|127\(\?:|\\\[::1\\\]|::1)/.test(regex.value)) {
        out.push(violation("local-host-owner", file, lineOf(text, regex.index), "local-host-regex",
          `${file} defines its own loopback host regex. Use isLocalHost from ${owner}`));
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------ module member contract

const OBJECT_MEMBERS = new Set(Object.getOwnPropertyNames(Object.prototype));
const escapeName = (name) => name.replace(/\$/g, "\\$");
const skipSpace = (code, at) => { while (at < code.length && /\s/.test(code[at])) at++; return at; };

/**
 * Globals whose member list the checker cannot read from the source, each with the reason. The member contract does
 * not check reads on them. A global leaves this table when its module assigns a shape the checker reads (below).
 */
export const MEMBER_CONTRACT_SKIPPED = new Map([
  ["mountProgramEditor", "a function, not a namespace: program-editor.js assigns it api.mountProgramEditor, and callers call it"],
]);

const structures = new Map();
/** Bracket pairs and function bodies of code-only text, computed once per text. */
function structureOf(code) {
  let found = structures.get(code);
  if (found) return found;
  const close = new Map(), open = new Map(), stack = [];
  for (let k = 0; k < code.length; k++) {
    const c = code[k];
    if (c === "(" || c === "{" || c === "[") stack.push(k);
    else if (c === ")" || c === "}" || c === "]") { const from = stack.pop(); if (from != null) { close.set(from, k); open.set(k, from); } }
  }
  const bodies = functionBodies(code).sort((a, b) => a.start - b.start || b.end - a.end);
  const parents = new Map(), nesting = [];
  for (const body of bodies) {
    while (nesting.length && nesting[nesting.length - 1].end <= body.start) nesting.pop();
    parents.set(body, nesting[nesting.length - 1] ?? null);
    nesting.push(body);
  }
  /** The innermost function body that contains an offset, or null at the top level. */
  const bodyAt = (pos) => {
    let low = 0, high = bodies.length;
    while (low < high) { const mid = (low + high) >> 1; if (bodies[mid].start <= pos) low = mid + 1; else high = mid; }
    let body = bodies[low - 1] ?? null;
    while (body && body.end <= pos) body = parents.get(body);
    return body;
  };
  /** The innermost open bracket (any of `brackets`) that contains an offset, or -1. */
  const enclosing = (pos, brackets) => {
    for (let k = pos - 1; k >= 0; k--) {
      const c = code[k];
      if (c === ")" || c === "}" || c === "]") { if (!open.has(k)) return -1; k = open.get(k); }
      else if (brackets.includes(c)) return k;
    }
    return -1;
  };
  found = { close, open, bodies, bodyAt, enclosing, blockAt: (pos) => enclosing(pos, "{") };
  structures.set(code, found);
  return found;
}

/** The entries of a braced or bracketed list opened at `open`: `[start, end)` per entry, split at its own commas. */
function listEntries(code, open, close) {
  const entries = [];
  let start = open + 1;
  for (let k = open + 1; k <= close.get(open); k++) {
    const c = code[k];
    if ((c === "(" || c === "{" || c === "[") && close.has(k)) { k = close.get(k); continue; }
    if (c === "," || k === close.get(open)) { if (code.slice(start, k).trim()) entries.push([skipSpace(code, start), k]); start = k + 1; }
  }
  return entries;
}

/**
 * The keys an object literal (or an object destructuring pattern) names: `{ keys, spreads, defaults, computed }`.
 * `spreads` are the offsets of spread operands, `defaults` the keys a pattern gives a default value, `computed` whether
 * a `[key]` makes the list incomplete.
 */
function literalKeys(code, strings, open, close) {
  const keys = new Set(), defaults = new Set(), spreads = [];
  let computed = false;
  for (const [start, end] of listEntries(code, open, close)) {
    if (code.startsWith("...", start)) { spreads.push(skipSpace(code, start + 3)); continue; }
    let at = start, key = null;
    for (;;) { // modifiers: `async name(`, `get name(`, `set name(`, `*name(`
      const modifier = /^(?:(?:async|get|set)\s+(?=[\w$"'\[*])|\*\s*)/.exec(code.slice(at, end));
      if (!modifier) break;
      at += modifier[0].length;
    }
    if (code[at] === "[") { computed = true; continue; }
    if (code[at] === '"' || code[at] === "'") key = strings.find((literal) => literal.index === at)?.value ?? null;
    else key = /^[\w$]+/.exec(code.slice(at, end))?.[0] ?? null;
    if (key == null) { computed = true; continue; }
    keys.add(key);
    let depth = 0;
    for (let k = at; k < end; k++) {
      if ("([{".includes(code[k])) depth++; else if (")]}".includes(code[k])) depth--;
      else if (depth === 0 && code[k] === "=" && code[k + 1] !== ">" && code[k + 1] !== "=") { defaults.add(key); break; }
    }
  }
  return { keys, spreads, defaults, computed };
}

/** The ordered parameter names of a function body's head (null for a parameter that is a pattern). */
function parameterNames(code, body, close) {
  const paren = code.indexOf("(", body.literal);
  if (paren < 0 || paren >= body.start || !close.has(paren)) return [/[A-Za-z_$][\w$]*/.exec(code.slice(body.literal, body.start))?.[0] ?? null];
  return listEntries(code, paren, close).map(([start, end]) => /^[A-Za-z_$][\w$]*(?=\s*(?:=|$))/.exec(code.slice(start, end).trim())?.[0] ?? null);
}

/**
 * The members a value expression has, read statically: `{ members }` or `{ unknown: reason }`. It reads an object
 * literal (shorthand, methods, accessors, quoted keys, spreads of values it can read), `Object.freeze(...)` around
 * one, a name declared once in scope with such a value (plus `name.key = ...` and `Object.defineProperty(name, "key"`
 * anywhere in the file), the wrapper form `factory()` where `factory` is a parameter of an immediately called function
 * and the argument is a function with one `return`, and a reference to the global being defined (which adds nothing).
 * Anything else is unknown: the caller skips, it does not guess.
 */
function valueMembers(context, at, seen = new Set()) {
  const { code, strings, self } = context, { close, bodies, bodyAt } = structureOf(code);
  at = skipSpace(code, at);
  const frozen = /^Object\s*\.\s*freeze\s*\(/.exec(code.slice(at, at + 40));
  if (frozen) return valueMembers(context, at + frozen[0].length, seen);
  if (code[at] === "{") {
    if (!close.has(at)) return { unknown: "an unbalanced object literal" };
    const { keys, spreads, computed } = literalKeys(code, strings, at, close);
    if (computed) return { unknown: "an object literal with a computed key" };
    for (const spread of spreads) {
      const inner = valueMembers(context, spread, seen);
      if (inner.unknown) return { unknown: `an object literal that spreads ${inner.unknown}` };
      for (const key of inner.members) keys.add(key);
    }
    return { members: keys };
  }
  const selfReference = new RegExp(`^(?:${GLOBAL_HOLDER}\\s*\\??\\.\\s*)?${escapeName(self)}(?![\\w$])\\s*(?=[;,)}\\n]|$)`).exec(code.slice(at, at + 200));
  if (selfReference) return { members: new Set() };
  const word = /^[A-Za-z_$][\w$]*/.exec(code.slice(at, at + 200))?.[0];
  if (!word) return { unknown: `an expression the checker does not read (${code.slice(at, at + 40).trim()})` };
  const after = skipSpace(code, at + word.length);
  if (code[after] === "(") { // factory(...): the argument the enclosing immediately called function receives
    const wrapper = bodyAt(at);
    const index = wrapper ? parameterNames(code, wrapper, close).indexOf(word) : -1;
    const call = wrapper ? skipSpace(code, code[skipSpace(code, wrapper.end)] === ")" ? skipSpace(code, wrapper.end) + 1 : wrapper.end) : -1;
    if (index < 0 || code[call] !== "(" || !close.has(call)) return { unknown: `the result of calling ${word}()` };
    const argument = listEntries(code, call, close)[index];
    const factory = argument && bodies.find((body) => body.literal === argument[0] && body.end <= argument[1] && !code.slice(body.end, argument[1]).trim());
    if (!factory) return { unknown: `the result of calling ${word}(), whose argument is not a function literal` };
    const returns = [...code.slice(factory.start, factory.end).matchAll(/(?<![\w$.])return(?![\w$])/g)].map((m) => factory.start + m.index).filter((pos) => bodyAt(pos) === factory);
    if (returns.length !== 1) return { unknown: `the result of a factory with ${returns.length} return statements` };
    return valueMembers(context, returns[0] + 6, seen);
  }
  if (!/[;,)}]/.test(code[after] ?? ";") && !/\n\s*$/.test(code.slice(at + word.length, after))) return { unknown: `an expression the checker does not read (${code.slice(at, at + 40).trim()})` };
  if (seen.has(word)) return { unknown: `the name ${word}, which refers to itself` };
  const name = escapeName(word);
  const visible = [...code.matchAll(new RegExp(`(?<![\\w$.])(?:const|let|var)\\s+${name}\\s*=(?![=>])`, "g"))]
    .map((m) => ({ at: m.index + m[0].length, body: bodyAt(m.index) }))
    .filter((declaration) => !declaration.body || (declaration.body.start <= at && at < declaration.body.end));
  const size = (body) => (body ? body.end - body.start : Infinity);
  const nearest = Math.min(...visible.map((declaration) => size(declaration.body)));
  const declarations = visible.filter((declaration) => size(declaration.body) === nearest);
  if (declarations.length !== 1) return { unknown: `the name ${word}, which has ${declarations.length} declarations in scope` };
  const value = valueMembers(context, declarations[0].at, new Set([...seen, word]));
  if (value.unknown) return value;
  const members = new Set(value.members);
  if (new RegExp(`Object\\s*\\.\\s*assign\\s*\\(\\s*${name}\\s*,`).test(code)) return { unknown: `the name ${word}, which Object.assign extends` };
  for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${name}\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*=(?![=>])`, "g"))) members.add(match[1]);
  for (const match of code.matchAll(new RegExp(`Object\\s*\\.\\s*defineProperty\\s*\\(\\s*${name}\\s*,\\s*(?=["'])`, "g"))) {
    const key = strings.find((literal) => literal.index === match.index + match[0].length)?.value;
    if (key == null) return { unknown: `the name ${word}, which gains a property the checker does not read` };
    members.add(key);
  }
  return { members };
}

/** Every `<holder>.<Global> = value` of a file: `{ name, members } | { name, unknown }`, in source order. */
function globalAssignments(code, strings) {
  return [...code.matchAll(GLOBAL_ASSIGNMENT)].filter((match) => isModuleGlobalName(match[1]))
    .map((match) => ({ name: match[1], index: match.index, ...valueMembers({ code, strings, self: match[1] }, match.index + match[0].length) }));
}

/** What `module.exports = value` gives a Node caller of a file: `{ members }`, `{ unknown }`, or null without one. */
function nodeExports(code, strings) {
  const assignments = [...code.matchAll(/(?<![\w$.])module\s*\.\s*exports\s*=(?![=>])/g)];
  if (!assignments.length) return null;
  const members = new Set();
  for (const match of assignments) {
    const value = valueMembers({ code, strings, self: "module.exports" }, match.index + match[0].length);
    if (value.unknown) return value;
    for (const key of value.members) members.add(key);
  }
  return { members };
}

/**
 * The export surface of the root modules, derived from their source:
 * `Map<global, { files, members, node } | { files, unknown }>`. A global several scripts assign (the worker's catalog
 * stub in program-engine.js, the telemetry guard in app.js) has the union of what they assign; one unreadable
 * assignment makes the whole global unknown. `node` is what the assigning files give `require()`, which a name bound to
 * `root.X || require("./x.js")` may also hold (exercises.js exports other names to Node than to the page); it is null
 * when one of them cannot be read, and such a name is then not checked.
 */
export function moduleMembers(model) {
  const globals = new Map();
  for (const file of model.rootScripts) {
    const { code, strings } = model.scan(file);
    for (const assignment of globalAssignments(code, strings)) {
      const entry = globals.get(assignment.name) ?? { files: [], members: new Set(), node: new Set() };
      if (!entry.files.includes(file)) {
        entry.files.push(file);
        const exported = nodeExports(code, strings);
        if (exported?.unknown) entry.node = null;
        else for (const key of exported?.members ?? []) entry.node?.add(key);
      }
      if (assignment.unknown) entry.unknown = entry.unknown ?? `${file} assigns it ${assignment.unknown}`;
      else for (const key of assignment.members) entry.members.add(key);
      globals.set(assignment.name, entry);
    }
  }
  for (const entry of globals.values()) if (entry.unknown) delete entry.members;
  return globals;
}

/**
 * The end of an initializer that only reaches one module global, or null: `window.X`, a bare `X`, guards around them
 * (`typeof window !== "undefined" ? window.X : null`, `(typeof window !== "undefined" && window.X) || null`,
 * `root?.X || (typeof require === "function" ? require("./x.js") : null)`). Returns `{ global, node, end }`, `node`
 * when a `require()` may supply the value.
 */
function aliasInitializer(code, at, globalPattern) {
  let depth = 0, global = null, node = false, k = at;
  const token = new RegExp(`^(?:(?:${GLOBAL_HOLDER}\\s*\\??\\.\\s*)?(${globalPattern})(?![\\w$])|typeof\\s+(?:${GLOBAL_HOLDER}\\s*\\??\\.\\s*)?[\\w$]+\\s*[!=]==?\\s*(?:"\\s*"|'\\s*')|require\\s*\\(\\s*(?:"\\s*"|'\\s*')\\s*\\)|null(?![\\w$])|undefined(?![\\w$])|&&|\\|\\||\\?\\?|[?:])`);
  for (;;) {
    while (k < code.length && (code[k] === " " || code[k] === "\t" || (depth > 0 && /\s/.test(code[k])))) k++;
    if (code[k] === "(") { depth++; k++; continue; }
    if (code[k] === ")" && depth > 0) { depth--; k++; continue; }
    const match = token.exec(code.slice(k, k + 160));
    if (!match) break;
    if (match[1]) { if (global && global !== match[1]) return null; global = match[1]; }
    else if (match[0].startsWith("require")) node = true;
    k += match[0].length;
  }
  if (!global || depth !== 0) return null;
  // The initializer ends here: at a separator, or at a line break the next line does not continue.
  const rest = code.slice(k, k + 80);
  const ends = /^[ \t]*[,;)}]/.test(rest) || /^\s*$/.test(rest) || (/^[ \t]*\r?\n/.test(rest) && !/^\s*[.?(\[|&:+\-*/=<>]/.test(rest));
  return ends ? { global, node, end: k } : null;
}

/** Is the declarator that starts at `at` part of a const/let/var statement? Returns the keyword or null. */
function declarationKeyword(code, at, open) {
  for (let k = at - 1; k >= 0; k--) {
    const c = code[k];
    if (c === ")" || c === "}" || c === "]") { if (!open.has(k)) return null; k = open.get(k); continue; }
    if (c === ";" || c === "(" || c === "{" || c === "[") return null;
    if (c === "\n") {
      let before = k - 1; while (before >= 0 && /\s/.test(code[before])) before--;
      const next = skipSpace(code, k);
      if (!",([{=+-*/&|?:<>!".includes(code[before] ?? ";") && !",.?:+-*/&|)]}=<>".includes(code[next] ?? ";")) return null;
    }
    const keyword = /(?<![\w$.])(const|let|var)$/.exec(code.slice(Math.max(0, k - 6), k + 1));
    if (keyword && /\s/.test(code[k + 1] ?? "")) return keyword[1];
  }
  return null;
}

/**
 * Local names that stand for a module global, and members a file reads by destructuring one:
 * `{ aliases: [{ name, global, node, range, holes }], destructured: [{ global, node, member, index }] }`. An alias is
 * a declarator `const NAME = <aliasInitializer>`; it holds from there to the end of its block (its function for `var`). Where a
 * nested function binds the same name again, that function is left out; where the alias's own function does (another
 * declaration, an assignment, a parameter, a pattern), the alias is dropped. The check may miss a read through a
 * name it drops; it never reads a different value as the module.
 */
function moduleAliases(code, globalPattern) {
  const { close, open, bodies, bodyAt, enclosing, blockAt } = structureOf(code);
  const aliases = [], destructured = [];
  /** Does this occurrence of a name bind or assign it (a declaration, an assignment, a catch, a pattern)? */
  const rebinds = (at, length) => {
    const after = skipSpace(code, at + length);
    if (code[after] === "=" && code[after + 1] !== "=" && code[after + 1] !== ">") return true;
    if (/(?<![\w$.])(?:const|let|var|function\s*\*?|class)\s+$|catch\s*\(\s*$/.test(code.slice(Math.max(0, at - 24), at))) return true;
    if (!",}]".includes(code[after] ?? "")) return false;
    const pattern = enclosing(at, "{[(");
    if (pattern < 0 || code[pattern] === "(" || !close.has(pattern)) return false;
    return /^\s*(?:=(?![=>])|of(?![\w$])|in(?![\w$]))/.test(code.slice(close.get(pattern) + 1, close.get(pattern) + 12));
  };
  const binding = new RegExp(`(?<![\\w$.])(?:([A-Za-z_$][\\w$]*)|(\\}))\\s*=(?![=>])(?=[^;\\n]{0,160}?(?:${globalPattern}))`, "g");
  for (const match of code.matchAll(binding)) {
    const initializer = aliasInitializer(code, match.index + match[0].length, globalPattern);
    if (!initializer) continue;
    const start = match[2] ? open.get(match.index) : match.index;
    if (start == null) continue;
    const keyword = declarationKeyword(code, start, open);
    if (!keyword) continue;
    if (match[2]) {
      const { keys, defaults, computed } = literalKeys(code, [], start, close);
      if (!computed) for (const key of keys) if (!defaults.has(key)) destructured.push({ global: initializer.global, node: initializer.node, member: key, index: start });
      continue;
    }
    const name = match[1], own = bodyAt(match.index);
    const block = blockAt(match.index);
    const scopeEnd = keyword === "var" ? (own ? own.end : code.length) : block < 0 ? code.length : close.get(block) ?? code.length;
    const range = [initializer.end, scopeEnd];
    const occurrence = new RegExp(`(?<![\\w$.])${escapeName(name)}(?![\\w$])`, "g");
    const sites = [
      ...[...code.slice(range[0], range[1]).matchAll(occurrence)].map((m) => range[0] + m.index).filter((site) => rebinds(site, name.length)),
      ...bodies.filter((body) => body.literal >= range[0] && body.end <= range[1] && code.slice(body.literal, body.start).search(occurrence) >= 0).map((body) => body.start),
    ];
    const holes = [];
    let dropped = false;
    for (const site of sites) {
      const body = bodyAt(site);
      if (body === own || !body) { dropped = true; break; }
      holes.push([body.literal, body.end]);
    }
    if (dropped) continue;
    aliases.push({ name, global: initializer.global, node: initializer.node, range, holes });
    // `const { a, b } = NAME` reads a and b of the module.
    for (const pattern of code.slice(range[0], range[1]).matchAll(new RegExp(`\\}\\s*=(?![=>])\\s*${escapeName(name)}(?![\\w$])\\s*(?=[;,)\\n]|$)`, "g"))) {
      const from = open.get(range[0] + pattern.index);
      if (from == null || holes.some(([low, high]) => low <= from && from < high)) continue;
      const { keys, defaults, computed } = literalKeys(code, [], from, close);
      if (!computed) for (const key of keys) if (!defaults.has(key)) destructured.push({ global: initializer.global, node: initializer.node, member: key, index: from });
    }
  }
  return { aliases, destructured };
}

/** Who is checked: root scripts, and the tests, tools and sibling sites that reach the same globals. Vendored code is not ours. */
const MEMBER_READER_SCOPE = /^(?:test|tools|studio|programlab)\/(?!(?:.*\/)?vendor\/).+\.(?:m?js|cjs)$|^[^/]+\.js$/;

/**
 * Member accesses of module globals in code-only text: `{ reads, writes }`, each `{ global, member, index, node }`. A
 * read is `Global.member` or `Global?.member`, directly or through an alias (moduleAliases), and a key destructured
 * from the global. Not reads, as tools/README.md documents: an assignment to the member (a write); an optional-feature
 * probe (`typeof Global.member`, `Global.member?.`), which cannot throw and is how a caller tolerates a member that
 * may be absent; a computed access; and the members every object has.
 */
export function memberAccesses(code, globalNames) {
  const reads = [], writes = [];
  if (!globalNames.length) return { reads, writes };
  const globalPattern = globalNames.map(escapeName).sort((a, b) => b.length - a.length).join("|");
  if (!new RegExp(`(?<![\\w$])(?:${globalPattern})(?![\\w$])`).test(code)) return { reads, writes };
  const member = "\\s*(?:\\?\\.|\\.)\\s*([A-Za-z_$][\\w$]*)";
  const consider = (access, end) => {
    if (OBJECT_MEMBERS.has(access.member)) return;
    const after = code.slice(end, end + 12);
    if (/^\s*(?:=(?![=>])|(?:[-+*/%&|^]|\*\*|&&|\|\||\?\?|<<|>>>?)=(?!=))/.test(after)) { writes.push(access); return; }
    if (/^\s*\?\./.test(after)) return;
    let before = access.index;
    for (;;) { // back over the holder chain: window.X, frame.contentWindow.X
      const holder = /[\w$]+\s*\??\.\s*$/.exec(code.slice(Math.max(0, before - 80), before));
      if (!holder) break;
      before -= holder[0].length;
    }
    if (/(?<![\w$.])typeof\s*$/.test(code.slice(Math.max(0, before - 12), before))) return;
    reads.push(access);
  };
  // A file that binds the global's own name (`const RepForgeX = require("../x.js")`) may hold the Node exports.
  const bound = new Set([...code.matchAll(new RegExp(`(?<![\\w$.])(?:const|let|var|import)\\s+(?:\\*\\s*as\\s+)?(${globalPattern})(?![\\w$])`, "g"))].map((m) => m[1]));
  for (const match of code.matchAll(new RegExp(`(?<![\\w$])(${globalPattern})(?![\\w$])${member}`, "g"))) {
    consider({ global: match[1], member: match[2], index: match.index, node: bound.has(match[1]) }, match.index + match[0].length);
  }
  const { aliases, destructured } = moduleAliases(code, globalPattern);
  for (const alias of aliases) {
    for (const match of code.slice(...alias.range).matchAll(new RegExp(`(?<![\\w$.])${escapeName(alias.name)}(?![\\w$])${member}`, "g"))) {
      const index = alias.range[0] + match.index;
      if (alias.holes.some(([from, to]) => from <= index && index < to)) continue;
      consider({ global: alias.global, member: match[1], index, node: alias.node }, index + match[0].length);
    }
  }
  for (const read of destructured) if (!OBJECT_MEMBERS.has(read.member)) reads.push(read);
  reads.sort((a, b) => a.index - b.index);
  return { reads, writes };
}

function memberContract(model) {
  const id = "module-member-contract", out = [];
  const globals = moduleMembers(model);
  for (const [name, entry] of globals) {
    if (entry.unknown && !MEMBER_CONTRACT_SKIPPED.has(name)) {
      out.push(violation(id, entry.files[0], 1, name,
        `the member contract cannot read what ${name} exports: ${entry.unknown}; assign it an object literal (or Object.freeze of one, or a name declared with one), or add ${name} with a reason to MEMBER_CONTRACT_SKIPPED in tools/check-architecture.mjs`));
    }
  }
  for (const [name] of MEMBER_CONTRACT_SKIPPED) {
    const entry = globals.get(name);
    if (entry ? !entry.unknown : model.has("index.html")) { // a synthetic model without the page has no modules to miss
      out.push(violation(id, "tools/check-architecture.mjs", 1, name,
        `MEMBER_CONTRACT_SKIPPED lists ${name}, ${entry ? "whose members the checker now reads" : "which no root module assigns"}; remove the entry`));
    }
  }
  const checked = [...globals].filter(([, entry]) => entry.members).map(([name]) => name);
  const rootScripts = new Set(model.rootScripts);
  for (const file of model.tracked) {
    if (!MEMBER_READER_SCOPE.test(file)) continue;
    const { code, strings } = model.scan(file);
    const { reads, writes } = memberAccesses(code, checked);
    if (!reads.length) continue;
    // What this file adds itself: a test that stubs a global, or sets one member of it, may read what it set.
    const own = new Map();
    const unreadable = new Set();
    if (!rootScripts.has(file)) {
      for (const assignment of globalAssignments(code, strings)) {
        if (assignment.unknown) unreadable.add(assignment.name);
        else own.set(assignment.name, new Set([...(own.get(assignment.name) ?? []), ...assignment.members]));
      }
    }
    for (const write of writes) own.set(write.global, new Set([...(own.get(write.global) ?? []), write.member]));
    for (const read of reads) {
      const entry = globals.get(read.global);
      if (entry.members.has(read.member) || own.get(read.global)?.has(read.member) || unreadable.has(read.global)) continue;
      if (read.node && (!entry.node || entry.node.has(read.member))) continue;
      out.push(violation(id, file, lineOf(code, read.index), `${read.global}.${read.member}`,
        `${file} reads ${read.global}.${read.member}, but ${entry.files.join(" and ")} ${entry.files.length > 1 ? "do" : "does"} not export ${read.member}; call a member the module exports, or export it from ${entry.files[0]} in the same change (a probe that tolerates its absence is written typeof ${read.global}.${read.member} or ${read.global}.${read.member}?.())`));
    }
  }
  return out;
}

/**
 * `window.<name>` in a test or a tool that nothing defines is silent behind a guard: `window.gone?.()` passes and does
 * nothing. A name is defined when a root script declares it as a top-level function or `var`, or assigns it to the
 * global object; when the reading file assigns it itself; or when the platform provides it (PLATFORM_GLOBALS). Names
 * starting `__` belong to the test-seams rule. A bare call already throws, so it is not read here.
 */
export const PLATFORM_GLOBALS = new Set([
  "addEventListener", "dispatchEvent", "getSelection", "matchMedia", "open", "removeEventListener", "scrollBy", "scrollTo", "scrollY",
  "jsQR", // not the platform: the decoder Studio vendors and loads by script tag
]);
/**
 * `file\0name` pairs that name a global on purpose, each with its reason. It covers only a line that matches `line`, so
 * another read of the same name in that file is still reported. An entry that covers nothing fails.
 */
const OLD_RELEASE_STOP = {
  line: /RestDialUi\.stopRest\(\)/,
  reason: "the boot helper also boots the old release 3fbae92f, where stopRest is a top-level function and RestDialUi does not exist",
};
export const PAGE_GLOBAL_EXEMPTIONS = new Map([
  ["test/workout-draft-storage.mjs\0stopRest", OLD_RELEASE_STOP],
  ["test/workout-draft-sw-upgrade.mjs\0stopRest", OLD_RELEASE_STOP],
]);
const PAGE_GLOBAL_READER_SCOPE = /^(?:test|tools)\/(?!(?:.*\/)?vendor\/).+\.(?:m?js|cjs)$/;
const PAGE_GLOBAL_ASSIGNMENT = new RegExp(`(?<![\\w$.])(?:${GLOBAL_HOLDER}|globalObj)\\s*\\.\\s*([A-Za-z_$][\\w$]*)\\s*(?:\\?\\?|\\|\\||&&)?=(?![=>])`, "g");

/** The names the page scripts put on the global object. */
function pageGlobals(model) {
  const names = new Set();
  for (const file of model.rootScripts) {
    const source = model.text(file) ?? "";
    const { tokens } = tokenize(source);
    for (const unit of topLevelUnits(tokens)) {
      if (["function", "async", "var"].includes(tokens[unit.from].text)) for (const name of unit.names) names.add(name);
    }
    for (const [, name] of model.scan(file).code.matchAll(PAGE_GLOBAL_ASSIGNMENT)) names.add(name);
  }
  return names;
}

function pageGlobalContract(model) {
  const id = "page-global-contract", out = [];
  const defined = pageGlobals(model);
  const used = new Set();
  const reads = [
    /(?<![\w$.])window\s*\.\s*([A-Za-z_$][\w$]*)\s*(?:\?\.\s*)?\(/g,
    /(?<![\w$.])if\s*\(\s*!*\s*window\s*\.\s*([A-Za-z_$][\w$]*)(?![\w$])(?!\s*[.?[(])/g,
    /(?<![\w$.])typeof\s+window\s*\.\s*([A-Za-z_$][\w$]*)(?![\w$])(?!\s*(?:\?\.|[.[(]))/g,
  ];
  for (const file of model.tracked) {
    if (!PAGE_GLOBAL_READER_SCOPE.test(file)) continue;
    const { code } = model.scan(file);
    const own = new Set([...code.matchAll(PAGE_GLOBAL_ASSIGNMENT)].map((m) => m[1]));
    for (const pattern of reads) {
      for (const match of code.matchAll(pattern)) {
        const name = match[1];
        if (name.startsWith("__") || defined.has(name) || own.has(name) || PLATFORM_GLOBALS.has(name)) continue;
        const exemption = PAGE_GLOBAL_EXEMPTIONS.get(`${file}\0${name}`);
        if (exemption?.line.test(model.text(file).split("\n")[lineOf(code, match.index) - 1])) { used.add(`${file}\0${name}`); continue; }
        out.push(violation(id, file, lineOf(code, match.index), name,
          `${file} reads window.${name}, which no root script defines: behind a guard it passes and does nothing; call what the page exports (a module member, such as RestDialUi.stopRest()) or a bare function that exists`));
      }
    }
  }
  for (const key of PAGE_GLOBAL_EXEMPTIONS.keys()) {
    const [file, name] = key.split("\0");
    if (used.has(key) || !model.has("index.html") || !model.has(file)) continue;
    out.push(violation(id, "tools/check-architecture.mjs", 1, name,
      `PAGE_GLOBAL_EXEMPTIONS lists ${name} in ${file}, which no longer reads it or finds it defined; remove the entry`));
  }
  return out;
}

function appTopLevelState(model) {
  const file = "app.js", source = model.text(file);
  if (source == null) return [];
  return topLevelState(source).lets.map(({ line }) => violation("app-top-level-state", file, line, "top-level let",
    "app.js declares top-level mutable state; move it behind a module boundary"));
}

const inOrder = (check) => (model) => check(model).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
export const RULES = [
  { id: "release-inventory", check: inOrder(releaseInventory) },
  { id: "load-order", check: inOrder(loadOrder) },
  { id: "module-layers", check: inOrder(moduleLayers) },
  { id: "layer-direction", check: inOrder(layerDirection), debt: "lower-layer module references a higher-layer global; inject or move caller up" },
  { id: "kg-per-lb-owner", check: inOrder(kgPerLbOwnership) },
  { id: "local-host-owner", check: inOrder(localHostOwnership) },
  { id: "runtime-doors", check: inOrder(runtimeDoors) },
  { id: "storage-key-ownership", check: inOrder(storageKeyOwnership) },
  { id: "layer-purity", check: inOrder(layerPurity) },
  { id: "test-seams", check: inOrder(testSeams) },
  { id: "agent-prose-budget", check: inOrder(agentProseBudget) },
  { id: "draft-store-owner", check: inOrder(draftStoreOwner) },
  { id: "draft-assignment-point", check: inOrder(draftAssignmentPoint) },
  { id: "no-draft-mirror-collections", check: inOrder(noDraftMirrorCollections) },
  { id: "no-root-deps", check: inOrder(noRootDeps) },
  { id: "no-committed-posthog-config", check: inOrder(noCommittedPosthogConfig) },
  { id: "frozen-repforge-identifiers", check: inOrder(frozenRepforgeIdentifiers) },
  { id: "brand-copy-no-repforge", check: inOrder(brandCopyNoRepforge) },
  { id: "no-sensitive-console-logs", check: inOrder(noSensitiveConsoleLogs) },
  { id: "no-model-names", check: inOrder(noModelNames) },
  { id: "dead-css", check: inOrder(deadCss) },
  { id: "shadowed-css", check: inOrder(shadowedCss) },
  { id: "tool-inventory", check: inOrder(toolInventory), debt: "no known caller: nothing schedules, imports or documents it as a manual tool (Plan 087 T3)" },
  { id: "app-top-level-state", check: inOrder(appTopLevelState), debt: "top-level mutable state belongs behind a module boundary" },
  { id: "fixed-sleeps", check: inOrder(fixedSleepRule), debt: "waits a fixed time; wait on an observable state with the helpers in test/browser.mjs (AGENTS.md: no arbitrary sleeps)" },
  { id: "app-source-scraping", check: inOrder(appSourceScraping) },
  { id: "ui-primitives", check: inOrder(uiPrimitives) },
  { id: "no-direct-smooth-scroll", check: inOrder(noDirectSmoothScroll) },
  { id: "no-spring-literals", check: inOrder(noSpringLiterals) },
  { id: "no-direct-motion-runtime", check: inOrder(noDirectMotionRuntime) },
  { id: "motion-layer-contract", check: inOrder(motionLayerContract) },
  { id: "motion-caller-contract", check: inOrder(motionCallerContracts) },
  { id: "module-member-contract", check: inOrder(memberContract), debt: "reads a member its module does not export; call an exported member or export this one from the module" },
  { id: "page-global-contract", check: inOrder(pageGlobalContract), debt: "names a page global no root script defines, so a guarded call passes and does nothing" },
  { id: "no-ts-directives", check: inOrder(noTsDirectives) },
  { id: "no-useless-catch", check: inOrder(noUselessCatch) },
  { id: "no-empty-catch", check: inOrder(noEmptyCatch), debt: "empty catch swallows errors; handle explicitly, return a tagged failure, or let it propagate" },
  { id: "no-silent-catch", check: inOrder(noSilentCatch), debt: "catch silently returns a bare literal; return a tagged result or handle the failure explicitly" },
  { id: "no-conditional-empty-object-spread", check: inOrder(noConditionalEmptyObjectSpread), debt: "conditional spread with {}; build the object without spreading an empty literal" },
  { id: "no-runtime-typeof", check: inOrder(noRuntimeTypeof), debt: "ad-hoc runtime typeof guard; rely on strict JSDoc types and a single boundary validator" },
  { id: "max-function-lines", check: inOrder(maxFunctionLines), debt: "function exceeds 80 lines; split distinct phases into cohesive helpers" },
  { id: "max-nesting-depth", check: inOrder(maxNestingDepth), debt: "control-flow nesting exceeds 5 levels; use early returns or extract a helper" },
  { id: "max-params", check: inOrder(maxParams), debt: "function takes more than 6 parameters; pass a typed options object" },
  { id: "no-thin-wrapper", check: inOrder(noThinWrapper), debt: "pass-through forwarding wrapper; call the target directly" },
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

/**
 * The first baseline of a debt-ratchet rule (a rule with a `debt` reason): one entry per (file, match) with its count.
 * It refuses a rule that already has entries, so it can introduce a ratchet but never raise one; later changes go
 * through --prune, which only lowers.
 */
export function recordRule(ruleId, violations, baseline, reason) {
  if (!RULES.some((rule) => rule.id === ruleId)) throw new Error(`unknown rule ${ruleId}`);
  if ((baseline.rules?.[ruleId] ?? []).length) throw new Error(`${ruleId} already has a baseline; fix the new violations, or run --prune after fixing old ones. The baseline only shrinks`);
  const counts = new Map();
  for (const v of violations.filter((item) => item.rule === ruleId)) { const key = `${v.file}\0${v.match}`; counts.set(key, (counts.get(key) ?? 0) + 1); }
  const entries = [...counts].map(([key, count]) => { const [file, match] = key.split("\0"); return { file, match, ...(count > 1 ? { count } : {}), reason }; })
    .sort((a, b) => a.file.localeCompare(b.file) || a.match.localeCompare(b.match));
  return { ...baseline, rules: { ...baseline.rules, [ruleId]: entries } };
}

export const formatViolation = (v) => `${v.file}:${v.line}  ${v.rule}  ${v.message}`;

export function checkRepository(model = readRepository(), baseline = JSON.parse(model.text(BASELINE_PATH) ?? "{}")) {
  const violations = RULES.flatMap((rule) => rule.check(model));
  return { violations, ...applyBaseline(violations, baseline) };
}

async function main(argv) {
  if (askedForHelp(import.meta.url, argv)) return 0;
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
  const rulesOnly = ["--no-contracts", "--record", "--prune"].some((flag) => argv.includes(flag));
  const early = RUNS_SIDE_BY_SIDE && !rulesOnly ? runContractCheckers() : null; // started first, they run while the rules do
  const { violations, failures, stale } = checkRepository(model, baseline);
  if (argv.includes("--record")) {
    const id = argv[argv.indexOf("--record") + 1];
    const rule = RULES.find((candidate) => candidate.id === id);
    if (!rule?.debt) { console.error(`architecture: --record names a debt-ratchet rule (${RULES.filter((r) => r.debt).map((r) => r.id).join(", ")}), not ${id}`); return 1; }
    try {
      const next = recordRule(id, rule.check(model), baseline, rule.debt);
      writeFileSync(join(ROOT, BASELINE_PATH), `${JSON.stringify(next, null, 2)}\n`);
      console.log(`architecture: recorded ${next.rules[id].length} ${id} entr${next.rules[id].length === 1 ? "y" : "ies"} (${next.rules[id].reduce((sum, entry) => sum + (entry.count ?? 1), 0)} occurrences)`);
      return 0;
    } catch (error) { console.error(`architecture: ${error.message}`); return 1; }
  }
  if (argv.includes("--prune")) {
    writeFileSync(join(ROOT, BASELINE_PATH), `${JSON.stringify(pruneBaseline(violations, baseline), null, 2)}\n`);
    console.log(`architecture: pruned ${stale.length} stale baseline entr${stale.length === 1 ? "y" : "ies"}`);
    return 0;
  }
  for (const v of [...failures, ...stale]) console.error(formatViolation(v));
  const contracts = rulesOnly ? [] : await (early ?? runContractCheckers());
  for (const result of contracts.filter((item) => !item.ok)) console.error(`${result.file}  contract-checker  failed; its own output:\n${result.output.replace(/^/gm, "    ")}`);
  const perRule = RULES.map((rule) => `${rule.id} ${violations.filter((v) => v.rule === rule.id).length}`).join(", ");
  const contractFailures = contracts.filter((item) => !item.ok).length;
  if (contractFailures && !failures.length && !stale.length) {
    console.error(`architecture: ${contractFailures} contract checker(s) failed; fix what each one reports (the checkers are listed in CONTRACT_CHECKERS)`);
    return 1;
  }
  if (failures.length || stale.length) {
    console.error(`architecture: ${failures.length} violation(s) outside the baseline, ${stale.length} stale baseline entr${stale.length === 1 ? "y" : "ies"}. ` +
      "Fix the code each line names; after adding or removing a window.__repforge* hook run node tools/check-architecture.mjs --seams, " +
      "and after fixing a baselined violation run node tools/check-architecture.mjs --prune. Never add a new violation to the baseline.");
    return 1;
  }
  const skipped = contracts.map(notRun).filter(Boolean);
  console.log(`architecture: ${RULES.length} rules pass; baselined occurrences: ${perRule}; ${contracts.length - skipped.length} contract checkers pass (${Date.now() - started} ms)`);
  for (const what of skipped) console.log(`architecture: NOT RUN: ${what}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(await main(process.argv.slice(2)));
