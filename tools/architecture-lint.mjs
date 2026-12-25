/**
 * Defensive-code and complexity lint rules for handwritten root scripts.
 * Zero external dependencies: operates purely on `tools/check-architecture.mjs`'s lexical scan.
 */

const GENERATED_DATA_MODULES = new Set(["i18n.js", "exercises.js"]);
const BLOCK_KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "with"]);
const CONTROL_KEYWORDS = new Set(["if", "for", "while", "do", "switch", "try", "catch"]);
const MAX_FUNCTION_LINES = 80;
const MAX_NESTING_DEPTH = 5;
const MAX_PARAMS = 6;

/** Browser, Worker, and UMD globals whose `typeof` checks are genuine environment feature guards. */
const ENV_TYPEOF_ROOTS = new Set([
  "window", "globalThis", "self", "global", "module", "exports", "require", "process", "Buffer",
  "document", "navigator", "location", "history", "localStorage", "sessionStorage", "indexedDB",
  "crypto", "structuredClone", "TextEncoder", "TextDecoder", "AbortController", "BroadcastChannel",
  "Worker", "SharedWorker", "ServiceWorker", "caches", "performance", "CSS", "Intl",
  "ResizeObserver", "IntersectionObserver", "MutationObserver", "Notification", "URL", "fetch",
  "CompressionStream", "DecompressionStream", "ReadableStream", "Blob", "File", "FormData",
  "matchMedia", "requestAnimationFrame", "cancelAnimationFrame", "queueMicrotask",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "atob", "btoa", "console",
  "HTMLElement", "Element", "Node", "Event", "CustomEvent", "Error", "DOMException",
  "Symbol", "BigInt", "Proxy", "Reflect", "Promise", "Map", "Set", "WeakMap", "WeakSet",
  "Response", "Request", "Headers", "URLSearchParams", "ClipboardItem", "FontFace",
]);

const lineCache = new Map();
function lineOf(text, index) {
  let starts = lineCache.get(text);
  if (!starts) {
    starts = [0];
    for (let k = 0; k < text.length; k++) if (text.charCodeAt(k) === 10) starts.push(k + 1);
    lineCache.set(text, starts);
  }
  let low = 0, high = starts.length - 1;
  while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid] <= index) low = mid; else high = mid - 1; }
  return low + 1;
}

const violation = (rule, file, line, match, message) => ({ rule, file, line, match, message });
const targetScripts = (model) => model.rootScripts.filter((file) => !GENERATED_DATA_MODULES.has(file));

// ---------------------------------------------------------------------------------------------------- function index

function pairBrackets(code) {
  const parens = new Map(), openToCloseParen = new Map();
  const braces = new Map(), closeToOpenBrace = new Map();
  const stack = [];
  for (let k = 0; k < code.length; k++) {
    const c = code[k];
    if (c === "(" || c === "{" || c === "[") stack.push([c, k]);
    else if (c === ")" || c === "}" || c === "]") {
      const open = stack.pop();
      if (!open) continue;
      if (c === ")") { parens.set(k, open[1]); openToCloseParen.set(open[1], k); }
      else if (c === "}") { braces.set(open[1], k); closeToOpenBrace.set(k, open[1]); }
    }
  }
  return { parens, openToCloseParen, braces, closeToOpenBrace };
}

function prevNonSpace(code, k) {
  let j = k - 1;
  while (j >= 0 && /\s/.test(code[j])) j--;
  return j;
}

function wordBefore(code, k) {
  let j = prevNonSpace(code, k);
  const end = j + 1;
  while (j >= 0 && /[\w$]/.test(code[j])) j--;
  return [code.slice(j + 1, end), j + 1];
}

function hasVarBindingBefore(code, pos) {
  const eq = prevNonSpace(code, pos);
  if (eq < 0 || code[eq] !== "=" || code[eq - 1] === "=" || code[eq - 1] === "!" || code[eq - 1] === "<" || code[eq - 1] === ">") return false;
  const [name, nameAt] = wordBefore(code, eq);
  if (!name) return false;
  const [kw] = wordBefore(code, nameAt);
  return kw === "const" || kw === "let" || kw === "var";
}

const functionCache = new Map();
/** The functions of code-only text. Four rules read every root script, so each script is analysed once. */
function analyzeFunctions(code) {
  let analysis = functionCache.get(code);
  if (!analysis) { analysis = findFunctions(code); functionCache.set(code, analysis); }
  return analysis;
}

