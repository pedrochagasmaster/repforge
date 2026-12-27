# Taurifer

Local-first mobile PWA (static classic scripts, no root build step or root dependencies). User-facing brand is **Taurifer**; internal identifiers keep `repforge`.

## Rules automated checks cannot catch

- **Owner approval required** for product behavior, visual design, or EN/PT copy changes.
- **Phase 1 scope:** static PWA plus authorized validation services (`docs/backlog.md`). No native shells, accounts, cloud sync, or hosted workout history.
- **Generated files:** never hand-edit `i18n.js`, `exercises.js`, `assets/exercise-catalog.json`, or `vendor/*`; regenerate from `tools/`.
- **Asset revisions:** editing a query-versioned script/stylesheet in `index.html` requires bumping its `?v=` in `index.html`, updating the matching `./<file>?v=<n>` and `CACHE` in `sw.js`, and passing `node test/asset-revisions.mjs`.
- **Install-transfer deployment:** Before merging changes to a validator, the draft or profile shape, or `services/install-transfer/`, redeploy the Workers from the exact green PR head. Follow [the install-transfer runbook](services/install-transfer/RUNBOOK.md).
- **Finished means on a pull request:** when a change the owner asked for is done, commit, push and open or update its PR without asking. When the approach changes, rewrite the PR title and body to match.
- **A reported defect is one example:** search for the same mistake elsewhere; fix each place or name it in your report.
- **After an `await` in a handler,** apply the result only if no newer tap has replaced it.
- **Verification:** run `node tools/check-architecture.mjs`, `node tools/check-production-syntax.mjs`, `node test/asset-revisions.mjs`. Agents on the shared machine run fast static checks only. Developers on their own machine can run targeted unit tests. See [the CI verification loop](docs/ci.md#agent-verification-loop). Browser and full lanes run on CI. Never introduce arbitrary sleeps.
- **Merging:** merge once `ci` is green on the final head, without waiting for `ci-full`. Wait for both when the PR changes catalog frames (`docs/ui-screens/`), the trainer relay, install transfer or production configuration. See [what CI runs](docs/ci.md#what-ci-runs).
