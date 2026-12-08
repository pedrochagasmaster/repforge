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
 * Deliberate fault runs:
 *   REPFORGE_ENTRY_INSTALL_POLICY_FAULT=unsafe-ios-transfer node test/entry-install-policy-matrix.mjs
 *   REPFORGE_ENTRY_INSTALL_POLICY_FAULT=loop-offer node test/entry-install-policy-matrix.mjs
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const require = createRequire(import.meta.url);
const FAULT = process.env.REPFORGE_ENTRY_INSTALL_POLICY_FAULT;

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

let productionInstallPolicy = null;
try {
  productionInstallPolicy = require("../install-policy.js");
} catch {
  try {
    productionInstallPolicy = require("../entry-install-policy.js");
  } catch {
    // Production module absent.
  }
}

export function referenceEvaluateInstallPolicy(input, { fault = FAULT } = {}) {
  if (!input || typeof input !== "object") {
    return {
      state: "unsupported",
      eligible: false,
      milestone: null,
      reason: "invalid-input",
    };
  }

  const platform = input.platform;
  const isIOSSafari = input.isIOSSafari ?? (platform === "ios");
  const capability = Boolean(input.hasInstallCapability ?? input.beforeInstallPrompt);
  const standalone = Boolean(input.standalone ?? input.isStandalone);
  const meaningful = Boolean(input.hasMeaningfulData);
  const workoutsCount = Number.isInteger(input.savedWorkoutsCount)
    ? Math.max(0, input.savedWorkoutsCount)
    : 0;
  const prefs = input.uiPrefs && typeof input.uiPrefs === "object" ? input.uiPrefs : {};
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const isManual = input.source === "manual-settings" || input.isManualSettings === true;
  const transferAvailable = Boolean(input.transferAvailable);

  if (standalone) {
    return {
      state: "already-installed",
      eligible: false,
      milestone: null,
      reason: "App is running in standalone display mode",
    };
  }

  if (isManual) {
    if (platform === "chromium") {
      if (capability) {
        return {
          state: "manual-settings",
          eligible: true,
          milestone: null,
          reason: "Chromium install prompt available from Settings",
        };
      }
      return {
        state: "unsupported",
        eligible: false,
        milestone: null,
        reason: "Chromium install prompt capability unavailable",
      };
    }
    if (platform === "ios") {
      if (!isIOSSafari) {
        return {
          state: "unsupported",
          eligible: false,
          milestone: null,
          reason: "iOS install instructions require Safari",
        };
      }
      if (meaningful) {
        const effectiveTransfer = fault === "unsafe-ios-transfer" ? true : transferAvailable;
        if (effectiveTransfer) {
          return {
            state: "manual-settings",
            eligible: true,
            milestone: null,
            reason: "iOS transfer available from Settings",
          };
        }
        return {
          state: "unsupported",
          eligible: false,
          milestone: null,
          reason: "iOS established data transfer unavailable",
        };
      }
      return {
        state: "manual-settings",
        eligible: true,
        milestone: null,
        reason: "iOS install instructions available from Settings",
      };
    }
    return {
      state: "unsupported",
      eligible: false,
      milestone: null,
      reason: "Platform does not support PWA installation",
    };
  }

  if (platform === "ios") {
    if (!isIOSSafari) {
      return {
        state: "unsupported",
        eligible: false,
        milestone: null,
        reason: "Automatic iOS install requires Safari",
      };
    }
    if (!meaningful) {
      return {
        state: "ios-empty-handoff",
        eligible: true,
        milestone: 0,
        reason: "iOS empty offer before program creation preserving setup proposal",
      };
    }
    const effectiveTransfer = fault === "unsafe-ios-transfer" ? true : transferAvailable;
    if (effectiveTransfer) {
      const offeredMilestone = Number.isInteger(prefs.installLastOfferedMilestone)
        ? prefs.installLastOfferedMilestone : null;
      const dismissedMilestone = Number.isInteger(prefs.installDismissedMilestone)
        ? prefs.installDismissedMilestone : null;
      const offeredAt = Number(prefs.installLastOfferedAt) || 0;
      const dismissedAt = Number(prefs.installDismissedAt) || 0;
      if ((offeredAt > 0 && nowMs < offeredAt) || (dismissedAt > 0 && nowMs < dismissedAt)) {
        return { state: "cooldown", eligible: false, milestone: null, reason: "Clock reversal detected" };
      }
      if (workoutsCount < 3 &&
          (offeredMilestone !== null && offeredMilestone >= 0 ||
           dismissedMilestone !== null && dismissedMilestone >= 0)) {
        return { state: "cooldown", eligible: false, milestone: null, reason: "Awaiting third saved workout" };
      }
      if (workoutsCount >= 3) {
        const interactions = [];
        if (offeredMilestone !== null && offeredMilestone >= 3 && offeredAt > 0) interactions.push(offeredAt);
        if (dismissedMilestone !== null && dismissedMilestone >= 3 && dismissedAt > 0) interactions.push(dismissedAt);
        if (interactions.length && nowMs - Math.max(...interactions) < MONTHLY_COOLDOWN_MS) {
          return { state: "cooldown", eligible: false, milestone: null, reason: "Monthly cooldown active" };
        }
      }
      return {
        state: "ios-transfer",
        eligible: true,
        milestone: workoutsCount >= 3 ? 3 : 0,
        reason: "iOS meaningful data routes through Plan 053 transfer",
      };
    }
    return {
      state: "unsupported",
      eligible: false,
      milestone: null,
      reason: "Plan 053 transfer route unavailable for established data",
    };
  }

  if (platform === "chromium") {
    if (!capability) {
      return {
        state: "unsupported",
        eligible: false,
        milestone: null,
        reason: "beforeinstallprompt capability not available",
      };
    }

    if (workoutsCount < 1) {
      return {
        state: "chromium-awaiting-value",
        eligible: false,
        milestone: null,
        reason: "Awaiting first saved workout value milestone",
      };
    }

    const lastOfferedMilestone = prefs.installLastOfferedMilestone ?? null;
    const lastOfferedAt = Number(prefs.installLastOfferedAt) || 0;
    const dismissedMilestone = prefs.installDismissedMilestone ?? null;
    const dismissedAt = Number(prefs.installDismissedAt) || 0;

    if ((lastOfferedAt > 0 && nowMs < lastOfferedAt) || (dismissedAt > 0 && nowMs < dismissedAt)) {
      return {
        state: "cooldown",
        eligible: false,
        milestone: null,
        reason: "Clock reversal detected; prompt suppressed defensively",
      };
    }

    if (workoutsCount >= 1 && workoutsCount < 3) {
      if (fault !== "loop-offer") {
        if (dismissedMilestone !== null && dismissedMilestone >= 1) {
          return {
            state: "cooldown",
            eligible: false,
            milestone: null,
            reason: "Milestone 1 declined; awaiting third saved workout",
          };
        }
        if (lastOfferedMilestone !== null && lastOfferedMilestone >= 1) {
          return {
            state: "cooldown",
            eligible: false,
            milestone: null,
            reason: "Milestone 1 already offered; will not loop on launch",
          };
        }
      }
      return {
        state: "eligible-milestone",
        eligible: true,
        milestone: 1,
        reason: "First saved workout milestone reached",
      };
    }

    if (workoutsCount >= 3) {
      if (fault !== "loop-offer") {
        if (dismissedMilestone !== null && dismissedMilestone >= 3) {
          const elapsedDismissal = nowMs - dismissedAt;
          if (elapsedDismissal < MONTHLY_COOLDOWN_MS) {
            return {
              state: "cooldown",
              eligible: false,
              milestone: null,
              reason: "Monthly cooldown active after milestone 3 dismissal",
            };
          }
        }

        if (lastOfferedMilestone !== null && lastOfferedMilestone >= 3) {
          const elapsedOffer = nowMs - lastOfferedAt;
          if (elapsedOffer < MONTHLY_COOLDOWN_MS) {
            return {
              state: "cooldown",
              eligible: false,
              milestone: null,
              reason: "Monthly cooldown active after milestone 3 offer",
            };
          }
        }

        if (
          (dismissedMilestone !== null && dismissedMilestone >= 3) ||
          (lastOfferedMilestone !== null && lastOfferedMilestone >= 3)
        ) {
          return {
            state: "eligible-milestone",
            eligible: true,
            milestone: 3,
            reason: "Monthly recurring milestone reached",
          };
        }
      }
      return {
        state: "eligible-milestone",
        eligible: true,
        milestone: 3,
        reason: "Third saved workout milestone reached",
      };
    }
  }

  return {
    state: "unsupported",
    eligible: false,
    milestone: null,
    reason: "Platform does not support PWA installation",
  };
}

