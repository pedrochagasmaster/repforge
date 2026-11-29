import { parseIndexHtml } from "./release-inventory.mjs";

const STYLESHEETS = ["styles.css", "motion-polish.css"];
const CSS_PREFIX_PATH = "tools/css-dynamic-prefixes.json";
const INVENTORIES = ["tools/ui-role-inventory.json", "docs/ui-screens/manifest.json"];

const COMMENT = String.raw`/\*[\s\S]*?\*/`;
const STRING = String.raw`"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'`;
const ESCAPE = String.raw`\\(?:[a-fA-F0-9]{1,6}[ \t\n\r\f]?|[^\n\r\f])`;
const OPAQUE = `${COMMENT}|${STRING}|${ESCAPE}`;
const OPAQUE_TOKEN = new RegExp(OPAQUE, "g");
const STRUCTURE = new RegExp(`${OPAQUE}|[()[\\]{};,]`, "g");
const LEADING_TRIVIA = new RegExp(`^(?:\\s+|${COMMENT})*`);
const WHITESPACE = new RegExp(`${OPAQUE}|\\s*,\\s*|\\s+`, "g");
const NAME = String.raw`[-\w\u0080-\uFFFF]`;
const SELECTOR_TOKEN = new RegExp(`([.#])((?:${NAME}|${ESCAPE})+)|${OPAQUE}|[\\[\\]]`, "g");
const BARE_TOKEN = new RegExp(`${NAME}+`, "g");

// Split only at the requested outer delimiters. A block ends a stylesheet statement,
// while a declaration or selector alternative can contain nested component values.
function* cssParts(source, separator) {
  let start = 0, block = -1, round = 0, square = 0, braces = 0;
  for (const { 0: token, index } of source.matchAll(STRUCTURE)) {
    if (token === "(") round++;
    else if (token === ")") round--;
    else if (token === "[") square++;
    else if (token === "]") square--;
    if (round || square) continue;

    if (token === "{") {
      if (braces === 0) block = index;
      braces++;
    } else if (token === "}") {
      braces--;
      if (braces === 0 && separator === ";}") {
        yield { start, end: index + 1, block };
        start = index + 1;
        block = -1;
      }
    } else if (braces === 0 && separator.includes(token)) {
      yield { start, end: index, block: -1 };
      start = index + 1;
    }
  }
  if (start < source.length) yield { start, end: source.length, block: -1 };
}

const normal = (text) => text.replace(WHITESPACE, (part) =>
  /^\s*,\s*$/.test(part) ? "," : /^\s+$/.test(part) ? " " : part).trim();

function* styleRules(source, offset = 0, context = []) {
  for (const { start, end, block } of cssParts(source, ";}")) {
    if (block < 0) continue;
    const prelude = source.slice(start, block);
    const trivia = LEADING_TRIVIA.exec(prelude)[0].length;
    const head = prelude.slice(trivia).trimEnd();
    const body = source.slice(block + 1, end - 1);
    const at = offset + start + trivia;
    if (/^@(media|supports|container|starting-style|layer|scope|document)\b/.test(head)) {
      const header = normal(head);
      const key = header === "@layer" ? `@layer (anonymous block at ${at})` : header;
      yield* styleRules(body, offset + block + 1, [...context, key]);
    } else if (!head.startsWith("@")) {
      const selectors = [...cssParts(head, ",")].map(({ start, end }) => head.slice(start, end));
      yield { selectors, context, body, at };
    }
  }
}

function* selectorNames(selector) {
  let attribute = false;
  for (const [token, kind, name] of selector.matchAll(SELECTOR_TOKEN)) {
    if (token === "[") attribute = true;
    else if (token === "]") attribute = false;
    else if (kind && !attribute) {
      const value = name.replace(new RegExp(ESCAPE, "g"), (escape) => {
        const hex = escape.slice(1).match(/^[a-f\d]{1,6}/i);
        if (!hex) return escape.slice(1);
        const code = Number.parseInt(hex[0], 16);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\ufffd";
      });
      yield { kind, value };
    }
  }
}

