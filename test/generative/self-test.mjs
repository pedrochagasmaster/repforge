import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync } from "node:fs";
import fc from "fast-check";
import { createHarness, runDraftStoreJourney } from "./model/workout-draft-store.mjs";
import { fnv1a, parseArgs, parameters, PROFILES, SUITE_FILES } from "./run.mjs";
import { runDraftStoreModel } from "./model/draft-store-model.mjs";
import { KNOWN_FAILURES } from "./regressions/draft-store-known-failures.mjs";

test("all property modules are scheduled, not silently orphaned", () => {
  const files = readdirSync(new URL("./properties/", import.meta.url)).filter((f) => f.endsWith(".mjs")).map((f) => f.slice(0, -4)).sort();
  assert.deepEqual([...SUITE_FILES].sort(), files);
});
test("seed zero, exact replay, and exact-SHA CI seeds are deterministic", () => {
  assert.equal(parseArgs([], { REPFORGE_GENERATIVE_SEED: "0" }).seed, 0);
  const sha = "a".repeat(40);
  assert.equal(parseArgs([], { CI_SOURCE_SHA: sha }).seed, fnv1a(sha));
  assert.equal(parseArgs([], { CI_SOURCE_SHA: sha }).seed, parseArgs([], { CI_SOURCE_SHA: sha }).seed);
  assert.equal(parseArgs(["--seed", "0"], {}).seed, 0);
  assert.equal(parseArgs(["--property", "example", "--seed", "42", "--path", "0:1"], {}).path, "0:1");
  for (const args of [["--seed"], ["--seed", "no"], ["--seed", "1.5"], ["--profile", "unknown"], ["--path", "0"], ["--filter", "x", "--property", "x"]]) {
    assert.throws(() => parseArgs(args, {}));
  }
});
test("a failure shrinks and the recorded path replays the minimized counterexample", async () => {
  const property = fc.property(fc.integer({ min: 0, max: 10000 }), (n) => n < 10);
  const result = await fc.check(property, parameters(PROFILES.smoke, 42));
  assert.equal(result.failed, true);
  assert.deepEqual(result.counterexample, [10]);
  assert.ok(result.numShrinks > 0);
  const replay = await fc.check(property, parameters(PROFILES.smoke, result.seed, result.counterexamplePath));
  assert.equal(replay.failed, true);
  assert.deepEqual(replay.counterexample, result.counterexample);
  assert.equal(replay.numShrinks, 0);
});
test("bounded interruptions are failures, not silently successful sampling", async () => {
  const params = parameters({ numRuns: 100, budgetMs: 5 }, 42);
  assert.equal(params.endOnFailure, false);
  assert.equal(params.markInterruptAsFailure, true);
  const result = await fc.check(fc.asyncProperty(fc.integer(), () => new Promise(() => {})), params);
  assert.ok(result.failed && result.interrupted);
});


const save = { type: "save" };
const remove = { type: "remove" };
const reboot = { type: "reboot" };

for (const [point, command] of [
  ["before-canonical-write", save], ["after-canonical-write", save],
  ["before-canonical-remove", remove], ["after-canonical-remove", remove],
]) {
  test(`draft store model reaches ${point} and reconciles`, async () => {
    const h = createHarness();
    try {
      await runDraftStoreJourney(h, [save, { type: "fault", point }, command, reboot,
        { type: "staleSave" }, save, remove, reboot]);
      assert.equal(h.outcomes[2].status, point.startsWith("before") ? "fault-before-canonical" : "fault-after-canonical");
      assert.equal(h.outcomes[3].status, "ok");
      assert.equal(h.faultPoint, null);
    } finally { h.dispose(); }
  });
}

for (const [name, keyPrefix, skipMatches, command, status] of [
  ["save pending checkpoint", "repforge_draft_v1:v2-checkpoint", 0, save, "checkpoint-failed"],
  ["save canonical", "repforge_draft_v1", 1, save, "write-failed"],
  ["save committed checkpoint", "repforge_draft_v1:v2-checkpoint", 1, save, "checkpoint-commit-failed"],
  ["removal pending checkpoint", "repforge_draft_v1:v2-checkpoint", 0, remove, "checkpoint-write"],
  ["removal tombstone", "repforge_draft_v1:v2-checkpoint", 1, remove, "checkpoint-commit-failed"],
]) {
  test(`draft store model reaches quota at ${name}`, async () => {
    const h = createHarness();
    try {
      await runDraftStoreJourney(h, [save, { type: "quota", keyPrefix, skipMatches }, command,
        reboot, save, remove, reboot]);
      assert.equal(h.outcomes[2].status, status);
      assert.equal(h.outcomes[3].status, "ok");
      assert.equal(h.failNext, null);
    } finally { h.dispose(); }
  });
}

