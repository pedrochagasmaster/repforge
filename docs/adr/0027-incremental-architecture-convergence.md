# ADR 0027: Converge the architecture in place, in small enforced steps

- **Status:** Accepted, 2026-11-29 (owner)
- **Decision owner:** Product owner
- **Relates to:** the paused architecture migration (former #447, #448, #467) in [the backlog](../backlog.md); [ADR 0022](0022-fast-pr-full-main-verification.md) and [ADR 0024](0024-targeted-staged-full-lane.md) for verification
- **Affects:** every root module, `tools/`, `test/`, [`tools/check-architecture.mjs`](../../tools/check-architecture.mjs), [Plan 087](../../plans/087-architecture-entropy-reduction.md)

## Context

The app works and is close to alpha. Its structure has drifted:

- `app.js` has 30,155 lines. Beside boot and UI wiring it holds validators, migrations, parsers and storage records that belong to lower layers, and about 200 lines of the suggestion logic the progression engine replaced.
- The same helper, constant or key is defined in several files. Some copies have already drifted from each other.
- Rules written in `AGENTS.md` have no check, and one is broken today (@dnd-kit is used outside its named caller).
- The lists of shipped files are kept by hand in at least ten places.
- Tests re-implement the same helpers in dozens of suites and reach into private app functions.

Several agents work on this repository at once. Structure that is implicit, duplicated or unenforced costs each of them time and causes collisions.

A first answer was tried in October 2026: rewrite to native modules with strict checking (#448). It reached 7 of 20 slices, about +120,000 and −83,000 lines, blocked feature merges, and the owner stopped it. The backlog records that it does not resume without new scheduling.

## Decision

1. **Stay in the current architecture.** Classic scripts, one global per module, no build step, no package manager at the root. This ADR does not reopen the module-system migration.
2. **Adopt the layer map** in `tools/check-architecture.mjs` (`MODULE_LAYERS`) as the target: primitives, domain, adapters, UI modules, coordinator, with dependencies pointing down and one owner per concept.
3. **Move toward it only through small, behaviour-preserving changes.** Each is one pull request that (a) removes dead code, (b) merges equal implementations into their owner, or (c) moves code out of `app.js` into the module that owns the concept, unchanged. A change that alters behaviour is a different packet with its own failing test first.
4. **Never leave two ways.** A replacement migrates every consumer and deletes what it replaces in the same pull request.
5. **Enforce each rule as it becomes true.** One checker, `tools/check-architecture.mjs`, owns the structural rules. A rule the code does not yet satisfy enters with an explicit list of today's violations that may only shrink. The checker runs inside the existing fast lane and does not add a pull-request command.
6. **Order by risk and by what ships.** Work on tests, tools and documents does not ship to users, needs no revision, and can run in parallel. Work on shipped files runs on the shared revision line, one merge at a time. Work on durable storage, the transfer contract or the validators bundled into the Workers waits for the gates below.
7. **Existing owner before new file.** Extracted code goes to the module that already owns the concept. A new root script is added only when none does.

## Gates that stay with the owner

On 2026-11-29 the owner approved the first, second and fourth gates below for Plan 087 (packets G1, G2 and G5, with the draft-store model search first) and the rest-record move. The gates stay in force for later work.

- Any change to how durable state or the workout draft is stored, validated or merged. The owner's rule of 2026-11-07 stands: the draft-store model search comes before a durable refactor.
- Any change to a file bundled into the install-transfer Workers (hard rule 18). These are batched into one pull request and one redeploy.
- Any visible change, however small, and any change whose neutrality cannot be shown on Chromium alone (for example a CSS technique that Safari may treat differently).
- Restructuring `AGENTS.md`, because every agent session loads it.
- Deleting tracked reference material.

## Consequences

- `app.js` shrinks through deletion first and extraction second. Line count is reported, not gated: features may legitimately add to it, and a hard limit would block parallel fronts.
- Pure code that leaves `app.js` becomes testable in Node, which is cheaper than the browser suites that cover it today.
- Adding a root module touches two places instead of five.
- The cost is a steady stream of small pull requests on the revision line. They are sequenced so that no two touch the same region of a shipped file at once.

## Alternatives considered

- **Resume the module-system migration.** Rejected for now: its cost and merge freeze are known, alpha is close, and most of the entropy found here is independent of the module system.
- **A shared utility script for small helpers.** Rejected: a new script in every inventory to save a few five-line functions redistributes complexity instead of removing it. Equal helpers move into an existing lower-layer owner only where the duplication has caused, or can cause, drift (canonical JSON, storage keys, endpoints).
- **A line-count limit on `app.js`.** Rejected as a gate; kept as a reported number.
- **One large clean-up pull request.** Rejected: it cannot be reviewed, and it collides with every other front.
