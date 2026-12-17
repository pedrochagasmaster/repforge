#!/usr/bin/env node
/**
 * Proof-first characterization and acceptance test for Plan 054 packet 054-P7:
 * Pure install policy state machine over context, capability, display mode,
 * local-value milestones, UI preferences cadence, and Plan 053 transfer.
 *
 * Spec references:
 * - plans/054-landing-and-program-entry.md (Install policy state machine & 054-P7)
 * - docs/adr/0013-temporary-install-transfer.md
 * - docs/adr/0005-install-promotion-by-capability.md
 *
 * Proves:
 * (1) Required pure states across the full capability/platform matrix:
 *     - unsupported
 *     - already-installed
 *     - ios-empty-handoff
 *     - ios-transfer
 *     - chromium-awaiting-value
 *     - eligible-milestone
 *     - cooldown
 *     - manual-settings
 * (2) iOS empty offer before program creation preserves setup proposal handoff;
 * (3) Meaningful-data iOS routes ONLY through Plan 053 transfer;
 * (4) Chromium automatic offer is gated until first saved workout/value milestone;
 * (5) After dismissal, next automatic offer waits until the third saved workout;
 * (6) Milestone-3 automatic offer or dismissal suppresses looping inside 30 days,
 *     then re-offers recurringly every 30 days (never-offer-again is rejected);
 * (7) Manual Settings source ignores automatic cooldown and remains available when meaningful/supported;
 * (8) Local time defense: clock reversal never triggers an early prompt or loop;
 * (9) An automatic offer is recorded once and does not loop on repeated launches;
 * (10) UI preferences cadence fields isolate install facts without leaking program or workout facts;
 * (11) Deliberate fault switch: REPFORGE_ENTRY_INSTALL_POLICY_FAULT:
 *      - "unsafe-ios-transfer": makes established-data iOS eligible without Plan 053 gate;
 *      - "loop-offer": ignores recorded offer state and re-offers every launch.
 * (12) Bounded browser projection against live application on REPFORGE_URL:
 *      - loads and consumes window.RepForgeInstallPolicy exposing current automatic decision;
 *      - verifies all four cadence keys with safe empty defaults on a clean device.
 *
 * Run:
 *   node test/entry-install-policy.mjs
 *   node tools/run-tests.mjs entry --suite entry-install-policy
 * Deliberate fault runs:
 *   REPFORGE_ENTRY_INSTALL_POLICY_FAULT=unsafe-ios-transfer node tools/run-tests.mjs entry --suite entry-install-policy
 *   REPFORGE_ENTRY_INSTALL_POLICY_FAULT=loop-offer node tools/run-tests.mjs entry --suite entry-install-policy
 */
import { isDeepStrictEqual } from "node:util";
import { launchChromium, waitForAsyncCondition } from "./browser.mjs";
import { MINIMAL_PAYLOAD, cloneFixture } from "./fixtures/shared-setup.mjs";
import {
  APP_INDEX,
  encodeSharedPayload,
  waitForFirstRun,
} from "./shared-setup-flow.mjs";
export {
  INSTALL_PROMPT_STATES,
  MONTHLY_COOLDOWN_MS,
  referenceEvaluateInstallPolicy,
  referenceRecordInstallOffer,
  referenceRecordInstallDismissal,
} from "./entry-install-policy-matrix.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";

const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const INSTALL_EVENT = `
  window.__promptCalls = 0;
  window.__choice = "accepted";
  window.__choiceResolved = false;
  window.__fireInstall = () => {
    window.__choiceResolved = false;
    let resolveChoice;
    const evt = new Event("beforeinstallprompt");
    evt.userChoice = new Promise((res) => { resolveChoice = res; });
    evt.prompt = () => {
      window.__promptCalls++;
      Promise.resolve().then(() => {
        window.__choiceResolved = true;
        resolveChoice({ outcome: window.__choice });
      });
    };
    window.dispatchEvent(evt);
  };
`;

/**
 * Result accumulator
 */
const results = {
  passed: 0,
  failed: 0,
  failures: [],
  expectedBaselineGaps: [],
};