test("failed boot repair retains uncertainty until the next successful repair", async () => {
  const h = createHarness();
  try {
    await runDraftStoreJourney(h, [
      { type: "quota", keyPrefix: "repforge_draft_v1", skipMatches: 1 }, save,
      { type: "quota", keyPrefix: "repforge_draft_v1" }, reboot, save, reboot,
    ]);
    assert.equal(h.outcomes[1].status, "write-failed");
    assert.equal(h.outcomes[3].status, "recovery-write-failed");
    assert.equal(h.outcomes[4].status, "checkpoint-conflict");
    assert.equal(h.outcomes[5].status, "ok");
  } finally { h.dispose(); }
});

test("model rejects acknowledged publication loss and stale writer acceptance", async () => {
  const h = createHarness();
  const store = h.DurableState.DraftStore;
  const original = store.compareAndSwapV2;
  try {
    store.compareAndSwapV2 = async () => ({ status: "applied" });
    await assert.rejects(runDraftStoreJourney(h, [save]), /applied save must publish its exact aggregate/);
    h.reset();
    store.compareAndSwapV2 = async options => {
      if (options.expectedRevision === -1) return { status: "applied" };
      return original.call(store, options);
    };
    await assert.rejects(runDraftStoreJourney(h, [save, { type: "staleSave" }]), /stale save returned applied/);
  } finally {
    store.compareAndSwapV2 = original;
    h.dispose();
  }
});

test("model rejects reboot loss and phantom drafts", async () => {
  for (const phantom of [false, true]) {
    const h = createHarness();
    const original = h.DurableState.reconcileV2Checkpoint;
    try {
      h.DurableState.reconcileV2Checkpoint = async () => {
        if (phantom) {
          const raw = h.DurableState.DraftStore.readCanonicalRaw();
          const draft = JSON.parse(raw);
          draft.draftId = "never-proposed";
          h.storage.set(h.DurableState.DRAFT, JSON.stringify(draft));
        } else h.storage.delete(h.DurableState.DRAFT);
        return { status: "ok" };
      };
      await assert.rejects(runDraftStoreJourney(h, [save, reboot]), /I3: reboot lost an acknowledged draft or invented one/);
    } finally {
      h.DurableState.reconcileV2Checkpoint = original;
      h.dispose();
    }
  }
});

// ---- Draft store model search (model/draft-store-model.mjs) ----

const modelSave = { type: "save", tab: 0 };

for (const entry of KNOWN_FAILURES) {
  test(`known draft store defect #${entry.issue} still reproduces: ${entry.title}`, async () => {
    const world = await runDraftStoreModel(entry.commands, { tabs: entry.tabs });
    assert.ok(world.known.some(item => item.entry === entry),
      `the defect no longer reproduces; if production fixed it, delete its KNOWN_FAILURES entry (issue #${entry.issue})`);
    await assert.rejects(runDraftStoreModel(entry.commands, { tabs: entry.tabs, knownFailures: [] }),
      error => [].concat(entry.invariant).some(name => error.message.startsWith(name)));
  });
}

test("draft store model reaches every store fault hook and storage fault kind", async () => {
  const hooks = new Set(), storage = new Set();
  const journeys = [
    ["before-canonical-write", modelSave], ["after-canonical-write", modelSave],
    ["before-canonical-remove", { type: "remove", tab: 0 }], ["after-canonical-remove", { type: "remove", tab: 0 }],
  ].map(([point, command]) => [modelSave, { type: "hook", tab: 0, point }, command]);
  for (const [method, target, mode, skip] of [
    ["set", "checkpoint", "quota", 0], ["set", "draft", "throw", 0], ["set", "checkpoint", "throw", 1],
    ["get", "draft", "corrupt", 0], ["get", "checkpoint", "throw", 0], ["remove", "draft", "throw", 0],
  ]) journeys.push([modelSave, { type: "storageFault", method, target, mode, skip },
    method === "remove" ? { type: "remove", tab: 0 } : modelSave]);
  for (const commands of journeys) {
    const world = await runDraftStoreModel(commands, { tabs: 1 });
    world.coverage.hooks.forEach(hook => hooks.add(hook));
    world.coverage.storage.forEach(hit => hit.startsWith("hit:") && storage.add(hit));
  }
  assert.deepEqual([...hooks].sort(), ["after-canonical-remove", "after-canonical-write",
    "before-canonical-remove", "before-canonical-write"]);
  for (const hit of ["hit:set:repforge_draft_v1:v2-checkpoint:quota", "hit:set:repforge_draft_v1:throw",
    "hit:get:repforge_draft_v1:corrupt", "hit:get:repforge_draft_v1:v2-checkpoint:throw", "hit:remove:repforge_draft_v1:throw"])
    assert.ok(storage.has(hit), `${hit} never fired: ${[...storage].join(", ")}`);
});

