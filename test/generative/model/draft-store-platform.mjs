/**
 * The fake browser platform for the DraftV2 store model search.
 *
 * One platform is one device: a Map of localStorage bytes, a Map of IndexedDB
 * values, a Web Locks manager and a clock, all shared by every tab. A tab is a
 * fresh evaluation of the production `durable-state.js` source with its own
 * module state (persistence head, journal writer id, write queue) bound to the
 * shared platform. A reboot drops every tab and opens new ones over the same
 * bytes. Nothing here reimplements the store: the tabs run the shipped code.
 *
 * Faults:
 *   storage faults   `armStorageFault({ method, key | prefix, mode, skip })`:
 *                    method "get" | "set" | "remove"; mode "throw" (a generic
 *                    storage error), "quota" (QuotaExceededError) or "corrupt"
 *                    (a read returns garbage bytes instead of the stored ones;
 *                    the stored bytes stay intact). `skip` lets that many
 *                    matching calls through first. A fault fires once.
 *   quota            the storage refuses a write that would take the total
 *                    size above `quota` code units (key plus value). That is
 *                    Chromium's count: two bytes a character. With
 *                    `local.webkit` set, `quota` is bytes and counts as WebKit
 *                    does: one a character, or two for the whole of any string
 *                    that holds a character above U+00FF.
 *   replica.refuse   when set, an IndexedDB put whose key it accepts fails.
 *   store hook       each tab exposes `tab.checkFault(point)` for host injection
 *                    as `workoutDraftFault`; `tab.armHook(point)` makes the next
 *                    call with that point report a fault.
 *
 * Locks: requests queue per lock name. Nothing is granted on request; the
 * caller drives `settle()`, which drains all microtasks, then grants one
 * grantable request picked by its `choose` function, and repeats until every
 * awaited operation has finished. Only the oldest waiting request of each tab
 * is grantable for a name (requests from one tab keep their order), so the
 * schedule explores exactly the cross-tab arrival orders a browser allows.
 * A settle that finds work outstanding but nothing grantable reports a
 * deadlock instead of hanging.
 */
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const StateSchema = require("../../../state-schema.js");
const WorkoutDraft = require("../../../workout-draft.js");

const source = new URL("../../../durable-state.js", import.meta.url);
const loadDurableState = compileFunction(readFileSync(source, "utf8"), [
  "module", "localStorage", "navigator", "indexedDB", "globalThis", "console",
], { filename: source.pathname });

export const CORRUPT_READ = "{injected corrupt read";
const macrotask = () => new Promise(resolve => setImmediate(resolve));

function storagePlatform(bytes) {
  const platform = { fault: null, hits: [], quota: 256 * 1024, webkit: false };
  const size = text => platform.webkit && /[^\u0000-\u00ff]/.test(text) ? text.length * 2 : text.length;
  function inject(method, key) {
    const fault = platform.fault;
    if (!fault || fault.method !== method) return undefined;
    if (fault.key !== undefined ? fault.key !== key : !key.startsWith(fault.prefix)) return undefined;
    if (fault.skip > 0) { fault.skip--; return undefined; }
    platform.fault = null;
    platform.hits.push({ ...fault, firedOn: key });
    if (fault.mode === "corrupt") return CORRUPT_READ;
    if (fault.mode === "quota") throw new DOMException("Injected quota", "QuotaExceededError");
    throw new Error(`Injected ${method} failure for ${key}`);
  }
  const used = except => [...bytes].reduce((total, [key, raw]) =>
    key === except ? total : total + size(key) + size(raw), 0);
  platform.used = () => used(null);
  platform.storage = {
    get length() { return bytes.size; },
    key(index) { return [...bytes.keys()][index] ?? null; },
    getItem(key) {
      key = String(key);
      const injected = inject("get", key);
      return injected ?? bytes.get(key) ?? null;
    },
    setItem(key, value) {
      key = String(key); value = String(value);
      inject("set", key);
      if (used(key) + size(key) + size(value) > platform.quota)
        throw new DOMException("Storage capacity exceeded", "QuotaExceededError");
      bytes.set(key, value);
    },
    removeItem(key) {
      key = String(key);
      inject("remove", key);
      bytes.delete(key);
    },
  };
  return platform;
}

