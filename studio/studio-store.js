/* Trainer site storage (ADR 0026 "The trainer site", Plan 086 slice 5). No UI.
 *
 * One small store, separate from the app's durable-state.js: the site has its
 * own origin and its own data shape. Records live in IndexedDB
 * (`taurifer-studio`), one object store per record type; a memory backend with
 * the same contract runs the model in Node tests.
 *
 * Contract (every method resolves { ok, ... } or { ok: false, code }):
 *   load()              the workspace without update bodies, or `empty`
 *   apply(changes, { epoch })  every change in one transaction, or none. A change
 *                       carries the revision it expects to replace (`expect`,
 *                       0 for a record that must not exist); when the stored
 *                       revision differs, or the stored workspace is not
 *                       `epoch`, nothing is written and the result is `stale`
 *   bodies(ids)         the update documents for those ids
 *   exportAll()         the complete snapshot, bodies included
 *   replaceAll(snapshot) replace everything in one transaction
 *   clear()             remove everything
 *
 * Failure codes: `storage-unavailable` (no IndexedDB, private mode, blocked),
 * `storage-full` (quota; the transaction aborted and nothing was written),
 * `newer-schema` (written by a newer site; refuse to write), `stale` (another
 * tab changed the record first; reload), `storage-error`.
 * This module never logs and never reads or writes a relay key or link.
 */
