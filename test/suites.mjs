/** Single inventory for local commands and CI. No test-file execution glob. */
const DOMAIN_VOCABULARY = new Set(["shell", "entry", "program", "history", "today", "workout", "progress", "settings", "library", "install", "persistence", "transition", "privacy", "telemetry", "offline", "service", "global"]);
const COST_VOCABULARY = new Set(["tiny", "normal", "long"]);
const TIER_VOCABULARY = new Set(["feedback", "packet", "candidate"]);
/**
 * Two lanes (docs/test-suite-redesign.md, "Fast PRs, full on main"):
 *  - SUITES is the pull-request inventory: risk-based module contracts, the
 *    browser protocol journeys and the 21-frame critical UI matrix. The `ci`
 *    workflow runs it on every PR head and every push to main.
 *  - FULL_SUITES is everything else that main keeps: the exhaustive catalog
 *    verify, the role/contrast and Direction-D audits over every rendered
 *    state, the year-long simulation and the retired dedicated permutations.
 *    The `ci-full` workflow runs it on every push to main, nightly and on
 *    demand; a failure there is a red check on main.
 * Shard counts are inventory facts: each lane's browser commands are packed
 * across CI_SHARDS / FULL_SHARDS balanced runners, and the two catalog sweeps
 * are split into UI_SYSTEM_SHARDS / VISUAL_SHARDS commands so no single command
 * dominates a shard. `seconds` is the measured wall time on ubuntu-latest (the
 * third quartile of recent green runs) and only drives shard balancing; a
 * missing value falls back on `cost`.
 */
export const CI_SHARDS = 5;
export const FULL_SHARDS = 14;
/** Commands one CI runner works on at once: REPFORGE_SUITE_CONCURRENCY in .github/workflows/ci.yml.
 * Temporarily 3 instead of 4: docs/ci.md says why and when to go back. */
export const RUNNER_SLOTS = 3;
export const UI_SYSTEM_SHARDS = 21;
/* The slowest measured cost of one UI-system render on ubuntu-latest: 7.12 s
 * (826 s for 116 states, `--shard 5/10`, run 44780322830, 2026-11-20), rounded up.
 * test/ci.mjs holds every shard's states × this cost under 85% of its
 * timeout, so the shard count rises before the catalog outgrows the budget. */
