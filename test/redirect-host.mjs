/**
 * A loopback static host with the production custom domain's rules (#304).
 *
 * The production host answers `/index.html` with `308 Location: /` (the static
 * host's pretty-URL rule), and its install-transfer service answers the
 * origin-root `/v1/` routes. The ordinary preview serves `index.html` directly,
 * so a fault that crosses that redirect is not reachable from it.
 *
 * `/v1/` requests are recorded (method, path, Cookie header) and answered as a
 * transfer the service does not know.
 */
import { startStaticServer } from "./lib/static-server.mjs";

export async function startRedirectHost() {
  const serviceRequests = [];
  const host = await startStaticServer({
    intercept: ({ request, response, headers }) => {
      const [pathname, search = ""] = decodeURIComponent(request.url || "/").split("?");
      if (pathname.startsWith("/v1/")) {
        serviceRequests.push({ method: request.method, pathname, cookie: request.headers.cookie ?? null });
        request.resume();
        response.writeHead(404, headers("application/json"));
        response.end(JSON.stringify({ state: "unavailable" }));
        return true;
      }
      // The production host's rule: the document lives at the directory URL.
      if (pathname === "/index.html") {
        response.writeHead(308, { location: `/${search ? `?${search}` : ""}`, "cache-control": "no-store" });
        response.end();
        return true;
      }
      return false;
    },
  });
  return { base: host.base, serviceRequests, close: host.close };
}