test("draft store model stages a save behind an unsettled transaction and a fault-free boot clears every marker", async () => {
  const world = await runDraftStoreModel([modelSave,
    { type: "storageFault", method: "remove", target: "closing", mode: "throw", skip: 0 },
    { type: "finish", tab: 0 }, modelSave, { type: "reboot" }], { tabs: 1 });
  assert.ok(world.coverage.statuses.has("save:applied"));
  assert.ok(world.trace.some(item => item.op === "finish" && item.status === "deferred_pending"));
  assert.deepEqual([...world.platform.bytes.keys()].filter(key => key.includes(":pending:") || key.includes(":closing:")), []);
});

test("draft store model lets exactly one of two same-base saves win under either lock order", async () => {
  for (const schedule of [[0], [1]]) {
    const world = await runDraftStoreModel([modelSave, { type: "refresh", tab: 1 },
      { type: "race", a: modelSave, b: { type: "save", tab: 1 }, schedule }], { tabs: 2 });
    const race = world.trace.filter(item => item.step === 3).map(item => item.status).sort();
    assert.deepEqual(race, ["applied", "stale"]);
    assert.ok(world.platform.locks.grants > 0);
  }
});

// Tab 1 still shows revision 0 of the draft that tab 0 has saved as revision 1. Tab 0 clears it first, and the journal
// or closing-marker fault defers its cleanup; tab 1's finish then finds no draft left to clear.
for (const [name, fault, first] of [
  ["program change", { method: "remove", target: "journal" }, "programChange"],
  ["finish (#906)", { method: "remove", target: "closing" }, "finish"],
]) {
  const journey = [
    { type: "race", a: modelSave, b: { type: "save", tab: 1 }, schedule: [0] }, modelSave,
    { type: "storageFault", mode: "throw", skip: 0, ...fault },
    { type: "race", a: { type: first, tab: 0 }, b: { type: "finish", tab: 1 }, schedule: [0] },
  ];
  test(`draft store model accepts a finish that lands after the other tab's deferred ${name}`, async () => {
    const world = await runDraftStoreModel(journey, { tabs: 2, knownFailures: [] });
    const race = world.trace.filter(item => item.step === 4).map(item => `${item.tab}:${item.op}:${item.status}`).sort();
    assert.deepEqual(race, [`0:${first}:deferred_pending`, "1:finish:committed"]);
  });
  test(`draft store model still rejects a stale finish that lands before the other tab's deferred ${name}`, async () => {
    await assert.rejects(runDraftStoreModel(journey, { tabs: 2, knownFailures: [],
      mutate(tab) {
        const enqueue = tab.api.enqueueStateChange;
        // Report the opposite order: tab 1's finish cleared the draft it was not showing.
        tab.api.enqueueStateChange = async (...args) => {
          const result = await enqueue(...args);
          return tab.id === 1 ? { ...result, revision: 0 } : result;
        };
      } }), /DS6 compare-and-swap: finish cleared a draft that was not the acknowledged one/);
  });
}

async function journalReadRace() {
  const observations = [], outcomes = [];
  let world, failure;
  try {
    await runDraftStoreModel([
      { type: "race", a: { type: "start", tab: 0 }, b: { type: "start", tab: 1 }, schedule: [0] },
      { type: "storageFault", method: "get", target: "journal", mode: "corrupt", skip: 1 },
      { type: "programChange", tab: 0 },
      { type: "legacyWrite" },
      { type: "race", a: { type: "stale", tab: 0, variant: "revision" },
        b: { type: "stale", tab: 1, variant: "revision" }, schedule: [0] },
      { type: "reboot" },
    ], { tabs: 2, knownFailures: [],
      mutate(tab) {
        const enqueue = tab.api.enqueueStateChange;
        tab.api.enqueueStateChange = async (...args) => {
          const result = await enqueue(...args);
          outcomes.push(result);
          return result;
        };
      },
      observe(current, command) {
        world = current;
        observations.push({ step: current.step, command: command.type,
          bytes: new Map(current.platform.bytes), replica: structuredClone(current.platform.replica.get("repforge_v1")),
          trace: structuredClone(current.trace), migrations: structuredClone(current.migrations) });
      },
    });
  } catch (error) { failure = error; }
  return { observations, outcomes, world, failure };
}

