#!/usr/bin/env node
// Coupling report for app.js (Plan 088 packet C1). For each section of the coordinator, or for a line range, it
// lists the top-level names the code reads, writes and calls outside itself, and the names it declares that the
// rest of the file uses. It ranks extraction candidates and drafts the host interface of a `create(host)` module.
//
//   node tools/app-coupling.mjs                          every section, one row each
//   node tools/app-coupling.mjs --range landing=25618-27050 [--range ...]   one detailed report per range
//   node tools/app-coupling.mjs --json                   the same data as JSON
//   node tools/app-coupling.mjs --file program-editor.js any classic script
//
// It reads text, not a syntax tree (the repository has no parser dependency). Known limits, all on the safe side
// for ranking: a top-level name that a function also binds locally is treated as local for that whole function and
// counted under "shadowed"; names built from strings and names reached through `window.` are not seen.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scanSource } from "./check-architecture.mjs";
import { askedForHelp } from "./usage.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = /[A-Za-z_$][\w$]*|\d[\w.]*|=>|\.\.\.|\?\.(?!\d)|\+\+|--|[=!]==?|&&=|\|\|=|\?\?=|\*\*=|>>>=|<<=|>>=|[-+*/%&|^]=|[{}()[\];,.:?=<>!+\-*/%&|^~]/g;
const DECLARATORS = new Set(["let", "const", "var"]);
const OPEN = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);
const CLOSE = new Set([")", "]", "}"]);
const CONTINUES_AFTER = new Set([",", "=", "=>", ".", "?.", "?", ":", "(", "[", "{", "+", "-", "*", "/", "%", "&", "|", "^", "<", ">", "!", "~", "...",
  "==", "===", "!=", "!==", "&&=", "||=", "??=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^="]);
const CONTINUES_BEFORE = new Set([",", "=", "=>", ".", "?.", "?", ":", "(", "[", ")", "]", "}", "+", "-", "*", "/", "%", "&", "|", "^", "<", ">",
  "==", "===", "!=", "!==", "&&=", "||=", "??=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "in", "of", "instanceof"]);
const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "&&=", "||=", "??=", "**=", ">>>=", "<<=", ">>=", "++", "--"]);
const isName = (t) => /^[A-Za-z_$]/.test(t);

/** Tokens of code-only text, with regex flags removed and each bracket paired with its partner. */
export function tokenize(source) {
  const scan = scanSource(source);
  const chars = scan.code.split("");
  for (const regex of scan.regexes) {
    let k = regex.index + regex.value.length + 2;
    while (/[a-z]/i.test(chars[k] ?? "")) chars[k++] = " ";
  }
  const code = chars.join("");
  const starts = [0];
  for (let k = 0; k < code.length; k++) if (code.charCodeAt(k) === 10) starts.push(k + 1);
  const lineAt = (index) => {
    let low = 0, high = starts.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid] <= index) low = mid; else high = mid - 1; }
    return low + 1;
  };
  const tokens = [];
  const stack = [];
  for (const match of code.matchAll(TOKEN)) {
    const text = match[0];
    const index = match.index;
    // A template's `${` survives the scan as code: the `$` is not a name there.
    if (text === "$" && code[index + 1] === "{") continue;
    const token = { text, index, line: lineAt(index), depth: stack.length, pair: -1, parent: stack.length ? stack[stack.length - 1] : -1 };
    if (OPEN.has(text)) stack.push(tokens.length);
    else if (CLOSE.has(text)) {
      const open = stack.pop();
      if (open !== undefined) { token.pair = open; tokens[open].pair = tokens.length; }
      token.depth = stack.length;
    }
    tokens.push(token);
  }
  return { tokens, lines: starts.length, text: String(source) };
}

/** Names a parameter list or a declarator pattern binds, between token positions [from, to). */
function boundNames(tokens, from, to) {
  const names = [];
  let k = from;
  while (k < to) {
    // one element: binding part up to a top-level `=`, then a default to the next top-level comma
    let inDefault = false;
    const base = tokens[k]?.depth ?? 0;
    for (; k < to; k++) {
      const t = tokens[k];
      if (t.depth === base && t.text === ",") { k++; break; }
      if (inDefault) continue;
      if (t.depth === base && t.text === "=") { inDefault = true; continue; }
      if (t.text === "=" && t.depth > base) { // a default inside a pattern: skip to the next comma or closer at that depth
        const depth = t.depth;
        while (k + 1 < to && !(tokens[k + 1].depth === depth && tokens[k + 1].text === ",") && !(tokens[k + 1].depth < depth)) k++;
        continue;
      }
      if (isName(t.text) && tokens[k + 1]?.text !== ":" ) names.push(t.text);
    }
  }
  return names;
}

