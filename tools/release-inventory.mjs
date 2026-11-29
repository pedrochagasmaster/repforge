/**
 * The release inventory reader: the one place that knows how `sw.js` declares its cache and its precache list and
 * how `index.html` loads its scripts and stylesheets. Tools and tests ask a question of the result; none of them
 * re-implements the parsing.
 *
 *   readReleaseInventory(root)      the working tree at `root`
 *   parseServiceWorker(text)        a service worker's source (a git revision, a fixture, a synthetic string)
 *   parseCacheDeclaration(text)     only the cache name and revision; never fails, for old or partial workers
 *   parseIndexHtml(text)            a document's scripts and stylesheets, in document order
 *   maskCacheRevision(text)         the CACHE revision replaced by a placeholder, to compare two workers
 *   maskRevisionTokens(line)        every revision token in a line replaced by a placeholder, to compare a diff
 *
 * Nothing here executes `sw.js`. Its `ASSETS` list is a literal of strings and `{ key: literal }` objects, so it is
 * read with a small scanner that accepts exactly that and refuses anything else with a message, instead of
 * evaluating the file: a worker is code, and a reader of a pull request's worker must not run it. An entry the
 * worker could not have declared as a literal is a defect in the inventory, and surfaces as one.
 *
 * Assets and tags are resolved against a dummy origin, so `path` is the pathname with its leading slash
 * ("/app.js", "/" for the shell), `search` is the query as written ("?v=810" or ""), and `revision` is the numeric
 * `?v=` revision or null.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ORIGIN = "https://taurifer.invalid/";
const CACHE_NAME = /\bconst CACHE\s*=\s*(["'])([^"']+)\1/;
const CACHE_REVISION = /\bconst CACHE = "repforge-v([1-9]\d*)";/;
const identifier = /[A-Za-z_$][\w$]*/y;
const REVISION_PLACEHOLDER = "REVISION";

function locate(url) {
  const resolved = new URL(url, ORIGIN);
  const revision = /^\?v=(\d+)$/.exec(resolved.search)?.[1];
  return { path: resolved.pathname, search: resolved.search, revision: revision === undefined ? null : Number(revision) };
}

/** The cache name and its numeric revision (null unless the declaration is the canonical `repforge-vN`). */
export function parseCacheDeclaration(text) {
  const source = String(text ?? "");
  const revision = CACHE_REVISION.exec(source)?.[1];
  return { cacheName: CACHE_NAME.exec(source)?.[2] ?? null, cacheRevision: revision === undefined ? null : Number(revision) };
}

