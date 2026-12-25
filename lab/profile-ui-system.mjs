/** Where one UI-system state spends its time: the auditCatalog loop with a clock around each stage. */
import { ROOT, loadManifest, screenKey } from "../tools/ui-screens/manifest.mjs";
import { parseShard } from "../test/suites.mjs";
import { loadRoleInventory, renderedHolds, requiredBoundaryExceptionRequests, shardCaptures } from "../tools/ui-system-core.mjs";
import { APP_CLOCK, APP_SCENARIOS, APP_USER_AGENT, appState, cleanupProgramLabCapture } from "../tools/ui-screens/screens-app.mjs";
import { ONBOARDING_SCENARIOS, onboardingState } from "../tools/ui-screens/screens-onboarding.mjs";
import { setCaptureBase, launchChromium, openPage, dismissChrome, settle } from "../tools/ui-screens/session.mjs";
import { maybeStartLocalPreview } from "../tools/local-preview.mjs";
import { measureClampedHeadings, measureRenderedRoles } from "../tools/ui-system-rendered.mjs";
import { auditFocusRoles, inspectRoleCoverage } from "../tools/check-ui-system.mjs";
import { stages, table } from "./cpu.mjs";
const shard = parseShard(process.argv[2] || "3/14"), manifest = loadManifest(), inventory = loadRoleInventory();
const scenarios = { ...APP_SCENARIOS, ...ONBOARDING_SCENARIOS };
const captures = shardCaptures(manifest.screens.flatMap((s) => manifest.themes.flatMap((theme) => Object.keys(manifest.locales).map((locale) =>
  ({ flow: s.flow, screen: s.id, viewport: "phone-390", theme, locale, text: "normal", motion: "normal" })))), shard);
const preview = await maybeStartLocalPreview([{ lane: "state" }], { cwd: ROOT }); setCaptureBase(preview.env.REPFORGE_URL);
let browser = await launchChromium(); const s = stages(), sizes = [];
for (let i = 0; i < captures.length; i++) {
  const capture = captures[i], key = screenKey(capture), on = key.startsWith("onboarding-"); let context;
  try {
    s.stage("open page and boot");
    const opened = await openPage(browser, manifest, capture, on ? onboardingState(key, capture.locale) : appState(key, capture.locale), { catalog: true, userAgent: APP_USER_AGENT[key], now: APP_CLOCK[key] });
    context = opened.context; const page = opened.page;
    s.stage("scenario"); if (!on) await dismissChrome(page); await scenarios[key](page);
    s.stage("settle 390"); await settle(page);
    s.stage("screenshot"); const image = await page.screenshot({ animations: "disabled" }); const pixels = image.toString("base64");
    s.stage("role coverage"); await page.evaluate(inspectRoleCoverage, { key, components: inventory.components, exceptions: inventory.exceptions, progressCandidateSelectors: inventory.progressCandidateSelectors, allowProgressDebt: false });
    s.stage("holds"); const holds = renderedHolds(inventory.exceptions, key); if (holds.length) await page.evaluate((items) => { for (const { within, kinds } of items) for (const n of document.querySelectorAll(within)) n.dataset.auditHold = kinds.join(" "); }, holds);
    s.stage("focus audit"); await auditFocusRoles(page, { key, components: inventory.components, pixels });
    s.stage("rendered roles"); const r = await page.evaluate(measureRenderedRoles, { components: inventory.components, pixels });
    s.stage("headings 390"); await page.evaluate(measureClampedHeadings);
    s.stage("boundary exceptions"); const ex = requiredBoundaryExceptionRequests(inventory.exceptions, key); if (ex.length) await page.evaluate(measureRenderedRoles, { requests: ex, pixels });
    s.stage("resize and settle 320"); await page.setViewportSize({ width: 320, height: 568 }); await settle(page);
    s.stage("headings 320"); await page.evaluate(measureClampedHeadings);
    sizes.push([await page.evaluate(() => document.querySelectorAll("*").length), r.length]);
  } catch (e) { console.log("FAILED", key, String(e.message).split("\n")[0]); }
  finally { s.stage("close context"); await context?.close(); }
  if ((i + 1) % 25 === 0) { s.stage("browser restart"); await browser.close(); browser = await launchChromium(); }
}
s.end(); await browser.close(); await cleanupProgramLabCapture(); preview.cleanup();
table(`UI-system shard ${process.argv[2] || "3/14"}, ${captures.length} states`, s.total);
sizes.sort((a, b) => a[0] - b[0]); console.log("DOM elements median", sizes[sizes.length >> 1]?.[0], "measurements median", sizes.map((x) => x[1]).sort((a, b) => a - b)[sizes.length >> 1]);