/** End (exclusive token position) of the declaration statement that starts at `from`, honouring ASI. */
function statementEnd(tokens, from) {
  const depth = tokens[from].depth;
  for (let k = from + 1; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.depth < depth) return k;
    if (t.depth !== depth) continue;
    if (OPEN.has(t.text) && t.pair > 0) { k = t.pair; continue; }
    if (t.text === ";") return k + 1;
    const prev = tokens[k - 1];
    if (t.line > prev.line && !CONTINUES_AFTER.has(prev.text) && !CONTINUES_BEFORE.has(t.text)) return k;
  }
  return tokens.length;
}

/** Declarators of a let/const/var statement at [from, end): `{ names, initAt }` each. */
function declarators(tokens, from, end) {
  const out = [];
  const depth = tokens[from].depth;
  let k = from + 1;
  while (k < end) {
    let stop = k;
    while (stop < end && !(tokens[stop].depth === depth && (tokens[stop].text === "," || tokens[stop].text === ";"))) {
      if (OPEN.has(tokens[stop].text) && tokens[stop].pair > 0 && tokens[stop].depth === depth) stop = tokens[stop].pair;
      stop++;
    }
    let eq = k;
    while (eq < stop && !(tokens[eq].depth === depth && tokens[eq].text === "=")) {
      if (OPEN.has(tokens[eq].text) && tokens[eq].pair > 0) eq = tokens[eq].pair;
      eq++;
    }
    const names = boundNames(tokens, k, Math.min(eq, stop));
    if (names.length) out.push({ names, at: k, initAt: eq < stop ? eq + 1 : -1 });
    k = stop + 1;
  }
  return out;
}

function initializerKind(tokens, initAt, keyword) {
  if (initAt < 0) return "state";
  const a = tokens[initAt]?.text, b = tokens[initAt + 1]?.text;
  let arrow = false;
  if (a === "async" || a === "function") arrow = true;
  else if (isName(a) && b === "=>") arrow = true;
  else if (a === "(" && tokens[tokens[initAt].pair + 1]?.text === "=>") arrow = true;
  if (arrow) return "function";
  if (keyword !== "const") return "state";
  if (a === "new" || a === "[" || a === "{") return "state"; // a container the code mutates in place
  return "constant";
}

/** The file as top-level units: declarations and load-time statements, each with its token span. */
export function topLevelUnits(tokens) {
  const units = [];
  let k = 0;
  while (k < tokens.length) {
    const t = tokens[k];
    if (t.depth !== 0) { k++; continue; }
    if (t.text === ";") { k++; continue; }
    const isAsyncFn = t.text === "async" && tokens[k + 1]?.text === "function";
    if (t.text === "function" || isAsyncFn) {
      let n = k + (isAsyncFn ? 2 : 1);
      if (tokens[n]?.text === "*") n++;
      const params = n + 1;
      const body = tokens[params]?.pair + 1;
      const end = (tokens[body]?.pair ?? body) + 1;
      units.push({ kind: "function", names: [tokens[n].text], nameAt: [n], from: k, to: end });
      k = end; continue;
    }
    if (t.text === "class") {
      let body = k + 2;
      while (tokens[body] && tokens[body].text !== "{") body++;
      const end = (tokens[body]?.pair ?? body) + 1;
      units.push({ kind: "function", names: [tokens[k + 1].text], nameAt: [k + 1], from: k, to: end });
      k = end; continue;
    }
    if (DECLARATORS.has(t.text)) {
      const end = statementEnd(tokens, k);
      for (const d of declarators(tokens, k, end)) {
        units.push({ kind: initializerKind(tokens, d.initAt, t.text), names: d.names, nameAt: [], declAt: d.at, from: k, to: end, shared: true });
      }
      if (!units.length || units[units.length - 1].from !== k) units.push({ kind: "effect", names: [], from: k, to: end });
      k = end; continue;
    }
    const end = statementEnd(tokens, k);
    units.push({ kind: "effect", names: [], from: k, to: Math.max(end, k + 1) });
    k = Math.max(end, k + 1);
  }
  return units;
}

