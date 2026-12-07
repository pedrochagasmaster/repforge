/**
 * Put durable state into a page's two replicas (`localStorage` and IndexedDB `kv`) and read it back, for suites that
 * start a journey from a fixture. The work runs inside the page, so each function is called from Node with the page
 * and plain data; names come from `storage-names.mjs`, and nothing here can close over a Node variable.
 *
 *   await seedDurableState(page, state);                                   // both replicas, then the suite reloads or reads
 *   await seedDurableState(page, state, { removeKeys: [DRAFT_KEY] });      // and drop these localStorage keys
 *   await seedDurableState(page, state, { replicas: "idb" });              // only IndexedDB (a replica made to disagree)
 *   await mutateDurableState(page, "s.log = []; s.settings.unit = 'kg';"); // read, change inside the page, write back
 *   const { local, idb } = await readDurableReplicas(page);
 *
 * seedDurableState(page, state, options)
 *   state       the value stored under `key`; localStorage holds `JSON.stringify(state)`, IndexedDB the object itself.
 *   replicas    "both" (default) | "local" | "idb". Only the named replicas are written.
 *   key         the storage key (default: the app state key).
 *   removeKeys  localStorage keys removed after the state is written to localStorage and before IndexedDB is opened
 *               (a draft or setup-draft key the fixture must not inherit).
 *   The call returns once the IndexedDB transaction has completed (`oncomplete`, not the request's `onsuccess`) and the
 *   connection is closed, so a reload that follows never races the write. An absent `kv` store is created, as on a
 *   device that has never booted; an existing database is opened as it is, at version 1.
 *
 * mutateDurableState(page, source, options)
 *   source      the body of a function of `(s, w)`: `s` is the parsed localStorage state (`{}` when none) and `w` is the
 *               page's `window`. The body changes `s` in place; the changed `s` is then written like `seedDurableState`.
 *   options     replicas, key, removeKeys as above.
 *
 * readDurableReplicas(page, options) -> { local, idb }
 *   local       the parsed localStorage value, or null.
 *   idb         the IndexedDB value (a stored object), or null.
 *   key         the storage key (default: the app state key).
 *   onError     "throw" (default) rejects when IndexedDB cannot be opened or read; "null" reports idb as null instead.
 */
import { DB_NAME, HISTORY_EDIT_DRAFT_KEY, INSTALLED_EDITOR_DRAFT_KEY, STATE_KEY, STORE_NAME } from "./storage-names.mjs";

const REPLICAS = new Set(["both", "local", "idb"]);
const TRANSIENT_DRAFT_KEYS = [INSTALLED_EDITOR_DRAFT_KEY, HISTORY_EDIT_DRAFT_KEY];

function checkOptions({ replicas = "both", key = STATE_KEY, removeKeys = [] }) {
  if (!REPLICAS.has(replicas)) throw new Error(`seed-state: replicas must be "both", "local" or "idb", not ${JSON.stringify(replicas)}`);
  if (!Array.isArray(removeKeys)) throw new Error("seed-state: removeKeys must be an array of localStorage keys");
  return { replicas, key, removeKeys };
}

export async function seedDurableState(page, state, options = {}) {
  const { replicas, key, removeKeys } = checkOptions(options);
  await page.evaluate(writeInPage, { replicas, key, removeKeys, transientDraftKeys: TRANSIENT_DRAFT_KEYS, state, source: null, dbName: DB_NAME, storeName: STORE_NAME });
}

export async function mutateDurableState(page, source, options = {}) {
  if (typeof source !== "string") throw new Error("mutateDurableState: source is the string body of a function of (s, w)");
  const { replicas, key, removeKeys } = checkOptions(options);
  await page.evaluate(writeInPage, { replicas, key, removeKeys, transientDraftKeys: [], state: null, source, dbName: DB_NAME, storeName: STORE_NAME });
}

export async function readDurableReplicas(page, { key = STATE_KEY, onError = "throw" } = {}) {
  if (onError !== "throw" && onError !== "null") throw new Error(`readDurableReplicas: onError must be "throw" or "null", not ${JSON.stringify(onError)}`);
  return page.evaluate(readInPage, { key, onError, dbName: DB_NAME, storeName: STORE_NAME });
}

async function writeInPage({ replicas, key, removeKeys, transientDraftKeys, state, source, dbName, storeName }) {
  let value = state;
  if (source !== null) {
    value = JSON.parse(localStorage.getItem(key) || "{}");
    // eslint-disable-next-line no-new-func
    new Function("s", "w", source)(value, window);
  }
  if (replicas !== "idb") localStorage.setItem(key, JSON.stringify(value));
  for (const removed of removeKeys) {
    localStorage.removeItem(removed);
    try { sessionStorage.removeItem(removed); } catch {}
  }
  if (source === null && Array.isArray(transientDraftKeys)) {
    for (const draftKey of transientDraftKeys) {
      localStorage.removeItem(draftKey);
      try { sessionStorage.removeItem(draftKey); } catch {}
    }
  }
  if (replicas === "local") return;
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}

async function readInPage({ key, onError, dbName, storeName }) {
  const raw = localStorage.getItem(key);
  const local = raw ? JSON.parse(raw) : null;
  const lenient = onError === "null";
  const idb = await new Promise((resolve, reject) => {
    const fail = (error) => (lenient ? resolve(null) : reject(error));
    const request = indexedDB.open(dbName, 1);
    request.onerror = () => fail(request.error);
    request.onsuccess = () => {
      const db = request.result;
      let get;
      try {
        get = db.transaction(storeName, "readonly").objectStore(storeName).get(key);
      } catch (error) {
        db.close();
        fail(error);
        return;
      }
      get.onsuccess = () => { db.close(); resolve(get.result ?? null); };
      get.onerror = () => { const error = get.error; db.close(); fail(error); };
    };
  });
  return { local, idb };
}