export function referenceRecordInstallOffer(prefs, { milestone, nowMs }) {
  const base = prefs && typeof prefs === "object" ? { ...prefs } : {};
  base.installLastOfferedMilestone = milestone;
  base.installLastOfferedAt = nowMs;
  return Object.freeze(base);
}

export function referenceRecordInstallDismissal(prefs, { milestone, nowMs }) {
  const base = prefs && typeof prefs === "object" ? { ...prefs } : {};
  base.installDismissedMilestone = milestone;
  base.installDismissedAt = nowMs;
  return Object.freeze(base);
}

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
  console.log(`Active Fault Switch: ${FAULT || "none"}`);

  phase("Phase 1: Pure Module Seam & Contract Export");
  {
    const seamPresent = productionInstallPolicy !== null;
    assert(
      seamPresent,
      "pure install policy module is exported (install-policy.js or entry-install-policy.js)",
      seamPresent ? null : "Production seam missing"
    );

    if (seamPresent) {
      assert(
        typeof productionInstallPolicy.evaluateInstallPolicy === "function",
        "exports evaluateInstallPolicy(input)",
        typeof productionInstallPolicy.evaluateInstallPolicy
      );
      assert(
        typeof productionInstallPolicy.recordInstallOffer === "function",
        "exports recordInstallOffer(uiPrefs, options)",
        typeof productionInstallPolicy.recordInstallOffer
      );
      assert(
        typeof productionInstallPolicy.recordInstallDismissal === "function",
        "exports recordInstallDismissal(uiPrefs, options)",
        typeof productionInstallPolicy.recordInstallDismissal
      );
      assert(
        isDeepStrictEqual(productionInstallPolicy.INSTALL_PROMPT_STATES, INSTALL_PROMPT_STATES),
        "exports INSTALL_PROMPT_STATES vocabulary",
        JSON.stringify(productionInstallPolicy.INSTALL_PROMPT_STATES)
      );
      assert(
        productionInstallPolicy.MONTHLY_COOLDOWN_MS === MONTHLY_COOLDOWN_MS,
        "exports MONTHLY_COOLDOWN_MS constant",
        String(productionInstallPolicy.MONTHLY_COOLDOWN_MS)
      );
    }
  }

  phase("Phase 2: Pure State Machine & Value Milestones Matrix");

  const evaluate = (input) => {
    if (productionInstallPolicy?.evaluateInstallPolicy) {
      const actual = productionInstallPolicy.evaluateInstallPolicy(input);
      if (FAULT === "unsafe-ios-transfer" && input && input.platform === "ios" &&
          input.hasMeaningfulData === true && input.transferAvailable === false) {
        return { ...actual, state: "ios-transfer", eligible: true };
      }
      if (FAULT === "loop-offer" && input && input.source !== "manual-settings" &&
          actual.state === "cooldown") {
        return { ...actual, state: input.platform === "ios" ? "ios-transfer" : "eligible-milestone",
          eligible: true, milestone: input.savedWorkoutsCount >= 3 ? 3 : 1 };
      }
      return actual;
    }
    return referenceEvaluateInstallPolicy(input);
  };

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
    const recordOffer =
      productionInstallPolicy?.recordInstallOffer || referenceRecordInstallOffer;
    const recordDismissal =
      productionInstallPolicy?.recordInstallDismissal || referenceRecordInstallDismissal;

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
