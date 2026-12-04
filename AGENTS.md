# Taurifer

Local-first mobile PWA for progressive overload (static classic scripts, no build step or root dependencies). User-facing brand is **Taurifer**; internal storage/cache/global identifiers keep `repforge` (`tools/check-architecture.mjs` enforces layer map, dependency direction, storage ownership, runtime doors, frozen identifiers, no sensitive console logs, no root deps, and no model names).

## Judgment boundaries (not mechanically enforced)

- **Owner approval required** before changing product behavior, visual design, or EN/PT user-facing copy.
- **Phase 1 scope:** static PWA plus backlog-authorized validation services (`docs/backlog.md`). No native shells, accounts, cloud sync, or hosted workout history.
- **Data boundary:** workout logs, drafts, and history stay on device except the one-hour install transfer (`docs/adr/0013-temporary-install-transfer.md`), the seven-day encrypted trainer relay (`docs/adr/0026-trainer-loop-relay-and-trainer-site.md`), and opted-in telemetry (`telemetry.js`).
- **Generated files:** never hand-edit `i18n.js`, `exercises.js`, `assets/exercise-catalog.json`, or `vendor/*`; regenerate via `tools/`.
- **Asset revisions:** editing a query-versioned script or stylesheet in `index.html` requires bumping its `?v=` in `index.html`, updating the matching `./<file>?v=<n>` entry and `CACHE` in `sw.js`, and checking `node test/asset-revisions.mjs`.
- **Verification:** run `node tools/check-architecture.mjs`, `node tools/check-production-syntax.mjs`, `node test/asset-revisions.mjs`, and the owning unit test(s) under `test/`. Do not introduce arbitrary sleeps; wait on observable state. Browser/full lanes run on CI.

## Domain contracts

| Area | Contract |
| --- | --- |
| Domain glossary & product principles | [CONTEXT.md](CONTEXT.md), [PRODUCT.md](PRODUCT.md), [DESIGN.md](DESIGN.md), [docs/brand-guide.md](docs/brand-guide.md) |
| Durable state, journals, DraftV2, warm-ups, rest clock | [docs/contracts/storage-and-state.md](docs/contracts/storage-and-state.md) |
| First-run state & entry gating | [docs/contracts/first-run.md](docs/contracts/first-run.md) |
| Onboarding B Basics & `profile` | [docs/contracts/profile.md](docs/contracts/profile.md) |
| Setup links (`v4.`/`v5.`) & handoff cookie | [docs/contracts/setup-links.md](docs/contracts/setup-links.md) |
| Trainer relay (`#r=`) & `studio.taurifer.com` | [docs/contracts/trainer-loop.md](docs/contracts/trainer-loop.md) |
| Import, review editor & generation | [docs/contracts/program-entry-and-generation.md](docs/contracts/program-entry-and-generation.md) |
| Vendored runtimes, generated files & media | [docs/contracts/runtimes-and-generated-files.md](docs/contracts/runtimes-and-generated-files.md) |
| Open work queue & CI procedures | [docs/backlog.md](docs/backlog.md), [docs/ci.md](docs/ci.md) |
