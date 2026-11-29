/**
 * Evaluate the repository's classic root scripts the way a browser page would, in a fresh `node:vm` context, so a
 * suite can hand them fake browser globals and read back what they publish. (A root module that exports through
 * `module.exports` needs no helper: `createRequire(import.meta.url)("../x.js")` is the loader for those.)
 *
 *   const realm = loadRootScripts(["exercise-metrics.js", "progression-engine.js"]);
 *   realm.RepForgeProgression.recommendSets(...)           // a global the scripts published
 *   loadRootScripts(["calibration-gauge.js"], { context: realm });   // a later script into the same realm
 *
 * Options:
 *   globals   properties of the new context's global object (the object is contextified in place, so a caller that
 *             keeps a reference sees what the scripts assign). Only for a new context.
 *   context   evaluate into this context, returned by an earlier call, instead of a new one.
 *   window    give the context `window` as a reference to its own global, before any script runs.
 *   timeout   per-script timeout in milliseconds for the evaluation (no limit by default).
 *   root      directory the file names are relative to (default: the repository root).
 * Returns the context's global object.
 *
 * `loadFreshModule(file)` evaluates a root CommonJS module again with a fresh `module`, bypassing `require`'s cache,
 * for a suite that must run the module under a different global, or from different source text (`source`, for
 * example the same file at another revision, with `root` naming the tree its `require` resolves from).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import vm from "node:vm";
import { REPO_ROOT } from "./static-server.mjs";

export function loadRootScripts(files, { globals, context, window = false, timeout, root = REPO_ROOT } = {}) {
  if (context && globals) throw new Error("loadRootScripts: globals belong to a new context; assign them on the existing one");
  const realm = context ?? vm.createContext(globals ?? {});
  if (window) realm.window = vm.runInContext("globalThis", realm);
  for (const file of files) {
    vm.runInContext(readFileSync(join(root, file), "utf8"), realm, { filename: file, ...(timeout === undefined ? {} : { timeout }) });
  }
  return realm;
}

export function loadFreshModule(file, { root = REPO_ROOT, source } = {}) {
  const text = source ?? readFileSync(join(root, file), "utf8");
  const module = { exports: {} };
  new Function("module", "exports", "require", text)(module, module.exports, createRequire(join(root, file)));
  return module.exports;
}
