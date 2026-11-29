# Taurifer

Taurifer (formerly RepForge) is a local-first mobile PWA for tracking progressive overload. It is a static site (`index.html`, `styles.css`, `app.js`, `shared-setup.js`, `schedule.js`, `notify.js`, `i18n.js`, `exercises.js`, `exercise-catalog.js`, `exercise-metrics.js`, `sw.js`, `manifest.webmanifest`, `icons/`, `assets/exercises/`) with no build step, no package manager, and no application dependencies. Workout logs, drafts, and history stay on this device and Taurifer never uploads them except through the explicit one-hour install-transfer exception (`docs/adr/0013-temporary-install-transfer.md`), a training update the lifter sends to their trainer through the seven-day encrypted relay (`docs/adr/0026-trainer-loop-relay-and-trainer-site.md`), or opted-in telemetry. Setup links intentionally share a program, its configuration, eight allowlisted settings, and language; their temporary iOS handoff cookie is sent to the static host. The install-transfer token cookie is a separate object from the setup-proposal cookie and never carries the clone.

Only the user-facing brand is Taurifer. Internal identifiers deliberately keep the historical `repforge` codename so existing installs keep their data and scope: storage keys and the `repforge_setup_v1` handoff cookie, the IndexedDB name, the cache-name prefix, the cross-tab lock name, `window.__repforge*` test hooks, the `RepForgeI18n`/`RepForgeSchedule`/`RepForgeNotify`/`RepForgeSharedSetup` globals, the repository slug, and the GitHub Pages URL. Do not rename these. The full naming-surface inventory, plus voice, copy, and visual rules, lives in `docs/brand-guide.md` (rationale in `docs/adr/0004-taurifer-rebrand-neutral-copy.md`).

## Hard boundaries

Every agent session follows `docs/agents/hard-rules.md`; `AGENTS.md` wins on any conflict.

- **Data stays on the device** except the three paths above; never log keys, links, setup payloads, cookies, or pasted program text.
- **Never rename `repforge` identifiers** above; user-facing copy says Taurifer.
- **No build step or root deps:** test deps live under `test/`; offline runtime build deps under `tools/vendor-runtimes/`.
- **Phase 1 limits:** static PWA plus backlog-authorized validation services only; no native shells, accounts, cloud sync, or hosted workout history.
- **Never hand-edit generated files:** regenerate `i18n.js`, `exercises.js`, `assets/exercise-catalog.json`, `vendor/*`, icon masks, and brand marks from source.
- **No user-visible change without the owner:** product, design, and EN/PT copy go to the owner (hard rules 17 and 19).

## Read before you change…

| Area | Contract |
| --- | --- |
| Durable state, journals, DraftV2, appearance/UI prefs, warm-up prelude, rest clock | [storage-and-state.md](docs/contracts/storage-and-state.md) (reconstructed write paths: [durable-state-reconstructed-model.md](docs/durable-state-reconstructed-model.md)) |
| First-run no-program state and entry gating | [first-run.md](docs/contracts/first-run.md) |
| Onboarding B Basics and durable `profile` record | [profile.md](docs/contracts/profile.md) |
| Setup links (`v4.`/`v5.`; `v1.`–`v3.` retired), handoff cookie, task-only Share sheet | [setup-links.md](docs/contracts/setup-links.md), [ADR 0007](docs/adr/0007-shared-setup-links.md) |
| Trainer relay (`#r=`), handoffs, training updates, `studio.taurifer.com` | [trainer-loop.md](docs/contracts/trainer-loop.md), [studio/README.md](studio/README.md), [services/trainer-relay/README.md](services/trainer-relay/README.md) |
| File/free-form import, review editor, generation policy and worker | [program-entry-and-generation.md](docs/contracts/program-entry-and-generation.md) |
| Vendored runtimes (`motion-layer.js`, `@dnd-kit`), generated files, exercise media | [runtimes-and-generated-files.md](docs/contracts/runtimes-and-generated-files.md), [tools/README.md](tools/README.md) |
| Verification loop, test policy, preview, `sw.js` revisions, UI screen catalog | [docs/ci.md](docs/ci.md), [test/AGENTS.md](test/AGENTS.md), [tools/AGENTS.md](tools/AGENTS.md) |
| Standing session, workspace, local-testing, and merge rules | [docs/agents/hard-rules.md](docs/agents/hard-rules.md) |

## Product strategy

`docs/business-product-thesis.md` is the strategic source of truth for market, business model, Free/Pro boundaries, validation sequencing, creator distribution, data principles, and the eventual native direction. `docs/backlog.md` is the only list of open, deferred and paused product and engineering work. Issues, draft PRs, plans, audits and handoffs do not create another queue. `docs/adr/0010-product-business-thesis-and-validation-sequencing.md` records the governing decisions. The completed owner grilling session through Q602 is preserved in `docs/product-grilling-decision-register.md` and has been reconciled into the thesis, backlog, ADR 0010, and Plan 044. Managed Taurifer AI is governed by `docs/adr/0011-managed-taurifer-ai.md`; `docs/adr/0002-byok-ai-coach.md` and Plan 038 are superseded and must not be executed. Precedence: this file governs how the repository works today; the strategy documents govern why we are building and what strategic direction is authorized. The current repository architecture remains the Phase 1 static PWA until the evidence gates described there justify native commercialization. Do not implement Phase 2 platform hardening on the strength of the thesis alone: no native shells, no package managers at the root, and no production platform/backend architecture (an account platform, production cloud sync, hosted workout-history storage, a production subscription backend, hosted creator publishing, a generalized API layer). The ADR 0026 relay is not hosted workout-history storage: it holds ciphertext it cannot read, for at most seven days. Minimal infrastructure whose direct purpose is validating an approved Phase 1 hypothesis is allowed — e.g. a telemetry collector, attribution endpoint, lightweight checkout integration, payment webhook, small entitlement service, or experiment assignment/config — only where the canonical backlog authorizes it. Treat the thesis's quantitative figures as hypotheses to test, not requirements.

## Implementation and review evidence

For UI-overhaul implementation or review, durable-schema changes, and new
completion checkers, read `docs/agents/implementation-evidence.md` before
substantive work. It governs acceptance evidence, first-contract proof,
correction review, and completion claims. For Plans 049–059, also read the
matching checkpoint in `docs/agents/ui-overhaul-proof-checkpoints.md`.

## Agent sessions

Every agent session follows the standing owner rules in
`docs/agents/hard-rules.md`: workspace, verification, the shared machine, and
merging and production. They are numbered so briefs can cite them; briefs and
skills link to that file instead of copying it. Repository-specific Claude Code
skills live in `.claude/skills/`: `taurifer-orchestrator` (the coordinator
role), `taurifer-judge-merge`, `taurifer-rebump`, `taurifer-fidelity-gate` and
`ci-watch-and-flakes`.

## Agent skills

Matt Pocock's engineering skills are installed under `.agents/skills/` (see `skills-lock.json`). The configuration below tells those skills where this repo tracks work, which triage labels it uses, and how its domain docs are laid out.

### Issue tracker

Issues and specs live as GitHub issues in `pedrochagasmaster/repforge` (via the `gh` CLI); external PRs are not a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical roles use their default label strings (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one `CONTEXT.md` + `docs/adr/` at the repo root (created lazily by the skills as terms and decisions get resolved). See `docs/agents/domain.md`.
