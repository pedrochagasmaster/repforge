/* Trainer site boot (Plan 086 slice 5). No screen yet: this page proves that
 * the site's own modules and the app's shared modules load together from the
 * assembled site, and opens the trainer's workspace on this device.
 *
 * It exposes window.TauriferStudio (a promise of the opened service) and sets
 * window.__studioBooted when boot has finished, with the outcome. It registers
 * no service worker and sends no telemetry. It never logs.
 */
(function trainerSiteBoot(root) {
  "use strict";

  const SITE_ORIGIN = "https://studio.taurifer.com";
  const SHARED = ["RepForgeExercises", "RepForgeGenerationIdentity", "RepForgeExerciseCatalog", "RepForgeExerciseMetrics",
    "RepForgeProgramCompiler", "mountProgramEditor", "RepForgeSharedSetup", "RepForgeTrainerRelayContract",
    "RepForgeTrainerRelay", "RepForgeTrainerDocuments", "RepForgeQrCode"];
  const OWN = ["TauriferStudioAssets", "TauriferStudioModel", "TauriferStudioReview", "TauriferStudioBackup",
    "TauriferStudioStore", "TauriferStudioService"];

  function localHost() {
    return root.RepForgeSharedSetup?.isLocalHost?.(root.location.hostname) === true;
  }

  /** The relay is called from the production site only; a local page uses it only when a test says so and answers it. */
  function relayAvailable() {
    return typeof root.CompressionStream === "function" && typeof root.DecompressionStream === "function"
      && (root.location.origin === SITE_ORIGIN || (localHost() && root.__studioLocalRelay === true));
  }

  /** Whether the site runs as an installed app (Home Screen or dock), where the browser keeps its data longer. */
  function installedAsApp() {
    try {
      return root.matchMedia?.("(display-mode: standalone)")?.matches === true || root.navigator?.standalone === true;
    } catch {
      return false;
    }
  }

  async function boot() {
    const missing = [...SHARED, ...OWN].filter((name) => root[name] === undefined || root[name] === null);
    if (missing.length) return { ok: false, code: "missing-module", missing };
    let catalogSnapshot;
    try {
      catalogSnapshot = await root.RepForgeExerciseCatalog.load();
    } catch {
      return { ok: false, code: "catalog-unavailable" };
    }
    const setupOptions = {
      builtInIds: new Set(root.RepForgeExercises.library.map((entry) => entry.id)),
      catalogSnapshot,
      validateProgramDefinition: root.RepForgeProgramCompiler.validateProgramDefinition,
    };
    const store = root.TauriferStudioStore.createIndexedDbStore();
    const opened = await root.TauriferStudioService.open({
      store, setupOptions, marker: root.localStorage,
      relay: relayAvailable() ? {} : { fetch: () => Promise.reject(new Error("relay unavailable")) },
      installedAsApp,
    });
    if (!opened.ok) return { ok: false, code: opened.code };
    return { ok: true, studio: opened.studio, setupOptions, relayAvailable: relayAvailable() };
  }

  root.TauriferStudio = boot().catch(() => ({ ok: false, code: "boot-failed" })).then((result) => {
    root.__studioBooted = { ok: result.ok, code: result.ok ? null : result.code, ...(result.missing ? { missing: result.missing } : {}) };
    root.document.documentElement.dataset.studio = result.ok ? "ready" : "failed";
    return result;
  });
})(typeof window !== "undefined" ? window : globalThis);
