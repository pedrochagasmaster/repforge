/**
 * Known production defects that the DraftV2 store model search reproduces.
 *
 * Each entry names its GitHub issue, the invariant it breaks, the minimized
 * command list that reproduces it, and `matches(evidence)`: an exact
 * description of the defect's evidence. While an entry is listed, the model
 * records a matching violation in `world.known` instead of failing, so the
 * scheduled lane stays green, and keeps failing on every other violation of the
 * same invariant. `test/generative/self-test.mjs` replays each `commands` list
 * and requires the defect to still reproduce: once production is fixed that
 * test goes red, and the entry is deleted.
 *
 * Entries never cover a model mistake; those are fixed in the model.
 */
export const KNOWN_FAILURES = [
  {
    issue: 890,
    invariant: "DS3b rejected transaction",
    title: "a rejected transaction reports settled although its compensation write failed",
    tabs: 1,
    commands: [
      { type: "start", tab: 0 }, { type: "corruptStored", target: "checkpoint" },
      { type: "storageFault", method: "set", target: "state", mode: "throw", skip: 1 },
      { type: "programChange", tab: 0 },
    ],
    matches: evidence => evidence.compensationFailedReportedSettled,
  },
  {
    issue: 888,
    invariant: "DS6 compare-and-swap",
    title: "a create staged during another tab's finish replaces the acknowledged draft, which is lost",
    tabs: 2,
    commands: [
      { type: "save", tab: 0 },
      { type: "race", a: { type: "finish", tab: 0 }, b: { type: "save", tab: 1 }, schedule: [1, 3, 0] },
    ],
    // A staged create from a tab that saw no draft was applied while the
    // other tab's finish or program change of the acknowledged draft did not commit.
    matches: evidence => evidence.createApplied && evidence.concurrentClearOfAck,
  },
  {
    issue: 889,
    invariant: "DS3b rejected transaction",
    title: "a rejected finish reports settled but leaves a pending-removal checkpoint when the canonical removal throws",
    tabs: 1,
    commands: [
      { type: "save", tab: 0 }, { type: "legacyWrite" },
      { type: "storageFault", method: "remove", target: "draft", mode: "throw", skip: 0 },
      { type: "finish", tab: 0 },
    ],
    matches: evidence => evidence.pendingRemovalLeft,
  },
  {
    issue: 885,
    // Replayed at boot, the same rollback republishes a draft the model never saw acknowledged again.
    invariant: ["DS4 no resurrection", "DS2 acknowledged save"],
    title: "a rejected destructive transaction from a stale tab republishes a removed draft over foreign bytes",
    tabs: 2,
    commands: [
      { type: "start", tab: 0 }, { type: "programChange", tab: 1 }, { type: "legacyWrite" }, { type: "finish", tab: 0 },
    ],
    // The checkpoint was that draft's tombstone, the canonical bytes were
    // foreign, and a rejected finish or program change captured the draft.
    matches: evidence => evidence.tombstoneBefore && evidence.foreignBefore && evidence.rejectedTransactionOf,
  },
  {
    issue: 886,
    // The refused save later becomes canonical when the sidecar is promoted.
    invariant: ["DS3a refusal", "DS3b rejected transaction", "DS2 acknowledged save"],
    title: "a staged save reports stale after its sidecar write landed when the sidecar read-back throws",
    tabs: 1,
    commands: [
      { type: "save", tab: 0 },
      { type: "storageFault", method: "set", target: "closing", mode: "throw", skip: 0 },
      { type: "programChange", tab: 0 },
      { type: "storageFault", method: "get", target: "sidecar", mode: "throw", skip: 0 },
      { type: "save", tab: 0 },
    ],
    matches: evidence => evidence.status === "stale" && evidence.onlySidecarsAdded && evidence.sidecarReadFault ||
      evidence.refusedSaveLanded === true,
  },
  {
    issue: 887,
    invariant: "DS7 recovery retention",
    title: "boot promotes a staged draft over foreign canonical bytes without retaining them",
    tabs: 1,
    commands: [
      { type: "save", tab: 0 },
      { type: "storageFault", method: "remove", target: "closing", mode: "throw", skip: 0 },
      { type: "finish", tab: 0 }, { type: "save", tab: 0 }, { type: "legacyWrite" },
    ],
    // Foreign canonical bytes replaced while boot settled a pending state
    // transaction (its staged sidecar was promoted).
    matches: evidence => evidence.foreignBefore && evidence.phase === "replicas",
  },
];
