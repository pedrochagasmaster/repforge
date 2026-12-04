# Taurifer

Local-first mobile PWA (static classic scripts, no root build step or root dependencies). User-facing brand is **Taurifer**; internal identifiers keep `repforge`.

## Rules automated checks cannot catch

- **Owner approval required** for product behavior, visual design, or EN/PT copy changes.
- **Phase 1 scope:** static PWA plus authorized validation services (`docs/backlog.md`). No native shells, accounts, cloud sync, or hosted workout history.
- **Generated files:** never hand-edit `i18n.js`, `exercises.js`, `assets/exercise-catalog.json`, or `vendor/*`; regenerate from `tools/`.
- **Asset revisions:** editing a query-versioned script/stylesheet in `index.html` requires bumping its `?v=` in `index.html`, updating the matching `./<file>?v=<n>` and `CACHE` in `sw.js`, and passing `node test/asset-revisions.mjs`.
- **Verification:** run `node tools/check-architecture.mjs`, `node tools/check-production-syntax.mjs`, `node test/asset-revisions.mjs`, and targeted unit tests under `test/`. Never introduce arbitrary sleeps; browser/full lanes run on CI.
