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