/** End (exclusive) of a concise arrow body that starts at `from`. */
function expressionEnd(tokens, from) {
  const depth = tokens[from]?.depth ?? 0;
  for (let k = from; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.depth < depth) return k;
    if (t.depth !== depth) continue;
    if (OPEN.has(t.text) && t.pair > 0) { k = t.pair; continue; }
    if (t.text === "," || t.text === ";") return k;
    if (k > from && t.line > tokens[k - 1].line && !CONTINUES_AFTER.has(tokens[k - 1].text) && !CONTINUES_BEFORE.has(t.text)) return k;
  }
  return tokens.length;
}

/**
 * Local bindings inside [from, to): name -> list of token spans [start, end) in which the name is that local.
 * A let/const/var is scoped to its enclosing braces (or its `for` statement), a parameter to its function.
 */
export function localBindings(tokens, from, to) {
  const spans = new Map();
  const bind = (names, start, end) => { for (const name of names) { if (!spans.has(name)) spans.set(name, []); spans.get(name).push([start, end]); } };
  const blockOf = (k) => {
    const open = tokens[k].parent;
    if (open < 0) return null;
    if (tokens[open].text !== "(") return [open, tokens[open].pair + 1];
    const close = tokens[open].pair; // for (let i ...) body
    const next = tokens[close + 1];
    return [open, next?.text === "{" && next.pair > 0 ? next.pair + 1 : statementEnd(tokens, close + 1)];
  };
  const functionSpan = (open) => { // `(` of a parameter list followed by a braced body
    const body = tokens[open].pair + 1;
    return tokens[body]?.text === "{" && tokens[body].pair > 0 ? [open, tokens[body].pair + 1] : null;
  };
  for (let k = from; k < to; k++) {
    const t = tokens[k];
    if (DECLARATORS.has(t.text) && t.depth > 0) {
      const end = statementEnd(tokens, k), block = blockOf(k);
      if (block) for (const d of declarators(tokens, k, end)) bind(d.names, block[0], block[1]);
      continue;
    }
    if (t.text === "function") {
      let n = k + 1;
      if (tokens[n]?.text === "*") n++;
      const named = isName(tokens[n]?.text ?? "") && tokens[n].text !== "(";
      const open = named ? n + 1 : n;
      if (tokens[open]?.text !== "(" || tokens[open].pair < 0) continue;
      const span = functionSpan(open);
      if (!span) continue;
      bind(boundNames(tokens, open + 1, tokens[open].pair), span[0], span[1]);
      if (named && t.depth > 0) { const block = blockOf(k); if (block) bind([tokens[n].text], block[0], block[1]); }
      continue;
    }
    if (t.text === "catch" && tokens[k + 1]?.text === "(" && tokens[k + 1].pair > 0) {
      const span = functionSpan(k + 1);
      if (span) bind(boundNames(tokens, k + 2, tokens[k + 1].pair), span[0], span[1]);
      continue;
    }
    if (t.text === "=>") {
      const prev = tokens[k - 1], body = tokens[k + 1];
      const end = body?.text === "{" && body.pair > 0 ? body.pair + 1 : expressionEnd(tokens, k + 1);
      if (prev?.text === ")" && prev.pair >= 0) bind(boundNames(tokens, prev.pair + 1, k - 1), prev.pair, end);
      else if (prev && isName(prev.text)) bind([prev.text], k - 1, end);
      continue;
    }
    // method shorthand in an object or class body: name(params){
    if (isName(t.text) && t.depth > 0 && tokens[k + 1]?.text === "(" && tokens[k + 1].pair > 0 && tokens[t.parent]?.text === "{"
      && ["{", ",", "async", "get", "set", "}", ";"].includes(tokens[k - 1]?.text) && !["if", "for", "while", "switch", "catch", "function", "return"].includes(t.text)) {
      const span = functionSpan(k + 1);
      if (span) bind(boundNames(tokens, k + 2, tokens[k + 1].pair), span[0], span[1]);
    }
  }
  return spans;
}

/** Section markers of a classic script: `/* ---- Title ----`, `// ---- Title ----` and the `/* ====` banners. */
export function sections(text) {
  const lines = text.split("\n");
  const out = [{ title: "(top of file)", start: 1 }];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m = /^\/[*/] ?-{3,} ?(.+?) ?(?:-{3,}|\*\/|$)/.exec(line);
    if (!m && /^\/\* ?={6,}/.test(line)) m = [null, (lines[i + 1] ?? "").replace(/^[\s*]+|[\s*=/]+$/g, "") || "(banner)"];
    if (m) out.push({ title: m[1].replace(/\s*-+\s*\*?\/?$/, "").trim().slice(0, 72), start: i + 1 });
  }
  out.forEach((s, i) => { s.end = (out[i + 1]?.start ?? lines.length + 1) - 1; });
  return out.filter((s) => s.end >= s.start);
}