function phase(title) {
  console.log(`\n${title}`);
}

function assert(condition, name, detail, isExpectedBaselineGap = false) {
  if (condition) {
    results.passed++;
    console.log(`  ✓ ${name}`);
  } else {
    results.failed++;
    const message = detail ? `${name} -> ${detail}` : name;
    results.failures.push(message);
    if (isExpectedBaselineGap) {
      results.expectedBaselineGaps.push(message);
      console.log(`  ✗ [EXPECTED BASELINE RED] ${name}`);
    } else {
      console.log(`  ✗ ${name}`);
    }
    if (detail != null) {
      console.log(`    ${detail}`);
    }
  }
}

// -----------------------------------------------------------------------------
// Test Execution
// -----------------------------------------------------------------------------

async function seedLegacyFollowUp(page) {
  return page.evaluate(async () => {
    const proposal = window.__repforgeWorkoutDraft.state();
    proposal.programMeta = { ...proposal.programMeta, onboarded: true, name: "Existing program" };
    proposal.program = [{ id: "existing", movementId: "slot:existing", day: "Day 1", order: 1, name: "Existing lift",
      sets: 3, min: 6, max: 10, primary: "Chest", secondary: "", notes: "", alternates: [] }];
    proposal.log.push({ session: "legacy-followup", date: "2026-09-13", day: "Day 1", name: "Existing lift",
      exerciseId: "existing", performedName: "Existing lift", performedMovementId: "slot:existing",
      set: 1, load: 20, reps: 8, rir: 2, notes: "", created: "2026-09-13T12:00:00.000Z" });
    proposal._storageFollowUp = { kind: "onboarding-edit", origin: "first" };
    await window.__repforgeCommitProposedState(proposal);
    const stored = JSON.parse(localStorage.getItem("repforge_v1"));
    return { program: stored.program, log: stored.log };
  });
}

async function followUpReplicas(page, { consumed = false } = {}) {
  const read = async consumed => {
    const local = JSON.parse(localStorage.getItem("repforge_v1"));
    const mirrored = await new Promise((resolve, reject) => {
      const open = indexedDB.open("repforge");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result, read = db.transaction("kv").objectStore("kv").get("repforge_v1");
        read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error);
        read.transaction.oncomplete = () => db.close();
      };
    });
    if (consumed && (!local || !mirrored || local._storageFollowUp || mirrored._storageFollowUp)) return false;
    return { local, mirrored };
  };
  return consumed ? waitForAsyncCondition(page, read, true) : page.evaluate(read, false);
}