(function trainerSiteStore(root) {
  "use strict";

  const node = typeof module !== "undefined" && module.exports;
  const Model = node ? require("./studio-model.js") : root.TauriferStudioModel;

  const DB_NAME = "taurifer-studio";
  // A marker outside IndexedDB: when it survives and the database is gone, the
  // browser evicted or the trainer cleared the data, and the site says so
  // instead of looking like a first visit. It holds two times and no names.
  const MARKER_KEY = "taurifer_studio_marker_v1";
  const RECORD_STORES = Model.STORES.filter((store) => store !== "meta");

  function fail(code) {
    return { ok: false, code };
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function validChanges(changes) {
    return Array.isArray(changes) && changes.every((change) => change && (change.op === "put" || change.op === "delete")
      && Model.STORES.includes(change.store) && typeof change.key === "string" && change.key
      && (change.op === "delete" || change.value !== undefined));
  }

  /** Whether the stored record is the revision this change expects to replace. */
  function expected(change, stored) {
    if (!Number.isSafeInteger(change.expect)) return true;
    const rev = stored && Number.isSafeInteger(stored.rev) ? stored.rev : 0;
    return rev === change.expect;
  }

  function sameEpoch(epoch, meta) {
    return epoch === undefined || epoch === null || (meta ? meta.epoch === epoch : false);
  }

  function emptySnapshot() {
    return Object.fromEntries(Model.STORES.map((store) => [store, {}]));
  }

  function toWorkspace(records, { bodies }) {
    const meta = records.meta[Model.META_KEY];
    if (!meta) return null;
    const workspace = { schema: meta.schema, meta, clients: records.clients, programs: records.programs,
      handoffs: records.handoffs, updates: records.updates };
    if (bodies) workspace.updateBodies = records.updateBodies;
    return workspace;
  }

  function fromSnapshot(snapshot) {
    return { meta: { [Model.META_KEY]: snapshot.meta }, clients: snapshot.clients, programs: snapshot.programs,
      handoffs: snapshot.handoffs, updates: snapshot.updates, updateBodies: snapshot.updateBodies || {} };
  }

  function loaded(records, options) {
    const workspace = toWorkspace(records, options);
    if (!workspace) return { ok: true, empty: true, workspace: null };
    if (Number.isSafeInteger(workspace.schema) && workspace.schema > Model.SCHEMA) return fail("newer-schema");
    return { ok: true, empty: false, workspace };
  }

  /* ------------------------------------------------------------- memory */

  /**
   * The same contract in memory. `quotaBytes` makes a write that would exceed
   * it fail whole, as IndexedDB does; `failNextApply` injects one failure.
   */
  function createMemoryStore({ quotaBytes = Infinity } = {}) {
    let records = emptySnapshot();
    let writable = true;
    const size = (value) => JSON.stringify(value).length;
    const commit = (next) => {
      if (!writable) return fail("newer-schema");
      if (size(next) > quotaBytes) return fail("storage-full");
      records = next;
      return { ok: true };
    };
    return {
      kind: "memory",
      async load() {
        const result = loaded(clone(records), { bodies: false });
        if (!result.ok && result.code === "newer-schema") writable = false;
        return result;
      },
      async apply(changes, { epoch } = {}) {
        if (!validChanges(changes)) return fail("invalid-changes");
        if (!sameEpoch(epoch, records.meta[Model.META_KEY])) return fail("stale");
        if (changes.some((change) => !expected(change, records[change.store][change.key]))) return fail("stale");
        const next = clone(records);
        for (const change of changes) {
          if (change.op === "put") next[change.store][change.key] = clone(change.value);
          else delete next[change.store][change.key];
        }
        return commit(next);
      },
      async bodies(ids) {
        const found = {};
        for (const id of ids) if (records.updateBodies[id]) found[id] = clone(records.updateBodies[id]);
        return { ok: true, bodies: found };
      },
      async exportAll() {
        return loaded(clone(records), { bodies: true });
      },
      async replaceAll(snapshot) {
        return commit(clone(fromSnapshot(snapshot)));
      },
      async clear() {
        records = emptySnapshot();
        writable = true;
        return { ok: true };
      },
      async estimate() {
        return { ok: true, usage: size(records), quota: Number.isFinite(quotaBytes) ? quotaBytes : null, persisted: false };
      },
    };
  }

  /* ---------------------------------------------------------- IndexedDB */

  function errorCode(error) {
    const name = error?.name || "";
    if (name === "QuotaExceededError") return "storage-full";
    if (name === "VersionError") return "newer-schema";
    if (name === "SecurityError" || name === "InvalidStateError" || name === "UnknownError") return "storage-unavailable";
    return "storage-error";
  }

  function createIndexedDbStore({ indexedDB = root.indexedDB, name = DB_NAME, storage = root.navigator?.storage } = {}) {
    let opening = null;
    let refused = null;

    function open() {
      if (refused) return Promise.resolve(fail(refused));
      if (!indexedDB) return Promise.resolve(fail("storage-unavailable"));
      if (!opening) {
        opening = new Promise((resolve) => {
          let request;
          try { request = indexedDB.open(name, Model.SCHEMA); } catch (error) { resolve(fail(errorCode(error))); return; }
          request.onupgradeneeded = () => {
            const db = request.result;
            for (const store of Model.STORES) if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
          };
          request.onblocked = () => resolve(fail("storage-unavailable"));
          request.onerror = () => {
            const code = errorCode(request.error);
            if (code === "newer-schema") refused = code;
            resolve(fail(code));
          };
          request.onsuccess = () => {
            const db = request.result;
            // A newer site in another tab wants to upgrade: let it, and stop writing from this one.
            db.onversionchange = () => { db.close(); opening = null; refused = "newer-schema"; };
            resolve({ ok: true, db });
          };
        }).then((result) => {
          if (!result.ok) opening = null;
          return result;
        });
      }
      return opening;
    }

    /** Run `work(transaction)` and resolve when the transaction has committed, or with a failure code when it aborted. */
    async function transact(stores, mode, work) {
      const opened = await open();
      if (!opened.ok) return opened;
      return new Promise((resolve) => {
        let transaction;
        let value;
        try {
          transaction = opened.db.transaction(stores, mode);
          transaction.oncomplete = () => resolve({ ok: true, value });
          transaction.onabort = () => resolve(fail(errorCode(transaction.error)));
          transaction.onerror = (event) => { event.preventDefault?.(); };
          value = work(transaction);
        } catch (error) {
          try { transaction?.abort(); } catch { /* already finished */ }
          resolve(fail(errorCode(error)));
        }
      });
    }

    function readStores(stores) {
      const records = emptySnapshot();
      return transact(stores, "readonly", (transaction) => {
        for (const store of stores) {
          const source = transaction.objectStore(store);
          const keys = source.getAllKeys();
          const values = source.getAll();
          values.onsuccess = () => {
            keys.result.forEach((key, index) => { records[store][key] = values.result[index]; });
          };
        }
      }).then((result) => (result.ok ? { ok: true, records } : result));
    }

    return {
      kind: "indexeddb",
      async load() {
        const read = await readStores(Model.STORES.filter((store) => store !== "updateBodies"));
        if (!read.ok) return read;
        const result = loaded(read.records, { bodies: false });
        if (!result.ok && result.code === "newer-schema") refused = result.code;
        return result;
      },
      async apply(changes, { epoch } = {}) {
        if (!validChanges(changes)) return fail("invalid-changes");
        if (!changes.length) return { ok: true };
        const checkEpoch = epoch !== undefined && epoch !== null;
        const stores = [...new Set([...changes.map((change) => change.store), ...(checkEpoch ? ["meta"] : [])])];
        let stale = false;
        const result = await transact(stores, "readwrite", (transaction) => {
          // Read every record a change expects to replace, inside the same transaction, and write only when all match.
          const checks = changes.filter((change) => Number.isSafeInteger(change.expect)).map((change) => ({ change, store: change.store, key: change.key }));
          if (checkEpoch) checks.push({ change: null, store: "meta", key: Model.META_KEY });
          let pending = checks.length;
          const write = () => {
            for (const change of changes) {
              const store = transaction.objectStore(change.store);
              if (change.op === "put") store.put(change.value, change.key);
              else store.delete(change.key);
            }
          };
          if (!pending) { write(); return; }
          for (const check of checks) {
            const request = transaction.objectStore(check.store).get(check.key);
            request.onsuccess = () => {
              if (stale) return;
              const matches = check.change ? expected(check.change, request.result) : sameEpoch(epoch, request.result);
              if (!matches) { stale = true; transaction.abort(); return; }
              pending -= 1;
              if (pending === 0) write();
            };
          }
        });
        if (stale) return fail("stale");
        return result.ok ? { ok: true } : result;
      },
      async bodies(ids) {
        const found = {};
        const result = await transact(["updateBodies"], "readonly", (transaction) => {
          const store = transaction.objectStore("updateBodies");
          for (const id of ids) {
            const request = store.get(id);
            request.onsuccess = () => { if (request.result !== undefined) found[id] = request.result; };
          }
        });
        return result.ok ? { ok: true, bodies: found } : result;
      },
      async exportAll() {
        const read = await readStores(Model.STORES);
        return read.ok ? loaded(read.records, { bodies: true }) : read;
      },
      async replaceAll(snapshot) {
        const records = fromSnapshot(snapshot);
        const result = await transact(Model.STORES, "readwrite", (transaction) => {
          for (const name of Model.STORES) {
            const store = transaction.objectStore(name);
            store.clear();
            for (const [key, value] of Object.entries(records[name])) store.put(value, key);
          }
        });
        return result.ok ? { ok: true } : result;
      },
      async clear() {
        const result = await transact(Model.STORES, "readwrite", (transaction) => {
          for (const name of Model.STORES) transaction.objectStore(name).clear();
        });
        return result.ok ? { ok: true } : result;
      },
      /** Usage, quota and whether the browser promised not to evict this origin. Never assumed. */
      async estimate() {
        try {
          const estimate = storage?.estimate ? await storage.estimate() : {};
          const persisted = storage?.persisted ? await storage.persisted() : false;
          return { ok: true, usage: estimate.usage ?? null, quota: estimate.quota ?? null, persisted: persisted === true };
        } catch {
          return { ok: true, usage: null, quota: null, persisted: false };
        }
      },
      /** Ask the browser to keep this origin's data. Call after a user action; the answer may be no. */
      async requestPersistence() {
        try {
          return { ok: true, persisted: storage?.persist ? (await storage.persist()) === true : false };
        } catch {
          return { ok: true, persisted: false };
        }
      },
      close() {
        const pending = opening;
        opening = null;
        return pending ? pending.then((result) => { if (result.ok) result.db.close(); }) : Promise.resolve();
      },
    };
  }

  /* -------------------------------------------------------------- marker */

  function readMarker(storage = root.localStorage) {
    try {
      const parsed = JSON.parse(storage.getItem(MARKER_KEY) || "null");
      if (!parsed || typeof parsed !== "object" || typeof parsed.createdAt !== "string") return null;
      return { createdAt: parsed.createdAt, lastBackupAt: typeof parsed.lastBackupAt === "string" ? parsed.lastBackupAt : null, lost: parsed.lost === true };
    } catch {
      return null;
    }
  }

  /** Best effort: a marker that cannot be written only costs the "your data was cleared" explanation. `lost` says the
   *  workspace was started on a device whose data had been cleared and the trainer has not answered that yet. */
  function writeMarker(meta, storage = root.localStorage, { lost = false } = {}) {
    try {
      storage.setItem(MARKER_KEY, JSON.stringify({ createdAt: meta.createdAt, lastBackupAt: meta.lastBackupAt, ...(lost ? { lost: true } : {}) }));
      return true;
    } catch {
      return false;
    }
  }

  const api = Object.freeze({ DB_NAME, MARKER_KEY, RECORD_STORES, createMemoryStore, createIndexedDbStore, readMarker, writeMarker });
  if (node) module.exports = api;
  else root.TauriferStudioStore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