function lockManager() {
  const held = new Set();
  const waiting = [];
  let order = 0;
  const manager = {
    waiting,
    grants: 0,
    forTab(tab) {
      return {
        request(name, ...rest) {
          const callback = rest.at(-1);
          return new Promise((resolve, reject) => {
            waiting.push({ name, tab, order: order++, callback, resolve, reject });
          });
        },
      };
    },
    grantable() {
      const seen = new Set();
      return waiting.filter(entry => {
        if (held.has(entry.name)) return false;
        const lane = `${entry.name}\u0000${entry.tab}`;
        if (seen.has(lane)) return false;
        seen.add(lane);
        return true;
      });
    },
    grant(entry) {
      waiting.splice(waiting.indexOf(entry), 1);
      held.add(entry.name);
      manager.grants++;
      Promise.resolve()
        .then(() => entry.callback({ name: entry.name, mode: "exclusive" }))
        .then(entry.resolve, entry.reject)
        .finally(() => held.delete(entry.name));
    },
    // A rebooted device has no lock holders or queued requests.
    drop() { waiting.length = 0; held.clear(); },
  };
  return manager;
}

function replicaPlatform(replica) {
  const later = callback => queueMicrotask(callback);
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    close() {},
    transaction() {
      const transaction = {
        objectStore: () => ({
          get(key) {
            const request = { result: undefined };
            later(() => { request.result = structuredClone(replica.get(key)); request.onsuccess?.(); });
            return request;
          },
          put(value, key) {
            if (replica.refuse?.(key)) throw new Error("Injected IndexedDB write failure");
            const copy = structuredClone(value);
            later(() => { replica.set(key, copy); transaction.oncomplete?.(); });
          },
          delete(key) {
            later(() => { replica.delete(key); transaction.oncomplete?.(); });
          },
        }),
      };
      return transaction;
    },
  };
  return {
    open() {
      const request = { result: db };
      later(() => request.onsuccess?.());
      return request;
    },
  };
}

/**
 * `createPlatform({ epoch })` returns one device. `openTab(host)` evaluates a
 * fresh production module for a new tab and configures it with `host(api)`.
 */
export function createPlatform({ epoch = Date.UTC(2026, 8, 12, 10) } = {}) {
  const bytes = new Map();
  const replica = new Map();
  const local = storagePlatform(bytes);
  const indexedDB = replicaPlatform(replica);
  const locks = lockManager();
  let ids = 0, tabs = 0, now = epoch;
  const clock = { timeOrigin: epoch, now: () => now - epoch };
  const platform = {
    bytes, replica, local, locks,
    tick(milliseconds) { now += milliseconds; },
    timestamp() { return new Date(now).toISOString(); },
    armStorageFault(fault) { local.fault = { skip: 0, ...fault }; },
    disarmStorageFault() { const fault = local.fault; local.fault = null; return fault; },
    openTab(configure) {
      const module = { exports: {} };
      const tab = { id: tabs++, hook: null, hookHits: [], logs: [] };
      // The module reports storage failures on the console; keep them with the tab.
      const sink = level => (...args) => { tab.logs.push({ level, message: args.map(String).join(" ").slice(0, 300) }); };
      const quiet = { log: sink("log"), info: sink("info"), warn: sink("warn"), error: sink("error"), debug: sink("debug") };
      tab.armHook = point => { tab.hook = point; };
      tab.checkFault = point => {
        if (tab.hook !== point) return false;
        tab.hook = null;
        tab.hookHits.push(point);
        return true;
      };
      const navigator = { locks: locks.forTab(tab.id) };
      loadDurableState(module, local.storage, navigator, indexedDB, {
        navigator,
        RepForgeStateSchema: StateSchema,
        RepForgeWorkoutDraft: WorkoutDraft,
        performance: clock,
        crypto: { randomUUID: () => `id-${String(++ids).padStart(6, "0")}` },
      }, quiet);
      tab.api = module.exports;
      configure?.(tab);
      return tab;
    },
    reboot() { locks.drop(); },
    /**
     * Run `operations` (functions returning promises) concurrently and drive
     * the lock schedule until all settle. `choose(n)` picks which of `n`
     * grantable requests goes next. Returns each operation's settlement.
     */
    async settle(operations, choose = () => 0) {
      const results = operations.map(() => null);
      let open = operations.length;
      operations.forEach((operation, index) => {
        Promise.resolve().then(operation).then(
          value => { results[index] = { status: "fulfilled", value }; open--; },
          reason => { results[index] = { status: "rejected", reason }; open--; });
      });
      for (;;) {
        await macrotask();
        if (!open && !locks.waiting.length) return results;
        const grantable = locks.grantable();
        if (grantable.length) {
          const pick = grantable.length === 1 ? 0 : choose(grantable.length) % grantable.length;
          locks.grant(grantable[pick]);
          continue;
        }
        if (!open) return results;
        throw new Error(`deadlock: ${open} operation(s) wait on ${JSON.stringify(locks.waiting.map(entry => entry.name))}`);
      }
    },
  };
  return platform;
}
