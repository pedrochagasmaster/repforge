#!/usr/bin/env node
/**
 * Pure-Node decision matrix tests for install-policy.js (extracted from test/entry-install-policy.mjs).
 *
 * Proves:
 * - Public API seam exports (evaluateInstallPolicy, recordInstallOffer, recordInstallDismissal, INSTALL_PROMPT_STATES)
 * - Full capability/platform matrix across unsupported, already-installed, ios-empty-handoff,
 *   ios-transfer, chromium-awaiting-value, eligible-milestone, cooldown, and manual-settings
 * - Milestone cadence (1 -> 3 -> recurring 30 days), anti-looping, clock reversal defense
 * - UI preference cadence transitions and fact isolation
 *
 * Run:
 *   node test/entry-install-policy-matrix.mjs
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const require = createRequire(import.meta.url);
const installPolicy = require("../install-policy.js");

export const INSTALL_PROMPT_STATES = Object.freeze([
  "unsupported",
  "already-installed",
  "ios-empty-handoff",
  "ios-transfer",
  "chromium-awaiting-value",
  "eligible-milestone",
  "cooldown",
  "manual-settings",
]);

export const MONTHLY_COOLDOWN_MS = 30 * 86400000;

export function run() {
  const results = { passed: 0, failed: 0, failures: [] };
  const phase = (title) => console.log(`\n${title}`);
  const assert = (condition, name, detail) => {
    if (condition) {
      results.passed++;
      console.log(`  ✓ ${name}`);
    } else {
      results.failed++;
      const message = detail ? `${name} -> ${detail}` : name;
      results.failures.push(message);
      console.log(`  ✗ ${name}`);
      if (detail != null) console.log(`    ${detail}`);
    }
  };

  console.log("Pure Install Policy Decision Matrix");

  phase("Phase 1: Pure Module Seam & Contract Export");
  {
    assert(
      typeof installPolicy.evaluateInstallPolicy === "function",
      "exports evaluateInstallPolicy(input)",
      typeof installPolicy.evaluateInstallPolicy
    );
    assert(
      typeof installPolicy.recordInstallOffer === "function",
      "exports recordInstallOffer(uiPrefs, options)",
      typeof installPolicy.recordInstallOffer
    );
    assert(
      typeof installPolicy.recordInstallDismissal === "function",
      "exports recordInstallDismissal(uiPrefs, options)",
      typeof installPolicy.recordInstallDismissal
    );
    assert(
      isDeepStrictEqual(installPolicy.INSTALL_PROMPT_STATES, INSTALL_PROMPT_STATES),
      "exports INSTALL_PROMPT_STATES vocabulary",
      JSON.stringify(installPolicy.INSTALL_PROMPT_STATES)
    );
    assert(
      installPolicy.MONTHLY_COOLDOWN_MS === MONTHLY_COOLDOWN_MS,
      "exports MONTHLY_COOLDOWN_MS constant",
      String(installPolicy.MONTHLY_COOLDOWN_MS)
    );
  }

  phase("Phase 2: Pure State Machine & Value Milestones Matrix");

  const evaluate = installPolicy.evaluateInstallPolicy;

  // Case 1: Unsupported environments & input immutability
  {
    const input = {
      platform: "other",
      hasInstallCapability: false,
      standalone: false,
      hasMeaningfulData: false,
      savedWorkoutsCount: 0,
    };
    const cloned = JSON.parse(JSON.stringify(input));
    const result = evaluate(input);
    assert(
      result.state === "unsupported" && result.eligible === false,
      "unsupported: other platform without capability evaluates to unsupported",
      JSON.stringify(result)
    );
    assert(isDeepStrictEqual(input, cloned), "input immutability: input is not mutated");

    const invalid = evaluate(null);
    assert(
      invalid.state === "unsupported" && invalid.eligible === false,
      "unsupported: null input fails closed to unsupported",
      JSON.stringify(invalid)
    );
  }

  // Case 2: iOS non-Safari browser (e.g. Chrome on iOS)
  {
    const result = evaluate({
      platform: "ios",
      isIOSSafari: false,
      hasInstallCapability: false,
      standalone: false,
      hasMeaningfulData: false,
      savedWorkoutsCount: 0,
    });
    assert(
      result.state === "unsupported" && result.eligible === false,
      "unsupported: iOS non-Safari evaluates to unsupported rather than dead prompt",
      JSON.stringify(result)
    );

    const manualNonSafari = evaluate({
      platform: "ios",
      isIOSSafari: false,
      standalone: false,
      source: "manual-settings",
    });
    assert(
      manualNonSafari.state === "unsupported" && manualNonSafari.eligible === false,
      "unsupported: manual Settings on iOS non-Safari evaluates to unsupported",
      JSON.stringify(manualNonSafari)
    );
  }

  // Case 3: Standalone display mode (already installed)
  {
    const chromiumInstalled = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: true,
      hasMeaningfulData: true,
      savedWorkoutsCount: 10,
    });
    assert(
      chromiumInstalled.state === "already-installed" && chromiumInstalled.eligible === false,
      "already-installed: standalone display mode suppresses install on Chromium",
      JSON.stringify(chromiumInstalled)
    );

    const iosInstalled = evaluate({
      platform: "ios",
      isIOSSafari: true,
      standalone: true,
      hasMeaningfulData: false,
      savedWorkoutsCount: 0,
    });
    assert(
      iosInstalled.state === "already-installed" && iosInstalled.eligible === false,
      "already-installed: standalone display mode suppresses install on iOS",
      JSON.stringify(iosInstalled)
    );
  }

  // Case 4: iOS empty handoff (no ordinary data, landing before program creation)
  {
    const emptyIos = evaluate({
      platform: "ios",
      isIOSSafari: true,
      standalone: false,
      hasMeaningfulData: false,
      savedWorkoutsCount: 0,
      setupProposalPresent: true,
    });
    assert(
      emptyIos.state === "ios-empty-handoff" && emptyIos.eligible === true,
      "ios-empty-handoff: iOS with no ordinary data offers install on landing before program creation",
      JSON.stringify(emptyIos)
    );
  }

  // Case 5: iOS meaningful data routes ONLY through Plan 053 transfer
  {
    const iosTransferAvailable = evaluate({
      platform: "ios",
      isIOSSafari: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 3,
      transferAvailable: true,
    });
    assert(
      iosTransferAvailable.state === "ios-transfer" && iosTransferAvailable.eligible === true,
      "ios-transfer: established-data iOS routes to Plan 053 temporary transfer when available",
      JSON.stringify(iosTransferAvailable)
    );

    const iosTransferUnavailable = evaluate({
      platform: "ios",
      isIOSSafari: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 3,
      transferAvailable: false,
    });
    assert(
      iosTransferUnavailable.state !== "ios-transfer" && iosTransferUnavailable.eligible === false,
      "safety invariant: established-data iOS must NOT offer install without Plan 053 transfer gate",
      JSON.stringify(iosTransferUnavailable)
    );
  }

  // Case 5b: iOS transfer promotion follows the same decline/third/monthly cadence
  {
    const base = {
      platform: "ios",
      isIOSSafari: true,
      standalone: false,
      hasMeaningfulData: true,
      transferAvailable: true,
    };
    const afterInitialDismissal = evaluate({
      ...base,
      savedWorkoutsCount: 2,
      uiPrefs: { installDismissedMilestone: 0, installDismissedAt: 1700000000000 },
      nowMs: 1700000100000,
    });
    assert(
      afterInitialDismissal.state === "cooldown" && afterInitialDismissal.eligible === false,
      "iOS cadence: declining the initial transfer offer waits for the third saved workout",
      JSON.stringify(afterInitialDismissal)
    );
    const thirdWorkout = evaluate({
      ...base,
      savedWorkoutsCount: 3,
      uiPrefs: { installDismissedMilestone: 0, installDismissedAt: 1700000000000 },
      nowMs: 1700000100000,
    });
    assert(
      thirdWorkout.state === "ios-transfer" && thirdWorkout.eligible === true && thirdWorkout.milestone === 3,
      "iOS cadence: Plan 053 transfer is offered again at the third saved workout",
      JSON.stringify(thirdWorkout)
    );
    const monthlyCooldown = evaluate({
      ...base,
      savedWorkoutsCount: 4,
      uiPrefs: { installLastOfferedMilestone: 3, installLastOfferedAt: 1700000000000 },
      nowMs: 1700000000000 + 15 * 86400000,
    });
    assert(
      monthlyCooldown.state === "cooldown" && monthlyCooldown.eligible === false,
      "iOS cadence: a milestone-3 transfer offer does not loop inside 30 days",
      JSON.stringify(monthlyCooldown)
    );
    const monthlyReturn = evaluate({
      ...base,
      savedWorkoutsCount: 4,
      uiPrefs: { installLastOfferedMilestone: 3, installLastOfferedAt: 1700000000000 },
      nowMs: 1700000000000 + 30 * 86400000,
    });
    assert(
      monthlyReturn.state === "ios-transfer" && monthlyReturn.eligible === true && monthlyReturn.milestone === 3,
      "iOS cadence: transfer promotion may return after 30 days",
      JSON.stringify(monthlyReturn)
    );
  }

  // Case 6: Chromium awaiting value (0 saved workouts)
  {
    const awaitingValue = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: false,
      savedWorkoutsCount: 0,
      uiPrefs: {},
    });
    assert(
      awaitingValue.state === "chromium-awaiting-value" && awaitingValue.eligible === false,
      "chromium-awaiting-value: Chromium with beforeinstallprompt suppresses prompt until first saved workout",
      JSON.stringify(awaitingValue)
    );
  }

  // Case 7: Chromium milestone 1 (first saved workout)
  {
    const milestone1 = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 1,
      uiPrefs: {},
    });
    assert(
      milestone1.state === "eligible-milestone" &&
        milestone1.eligible === true &&
        milestone1.milestone === 1,
      "eligible-milestone (1): Chromium becomes eligible after first saved workout",
      JSON.stringify(milestone1)
    );
  }

  // Case 8: Chromium anti-looping after offer without dismissal
  {
    const reLaunchMilestone1 = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 1,
      uiPrefs: {
        installLastOfferedMilestone: 1,
        installLastOfferedAt: 1700000000000,
      },
      nowMs: 1700000001000,
    });
    assert(
      reLaunchMilestone1.state === "cooldown" && reLaunchMilestone1.eligible === false,
      "anti-looping: automatic offer is recorded once and does not loop on every launch",
      JSON.stringify(reLaunchMilestone1)
    );
  }

  // Case 9: Cooldown between milestone 1 dismissal and milestone 3
  {
    const dismissedM1 = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 2,
      uiPrefs: {
        installDismissedMilestone: 1,
        installDismissedAt: 1700000000000,
      },
      nowMs: 1700000100000,
    });
    assert(
      dismissedM1.state === "cooldown" && dismissedM1.eligible === false,
      "cooldown: after milestone 1 dismissal, automatic prompt waits for milestone 3",
      JSON.stringify(dismissedM1)
    );
  }

  // Case 10: Milestone 3 reached after milestone 1 dismissal
  {
    const milestone3 = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 3,
      uiPrefs: {
        installDismissedMilestone: 1,
        installDismissedAt: 1700000000000,
      },
      nowMs: 1700000200000,
    });
    assert(
      milestone3.state === "eligible-milestone" &&
        milestone3.eligible === true &&
        milestone3.milestone === 3,
      "eligible-milestone (3): prompt re-offered after reaching third saved workout",
      JSON.stringify(milestone3)
    );
  }

  // Case 11: Cooldown after milestone 3 dismissal before 30 days
  {
    const dismissedM3Recent = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 4,
      uiPrefs: {
        installDismissedMilestone: 3,
        installDismissedAt: 1700000000000,
      },
      nowMs: 1700000000000 + 15 * 86400000,
    });
    assert(
      dismissedM3Recent.state === "cooldown" && dismissedM3Recent.eligible === false,
      "cooldown: after milestone 3 dismissal, prompt is suppressed within 30-day window",
      JSON.stringify(dismissedM3Recent)
    );
  }

  // Case 12: Monthly cadence reached (>= 30 days after milestone 3 dismissal)
  {
    const monthlyEligibleDismissal = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 5,
      uiPrefs: {
        installDismissedMilestone: 3,
        installDismissedAt: 1700000000000,
      },
      nowMs: 1700000000000 + 30 * 86400000,
    });
    assert(
      monthlyEligibleDismissal.state === "eligible-milestone" && monthlyEligibleDismissal.eligible === true,
      "eligible-milestone (monthly from dismissal): re-offered no more than monthly after milestone 3 dismissal",
      JSON.stringify(monthlyEligibleDismissal)
    );
  }

  // Case 13: Cooldown after milestone 3 offer without dismissal (< 30 days)
  {
    const offeredM3Recent = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 4,
      uiPrefs: {
        installLastOfferedMilestone: 3,
        installLastOfferedAt: 1700000000000,
      },
      nowMs: 1700000000000 + 15 * 86400000,
    });
    assert(
      offeredM3Recent.state === "cooldown" && offeredM3Recent.eligible === false,
      "cooldown: after milestone 3 offer without dismissal, prompt is suppressed within 30-day window",
      JSON.stringify(offeredM3Recent)
    );
  }

  // Case 14: Monthly cadence reached (>= 30 days after milestone 3 offer without dismissal)
  {
    const monthlyEligibleOffer = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 5,
      uiPrefs: {
        installLastOfferedMilestone: 3,
        installLastOfferedAt: 1700000000000,
      },
      nowMs: 1700000000000 + 30 * 86400000,
    });
    assert(
      monthlyEligibleOffer.state === "eligible-milestone" && monthlyEligibleOffer.eligible === true,
      "eligible-milestone (monthly from offer): re-offered after 30 days even if milestone 3 was not dismissed",
      JSON.stringify(monthlyEligibleOffer)
    );
  }

  // Case 15: Milestone 3 offer followed by dismissal: cooldown follows most recent interaction
  {
    const offerAndDismissRecent = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 4,
      uiPrefs: {
        installLastOfferedMilestone: 3,
        installLastOfferedAt: 1700000000000,
        installDismissedMilestone: 3,
        installDismissedAt: 1700000000000 + 5 * 86400000,
      },
      nowMs: 1700000000000 + 31 * 86400000,
    });
    assert(
      offerAndDismissRecent.state === "cooldown" && offerAndDismissRecent.eligible === false,
      "cooldown: when both offered and dismissed, cooldown respects latest interaction within 30 days",
      JSON.stringify(offerAndDismissRecent)
    );

    const offerAndDismissElapsed = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 4,
      uiPrefs: {
        installLastOfferedMilestone: 3,
        installLastOfferedAt: 1700000000000,
        installDismissedMilestone: 3,
        installDismissedAt: 1700000000000 + 5 * 86400000,
      },
      nowMs: 1700000000000 + 36 * 86400000,
    });
    assert(
      offerAndDismissElapsed.state === "eligible-milestone" && offerAndDismissElapsed.eligible === true,
      "eligible-milestone: becomes eligible once 30 days elapse after latest interaction",
      JSON.stringify(offerAndDismissElapsed)
    );
  }

  // Case 16: Local time defensive against clock reversal
  {
    const clockReversalDismissed = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 4,
      uiPrefs: {
        installDismissedMilestone: 3,
        installDismissedAt: 1700000000000,
      },
      nowMs: 1600000000000,
    });
    assert(
      clockReversalDismissed.state === "cooldown" && clockReversalDismissed.eligible === false,
      "clock reversal defense: negative time delta relative to dismissal remains in cooldown",
      JSON.stringify(clockReversalDismissed)
    );

    const clockReversalOffered = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 1,
      uiPrefs: {
        installLastOfferedMilestone: 1,
        installLastOfferedAt: 1700000000000,
      },
      nowMs: 1600000000000,
    });
    assert(
      clockReversalOffered.state === "cooldown" && clockReversalOffered.eligible === false,
      "clock reversal defense: negative time delta relative to offer remains in cooldown",
      JSON.stringify(clockReversalOffered)
    );
  }

  // Case 17: Manual Settings source ignores automatic cooldown
  {
    const settingsDuringCooldown = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: true,
      savedWorkoutsCount: 1,
      uiPrefs: {
        installDismissedMilestone: 1,
        installDismissedAt: 1700000000000,
      },
      source: "manual-settings",
    });
    assert(
      settingsDuringCooldown.state === "manual-settings" && settingsDuringCooldown.eligible === true,
      "manual-settings: Settings action is available during automatic cooldown",
      JSON.stringify(settingsDuringCooldown)
    );

    const settingsAwaitingValue = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: false,
      hasMeaningfulData: false,
      savedWorkoutsCount: 0,
      source: "manual-settings",
    });
    assert(
      settingsAwaitingValue.state === "manual-settings" && settingsAwaitingValue.eligible === true,
      "manual-settings: Settings action is available on Chromium even before milestone 1",
      JSON.stringify(settingsAwaitingValue)
    );

    const settingsInStandalone = evaluate({
      platform: "chromium",
      hasInstallCapability: true,
      standalone: true,
      source: "manual-settings",
    });
    assert(
      settingsInStandalone.state === "already-installed" && settingsInStandalone.eligible === false,
      "manual-settings: Settings action correctly yields to already-installed when in standalone",
      JSON.stringify(settingsInStandalone)
    );

    const settingsIosTransferMissing = evaluate({
      platform: "ios",
      isIOSSafari: true,
      standalone: false,
      hasMeaningfulData: true,
      transferAvailable: false,
      source: "manual-settings",
    });
    assert(
      settingsIosTransferMissing.state === "unsupported" && settingsIosTransferMissing.eligible === false,
      "manual-settings: iOS with meaningful data fails closed without Plan 053 transfer",
      JSON.stringify(settingsIosTransferMissing)
    );

    const settingsIosTransferOk = evaluate({
      platform: "ios",
      isIOSSafari: true,
      standalone: false,
      hasMeaningfulData: true,
      transferAvailable: true,
      source: "manual-settings",
    });
    assert(
      settingsIosTransferOk.state === "manual-settings" && settingsIosTransferOk.eligible === true,
      "manual-settings: iOS with meaningful data is eligible when Plan 053 transfer is available",
      JSON.stringify(settingsIosTransferOk)
    );
  }

  phase("Phase 3: UI Preference Cadence Transitions & Fact Isolation");
  {
    const { recordInstallOffer: recordOffer, recordInstallDismissal: recordDismissal } = installPolicy;

    const initialPrefs = Object.freeze({ theme: "system", lang: "en" });
    const offeredPrefs = recordOffer(initialPrefs, { milestone: 1, nowMs: 1700000000000 });

    assert(
      offeredPrefs.installLastOfferedMilestone === 1 &&
        offeredPrefs.installLastOfferedAt === 1700000000000 &&
        offeredPrefs.theme === "system",
      "recordInstallOffer: updates milestone and timestamp fields while preserving existing prefs",
      JSON.stringify(offeredPrefs)
    );

    const dismissedPrefs = recordDismissal(offeredPrefs, { milestone: 1, nowMs: 1700000050000 });
    assert(
      dismissedPrefs.installDismissedMilestone === 1 &&
        dismissedPrefs.installDismissedAt === 1700000050000 &&
        dismissedPrefs.installLastOfferedMilestone === 1,
      "recordInstallDismissal: updates dismissed milestone and timestamp",
      JSON.stringify(dismissedPrefs)
    );

    const forbiddenDomainKeys = [
      "program",
      "programMeta",
      "exercises",
      "customExercises",
      "log",
      "workout",
      "sets",
      "reps",
      "weights",
      "programHistory",
      "draft",
    ];
    const leakedKeys = Object.keys(dismissedPrefs).filter((k) => forbiddenDomainKeys.includes(k));
    assert(
      leakedKeys.length === 0,
      "fact isolation: UI prefs record install cadence without leaking program/workout domain data",
      JSON.stringify(leakedKeys)
    );
  }

  console.log(`\nInstall policy matrix: ${results.passed} passed, ${results.failed} failed`);
  if (results.failed > 0) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run();
}