function findFunctions(code) {
  const { parens, braces } = pairBrackets(code);
  const literalStart = (paramsOpen) => {
    const [word, at] = wordBefore(code, paramsOpen);
    if (!word) return { literal: paramsOpen, isNamed: false };
    if (word === "function") {
      const [before, beforeAt] = wordBefore(code, at);
      const start = before === "async" ? beforeAt : at;
      return { literal: start, isNamed: hasVarBindingBefore(code, start) };
    }
    const [before, beforeAt] = wordBefore(code, at);
    if (before === "function") {
      const [maybeAsync, asyncAt] = wordBefore(code, beforeAt);
      return { literal: maybeAsync === "async" ? asyncAt : beforeAt, isNamed: true };
    }
    if (before === "get" || before === "set" || before === "async") return { literal: beforeAt, isNamed: false };
    return { literal: at, isNamed: false };
  };

  const functions = [];
  for (let k = 0; k < code.length; k++) {
    if (code[k] === "=" && code[k + 1] === ">") {
      let j = k + 2;
      while (/\s/.test(code[j] ?? "")) j++;
      const p = prevNonSpace(code, k);
      const isParenParams = code[p] === ")" && parens.has(p);
      let literal = isParenParams ? parens.get(p) : wordBefore(code, k)[1];
      const [maybeAsync, asyncAt] = wordBefore(code, literal);
      if (maybeAsync === "async") literal = asyncAt;
      const isNamed = hasVarBindingBefore(code, literal);
      const paramsText = isParenParams ? code.slice(parens.get(p) + 1, p) : wordBefore(code, k)[0];
      if (code[j] === "{") {
        if (braces.has(j)) {
          functions.push({ literal, bodyStart: j, bodyEnd: braces.get(j) + 1, paramsText, isConciseArrow: false, isNamed });
        }
        continue;
      }
      let d = 0, e = j;
      for (; e < code.length; e++) {
        const c = code[e];
        if ("([{".includes(c)) d++;
        else if (")]}".includes(c)) { if (d === 0) break; d--; }
        else if ((c === "," || c === ";") && d === 0) break;
      }
      functions.push({ literal, bodyStart: j, bodyEnd: e, paramsText, isConciseArrow: true, isNamed });
      continue;
    }
    if (code[k] !== "{" || !braces.has(k)) continue;
    const p = prevNonSpace(code, k);
    if (code[p] !== ")" || !parens.has(p)) continue;
    const open = parens.get(p);
    const [word] = wordBefore(code, open);
    if (BLOCK_KEYWORDS.has(word)) continue;
    // Skip `function* gen(...)` asterisk right before name
    const { literal, isNamed } = literalStart(open);
    functions.push({ literal, bodyStart: k, bodyEnd: braces.get(k) + 1, paramsText: code.slice(open + 1, p), isConciseArrow: false, isNamed });
  }

  for (const fn of functions) {
    const enclosed = functions.some((outer) => outer !== fn && outer.bodyStart <= fn.literal && fn.literal < outer.bodyEnd);
    const before = prevNonSpace(code, fn.literal);
    fn.isModuleWrapper = !enclosed && before >= 0 && (code[before] === "(" || code[before] === ",");
  }
  return { functions, parens, braces };
}

function splitTopLevel(text) {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      parts.push(trimmed.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = trimmed.slice(start).trim();
  if (last) parts.push(last);
  return parts;
}

// ------------------------------------------------------------------------------------------------------------- rules

export function noTsDirectives(model) {
  const id = "no-ts-directives", out = [];
  for (const file of targetScripts(model)) {
    const text = model.text(file) ?? "";
    for (const comment of model.scan(file).comments) {
      for (const match of comment.value.matchAll(/@ts-(?:ignore|expect-error|nocheck)\b/g)) {
        out.push(violation(id, file, lineOf(text, comment.index + match.index), match[0],
          `${file} suppresses TypeScript with ${match[0]}; fix the type or narrow explicitly instead of disabling the checker`));
      }
    }
  }
  return out;
}

export function noUselessCatch(model) {
  const id = "no-useless-catch", out = [];
  for (const file of targetScripts(model)) {
    const { code } = model.scan(file);
    for (const match of code.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)\s*\{\s*throw\s+\1\s*;?\s*\}/g)) {
      out.push(violation(id, file, lineOf(code, match.index), "useless catch",
        `${file} catches and immediately rethrows ${match[1]}; remove the redundant try/catch`));
    }
  }
  return out;
}

export function noEmptyCatch(model) {
  const id = "no-empty-catch", out = [];
  for (const file of targetScripts(model)) {
    const { code } = model.scan(file);
    for (const match of code.matchAll(/\bcatch\s*(?:\(\s*[^()]*\s*\))?\s*\{\s*\}/g)) {
      out.push(violation(id, file, lineOf(code, match.index), "empty catch",
        `${file} swallows an error in an empty catch block; handle it explicitly, return a tagged failure, or let it propagate`));
    }
  }
  return out;
}

