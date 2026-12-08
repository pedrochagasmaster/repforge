import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { maybeStartLocalPreview } from "../tools/local-preview.mjs";

function scratchDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "repforge-local-preview-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function previewOptions(cwd, execFileSyncImpl) {
  return {
    cwd,
    env: { ...process.env, REPFORGE_URL: "" },
    signalSource: new EventEmitter(),
    execFileSyncImpl,
    fetchImpl: async (url) => ({
      ok: true,
      async text() {
        return readFileSync(join(cwd, new URL(url).pathname), "utf8");
      },
    }),
    spawnImpl: () => ({ pid: 9999, once() { return this; }, kill() {} }),
    killGroup: () => {},
    allocatePort: async () => 29441,
    identityToken: "local-preview-unit-token",
    wait: async () => {},
  };
}

test("cleanup restores unmodified index.html and removes generated posthog-config.js", async (t) => {
  const cwd = scratchDir(t);
  const indexPath = join(cwd, "index.html");
  const configPath = join(cwd, "posthog-config.js");
  const original = '<!doctype html><head>\n  <script src="posthog-init.js"></script>\n</head>\n';
  writeFileSync(indexPath, original, "utf8");

  const preview = await maybeStartLocalPreview([{ lane: "entry" }], previewOptions(cwd, () => {
    writeFileSync(
      indexPath,
      '<!doctype html><head>\n  <script src="posthog-config.js?v=local" data-optional-runtime="RepForgeTelemetry"></script>\n  <script src="posthog-init.js"></script>\n</head>\n',
      "utf8"
    );
    writeFileSync(configPath, "window.__POSTHOG_CONFIG__ = Object.freeze({});\n", "utf8");
  }));

  assert.equal(existsSync(configPath), true);
  preview.cleanup();
  assert.equal(readFileSync(indexPath, "utf8"), original);
  assert.equal(existsSync(configPath), false);
});

test("cleanup preserves concurrent developer edits to index.html and strips only preview tag", async (t) => {
  const cwd = scratchDir(t);
  mkdirSync(join(cwd, "scripts"), { recursive: true });
  cpSync("scripts/generate-posthog-config.mjs", join(cwd, "scripts/generate-posthog-config.mjs"));

  const indexPath = join(cwd, "index.html");
  const configPath = join(cwd, "posthog-config.js");
  const original = '<!doctype html>\n<head>\n  <title>Original</title>\n  <script src="posthog-init.js"></script>\n</head>\n<body></body>\n';
  writeFileSync(indexPath, original, "utf8");

  const preview = await maybeStartLocalPreview([{ lane: "entry" }], {
    ...previewOptions(cwd, undefined),
    execFileSyncImpl: undefined,
  });

  const duringPreview = readFileSync(indexPath, "utf8");
  assert.match(duringPreview, /posthog-config\.js\?v=local/);

  // Simulate a developer editing index.html while the preview server is running.
  const developerEdited = duringPreview
    .replace("<title>Original</title>", "<title>Developer Edit</title>")
    .replace("<body></body>", "<body><main>WIP</main></body>");
  writeFileSync(indexPath, developerEdited, "utf8");

  preview.cleanup();

  assert.equal(
    readFileSync(indexPath, "utf8"),
    '<!doctype html>\n<head>\n  <title>Developer Edit</title>\n  <script src="posthog-init.js"></script>\n</head>\n<body><main>WIP</main></body>\n',
    "developer edit must survive cleanup while preview's injected script tag is reverted"
  );
  assert.equal(existsSync(configPath), false);
});

test("cleanup never overwrites completely replaced index.html, edited posthog-config.js, or deleted index.html", async (t) => {
  // 1. Developer replaces index.html and modifies posthog-config.js during preview
  {
    const cwd = scratchDir(t);
    const indexPath = join(cwd, "index.html");
    const configPath = join(cwd, "posthog-config.js");
    writeFileSync(indexPath, "original index\n", "utf8");

    const preview = await maybeStartLocalPreview([{ lane: "entry" }], previewOptions(cwd, () => {
      writeFileSync(indexPath, "generated index\n", "utf8");
      writeFileSync(configPath, "generated config\n", "utf8");
    }));

    const devIndex = "developer completely rewrote index\n";
    const devConfig = "developer custom config\n";
    writeFileSync(indexPath, devIndex, "utf8");
    writeFileSync(configPath, devConfig, "utf8");

    preview.cleanup();
    assert.equal(readFileSync(indexPath, "utf8"), devIndex);
    assert.equal(readFileSync(configPath, "utf8"), devConfig);
  }

  // 2. Developer removes index.html during preview -> cleanup does not resurrect it
  {
    const cwd = scratchDir(t);
    const indexPath = join(cwd, "index.html");
    const configPath = join(cwd, "posthog-config.js");
    writeFileSync(indexPath, "original index\n", "utf8");

    const preview = await maybeStartLocalPreview([{ lane: "entry" }], previewOptions(cwd, () => {
      writeFileSync(indexPath, "generated index\n", "utf8");
      writeFileSync(configPath, "generated config\n", "utf8");
    }));

    rmSync(indexPath);
    preview.cleanup();
    assert.equal(existsSync(indexPath), false);
    assert.equal(existsSync(configPath), false);
  }
});
