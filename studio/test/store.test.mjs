// IndexedDB transaction atomicity and multi-tab referential integrity tests
// (Findings #5 and #21 Part A). Runs in pure Node with a spec-faithful fake IndexedDB.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Model, NOW, Service, Store, clientProgram, fixture, nextId, seededWorkspace, trainingUpdate } from "./fixtures.mjs";

function must(result) {
  assert.equal(result.ok, true, result.code + " " + JSON.stringify(result.issues || []));
  return result;
}

/**
 * Minimal spec-faithful IndexedDB double:
 * - readwrite transactions isolate writes in a staging map and roll back on abort;
 * - a request error dispatches `transaction.onerror` with `defaultPrevented: false` and
 *   automatically aborts the transaction unless `preventDefault()` was called without aborting;
 * - supports `failPut`: an optional `(storeName, key, value) => DOMException | null` fault hook.
 */
function createFakeIndexedDB({ failPut = null } = {}) {
  const databases = new Map();

  function cloneValue(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function makeDomError(name, message = name) {
    const error = new Error(message);
    error.name = name;
    return error;
  }

  function makeRequest(tx, run) {
    const request = { result: undefined, error: null, onsuccess: null, onerror: null };
    tx._pending += 1;
    queueMicrotask(() => {
      if (tx._aborted) {
        tx._settleOne();
        return;
      }
      try {
        request.result = run();
        request.onsuccess?.({ target: request });
      } catch (error) {
        request.error = error;
        const event = {
          target: request,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
        };
        request.onerror?.(event);
        if (!event.defaultPrevented) tx.onerror?.(event);
        if (!event.defaultPrevented && !tx._aborted) {
          tx.error = error;
          tx.abort();
        }
      }
      tx._settleOne();
    });
    return request;
  }

  return {
    open(name, version) {
      const request = { result: null, error: null, onupgradeneeded: null, onblocked: null, onerror: null, onsuccess: null };
      queueMicrotask(() => {
        let state = databases.get(name);
        const upgrading = !state || state.version < version;
        if (!state) {
          state = { version, stores: new Map() };
          databases.set(name, state);
        }
        const db = {
          get objectStoreNames() {
            const names = [...state.stores.keys()];
            return { contains: (storeName) => names.includes(storeName) };
          },
          close() {},
          onversionchange: null,
          createObjectStore(storeName) {
            if (!state.stores.has(storeName)) state.stores.set(storeName, new Map());
          },
          transaction(storeNames, mode = "readonly") {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            const working = new Map();
            for (const storeName of names) {
              const live = state.stores.get(storeName);
              if (!live) throw makeDomError("NotFoundError", `Missing store ${storeName}`);
              const copy = new Map();
              for (const [k, v] of live.entries()) copy.set(k, cloneValue(v));
              working.set(storeName, copy);
            }
            const tx = {
              error: null,
              oncomplete: null,
              onabort: null,
              onerror: null,
              _pending: 0,
              _aborted: false,
              _finished: false,
              _open: true,
              abort() {
                if (this._aborted || this._finished) return;
                this._aborted = true;
                this._finished = true;
                queueMicrotask(() => this.onabort?.({ target: this }));
              },
              _settleOne() {
                this._pending -= 1;
                if (this._pending === 0 && !this._aborted && !this._finished) {
                  this._finished = true;
                  if (mode === "readwrite") {
                    for (const [storeName, copy] of working.entries()) state.stores.set(storeName, copy);
                  }
                  queueMicrotask(() => this.oncomplete?.({ target: this }));
                }
              },
              objectStore(storeName) {
                const map = working.get(storeName);
                if (!map) throw makeDomError("NotFoundError", `Store ${storeName} not in transaction`);
                return {
                  get: (key) => makeRequest(tx, () => cloneValue(map.get(key))),
                  getAllKeys: () => makeRequest(tx, () => [...map.keys()]),
                  getAll: () => makeRequest(tx, () => [...map.values()].map(cloneValue)),
                  clear: () => makeRequest(tx, () => { map.clear(); }),
                  delete: (key) => makeRequest(tx, () => { map.delete(key); }),
                  put: (value, key) => makeRequest(tx, () => {
                    const fault = failPut?.(storeName, key, value);
                    if (fault) throw fault;
                    map.set(key, cloneValue(value));
                    return key;
                  }),
                };
              },
            };
            queueMicrotask(() => {
              tx._open = false;
              if (tx._pending === 0 && !tx._aborted && !tx._finished) {
                tx._finished = true;
                if (mode === "readwrite") {
                  for (const [storeName, copy] of working.entries()) state.stores.set(storeName, copy);
                }
                tx.oncomplete?.({ target: tx });
              }
            });
            return tx;
          },
        };
        request.result = db;
        if (upgrading) {
          state.version = version;
          request.onupgradeneeded?.({ target: request });
        }
        request.onsuccess?.({ target: request });
      });
      return request;
    },
  };
}

describe("IndexedDB transaction atomicity (Finding #5)", () => {
  test("a failed write after clear() in replaceAll aborts the transaction and preserves prior data", async () => {
    let fail = false;
    const indexedDB = createFakeIndexedDB({
      failPut(storeName) {
        if (fail && storeName === "clients") {
          const error = new Error("Simulated quota exceeded");
          error.name = "QuotaExceededError";
          return error;
        }
        return null;
      },
    });
    const store = Store.createIndexedDbStore({ indexedDB, name: "studio-atomic-test" });
    const { workspace, clients, options } = seededWorkspace();
    const originalSnapshot = { ...workspace, updateBodies: {} };
    assert.deepEqual(await store.replaceAll(originalSnapshot), { ok: true });
    const before = JSON.stringify(must(await store.exportAll()).workspace);

    // Replace with a snapshot whose clients write fails AFTER clear() already ran on every store.
    const replacement = must(Model.addClient(workspace, { id: "client-extra", name: "Nova", now: NOW })).workspace;
    fail = true;
    const failed = await store.replaceAll({ ...replacement, updateBodies: {} });
    assert.deepEqual(failed, { ok: false, code: "storage-full" });

    fail = false;
    const after = must(await store.exportAll()).workspace;
    assert.equal(JSON.stringify(after), before, "clear() must be rolled back when a subsequent put() fails");
    assert.equal(Model.validateSnapshot(after, options).ok, true);
    assert.ok(after.clients[clients[0]]);
    await store.close();
  });
});

describe("multi-tab client deletion vs concurrent update/handoff races (Finding #21 Part A)", () => {
  for (const kind of ["memory", "indexeddb"]) {
    test(`${kind}: stale update/handoff after client deletion is refused and concurrent update before deletion is cleaned up atomically`, async () => {
      const makeStore = () => (kind === "memory"
        ? Store.createMemoryStore()
        : Store.createIndexedDbStore({ indexedDB: createFakeIndexedDB(), name: "studio-race-" + nextId("db") }));
      const { options } = fixture();

      // Race 1: Tab 1 deletes client FIRST; stale Tab 2 concurrently writes an update and a handoff for that client.
      {
        const store = makeStore();
        const tab1 = must(await Service.open({ store, setupOptions: options, now: () => NOW, newId: () => nextId("t1") })).studio;
        const c1 = must(await tab1.addClient({ name: "Bruno Lima" })).id;
        const p1 = must(await tab1.saveProgram({
          name: "P1",
          definition: fixture().document.program.definition,
          customExercises: [],
          settings: fixture().document.settings,
          language: fixture().document.language,
        })).id;
        must(await tab1.assignProgram({ clientId: c1, programId: p1 }));
        const builtHandoff = must(Model.buildHandoff(tab1.workspace, { clientId: c1 }, options));
        const hnd = Model.recordHandoff(tab1.workspace, {
          id: nextId("hnd"), clientId: c1, programId: builtHandoff.programId, document: builtHandoff.encoded.value,
          sent: { id: "AAAAAAAAAAAAAAAAAAAAAA", expiresAt: "2026-12-05T12:00:00.000Z" }, now: NOW,
        });
        must(await store.apply(hnd.changes, { epoch: tab1.workspace.meta.epoch }));
        must(await tab1.reload());
        const tab2 = must(await Service.open({ store, setupOptions: options, now: () => NOW, newId: () => nextId("t2") })).studio;
        const program = clientProgram(tab2.workspace, c1);
        const updateDoc = trainingUpdate({ program }).value;

        must(await tab1.removeClient({ id: c1 }));

        // Tab 2 tries to receive an update matching deleted client c1 directly through the store.
        const updateCmd = Model.receiveUpdate(tab2.workspace, { id: nextId("upd"), document: updateDoc, now: NOW }, options);
        assert.equal(updateCmd.ok, true);
        assert.equal(updateCmd.clientId, c1);
        const appliedUpdate = await store.apply(updateCmd.changes, { epoch: tab2.workspace.meta.epoch });
        assert.deepEqual(appliedUpdate, { ok: false, code: "stale" });

        // Tab 2 also tries to record a handoff for deleted client c1.
        const built = must(Model.buildHandoff(tab2.workspace, { clientId: c1 }, options));
        const handoffCmd = Model.recordHandoff(tab2.workspace, {
          id: nextId("hnd"), clientId: c1, programId: built.programId, document: built.encoded.value,
          sent: { id: "BBBBBBBBBBBBBBBBBBBBBA", expiresAt: "2026-12-05T12:00:00.000Z" }, now: NOW,
        });
        assert.equal(handoffCmd.ok, true);
        const appliedHandoff = await store.apply(handoffCmd.changes, { epoch: tab2.workspace.meta.epoch });
        assert.deepEqual(appliedHandoff, { ok: false, code: "stale" });

        // Reloading / booting must succeed cleanly with no dangling updates or handoffs.
        const rebooted = await Service.open({ store, setupOptions: options });
        assert.equal(rebooted.ok, true, rebooted.code + " " + JSON.stringify(rebooted.issues || []));
        assert.deepEqual(rebooted.studio.workspace.updates, {});
        assert.deepEqual(rebooted.studio.workspace.handoffs, {});
        await store.close?.();
      }

      // Race 2: Tab 2 writes update (and handoff) for client c1 FIRST; stale Tab 1 concurrently removes c1.
      {
        const store = makeStore();
        const tab1 = must(await Service.open({ store, setupOptions: options, now: () => NOW, newId: () => nextId("t1") })).studio;
        const c1 = must(await tab1.addClient({ name: "Bruno Lima" })).id;
        const c2 = must(await tab1.addClient({ name: "Carla Dias" })).id;
        const p1 = must(await tab1.saveProgram({
          name: "P1",
          definition: fixture().document.program.definition,
          customExercises: [],
          settings: fixture().document.settings,
          language: fixture().document.language,
        })).id;
        must(await tab1.assignProgram({ clientId: c1, programId: p1 }));
        const builtHandoff = must(Model.buildHandoff(tab1.workspace, { clientId: c1 }, options));
        const hnd = Model.recordHandoff(tab1.workspace, {
          id: nextId("hnd"), clientId: c1, programId: builtHandoff.programId, document: builtHandoff.encoded.value,
          sent: { id: "CCCCCCCCCCCCCCCCCCCCCA", expiresAt: "2026-12-05T12:00:00.000Z" }, now: NOW,
        });
        must(await store.apply(hnd.changes, { epoch: tab1.workspace.meta.epoch }));
        must(await tab1.reload());
        const tab2 = must(await Service.open({ store, setupOptions: options, now: () => NOW, newId: () => nextId("t2") })).studio;

        const program = clientProgram(tab2.workspace, c1);
        const updateDoc = trainingUpdate({ program }).value;
        const updateCmd = Model.receiveUpdate(tab2.workspace, { id: nextId("upd"), document: updateDoc, now: NOW }, options);
        assert.equal(updateCmd.ok, true);
        assert.equal(updateCmd.clientId, c1);
        must(await store.apply(updateCmd.changes, { epoch: tab2.workspace.meta.epoch }));

        // Also store an ambiguous update whose candidates include c1 and c2.
        const ambigId = nextId("amb");
        must(await store.apply([{
          op: "put", store: "updates", key: ambigId, expect: 0,
          value: { ...updateCmd.workspace.updates[updateCmd.id], id: ambigId, rev: 1, clientId: null, match: "ambiguous", candidates: [c1, c2] },
        }, {
          op: "put", store: "updateBodies", key: ambigId, value: updateDoc,
        }], { epoch: tab2.workspace.meta.epoch }));

        // Tab 1 (still holding the pre-update workspace) deletes c1.
        must(await tab1.removeClient({ id: c1 }));

        // Booting must succeed, c1's update + body are gone, and c1 is removed from ambigId's candidates.
        const rebooted = await Service.open({ store, setupOptions: options });
        assert.equal(rebooted.ok, true, rebooted.code + " " + JSON.stringify(rebooted.issues || []));
        assert.equal(rebooted.studio.workspace.updates[updateCmd.id], undefined);
        assert.deepEqual(rebooted.studio.workspace.updates[ambigId].candidates, [c2]);
        const exported = must(await store.exportAll()).workspace;
        assert.equal(Model.validateSnapshot(exported, options).ok, true);
        assert.equal(exported.updateBodies[updateCmd.id], undefined);
        await store.close?.();
      }
    });
  }
});
