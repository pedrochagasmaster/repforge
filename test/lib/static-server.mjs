/**
 * One loopback static host for the suites that must own their server: they serve two releases, inject faults or
 * answer a few paths themselves, which the runner-owned preview cannot do. It always binds an ephemeral port on
 * 127.0.0.1 (`test/ci.mjs` forbids fixed ports).
 *
 *   const host = await startStaticServer({ intercept: ({ pathname, send }) => pathname === "/x" && send(200, "text/plain", "x") });
 *   host.base   // "http://127.0.0.1:<port>/"
 *   await host.close();
 *
 * Options:
 *   root       directory served for every path no intercept answered (default: the repository root); "/" is index.html;
 *              a path that leaves the root or names no file answers 404 "Not found".
 *   headers    extra headers on every response, the static 200 and the 404 included (default
 *              { "cache-control": "no-store" }, which keeps the browser HTTP cache from masking what a worker does;
 *              pass {} for none). `content-type` is always set by the response itself.
 *   intercept  called first for every request with { request, response, pathname, headers, send, notFound }. Return a
 *              truthy value (or a promise of one) when the request is answered; anything else falls through to root.
 *              `pathname` is decoded with the query removed; `headers(type)` is the header set for a content type;
 *              `send(status, type, body)` answers with those headers; `notFound()` answers the static 404.
 *              An intercept may also write to `response` itself, and may return a pending promise to hold a response.
 */
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { dirname, extname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const TYPES = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
  ".gif": "image/gif", ".woff2": "font/woff2",
};
/** The content type a static host sends for a file extension (".js", not "js"). */
export const mimeType = (extension) => TYPES[extension] || "application/octet-stream";

const statSafe = (file) => { try { return statSync(file); } catch { return null; } };

export async function startStaticServer({ root = REPO_ROOT, headers: extraHeaders = { "cache-control": "no-store" }, intercept } = {}) {
  const headers = (type) => ({ "content-type": type, ...extraHeaders });
  const server = createServer(async (request, response) => {
    const pathname = decodeURIComponent((request.url || "/").split("?", 1)[0]);
    const send = (status, type, body) => { response.writeHead(status, headers(type)); response.end(body); return true; };
    const notFound = () => send(404, "text/plain", "Not found");
    if (intercept && await intercept({ request, response, pathname, headers, send, notFound })) return;
    const file = normalize(join(root, pathname === "/" ? "index.html" : pathname.slice(1)));
    if (relative(root, file).startsWith("..") || !statSafe(file)?.isFile()) { notFound(); return; }
    response.writeHead(200, headers(mimeType(extname(file))));
    createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    server,
    port,
    origin: `http://127.0.0.1:${port}`,
    base: `http://127.0.0.1:${port}/`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