export const UI_SYSTEM_STATE_SECONDS = 7.5;
export const VISUAL_SHARDS = 31;
const DEFAULT_SECONDS = { tiny: 1, normal: 5, long: 60 };
const RENDERED_DOMAINS = ["shell", "entry", "program", "history", "today", "workout", "progress", "settings", "library", "install"];
const s = (file, args = [], extra = {}) => {
  const domains = extra.domains || [...DOMAIN_VOCABULARY].filter((domain) => domain !== "global" && new RegExp(domain).test(file));
  const long = /(?:simulation|thermonuclear|persistence-race|accessibility|progress-lifecycle|progress-recovery)/.test(file);
  return { file, args, domains: domains.length ? domains : ["global"], cost: long ? "long" : "normal",
    tier: long ? "candidate" : "feedback", ...extra };
};
/** One command per group of a suite's named sections (test/lib/sections.mjs), with that command's seconds. */
const parts = (file, groups, extra) => Object.entries(groups).map(([only, seconds]) => s(file, ["--only", only], { ...extra, seconds }));
const shards = (count) => Array.from({ length: count }, (_, index) => `${index + 1}/${count}`);
export const SUITES = {
  "fast": [
    s("test/ci.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "nodeArgs": ["--test"], "seconds": 10}),
    s("test/privacy-contract.mjs", [], {"domains": ["privacy"], "cost": "tiny", "tier": "feedback"}),
    s("test/pages-deploy-boundary.mjs", [], {"domains": ["privacy", "offline"], "cost": "normal", "tier": "feedback", "nodeArgs": ["--test"]}),
    s("test/generative/self-test.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "nodeArgs": ["--test"]}),
    s("test/shared-setup-unit.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/program-day-names.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback"}),
    s("test/program-day-move-shape.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback"}),
    s("test/program-transition-plan067.mjs", [], {"domains": ["program", "transition"], "cost": "normal", "tier": "feedback", "seconds": 17}),
    s("test/durable-outcome-contract.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/install-transfer-client-contract.mjs", [], {"domains": ["install"], "cost": "normal", "tier": "feedback"}),
    s("test/install-transfer-plan067-contract.mjs", [], {"domains": ["install"], "cost": "normal", "tier": "feedback"}),
    s("test/install-transfer-client.mjs", [], {"domains": ["install"], "cost": "normal", "tier": "feedback"}),
    s("test/install-transfer-limits.mjs", [], {"domains": ["install"], "cost": "normal", "tier": "feedback"}),
    s("test/install-transfer-production-config.mjs", [], {"domains": ["install", "service"], "cost": "tiny", "tier": "feedback"}),
    s("test/sw-transfer-passthrough.mjs", [], {"domains": ["install", "offline"], "cost": "tiny", "tier": "feedback"}),
    s("test/verification-recorder.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "nodeArgs": ["--test"], "seconds": 12}),
    s("tools/check-production-syntax.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("tools/check-test-syntax.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 12}),
    s("tools/build-i18n.mjs", ["--check"], {"domains": ["shell"], "cost": "tiny", "tier": "feedback"}),
    s("tools/check-architecture.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 18}),
    s("test/architecture-check.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "nodeArgs": ["--test"]}),
    s("test/generative/run.mjs", ["--profile", "ci"], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 55}),
    s("test/program-entry.mjs", [], {"domains": ["entry", "program"], "cost": "normal", "tier": "feedback"}),
    s("test/program-review.mjs", [], {"domains": ["entry", "program"], "cost": "normal", "tier": "feedback", "seconds": 10}),
    s("test/program-entry-production-adapter.mjs", [], {"domains": ["entry", "program"], "cost": "normal", "tier": "feedback"}),
    s("test/program-entry-inputs.mjs", [], {"domains": ["entry", "program"], "cost": "normal", "tier": "feedback", "seconds": 4}),
    s("test/generation-identity.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback"}),
    s("test/generation-candidates.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback"}),
    s("test/generation-layout.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback"}),
    s("test/generation-duration20.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback", "nodeArgs": ["--test"]}),
    s("test/program-generation-parity.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback", "seconds": 21}),
    s("test/generation-periodization.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback", "seconds": 10}),
    s("test/generation-source-matrix.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback"}),
    s("test/generation-source-dose-boundaries.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback"}),
    s("test/program-compiler-plan067.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback"}),
    s("test/program-compiler-search.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback", "seconds": 19}),
    s("test/programlab-default-parity.mjs", [], { domains: ["program"], seconds: 24 }),
    s("test/programlab-native-policy.mjs", [], { domains: ["program"], seconds: 3 }),
    s("test/progression-engine-plan067.mjs", [], {"domains": ["progress"], "cost": "normal", "tier": "feedback", "seconds": 36}),
    s("test/program-entry-contracts.mjs", [], {"domains": ["entry", "program"], "cost": "normal", "tier": "feedback"}),
    s("test/ui-screens.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/workout-draft.mjs", [], {"domains": ["workout"], "cost": "normal", "tier": "feedback"}),
    s("test/workout-draft-migration.mjs", [], {"domains": ["workout"], "cost": "normal", "tier": "feedback"}),
    s("test/schedule.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/history-frequency.mjs", [], {"domains": ["history"], "cost": "normal", "tier": "feedback"}),
    s("test/exercise-library.mjs", [], {"domains": ["library"], "cost": "normal", "tier": "feedback"}),
    s("test/exercise-catalog.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/review-pt-names.mjs", [], {"domains": ["library"], "cost": "tiny", "tier": "feedback", "nodeArgs": ["--test"]}),
    s("test/progress-model.mjs", [], {"domains": ["progress", "today"], "cost": "normal", "tier": "feedback"}),
    s("test/progress-model-dst.mjs", [], {"domains": ["progress"], "cost": "normal", "tier": "feedback"}),
    s("test/vendor-runtimes.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/motion-vocabulary.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/telemetry-unit.mjs", [], {"domains": ["telemetry"], "cost": "normal", "tier": "feedback"}),
    s("test/unsupported-workout-grammar.mjs", [], {"domains": ["workout"], "cost": "normal", "tier": "feedback"}),
    s("test/posthog-adapter.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/posthog-config.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/posthog-measurement.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "nodeArgs": ["--test"]}),
    s("tools/check-ui-screens.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("tools/check-ui-semantic-roles.mjs", ["--check"], {"domains": ["global"], "cost": "normal", "tier": "feedback"}),
    s("test/install-transfer-recovery.mjs", [], {"domains": ["install"], "cost": "normal", "tier": "feedback", "nodeArgs": ["--test"]}),
  ],
  "state": [
    s("test/programlab-store.mjs", [], { domains: ["program", "persistence", "privacy"], seconds: 2 }),
    s("test/privacy-offline.mjs", [], {"domains": ["privacy", "offline"], "cost": "normal", "tier": "packet", "seconds": 3}),
    s("test/sw-upgrade.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 14}),
    s("test/sw-error-responses.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 6}),
    s("test/sw-launch-redirect.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 11}),
    s("test/install-transfer-sw-upgrade.mjs", [], {"domains": ["install"], "cost": "normal", "tier": "feedback", "seconds": 8}),
    s("test/program-transition-sw-upgrade.mjs", [], {"domains": ["program", "transition"], "cost": "normal", "tier": "feedback", "seconds": 11}),
    s("test/persistence.mjs", [], {"domains": ["persistence"], "cost": "normal", "tier": "feedback", "seconds": 48}),
    s("test/persistence-race.mjs", [], {"domains": ["persistence"], "cost": "long", "tier": "candidate", "seconds": 10}),
    s("test/thermonuclear-races.mjs", [], {"domains": ["global"], "cost": "long", "tier": "candidate", "seconds": 40}),
    s("test/program-transition-commit.mjs", [], {"domains": ["program", "transition"], "cost": "normal", "tier": "feedback", "seconds": 112}),
    ...parts("test/program-transition-crash-replay.mjs", { "boundary": 140, "legacy": 135 },
      {"domains": ["program", "transition"], "cost": "normal", "tier": "feedback", "timeoutMs": 1200000}),
    s("test/program-transition-backup.mjs", [], {"domains": ["program", "transition"], "cost": "normal", "tier": "feedback", "seconds": 18}),
    s("test/install-transfer-client-browser.mjs", [], {"domains": ["install"], "cost": "normal", "tier": "feedback", "seconds": 5}),
    ...parts("test/install-transfer-import.mjs", { "import": 92, "protection": 80, "claims": 105 },
      {"domains": ["install"], "cost": "normal", "tier": "feedback"}),
    s("test/install-transfer-ui.mjs", [], {"domains": ["install"], "cost": "normal", "tier": "feedback", "seconds": 27}),
    s("test/workout-draft-storage.mjs", [], {"domains": ["workout", "settings", "persistence"], "cost": "normal", "tier": "feedback", "seconds": 83}),
    s("test/draftv2-staged-cas.mjs", [], {"domains": ["persistence"], "cost": "normal", "tier": "feedback", "seconds": 21}),
    s("test/workout-draft-sw-upgrade.mjs", [], {"domains": ["workout"], "cost": "normal", "tier": "feedback", "seconds": 8}),
    s("test/adversarial-draft-transactions.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 41}),
  ],
  "entry": [
    s("test/program-entry-s4.mjs", [], {"domains": ["entry", "program", "today", "workout", "persistence"], "cost": "normal", "tier": "feedback", "seconds": 103}),
    s("test/program-engine-worker.mjs", [], {"domains": ["entry", "program", "offline"], "cost": "normal", "tier": "feedback", "seconds": 36}),
    s("test/per-side-engine-browser.mjs", [], {"domains": ["workout", "program", "persistence"], "cost": "normal", "tier": "packet", "seconds": 9, "timeoutMs": 900000}),
    s("test/per-side-engine-bodyweight-browser.mjs", [], {"domains": ["workout", "program", "persistence"], "cost": "normal", "tier": "packet", "seconds": 14, "timeoutMs": 900000}),
    s("test/per-side-execution-mode-capture-browser.mjs", [], {"domains": ["entry", "workout", "history", "persistence"], "cost": "normal", "tier": "packet", "seconds": 12, "timeoutMs": 900000}),
    s("test/catalog-metric-program-browser.mjs", [], {"domains": ["entry", "workout", "history", "persistence"], "cost": "long", "tier": "candidate", "seconds": 40, "timeoutMs": 900000}),
    s("test/program-editor-text-fields.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback", "seconds": 31}),
    s("test/program-editor-a.mjs", [], {"domains": ["program", "workout", "persistence"], "cost": "normal", "tier": "feedback", "seconds": 51}),
    s("test/program-editor-a-days.mjs", [], {"domains": ["program", "today", "persistence"], "cost": "normal", "tier": "feedback", "seconds": 11}),
    s("test/custom-mutation-recovery.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 71}),
    s("test/program-import-review.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback", "seconds": 66}),
    s("test/program-freeform-import.mjs", [], {"domains": ["program"], "cost": "normal", "tier": "feedback", "seconds": 101}),
    s("test/shared-setup-flow.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 146}),
  ],
  "workout": [
    s("test/ui-system.mjs", [], {"domains": ["shell", "entry", "program", "history", "today", "workout", "progress", "settings", "library", "install"], "cost": "normal", "tier": "feedback", "seconds": 96}),
    s("test/ui-system-checker.mjs", [], {"domains": RENDERED_DOMAINS, "cost": "normal", "tier": "feedback", "seconds": 50}),
    ...parts("test/native-feel.mjs", { "dock,press,per-side": 127, "controls,navigation": 94, "wheel,large": 95 },
      {"domains": ["shell", "today", "workout"], "cost": "normal", "tier": "feedback"}),
    s("test/guide-modal.mjs", [], {"domains": ["workout", "progress", "settings", "entry"], "cost": "normal", "tier": "feedback", "seconds": 34}),
    s("test/history-delete-replay.mjs", [], {"domains": ["history"], "cost": "normal", "tier": "feedback", "seconds": 13}),
    s("test/focus-pending-field.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 67}),
    s("test/workout-draft-parity.mjs", [], {"domains": ["workout"], "cost": "normal", "tier": "feedback", "seconds": 28}),
    ...parts("test/workout-finish-boundary.mjs", { "past-zero,prelude,finish,rest-and-voice": 125, "session-zero": 105, "parity": 172 },
      {"domains": ["workout", "history", "persistence"], "cost": "normal", "tier": "feedback"}),
    s("test/management-summary.mjs", [], {"domains": ["global"], "cost": "normal", "tier": "feedback", "seconds": 3}),
    ...parts("test/progress-lifecycle.mjs", { "adaptation,schedule-repair": 92, "week-review": 72 },
      {"domains": ["progress", "today", "workout", "persistence"], "cost": "long", "tier": "candidate", "env": {"REPFORGE_LIFECYCLE_BROWSER": "1"}, "timeoutMs": 900000}),
    s("test/progress-recovery.mjs", [], {"domains": ["progress"], "cost": "long", "tier": "candidate", "timeoutMs": 900000, "seconds": 7}),
  ],
  "privacy": [
    s("test/telemetry-leakage.mjs", [], {"domains": ["telemetry"], "cost": "normal", "tier": "feedback", "seconds": 3}),
  ],
  "service": [
    s("test/install-transfer-service.mjs", [], {"domains": ["install", "service"], "cost": "normal", "tier": "feedback", "timeoutMs": 1200000, "seconds": 48}),
  ],
};

/**
 * The full lane. Lanes are named apart from SUITES so local selection never
 * mistakes a full-only command for PR evidence; `full-browser` is sharded by
 * `node tools/run-tests.mjs full-shard k/n`. A command lives in exactly one of
 * SUITES or FULL_SUITES.
 */
export const FULL_SUITES = {
  "full-fast": [
    s("test/program-import-eval.mjs", [], {domains:["entry","program"],cost:"tiny",tier:"feedback"}),
    s("test/program-import-eval-api.mjs", [], {domains:["entry","program"],cost:"tiny",tier:"feedback"}),
    s("test/program-managed-import-worker.mjs", [], {domains:["entry","privacy","service"],cost:"tiny",tier:"feedback",nodeArgs:["--test"]}),
    s("tools/check-managed-import-prompts.mjs", ["--check"], {domains:["entry","program","service"],cost:"tiny",tier:"feedback"}),
    s("test/runtime-budget.mjs"),
    s("test/effort-calibration.mjs", [], { domains: ["workout"], cost: "tiny" }),
    s("test/calibration-gauge.mjs", [], { domains: ["workout", "progress"], cost: "tiny" }),
    s("test/rest-timer-model.mjs", [], { domains: ["workout"], cost: "tiny" }),
    s("test/asset-revisions.mjs", [], { domains: ["global"], cost: "tiny" }),
    s("test/programlab-domain.mjs", [], { domains: ["program", "persistence"] }),
    s("test/programlab-archive.mjs", [], { domains: ["program", "persistence"] }),
    s("test/programlab-package.mjs", [], { domains: ["program", "privacy"] }),
    s("test/programlab-archive-limits.mjs", [], { nodeArgs: ["--max-old-space-size=8192"], domains: ["program", "persistence"], cost: "long", tier: "candidate", seconds: 45 }),
  ],
  "full-browser": [
    s("test/onboarding-approved-path.mjs", [], {domains: ["entry", "program", "today", "workout"], cost: "normal", tier: "feedback", seconds: 102}),
    s("test/onboarding-approved-path.mjs", ["--text200"], {domains: ["entry", "program", "today", "workout"], cost: "normal", tier: "feedback", seconds: 85}),

    s("test/program-managed-import.mjs", [], {domains:["entry","privacy"],cost:"normal",tier:"feedback",seconds:75}),
    s("test/programlab-ui.mjs", [], { domains: ["program", "persistence", "privacy"], seconds: 110 }),
    s("test/programlab-ui.mjs", ["--shell"], { domains: ["program", "privacy"], seconds: 5 }),
    s("test/programlab-ui.mjs", ["--corpus"], { domains: ["program", "persistence", "privacy"], cost: "long", tier: "candidate", seconds: 65, timeoutMs: 1000000 }),
    s("test/program-entry-conflict-runtime.mjs", [], { seconds: 6 }),
    s("test/landing-offline.mjs", [], { seconds: 4 }),
    s("test/program-entry-rules-runtime.mjs", [], { seconds: 3 }),
    s("test/persistence-artifacts.mjs", ["--self-test"], { seconds: 7 }),
    s("test/program-block-identity.mjs", [], { seconds: 32 }),
    s("test/program-transition-review-browser.mjs", [], { domains: ["transition", "progress", "persistence"], seconds: 140 }),
    s("test/install-transfer-clone.mjs", [], { seconds: 12 }),
    s("test/install-handoff-redirect.mjs", [], { domains: ["install", "privacy"], seconds: 10 }),
    s("test/program-draft-conflicts.mjs", [], { seconds: 55 }),
    s("test/program-draft-set-reduction.mjs", [], { seconds: 15 }),
    s("test/program-draft-day-rename.mjs", [], { seconds: 50 }),
    s("test/workout-day-context-discard.mjs", [], { seconds: 11 }),
    s("test/program-entry-rules-recovery.mjs", [], { seconds: 30 }),
    s("test/program-entry-picker-contract.mjs", [], { domains: ["entry", "persistence"], seconds: 39 }),
    s("test/ui-plan-050-build-hierarchy.mjs", [], { domains: ["entry", "program"], seconds: 39 }),
    s("test/ui-plan-050-editor.mjs", [], { domains: ["entry", "program"], seconds: 14 }),
    s("test/generative-entry-runtime.mjs", [], { seconds: 48 }),
    s("test/generate-program-browser.mjs", [], { domains: ["entry", "persistence"], timeoutMs: 900000, seconds: 309 }),
    s("test/program-review-lifetime.mjs", [], { domains: ["entry", "persistence"], seconds: 210 }),
    s("test/adaptive-workout-browser.mjs", [], { domains: ["workout", "program", "persistence"], seconds: 17 }),
    s("test/bodyweight-source-browser.mjs", [], { domains: ["workout", "program", "persistence"], seconds: 4 }),
    s("test/per-side-engine-transfer-browser.mjs", [], { domains: ["install", "workout", "persistence"], tier: "packet", seconds: 15, timeoutMs: 900000 }),
    s("test/session-duration-browser.mjs", [], { domains: ["workout", "history", "install", "persistence"], seconds: 34, timeoutMs: 900000 }),
    s("test/per-side-focus-cues-browser.mjs", [], { domains: ["workout", "program", "persistence"], tier: "packet", seconds: 20, timeoutMs: 900000 }),
    s("test/share-program-browser.mjs", [], { domains: ["entry", "privacy", "persistence"], seconds: 74 }),
    s("test/trainer-handoff-browser.mjs", [], { domains: ["entry", "privacy"], seconds: 14 }),
    s("test/trainer-update-browser.mjs", [], { domains: ["transition", "persistence", "privacy"], seconds: 100 }),
    s("test/trainer-send-browser.mjs", [], { domains: ["program", "persistence", "privacy"], seconds: 43 }),
    s("test/studio-shell-browser.mjs", [], { domains: ["privacy", "persistence"], seconds: 5 }),
    s("test/studio-screens-browser.mjs", [], { domains: ["privacy", "persistence"], seconds: 36 }),
    s("test/ui-catalog-contract.mjs", [], { seconds: 71 }),
    s("test/install-modes.mjs", [], { seconds: 134 }),
    s("test/onboarding-cancel.mjs", [], { domains: ["entry"], seconds: 10 }),
    s("test/program-editor-drag-selection.mjs", [], { seconds: 4 }),
    s("test/program-editor-sorting.mjs", [], { seconds: 17 }),
    s("test/program-editor-setup-conflict.mjs", [], { seconds: 16 }),
    s("test/adaptive-build-opt-in.mjs", [], { domains: ["entry", "program", "workout", "persistence"], tier: "packet", seconds: 13, timeoutMs: 900000 }),
    s("test/adaptive-build-opt-out.mjs", [], { domains: ["entry", "program", "workout", "persistence"], tier: "packet", seconds: 19, timeoutMs: 900000 }),
    s("test/adaptive-build-share.mjs", [], { domains: ["entry", "program", "persistence"], tier: "packet", seconds: 27, timeoutMs: 900000 }),
    s("test/program-text-export.mjs", [], { seconds: 5 }),
    s("test/exercise-picker.mjs", [], { domains: ["program", "library", "workout"], seconds: 19 }),
    s("test/library-flow.mjs", [], { seconds: 36 }),
    s("test/library-picker-spacing.mjs", [], { domains: ["library"], seconds: 36 }),
    s("test/share-edited-programs.mjs", [], { domains: ["program", "entry"], seconds: 71 }),
    s("test/share-card.mjs", [], { domains: ["workout"], seconds: 36 }),
    s("test/dumbbell-ladder.mjs", [], { domains: ["workout", "progress"], seconds: 6 }),
    s("test/adaptive-edit-proofs.mjs", [], { domains: ["program", "workout", "persistence"], seconds: 26 }),
    s("test/progress-tabs.mjs", [], { domains: ["progress"], seconds: 27 }),
    s("test/program-goal-label.mjs", [], { domains: ["program"], seconds: 9 }),
    s("test/custom-delete-editor-race.mjs", [], { domains: ["program", "library"], seconds: 28 }),
    s("test/performed-attribution.mjs", [], { domains: ["workout", "history", "progress"], seconds: 12 }),
    s("test/import-matching.mjs", [], { domains: ["entry", "program", "library"], seconds: 3 }),
    s("test/program-day-names-browser.mjs", [], { seconds: 9 }),
    s("test/muscle-domain-flow.mjs", [], { domains: ["entry", "program", "progress"], seconds: 31 }),
    s("test/archived-muscle-immutability.mjs", [], { domains: ["program", "progress", "library"], seconds: 6 }),
    s("test/entry-landing.mjs", [], { seconds: 95 }),
    s("test/landing-variants.mjs", [], { domains: ["entry"], seconds: 153 }),
    s("test/landing-features.mjs", [], { domains: ["entry"], seconds: 54 }),
    s("test/landing-demo-copy.mjs", [], { domains: ["entry", "workout"], seconds: 7 }),
    s("test/boot-first-paint.mjs", [], { domains: ["shell", "entry", "today", "offline"], seconds: 42 }),
    s("test/journeys-in.mjs", [], { domains: ["entry", "today", "workout", "progress", "transition"], seconds: 25 }),
    s("test/landing-proof-capture.mjs", [], { domains: ["entry"], seconds: 61 }),
    s("test/entry-chooser.mjs", [], { seconds: 32 }),
    s("test/entry-install-policy.mjs", [], { seconds: 24 }),
    s("test/entry-guides.mjs", [], { seconds: 10 }),
    s("test/guide-eligibility.mjs", [], { seconds: 3 }),
    s("test/program-actions.mjs", [], { seconds: 12 }),
    s("test/settings-groups.mjs", [], { seconds: 7 }),
    s("test/privacy-ui.mjs", [], { domains: ["entry", "settings", "privacy"], seconds: 8 }),
    s("test/privacy-share-flow.mjs", [], { domains: ["entry", "privacy"], seconds: 4 }),
    s("test/journeys-out.mjs", [], { domains: ["entry", "settings", "install", "privacy", "transition"], seconds: 43 }),
    s("test/i18n.mjs", [], { seconds: 3 }),
    s("test/notifications.mjs", [], { domains: ["today", "settings"], seconds: 43 }),
    s("test/appearance.mjs", [], { seconds: 63 }),
    s("test/direction-d-gate.mjs", [], { domains: RENDERED_DOMAINS, cost: "normal", tier: "feedback", timeoutMs: 900000, seconds: 271 }),
    s("test/rules-only-gate.mjs", [], { domains: RENDERED_DOMAINS, cost: "normal", tier: "feedback", seconds: 52 }),
    s("test/accessibility.mjs", [], { seconds: 143 }),
    s("test/accessibility.mjs", ["--touch-targets-320"], { seconds: 6 }),
    s("test/history.mjs", [], { seconds: 228 }),
    s("test/per-side-reading-browser.mjs", [], { domains: ["history", "progress", "workout"], tier: "packet", seconds: 34, timeoutMs: 900000 }),
    s("test/per-side-completion-summary-browser.mjs", [], { domains: ["workout", "history", "progress"], seconds: 67 }),
    s("test/history-edit.mjs", [], { seconds: 35 }),
    s("test/effort-provenance.mjs", [], { domains: ["workout", "history", "persistence"], seconds: 14 }),
    s("test/import-matcher-pt.mjs", [], { domains: ["program"], seconds: 2 }),
    s("test/max-set-browser.mjs", [], { domains: ["workout", "settings", "history"], seconds: 35 }),
    s("test/effort-stages.mjs", [], { domains: ["workout", "settings", "persistence"], seconds: 44 }),
    s("test/profile-browser.mjs", [], { domains: ["workout", "progress", "today", "persistence", "library"], seconds: 95 }),
    s("test/release-skew.mjs", [], { domains: ["global"], seconds: 2 }),
    s("test/history-persistence-race.mjs", [], { seconds: 6 }),
    s("test/today-done.mjs", [], { seconds: 30 }),
    s("test/today-day-picker.mjs", [], { seconds: 50 }),
    s("test/today-week-line.mjs", [], { seconds: 5 }),
    s("test/today-no-draft.mjs", [], { seconds: 7 }),
    s("test/today-sticky-start.mjs", [], { seconds: 24 }),
    s("test/today-live-card.mjs", [], { domains: ["today", "workout"], seconds: 45 }),
    s("test/minibar.mjs", [], { domains: ["today", "workout", "shell"], seconds: 49 }),
    s("test/rest-record.mjs", [], { domains: ["workout", "persistence"], seconds: 16 }),
    s("test/rest-timer.mjs", [], { domains: ["workout"], seconds: 157 }),
    s("test/shell-chrome-clearance.mjs", [], { domains: ["shell", "today", "progress", "history", "program"], seconds: 75 }),
    s("test/focus-mode.mjs", [], { domains: ["workout"], seconds: 55 }),
    s("test/focus-only-parity.mjs", [], { domains: ["workout"], seconds: 20 }),
    s("test/focus-session-sheet.mjs", [], { domains: ["workout"], seconds: 64 }),
    s("test/focus-exercise-actions.mjs", [], { domains: ["workout"], seconds: 45 }),
    s("test/slot-alternates.mjs", [], { domains: ["program", "workout", "history"], seconds: 25 }),
    s("test/focus-navigation.mjs", [], { domains: ["workout"], seconds: 24 }),
    // Measured per section (docs/ci.md, Shards); the 600s cap is unchanged.
    ...Object.entries({ stability: 79, large: 90, smallest: 68, context: 99, effort: 107,
      "test-set": 66, guess: 19, dismissal: 7, gestures: 16 }).map(([section, seconds]) =>
      s("test/focus-geometry.mjs", ["--only", section], { domains: ["workout"], seconds })),
    s("test/choice-rows-large-text.mjs", [], { domains: ["entry", "progress", "program"], seconds: 92 }),
    s("test/focus-space-summary.mjs", [], { domains: ["workout"], seconds: 111 }),
    s("test/manual-load-carry.mjs", [], { domains: ["workout"], seconds: 11 }),
    s("test/prefill-last-set.mjs", [], { domains: ["workout"], seconds: 31 }),
    s("test/summary-evidence.mjs", [], { domains: ["workout", "progress"], seconds: 14 }),
    s("test/why-sheet.mjs", [], { domains: ["workout", "library"], seconds: 55 }),
    s("test/fatigue-signal.mjs", [], { domains: ["workout", "today"], seconds: 10 }),
    s("test/focus-hero.mjs", [], { domains: ["workout"], seconds: 51 }),
    s("test/why-verb-locale.mjs", [], { domains: ["workout", "library"], seconds: 48 }),
    s("test/progress-navigation.mjs", [], { seconds: 18 }),
    s("test/progress-evidence.mjs", [], { seconds: 87 }),
    s("test/progress-guides.mjs", [], { seconds: 8 }),
    s("test/sheet-swipe-dismiss.mjs", [], { seconds: 32 }),
    s("test/motion-integration.mjs", [], { seconds: 171 }),
    s("test/session-summary.mjs", [], { domains: ["workout", "today", "history", "progress"], seconds: 83 }),
    s("test/exercise-display-name.mjs", [], { domains: ["workout", "history", "progress", "program", "today", "entry"], seconds: 62 }),
    s("test/simulation.mjs", [], {"domains": ["workout", "progress", "history"], "env": {"REPFORGE_SIM_WEEKS": "52", "REPFORGE_PROFILE": "1"}, "timeoutMs": 900000, seconds: 311 }),
    s("test/telemetry-runtime.mjs", [], { seconds: 182 }),
    s("test/install-transfer-telemetry.mjs", [], { seconds: 6 }),
    ...shards(UI_SYSTEM_SHARDS).map((shard) =>
      s("tools/check-ui-system.mjs", ["--shard", shard, "--frames"], { domains: RENDERED_DOMAINS, cost: "long", tier: "packet", timeoutMs: 900000, seconds: 175 })),
    ...shards(VISUAL_SHARDS).map((shard) =>
      s("tools/capture-ui-screens.mjs", ["--verify", "--shard", shard, "--without-role-frames"], { domains: RENDERED_DOMAINS, cost: "long", tier: "candidate", timeoutMs: 900000, seconds: 185,
        env: { CAPTURE_CONCURRENCY: "1" } })),
  ],
};

export const SUPPORT = {
  "test/state-schema.mjs": "State schema contracts run by the fast durable-outcome-contract suite.",
  "test/state-schema-shape.mjs": "Plan 088 C3 normalized-state shape contract; imported by state-schema.mjs, so it runs in the fast durable-outcome-contract suite.",
  "test/progression-engine-shape.mjs": "Plan 088 C3 recommendation shape contract; executed by progression-engine-plan067.mjs in the PR lane.",
  "test/program-compiler-shape.mjs": "Plan 088 C3 compiled-program and prescription shape contract; executed by program-compiler-plan067.mjs in the PR lane.",
  "test/workout-draft-shape.mjs": "Plan 088 C3 History projection shape contract; executed by workout-draft.mjs in the PR lane.",
  "test/profile-finish-browser.mjs": "Plan 084 successful-save profile delta, motion and return-path proofs executed by test/profile-browser.mjs.",
  "test/profile-ring-browser.mjs": "Plan 084 navigation, scope and transfer proofs executed by test/profile-browser.mjs.",
  "test/saved-profile.mjs": "Plan 084 saved-evidence profile proofs executed by test/progress-model.mjs in the PR lane.",
  "test/findings.mjs": "Plan 081 finding rules executed by test/progress-model.mjs in the PR lane.",
  "test/session-zero-browser.mjs": "Session-zero browser journeys executed by workout-finish-boundary.mjs in the PR lane.",
  "test/week-review-browser.mjs": "Plan 082 weekly facts journeys executed by test/progress-lifecycle.mjs in the PR lane.",
  "test/week-review.mjs": "Plan 082 weekly-facts assertions executed by test/progress-model.mjs in the PR lane.",
  "test/engine-standing.mjs": "Standing and frozen selection proofs executed by progression-engine-plan067.mjs in the PR lane.",
  "test/progression-history-regression.mjs": "Anonymized alpha-backup progression history regression proofs executed by progression-engine-plan067.mjs in the PR lane.",
  "test/effort-choice.mjs": "Plan 078 activation/default proof, composed into the PR program-entry-s4 owner.",
  "test/program-import-characterization.mjs": "Program import parsing and matching parity proofs executed by test/program-entry-contracts.mjs in the PR lane.",
  "test/prelude-state.mjs": "Plan 085 durable warm-up map proofs (merge, import, transfer eligibility, delete); every assertion runs from the PR workout-draft-storage owner.",
  "test/effort-ladder-migration.mjs": "Plan 078 boot migration proof; every assertion runs from the PR workout-draft-storage owner.",
  "test/starting-loads.mjs": "Opening-load and ramp arithmetic proofs executed by progression-engine-plan067.mjs in the PR lane; also runnable directly.",
  "test/warmup-suggestions.mjs": "Plan 085 pure warm-up suggestion policy proofs, executed by progression-engine-plan067.mjs in the PR lane; also runnable directly.",
  "test/entry-privacy.mjs": "Shared privacy characterization/oracles imported by the four scoped contracts.",
  "test/suites.mjs": "CI/local inventory, imported by tools/run-tests.mjs.",
  "test/browser.mjs": "Shared Playwright launcher and boot helpers.",
  "test/redirect-host.mjs": "Loopback host with the production /index.html redirect, imported by the launch-redirect suites.",
  "test/adaptive-build-fixture.mjs": "Plan 069 S4 Build program fixtures through the real entry hub and editors.",
  "test/browser-artifacts.mjs": "Diagnostic-only tracing, imported by browser.mjs.",
  "test/program-entry-a11y.mjs": "runProgramEntryA11y is executed by ui-system.mjs (PR) and accessibility.mjs (full).",
  "test/program-handoff-diff.mjs": "Plan 086 slice 3 slot diff; executed by program-transition-plan067.mjs.",
  "test/notify.mjs": "Notification delivery and fallback tests; executed by verification-recorder.mjs.",
  "test/app-audit-fixes.mjs": "Core app.js audit regression tests; executed by verification-recorder.mjs.",
  "test/entry-install-policy-matrix.mjs": "Pure install-policy decision matrix; executed by install-transfer-client-contract.mjs.",
  "test/local-preview.mjs": "Local preview cleanup tests; executed by ci.mjs.",
  "test/motion-headers-dnd.mjs": "Motion segmented-control, headers, and lazy dnd-kit tests; executed by pages-deploy-boundary.mjs.",
  "test/manual-matrix.mjs": "Manual fixture and reset helper for the physical-device gate, not a regression suite.",
  "test/first-run-shots.mjs": "Manual historical screenshot utility; canonical evidence uses tools/capture-ui-screens.mjs.",
  "test/focus-shots.mjs": "Manual focused screenshot utility, not a regression suite.",
  "test/library-shots.mjs": "Manual library screenshot utility, not a regression suite.",
  "test/pt-copy-shots.mjs": "Manual copy-review screenshot utility, not a regression suite.",
  "test/fixtures/": "Imported synthetic data and seed helpers, including the immutable old-worker fixture.",
  "test/lib/": "Shared test helpers imported by suites; each is proven by a test/ci.mjs case.",
  "test/generative/adapters/": "Production-module adapters imported by generative properties.",
  "test/generative/arbitraries/": "Generators imported by generative properties.",
  "test/generative/model/": "Independent models imported by generative properties.",
  "test/generative/properties/": "Executed by generative/run.mjs; self-test reconciles its property-module inventory.",
  "test/generative/regressions/": "Named regression fixtures imported by the property suites."
};

/**
 * Good tests: each caught at least one real mistake, a product bug or broken code on its way to a release, in CI or in an
 * agent's local run. The first list covers 2026-11-25 to 2026-12-25. A key is the whole command, file and arguments, and
 * the value says what it caught. `inventoryErrors` fails when a command leaves the lanes, and when a listed file gains a
 * command that has no line here. Stripes (`--shard`) and sections (`--only`) are one command: test/ci.mjs checks that
 * every part runs.
 * When a suite catches a real mistake, add its line in the pull request that fixes the mistake. To retire a good test,
 * delete its line and give the reason in the pull request. A suite that is not listed has only not caught anything yet;
 * that alone is no reason to delete it.
 */
export const GOOD_TESTS = {
  "tools/check-architecture.mjs": "New type errors, shadowed CSS rules, layer violations and stale file references in the docs.",
  "test/architecture-check.mjs": "A root parameter that broke a layer rule, and tests that read app source without a reason.",
  "tools/check-production-syntax.mjs": "New production files missing from the shipped-file list.",
  "tools/check-test-syntax.mjs": "A duplicate declaration that would have stopped a suite from loading.",
  "test/asset-revisions.mjs": "guide-registry.js changed without a new ?v=, so installed apps would have kept the old file.",
  "test/install-transfer-service.mjs": "Trainer studio files changed without a new REVISION, so open studios would have kept the old code. Runs studio/test/.",
  "test/pages-deploy-boundary.mjs": "A public landing string with no translation.",
  "test/i18n.mjs": "Unused, undeclared and badly punctuated strings after refactors.",
  "test/telemetry-unit.mjs": "A new event missing from the declared telemetry list.",
  "test/appearance.mjs": "A hard-coded #fff that ignored the dark theme.",
  "test/shared-setup-unit.mjs": "The usual training hour computed wrongly around midnight.",
  "test/schedule.mjs": "The usual training hour computed wrongly around midnight.",
  "test/generative/run.mjs --profile ci": "A rejected draft close that lost its rollback evidence.",
  "test/generative/self-test.mjs": "Draft cleanup reported as settled after a corrupt journal read. Holds the named regressions.",
  "test/adversarial-draft-transactions.mjs": "A stale tab that replaced another tab's draft.",
  "test/history-edit.mjs": "A History edit that lost the typed value when the row rendered again.",
  "test/install-transfer-import.mjs": "A regression in the import journey, fixed in app.js.",
  "test/landing-variants.mjs": "The language chosen on the public page was not kept on first run.",
  "test/install-modes.mjs": "The landing overflowed sideways in Portuguese at 200% text.",
  "test/program-entry-s4.mjs": "Carried review edits rebuilt the preview into an invalid setup draft.",
  "test/program-entry-picker-contract.mjs": "Onboarding Next never settled.",
  "test/program-review-lifetime.mjs": "Onboarding Next stayed disabled.",
  "test/program-transition-backup.mjs": "The early-finish confirm button was off-screen.",
  "test/focus-session-sheet.mjs": "The early-finish confirm button sat at 1023 px in a 568 px window.",
  "test/focus-only-parity.mjs": "The early-finish confirm buttons ran off the window at 200% text.",
  "test/per-side-engine-browser.mjs": "The early-finish confirm button was off-screen.",
  "test/native-feel.mjs": "The early-finish confirm button was off-screen, and a shelf layout error.",
  "test/focus-geometry.mjs": "Headings and rest figures clipped at 390 px and in Portuguese at 200% text.",
  "test/focus-space-summary.mjs": "The load line and chips cut under the segment bar.",
  "test/focus-mode.mjs": "A 36 px note control below the 44 px target, and a card head with the wrong height.",
  "test/accessibility.mjs": "Live buttons on the off-screen neighbour card.",
  "test/accessibility.mjs --touch-targets-320": "The same suite's 44 px target pass at 320 px.",
  "test/direction-d-gate.mjs": "Live buttons on the off-screen neighbour card.",
  "test/progress-evidence.mjs": "Review said 'Not enough sessions yet' while the baseline was building.",
  "test/progress-navigation.mjs": "Volume hidden on the Summary for a period that had not started.",
  "test/ui-screens.mjs": "A commit without its new screen frames.",
  "test/ui-system.mjs": "New states and controls with no entry in the role inventory.",
  "test/ui-system-checker.mjs": "Unapproved colour and size literals in styles.css, and states with no role entry.",
  "tools/check-ui-system.mjs --frames": "Controls with no role, and wrong roles fixed in app.js.",
};

export const commandArgs = (suite) => [...(suite.nodeArgs || []), suite.file, ...suite.args];
export const suiteId = (suite) => [suite.file, ...suite.args].join(" ").replace(/[^a-zA-Z0-9_-]+/g, "-");
export const BROWSER_LANES = new Set(["state", "entry", "workout", "privacy", "full-browser"]);
/** Every lane a suite can run in: the pure-Node lanes and the browser lanes. A lane outside it is a typo or a retired
 *  lane (#462), never "no browser needed". */
export const KNOWN_LANES = new Set(["fast", "service", "full-fast", ...BROWSER_LANES]);
/** Both lanes, for classification and local selection; CI runs each lane on its own. */
export const INVENTORY = { ...SUITES, ...FULL_SUITES };
export const suiteSeconds = (suite) => suite.seconds ?? DEFAULT_SECONDS[suite.cost] ?? DEFAULT_SECONDS.normal;

/** Parse `k/n` into a one-based shard index and count, rejecting anything else. */
export function parseShard(value) {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(String(value ?? ""));
  const index = match ? Number(match[1]) : NaN;
  const count = match ? Number(match[2]) : NaN;
  if (!match || index > count) throw new Error(`Shard must be k/n with 1 <= k <= n, got ${JSON.stringify(value)}`);
  return { index, count };
}

/**
 * Deterministic longest-processing-time packing: heaviest command first, each
 * into the currently lightest shard. Every command lands in exactly one shard,
 * so the union of `shard 1/n` … `shard n/n` is the whole browser inventory.
 */
export function shardSuites(entries, count) {
  if (!Number.isInteger(count) || count < 1) throw new Error(`Shard count must be a positive integer, got ${count}`);
  if (entries.length < count) throw new Error(`Cannot distribute ${entries.length} command(s) across ${count} non-empty shards`);
  const bins = Array.from({ length: count }, () => ({ seconds: 0, entries: [] }));
  const ordered = entries.map((entry, order) => ({ entry, order, seconds: suiteSeconds(entry.suite) }))
    .sort((a, b) => b.seconds - a.seconds || a.order - b.order);
  for (const item of ordered) {
    const bin = bins.reduce((lightest, candidate) => candidate.seconds < lightest.seconds ? candidate : lightest);
    bin.entries.push(item.entry);
    bin.seconds += item.seconds;
  }
  return bins.map((bin) => ({ seconds: bin.seconds,
    entries: [...bin.entries].sort((a, b) => entries.indexOf(a) - entries.indexOf(b)) }));
}

export function browserEntries(suites = SUITES) {
  return Object.entries(suites).filter(([lane]) => BROWSER_LANES.has(lane))
    .flatMap(([lane, entries]) => entries.map((suite) => ({ lane, suite })));
}

/** A command with its stripe or section removed: a split suite is one good test. */
const wholeCommand = (suite) => [suite.file, ...suite.args].join(" ").replace(/ --(?:shard|only) \S+/, "");

export function inventoryErrors(files, suites = INVENTORY, support = SUPPORT, good = GOOD_TESTS) {
  const errors = [];
  const commands = new Set();
  const ids = new Set();
  const scheduled = new Set();
  const available = new Set(files);
  const executableLanes = KNOWN_LANES;
  for (const [lane, entries] of Object.entries(suites)) {
    if (!executableLanes.has(lane)) errors.push(`Unknown lane: ${lane}`);
    if (!entries.length) errors.push(`Empty lane: ${lane}`);
    for (const entry of entries) {
      if (!available.has(entry.file)) errors.push(`Missing suite: ${entry.file}`);
      const command = JSON.stringify(commandArgs(entry));
      if (commands.has(command)) errors.push(`Duplicate command: ${command}`);
      commands.add(command);
      const id = suiteId(entry);
      if (!Array.isArray(entry.domains) || !entry.domains.length || entry.domains.some((domain) => !DOMAIN_VOCABULARY.has(domain))) errors.push(`Invalid domains: ${entry.file}`);
      if (!COST_VOCABULARY.has(entry.cost)) errors.push(`Invalid cost: ${entry.file}`);
      if (!TIER_VOCABULARY.has(entry.tier)) errors.push(`Invalid tier: ${entry.file}`);
      if (entry.seconds !== undefined && !(Number.isFinite(entry.seconds) && entry.seconds > 0)) errors.push(`Invalid seconds: ${id}`);
      if (ids.has(id)) errors.push(`Duplicate artifact id: ${id}`);
      ids.add(id);
      scheduled.add(entry.file);
    }
  }
  for (const file of files.filter((f) => /^test\/.+\.(mjs|js)$/.test(f))) {
    const reasons = Object.entries(support).filter(([path]) =>
      path.endsWith("/") ? file.startsWith(path) : file === path);
    if (!scheduled.has(file) && !reasons.some(([, reason]) => reason.trim())) {
      errors.push(`Unclassified test file: ${file}`);
    }
    if (scheduled.has(file) && reasons.length) errors.push(`Suite also excluded as support: ${file}`);
  }
  const running = new Set(Object.values(suites).flat().map(wholeCommand));
  const goodFiles = new Set(Object.keys(good).map((command) => command.split(" ")[0]));
  for (const [command, caught] of Object.entries(good)) {
    if (!running.has(command)) errors.push(`Good test no longer scheduled: ${command} (caught: ${caught})`);
  }
  for (const command of running) {
    if (goodFiles.has(command.split(" ")[0]) && !good[command]) errors.push(`Command of a good test without a line in GOOD_TESTS: ${command}`);
  }
  return errors;
}
