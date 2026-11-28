/* Trainer site service (Plan 086 slices 5 and 6). No UI.
 *
 * The one place that joins the pure model, the store, the payload codecs and
 * the relay client. It owns three rules:
 *   - a command reaches memory only after the store committed it, so what the
 *     trainer sees is what is on the device;
 *   - a received update is decoded and validated by trainer-documents.js
 *     before anything is stored, and any failure stores nothing;
 *   - a relay link exists only in the value returned to the caller. It is
 *     never stored, and this module never logs.
 */
(function trainerSiteService(root) {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const Model = node ? require("./studio-model.js") : root.TauriferStudioModel;
  const Review = node ? require("./studio-review.js") : root.TauriferStudioReview;
  const Backup = node ? require("./studio-backup.js") : root.TauriferStudioBackup;
  const StoreModule = node ? require("./studio-store.js") : root.TauriferStudioStore;
  const Docs = node ? require("../trainer-documents.js") : root.RepForgeTrainerDocuments;
  const Contract = node ? require("../trainer-relay-contract.js") : root.RepForgeTrainerRelayContract;

  // A program handoff opens in the app; a training update opens here.
  const APP_ORIGIN = "https://taurifer.com/";
  const RELAY_ORIGIN = "https://relay.taurifer.com";

  function fail(code, issues) {
    return issues ? { ok: false, code, issues } : { ok: false, code };
  }

  /**
   * options:
   *   store         a studio-store.js store
   *   setupOptions  shared-setup.js options (catalog snapshot, built-in ids, validateProgramDefinition)
   *   relay         relay client options: { serviceOrigin, fetch, crypto }
   *   appLinkBase   the page a handoff link opens (the app)
   *   now, newId    clock and id source; the site passes Date and crypto.randomUUID
   *   marker        localStorage-like object for the cleared-storage marker, or null
   *   installedAsApp  () => boolean: the site runs from the Home Screen or the dock
   */
  async function open({ store, setupOptions = {}, relay = {}, appLinkBase = APP_ORIGIN, marker = null, installedAsApp = () => false,
    now = () => new Date().toISOString(), newId = () => root.crypto.randomUUID() } = {}) {
    const loaded = await store.load();
    if (!loaded.ok) return loaded;
    let workspace = loaded.workspace;
    // The marker outlived the database: the data was cleared or evicted, not never there.
    const cleared = loaded.empty && marker ? StoreModule.readMarker(marker) !== null : false;
    if (!loaded.empty) {
      const checked = Model.validateSnapshot(workspace, setupOptions, { bodies: false });
      // Stored records that no longer validate are left exactly as they are; the site refuses to work on them.
      if (!checked.ok) return fail(checked.code === "newer-schema" ? "newer-schema" : "invalid-stored-data", checked.issues);
    }

    /** Run a model command; keep its result only when the store committed it. */
    async function commit(result, { create = false } = {}) {
      if (!result.ok) return result;
      const changes = create ? [...Model.initialChanges(result.workspace), ...result.changes.filter((change) => change.store !== "meta")] : result.changes;
      if (changes.length) {
        const written = await store.apply(changes);
        if (!written.ok) return written;
      }
      workspace = result.workspace;
      if (marker && changes.some((change) => change.store === "meta")) StoreModule.writeMarker(workspace.meta, marker);
      const { workspace: _workspace, changes: _changes, ...rest } = result;
      return rest;
    }

    /** The first write creates the workspace; until then nothing is stored. */
    function run(command, input, ...rest) {
      const creating = workspace === null;
      const base = creating ? Model.createWorkspace({ now: now() }) : workspace;
      return commit(command(base, input, ...rest), { create: creating });
    }

    const api = {
      get workspace() { return workspace; },
      get isEmpty() { return workspace === null; },
      get storageWasCleared() { return cleared; },

      /**
       * What a screen needs to tell the trainer how safe their data is. A
       * browser may delete a site's storage on its own (Safari does after
       * seven days of browser use without a visit, unless the site is
       * installed), so nothing here is assumed:
       *   hadDataBefore   this device held a workspace that is now gone
       *   lastBackupAt    when the trainer last exported a backup, or null
       *   persisted       the browser promised not to evict this site's data
       *   installedAsApp  the site runs as an installed app
       *   usage, quota    bytes, or null when the browser does not say
       */
      async storageStatus() {
        const estimate = store.estimate ? await store.estimate() : { usage: null, quota: null, persisted: false };
        let installed = false;
        try { installed = installedAsApp() === true; } catch { installed = false; }
        return { ok: true, hadDataBefore: cleared, isEmpty: workspace === null,
          lastBackupAt: workspace ? workspace.meta.lastBackupAt : (marker ? StoreModule.readMarker(marker)?.lastBackupAt ?? null : null),
          persisted: estimate.persisted === true, installedAsApp: installed,
          usage: estimate.usage ?? null, quota: estimate.quota ?? null };
      },
      /** Ask the browser to keep this site's data. Call after a user action; the answer may be no. */
      async requestPersistence() {
        return store.requestPersistence ? store.requestPersistence() : { ok: true, persisted: false };
      },

      setTrainer: (trainer) => run(Model.setTrainer, trainer),
      addClient: ({ name, note }) => run(Model.addClient, { id: newId(), name, note, now: now() }),
      editClient: (input) => run(Model.editClient, input),
      archiveClient: ({ id, archived = true }) => run(Model.archiveClient, { id, archived, now: now() }),
      removeClient: (input) => run(Model.removeClient, input),
      saveProgram: (program) => run(Model.saveProgram, { ...program, id: program.id || newId(), now: now() }, setupOptions),
      removeProgram: (input) => run(Model.removeProgram, input),
      assignProgram: (input) => run(Model.assignProgram, { ...input, copyId: newId(), now: now() }, setupOptions),
      setStartingLoads: (input) => run(Model.setStartingLoads, input),
      assignUpdate: (input) => run(Model.assignUpdate, input),
      removeUpdate: (input) => run(Model.removeUpdate, input),

      /**
       * Build one client's program handoff, send it through the relay and
       * record it. Resolves { ok, link, expiresAt, handoffId }: the link is
       * for the trainer to show or share now and is not kept anywhere.
       * When the relay accepted the record but the device could not record
       * it, the link is still returned with `recorded: false`.
       */
      async sendHandoff({ clientId, message = "" }) {
        if (workspace === null) return fail("unknown-client");
        const built = Model.buildHandoff(workspace, { clientId, message }, setupOptions);
        if (!built.ok) return built;
        let sent;
        try {
          sent = await Docs.send(built.encoded, { serviceOrigin: RELAY_ORIGIN, ...relay, linkBase: appLinkBase });
        } catch {
          sent = fail("exception");
        }
        if (!sent.ok) return fail(sent.code);
        const recorded = await run(Model.recordHandoff, { id: newId(), clientId, programId: built.programId,
          document: built.encoded.value, sent: { id: sent.id, expiresAt: sent.expiresAt }, now: now() });
        return { ok: true, link: sent.link, expiresAt: sent.expiresAt, recorded: recorded.ok,
          handoffId: recorded.ok ? recorded.id : null, ...(recorded.ok ? {} : { recordCode: recorded.code }) };
      },

      /**
       * Open a training update link. The relay client decrypts it and
       * trainer-documents.js validates it; only then is it matched to a client
       * (or held as unknown) and stored. Any failure returns a code and stores nothing.
       */
      async receiveUpdate(link) {
        let received;
        try {
          received = await Docs.receive(link, Docs.UPDATE_KIND, setupOptions, { serviceOrigin: RELAY_ORIGIN, ...relay });
        } catch {
          received = fail("exception");
        }
        if (!received.ok) return fail(received.code);
        const locator = Contract.parseLocator(link);
        return run(Model.receiveUpdate, { id: newId(), document: received.value, now: now(),
          recordId: locator ? locator.id : null, expiresAt: received.expiresAt || null }, setupOptions);
      },

      /** Review data for one client, from the update documents held for them. */
      async reviewClient(clientId) {
        if (workspace === null || !workspace.clients[clientId]) return fail("unknown-client");
        const updates = Model.updatesForClient(workspace, clientId);
        const read = await store.bodies(updates.map((update) => update.id));
        if (!read.ok) return read;
        const missing = updates.filter((update) => !read.bodies[update.id]);
        if (missing.length) return fail("invalid-stored-data");
        return { ok: true, review: Review.reviewClient(updates.map((update) => read.bodies[update.id])) };
      },

      /** The backup file's text. Records the backup time only after the text exists. */
      async exportBackup() {
        const all = await store.exportAll();
        if (!all.ok) return all;
        if (all.empty) return fail("nothing-to-export");
        const time = now();
        const exported = Backup.exportBackup(all.workspace, { now: time }, setupOptions);
        if (!exported.ok) return exported;
        await run(Model.markBackedUp, { now: time });
        return { ok: true, text: exported.text, exportedAt: time };
      },

      /** Replace everything with a backup file. A file that fails validation changes nothing. */
      async importBackup(text) {
        const imported = Backup.importBackup(text, setupOptions);
        if (!imported.ok) return imported;
        const written = await store.replaceAll(imported.snapshot);
        if (!written.ok) return written;
        const { updateBodies: _bodies, ...rest } = imported.snapshot;
        workspace = rest;
        if (marker) StoreModule.writeMarker(workspace.meta, marker);
        return { ok: true, clients: Object.keys(workspace.clients).length, exportedAt: imported.exportedAt };
      },
    };
    return { ok: true, studio: api };
  }

  const api = Object.freeze({ APP_ORIGIN, RELAY_ORIGIN, open });
  if (node) module.exports = api;
  else root.TauriferStudioService = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
