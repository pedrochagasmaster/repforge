/* Trainer site backup (ADR 0026: "a backup export and import ships in the same
 * slice as the client list"). Pure; no UI, no storage, and nothing is logged.
 *
 * A backup is one JSON document holding everything the site stores, update
 * bodies included. Import validates the whole file before anything is
 * returned: an unknown kind, a newer version, a newer schema, a record that
 * fails validation or a reference to a record that is missing refuses the
 * file whole. The caller then replaces the stored workspace in one transaction.
 *
 * A file carries no backup prompt: every client in it is in that backup. So
 * export leaves the prompts out and import drops any it finds.
 */
(function trainerSiteBackup(root) {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const Model = node ? require("./studio-model.js") : root.TauriferStudioModel;

  const KIND = "taurifer-studio-backup";
  const VERSION = 1;
  const MAX_BYTES = 256 * 1024 * 1024;
  const KEYS = ["kind", "version", "exportedAt", "workspace"];

  function fail(code, issues = []) {
    return { ok: false, code, issues };
  }

  function withoutPrompts(snapshot) {
    const clients = Object.fromEntries(Object.entries(snapshot.clients).map(([id, client]) => [id, Model.withoutBackupPrompt(client)]));
    return { ...snapshot, clients };
  }

  function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  /** `snapshot` is the store's complete export: the workspace with its update bodies. */
  function exportBackup(snapshot, { now }, setupOptions = {}) {
    const checked = Model.validateSnapshot(snapshot, setupOptions);
    if (!checked.ok) return fail(checked.code, checked.issues);
    const document = { kind: KIND, version: VERSION, exportedAt: now, workspace: withoutPrompts(snapshot) };
    return { ok: true, text: JSON.stringify(document), value: document };
  }

  /** Returns { ok, snapshot } ready for the store's replaceAll, or a code and nothing else. */
  function importBackup(text, setupOptions = {}) {
    if (typeof text !== "string") return fail("invalid-file");
    if (text.length > MAX_BYTES) return fail("too-large");
    let parsed;
    try { parsed = JSON.parse(text); } catch { return fail("invalid-json"); }
    if (!isPlainObject(parsed)) return fail("invalid-schema", ["$: expected an object"]);
    if (parsed.kind !== KIND) return fail("unsupported-kind");
    if (!Number.isSafeInteger(parsed.version) || parsed.version < 1) return fail("invalid-schema", ["version: invalid"]);
    if (parsed.version > VERSION) return fail("unsupported-version");
    const unknown = Object.keys(parsed).filter((key) => !KEYS.includes(key));
    const missing = KEYS.filter((key) => !Object.prototype.hasOwnProperty.call(parsed, key));
    if (unknown.length || missing.length) return fail("invalid-schema", [...unknown.map((key) => key + ": unsupported field"), ...missing.map((key) => key + ": required")]);
    if (typeof parsed.exportedAt !== "string" || !Number.isFinite(Date.parse(parsed.exportedAt))) return fail("invalid-schema", ["exportedAt: invalid"]);
    const checked = Model.validateSnapshot(parsed.workspace, setupOptions);
    if (!checked.ok) return fail(checked.code, checked.issues);
    return { ok: true, snapshot: withoutPrompts(checked.value), exportedAt: parsed.exportedAt };
  }

  const api = Object.freeze({ KIND, VERSION, exportBackup, importBackup });
  if (node) module.exports = api;
  else root.TauriferStudioBackup = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
