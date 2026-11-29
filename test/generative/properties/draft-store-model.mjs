import fc from "fast-check";
import { runDraftStoreModel } from "../model/draft-store-model.mjs";

const tab = fc.integer({ min: 0, max: 1 });
const hookPoints = ["before-canonical-write", "after-canonical-write", "before-canonical-remove", "after-canonical-remove"];
export const storageFault = fc.record({
  type: fc.constant("storageFault"),
  method: fc.constantFrom("set", "remove", "get"),
  target: fc.constantFrom("draft", "checkpoint", "sidecar", "closing", "journal", "state"),
  mode: fc.constantFrom("throw", "quota", "corrupt"),
  skip: fc.integer({ min: 0, max: 3 }),
}).map(fault => fault.method === "get"
  ? fault
  : { ...fault, mode: fault.mode === "corrupt" ? "throw" : fault.mode });

const draftCommand = (tabs) => fc.oneof(
  { weight: 3, arbitrary: fc.record({ type: fc.constant("start"), tab: tabs }) },
  { weight: 8, arbitrary: fc.record({ type: fc.constant("save"), tab: tabs }) },
  { weight: 2, arbitrary: fc.record({ type: fc.constant("stale"), tab: tabs, variant: fc.constantFrom("revision", "identity") }) },
  { weight: 2, arbitrary: fc.record({ type: fc.constant("remove"), tab: tabs }) },
  { weight: 2, arbitrary: fc.record({ type: fc.constant("finish"), tab: tabs }) },
  { weight: 2, arbitrary: fc.record({ type: fc.constant("programChange"), tab: tabs }) },
);

export function commands({ tabs = false, maxLength = 40 } = {}) {
  const which = tabs ? tab : fc.constant(0);
  const parts = [
    { weight: 18, arbitrary: draftCommand(which) },
    { weight: 3, arbitrary: fc.record({ type: fc.constant("hook"), tab: which, point: fc.constantFrom(...hookPoints) }) },
    { weight: 4, arbitrary: storageFault },
    { weight: 1, arbitrary: fc.record({ type: fc.constant("full"), room: fc.integer({ min: 0, max: 4096 }) }) },
    { weight: 2, arbitrary: fc.constant({ type: "legacyWrite" }) },
    { weight: 1, arbitrary: fc.record({ type: fc.constant("corruptStored"), target: fc.constantFrom("draft", "checkpoint") }) },
    { weight: 3, arbitrary: fc.constant({ type: "reboot" }) },
  ];
  if (tabs) parts.push(
    { weight: 3, arbitrary: fc.record({ type: fc.constant("refresh"), tab }) },
    { weight: 6, arbitrary: fc.record({ type: fc.constant("race"), a: draftCommand(fc.constant(0)),
      b: draftCommand(fc.constant(1)), schedule: fc.array(fc.nat({ max: 7 }), { minLength: 1, maxLength: 12 }) }) },
  );
  return fc.array(fc.oneof(...parts), { minLength: 1, maxLength, size: "max" });
}

// Each journey takes milliseconds; the scheduled `ci` profile keeps both suites near three seconds.
const runs = { smoke: 40, ci: 120, deep: 1500, campaign: 6000 };

export function buildSuites() {
  return [
    {
      name: "draft store model: one tab through saves, removals, finishes, program changes, faults and reboots keeps DS1-DS8",
      runs,
      property: fc.asyncProperty(commands({ tabs: false }), async sequence => {
        await runDraftStoreModel(sequence, { tabs: 1 });
      }),
    },
    {
      name: "draft store model: two tabs interleaving draft commands under a scheduled lock order keep DS1-DS8",
      runs,
      property: fc.asyncProperty(commands({ tabs: true }), async sequence => {
        await runDraftStoreModel(sequence, { tabs: 2 });
      }),
    },
  ];
}