/** Declarations, references between them, and the shadowed names, for one classic script. */
export function analyze(source) {
  const { tokens, lines, text } = tokenize(source);
  const units = topLevelUnits(tokens);
  const decl = new Map(); // name -> { kind, line, unit }
  for (const unit of units) {
    unit.line = tokens[unit.from].line;
    unit.endLine = tokens[Math.min(unit.to, tokens.length) - 1].line;
    for (const name of unit.names) if (!decl.has(name)) decl.set(name, { kind: unit.kind, line: unit.line, unit });
  }
  const refs = []; // { name, line, unitLine, write, call }
  const shadowed = new Map();
  const seenSpan = new Set();
  for (const unit of units) {
    const key = `${unit.from}:${unit.to}`;
    if (seenSpan.has(key)) continue; // several declarators share one statement
    seenSpan.add(key);
    const siblings = units.filter((u) => u.from === unit.from && u.to === unit.to);
    const own = new Set(siblings.flatMap((u) => u.names));
    const locals = localBindings(tokens, unit.from, unit.to);
    const isLocal = (name, k) => locals.get(name)?.some(([a, b]) => k >= a && k < b) ?? false;
    const declSites = new Set();
    if (unit.kind === "function" && !unit.shared) declSites.add(unit.nameAt[0]);
    for (let k = unit.from; k < unit.to; k++) {
      const t = tokens[k];
      if (!decl.has(t.text) || declSites.has(k)) continue;
      const prev = tokens[k - 1]?.text, next = tokens[k + 1]?.text;
      if (prev === "." || prev === "?.") continue;
      if (next === ":" && (prev === "{" || prev === ",") && t.depth > 0) continue; // an object key
      if (unit.shared && t.depth === 0 && own.has(t.text) && (prev === "let" || prev === "const" || prev === "var" || prev === ",")) continue; // the declarator itself
      if (next === "(" && (prev === "{" || prev === ",") && tokens[tokens[k + 1].pair + 1]?.text === "{" && t.depth > 0) continue; // a method name
      if (isLocal(t.text, k)) { shadowed.set(t.text, (shadowed.get(t.text) ?? 0) + 1); continue; }
      refs.push({ name: t.text, line: t.line, unitLine: unit.line, write: ASSIGN.has(next) || prev === "++" || prev === "--", call: next === "(" });
    }
  }
  return { tokens, units, decl, refs, shadowed, lines, text };
}

/** Counts top-level let statements and state names using the same units as the coupling report. */
export function topLevelState(source) {
  const { tokens } = tokenize(source);
  const units = topLevelUnits(tokens);
  const lets = [...new Set(units.filter((unit) => tokens[unit.from].text === "let").map((unit) => unit.from))]
    .map((index) => ({ line: tokens[index].line }));
  const stateNames = new Set(units.filter((unit) => unit.kind === "state").flatMap((unit) => unit.names));
  return { lets, stateNames: stateNames.size };
}

/** Coupling of the line range [start, end] against the rest of the file. */
export function couple(model, start, end) {
  const inside = (line) => line >= start && line <= end;
  const declared = [...model.decl].filter(([, d]) => inside(d.line));
  const count = (kind) => declared.filter(([, d]) => d.kind === kind).length;
  const out = new Map(), into = new Map();
  for (const ref of model.refs) {
    const target = model.decl.get(ref.name);
    const fromInside = inside(ref.unitLine), toInside = inside(target.line);
    if (fromInside && !toInside) {
      const e = out.get(ref.name) ?? { kind: target.kind, line: target.line, uses: 0, writes: 0 };
      e.uses++; if (ref.write) e.writes++;
      out.set(ref.name, e);
    } else if (!fromInside && toInside) {
      const e = into.get(ref.name) ?? { kind: target.kind, line: target.line, uses: 0, writes: 0 };
      e.uses++; if (ref.write) e.writes++;
      into.set(ref.name, e);
    }
  }
  const effects = model.units.filter((u) => u.kind === "effect" && inside(u.line)).length;
  const privateState = declared.filter(([name, d]) => d.kind === "state" && !into.has(name)).map(([name]) => name);
  const pick = (map, kind) => [...map].filter(([, e]) => e.kind === kind).sort((a, b) => b[1].uses - a[1].uses);
  return {
    start, end, lines: end - start + 1,
    functions: count("function"), state: count("state"), constants: count("constant"), effects,
    privateState,
    out: { functions: pick(out, "function"), state: pick(out, "state"), constants: pick(out, "constant") },
    in: { functions: pick(into, "function"), state: pick(into, "state"), constants: pick(into, "constant") },
  };
}

