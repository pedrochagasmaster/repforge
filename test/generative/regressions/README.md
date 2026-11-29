# Generative regression corpus

Frozen counterexamples from generative search that earned a permanent home.

Policy (from `../README.md`): when fast-check finds a real bug, prefer
converting the minimized counterexample into a readable deterministic test
next to the code it exercises. Only cases whose value is inherently
generative (pathological shapes, long action sequences, rare interleavings)
belong here, frozen as seed/path pairs with the property they guard.

Each entry records the original replay metadata and points to the deterministic
regression that now guards it. An entry looks like:

```
---
found-by: campaign profile, 2026-xx-xx
property: setup links: decode(encode(payload)) preserves the canonical proposal exactly
seed: 123456789
suite-seed: 987654321
status: fixed in <commit>, deterministic regression added to test/shared-setup-unit.mjs
notes: shrunk counterexample was ...
```

`draft-store-known-failures.mjs` is the one exception to "fixed before it lands here". It lists production defects
the DraftV2 store model search found and that are still open, each with its issue, minimized command list and exact
evidence predicate. See "Known production defects" in `../README.md`.