test("a corrupt journal read cannot report cleanup settled while the committed journal remains (#944)", async () => {
  const { observations, outcomes, world } = await journalReadRace();
  const change = observations.find(item => item.command === "programChange");
  assert.ok(change, "the program change ran");
  assert.equal(JSON.parse(change.bytes.get("repforge_v1")).programMeta.version, 1);
  assert.equal(change.replica.programMeta.version, 1);
  assert.equal(JSON.parse(change.bytes.get("repforge_draft_v1:v2-checkpoint")).kind, "tombstone");
  assert.equal(change.bytes.has("repforge_draft_v1"), false);
  assert.ok(world.coverage.storage.has("hit:get:repforge_pending_v1::corrupt"), "the intended journal fault fired");
  const journalSurvives = [...change.bytes.keys()].some(key => key.startsWith("repforge_pending_v1:"));
  assert.ok(!journalSurvives || outcomes[0].settled === false,
    `cleanup reported settled while its journal survives: ${JSON.stringify(outcomes[0])}`);
});

test("a committed program change keeps its removed draft removed across reboots (#944)", async () => {
  const { observations, world, failure } = await journalReadRace();
  const legacy = observations.find(item => item.command === "legacyWrite")?.bytes.get("repforge_draft_v1");
  assert.ok(legacy, "the legacy writer ran");
  const race = observations.find(item => item.step === 5);
  assert.deepEqual(race.trace.filter(item => item.step === 5).map(item => item.status), ["stale", "stale"]);
  if (failure) throw failure;
  const boots = observations.filter(item => item.command === "reboot");
  assert.equal(boots.length, 2);
  for (const boot of boots) {
    const draft = boot.bytes.get("repforge_draft_v1");
    assert.notEqual(draft && JSON.parse(draft).draftId, "workout-create-1-0-0");
    assert.equal(JSON.parse(boot.bytes.get("repforge_v1")).programMeta.version, 1);
    assert.equal(boot.replica.programMeta.version, 1);
    const checkpoint = JSON.parse(boot.bytes.get("repforge_draft_v1:v2-checkpoint"));
    assert.ok(checkpoint.kind === "tombstone" || boot.migrations.some(pair => pair.from === legacy && pair.to === draft));
    assert.ok(draft === legacy || [...boot.bytes.values()].some(raw => raw.includes(JSON.stringify(legacy).slice(1, -1))) ||
      boot.migrations.some(pair => pair.from === legacy && pair.to === draft), "legacy bytes were retained or migrated");
  }
  assert.ok(world);
});

test("a surviving committed journal cannot undo its tombstone when legacy bytes appear (#944)", async () => {
  const observations = [];
  const world = await runDraftStoreModel([
    { type: "start", tab: 0 },
    { type: "storageFault", method: "remove", target: "journal", mode: "throw" },
    { type: "programChange", tab: 0 },
    { type: "legacyWrite" },
    { type: "reboot" },
  ], { tabs: 1, knownFailures: [], observe(current, command) {
    observations.push({ command: command.type, bytes: new Map(current.platform.bytes),
      replica: structuredClone(current.platform.replica.get("repforge_v1")) });
  } });
  const change = observations.find(item => item.command === "programChange");
  assert.ok([...change.bytes.keys()].some(key => key.startsWith("repforge_pending_v1:")));
  assert.equal(JSON.parse(change.bytes.get("repforge_draft_v1:v2-checkpoint")).kind, "tombstone");
  const legacy = observations.find(item => item.command === "legacyWrite").bytes.get("repforge_draft_v1");
  const boots = observations.filter(item => item.command === "reboot");
  assert.equal(boots.length, 2);
  for (const boot of boots) {
    assert.equal(JSON.parse(boot.bytes.get("repforge_v1")).programMeta.version, 1);
    assert.equal(boot.replica.programMeta.version, 1);
    const draft = boot.bytes.get("repforge_draft_v1");
    assert.notEqual(draft && JSON.parse(draft).draftId, "workout-create-1-0-0");
    assert.equal(JSON.parse(boot.bytes.get("repforge_draft_v1:v2-checkpoint")).kind, "tombstone");
    assert.ok(draft === legacy || [...boot.bytes.values()].some(raw => raw.includes(JSON.stringify(legacy).slice(1, -1))));
  }
  assert.ok(world.coverage.storage.has("hit:remove:repforge_pending_v1::throw"));
});

