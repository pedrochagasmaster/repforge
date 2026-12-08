import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import Client from "../../../trainer-relay.js";
import Contract from "../../../trainer-relay-contract.js";

const serviceOrigin = "https://relay.test";
const link = Contract.formatLink("https://taurifer.test/",
  Contract.base64UrlEncode(new Uint8Array(Contract.LIMITS.recordIdBytes)),
  Contract.base64UrlEncode(new Uint8Array(Contract.LIMITS.keyBytes)));

test("a relay read expires while the response body is stalled", async () => {
  let requestSignal;
  const result = await Client.receive(link, {
    serviceOrigin, timeoutMs: 0,
    async fetch(_url, { signal }) {
      requestSignal = signal;
      return new Response(new ReadableStream());
    },
  });
  assert.deepEqual(result, { ok: false, code: "network" });
  assert.equal(requestSignal.aborted, true);
});

test("caller cancellation stops pending relay work and prevents a new request", async () => {
  const caller = new AbortController();
  let requestSignal, calls = 0;
  const options = {
    serviceOrigin, signal: caller.signal,
    fetch(_url, { signal }) {
      calls++;
      requestSignal = signal;
      return new Promise(() => {});
    },
  };
  const pending = Client.receive(link, options);
  caller.abort();
  assert.deepEqual(await pending, { ok: false, code: "network" });
  assert.equal(requestSignal.aborted, true);
  assert.deepEqual(await Client.receive(link, options), { ok: false, code: "network" });
  assert.equal(calls, 1);
});

test("missing encryption or compression APIs produce structured failures", async () => {
  const source = readFileSync(new URL("../../../trainer-relay.js", import.meta.url), "utf8");
  function browserClient(overrides) {
    const realm = { RepForgeTrainerRelayContract: Contract, Blob, crypto, CompressionStream, DecompressionStream, ...overrides };
    runInNewContext(source, realm);
    return realm.RepForgeTrainerRelay;
  }
  const sealed = await Client.seal("payload");
  assert.equal(sealed.ok, true);
  const withoutCrypto = browserClient({ crypto: undefined });
  assert.equal((await withoutCrypto.seal("payload")).code, "exception");
  assert.equal((await withoutCrypto.open(sealed.record, sealed.key)).code, "exception");
  const withoutStreams = browserClient({ CompressionStream: undefined, DecompressionStream: undefined });
  assert.equal((await withoutStreams.seal("payload")).code, "compression-failed");
  assert.equal((await withoutStreams.open(sealed.record, sealed.key)).code, "decompress-failed");
});

const linkBase = "https://taurifer.test/";
function createdResponse(index = 1) {
  const idBytes = new Uint8Array(Contract.LIMITS.recordIdBytes).fill(index);
  const id = Contract.base64UrlEncode(idBytes);
  const expiresAt = new Date(Date.now() + 3600_000).toISOString();
  return {
    id,
    expiresAt,
    response: () => new Response(JSON.stringify({ id, expiresAt }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }),
  };
}

test("concurrent send() calls with the same payload coalesce into a single upload with CORS-safe headers", async () => {
  let calls = 0;
  let seenHeaders;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const expected = createdResponse(1);
  const fetch = async (_url, init) => {
    calls += 1;
    seenHeaders = init.headers;
    await gate;
    return expected.response();
  };
  const opts = { serviceOrigin, linkBase, fetch };
  const p1 = Client.send("shared-doc-concurrent", opts);
  const p2 = Client.send("shared-doc-concurrent", opts);
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(calls, 1, "identical concurrent sends fire only one HTTP upload");
  assert.deepEqual(r1, r2);
  assert.notEqual(r1, r2, "waiters receive distinct result objects");
  assert.equal(r1.ok, true);
  assert.equal(r1.id, expected.id);
  // Worker CORS preflight allows only Accept and Content-Type.
  assert.deepEqual(Object.keys(seenHeaders).map(h => h.toLowerCase()).sort(), ["accept", "content-type"]);

  // A later send without an attempt token performs a fresh upload.
  const second = createdResponse(2);
  const r3 = await Client.send("shared-doc-concurrent", {
    serviceOrigin, linkBase,
    fetch: async () => { calls += 1; return second.response(); },
  });
  assert.equal(calls, 2);
  assert.equal(r3.ok, true);
  assert.equal(r3.id, second.id);
});

test("send() with an attemptId caches successful uploads across retries and retries after failures", async () => {
  let calls = 0;
  let failOnce = true;
  const created = createdResponse(3);
  const fetch = async () => {
    calls += 1;
    if (failOnce) {
      failOnce = false;
      return new Response("{}", { status: 503 });
    }
    return created.response();
  };
  const opts = { serviceOrigin, linkBase, attemptId: "attempt-retry-1", fetch };
  const first = await Client.send("retry-doc", opts);
  assert.deepEqual(first, { ok: false, code: "service-unavailable" });
  assert.equal(calls, 1);

  const second = await Client.send("retry-doc", opts);
  assert.equal(second.ok, true);
  assert.equal(second.id, created.id);
  assert.equal(calls, 2);

  // Retrying with the same attemptId and payload returns the already-created link without uploading again.
  const third = await Client.send("retry-doc", { ...opts, idempotencyKey: "attempt-retry-1" });
  assert.deepEqual(third, second);
  assert.equal(calls, 2, "successful attempt token is not uploaded a second time");

  // Different payload with the same token does not return the wrong link.
  const fourth = await Client.send("different-doc", opts);
  assert.equal(fourth.ok, true);
  assert.equal(calls, 3);
});

test("aborting one coalesced send() waiter does not cancel another waiter; aborting the last waiter cancels the upload", async () => {
  const c1 = new AbortController();
  const c2 = new AbortController();
  let fetchSignal;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const created = createdResponse(4);
  const opts = {
    serviceOrigin, linkBase,
    fetch: async (_url, { signal }) => {
      fetchSignal = signal;
      await gate;
      return created.response();
    },
  };
  const p1 = Client.send("shared-abort-doc", { ...opts, signal: c1.signal });
  const p2 = Client.send("shared-abort-doc", { ...opts, signal: c2.signal });
  c1.abort();
  assert.deepEqual(await p1, { ok: false, code: "network" });
  release();
  const r2 = await p2;
  assert.equal(r2.ok, true);
  assert.equal(fetchSignal.aborted, false);

  // Sole waiter aborting cancels the underlying request and clears the in-flight slot.
  const c3 = new AbortController();
  let soleSignal;
  let calls = 0;
  let markFetchStarted;
  const fetchStarted = new Promise(resolve => { markFetchStarted = resolve; });
  const pending = Client.send("sole-abort-doc", {
    serviceOrigin, linkBase, signal: c3.signal,
    fetch: (_url, { signal }) => {
      calls += 1;
      soleSignal = signal;
      markFetchStarted();
      return new Promise(() => {});
    },
  });
  await fetchStarted;
  c3.abort();
  assert.deepEqual(await pending, { ok: false, code: "network" });
  assert.equal(soleSignal.aborted, true);
  assert.equal(calls, 1);

  const retry = await Client.send("sole-abort-doc", {
    serviceOrigin, linkBase,
    fetch: async () => { calls += 1; return createdResponse(5).response(); },
  });
  assert.equal(retry.ok, true);
  assert.equal(calls, 2);
});