/** The scanner for the `ASSETS` literal: strings, `{ key: string | true | false }` objects, comments, commas. */
function scanAssets(source) {
  const declaration = /\bconst ASSETS\s*=\s*\[/.exec(source);
  if (!declaration) throw new Error("sw.js declares no ASSETS release inventory");
  let at = declaration.index + declaration[0].length;
  const fail = (why) => { throw new Error(`sw.js ASSETS is not a literal release inventory: ${why} (offset ${at})`); };
  const skip = () => {
    for (;;) {
      while (/\s/.test(source[at] ?? "")) at++;
      if (source.startsWith("//", at)) { const end = source.indexOf("\n", at); at = end < 0 ? source.length : end; }
      else if (source.startsWith("/*", at)) { const end = source.indexOf("*/", at + 2); if (end < 0) fail("unterminated comment"); at = end + 2; }
      else return;
    }
  };
  const string = () => {
    const quote = source[at++];
    let value = "";
    for (;;) {
      const char = source[at++];
      if (char === undefined || char === "\n") fail("unterminated string");
      if (char === quote) return value;
      if (char === "\\") { const next = source[at++]; if (next === undefined) fail("unterminated string"); value += next; }
      else value += char;
    }
  };
  const isQuote = (char) => char === '"' || char === "'";
  const entry = () => {
    if (isQuote(source[at])) return { url: string() };
    if (source[at] !== "{") fail("an entry is neither a string nor an object literal");
    at++;
    const fields = {};
    for (;;) {
      skip();
      if (source[at] === "}") { at++; return fields; }
      let key;
      if (isQuote(source[at])) key = string();
      else {
        identifier.lastIndex = at;
        key = identifier.exec(source)?.[0];
        if (!key) fail("an object field has no name");
        at += key.length;
      }
      skip();
      if (source[at++] !== ":") fail(`field ${key} has no value`);
      skip();
      if (isQuote(source[at])) fields[key] = string();
      else if (source.startsWith("true", at) && !/[\w$]/.test(source[at + 4] ?? "")) { fields[key] = true; at += 4; }
      else if (source.startsWith("false", at) && !/[\w$]/.test(source[at + 5] ?? "")) { fields[key] = false; at += 5; }
      else fail(`field ${key} is not a string or boolean literal`);
      skip();
      if (source[at] === ",") at++;
      else if (source[at] !== "}") fail("an object field is not followed by , or }");
    }
  };
  const entries = [];
  for (;;) {
    skip();
    if (source[at] === "]") return entries;
    if (at >= source.length) fail("the list is not closed");
    entries.push(entry());
    skip();
    if (source[at] === ",") at++;
    else if (source[at] !== "]") fail("an entry is not followed by , or ]");
  }
}

/** A service worker's cache name, cache revision and precache inventory. Throws when ASSETS is not a literal list. */
export function parseServiceWorker(text) {
  const source = String(text ?? "");
  const assets = scanAssets(source).map((fields) => {
    if (typeof fields.url !== "string") throw new Error("sw.js ASSETS is not a literal release inventory: an object entry has no url");
    return {
      url: fields.url, ...locate(fields.url), required: fields.required !== false,
      owner: typeof fields.owner === "string" ? fields.owner : null, immutable: fields.immutable === true,
    };
  });
  return { ...parseCacheDeclaration(source), assets };
}

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
const attribute = (attributes, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1] ?? null;

/** A document's local and remote scripts and stylesheets, each list in document order. */
export function parseIndexHtml(text) {
  const source = String(text ?? "");
  const scripts = [];
  for (const [, attributes] of source.matchAll(/<script\b([^>]*)>/g)) {
    const src = attribute(attributes, "src");
    if (src === null) continue;
    scripts.push({ src, ...locate(src), external: EXTERNAL.test(src), optionalRuntime: attribute(attributes, "data-optional-runtime") });
  }
  const stylesheets = [];
  for (const [, attributes] of source.matchAll(/<link\b([^>]*)>/g)) {
    const href = attribute(attributes, "href");
    if (attribute(attributes, "rel") !== "stylesheet" || href === null) continue;
    stylesheets.push({ href, ...locate(href), external: EXTERNAL.test(href) });
  }
  return { scripts, stylesheets };
}

/** `{ revision, masked }` when the text has exactly one canonical CACHE declaration, otherwise null. */
export function maskCacheRevision(text) {
  const source = String(text ?? "");
  const declarations = [...source.matchAll(new RegExp(CACHE_REVISION, "g"))];
  if (declarations.length !== 1) return null;
  const [declaration] = declarations;
  const masked = source.slice(0, declaration.index) + declaration[0].replace(declaration[1], REVISION_PLACEHOLDER) +
    source.slice(declaration.index + declaration[0].length);
  return { revision: declaration[1], masked };
}

/** A line with every `?v=` query revision and the CACHE revision replaced by one placeholder. */
export function maskRevisionTokens(line) {
  return String(line).replace(/\?v=[A-Za-z0-9._-]+/g, `?v=${REVISION_PLACEHOLDER}`)
    .replace(/\bconst CACHE = "repforge-v\d+";/g, `const CACHE = "repforge-v${REVISION_PLACEHOLDER}";`);
}

/** The inventory of the working tree at `root`: its worker's cache and ASSETS, and its document's scripts and styles. */
export function readReleaseInventory(root) {
  return {
    ...parseServiceWorker(readFileSync(join(root, "sw.js"), "utf8")),
    ...parseIndexHtml(readFileSync(join(root, "index.html"), "utf8")),
  };
}