// #888: tab 0 finishes (or destructively changes the program of) the acknowledged draft while tab 1, which
// sees no draft, starts one. The lock order [1, 3, 0] lets tab 1's create run after the clear landed and
// before the transaction settled. The create must be refused; the clear then commits on its own.
for (const clear of ["finish", "programChange"]) {
  test(`a draft started in another tab while a ${clear} is settling is refused and the ${clear} commits (#888)`, async () => {
    const world = await runDraftStoreModel([modelSave,
      { type: "race", a: { type: clear, tab: 0 }, b: { type: "start", tab: 1 }, schedule: [1, 3, 0] }],
    { tabs: 2, knownFailures: [] });
    const race = Object.fromEntries(world.trace.filter(item => item.step === 2).map(item => [item.op, item.status]));
    assert.deepEqual(race, { [clear]: "committed", save: "stale" });
    const state = JSON.parse(world.platform.bytes.get("repforge_v1"));
    assert.equal(world.platform.bytes.get("repforge_draft_v1"), undefined);
    if (clear === "finish") assert.deepEqual(state.log.map(row => row.session), ["workout-create-1-0-0"]);
    else assert.equal(state.programMeta.version, 1);
  });
}

// Deep seed 42 (path 216:2:0:2:6:6:8:9:12:15:14:14:9:9:9:9), minimized. Tab 1's finish lands in IndexedDB but its
// local state write throws (`degraded_committed`), and its journal and closing marker are cleared, so tab 0's
// create in the same race is published directly. Nothing is lost: boot keeps the session and the new draft.
test("a draft started while another tab's finish is accepted on one replica is kept beside the saved session", async () => {
  const world = await runDraftStoreModel([{ type: "start", tab: 1 },
    { type: "storageFault", method: "set", target: "state", mode: "throw", skip: 1 },
    { type: "race", a: { type: "start", tab: 0 }, b: { type: "finish", tab: 1 }, schedule: [1, 0] }],
  { tabs: 2, knownFailures: [] });
  const race = Object.fromEntries(world.trace.filter(item => item.step === 3).map(item => [item.op, item.status]));
  assert.deepEqual(race, { save: "applied", finish: "degraded_committed" });
  assert.equal(JSON.parse(world.platform.bytes.get("repforge_draft_v1")).draftId, "workout-create-3-0-0");
  assert.deepEqual(world.platform.replica.get("repforge_v1").log.map(row => row.session), ["workout-create-1-1-0"]);
});

test("draft store model rejects a store that acknowledges without publishing, accepts stale writers, or loses a draft at boot", async () => {
  await assert.rejects(runDraftStoreModel([modelSave, modelSave], { tabs: 1, mutate(tab) {
    const original = tab.api.DraftStore.compareAndSwapV2;
    tab.api.DraftStore.compareAndSwapV2 = async options => options.expectedDraftId ? { status: "applied" } : original.call(tab.api.DraftStore, options);
  } }), /DS2 acknowledged save/);
  await assert.rejects(runDraftStoreModel([modelSave, { type: "stale", tab: 0, variant: "revision" }], { tabs: 1, mutate(tab) {
    const store = tab.api.DraftStore, original = store.compareAndSwapV2;
    store.compareAndSwapV2 = async options => {
      if (options.expectedRevision !== -1) return original.call(store, options);
      store.publishCanonical(options.nextRaw);
      return { status: "applied", raw: options.nextRaw };
    };
  } }), /DS3a refusal|DS6 compare-and-swap/);
  await assert.rejects(runDraftStoreModel([modelSave, { type: "reboot" }], { tabs: 1, mutate(tab) {
    tab.api.reconcileV2Checkpoint = async () => { tab.api.DraftStore.publishCanonical(null); return { status: "ok", raw: null }; };
  } }), /DS7 recovery retention|DS2 acknowledged save/);
  await assert.rejects(runDraftStoreModel([{ type: "legacyWrite" }], { tabs: 1, mutate(tab) {
    const original = tab.api.resolveBootReplicas;
    tab.api.resolveBootReplicas = async (...args) => {
      const result = await original.apply(tab.api, args);
      if (tab.api.DraftStore.readCanonicalRaw()) tab.api.DraftStore.publishCanonical(null);
      return result;
    };
  } }), /DS7 recovery retention/);
});
