/**
 * Hold a production Web Lock from a page, to force an ordering: a write that needs the lock queues behind the hold
 * until the suite releases it. Run in the page, called from Node with the page and the lock name (`STATE_WRITE_LOCK`
 * and `DRAFT_WRITE_LOCK` from `storage-names.mjs`; `"install-transfer"` is owned by install-transfer.js).
 *
 *   const lock = await holdLock(page, STATE_WRITE_LOCK);    // returns once the lock is actually granted to the page
 *   await waitForPendingLocks(otherPage, STATE_WRITE_LOCK); // a request is now queued behind it
 *   await lock.release();                                   // free it, and wait until the page has let go
 *   await releaseLock(page, STATE_WRITE_LOCK);              // the same, for a suite that did not keep the handle
 *
 * holdLock(page, name, { mode })
 *   mode      "exclusive" (default) or "shared", as for `navigator.locks.request`.
 *   release() ends the hold. It resolves once the page's request has settled (the lock is free); calling it again, or
 *   after the page has navigated away (and so dropped the lock), does nothing. A page that closes while holding gives
 *   the lock up with it.
 *   A hold is recorded on the page under `window.__testHeldLocks`; several locks can be held on one page.
 *
 * releaseLock(page, name)
 *   Releases the hold `holdLock(page, name)` made on this page most recently (the one under that name), as `release()`
 *   does. Nothing happens when the page holds nothing under that name.
 *
 * waitForPendingLocks(page, name, { atLeast = 1, timeout = 10000 })
 *   Polls `navigator.locks.query()` until at least `atLeast` requests for `name` are queued. Pass any page of the origin.
 * waitForNoPendingLocks(page, name, { timeout = 10000 })
 *   Polls until no request for `name` is queued.
 */
const MODES = new Set(["exclusive", "shared"]);

export async function holdLock(page, name, { mode = "exclusive" } = {}) {
  if (typeof name !== "string" || !name) throw new Error("holdLock: the lock name is required");
  if (!MODES.has(mode)) throw new Error(`holdLock: mode must be "exclusive" or "shared", not ${JSON.stringify(mode)}`);
  const id = await page.evaluate(({ name, mode }) => {
    const registry = (window.__testHeldLocks ??= { next: 0, byName: {} });
    const id = ++registry.next;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const entry = (registry[id] = { held: false, release, done: null });
    registry.byName[name] = id;
    entry.done = navigator.locks.request(name, { mode }, async () => {
      entry.held = true;
      await gate;
    });
    return id;
  }, { name, mode });
  await page.waitForFunction((held) => window.__testHeldLocks?.[held]?.held === true, id);
  return { release: () => releaseHeld(page, { id }) };
}

export function releaseLock(page, name) {
  if (typeof name !== "string" || !name) throw new Error("releaseLock: the lock name is required");
  return releaseHeld(page, { name });
}

function releaseHeld(page, { id, name }) {
  return page.evaluate(async ({ id, name }) => {
    const registry = window.__testHeldLocks;
    const held = id ?? registry?.byName?.[name];
    const entry = registry?.[held];
    if (!entry) return;
    delete registry[held];
    for (const [heldName, heldId] of Object.entries(registry.byName)) if (heldId === held) delete registry.byName[heldName];
    entry.release();
    await entry.done;
  }, { id, name });
}

// browser.mjs imports the browser driver, which the pure-Node lane does not install: load it when a wait needs it.
const pollInPage = async (...args) => (await import("../browser.mjs")).waitForAsyncCondition(...args);

export function waitForPendingLocks(page, name, { atLeast = 1, timeout = 10000 } = {}) {
  return pollInPage(
    page,
    async ({ name, atLeast }) => (await navigator.locks.query()).pending.filter((lock) => lock.name === name).length >= atLeast,
    { name, atLeast },
    { timeout },
  );
}

export function waitForNoPendingLocks(page, name, { timeout = 10000 } = {}) {
  return pollInPage(
    page,
    async (lockName) => (await navigator.locks.query()).pending.filter((lock) => lock.name === lockName).length === 0,
    name,
    { timeout },
  );
}