const summaryRow = (title, c) => {
  const stateWritten = c.out.state.filter(([, e]) => e.writes).length;
  return `| ${title} | ${c.start}–${c.end} | ${c.lines} | ${c.functions} | ${c.state} (${c.privateState.length}) | ${c.effects} | ${c.out.functions.length} | ${c.out.state.length} (${stateWritten}) | ${c.in.functions.length} | ${c.in.state.length} |`;
};
const SUMMARY_HEAD = "| Section | Lines | Size | Functions | State (private) | Load-time statements | Calls out | State out (written) | Called from outside | State read from outside |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |";

function detail(title, c) {
  const list = (entries) => entries.length ? entries.map(([name, e]) => `\`${name}\`×${e.uses}${e.writes ? ` (${e.writes} writes)` : ""}`).join(", ") : "none";
  return [
    `## ${title} (lines ${c.start}–${c.end})`, "",
    `${c.lines} lines; ${c.functions} functions, ${c.state} state names (${c.privateState.length} private), ${c.constants} constants, ${c.effects} load-time statements.`, "",
    `**Host would provide: functions (${c.out.functions.length}).** ${list(c.out.functions)}`, "",
    `**Host would provide: state (${c.out.state.length}).** ${list(c.out.state)}`, "",
    `**Host would provide: constants (${c.out.constants.length}).** ${list(c.out.constants)}`, "",
    `**Module would export: functions (${c.in.functions.length}).** ${list(c.in.functions)}`, "",
    `**State the rest of the file reaches into (${c.in.state.length}).** ${list(c.in.state)}`, "",
    `**Constants the rest of the file uses (${c.in.constants.length}).** ${list(c.in.constants)}`, "",
    `**State that moves with it (${c.privateState.length}).** ${c.privateState.map((n) => `\`${n}\``).join(", ") || "none"}`, "",
  ].join("\n");
}

function main(argv) {
  if (askedForHelp(import.meta.url, argv)) return 0;
  const ranges = [];
  let file = "app.js", json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") json = true;
    else if (argv[i] === "--file") file = argv[++i];
    else if (argv[i] === "--range") {
      const m = /^(?:(.+)=)?(\d+)-(\d+)$/.exec(argv[++i] ?? "");
      if (!m) { console.error("--range takes line numbers, [name=]first-last, for example --range 6000-6400"); return 2; }
      ranges.push({ title: m[1] ?? `${m[2]}-${m[3]}`, start: +m[2], end: +m[3] });
    } else { console.error(`unknown argument ${argv[i]}; see --help`); return 2; }
  }
  const model = analyze(readFileSync(resolve(ROOT, file), "utf8"));
  const state = topLevelState(model.text);
  const targets = ranges.length ? ranges : sections(model.text);
  const results = targets.map((r) => ({ title: r.title, ...couple(model, r.start, r.end) }));
  if (json) { console.log(JSON.stringify({ file, lines: model.lines, declared: model.decl.size, topLevelLetDeclarations: state.lets.length, topLevelStateNames: state.stateNames, shadowed: Object.fromEntries(model.shadowed), results }, null, 1)); return 0; }
  const kinds = [...model.decl.values()].reduce((acc, d) => (acc[d.kind] = (acc[d.kind] ?? 0) + 1, acc), {});
  console.log(`# Coupling report: ${file}\n`);
  console.log(`${model.lines} lines; ${kinds.function ?? 0} top-level functions, ${state.stateNames} state names, ${state.lets.length} top-level let declarations, ${kinds.constant ?? 0} constants. ${model.shadowed.size} top-level names are also bound locally somewhere (${[...model.shadowed.values()].reduce((a, b) => a + b, 0)} occurrences treated as local).\n`);
  if (ranges.length) for (const r of results) console.log(detail(r.title, r));
  else { console.log(SUMMARY_HEAD); for (const r of results) console.log(summaryRow(r.title, r)); }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