export function noSilentCatch(model) {
  const id = "no-silent-catch", out = [];
  for (const file of targetScripts(model)) {
    const { code } = model.scan(file);
    for (const match of code.matchAll(/\bcatch\s*(?:\(\s*[^()]*\s*\))?\s*\{\s*return\s+(?:null|undefined|false|true|0|""|''|\[\s*\]|\{\s*\})\s*;?\s*\}/g)) {
      out.push(violation(id, file, lineOf(code, match.index), "silent catch",
        `${file} silently turns an exception into a bare literal in catch; return a tagged result or handle the failure explicitly`));
    }
  }
  return out;
}

export function noConditionalEmptyObjectSpread(model) {
  const id = "no-conditional-empty-object-spread", out = [];
  for (const file of targetScripts(model)) {
    const { code } = model.scan(file);
    const { openToCloseParen } = pairBrackets(code);
    for (const match of code.matchAll(/\.\.\.\s*\(/g)) {
      const open = match.index + match[0].length - 1;
      const close = openToCloseParen.get(open);
      if (close == null) continue;
      const inner = code.slice(open + 1, close);
      let depth = 0, qAt = -1, cAt = -1;
      for (let i = 0; i < inner.length; i++) {
        const ch = inner[i];
        if (ch === "(" || ch === "[" || ch === "{") depth++;
        else if (ch === ")" || ch === "]" || ch === "}") depth--;
        else if (depth === 0) {
          if (ch === "?" && inner[i + 1] !== "." && inner[i + 1] !== "?" && inner[i - 1] !== "?" && qAt < 0) qAt = i;
          else if (ch === ":" && qAt >= 0 && cAt < 0) { cAt = i; break; }
        }
      }
      if (qAt < 0 || cAt < 0) continue;
      const consequent = inner.slice(qAt + 1, cAt).trim();
      const alternate = inner.slice(cAt + 1).trim();
      if (/^\{\s*\}$/.test(consequent) || /^\{\s*\}$/.test(alternate)) {
        out.push(violation(id, file, lineOf(code, match.index), "conditional empty spread",
          `${file} uses a conditional spread with an empty object literal; assign the field explicitly or build the object without spreading {}`));
      }
    }
  }
  return out;
}

export function noRuntimeTypeof(model) {
  const id = "no-runtime-typeof", out = [];
  for (const file of targetScripts(model)) {
    const text = model.text(file) ?? "";
    const { code, strings } = model.scan(file);
    const stringByIndex = new Map(strings.filter((s) => s.kind === "string").map((s) => [s.index, s.value]));
    const check = (index, expr, strIndex) => {
      const target = stringByIndex.get(strIndex);
      if (target !== "function" && target !== "undefined") return;
      const root = /^[\s(]*([A-Za-z_$][\w$]*)/.exec(expr)?.[1];
      if (root && ENV_TYPEOF_ROOTS.has(root)) return;
      out.push(violation(id, file, lineOf(code, index), `typeof ${target}`,
        `${file} guards ${expr.trim()} with runtime typeof === "${target}"; rely on strict JSDoc types and a single boundary validator instead`));
    };
    for (const match of code.matchAll(/\btypeof\s+([A-Za-z_$.(?][\w$.?[\]]*)\s*(?:===|!==|==|!=)\s*(?=["'])/g)) {
      check(match.index, match[1], match.index + match[0].length);
    }
    for (const match of code.matchAll(/(["'])\s*\1\s*(?:===|!==|==|!=)\s*typeof\s+([A-Za-z_$.(?][\w$.?[\]]*)/g)) {
      check(match.index, match[2], match.index);
    }
  }
  return out;
}

export function maxFunctionLines(model) {
  const id = "max-function-lines", out = [];
  for (const file of targetScripts(model)) {
    const { code } = model.scan(file);
    const { functions } = analyzeFunctions(code);
    for (const fn of functions) {
      if (fn.isModuleWrapper) continue;
      const lines = lineOf(code, Math.max(fn.literal, fn.bodyEnd - 1)) - lineOf(code, fn.literal) + 1;
      if (lines > MAX_FUNCTION_LINES) {
        out.push(violation(id, file, lineOf(code, fn.literal), `function > ${MAX_FUNCTION_LINES} lines`,
          `${file} defines a ${lines}-line function (limit ${MAX_FUNCTION_LINES}); split distinct phases into cohesive helpers`));
      }
    }
  }
  return out;
}

export function maxParams(model) {
  const id = "max-params", out = [];
  for (const file of targetScripts(model)) {
    const { code } = model.scan(file);
    const { functions } = analyzeFunctions(code);
    for (const fn of functions) {
      if (fn.isModuleWrapper) continue;
      const count = splitTopLevel(fn.paramsText).length;
      if (count > MAX_PARAMS) {
        out.push(violation(id, file, lineOf(code, fn.literal), `params > ${MAX_PARAMS}`,
          `${file} defines a function with ${count} parameters (limit ${MAX_PARAMS}); pass a typed options object instead`));
      }
    }
  }
  return out;
}

function isControlOpenBrace(code, pos, parens) {
  const p = prevNonSpace(code, pos);
  if (code[p] === ")" && parens.has(p)) {
    const [kw, kwAt] = wordBefore(code, parens.get(p));
    if (!CONTROL_KEYWORDS.has(kw)) return false;
    const [prevKw] = wordBefore(code, kwAt);
    return !(kw === "if" && prevKw === "else");
  }
  const [kw] = wordBefore(code, pos);
  return kw === "try" || kw === "do" || kw === "else" || kw === "catch" || kw === "finally";
}

function functionNestingDepth(code, fn, innerFns, parens) {
  let innerIdx = 0, controlDepth = 0, maxDepth = 0;
  const stack = [];
  for (let i = fn.bodyStart + 1; i < fn.bodyEnd - 1; i++) {
    while (innerIdx < innerFns.length && innerFns[innerIdx].bodyEnd <= i) innerIdx++;
    if (innerIdx < innerFns.length && i >= innerFns[innerIdx].literal && i < innerFns[innerIdx].bodyEnd) {
      i = innerFns[innerIdx].bodyEnd - 1;
      continue;
    }
    if (code[i] === "{") {
      const isControl = isControlOpenBrace(code, i, parens);
      stack.push(isControl);
      if (isControl && ++controlDepth > maxDepth) maxDepth = controlDepth;
    } else if (code[i] === "}" && stack.length && stack.pop()) {
      controlDepth--;
    }
  }
  return maxDepth;
}

export function maxNestingDepth(model) {
  const id = "max-nesting-depth", out = [];
  for (const file of targetScripts(model)) {
    const { code } = model.scan(file);
    const { functions, parens } = analyzeFunctions(code);
    for (const fn of functions) {
      if (fn.isModuleWrapper || fn.isConciseArrow) continue;
      const innerFns = functions
        .filter((other) => other !== fn && other.literal >= fn.bodyStart && other.bodyEnd <= fn.bodyEnd)
        .sort((a, b) => a.literal - b.literal);
      const maxDepth = functionNestingDepth(code, fn, innerFns, parens);
      if (maxDepth > MAX_NESTING_DEPTH) {
        out.push(violation(id, file, lineOf(code, fn.literal), `nesting > ${MAX_NESTING_DEPTH}`,
          `${file} reaches control-flow nesting depth ${maxDepth} (limit ${MAX_NESTING_DEPTH}); use early returns or extract a helper`));
      }
    }
  }
  return out;
}

export function noThinWrapper(model) {
  const id = "no-thin-wrapper", out = [];
  for (const file of targetScripts(model)) {
    const { code } = model.scan(file);
    const { functions } = analyzeFunctions(code);
    for (const fn of functions) {
      if (fn.isModuleWrapper || !fn.isNamed) continue;
      const params = splitTopLevel(fn.paramsText);
      if (params.some((param) => !/^(?:\.\.\.)?[A-Za-z_$][\w$]*$/.test(param))) continue;
      let expr = fn.isConciseArrow
        ? code.slice(fn.bodyStart, fn.bodyEnd).trim()
        : code.slice(fn.bodyStart + 1, fn.bodyEnd - 1).trim();
      expr = expr.replace(/^return\s+/, "").replace(/;\s*$/, "").trim();
      if (!expr || expr.includes(";")) continue;
      const call = /^([A-Za-z_$][\w$]*(?:\s*(?:\?\.)?\.\s*[A-Za-z_$][\w$]*)*)\s*\(([\s\S]*)\)$/.exec(expr);
      if (!call) continue;
      const openIdx = expr.indexOf("(");
      if (pairBrackets(expr).openToCloseParen.get(openIdx) !== expr.length - 1) continue;
      const args = splitTopLevel(call[2]);
      if (args.length !== params.length) continue;
      if (args.every((arg, index) => arg === params[index])) {
        out.push(violation(id, file, lineOf(code, fn.literal), "thin wrapper",
          `${file} defines a pass-through forwarding wrapper around ${call[1]}; call ${call[1]} directly`));
      }
    }
  }
  return out;
}
