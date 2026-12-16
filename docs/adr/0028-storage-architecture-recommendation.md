# ADR 0028: Keep two-replica storage through Phase 1

- **Status:** Proposed (waiting for owner decision)
- **Decision owner:** Product owner
- **Relates to:** Plan 089 Track D; [storage guarantee inventory](../storage-guarantee-inventory.md) (D1); [storage options analysis](../storage-options-analysis.md) (D2); [ADR 0027](0027-incremental-architecture-convergence.md)
- **Affects:** future decisions about durable state, workout drafts, recovery and install-transfer boundaries

## Context

The main state snapshot has replicas in localStorage and IndexedDB (IDB). The workout draft, checkpoint, transaction journal and coordination records live in localStorage; the checkpoint and recovery records are not independent draft backups. D1 inventories the implemented guarantees and their exceptions; tests exercise particular cases and the draft-store model explores bounded traces, not all possible schedules. Neither replica is an off-device backup, and successful browser writes do not prove physical flush or protect against origin eviction, correlated loss or arbitrary older writers.

D1's G1–G11 cover snapshot selection and attempted repair; honest settlement; journal replay and stale-proposal rejection; coordinated state writes; draft checkpoint and compare-and-swap; state/draft coordination; rejection and compensation; removal tombstones; retention of unexpected bytes; cleanup and idempotent settlement; and transfer freeze. These protections are conditional: repair and retention can fail, Web Locks have a cross-tab fallback without locking, and known defects violate some target invariants. In particular, [#859](https://github.com/pedrochagasmaster/repforge/issues/859) can prevent a large journal from being written even when the state fits in localStorage. The [backlog](../backlog.md), D1 and D2 document open protocol defects including [#885](https://github.com/pedrochagasmaster/repforge/issues/885), [#886](https://github.com/pedrochagasmaster/repforge/issues/886), [#887](https://github.com/pedrochagasmaster/repforge/issues/887), [#889](https://github.com/pedrochagasmaster/repforge/issues/889), [#890](https://github.com/pedrochagasmaster/repforge/issues/890), [#901](https://github.com/pedrochagasmaster/repforge/issues/901) and [#906](https://github.com/pedrochagasmaster/repforge/issues/906), as well as discard-wins and duplicate-finish gaps.

D2 compares the current architecture (Option A) with IDB authority plus a small localStorage recovery pointer (B) and IDB only (C). B and C could simplify some coordination if the relevant checks and writes share an IDB transaction, and moving or eliminating the full journal would remove the specific localStorage journal quota failure. They do not automatically enforce stale-writer rejection, tombstones, foreign-byte retention, discard-wins or idempotency. They also lose G1's cross-store snapshot comparison and repair: a pointer cannot reconstruct an IDB snapshot. Other G2–G11 outcomes need replacement protocols and explicit transaction boundaries.

D2 measures 1,248 existing lines in seven `durable-state.js` ranges as a candidate review surface for B/C, plus a 12-line host object and other callers and transfer paths. These are lines to inspect, not a deletion or implementation estimate. Migration must resolve or preserve legacy replicas, journals, checkpoints, tombstones, sidecars and unknown bytes. Cached old workers and tabs can continue writing legacy formats, so a safe downgrade needs tested export and reconciliation or an explicit incompatible-downgrade block. Safari/iOS suspension, interrupted updates, quota, IDB availability and missing Web Locks make migration and rollback particularly important to exercise in installed and browser contexts.

## Recommendation

1. **Keep Option A through Phase 1 and alpha.** Preserve the current two-replica snapshot architecture and its opportunity to detect and repair a missing or older peer. Accept its documented coordination costs and limitations; do not represent its existing guarantees as unconditional or its open defects as fixed.
2. **Address #859 and the protocol defects as targeted work**, rather than treating a backend rewrite as their fix. Investigate bounded or split journal designs for #859 and verify that any proposed change preserves recovery and settlement. Fix stale writers, tombstones, foreign-byte retention, discard-wins, duplicate finishes and other recorded failures with explicit preconditions and outcomes appropriate to each defect.
3. **Keep the owner and model gates.** Track D stops with this proposed ADR. No storage code changes follow from it without explicit owner approval and draft-store model verification, including relevant counterexamples and failure schedules. The durable-state and install-transfer gates in ADR 0027 remain in force. This recommendation itself awaits the owner's decision.

## Consequences

- The current snapshot repair and supported-format rollback opportunities remain, subject to read/write failures, actual release compatibility and outstanding journals. There is no format migration in this decision.
- The localStorage journal quota risk and dual-store coordination burden remain. Known defects remain open until separately fixed and verified; keeping A does not make the protocol safe in every schedule.
- Targeted fixes still need careful model and failure testing, especially for concurrent tabs, older writers and Safari/iOS. No backend guarantees survival of origin eviction or loss of both stores.
- A later redesign must specify the desired durability and availability contract, transaction scopes, ambiguous outcomes, stale-writer handling, transfer freeze, migration and downgrade before claiming equivalent guarantees.

## Alternatives considered

- **B — IDB authority with a small localStorage recovery pointer.** Deferred: it can remove the large localStorage journal only if the journal moves or is eliminated, but loses the full local snapshot as a repair peer. Pointer publication is not atomic with IDB, and old writers ignore the pointer. Migration, rollback and protocol fixes remain necessary.
- **C — IDB only.** Deferred: a properly scoped transaction could simplify some intermediate states, but there is no peer snapshot for cross-store repair and no pointer to signal interrupted cutover. Legacy data, old writers, downgrade and domain preconditions still need explicit handling.
- **Rewrite now to resolve the known defects.** Rejected for Phase 1: B/C can eliminate particular failure windows when correctly designed, but do not themselves fix stale decisions, tombstone semantics or discard-wins. The measured review surface and migration risk are substantial while targeted defects remain identifiable.

## Reopen conditions

Revisit this recommendation with the owner if real usage measures localStorage journal quota exhaustion under #859 that cannot be resolved by a verified bounded or split journal; if supported-device evidence shows that the current architecture cannot meet the agreed durability or availability contract; or when post-alpha sync or a broader storage redesign changes that contract. A proposal to reopen should compare measured quota headroom and supported Safari/iOS behavior, and provide model-verified transaction and stale-writer semantics plus an exercised migration, interrupted-update and old-worker rollback plan. An owner decision is required before implementation.
