/* Trainer site service (Plan 086 slices 5 and 6). No UI.
 *
 * The one place that joins the pure model, the store, the payload codecs and
 * the relay client. It owns three rules:
 *   - a command reaches memory only after the store committed it, so what the
 *     trainer sees is what is on the device;
 *   - a received update is decoded and validated by trainer-documents.js
 *     before anything is stored, and any failure stores nothing;
 *   - a write another tab made first is never overwritten: the store refuses
 *     the command as `stale`, nothing is written, and reload() reads what is
 *     on the device now;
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

  /** Whether two workspaces hold the same records at the same revisions (update bodies are not compared). */
  function sameRecords(a, b) {
    if (a.meta.epoch !== b.meta.epoch || a.meta.rev !== b.meta.rev) return false;
    return ["clients", "programs", "handoffs", "updates"].every((store) => {
      const keys = Object.keys(a[store]);
      return keys.length === Object.keys(b[store]).length && keys.every((key) => b[store][key]?.rev === a[store][key].rev);
    });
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
    const found = marker ? StoreModule.readMarker(marker) : null;
    const cleared = loaded.empty && found !== null;
    // A workspace started on such a device (a sessions link opened before any import) keeps the loss in view, across
    // reloads, until the trainer imports a backup or chooses to start empty (dismissLost).
    let lost = cleared || (!loaded.empty && found?.lost === true && found.createdAt === workspace.meta.createdAt);
    if (!loaded.empty) {
      const checked = Model.validateSnapshot(workspace, setupOptions, { bodies: false });
      // Stored records that no longer validate are left exactly as they are; the site refuses to work on them.
      if (!checked.ok) return fail(checked.code === "newer-schema" ? "newer-schema" : "invalid-stored-data", checked.issues);
    }

    /** Run a model command; keep its result only when the store committed it. */
    async function commit(result, { create = false } = {}) {
      if (!result.ok) return result;
      if (create) result = Model.withCreation(result);
      const changes = result.changes;
      if (changes.length) {
        // A new workspace has no stored epoch to compare; its meta record must not exist yet.
        const written = await store.apply(changes, create ? {} : { epoch: workspace.meta.epoch });
        if (!written.ok) return written;
      }
      workspace = result.workspace;
      if (marker && changes.some((change) => change.store === "meta")) StoreModule.writeMarker(workspace.meta, marker, { lost });
      const { workspace: _workspace, changes: _changes, ...rest } = result;
      return rest;
    }

    /** The first write creates the workspace; until then nothing is stored. */
    function run(command, input, ...rest) {
      const creating = workspace === null;
      const base = creating ? Model.createWorkspace({ now: now(), epoch: newId() }) : workspace;
      return commit(command(base, input, ...rest), { create: creating });
    }

    const api = {
      get workspace() { return workspace; },
      get isEmpty() { return workspace === null; },
      get storageWasCleared() { return cleared; },
      /** The data on this device was cleared and the trainer has neither imported a backup nor chosen to start empty. */
      get lostBefore() { return lost; },
      /** The trainer chose to start with an empty list: the loss is no longer shown. */
      dismissLost() {
        lost = false;
        if (!marker) return;
        if (workspace) StoreModule.writeMarker(workspace.meta, marker);
        else { try { marker.removeItem?.(StoreModule.MARKER_KEY); } catch { /* the explanation shows again next time */ } }
      },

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
        return { ok: true, hadDataBefore: lost || cleared, isEmpty: workspace === null,
          lastBackupAt: workspace ? workspace.meta.lastBackupAt : (marker ? StoreModule.readMarker(marker)?.lastBackupAt ?? null : null),
          persisted: estimate.persisted === true, installedAsApp: installed,
          usage: estimate.usage ?? null, quota: estimate.quota ?? null };
      },
      /** Ask the browser to keep this site's data. Call after a user action; the answer may be no. */
      async requestPersistence() {
        return store.requestPersistence ? store.requestPersistence() : { ok: true, persisted: false };
      },

      /**
       * Read the workspace again from the device. Call after a `stale` result
       * (another tab wrote first) and when another tab says it changed something.
       */
      async reload() {
        const again = await store.load();
        if (!again.ok) return again;
        if (!again.empty) {
          const checked = Model.validateSnapshot(again.workspace, setupOptions, { bodies: false });
          if (!checked.ok) return fail(checked.code === "newer-schema" ? "newer-schema" : "invalid-stored-data", checked.issues);
        }
        workspace = again.workspace;
        return { ok: true, isEmpty: workspace === null };
      },

      setTrainer: (trainer) => run(Model.setTrainer, trainer),
      /** `askBackup: true` for a client the trainer just added: the prompt to back up is stored with the client. */
      addClient: ({ name, note, askBackup = false }) => run(Model.addClient, { id: newId(), name, note, now: now(), askBackup }),
      /** "Not now" on the backup prompt for one client. A backup export clears every prompt. */
      dismissBackupPrompt: ({ id }) => run(Model.dismissBackupPrompt, { id }),
      editClient: (input) => run(Model.editClient, input),
      archiveClient: ({ id, archived = true }) => run(Model.archiveClient, { id, archived, now: now() }),
      removeClient: (input) => run(Model.removeClient, input),
      saveProgram: (program) => run(Model.saveProgram, { ...program, id: program.id || newId(), now: now() }, setupOptions),
      removeProgram: (input) => run(Model.removeProgram, input),
      /** A new program started from one of the trainer's programs: { sourceId, name } or { sourceId, namePattern }. */
      copyProgram: (input) => run(Model.copyProgram, { ...input, id: newId(), now: now() }, setupOptions),
      /** What assigning would discard (direct edits to the client's copy, slots, starting loads), without doing it. */
      previewAssignProgram: (input) => (workspace === null ? fail("unknown-client") : Model.previewAssign(workspace, input)),
      /** Refused with `confirm-discard` and what would be lost when the client's copy has direct edits, unless `confirmDiscard: true`. */
      assignProgram: (input) => run(Model.assignProgram, { ...input, copyId: newId(), now: now() }, setupOptions),
      setStartingLoads: (input) => run(Model.setStartingLoads, input),
      assignUpdate: (input) => run(Model.assignUpdate, input),
      /** Keep an update's message on this device until its link is created; an empty message removes it. */
      setUpdateMessage: (input) => run(Model.setUpdateMessage, input),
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
        const stored = await run(Model.receiveUpdate, { id: newId(), document: received.value, now: now(),
          recordId: locator ? locator.id : null, expiresAt: received.expiresAt || null }, setupOptions);
        // What a screen says about the link either way: its expiry and the program it carried (never stored here).
        return stored.ok ? { ...stored, expiresAt: received.expiresAt || null, programName: received.value?.program?.name ?? null }
          : { ...stored, expiresAt: received.expiresAt || null };
      },

      /**
       * Review data for one client, from the update documents held for them:
       *   review    attendance, notes, loads and effort (studio-review.js)
       *   sessions  every session once, newest first, each with the program it was logged under
       *   program   the program of the latest session: what the client trains with now, as far as this device knows
       *   received  each update's program with when it arrived, oldest first
       */
      async reviewClient(clientId) {
        if (workspace === null || !workspace.clients[clientId]) return fail("unknown-client");
        const updates = Model.updatesForClient(workspace, clientId);
        const read = await store.bodies(updates.map((update) => update.id));
        if (!read.ok) return read;
        const received = [];
        for (const update of updates) {
          const checked = Model.validateUpdateBody(update, read.bodies[update.id], setupOptions);
          if (!checked.ok || checked.value.sessions.some((session) => Review.dayNumber(session.date) === null)) {
            return fail("invalid-stored-data");
          }
          received.push({ receivedAt: update.receivedAt, document: checked.value });
        }
        const ordered = Review.sessionsOf([...received].sort((left, right) => String(left.receivedAt).localeCompare(String(right.receivedAt)))
          .map((entry) => entry.document)).reverse();
        return { ok: true, review: Review.reviewUpdates(received), sessions: ordered, program: ordered[0]?.program ?? null,
          received: [...received].sort((left, right) => String(left.receivedAt).localeCompare(String(right.receivedAt)))
            .map((entry) => ({ receivedAt: entry.receivedAt, program: entry.document.program })) };
      },

      /**
       * The backup file's text, made from what is on the device. The backup time is recorded (and every backup
       * prompt answered) only after the text exists, and only when this tab holds that same list: a tab that is
       * out of date still gets the file, but records nothing and returns `recorded: false` with `recordCode`
       * (`stale` when another tab wrote since this one loaded).
       */
      async exportBackup() {
        const all = await store.exportAll();
        if (!all.ok) return all;
        if (all.empty) return fail("nothing-to-export");
        const time = now();
        const exported = Backup.exportBackup(all.workspace, { now: time }, setupOptions);
        if (!exported.ok) return exported;
        const file = { ok: true, text: exported.text, exportedAt: time };
        if (workspace === null || !sameRecords(workspace, all.workspace)) return { ...file, recorded: false, recordCode: "stale" };
        const recorded = await run(Model.markBackedUp, { now: time });
        return recorded.ok ? { ...file, recorded: true } : { ...file, recorded: false, recordCode: recorded.code };
      },

      /** Replace everything with a backup file. A file that fails validation changes nothing. */
      async importBackup(text) {
        const imported = Backup.importBackup(text, setupOptions);
        if (!imported.ok) return imported;
        // A new epoch: a tab that still holds the workspace from before the import can no longer write.
        const snapshot = { ...imported.snapshot, meta: { ...imported.snapshot.meta, epoch: newId() } };
        const written = await store.replaceAll(snapshot);
        if (!written.ok) return written;
        const { updateBodies: _bodies, ...rest } = snapshot;
        workspace = rest;
        lost = false;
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
