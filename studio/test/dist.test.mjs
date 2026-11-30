// The trainer site's deploy boundary: dist-studio/ is exactly the inventory,
// copied byte for byte, the page loads nothing outside it, nothing private is
// published, and the app's own artifact does not gain the trainer site.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { after, before, describe, test } from "node:test";
import { PRIVATE, buildStudioDist, studioFiles } from "../../scripts/build-studio-dist.mjs";
import { ROOT, Setup } from "./fixtures.mjs";

const Assets = createRequire(import.meta.url)(join(ROOT, "studio/studio-assets.js"));
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? walk(join(dir, entry.name), base) : [relative(base, join(dir, entry.name)).split(sep).join("/")]);
const read = (file) => readFileSync(join(ROOT, file), "utf8");
const localUrls = (html) => [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((match) => match[1]);

let work;
let out;
before(() => {
  work = mkdtempSync(join(tmpdir(), "taurifer-studio-"));
  out = buildStudioDist({ outDir: join(work, "dist-studio") });
});
after(() => { rmSync(work, { recursive: true, force: true }); });

describe("dist-studio", () => {
  test("holds exactly the inventory, each file byte for byte from its source", () => {
    const files = studioFiles(Assets);
    assert.deepEqual(walk(out.outDir).sort(), files.map(([, to]) => to).sort());
    for (const [from, to] of files) assert.equal(sha(join(out.outDir, to)), sha(join(ROOT, from)), to + " is a verbatim copy");
    assert.ok(files.some(([from, to]) => from === "studio/index.html" && to === "index.html"), "the page is served at the site root");
    assert.equal(sha(join(out.outDir, "program-review.js")), sha(join(ROOT, "program-review.js")), "the app's editor, not a fork");
    assert.equal(sha(join(out.outDir, "sw.js")), sha(join(ROOT, "studio/sw.js")), "the site's own service worker at the root, never the app's");
  });

  test("the page loads only files in the inventory, unversioned and local, and every site module is loaded", () => {
    const published = new Set(studioFiles(Assets).map(([, to]) => to));
    const urls = localUrls(read("studio/index.html"));
    assert.ok(urls.length > 15);
    for (const url of urls) {
      assert.equal(/^(?:[a-z]+:|\/\/|\/|\.\.)/i.test(url), false, url + " must be a relative same-site URL");
      assert.ok(published.has(url), url + " is not in studio/studio-assets.js");
    }
    for (const own of Assets.own) assert.ok(urls.includes(own), own + " is in the inventory but the page does not load it");
    for (const lazy of Assets.lazy) assert.equal(urls.includes(lazy), false, lazy + " is loaded only when needed");
    const onDisk = readdirSync(join(ROOT, "studio")).filter((name) => /\.(?:js|css)$/.test(name) && !Assets.root.includes(name)).map((name) => "studio/" + name).sort();
    assert.deepEqual([...Assets.own].sort(), onDisk, "every site module is in the inventory and nothing else is");
  });

  test("files the shared modules fetch by themselves are in the inventory", () => {
    const published = new Set(studioFiles(Assets).map(([, to]) => to));
    const fonts = [...read("styles.css").matchAll(/url\(\s*["']?([^"')]+)/g)].map((match) => match[1]).filter((url) => !url.startsWith("data:"));
    assert.ok(fonts.length >= 4);
    for (const url of fonts) assert.ok(published.has(url), "styles.css needs " + url);
    const catalog = /ASSET_URL = "\.\/([^"?]+)/.exec(read("exercise-catalog.js"));
    assert.ok(catalog && published.has(catalog[1]), "exercise-catalog.js needs its catalogue file");
  });

  test("dist-studio/ ships crawl-control, 404 and noindex _headers files at root, outside SW precache", () => {
    for (const file of ["robots.txt", "404.html", "_headers"]) {
      assert.ok(existsSync(join(out.outDir, file)), `${file} must be published in dist-studio/`);
    }
    const robots = readFileSync(join(out.outDir, "robots.txt"), "utf8");
    assert.match(robots, /User-agent:\s*\*\s*\nAllow:\s*\//, "studio robots.txt lets crawlers read noindex");
    assert.match(robots, /User-agent:\s*GPTBot\s*\nDisallow:\s*\//, "studio robots.txt blocks AI training bots");
    const notFound = readFileSync(join(out.outDir, "404.html"), "utf8");
    assert.match(notFound, /<meta\s+name="robots"\s+content="noindex"/i, "studio 404.html is noindex");
    const headers = readFileSync(join(out.outDir, "_headers"), "utf8");
    assert.match(headers, /X-Robots-Tag:\s*noindex/, "studio _headers emits X-Robots-Tag: noindex");
    assert.match(headers, /\/sw\.js[\s\S]*?Cache-Control:\s*public,\s*max-age=0,\s*must-revalidate/, "studio _headers prevents stale /sw.js");
    assert.ok(headers.includes("/fonts/*\n  Cache-Control: public, max-age=0, must-revalidate"),
      "studio _headers revalidates unversioned font URLs");
    // Host files must never be precached by studio/sw.js (Cloudflare Pages consumes _headers).
    const sw = read("studio/sw.js");
    assert.equal(/\bASSETS\.host\b/.test(sw), false, "studio/sw.js does not precache host control files");
  });

  test("publishes nothing private and none of the app's own shell", () => {
    for (const path of [...PRIVATE.filter((name) => name !== "sw.js"), "app.js", "i18n.js", "program-editor.js", "history-ui.js", "workout-draft.js", "progress-model.js", "studio/test", "studio/README.md"]) {
      assert.equal(existsSync(join(out.outDir, path)), false, "unexpected public file: " + path);
    }
    assert.deepEqual(walk(out.outDir).filter((file) => /\.md$|\.mjs$|\.map$/i.test(file)), []);
  });

  test("the assembly refuses a private path, a missing file, a file outside studio/ posing as a site module, and an unsafe path", () => {
    const withShared = (name) => ({ ...Assets, shared: [...Assets.shared, name] });
    assert.throws(() => studioFiles(withShared("app.js")), /Private path/);
    assert.throws(() => studioFiles(withShared("services/trainer-relay/src/index.js")), /Private path/);
    assert.throws(() => studioFiles(withShared("docs/backlog.md")), /Unexpected public asset|Private path/);
    assert.throws(() => studioFiles(withShared("../secret.js")), /Not a local source path/);
    assert.throws(() => studioFiles(withShared("styles.css")), /Published twice/);
    assert.throws(() => studioFiles({ ...Assets, own: [...Assets.own, "app.js"] }), /must live in studio/);
    assert.throws(() => studioFiles({ ...Assets, own: [...Assets.own, "studio/test/fixtures.js"] }), /must live in studio/);
    assert.throws(() => buildStudioDist({ outDir: join(work, "missing"), assets: withShared("no-such-file.js") }), /Missing required asset/);
    assert.equal(existsSync(join(work, "missing")), false, "a refused build writes nothing");
    assert.throws(() => buildStudioDist({ outDir: join(ROOT, "dist", "studio") }), /outside dist/);
    assert.throws(() => buildStudioDist({ outDir: join(ROOT, "studio", "dist") }), /outside studio/);
  });

  test("the command a Pages build runs produces the same artifact", () => {
    const target = join(work, "cli");
    const result = spawnSync(process.execPath, ["scripts/build-studio-dist.mjs", "--out", target], { cwd: ROOT, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(walk(target).sort(), out.files);
  });
});

describe("one inventory, one service worker", () => {
  test("only the boot registers a worker, only sw.js acts as one, and it reads the inventory rather than a list of its own", () => {
    const code = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const file of ["studio/index.html", ...Assets.own]) {
      assert.equal(/importScripts|caches\.open/.test(code(file)), false, file + " must not act as a service worker");
      assert.equal(/serviceWorker\.register/.test(code(file)), file === "studio/studio-boot.js", file + " registers the worker only from the boot");
    }
    const worker = code("studio/sw.js");
    assert.match(worker, /importScripts\("studio\/studio-assets\.js"\)/);
    assert.equal(/\.(?:js|css|json|woff2|png|svg)"/.test(worker.replace('importScripts("studio/studio-assets.js")', "").replace('"index.html"', "").replace('"sw.js"', "")), false, "no file list of its own");
    assert.match(worker, /url\.origin !== self\.location\.origin\) return/, "other origins (the relay) are never intercepted");
    assert.equal(/caches\.(?:open|delete)\((?!CACHE|name)/.test(worker), false, "it touches only its own caches");
  });

  test("the vendored QR decoder is jsQR 1.4.0, byte for byte, loaded only on demand", () => {
    assert.deepEqual([...Assets.lazy], ["studio/vendor/jsqr-1.4.0/jsQR.js"]);
    assert.equal(Assets.decoder, Assets.lazy[0]);
    assert.equal(sha(join(ROOT, Assets.decoder)), "bc40c8a15196236b2314db0856f72ca0b49980cd5413b8c852a7349f5fee0859");
    assert.equal(sha(join(out.outDir, Assets.decoder)), sha(join(ROOT, Assets.decoder)));
    assert.match(read("studio/vendor/jsqr-1.4.0/LICENSE"), /Apache License\s+Version 2\.0/);
    assert.match(read("NOTICE.md"), /jsQR 1\.4\.0/);
  });

  test("the inventory is the precache list the service worker reads: complete, duplicate-free and loadable as a classic script", () => {
    const all = [...Assets.root, ...Assets.own, ...Assets.lazy, ...Assets.shared];
    assert.equal(new Set(all).size, all.length);
    assert.match(Assets.CACHE_PREFIX, /^taurifer-studio-v$/);
    assert.ok(Number.isSafeInteger(Assets.REVISION) && Assets.REVISION >= 1);
    // importScripts runs a classic script with no module system: the file must define the global there.
    const scope = {};
    new Function("globalThis", "module", read("studio/studio-assets.js"))(scope, undefined);
    assert.deepEqual(scope.TauriferStudioAssets, Assets);
  });
});

describe("the two sites stay apart", () => {
  test("the app's page, service worker and deploy script do not name the trainer site's files", () => {
    assert.equal(/studio\//.test(read("index.html")), false);
    assert.equal(/studio\//.test(read("sw.js")), false);
    assert.equal(/studio/.test(read("scripts/build-pages-dist.mjs")), false, "the app's artifact is assembled from the app's references only");
    assert.equal(/studio\//.test(read("manifest.webmanifest")), false);
  });

  test("the trainer site loads no app shell, storage, telemetry or logging module", () => {
    const urls = localUrls(read("studio/index.html"));
    for (const forbidden of ["app.js", "durable-state.js", "state-schema.js", "workout-draft.js", "telemetry.js", "posthog-init.js", "posthog-config.js",
      "history-ui.js", "progress-model.js", "install-transfer.js", "sw.js", "i18n.js"]) {
      assert.equal(urls.includes(forbidden), false, forbidden);
      assert.equal(Assets.shared.includes(forbidden), false, forbidden);
    }
  });
});

describe("studio-boot local host rule", () => {
  const bootAt = async (href, { localRelay = true } = {}) => {
    const url = new URL(href);
    const scope = {
      location: { hostname: url.hostname, origin: url.origin, href: url.href },
      __studioLocalRelay: localRelay,
      CompressionStream: function CompressionStream() {},
      DecompressionStream: function DecompressionStream() {},
      document: { documentElement: { dataset: {} } },
      localStorage: {},
      RepForgeExercises: { library: [] },
      RepForgeGenerationIdentity: {},
      RepForgeExerciseCatalog: { load: async () => ({}) },
      RepForgeExerciseMetrics: {},
      RepForgeProgramCompiler: { validateProgramDefinition: () => ({ ok: true }) },
      mountProgramEditor: () => {},
      // Every module the boot requires (studio-boot.js SHARED and OWN), or it refuses with missing-module.
      RepForgeProgramReview: {},
      RepForgeProgramTransition: {},
      RepForgeSharedSetup: Setup,
      RepForgeTrainerRelayContract: {},
      RepForgeTrainerRelay: {},
      RepForgeTrainerDocuments: {},
      RepForgeQrCode: {},
      TauriferStudioAssets: Assets,
      TauriferStudioModel: {},
      TauriferStudioReview: {},
      TauriferStudioBackup: {},
      TauriferStudioStore: { createIndexedDbStore: () => ({}) },
      TauriferStudioService: { open: async () => ({ ok: true, studio: {} }) },
      TauriferStudioStrings: {},
      TauriferStudioUi: { mount: () => {}, mountRefusal: () => {} },
    };
    new Function("window", "globalThis", read("studio/studio-boot.js"))(scope, scope);
    return scope.TauriferStudio;
  };

  test("local relay gate follows the shared local-host rule and preserves production verdicts", async () => {
    const cases = [
      ["http://localhost:8000/", true, true],
      ["http://LOCALHOST:8000/", true, true],
      ["http://localhost.:8000/", true, true],
      ["http://app.localhost:8000/", true, true],
      ["http://app.localhost.:8000/", true, true],
      ["http://127.0.0.1:8000/", true, true],
      ["http://127.0.0.2:8000/", true, true],
      ["http://127.255.255.255:8000/", true, true],
      ["http://[::1]:8000/", true, true],
      ["https://studio.taurifer.com/", false, true],
      ["https://taurifer.com/", true, false],
      ["https://www.taurifer.com/", true, false],
      ["https://staging.taurifer.com/", true, false],
      ["https://preview.taurifer.pages.dev/", true, false],
      ["http://0.0.0.0:8000/", true, false],
      ["http://10.0.0.1:8000/", true, false],
      ["http://192.168.1.1:8000/", true, false],
      ["https://localhost.example.com/", true, false],
      ["https://127.0.0.1.example.com/", true, false],
    ];
    for (const [href, localRelay, expected] of cases) {
      const booted = await bootAt(href, { localRelay });
      assert.equal(booted.ok, true, `${href} failed boot: ${booted.code}`);
      assert.equal(booted.relayAvailable, expected, `studio-boot relayAvailable on ${href}`);
    }
  });
});
