# Taurifer architecture

Taurifer is a local-first mobile PWA built from vanilla JavaScript and static classic scripts. Each module exposes one global; there is no root build step or root dependency installation. **Taurifer** is the user-facing brand; internal identifiers retain `repforge`. Phase 1 is the static PWA and authorized validation services, without accounts, cloud sync, native shells, or hosted workout history. See [AGENTS.md](../AGENTS.md) and [ADR 0027](adr/0027-incremental-architecture-convergence.md) for the governing rules.

## Layers and ownership

Dependencies point strictly downward through five layers:

0. **Primitives:** foundational calculations and policies.
1. **Domain:** application models, contracts, and rules built on primitives.
2. **Adapters:** platform, persistence, and service integrations.
3. **UI modules:** screens and presentation components.
4. **Coordinator:** `app.js` boots and wires the application together.

[`MODULE_LAYERS` in the architecture checker](../tools/check-architecture.mjs) is the single source of truth for module membership and structural rules. Handwritten layers 0 and 1 avoid direct platform globals; inject a service or put platform work in an adapter. Converge in small, behavior-preserving steps: use the existing owner of a concept, migrate all callers, and remove the old implementation. The checker enforces rules with a shrinking baseline for existing debt.

## Extracting a screen

Measure the boundary first with `node tools/app-coupling.mjs`. An extracted screen uses `create(host)`: its private state stays in a closure, while named host commands and state readers provide access to coordinator-owned behavior and data. Avoid two-way mutable state sharing. Put load-time effects behind an explicit `mount()` called by the coordinator when needed, rather than running them on script load. Existing examples include [history](../history-ui.js), [share cards](../share-cards.js), [why sheet](../why-sheet.js), [landing](../landing-ui.js), and [freeform import](../freeform-import-ui.js).

## Owner gates and change boundaries

Owner approval is required for product behavior, visual design, and EN/PT copy changes. ADR 0027 also gates durable state or workout draft storage, validation, or merging; files bundled into install-transfer Workers; visible changes or changes whose neutrality cannot be shown on Chromium alone; restructuring [AGENTS.md](../AGENTS.md); and deleting tracked reference material. The draft-store model search precedes a durable refactor. Check the ADR for the scope of existing approvals.

Before merging changes to a validator, the draft or profile shape, or [install-transfer services](../services/install-transfer/), redeploy the Workers from the exact green PR head using the [runbook](../services/install-transfer/RUNBOOK.md). Never hand-edit generated `i18n.js`, `exercises.js`, `assets/exercise-catalog.json`, or `vendor/`; regenerate them from `tools/`. When editing a query-versioned script or stylesheet in `index.html`, bump its query version there, update the matching entry and `CACHE` in `sw.js`, and run the asset revision check. When Studio site files change, bump `REVISION` in [studio/studio-assets.js](../studio/studio-assets.js) and update the recorded revision and hash in [studio/test/sw.test.mjs](../studio/test/sw.test.mjs).

## Verification

From the repository root, run the required static checks and the documentation and coupling tools as applicable:

```sh
node tools/check-architecture.mjs
node tools/check-production-syntax.mjs
node test/asset-revisions.mjs
node tools/app-coupling.mjs
node tools/check-doc-references.mjs --all
```

Agents on the shared machine run fast static checks locally; browser and full lanes run on CI. See [CI verification](ci.md) for the agent loop, PR checks, and full-lane coverage.
