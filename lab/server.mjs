/** Keep-alive static server used only to compare against python -m http.server. */
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
const [port, root] = process.argv.slice(2);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png",
  ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain", ".ico": "image/x-icon", ".md": "text/markdown" };
createServer((req, res) => {
  let file = join(root, normalize(decodeURIComponent(new URL(req.url, "http://x").pathname))), stat;
  try { stat = statSync(file); if (stat.isDirectory()) { file = join(file, "index.html"); stat = statSync(file); } }
  catch { res.writeHead(404, { "content-type": "text/plain" }).end("not found"); return; }
  const modified = Math.floor(stat.mtimeMs / 1000) * 1000;
  if (Date.parse(req.headers["if-modified-since"]) >= modified) { res.writeHead(304).end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "content-length": stat.size, "last-modified": new Date(modified).toUTCString() });
  res.end(req.method === "HEAD" ? undefined : readFileSync(file));
}).listen(Number(port), "127.0.0.1", () => console.log("ready"));
