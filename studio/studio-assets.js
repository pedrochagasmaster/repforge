/* Trainer site release inventory (ADR 0026: "a second static site in this repository").
 *
 * The one list of files the site is made of. Three readers use it and nothing
 * else decides what the site contains:
 *   - scripts/build-studio-dist.mjs copies exactly these files into dist-studio/;
 *   - studio/index.html may load only files named here (studio/test/dist.test.mjs);
 *   - the site's service worker (studio/sw.js, published at /sw.js) precaches
 *     this list with importScripts("studio/studio-assets.js"). It does not
 *     keep a list of its own.
 *
 * `root` files are published at the site root from studio/ (the page and the
 * service worker, which must sit at the root to control the whole site).
 * `own` files are the site's modules, published under studio/.
 * `shared` files are the app's modules and assets, published at the same path
 * they have in the repository, byte for byte, so they resolve their own URLs
 * (the catalogue, fonts) exactly as they do in the app.
 */
(function trainerSiteAssets(root) {
  "use strict";

  const api = Object.freeze({
    // The cache a service worker will use. A new surface: no `repforge` codename.
    CACHE_PREFIX: "taurifer-studio-v",
    // Moves whenever the bytes of any file below change (studio/test/sw.test.mjs holds it).
    REVISION: 20,
    root: Object.freeze(["index.html", "sw.js"]),
    // Host crawl-control, 404 and Pages header files published at site root; never precached by studio/sw.js.
    host: Object.freeze(["robots.txt", "404.html", "_headers"]),
    own: Object.freeze([
      "studio/studio.css",
      "studio/studio-theme.js",
      "studio/studio-assets.js",
      "studio/studio-model.js",
      "studio/studio-review.js",
      "studio/studio-backup.js",
      "studio/studio-store.js",
      "studio/studio-service.js",
      "studio/studio-strings.js",
      "studio/studio-ui.js",
      "studio/studio-boot.js",
    ]),
    // Published and precached, but loaded by the page only when needed: the QR decoder, on Scan a code.
    lazy: Object.freeze(["studio/vendor/jsqr-1.4.0/jsQR.js"]),
    decoder: "studio/vendor/jsqr-1.4.0/jsQR.js",
    shared: Object.freeze([
      "styles.css",
      "fonts/plexsans.woff2", "fonts/plexmono-400.woff2", "fonts/plexmono-500.woff2", "fonts/plexmono-600.woff2",
      "icons/icon.svg", "icons/favicon-32.png", "icons/icon-192.png",
      "exercises.js",
      "generation-identity.js",
      "exercise-catalog.js",
      "assets/exercise-catalog.json",
      "exercise-metrics.js",
      "generation-candidates.js",
      "engine-policy.js",
      "generation-layout.js",
      "program-compiler.js",
      "program-review.js",
      "program-transition.js",
      "shared-setup.js",
      "trainer-relay-contract.js",
      "trainer-relay.js",
      "trainer-documents.js",
      "qr-code.js",
    ]),
  });

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TauriferStudioAssets = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