function consumerPaths(model) {
  const excludedScripts = new Set(["i18n.js", "exercises.js", "sw.js"]);
  const paths = new Set(["index.html", ...model.rootScripts.filter((file) => !excludedScripts.has(file))]);
  for (const file of model.tracked) {
    if (/^tools\/[^/]+\.mjs$/.test(file) ||
      /^(studio|programlab|test|tools\/ui-screens)\/.+\.(html|js|mjs|cjs|json|md|css)$/.test(file)) paths.add(file);
    if (!/^docs\/design\/.+\.html$/.test(file)) continue;
    const { stylesheets, scripts } = parseIndexHtml(model.text(file) ?? "");
    const resolve = (url) => new URL(url, `https://taurifer.invalid/${file}`).pathname.slice(1);
    if (!stylesheets.some(({ href, external }) => !external && STYLESHEETS.includes(resolve(href)))) continue;
    paths.add(file);
    for (const { src, external } of scripts) {
      const script = resolve(src);
      if (!external && !script.startsWith("vendor/") && !excludedScripts.has(script)) paths.add(script);
    }
  }
  return paths;
}

const lineOf = (source, at) => source.slice(0, at).split("\n").length;
const reports = (rule, file, source, at, match, message) => ({ rule, file, line: lineOf(source, at), match, message });

export function deadCss(model) {
  const files = STYLESHEETS.map((file) => {
    const source = model.text(file) ?? "";
    const names = new Map();
    for (const { selectors, at } of styleRules(source)) for (const selector of selectors) {
      for (const { kind, value } of selectorNames(selector)) {
        if (!names.has(kind + value)) names.set(kind + value, { kind, value, at });
      }
    }
    return { file, source, names };
  });

  const wanted = new Set(files.flatMap(({ names }) => [...names.values()].map(({ value }) => value)));
  for (const file of consumerPaths(model)) {
    for (const token of (model.text(file) ?? "").matchAll(BARE_TOKEN)) wanted.delete(token[0]);
  }
  const inventoryNames = new Set(INVENTORIES.flatMap((file) => (model.text(file) ?? "").match(BARE_TOKEN) ?? []));
  const prefixes = JSON.parse(model.text(CSS_PREFIX_PATH) ?? "[]").filter(({ file, matcher }) => model.text(file)?.includes(matcher));
  return files.flatMap(({ file, source, names }) => {
    const findings = [];
    for (const [match, { kind, value, at }] of names) {
      if (!wanted.has(value) || prefixes.some(({ prefix, suffixes, kind: prefixKind }) => kind === (prefixKind === "id" ? "#" : ".") && value.startsWith(prefix)
        && (!suffixes || suffixes.includes(value.slice(prefix.length))))) continue;
      const detail = inventoryNames.has(value) ? "is referenced only by the UI inventory or screen manifest" : "has no selector consumer";
      findings.push(reports("dead-css", file, source, at, match, `${match} ${detail}. Check its dynamic producer or remove the unused selector.`));
    }
    return findings;
  });
}

function declarations(body) {
  const result = [];
  for (const { start, end } of cssParts(body, ";")) {
    const clause = body.slice(start, end).replace(OPAQUE_TOKEN, (token) => token.startsWith("/*") ? " " : token).trim();
    const match = /^([-\w]+)\s*:\s*([\s\S]+)$/.exec(clause);
    if (match) result.push({ property: match[1], important: /!\s*important\s*$/i.test(match[2]) });
  }
  return result;
}

export function shadowedCss(model) {
  return STYLESHEETS.flatMap((file) => {
    const source = model.text(file) ?? "";
    const later = new Map();
    const findings = [];
    for (const { selectors, context, body, at } of [...styleRules(source)].reverse()) {
      const alternatives = selectors.map(normal);
      const keys = alternatives.map((selector) => JSON.stringify([...context, selector]));
      const covered = keys.map((key) => later.get(key) ?? new Set());
      const theme = alternatives.some((selector) => /:root\b|\.theme-[\w-]+|\[data-theme\b/.test(selector));
      const properties = declarations(body).filter(({ property }) => !(theme && property.startsWith("--")));
      const counts = new Map();
      for (const { property } of properties) counts.set(property, (counts.get(property) ?? 0) + 1);
      for (const { property, important } of properties) {
        const key = important ? `${property} !important` : property;
        if (counts.get(property) > 1 || !covered.every((set) => set.has(key))) continue;
        const scope = [...context, alternatives.join(", ")].join(" > ");
        findings.push(reports("shadowed-css", file, source, at, `${scope} :: ${key}`,
          `${key} in ${scope} is redeclared later for every selector in the same at-rule context.`));
      }
      for (const { property, important } of properties) {
        for (const set of covered) set.add(important ? `${property} !important` : property);
      }
      keys.forEach((key, i) => later.set(key, covered[i]));
    }
    return findings;
  });
}