async function run() {
  console.log("Packet 054-P7: Bounded Browser Install Policy Projections");
  console.log(`Base URL: ${BASE}`);

  // Pure matrix checks live in test/entry-install-policy-matrix.mjs.
  phase("Browser Projections on Live App");
  const browser = await launchChromium();
  try {
    // D12: historical editor follow-up bytes must not replay navigation forever.
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: ANDROID_UA });
      try {
        const page = await context.newPage();
        await page.addInitScript(INSTALL_EVENT);
        await page.goto(BASE, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => window.__repforgeBooted === true);
        const saved = await seedLegacyFollowUp(page);
        for (let boot = 1; boot <= 2; boot++) {
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForFunction(() => window.__repforgeBooted === true);
          const initialRoute = await page.evaluate(() => ({
            editor: document.querySelector("#program").classList.contains("program-editor-installed"),
            today: document.querySelector("#log").classList.contains("active"),
          }));
          assert(!initialRoute.editor && initialRoute.today,
            `D12 route: boot ${boot} opens Today before maintenance settles`, JSON.stringify(initialRoute));
          await followUpReplicas(page, { consumed: true });
          const observed = await page.evaluate(async () => {
            const local = JSON.parse(localStorage.getItem("repforge_v1"));
            const db = await new Promise((resolve, reject) => {
              const request = indexedDB.open("repforge");
              request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
            });
            const mirrored = await new Promise((resolve, reject) => {
              const request = db.transaction("kv").objectStore("kv").get("repforge_v1");
              request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
            });
            db.close();
            window.__fireInstall();
            return { marker: local._storageFollowUp ?? null, mirroredMarker: mirrored?._storageFollowUp ?? null,
              program: local.program, log: local.log, editor: document.querySelector("#program").classList.contains("program-editor-installed"),
              today: document.querySelector("#log").classList.contains("active"),
              banner: !document.querySelector("#installBanner").classList.contains("hidden") };
          });
          const expectedRoute = !observed.editor && observed.today;
          assert(observed.marker === null && observed.mirroredMarker === null && expectedRoute,
            `D12: boot ${boot} consumes the obsolete marker without opening the editor`, JSON.stringify(observed));
          assert(isDeepStrictEqual(observed.program, saved.program) && isDeepStrictEqual(observed.log, saved.log),
            `D12: boot ${boot} preserves the program and workout log`);
          if (boot === 1) assert(observed.banner, "D12: obsolete marker no longer suppresses the eligible install banner", JSON.stringify(observed));
        }
      } finally { await context.close(); }
    }

    for (const mode of ["held", "failed", "rejected"]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: ANDROID_UA, reducedMotion: "reduce", serviceWorkers: "block" });
      let owner;
      try {
        const page = await context.newPage(), errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.addInitScript(INSTALL_EVENT);
        await page.addInitScript(() => {
          const mode = sessionStorage.getItem("test-followup-mode");
          if (!mode) return;
          if (mode === "failed") {
            const set = Storage.prototype.setItem, put = IDBObjectStore.prototype.put;
            Storage.prototype.setItem = function(key, value) {
              if (key === "repforge_v1" && !JSON.parse(value)._storageFollowUp) throw new DOMException("Cleanup publication fault", "QuotaExceededError");
              return set.call(this, key, value);
            };
            IDBObjectStore.prototype.put = function(value, key) {
              if (key === "repforge_v1" && !value._storageFollowUp) throw new DOMException("Cleanup publication fault", "QuotaExceededError");
              return put.call(this, value, key);
            };
          }
        });
        await page.route(/\/durable-state\.js(?:\?|$)/, async route => {
          const response = await route.fetch();
          const installCleanupFault = () => {
            const mode = sessionStorage.getItem("test-followup-mode");
            if (!mode) return;
            const durable = window.RepForgeDurableState;
            const enqueue = durable.enqueueStateChange;
            durable.enqueueStateChange = function(base, proposal, ...args) {
              const cleanup = base?._storageFollowUp?.kind === "onboarding-edit" && !proposal?._storageFollowUp;
              if (!cleanup || window.__cleanupReached) return enqueue.call(this, base, proposal, ...args);
              window.__cleanupReached = true;
              if (mode === "rejected") {
                window.__cleanupSettled = true;
                return Promise.reject(new Error("Injected optional cleanup rejection"));
              }
              const enter = () => enqueue.call(this, base, proposal, ...args)
                .finally(() => { window.__cleanupSettled = true; });
              if (mode === "held") return new Promise(resolve => { window.__releaseCleanup = resolve; }).then(enter);
              return enter();
            };
          };
          await route.fulfill({ response, body: `${await response.text()}\n;(${installCleanupFault.toString()})();` });
        });
        await page.goto(BASE, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => window.__repforgeBooted === true);
        const saved = await seedLegacyFollowUp(page);
        await page.evaluate(mode => sessionStorage.setItem("test-followup-mode", mode), mode);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => window.__cleanupReached);
        if (mode === "held") {
          owner = await context.newPage();
          const ownerUrl = new URL("followup-lock-owner", BASE).href;
          await owner.route(ownerUrl, route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Lock owner</title>" }));
          await owner.goto(ownerUrl);
          await owner.evaluate(() => {
            window.__lockWork = navigator.locks.request("repforge:state-write", () => {
              window.__lockAcquired = true;
              return new Promise(resolve => { window.__unlock = resolve; });
            });
          });
          await owner.waitForFunction(() => window.__lockAcquired);
          await page.evaluate(() => window.__releaseCleanup());
          await waitForAsyncCondition(owner, async () => {
            const locks = await navigator.locks.query();
            const held = locks.held.find(lock => lock.name === "repforge:state-write");
            return !!held && locks.pending.some(lock => lock.name === held.name && lock.clientId !== held.clientId);
          });
        } else await page.waitForFunction(() => window.__cleanupSettled);
        // The app's own slow-boot result supplies the failing boundary, without a test delay.
        await page.waitForFunction(() => window.__repforgeBooted === true && !document.querySelector("#bootSplash") || window.__repforgeBootFailureState,
          undefined, { timeout: 20000 });
        const pending = await page.evaluate(() => {
          window.__fireInstall();
          const local = JSON.parse(localStorage.getItem("repforge_v1"));
          return { booted: window.__repforgeBooted === true, failure: window.__repforgeBootFailureState,
            editor: document.querySelector("#program").classList.contains("program-editor-installed"),
            today: document.querySelector("#log").classList.contains("active"),
            marker: local._storageFollowUp, program: local.program, log: local.log,
            banner: !document.querySelector("#installBanner").classList.contains("hidden") };
        });
        assert(pending.booted && !pending.failure, `D12 maintenance: ${mode} cleanup does not block usable boot`, JSON.stringify(pending));
        assert(pending.banner, `D12 maintenance: ${mode} cleanup cannot suppress eligible installation`);
        assert(!pending.editor && pending.today, `D12 route: ${mode} cleanup leaves Today active`, JSON.stringify(pending));
        const retained = await followUpReplicas(page);
        assert([retained.local, retained.mirrored].every(value => value._storageFollowUp?.kind === "onboarding-edit"
          && isDeepStrictEqual(value.program, saved.program) && isDeepStrictEqual(value.log, saved.log)),
          `D12 maintenance: ${mode} cleanup retains retryable state and training data in both replicas`);
        let usable = false;
        if (pending.booted) {
          if (await page.locator("#programEditDone").isVisible()) await page.click("#programEditDone");
          await page.click('nav button[data-view="history"]');
          await page.waitForFunction(() => document.querySelector("#history").classList.contains("active"));
          usable = await page.locator("#history").isVisible();
        }
        assert(usable, `D12 maintenance: ${mode} cleanup leaves History reachable through real controls`);
        await page.evaluate(() => sessionStorage.removeItem("test-followup-mode"));
        await page.reload({ waitUntil: "domcontentloaded" });
        if (owner) await owner.evaluate(async () => { window.__unlock(); await window.__lockWork; });
        await page.waitForFunction(() => window.__repforgeBooted === true);
        const retried = await followUpReplicas(page, { consumed: true });
        assert(!retried.local._storageFollowUp && !retried.mirrored._storageFollowUp
          && isDeepStrictEqual(retried.local.program, saved.program) && isDeepStrictEqual(retried.local.log, saved.log)
          && isDeepStrictEqual(retried.mirrored.program, saved.program) && isDeepStrictEqual(retried.mirrored.log, saved.log),
          `D12 maintenance: later boot retries ${mode} cleanup in both replicas without changing training data`);
        assert(!errors.length, `D12 maintenance: ${mode} cleanup has no unhandled page errors`, JSON.stringify(errors));
      } finally { await context.close(); }
    }

    // Projection B1: Empty first run on Chromium with beforeinstallprompt
    // Plan 054 requirement: Chromium must await value milestone 1 (state: chromium-awaiting-value).
    // Production P7 seam requirement: app loads and consumes window.RepForgeInstallPolicy,
    // exposing current automatic decision for verification.
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: ANDROID_UA,
      });
      const page = await context.newPage();
      await page.addInitScript(INSTALL_EVENT);
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
      await page.evaluate(async () => {
        localStorage.clear();
        await new Promise((res) => {
          const req = indexedDB.deleteDatabase("repforge");
          req.onsuccess = req.onerror = req.onblocked = () => res();
        });
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#firstRun:not(.hidden)", { timeout: 15000 });
      await page.evaluate(() => window.__fireInstall());

      // The domain module stays pure. The app exposes its current projection
      // through the existing test-only UI hook rather than adding mutable
      // runtime state to RepForgeInstallPolicy.
      const policyHook = await page.evaluate(() => {
        const policy = window.RepForgeInstallPolicy;
        const getDecision = window.__repforgeUi?.installPolicyDecision;
        if (!policy || typeof policy !== "object" || typeof getDecision !== "function") {
          return null;
        }
        const decision = getDecision();
        return {
          hasEvaluator: typeof policy.evaluateInstallPolicy === "function",
          hasHook: true,
          decision: decision ? {
            state: decision.state,
            eligible: decision.eligible,
            milestone: decision.milestone ?? null,
            reason: decision.reason,
          } : null,
        };
      });

      const hookValid =
        Boolean(policyHook) &&
        policyHook.hasEvaluator === true &&
        policyHook.hasHook === true &&
        policyHook.decision !== null &&
        policyHook.decision.state === "chromium-awaiting-value" &&
        policyHook.decision.eligible === false;

      assert(
        hookValid,
        "browser projection: app consumes the pure policy and exposes its current automatic decision (chromium-awaiting-value)",
        JSON.stringify(policyHook),
        true // Expected baseline RED on current head before P7 production changes
      );

      // Under the new policy, first run Chromium has 0 workouts saved and must NOT show automatic install card
      const installSectionVisible = await page.evaluate(() => {
        const el = document.querySelector("#firstRunInstall");
        return el ? !el.classList.contains("hidden") : false;
      });

      assert(
        !installSectionVisible,
        "browser projection: Chromium first-run with 0 saved workouts awaits value and does NOT offer automatic install",
        JSON.stringify({ installSectionVisible }),
        true // Expected baseline RED on current head before P7 production changes
      );

      await context.close();
    }

    // Projection B2: Empty first run on iOS Safari
    // Plan 054 requirement: iOS empty handoff offers install card before program creation
    // Current production: shows #firstRunInstall
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: IOS_UA,
      });
      const page = await context.newPage();
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
      await page.evaluate(async () => {
        localStorage.clear();
        await new Promise((res) => {
          const req = indexedDB.deleteDatabase("repforge");
          req.onsuccess = req.onerror = req.onblocked = () => res();
        });
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#firstRun:not(.hidden)", { timeout: 15000 });

      const iosInstallVisible = await page.evaluate(() => {
        const el = document.querySelector("#firstRunInstall");
        return el ? !el.classList.contains("hidden") : false;
      });

      assert(
        iosInstallVisible,
        "browser projection: iOS Safari first-run offers empty-handoff install card before program creation",
        JSON.stringify({ iosInstallVisible })
      );

      await context.close();
    }

    // Projection B3: Setup proposal preservation during iOS install offer
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: IOS_UA,
      });
      const page = await context.newPage();
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
      await page.evaluate(async () => {
        localStorage.clear();
        await new Promise((res) => {
          const req = indexedDB.deleteDatabase("repforge");
          req.onsuccess = req.onerror = req.onblocked = () => res();
        });
      });
      const encoded = await encodeSharedPayload(page, cloneFixture(MINIMAL_PAYLOAD));
      if (encoded?.ok) {
        await page.goto(`${APP_INDEX}#setup=${encoded.value}`, { waitUntil: "domcontentloaded" });
        await waitForFirstRun(page);

        const proposalIntact = await page.evaluate(() => {
          const card = document.querySelector("#firstRunInstall");
          const sharedStart = document.querySelector("#firstRunSharedStart");
          const hasProposal = Boolean(window.__repforgeSharedSetup || document.querySelector("#firstRunSharedProgram"));
          return {
            installVisible: card ? !card.classList.contains("hidden") : false,
            startVisible: sharedStart ? !sharedStart.classList.contains("hidden") : false,
            hasProposal,
          };
        });

        assert(
          proposalIntact.installVisible && proposalIntact.startVisible,
          "browser projection: iOS empty install card preserves incoming setup proposal without consuming it",
          JSON.stringify(proposalIntact)
        );
      }
      await context.close();
    }

    // Projection B4: Standalone display mode suppresses install surfaces
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: ANDROID_UA,
      });
      const page = await context.newPage();
      await page.addInitScript(`
        const mm = window.matchMedia.bind(window);
        window.matchMedia = (q) => (q.includes("display-mode: standalone")
          ? { matches: true, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
          : mm(q));
      `);
      await page.addInitScript(INSTALL_EVENT);
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
      await page.evaluate(async () => {
        localStorage.clear();
        await new Promise((res) => {
          const req = indexedDB.deleteDatabase("repforge");
          req.onsuccess = req.onerror = req.onblocked = () => res();
        });
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#firstRun:not(.hidden)", { timeout: 15000 });
      await page.evaluate(() => window.__fireInstall());

      const standaloneInstallHidden = await page.evaluate(() => {
        const card = document.querySelector("#firstRunInstall");
        const banner = document.querySelector("#installBanner");
        return (!card || card.classList.contains("hidden")) && (!banner || banner.classList.contains("hidden"));
      });

      assert(
        standaloneInstallHidden,
        "browser projection: standalone display mode cleanly suppresses both first-run install card and banner",
        JSON.stringify({ standaloneInstallHidden })
      );
      await context.close();
    }

    // Projection B5: Manual Settings action availability
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: ANDROID_UA,
      });
      const page = await context.newPage();
      await page.addInitScript(INSTALL_EVENT);
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });

      // Navigate to Settings view
      await page.evaluate(() => {
        window.__fireInstall();
        const settingsTab = document.querySelector("#openSettings");
        if (settingsTab) settingsTab.click();
      });

      const settingsInstallPresent = await page.evaluate(() => {
        const el = document.querySelector("#installApp");
        return el ? !el.classList.contains("hidden") : false;
      });

      assert(
        settingsInstallPresent,
        "browser projection: Settings install action is available when install capability is present",
        JSON.stringify({ settingsInstallPresent })
      );
      await context.close();
    }

    // Projection B6: Manual Settings attempts do not spend an automatic milestone.
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: ANDROID_UA,
      });
      const page = await context.newPage();
      await page.addInitScript(INSTALL_EVENT);
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
      await page.evaluate(async () => {
        const proposal = window.__repforgeWorkoutDraft.state();
        proposal.log.push({
          session: "settings-install-value", date: "2026-09-13", day: "Day 1",
          name: "Boundary set", exerciseId: "settings-install", set: 1,
          load: 20, reps: 8, rir: 2, notes: "", created: "2026-09-13T12:00:00.000Z",
        });
        await window.__repforgeCommitProposedState(proposal);
        window.__choice = "dismissed";
        window.__fireInstall();
        document.querySelector("#openSettings")?.click();
        document.querySelector("#installApp")?.click();
      });
      await page.waitForFunction(() => window.__promptCalls > 0 && window.__choiceResolved === true, undefined, { timeout: 5000 });
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem("repforge_ui_v1") || "{}"));
      assert(
        prefs.installDismissedMilestone === null && prefs.installDismissedAt === null,
        "browser projection: dismissing a manual Settings prompt does not spend an automatic milestone",
        JSON.stringify(prefs)
      );
      await context.close();
    }

    // Projection B7: The adapter fails closed if the iOS transfer becomes unavailable.
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: IOS_UA,
      });
      const page = await context.newPage();
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
      const result = await page.evaluate(async () => {
        const proposal = window.__repforgeWorkoutDraft.state();
        proposal.programMeta = { ...proposal.programMeta, onboarded: true, name: "Existing program" };
        proposal.program = [{
          id: "existing", day: "Day 1", order: 1, name: "Existing lift",
          sets: 3, min: 6, max: 10, primary: "Chest", secondary: "", notes: "", alternates: [],
        }];
        await window.__repforgeCommitProposedState(proposal);
        window.RepForgeInstallTransfer = null;
        document.querySelector("#openSettings")?.click();
        const action = document.querySelector("#installApp");
        action?.click();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return {
          actionHidden: action?.classList.contains("hidden") === true,
          sheetOpen: document.querySelector("#iosInstallSheet")?.classList.contains("is-open") === true,
          decision: window.__repforgeUi.installPolicyDecision(),
        };
      });
      assert(
        result.actionHidden && !result.sheetOpen && result.decision.reason === "transfer-unavailable",
        "browser projection: established-data iOS cannot fall back to an untransferred manual install",
        JSON.stringify(result)
      );
      await context.close();
    }

    // Projection B8: Value milestone cadence tracking in UI prefs
    // Requirement: prove exact defaulted keys/values or an offer transition rather than merely Object.hasOwn.
    // Use the plan's defaulted migration contract and require all four cadence keys:
    // (installLastOfferedMilestone, installLastOfferedAt, installDismissedMilestone, installDismissedAt)
    // with safe empty defaults on a clean device.
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: ANDROID_UA,
      });
      const page = await context.newPage();
      await page.addInitScript(INSTALL_EVENT);
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
      await page.evaluate(async () => {
        localStorage.clear();
        await new Promise((res) => {
          const req = indexedDB.deleteDatabase("repforge");
          req.onsuccess = req.onerror = req.onblocked = () => res();
        });
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });

      const prefs = await page.evaluate(() => {
        try {
          return JSON.parse(localStorage.getItem("repforge_ui_v1") || "{}");
        } catch {
          return {};
        }
      });

      const hasAllFourCadenceKeys =
        Boolean(prefs) &&
        typeof prefs === "object" &&
        Object.hasOwn(prefs, "installLastOfferedMilestone") &&
        Object.hasOwn(prefs, "installLastOfferedAt") &&
        Object.hasOwn(prefs, "installDismissedMilestone") &&
        Object.hasOwn(prefs, "installDismissedAt");

      const hasSafeEmptyDefaults =
        hasAllFourCadenceKeys &&
        prefs.installLastOfferedMilestone === null &&
        prefs.installLastOfferedAt === null &&
        prefs.installDismissedMilestone === null &&
        prefs.installDismissedAt === null;

      const hasValidOfferTransition =
        hasAllFourCadenceKeys &&
        typeof prefs.installLastOfferedMilestone === "number" &&
        prefs.installLastOfferedMilestone >= 1 &&
        typeof prefs.installLastOfferedAt === "number" &&
        prefs.installLastOfferedAt > 0 &&
        prefs.installDismissedMilestone === null &&
        prefs.installDismissedAt === null;

      const cadenceValid = hasSafeEmptyDefaults || hasValidOfferTransition;

      assert(
        cadenceValid,
        "browser projection: UI preferences initialize all four cadence keys (installLastOfferedMilestone, installLastOfferedAt, installDismissedMilestone, installDismissedAt) with safe empty defaults",
        JSON.stringify({
          prefs,
          hasAllFourCadenceKeys,
          hasSafeEmptyDefaults,
          hasValidOfferTransition,
        }),
        true // Expected baseline RED on current head
      );
      await context.close();
    }
  } finally {
    await browser.close();
  }

  // ---------------------------------------------------------------------------
  // Summary & Failure Classification
  // ---------------------------------------------------------------------------
  console.log(`\nInstall policy characterization: ${results.passed} passed, ${results.failed} failed`);

  if (results.expectedBaselineGaps.length > 0) {
    console.log("\nExpected baseline RED gaps (absence of pure install-policy seam & value cadence on current head):");
    results.expectedBaselineGaps.forEach((gap, idx) => console.log(`  ${idx + 1}. ${gap}`));
  }

  const unexpectedFailures = results.failures.filter(
    (f) => !results.expectedBaselineGaps.includes(f)
  );
  if (unexpectedFailures.length > 0) {
    console.log("\nUnexpected failures (test setup or invariant regression):");
    unexpectedFailures.forEach((f, idx) => console.log(`  ${idx + 1}. ${f}`));
  }

  if (results.failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error("Test execution crashed:", err);
  process.exit(2);
});
