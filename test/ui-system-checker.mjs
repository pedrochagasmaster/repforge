#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { ROOT, loadManifest } from "../tools/ui-screens/manifest.mjs";
import { loadRoleInventory, validateRoleInventory, renderedFindingExemption, renderedHolds, cssLiteralDebt, cssCompatibilityAliasDebt, contrastRatio, requiredBoundaryExceptionRequests, uninventoriedSharedComponents, SHARED_COMPONENTS_MARKER } from "../tools/ui-system-core.mjs";
import { measureClampedHeadings, measureRenderedRoles, renderedRoleProblems } from "../tools/ui-system-rendered.mjs";
import { auditFocusRoles, inspectRoleCoverage } from "../tools/check-ui-system.mjs";
import { maybeStartLocalPreview } from "../tools/local-preview.mjs";
import { setCaptureBase, launchChromium, openPage, settle } from "../tools/ui-screens/session.mjs";
import { onboardingState, ONBOARDING_SCENARIOS } from "../tools/ui-screens/screens-onboarding.mjs";

const manifest = loadManifest(), inventory = loadRoleInventory();
assert.deepEqual(validateRoleInventory(inventory, manifest), [], "current manifest and semantic inventory agree");
// The tab is words only (owner, 2026-10-29): "Rest", "Paused" or "Rest done" and the countdown or "+" count-up carry the
// time, and the light along the shelf's contour is ambience (owner, 2026-10-28), so no tab state measures a boundary.
assert.deepEqual(requiredBoundaryExceptionRequests(inventory.exceptions, "workout/rest-running"), [],
  "the running tab measures no countdown boundary: its ring is retired and the light is ambience");
assert.deepEqual(requiredBoundaryExceptionRequests(inventory.exceptions, "workout/rest-done"), [],
  "the run-out state measures no countdown boundary: the words say it and the light is a faint rim");
assert.deepEqual(requiredBoundaryExceptionRequests(inventory.exceptions, "workout/rest-sheet"), [
  { selector: ".restdial__arc", kind: "boundary" },
], "the sheet's dial keeps its ring: a required boundary exception measured in its owned catalog state");
assert.ok(inventory.exceptions.some((item) => item.selector === ".restlight" && !item.boundary && /ambience/.test(item.rationale)),
  "the rest light is a selector-exact decorative countdown exception");
assert.equal(Object.keys(inventory.catalogStates).length, manifest.screens.length, "every live catalog state has an explicit owner");
assert.ok(inventory.components.some((item) => item.roles.elevation === "flat"), "flat content has an explicit role");
for (const role of ["selected", "floating", "modal", "persistent-action"]) {
  assert.ok(inventory.components.some((item) => item.roles.elevation === role || item.roles.elevation?.includes(role)), `${role} is represented`);
}
for (const role of ["required", "decorative"]) {
  assert.ok(inventory.components.some((item) => item.roles.boundary === role), `${role} boundary is represented`);
}

const missing = structuredClone(inventory);
delete missing.catalogStates[Object.keys(missing.catalogStates)[0]];
assert.ok(validateRoleInventory(missing, manifest).some((error) => error.startsWith("unmapped catalog state")), "new or missing catalog state fails closed");
const ambiguous = structuredClone(inventory);
ambiguous.components.push({ ...ambiguous.components[0] });
assert.ok(validateRoleInventory(ambiguous, manifest).some((error) => error.startsWith("ambiguous component selector")), "duplicate selector is rejected rather than assigned a role by order");
const missingFocus = structuredClone(inventory);
missingFocus.components.find((item) => item.roles.control).states = ["default", "disabled"];
assert.ok(validateRoleInventory(missingFocus, manifest).some((error) => error.includes("needs shared focus-visible control state")),
  "a control role cannot silently lose its shared focus state");
const missingDisabled = structuredClone(inventory);
missingDisabled.components.find((item) => item.roles.control).states = ["default", "focus-visible"];
assert.ok(validateRoleInventory(missingDisabled, manifest).some((error) => error.includes("needs disabled state or an explicit non-applicability reason")),
  "a missing disabled state needs an exact rationale");
const badException = structuredClone(inventory);
badException.exceptions.push({ selector: ".bad" });
assert.ok(validateRoleInventory(badException, manifest).some((error) => error.startsWith("exception .bad needs")), "an unowned exception cannot suppress a failure");
// A rendered finding is held open only by an exception that names its issue, for its exact measurement and states.
// The live inventory holds none open, so a fixture hold stands in for one.
const withFinding = structuredClone(inventory);
withFinding.exceptions.push({ selector: "#uiFindingFixture .mark", role: "fixture finding hold", owner: inventory.exceptions[0].owner,
  rationale: "Temporary, #441: a fixture hold for the self-test.", catalogStates: ["catalog-recovery/retry-failed"],
  renderedFindings: [{ kind: "boundary", measured: "#uiFindingFixture:span.mark" }] });
assert.deepEqual(validateRoleInventory(withFinding, manifest), [], "a finding hold that names its issue is a valid exception");
const heldFinding = withFinding.exceptions.at(-1);
const [finding] = heldFinding.renderedFindings;
assert.equal(renderedFindingExemption(withFinding.exceptions, heldFinding.catalogStates[0], { kind: finding.kind, selector: finding.measured }), heldFinding,
  "a held rendered finding is exempt in its own catalog state");
assert.equal(renderedFindingExemption(withFinding.exceptions, "settings/main", { kind: finding.kind, selector: finding.measured }), null,
  "a held rendered finding is not exempt in any other state");
assert.equal(renderedFindingExemption(withFinding.exceptions, heldFinding.catalogStates[0], { kind: "text", selector: finding.measured }), null,
  "a held rendered finding is not exempt for another measurement kind");
const unnamedHold = structuredClone(withFinding);
unnamedHold.exceptions.find((item) => item.renderedFindings).rationale = "Temporary.";
assert.ok(validateRoleInventory(unnamedHold, manifest).some((error) => error.includes("without naming its issue")),
  "a rendered finding cannot be held open without its issue");
// A subtree hold applies only in its exception's states and needs its issue. The live inventory holds none open, so a
// fixture hold stands in for one.
const withHold = structuredClone(inventory);
withHold.exceptions.push({ selector: "#uiHoldFixture", role: "fixture subtree hold", owner: inventory.exceptions[0].owner,
  rationale: "Temporary, #454: a fixture hold for the self-test.", catalogStates: ["catalog-recovery/retry-failed"],
  renderedHold: { within: "nav", kinds: ["text"] } });
assert.deepEqual(validateRoleInventory(withHold, manifest), [], "a subtree hold that names its issue is a valid exception");
const subtreeHold = withHold.exceptions.at(-1);
assert.deepEqual(renderedHolds(withHold.exceptions, subtreeHold.catalogStates[0]).map((item) => item.within), [subtreeHold.renderedHold.within],
  "a subtree hold applies in its own catalog state");
assert.deepEqual(renderedHolds(withHold.exceptions, "settings/main"), [], "a subtree hold applies in no other state");
const unnamedSubtree = structuredClone(withHold);
unnamedSubtree.exceptions.find((item) => item.renderedHold).rationale = "Temporary.";
assert.ok(validateRoleInventory(unnamedSubtree, manifest).some((error) => error.includes("holds rendered findings open without naming its issue")),
  "a subtree hold cannot be recorded without its issue");
const firstRecipe = inventory.rootRecipeOwners[0].id;
const missingRecipeOwner = structuredClone(inventory);
delete missingRecipeOwner.rootRecipeOwners[0].rationale;
assert.ok(validateRoleInventory(missingRecipeOwner, manifest).some((error) => error.startsWith(`root recipe ${firstRecipe} needs`)),
  "a root helper recipe cannot escape semantic ownership");
const staleRecipeState = structuredClone(inventory);
staleRecipeState.rootRecipeOwners[0].catalogStates.push("workout/not-a-live-state");
assert.ok(validateRoleInventory(staleRecipeState, manifest).some((error) => error.includes(`root recipe ${firstRecipe} names stale catalog state`)),
  "root recipe ownership must point at live catalog states");
const broadException = structuredClone(inventory);
broadException.exceptions.push({ ...inventory.exceptions[0], selector: "body *" });
assert.ok(validateRoleInventory(broadException, manifest).some((error) => error.startsWith("exception body * needs")),
  "a subtree wildcard cannot exempt unknown controls");
const tagException = structuredClone(inventory);
tagException.exceptions.push({ ...inventory.exceptions[0], selector: "body button" });
assert.ok(validateRoleInventory(tagException, manifest).some((error) => error.startsWith("exception body button needs")),
  "a tag-wide exception cannot exempt every button");

const css = readFileSync(join(ROOT, "styles.css"), "utf8");
const motionPolishCss = readFileSync(join(ROOT, "motion-polish.css"), "utf8");

// One icon set (owner decision Q-D, #295). G's glyphs are the app-wide icons through the shared mask
// mechanism: the generated block in styles.css is byte-identical to tools/build-icon-masks.mjs, and every
// name G drew is defined exactly once in the stylesheet, so a name draws one icon on the dock, Today and onboarding.
{
  const iconTool = await import("../tools/build-icon-masks.mjs");
  const block = iconTool.extractBlock(css);
  assert.ok(block, "styles.css carries the generated G icon set between its marker comments");
  assert.equal(block, iconTool.renderBlock(), "the generated G icon set equals the generator's output (run tools/build-icon-masks.mjs)");
  const generated = iconTool.classRules();
  for (const [name, rule] of Object.entries(generated)) {
    assert.ok(block.split("\n").includes(rule), `${name} inside the generated block is the generator's rule`);
  }
  const blockRules = [...block.matchAll(/^\.(icon-mask--[a-z-]+)\{/gm)].map((match) => match[1]);
  assert.deepEqual(blockRules.sort(), Object.keys(generated).sort(), "the generated block holds exactly the generator's icon-mask rules");
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const definitions = (selector) => [...bare.matchAll(/(?:^|[{};])\s*([^{};]+)\{/g)].flatMap((match) => match[1].split(",").map((part) => part.trim()))
    .filter((part) => part === selector).length;
  for (const name of Object.keys(generated)) {
    assert.equal(definitions(`.${name}`), 1, `.${name} is defined exactly once in styles.css`);
  }
  for (const selector of [".chevron", ".chevron.is-down", ".chevron.is-up"]) {
    const rules = [...bare.matchAll(/(?<![^{};])\s*([^{};]+)\{([^}]*)\}/g)].filter((match) => match[1].split(",").some((part) => part.trim() === selector));
    assert.equal(rules.filter((match) => /mask-image/.test(match[2])).length, 1, `${selector} has one mask drawing`);
  }
  assert.equal((css.match(/^\s*--arrow:/gm) || []).length + (css.match(/:root\{--arrow:/g) || []).length, 1, "--arrow is declared once, as G's arrow");
  assert.equal((css.match(/^\s*--check:/gm) || []).length + (css.match(/;--check:/g) || []).length, 1, "--check is declared once, as G's check");
  for (const name of ["wand", "sliders", "search", "pencil", "clipboard", "download", "sheet", "flex", "scale", "dumbbell", "building", "house",
    "kettlebell", "rack", "target", "trend", "cal", "clock", "shield", "pin", "gear", "plus", "minus", "close", "reset"]) {
    assert.ok(generated[`icon-mask--${name}`], `G's ${name} is in the generated set`);
  }
}
// The light palette also scopes to `.theme-light` (the landing proof's phone), so its block reads `:root,.theme-light{`.
const rootCss = [...css.matchAll(/(?:^|\})\s*:root(?:\[data-theme="dark"\])?(?:,\.theme-light)?\s*\{([^}]*)\}/g)].map((match) => match[1]).join("\n");
assert.equal(new Set(inventory.rootRecipeOwners.map((item) => item.token)).size, inventory.rootRecipeOwners.length,
  "each P6 root helper recipe has one semantic owner, even when it serves multiple contexts");
for (const recipe of inventory.rootRecipeOwners) {
  assert(rootCss.includes(`${recipe.token}:`), `${recipe.token} is a declared root helper token`);
  assert(css.includes(`var(${recipe.token})`), `${recipe.token} has a live CSS consumer`);
  for (const selector of recipe.selectors) assert(css.includes(selector), `${recipe.id} records its rendered consumer ${selector}`);
}
assert.equal(cssLiteralDebt(css, inventory.exceptions).length, 0, "P6 removes all unauthorized CSS literal debt");
assert.deepEqual(uninventoriedSharedComponents(css, inventory), [], "every Plan 064 shared component block has an inventory row");
assert.deepEqual(
  (() => {
    const end = css.indexOf("*/", css.indexOf(SHARED_COMPONENTS_MARKER)) + 2;
    return uninventoriedSharedComponents(`${css.slice(0, end)}\n.unreviewedband{display:block}\n.unreviewedband__title{display:block}\n${css.slice(end)}`, inventory);
  })(),
  ["unreviewedband"],
  "an unrendered shared component without an inventory row is rejected",
);
assert.deepEqual(
  uninventoriedSharedComponents(`.outside{display:block}\n${SHARED_COMPONENTS_MARKER} */\n.verdictmark{display:flex}\n/* ---- Next section ---- */\n.later{display:block}\n`, inventory),
  [],
  "only blocks inside the marked section are held to the rule",
);
// The shared verdict mark's hold ("=") and recover (a return arrow) variants: drawn masks in ink. Orange is the up
// glyph alone (section 8.8), so neither may name the accent or the action colour.
const ruleFor = (selector) => {
  for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (selectors.split(",").some((s) => s.trim() === selector)) return body;
  }
  return "";
};
const glyphRule = (variant) => ruleFor(`.verdictmark--${variant} .verdictmark__glyph`);
for (const [variant, mask] of [["hold", "hold"]]) {
  assert.ok(rootCss.includes(`--verdict-${mask}:url(`), `--verdict-${mask} is a drawn mask, not a typed character`);
  const rule = glyphRule(variant);
  assert.ok(rule.includes("background:var(--color-ink)") && rule.includes(`var(--verdict-${mask})`),
    `.verdictmark--${variant} draws its mask in ink`);
  assert.ok(!/--accent|--color-action|--color-improved|--positive/.test(rule), `.verdictmark--${variant} never uses the accent`);
  assert.ok(!/display\s*:\s*none/.test(rule), `.verdictmark--${variant} is drawn, never hidden`);
}
assert.ok(ruleFor(".verdictmark__glyph").includes("var(--arrow)"), "the base glyph is the arrow");
// Glyphs only for Next (owner decision, 2026-11-01, superseding #295's maintained "="): the maintained outcome is a
// word, so it draws no glyph of its own.
assert.equal(glyphRule("maintained"), "", "the maintained outcome draws no glyph: \"=\" belongs to the hold recommendation");
assert.ok(glyphRule("up").includes("var(--color-action)") && glyphRule("down").includes("var(--color-ink)"),
  "up stays the only accent mark and down stays ink");
assert.equal(cssCompatibilityAliasDebt(css).length, 0, "P6 removes all obsolete compatibility aliases");
assert.equal(cssLiteralDebt(motionPolishCss, inventory.exceptions).length, 0, "motion-polish.css has no unauthorized CSS literal debt");
assert.equal(cssCompatibilityAliasDebt(motionPolishCss).length, 0, "motion-polish.css has no obsolete compatibility aliases");
for (const declaration of ["font-size:15px", "font-weight:700", "border-radius:11px", "box-shadow:0 2px 8px #777", "color:#808080", "border:1px solid #ccc", "background:red"]) {
  const bad = `.seeded { ${declaration}; }`;
  assert.equal(cssLiteralDebt(bad).length, 1, `checker rejects seeded ${declaration} outside token definitions`);
}
assert.equal(cssLiteralDebt(".seeded { background:var(--band-orange-bg); color:var(--band-orange-ink); --x:var(--band-orange-cta-mark); }").length, 0,
  "a token whose name contains a colour keyword is not a colour literal");
assert.equal(cssLiteralDebt(".seeded { background:orange; }").length, 1, "the colour keyword itself is still rejected");
for (const weight of [400, 500, 600]) {
  assert.equal(cssLiteralDebt(`.seeded { font-weight:${weight}; }`).length, 0,
    `the frozen ${weight} text weight remains supported`);
}
assert.equal(cssLiteralDebt(".seeded { font-weight:var(--weight-semibold); }").length, 0,
  "the semantic semibold token remains supported");
assert.equal(cssLiteralDebt("@font-face { font-weight:100 700; }").length, 0,
  "a variable font face range is capability metadata, not a rendered text weight");
assert.equal(cssLiteralDebt('.seeded{background:#161513 url("icon.png") center/cover no-repeat}').length, 1,
  "checker rejects a color literal even when the same declaration loads an image");
assert.equal(cssLiteralDebt(".seeded{--plate:#F4F2EF}").length, 1,
  "checker rejects a color literal on an unclassified custom property");
assert.equal(cssLiteralDebt(".seeded{color:rebeccapurple}").length, 1,
  "checker rejects every CSS named color, including rebeccapurple");
assert.equal(cssLiteralDebt(".seeded{background:color(display-p3 1 0 0)}").length, 1,
  "checker rejects a Color 4 display-p3 literal");
assert.equal(cssLiteralDebt(".seeded{font-size:13ch}").length, 1,
  "checker rejects font-size literals using character-relative units");
assert.equal(cssLiteralDebt(":root { --font-body:1rem; --radius-control:8px; --ink:#1B1A17; }").length, 0,
  "token definitions are the one place values are declared");
assert.equal(cssLiteralDebt(".art { border-radius:50%; font-size:0; } .square { border-radius:0; }").length, 0,
  "intrinsic circles, squares and glyph-free icon boxes are not migration debt");
assert.equal(cssLiteralDebt(".sheet { border-radius:var(--radius-prominent) var(--radius-prominent) 0 0; }").length, 0,
  "tokenized sheet corners can keep square edges without creating radius debt");
assert.equal(cssLiteralDebt(".round { border-radius:50%; }").length, 0,
  "the existing intrinsic-circle radius allowance remains exact");
assert.equal(cssLiteralDebt(".semicircle { border-radius:50% 50% 0 0; }").length, 1,
  "a partial raw percentage shape does not inherit the circle allowance");
assert.equal(cssLiteralDebt(".settings-identity__mark { background:#eee; }", inventory.exceptions).length, 1,
  "a documented artwork exception cannot hide a different color at the same selector");
const invalidState = spawnSync(process.execPath, ["tools/check-ui-system.mjs", "--state", "missing/state"], { cwd: ROOT, encoding: "utf8" });
assert.equal(invalidState.status, 1, "a misspelled catalog state cannot make the checker pass on zero renders");
assert.match(invalidState.stderr, /unknown catalog state missing\/state/);
const fixtureDir = mkdtempSync(join(tmpdir(), "taurifer-ui-literal-"));
try {
  const fixture = join(fixtureDir, "bad.css");
  const polishFixture = join(fixtureDir, "motion-polish.css");
  writeFileSync(fixture, ".seeded { font-size:15px; }");
  const rejected = spawnSync(process.execPath, ["tools/check-ui-system.mjs", "--metadata", "--strict-css", "--css", fixture], { cwd: ROOT, encoding: "utf8" });
  assert.equal(rejected.status, 1, "actual checker rejects an isolated literal artifact");
  assert.match(rejected.stderr, /unapproved CSS literals/, "checker names the violation");
  writeFileSync(fixture, ".seeded { font-size:var(--font-size-body); }");
  const repaired = spawnSync(process.execPath, ["tools/check-ui-system.mjs", "--metadata", "--strict-css", "--css", fixture], { cwd: ROOT, encoding: "utf8" });
  assert.equal(repaired.status, 0, "same checker accepts the repaired token declaration");
  writeFileSync(fixture, ".seeded { border-radius:var(--radius); }");
  const compatibility = spawnSync(process.execPath, ["tools/check-ui-system.mjs", "--metadata", "--strict-css", "--css", fixture], { cwd: ROOT, encoding: "utf8" });
  assert.equal(compatibility.status, 1, "actual checker rejects a consumer left on a retired compatibility alias");
  assert.match(compatibility.stderr, /obsolete CSS alias references/, "checker names the compatibility violation");
  writeFileSync(fixture, ".seeded { border-radius:var(--radius-control); }");
  const migrated = spawnSync(process.execPath, ["tools/check-ui-system.mjs", "--metadata", "--strict-css", "--css", fixture], { cwd: ROOT, encoding: "utf8" });
  assert.equal(migrated.status, 0, "same checker accepts the migrated semantic radius token");
  writeFileSync(fixture, ".seeded { font-weight:700; }");
  const badWeight = spawnSync(process.execPath, ["tools/check-ui-system.mjs", "--metadata", "--strict-css", "--css", fixture], { cwd: ROOT, encoding: "utf8" });
  assert.equal(badWeight.status, 1, "actual strict checker rejects a weight outside the frozen typography scale");
  assert.match(badWeight.stderr, /unapproved CSS literals/, "checker reports out-of-scale weight as debt");
  writeFileSync(fixture, ".seeded { color:rebeccapurple; background:color(display-p3 1 0 0); font-size:13ch; }");
  const modernLiterals = spawnSync(process.execPath, ["tools/check-ui-system.mjs", "--metadata", "--strict-css", "--css", fixture], { cwd: ROOT, encoding: "utf8" });
  assert.equal(modernLiterals.status, 1, "strict checker rejects modern named-color, color-space and font-size literals");
  assert.match(modernLiterals.stdout, /rebeccapurple/, "strict checker identifies the modern named color");
  assert.match(modernLiterals.stdout, /display-p3/, "strict checker identifies the modern color-space literal");
  assert.match(modernLiterals.stdout, /13ch/, "strict checker identifies a character-relative font-size");
  writeFileSync(fixture, ".seeded { color:var(--color-ink); }");
  writeFileSync(polishFixture, ".polish { font-weight:650; box-shadow:0 2px 4px #123456; border-radius:var(--radius-legacy); }");
  const polishDebt = spawnSync(process.execPath, ["tools/check-ui-system.mjs", "--metadata", "--strict-css", "--css", fixture, "--css", polishFixture], { cwd: ROOT, encoding: "utf8" });
  assert.equal(polishDebt.status, 1, "actual checker scans every supplied stylesheet for literal and alias debt");
  assert.match(polishDebt.stdout, new RegExp(`${polishFixture.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:1`), "checker identifies the violating motion-polish source");
  assert.match(polishDebt.stdout, /font-weight: 650/, "checker detects an out-of-scale weight in motion-polish.css");
  assert.match(polishDebt.stderr, /obsolete CSS alias references/, "checker rejects an obsolete alias in motion-polish.css");
} finally { rmSync(fixtureDir, { recursive: true, force: true }); }
if (process.argv.includes("--css-debt-only")) {
  console.log("ui-system CSS debt negatives passed");
  process.exit(0);
}
assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21, "WCAG contrast oracle handles black/white");
assert.ok(contrastRatio([128, 128, 128], [255, 255, 255]) < 4.5, "3.95:1 body text is below AA");
const roleOf = (selector) => inventory.components.find((item) => item.selector === selector)?.roles.control;
assert.equal(roleOf(".program-editor__replace:not([id])"), "secondary", "Replace is a reversible identity edit");
assert.equal(roleOf(".program-editor__remove:not([id])"), "destructive", "Remove discards an exercise");
assert.equal(roleOf(".stepbtn:not([id])"), "adjustment", "rapid workout stepper changes a numeric value");
assert.equal(roleOf('button[data-role="adjust"]'), "adjustment", "deliberate program stepper keeps numeric meaning");
assert.equal(roleOf(".rxrow:not([id])"), "quiet-navigation", "Program prescription row drills into the exercise");
assert.equal(inventory.components.find((item) => item.selector === 'button[data-role="adjust"]')?.states.includes("selected"), false,
  "numeric Program set steppers do not claim a selected state");
assert.equal(roleOf("#entryFreeformStartOver"), "destructive", "Start over discards staged work");

const focusSkipSelectors = ["#exActionSkipBtn"];
const focusSkipStates = ["default", "hover", "pressed", "focus-visible", "disabled"];
function focusSkipContractErrors(candidate) {
  const errors = [];
  const expected = [
    ["#exActionSkipBtn", "selection", null, []],
  ];
  for (const [selector, role, variant, facets] of expected) {
    const members = candidate.components.filter((item) => item.selector === selector);
    const item = members[0];
    if (members.length !== 1 || item.roles.control !== role || item.variant !== variant ||
        JSON.stringify(item.facets) !== JSON.stringify(facets) ||
        JSON.stringify(item.states) !== JSON.stringify(focusSkipStates)) {
      errors.push(`${selector} must remain an unselected Skip/Restore control with its frozen role and variant`);
    }
  }
  return errors;
}
assert.deepEqual(focusSkipContractErrors(inventory), [], "Focus Skip/Restore controls have no selected state");
for (const selector of focusSkipSelectors) {
  const selectedFocusSkip = structuredClone(inventory);
  selectedFocusSkip.components.find((item) => item.selector === selector).states.push("selected");
  assert.ok(focusSkipContractErrors(selectedFocusSkip).some((error) => error.includes(selector)),
    `${selector} cannot claim a selected state after activation rerenders or closes its owner`);
}

const focusAdjustmentSelectors = [".stepbtn:not([id])", "#restMinus", "#restPlus"];
const focusAdjustmentStates = ["default", "hover", "pressed", "focus-visible", "disabled"];
function focusAdjustmentContractErrors(candidate) {
  const errors = [];
  const expected = [
    [".stepbtn:not([id])", "rapid-workout-stepper"],
    ["#restMinus", null],
    ["#restPlus", null],
  ];
  for (const [selector, variant] of expected) {
    const members = candidate.components.filter((item) => item.selector === selector);
    const item = members[0];
    if (members.length !== 1 || item.roles.control !== "adjustment" || item.variant !== variant ||
        item.facets.length !== 0 || JSON.stringify(item.states) !== JSON.stringify(focusAdjustmentStates)) {
      errors.push(`${selector} must remain an unselected numeric adjustment with its frozen variant`);
    }
  }
  return errors;
}
assert.deepEqual(focusAdjustmentContractErrors(inventory), [], "Focus adjustment controls have no selected state");
for (const selector of focusAdjustmentSelectors) {
  const selectedFocusAdjustment = structuredClone(inventory);
  selectedFocusAdjustment.components.find((item) => item.selector === selector).states.push("selected");
  assert.ok(focusAdjustmentContractErrors(selectedFocusAdjustment).some((error) => error.includes(selector)),
    `${selector} cannot claim a selected state after changing a number`);
}
// The rest timer redesign: the pill, the inline clock and the rest pads are gone; the tab and the sheet carry the rest.
assert.ok(!inventory.components.some((item) => /#woRest|restpad|restpreset|restinline/.test(item.selector)) &&
  !inventory.exceptions.some((item) => /restinline/.test(item.selector)) &&
  !inventory.contextualVariants.some((item) => /restinline/.test(item.selector)) &&
  !Object.keys(inventory.catalogStates).some((key) => key.startsWith("workout/rest-timer")),
"the retired rest pill, inline clock and pads leave no inventory row, exception or variant behind");
{
  const one = (selector) => {
    const rows = inventory.components.filter((item) => item.selector === selector);
    return rows.length === 1 ? rows[0] : null;
  };
  const sheet = ["workout/rest-sheet", "workout/rest-sheet-idle"];
  const tab = one("#restTab");
  assert.ok(tab && tab.roles.control === "quiet-navigation" && tab.catalogStates.includes("workout/rest-running") && tab.catalogStates.includes("workout/rest-done"),
    "#restTab is one quiet-navigation row rendered by the running and run-out rest states");
  const hold = one("#restHold");
  assert.ok(hold && hold.roles.control === "primary" && hold.facets.includes("icon-only") && JSON.stringify(hold.catalogStates) === JSON.stringify(sheet),
    "#restHold is the sheet's primary icon control, owned by the rest-sheet states");
  for (const [selector, control] of [["#restMinus", "adjustment"], ["#restPlus", "adjustment"], ["#restReset", "secondary"], ["#restStop", "secondary"],
    ["#restPresets [role=\"radio\"]", "selection"]]) {
    const row = one(selector);
    assert.ok(row && row.roles.control === control && !row.sourceOnly && JSON.stringify(row.catalogStates) === JSON.stringify(sheet),
      `${selector} is one selector-exact ${control} row rendered by the rest-sheet states`);
  }
  for (const selector of [".restdial__arc"]) {
    const arc = inventory.exceptions.find((item) => item.selector === selector);
    assert.ok(arc && arc.boundary === "required" && /falsify its denominator/.test(arc.rationale), `${selector} is a selector-exact countdown exception`);
  }
  assert.ok(!inventory.progressCandidateSelectors.some((selector) => /rest(ring|dial|light)/.test(selector)),
    "the rest depletion is not a progress candidate selector");
  const clock = inventory.contextualVariants.find((item) => item.id === "rest-clock-scale");
  assert.ok(clock && clock.selector === ".restdial__time" && JSON.stringify(clock.catalogStates) === JSON.stringify(sheet),
    "the responsive rest clock variant is selector-exact to the dial's time");
}

const whyCloseStates = ["default", "hover", "pressed", "focus-visible", "disabled"];
function whyCloseContractErrors(candidate) {
  const members = candidate.components.filter((item) => item.selector === "#whyClose");
  const item = members[0];
  if (members.length !== 1 || item.roles.control !== "quiet-navigation" || item.variant !== null ||
      JSON.stringify(item.facets) !== JSON.stringify(["icon-only"]) ||
      JSON.stringify(item.states) !== JSON.stringify(whyCloseStates)) {
    return ["#whyClose must remain an icon-only quiet-navigation control without a selected state"];
  }
  return [];
}
assert.deepEqual(whyCloseContractErrors(inventory), [], "Why-sheet close declares its frozen icon-only recipe");
const whyCloseWithoutIconFacet = structuredClone(inventory);
whyCloseWithoutIconFacet.components.find((item) => item.selector === "#whyClose").facets = [];
assert.ok(whyCloseContractErrors(whyCloseWithoutIconFacet).some((error) => error.includes("#whyClose")),
  "a glyph-only close action cannot omit its icon-only facet");


const importModeSwitchSelectors = ["#entryFreeformSwitch", "#entryFreeformFile"];
const importModeSwitchStates = ["default", "hover", "pressed", "focus-visible", "disabled"];
const importModeSwitchCatalog = {
  "#entryFreeformSwitch": ["onboarding-import/source"],
  "#entryFreeformFile": ["onboarding-import/freeform-empty", "onboarding-import/freeform-filled",
    "onboarding-import/freeform-stage2", "onboarding-import/freeform-stage3", "onboarding-import/freeform-unreadable",
    "onboarding-import/freeform-managed", "onboarding-import/freeform-managed-limit"],
};
function importModeSwitchContractErrors(candidate) {
  const errors = [];
  for (const selector of importModeSwitchSelectors) {
    const members = candidate.components.filter((item) => item.selector === selector);
    const item = members[0];
    if (members.length !== 1 || item.roles.control !== "quiet-navigation" || item.variant !== null ||
        item.facets.length !== 0 || JSON.stringify(item.states) !== JSON.stringify(importModeSwitchStates) ||
        JSON.stringify(item.catalogStates) !== JSON.stringify(importModeSwitchCatalog[selector])) {
      errors.push(`${selector} must be an ordinary unselected import-subview navigation control`);
    }
  }
  return errors;
}
assert.deepEqual(importModeSwitchContractErrors(inventory), [],
  "both inner import switches share the exact quiet-navigation contract");
for (const selector of importModeSwitchSelectors) {
  const selectedSwitch = structuredClone(inventory);
  selectedSwitch.components.find((item) => item.selector === selector).states.push("selected");
  assert.ok(importModeSwitchContractErrors(selectedSwitch).some((error) => error.includes(selector)),
    `${selector} cannot claim a selected state after it leaves the rendered subview`);
}
const asymmetricImportModeSwitch = structuredClone(inventory);
asymmetricImportModeSwitch.components.find((item) => item.selector === "#entryFreeformSwitch").roles.control = "selection";
assert.ok(importModeSwitchContractErrors(asymmetricImportModeSwitch).some((error) => error.includes("#entryFreeformSwitch")),
  "the File and Freeform subview switches cannot drift to different control roles");

const importReviewSelectionSelector = ".improw__btn:not(.improw__btn--change):not([id])";
const importReviewChangeSelector = ".improw__btn.improw__btn--change:not([id])";
const importReviewStates = ["default", "hover", "pressed", "focus-visible", "disabled"];
// Mapping choices also render on the Use all suggestions state; Change appears only once a row is decided.
const importReviewCatalog = {
  [importReviewSelectionSelector]: ["onboarding-import/review", "onboarding-import/review-suggestions"],
  [importReviewChangeSelector]: ["onboarding-import/review"],
};
function importReviewActionContractErrors(candidate) {
  const errors = [];
  const expected = [
    [importReviewSelectionSelector, "selection"],
    [importReviewChangeSelector, "quiet-navigation"],
  ];
  for (const [selector, role] of expected) {
    const members = candidate.components.filter((item) => item.selector === selector);
    const item = members[0];
    if (members.length !== 1 || item.roles.control !== role || item.variant !== null || item.facets.length !== 0 ||
        JSON.stringify(item.states) !== JSON.stringify(importReviewStates) ||
        JSON.stringify(item.catalogStates) !== JSON.stringify(importReviewCatalog[selector])) {
      errors.push(`${selector} must use the exact Import review ${role} contract without selected state`);
    }
  }
  if (candidate.components.some((item) => item.selector === ".improw__btn:not([id])")) {
    errors.push("Import review mapping and Change actions must have separate non-overlapping owners");
  }
  return errors;
}
assert.deepEqual(importReviewActionContractErrors(inventory), [],
  "Import review mapping choices and Change have distinct, unselected semantic owners");
const selectedImportReviewAction = structuredClone(inventory);
selectedImportReviewAction.components.find((item) => item.selector === importReviewSelectionSelector).states.push("selected");
assert.ok(importReviewActionContractErrors(selectedImportReviewAction).length,
  "a mapping action cannot retain a selected state after its alternatives leave the row");
const selectedImportReviewChange = structuredClone(inventory);
selectedImportReviewChange.components.find((item) => item.selector === importReviewChangeSelector).states.push("selected");
assert.ok(importReviewActionContractErrors(selectedImportReviewChange).length,
  "Change cannot claim a selected state when it is only a temporary route back to editing");
const wrongImportReviewChange = structuredClone(inventory);
wrongImportReviewChange.components.find((item) => item.selector === importReviewChangeSelector).roles.control = "selection";
assert.ok(importReviewActionContractErrors(wrongImportReviewChange).length,
  "Change cannot share the mapping actions' selection role");
const asymmetricImportReview = structuredClone(inventory);
asymmetricImportReview.components.find((item) => item.selector === importReviewSelectionSelector).roles.control = "quiet-navigation";
assert.ok(importReviewActionContractErrors(asymmetricImportReview).length,
  "mapping choices cannot drift to the Change action's navigation role");

const sameSet = (left, right) => JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
// The final landing's catalog states (Plan 064 R2): the hero, and the scrolled bands below it.
const landingScrolled = ["proof", "proof-test", "check", "ways", "features", "data", "faq-open", "close"].map((name) => `onboarding-start/first-run-${name}`);
// The relay gate's error states (Plan 086 slice 2) are the invalid landing's hero with their own copy.
const relayHero = ["relay-unavailable", "relay-expired", "relay-newer", "relay-incomplete"].map((name) => `onboarding-shared/${name}`);
const landingHero = ["onboarding-shared/invalid", ...relayHero, "onboarding-start/first-run"];
const landingStates = [...landingHero, ...landingScrolled];
const landingEverywhere = ["onboarding-shared/gate", "onboarding-shared/relay-gate", "onboarding-shared/relay-opening", ...landingStates];
const radiusRecipe = [
  { selector: ".firstrun-proof__glass", condition: "default", token: "--radius-landing-stage" },
  { selector: ".firstrun-proof__glass", condition: "max-width:340px", token: "--radius-landing-stage-compact" },
];
function radiusContractErrors(candidate) {
  const matches = candidate.contextualVariants.filter((item) => item.id === "landing-device-stage-radius");
  const variant = matches[0];
  if (matches.length !== 1 || variant.selector !== ".firstrun-proof__glass" || variant.role !== "radius:landing-device-stage" ||
      !sameSet(variant.catalogStates, landingEverywhere) ||
      JSON.stringify(variant.radiusRecipes) !== JSON.stringify(radiusRecipe)) return ["landing stage radius scope or recipe changed"];
  return [];
}
assert.equal(inventory.contextualVariants.length, 17, "the landing recipes (with Track's peer pill, Packet F), radius and headline, the workout shelf and the Focus hero (owner, 2026-10-28) make 17 contextual variants (the summary hero is a title-role consumer, not a variant)");
assert.deepEqual(radiusContractErrors(inventory), [], "the proof's phone plate and its compact plate retain the Plan 054 geometry");
const flattenedRadius = structuredClone(inventory);
flattenedRadius.contextualVariants.find((item) => item.id === "landing-device-stage-radius").radiusRecipes[1].token = "--radius-prominent";
assert.ok(radiusContractErrors(flattenedRadius).length, "mapping the compact plate to prominent is rejected");
const widenedRadius = structuredClone(inventory);
widenedRadius.contextualVariants.find((item) => item.id === "landing-device-stage-radius").selector = ".firstrun *";
assert.ok(radiusContractErrors(widenedRadius).length, "landing radius cannot spread to the whole gate");
const widenedRadiusOwner = structuredClone(inventory);
widenedRadiusOwner.contextualVariants.find((item) => item.id === "landing-device-stage-radius").catalogStates.push("onboarding-shared/preview");
assert.ok(radiusContractErrors(widenedRadiusOwner).length, "stage radius cannot claim the entry preview state");

// Owner decision L-1 (PR #295): the ink pill with its arrow and the one floating Build control. Packet F makes Track
// Build's outlined peer; the underlined link stays only for the shared gate's create-from-scratch action.
// The received-program gate, from a setup link or a relay link (Plan 086 slice 2, also while it opens).
const sharedGates = ["onboarding-shared/gate", "onboarding-shared/relay-gate", "onboarding-shared/relay-opening"];
const landingRecipes = [
  { id: "landing-ink-primary", role: "primary", boundary: "decorative", elevation: undefined,
    selectors: ["#firstRunCreate", "#firstRunCreateClose", "#firstRunSharedStart", "#firstRunRelayAction"], states: [...landingEverywhere],
    stateFor: (selector) => selector === "#firstRunSharedStart" ? sharedGates
      : selector === "#firstRunRelayAction" ? ["onboarding-shared/relay-unavailable", "onboarding-shared/relay-newer"] : [...landingStates] },
  { id: "landing-text-link", role: "quiet-navigation", boundary: undefined, elevation: undefined,
    selectors: ["#firstRunSharedCreate"], states: sharedGates, stateFor: () => sharedGates },
  { id: "landing-ink-peer", role: "secondary", boundary: "required", elevation: undefined,
    selectors: ["#firstRunImport", "#firstRunImportClose"], states: [...landingStates], stateFor: () => [...landingStates] },
  { id: "landing-sticky-build", role: "primary", boundary: "decorative", elevation: "floating",
    selectors: ["#firstRunCreateDock"], states: landingScrolled, stateFor: () => landingScrolled },
];
function landingContractErrors(candidate) {
  const errors = [];
  for (const recipe of landingRecipes) {
    const declarations = candidate.contextualVariants.filter((item) => item.id === recipe.id);
    const variant = declarations[0];
    if (declarations.length !== 1 || variant.role !== recipe.role ||
        JSON.stringify(variant.selector.split(/,\s*/)) !== JSON.stringify(recipe.selectors) ||
        !sameSet(variant.catalogStates, recipe.states)) errors.push(`${recipe.id} declaration`);
    const members = candidate.components.filter((item) => item.variant === recipe.id);
    if (JSON.stringify(members.map((item) => item.selector)) !== JSON.stringify(recipe.selectors)) errors.push(`${recipe.id} exact members`);
    for (const selector of recipe.selectors) {
      const item = candidate.components.find((member) => member.selector === selector);
      if (!item || item.roles.control !== recipe.role || item.roles.boundary !== recipe.boundary || item.roles.elevation !== recipe.elevation ||
          !sameSet(item.catalogStates, recipe.stateFor(selector)) ||
          !item.states.includes("focus-visible") || !item.states.includes("disabled")) errors.push(`${selector} role, boundary, state or catalog owner`);
    }
  }
  const hero = candidate.contextualVariants.find((item) => item.id === "landing-headline-scale");
  if (hero?.selector !== ".firstrun-h1" || !sameSet(hero.catalogStates, [...landingEverywhere])) errors.push("landing-headline-scale declaration");
  if (candidate.contextualVariants.some((item) => item.id === "landing-climax-data")) errors.push("retired climax variant is back");
  return errors;
}
assert.deepEqual(landingContractErrors(inventory), [], "the creation pill, its Track peer and the sticky Build control have exact recipes and only their rendered states");
const wrongLandingRole = structuredClone(inventory);
wrongLandingRole.components.find((item) => item.selector === "#firstRunImport").roles.control = "quiet-navigation";
assert.ok(landingContractErrors(wrongLandingRole).some((error) => error.includes("#firstRunImport")), "visual resemblance cannot silently reclassify import");
const widenedLandingVariant = structuredClone(inventory);
widenedLandingVariant.contextualVariants.find((item) => item.id === "landing-ink-peer").selector = ".firstrun__cta--peer";
assert.ok(landingContractErrors(widenedLandingVariant).includes("landing-ink-peer declaration"), "a broad landing selector cannot replace exact IDs");
const wrongLandingOwner = structuredClone(inventory);
wrongLandingOwner.components.find((item) => item.selector === "#firstRunCreateClose").catalogStates.push("onboarding-shared/preview");
assert.ok(landingContractErrors(wrongLandingOwner).some((error) => error.includes("#firstRunCreateClose")), "landing recipe cannot spread into the shared proposal state");
const flatDock = structuredClone(inventory);
delete flatDock.components.find((item) => item.selector === "#firstRunCreateDock").roles.elevation;
assert.ok(landingContractErrors(flatDock).some((error) => error.includes("#firstRunCreateDock")), "the sticky Build control cannot lose its floating elevation role");
const gateDock = structuredClone(inventory);
gateDock.components.find((item) => item.selector === "#firstRunCreateDock").catalogStates.push("onboarding-shared/gate");
assert.ok(landingContractErrors(gateDock).some((error) => error.includes("#firstRunCreateDock")), "the sticky Build control cannot claim the received-program gate");

const preview = await maybeStartLocalPreview([{ lane: "state" }], { cwd: ROOT });
setCaptureBase(preview.env.REPFORGE_URL);
const browser = await launchChromium();
let context;
try {
  const capture = { flow: "onboarding-start", screen: "first-run", viewport: "phone-390", theme: "light", locale: "en", text: "normal", motion: "normal" };
  const opened = await openPage(browser, manifest, capture, onboardingState("onboarding-start/first-run", "en"));
  context = opened.context;
  await ONBOARDING_SCENARIOS["onboarding-start/first-run"](opened.page);
  await settle(opened.page);
  const tokenContract = async () => opened.page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const value = (name) => root.getPropertyValue(name).trim();
    const expected = {
      "--font-size-label": ".6875rem", "--font-size-caption": ".75rem", "--font-size-body-small": ".875rem",
      "--font-size-body": "1rem", "--font-size-control": "1rem", "--font-size-subtitle": "1.125rem",
      "--font-size-metric": "1.375rem", "--font-size-section-title": "1.5rem", "--font-size-feature-title": "1.75rem",
      "--font-size-title": "1.875rem", "--font-size-display": "2.5rem",
      "--font-size-landing-headline": "2.375rem",
      "--font-size-landing-headline-wide": "3.25rem", "--font-size-rest-clock": "clamp(2rem,10cqi,2.625rem)",
      "--line-tight": "1.1", "--line-standard": "1.4", "--line-reading": "1.55",
      "--weight-regular": "400", "--weight-medium": "500", "--weight-semibold": "600",
      "--radius-none": "0", "--radius-compact": "4px", "--radius-control": "8px",
      "--radius-surface": "12px", "--radius-prominent": "16px", "--radius-pill": "999px",
      "--radius-round": "50%",
      "--radius-landing-stage": "24px", "--radius-landing-stage-compact": "20px",
      "--control-target": "44px", "--control-icon-size": "24px", "--control-disabled-opacity": ".4",
    };
    const errors = Object.entries(expected).filter(([name, wanted]) => value(name) !== wanted)
      .map(([name, wanted]) => `${name}: ${value(name)} != ${wanted}`);
    // Owner decision #295 comment 5965828337: the summary hero is a 30px title-role consumer, so no 34px token returns.
    for (const alias of ["--font-size-summary-hero", "--font-size-landing-climax", "--font-size-landing-climax-wide", "--firstrun-line", "--radius-legacy", "--radius", "--r", "--shadow", "--display", "--body", "--mono"]) {
      if (value(alias)) errors.push(`${alias} must remain absent`);
    }
    if (value("--font-size-focal-data") !== value("--font-size-feature-title")) {
      errors.push("--font-size-focal-data no longer resolves to --font-size-feature-title");
    }
    for (const name of ["--elevation-selected-shadow", "--elevation-floating-shadow", "--elevation-focus-shadow",
      "--elevation-modal-shadow", "--elevation-dialog-shadow", "--elevation-persistent-shadow",
      "--elevation-nav-shadow", "--elevation-program-dock-shadow", "--boundary-selected", "--boundary-floating", "--boundary-modal",
      "--boundary-persistent", "--boundary-required", "--boundary-decorative", "--color-action-text",
      "--color-improved", "--color-declined", "--color-maintained", "--color-warning", "--color-destructive",
      "--color-focus", "--color-disabled-reason"]) {
      if (!value(name)) errors.push(`${name} missing`);
    }
    for (const name of ["--control-primary-bg", "--control-primary-ink", "--control-primary-boundary",
      "--control-primary-disabled-bg", "--control-primary-disabled-ink", "--control-secondary-bg", "--control-secondary-ink",
      "--control-secondary-boundary", "--control-quiet-bg", "--control-quiet-ink",
      "--control-quiet-boundary", "--control-destructive-bg", "--control-destructive-ink",
      "--control-destructive-boundary", "--control-disclosure-bg", "--control-disclosure-ink",
      "--control-disclosure-boundary", "--control-selection-bg", "--control-selection-ink",
      "--control-selection-boundary", "--control-selection-active-bg", "--control-adjustment-bg",
      "--control-adjustment-ink", "--control-adjustment-boundary", "--control-field-bg", "--control-field-ink",
      "--control-field-boundary", "--control-focus-outline"]) {
      if (!value(name)) errors.push(`${name} missing`);
    }
    for (const [alias, target] of [["--control-primary-bg", "--cta"], ["--control-primary-ink", "--cta-ink"],
      ["--control-primary-disabled-bg", "--rule"], ["--control-primary-disabled-ink", "--ink-soft"],
      // Secondary, destructive and search controls are quiet fills with no outline (the Focus treatment, 2026-12-25).
      ["--control-secondary-bg", "--control-track"], ["--control-destructive-bg", "--control-secondary-bg"],
      ["--control-destructive-ink", "--danger-on-fill"], ["--color-action-text", "--ink"],
      ["--control-disclosure-ink", "--ink"],
      ["--control-selection-bg", "--surface"], ["--control-selection-boundary", "--boundary-required"],
      ["--control-selection-active-bg", "--entry-tint"], ["--control-adjustment-bg", "--control-secondary-bg"],
      ["--control-adjustment-ink", "--control-secondary-ink"], ["--control-adjustment-boundary", "--control-secondary-boundary"],
      ["--control-field-bg", "--surface"], ["--control-field-ink", "--ink"],
      ["--control-field-boundary", "--boundary-required"], ["--control-selected-boundary", "--boundary-selected"],
      ["--control-error-boundary", "--color-destructive"], ["--color-focus", "--accent"]]) {
      if (value(alias) !== value(target)) errors.push(`${alias} no longer resolves to ${target}`);
    }
    for (const name of ["--control-secondary-boundary", "--control-destructive-boundary"]) {
      if (value(name) !== "transparent") errors.push(`${name} draws an outline again`);
    }
    if (!value("--control-focus-outline").includes("2px solid")) errors.push("focus outline lost its 2px reference area");
    return { errors, shadow: value("--elevation-modal-shadow"), language: value("--font-language"), data: value("--font-training-data"),
      code: value("--font-code") };
  });
  for (const theme of ["light", "dark"]) {
    await opened.page.evaluate((next) => document.documentElement.setAttribute("data-theme", next), theme);
    const contract = await tokenContract();
    assert.deepEqual(contract.errors, [], `${theme} semantic token values resolve and retired aliases stay absent`);
    assert.match(contract.language, /Plex Sans/, "language family remains Plex Sans");
    assert.equal(contract.data, contract.language, "training data is set in the language family");
    assert.match(contract.code, /Plex Mono/, "code keeps Plex Mono");
    assert.match(contract.shadow, theme === "dark" ? /rgba\(0,0,0/ : /rgba\(27,26,23/,
      `${theme} depth uses the proper shadow channels`);
    const landingColors = await opened.page.evaluate(() => {
      const sample = document.createElement("span");
      document.body.append(sample);
      const resolve = (token) => {
        sample.style.backgroundColor = `var(${token})`;
        return getComputedStyle(sample).backgroundColor;
      };
      const colors = Object.fromEntries([
        "--color-action-text", "--color-action-on-fill", "--color-ink", "--color-focus",
        "--color-disabled-reason", "--bg", "--well", "--surface", "--control-primary-disabled-bg",
        "--control-selection-ink", "--control-selection-boundary",
        "--band-night-bg", "--band-night-raised", "--band-night-ink", "--band-night-ink-soft", "--band-night-ink-faint",
        "--band-night-accent", "--band-night-boundary-required", "--band-night-cta-bg", "--band-night-cta-ink",
        "--band-orange-bg", "--band-orange-ink", "--band-orange-cta-ink", "--band-orange-cta-mark",
        "--band-ink-bg", "--band-ink-ink",
      ].map((token) => [token, resolve(token)]));
      sample.remove();
      return colors;
    });
    const rgb = (token) => landingColors[token].match(/\d+/g).slice(0, 3).map(Number);
    const ratio = (a, b) => contrastRatio(rgb(a), rgb(b));
    // The final page's bands hold their measured pairs in both appearances (contract: Landing bands, OG-3).
    assert.ok(ratio("--band-night-cta-ink", "--band-night-cta-bg") >= 4.5, `${theme} night creation pill label has AA contrast`);
    assert.ok(ratio("--band-night-cta-bg", "--band-night-bg") >= 3, `${theme} night creation pill is distinct from the night band`);
    assert.ok(ratio("--band-orange-cta-ink", "--band-orange-ink") >= 4.5, `${theme} orange-band creation pill label has AA contrast`);
    assert.ok(ratio("--band-orange-cta-mark", "--band-orange-ink") >= 3, `${theme} orange-band creation arrow has 3:1 on the pill`);
    assert.ok(ratio("--band-orange-ink", "--band-orange-bg") >= 4.5, `${theme} text on the orange band has AA contrast`);
    assert.ok(ratio("--band-orange-ink", "--band-orange-bg") >= 3, `${theme} the orange-band pill is distinct from the orange field`);
    assert.ok(ratio("--band-night-ink", "--band-night-bg") >= 4.5 && ratio("--band-night-ink-soft", "--band-night-raised") >= 4.5 &&
      ratio("--band-night-ink-faint", "--band-night-bg") >= 4.5, `${theme} night-band text has AA contrast on both grounds`);
    assert.ok(ratio("--band-night-boundary-required", "--band-night-raised") >= 3, `${theme} the proof rail's inactive step has 3:1 on the raised night band`);
    assert.ok(ratio("--band-night-accent", "--band-night-raised") >= 3, `${theme} the proof's current chapter line has 3:1 on the raised night band`);
    assert.ok(ratio("--band-ink-ink", "--band-ink-bg") >= 4.5, `${theme} text on the ink band has AA contrast`);
    assert.ok(ratio("--color-focus", "--bg") >= 3, `${theme} landing focus ring is visible outside the button`);
    assert.ok(ratio("--color-ink", "--control-primary-disabled-bg") >= 4.5, `${theme} disabled creation label remains readable`);
    assert.ok(ratio("--control-selection-ink", "--surface") >= 4.5, `${theme} Include and Avoid default labels have AA contrast`);
    assert.ok(ratio("--control-selection-ink", "--well") >= 4.5, `${theme} Include and Avoid hover labels have AA contrast`);
    assert.ok(ratio("--control-selection-boundary", "--surface") >= 3, `${theme} preference selection boundary is visible`);
    assert.ok(ratio("--color-focus", "--surface") >= 3, `${theme} preference focus outline is visible`);
    assert.ok(ratio("--color-disabled-reason", "--surface") >= 4.5, `${theme} disabled preference explanation remains readable`);

    for (const [width, expectedStage] of [[390, 24], [340, 20], [320, 20]]) {
      await opened.page.setViewportSize({ width, height: 844 });
      await opened.page.waitForFunction((w) => window.innerWidth === w, width, { timeout: 5000 });
      await opened.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const radii = await opened.page.evaluate(() => ({
        // The proof's plate is the camera's frame (polish brief, 2026-10-30): the phone inside it is drawn at its own size.
        stages: [...document.querySelectorAll(".firstrun-proof__device")].map((stage) => getComputedStyle(stage).borderTopLeftRadius),
      }));
      assert.ok(radii.stages.length > 0, `${theme} landing has the proof's phone plate at ${width}px`);
      assert.ok(radii.stages.every((radius) => radius === `${expectedStage}px`),
        `${theme} phone plate keeps ${expectedStage}px at ${width}px: ${JSON.stringify(radii)}`);
    }
    await opened.page.setViewportSize({ width: 390, height: 844 });
    await opened.page.waitForFunction(() => window.innerWidth === 390, undefined, { timeout: 5000 });
    await opened.page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const typography = await opened.page.evaluate(() => ({
      prose: getComputedStyle(document.querySelector(".firstrun-chapter__text")).fontFamily,
      data: getComputedStyle(document.querySelector(".firstrun-fx__hd1")).fontFamily,
      proofData: getComputedStyle(document.querySelector("#firstRunDemo .fx-cue__load")).fontFamily,
    }));
    assert.match(typography.prose, /Plex Sans/, `${theme} ordinary landing prose uses the language font`);
    assert.match(typography.data, /Plex Mono/, `${theme} the feature screens set their figures in Mono`);
    assert.match(typography.proofData, /Plex Mono/, `${theme} the proof's phone sets its figures in Mono, as Focus does`);

    // The pressed state is the press module's `.is-pressed` (ADR 0023), not `:active`.
    assert.equal(await opened.page.locator("#firstRunImport").count(), 1, "landing Import control is present for pressed-state proof");
    const pressedImport = await opened.page.locator("#firstRunImport").evaluate((button) => {
      button.classList.add("is-pressed");
      const style = getComputedStyle(button);
      const read = { ink: style.color, edge: style.borderTopColor, background: style.backgroundColor, line: style.textDecorationLine, border: style.borderTopWidth };
      button.classList.remove("is-pressed");
      return read;
    });
    assert.equal(pressedImport.background, "rgba(0, 0, 0, 0)", `${theme} Track is Build's outlined peer: no fill`);
    assert.doesNotMatch(pressedImport.line, /underline/, `${theme} Track is no longer an underlined link`);
    assert.ok(parseFloat(pressedImport.border) >= 1, `${theme} Track's outline is its boundary: ${pressedImport.border}`);
    assert.equal(pressedImport.edge, pressedImport.ink, `${theme} Track's outline is drawn in its own ink`);
  }
  await opened.page.evaluate(() => document.documentElement.style.setProperty("--r", "var(--radius-control)"));
  assert.ok((await tokenContract()).errors.some((error) => error.includes("--r must remain absent")), "a retired compatibility alias cannot be reintroduced");
  await opened.page.evaluate(() => {
    document.documentElement.style.removeProperty("--r");
    document.documentElement.style.setProperty("--radius-landing-stage", "16px");
  });
  assert.ok((await tokenContract()).errors.some((error) => error.includes("--radius-landing-stage")), "flattening the plate's rendered token is rejected");
  await opened.page.evaluate(() => {
    document.documentElement.style.removeProperty("--radius-landing-stage");
    document.documentElement.setAttribute("data-theme", "light");
  });
  const real = await opened.page.evaluate(measureRenderedRoles, [{ selector: "#firstRunCreate", kind: "text" }]);
  assert.equal(real[0].status, "pass", `actual landing CTA has compliant rendered label: ${JSON.stringify(real)}`);
  const realLink = await opened.page.evaluate(measureRenderedRoles, [{ selector: "#firstRunImport", kind: "text" }, { selector: "#firstRunPrivacy", kind: "text" }]);
  assert.ok(realLink.every((item) => item.status === "pass"), `actual landing Track and Privacy labels are compliant: ${JSON.stringify(realLink)}`);
  const wrongExceptionStates = inventory.exceptions.map((item) => item.selector === ".firstrun__logo"
    ? { ...item, catalogStates: ["settings/main"] } : item);
  const exceptionCoverage = await opened.page.evaluate(inspectRoleCoverage, {
    key: "onboarding-start/first-run", components: inventory.components,
    exceptions: wrongExceptionStates, progressCandidateSelectors: inventory.progressCandidateSelectors,
  });
  assert.ok(exceptionCoverage.problems.some((item) => item.includes("uses exception .firstrun__logo outside its catalog states")),
    "an exception cannot cover a state it does not own");
  await opened.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="uiSystemFaults" style="position:fixed;top:100px;left:20px;background:#fff;padding:8px;z-index:999">
      <p id="uiBadText" style="font-size:16px;color:#808080;background:#fff">Bad body text</p>
      <span id="uiBadIcon" style="display:block;width:24px;height:24px;background:#aaa;mask:linear-gradient(#000,#000)"></span>
      <button id="uiBadBoundary" style="display:block;border:1px solid #ddd;background:#fff;color:#111">Boundary</button>
      <button id="uiDecorativeSide" style="display:block;border:0;border-bottom:1px solid var(--boundary-decorative);border-left:3px solid #111;background:#fff;color:#111">Required edge</button>
      <button id="uiBadFocus" style="display:block;outline:2px solid #ddd;background:#fff;color:#111">Focus</button>
      <button id="uiDuplicateFocus" style="display:block;background:#fff;color:#111">First duplicate</button>
      <button id="uiDuplicateFocus" style="display:block;background:#fff;color:#111">Second duplicate</button>
      <button id="uiThinFocus" style="display:block;outline:1px solid #111;background:#fff;color:#111">Thin focus</button>
      <svg style="display:block;width:48px;height:48px"><circle id="uiBadArc" cx="24" cy="24" r="18" fill="none" stroke="#ddd" stroke-width="6" /></svg>
      <style>#uiDuplicateFocus:focus-visible{outline:2px solid #111}</style>
      <p id="uiUnsupported" style="background:linear-gradient(#fff,#eee);color:#333">Gradient</p>
      <button id="uiDisabled" disabled style="color:#aaa;background:#fff">Unavailable</button>
      <p id="uiDisabledReason" style="color:#808080;background:#fff">Why unavailable</p>
      <div style="opacity:0"><span id="uiTransparentText">Closed layer</span></div>
    </div>`));
  const measured = await opened.page.evaluate(measureRenderedRoles, [
    { selector: "#uiBadText", kind: "text" }, { selector: "#uiBadIcon", kind: "icon" },
    { selector: "#uiBadArc", kind: "boundary" },
    { selector: "#uiBadBoundary", kind: "boundary" }, { selector: "#uiBadFocus", kind: "focus" },
    { selector: "#uiDecorativeSide", kind: "boundary" },
    { selector: "#uiThinFocus", kind: "focus" },
    { selector: "#uiUnsupported", kind: "text" }, { selector: "#uiDisabled", kind: "disabled-control" },
    { selector: "#uiDisabledReason", kind: "disabled-reason" },
  ]);
  for (const selector of ["#uiBadText", "#uiBadIcon", "#uiBadArc", "#uiBadBoundary", "#uiBadFocus", "#uiThinFocus", "#uiDisabledReason"]) {
    assert.equal(measured.find((item) => item.selector === selector)?.status, "fail", `${selector} deliberate rendered-role failure is rejected: ${JSON.stringify(measured)}`);
  }
  assert.equal(measured.find((item) => item.selector === "#uiUnsupported")?.status, "unsupported", "unresolved effective background blocks rather than passing");
  assert.equal(measured.find((item) => item.selector === "#uiDecorativeSide")?.status, "pass",
    `a decorative separator cannot fail a separate required control edge: ${JSON.stringify(measured)}`);
  assert.equal(measured.find((item) => item.selector === "#uiDisabled")?.status, "exempt", "disabled control mass is exempt without exempting its reason");
  // R7 V-17 (owner decision #295 comment 5965828337): one primary label size, the contract's 16px control role. The real
  // landing CTA passes; an 18px primary (the retired onboarding override) is rejected by the same rendered check, which
  // the catalog sweep (tools/check-ui-system.mjs) runs over every landing, onboarding and app primary control.
  await opened.page.evaluate(() => document.body.insertAdjacentHTML("beforeend",
    `<button id="uiBigPrimary" style="position:fixed;top:300px;left:20px;font-size:18px;background:#111;color:#fff">Big primary</button>`));
  const primaryLabels = await opened.page.evaluate(measureRenderedRoles, { components: [
    { selector: "#firstRunCreate", roles: { control: "primary" } }, { selector: "#uiBigPrimary", roles: { control: "primary" } },
  ] });
  const labelSize = (selector) => primaryLabels.find((item) => item.kind === "primary-label-size" && item.selector.startsWith(`${selector}:`));
  assert.equal(labelSize("#firstRunCreate")?.status, "pass", `the landing CTA label is the control size: ${JSON.stringify(primaryLabels.filter((item) => item.kind === "primary-label-size"))}`);
  assert.equal(labelSize("#uiBigPrimary")?.status, "fail", "an 18px primary label is rejected");
  // R7 V-01: the trailing arrow is a mark on the button's own ground and holds the 3:1 mark contrast. The real landing arrow
  // passes; an accent arrow on a parchment ground (2.05:1, the dark app CTA before the fix) is rejected.
  await opened.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <button id="uiAccentArrow" style="position:fixed;top:360px;left:20px;width:120px;height:48px;font-size:16px;background:#DED7CC;color:#161513;border:0">Go</button>
    <style>#uiAccentArrow::after{content:"";position:absolute;right:10px;top:12px;width:22px;height:22px;background:#F2703B}</style>`));
  const arrows = await opened.page.evaluate(measureRenderedRoles, { components: [
    { selector: "#firstRunCreate", roles: { control: "primary" } }, { selector: "#uiAccentArrow", roles: { control: "primary" } },
  ] });
  const arrow = (selector) => arrows.find((item) => item.kind === "state-mark" && item.selector.startsWith(`${selector}:`));
  assert.equal(arrow("#uiAccentArrow")?.status, "fail", `an accent arrow on the parchment CTA ground is rejected: ${JSON.stringify(arrow("#uiAccentArrow"))}`);
  assert.ok(arrow("#uiAccentArrow")?.ratio < 3, "the rejected arrow reads under 3:1");
  const visibleMeasurements = await opened.page.evaluate(measureRenderedRoles, { components: [] });
  assert.ok(!visibleMeasurements.some((item) => item.selector === "text:#uiTransparentText"),
    "fully transparent content is not treated as a live rendered role");
  const duplicateFocus = await auditFocusRoles(opened.page, {
    key: "onboarding-start/first-run [duplicate-id fixture]",
    components: [{ selector: "#uiDuplicateFocus", roles: { control: "secondary" }, states: ["focus-visible"] }],
    pixels: (await opened.page.screenshot({ animations: "disabled" })).toString("base64"),
  });
  assert.equal(duplicateFocus.measurements.total, 2, "duplicate-ID controls each receive an independent focus measurement");
  assert.equal(duplicateFocus.measurements.pass, 2, `both duplicate-ID focus outlines are measured: ${JSON.stringify(duplicateFocus)}`);
  // A control in a fixed layer that paints nothing floats over a band outside its DOM
  // ancestry (the landing dock). Its outline is read against the rendered band, not the
  // light page behind the layer: an ink outline over an ink band fails although the page
  // walk would pass it, and a paper outline over the same band passes although the page
  // walk would fail it.
  await opened.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="uiFloatBand" style="position:fixed;top:300px;left:0;width:360px;height:160px;background:#141310;z-index:1000"></div>
    <div id="uiFloatLayer" style="position:fixed;top:330px;left:30px;width:300px;z-index:1001">
      <button id="uiFloatInk" style="display:block;width:240px;height:40px;outline:2px solid #141310;outline-offset:3px;background:#F2EFE9;color:#141310">Ink ring</button>
      <button id="uiFloatPaper" style="display:block;margin-top:24px;width:240px;height:40px;outline:2px solid #F2EFE9;outline-offset:3px;background:#141310;color:#F2EFE9">Paper ring</button>
    </div>`));
  const floatPixels = (await opened.page.screenshot({ animations: "disabled" })).toString("base64");
  const floating = await opened.page.evaluate(measureRenderedRoles, { pixels: floatPixels, requests: [
    { selector: "#uiFloatInk", kind: "focus" }, { selector: "#uiFloatPaper", kind: "focus" },
  ] });
  assert.equal(floating.find((item) => item.selector === "#uiFloatInk")?.status, "fail",
    `an ink outline over an ink band beneath a bare fixed layer is rejected: ${JSON.stringify(floating)}`);
  assert.equal(floating.find((item) => item.selector === "#uiFloatPaper")?.status, "pass",
    `a paper outline over an ink band beneath a bare fixed layer reads against that band: ${JSON.stringify(floating)}`);
  await opened.page.evaluate(() => { document.querySelector("#uiFloatBand")?.remove(); document.querySelector("#uiFloatLayer")?.remove(); });
  // A ground the page walk cannot resolve (a glass layer, like the dock) is read from the screenshot, which is in device
  // pixels: the catalog captures at 2x. Light text on a glass layer over a dark band low on the page reads against that
  // band, not against the light page at half its height.
  await opened.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="uiGlassBand" style="position:fixed;top:560px;left:0;width:360px;height:160px;background:#141310;z-index:1000"></div>
    <div id="uiGlassLayer" style="position:fixed;top:580px;left:20px;width:320px;height:120px;backdrop-filter:blur(1px);z-index:1001">
      <span id="uiGlassText" style="display:block;padding:40px 20px;font-size:16px;color:#F2EFE9">Glass text</span>
    </div>`));
  const glassPixels = (await opened.page.screenshot({ animations: "disabled" })).toString("base64");
  const glass = await opened.page.evaluate(measureRenderedRoles, { pixels: glassPixels, requests: [{ selector: "#uiGlassText", kind: "text" }] });
  assert.equal(glass[0]?.status, "pass", `a sampled ground is read at the element's device-pixel position: ${JSON.stringify(glass)}`);
  await opened.page.evaluate(() => { document.querySelector("#uiGlassBand")?.remove(); document.querySelector("#uiGlassLayer")?.remove(); });
  // A native modal dialog (showModal) makes everything outside it inert: the platform drops it from focus, pointer and
  // the accessibility tree, and only draws it dimmed beneath the dialog. The audit treats that content as it treats
  // [inert]: not measured, not owed an inventory role, and a requested role there is exempt rather than missing (#454).
  // The dialog's own content is still audited.
  await opened.page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", `
      <div id="uiBehindModal" style="position:fixed;top:120px;left:20px;width:300px;background:#fff;padding:8px">
        <p id="uiBehindText" style="font-size:16px;color:#c8c8c8">Dimmed text</p>
        <button id="uiBehindControl" class="ui-behind-modal" style="width:160px;height:44px;outline:2px solid #d0d0d0;background:#fff;color:#c0c0c0">Behind</button>
      </div>
      <dialog id="uiModalDialog" style="top:400px;margin:0 20px;padding:12px;background:#fff">
        <p id="uiModalText" style="font-size:16px;color:#c8c8c8;background:#fff">Faint text in the dialog</p>
        <button id="uiModalControl" class="ui-in-modal">Inside</button>
      </dialog>`);
    document.querySelector("#uiModalDialog").showModal();
  });
  const modalPixels = (await opened.page.screenshot({ animations: "disabled" })).toString("base64");
  const modalRequests = await opened.page.evaluate(measureRenderedRoles, { pixels: modalPixels, requests: [
    { selector: "#uiBehindText", kind: "text" }, { selector: "#uiModalText", kind: "text" },
  ] });
  const modalOf = (selector) => modalRequests.find((item) => item.selector === selector);
  assert.equal(modalOf("#uiBehindText")?.status, "exempt",
    `a requested role behind an open modal dialog is exempt, neither measured nor missing: ${JSON.stringify(modalRequests)}`);
  assert.equal(modalOf("#uiModalText")?.status, "fail",
    `the modal dialog's own content is still measured: ${JSON.stringify(modalRequests)}`);
  const modalSweep = await opened.page.evaluate(measureRenderedRoles, { pixels: modalPixels, components: [] });
  assert.ok(!modalSweep.some((item) => item.selector.includes("uiBehind") || item.selector.includes("Dimmed text")),
    `the sweep measures nothing behind an open modal dialog: ${JSON.stringify(modalSweep.filter((item) => /uiBehind|Dimmed/.test(item.selector)))}`);
  const modalFocus = await auditFocusRoles(opened.page, {
    key: "onboarding-start/first-run [modal fixture]",
    components: [{ selector: "#uiBehindControl", roles: { control: "secondary" }, states: ["focus-visible"] }],
    pixels: modalPixels,
  });
  assert.equal(modalFocus.measurements.total, 0, `a control behind an open modal dialog gets no focus measurement: ${JSON.stringify(modalFocus)}`);
  const modalCoverage = await opened.page.evaluate(inspectRoleCoverage, {
    key: "onboarding-start/first-run", components: inventory.components,
    exceptions: inventory.exceptions, progressCandidateSelectors: inventory.progressCandidateSelectors,
  });
  assert.ok(!modalCoverage.problems.some((item) => item.includes("#uiBehindControl")),
    `a control behind an open modal dialog owes no inventory role: ${JSON.stringify(modalCoverage.problems.filter((item) => item.includes("uiBehind")))}`);
  assert.ok(modalCoverage.problems.some((item) => item.includes("#uiModalControl") && item.includes("has no inventory role")),
    `a control inside the modal dialog is still owed one: ${JSON.stringify(modalCoverage.problems.filter((item) => item.includes("uiModal")))}`);
  await opened.page.evaluate(() => { document.querySelector("#uiModalDialog")?.close(); document.querySelector("#uiModalDialog")?.remove(); document.querySelector("#uiBehindModal")?.remove(); });
  const auditProblems = renderedRoleProblems("onboarding-start/first-run [en/light]", [
    ...measured,
    { selector: "#uiMissing", kind: "boundary", status: "missing" },
  ]);
  assert.ok(auditProblems.some((item) => item.includes("#uiBadText fail")), "the catalog audit turns low rendered text contrast into a blocking finding");
  assert.ok(auditProblems.some((item) => item.includes("#uiBadArc fail")), "the catalog audit rejects a low-contrast SVG boundary stroke");
  assert.ok(auditProblems.some((item) => item.includes("#uiUnsupported unsupported")), "the catalog audit blocks unresolved rendered backgrounds");
  assert.ok(auditProblems.some((item) => item.includes("#uiMissing missing")), "the catalog audit blocks a missing required role measurement");
  assert.ok(!auditProblems.some((item) => item.includes("disabled-control #uiDisabled")), "an inactive control exemption does not become a catalog failure");
  await opened.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="uiRadioContexts" style="position:fixed;top:180px;left:20px;z-index:1000">
      <div class="onb__opts onb__list" style="display:block;width:220px;padding:8px;background:#fff;border:2px solid #6e6a63">
        <button class="radio-card" id="uiRadioGood" style="display:flex;border:0;background:transparent;color:#111">
          <span class="radio-card__mark" style="display:block;width:16px;height:16px;border:2px solid #6e6a63;background:#fff"></span>Good choice
        </button>
        <button class="radio-card" id="uiRadioBad" style="display:flex;border:0;background:transparent;color:#111">
          <span class="radio-card__mark" style="display:block;width:16px;height:16px;border:2px solid #ddd;background:#fff"></span>Bad choice
        </button>
      </div>
      <button id="uiSelectedMark" aria-pressed="true" style="position:relative;display:block;width:60px;height:32px;background:#fff;color:#111">
        <span>Selected</span>
      </button>
      <button id="uiRequiredSelectedMark" aria-pressed="true" style="position:relative;display:block;width:60px;height:32px;border:2px solid #111;background:#fff;color:#111">
        <span>Selected with required boundary</span>
      </button>
      <button id="uiSelectedDotGood" aria-pressed="true" style="position:relative;display:block;width:60px;height:44px;border:2px solid #111;background:#fff;color:#111">Dot</button>
      <button id="uiSelectedDotBad" aria-pressed="true" style="position:relative;display:block;width:60px;height:44px;border:2px solid #111;background:#fff;color:#111">Dot</button>
      <div id="uiOwnMarkGood" aria-current="true" style="width:80px;height:44px;background:#fff;color:#111"><span data-state-mark style="display:block;width:24px;height:24px;border-radius:50%;background:#111;color:#fff">1</span></div>
      <div id="uiOwnMarkBad" aria-current="true" style="width:80px;height:44px;background:#fff;color:#111"><span data-state-mark style="display:block;width:24px;height:24px;border-radius:50%;background:#e6e6e6;color:#111">1</span></div>
      <button id="uiSelectedSurface" aria-pressed="true" style="position:relative;isolation:isolate;display:block;width:80px;height:44px;border:0;background:none;color:#111">Pill</button>
      <button id="uiSurfaceTextGood" class="uiSurfaceTextGood" style="position:relative;isolation:isolate;display:block;width:80px;height:44px;border:0;background:none;color:#fff">Pill</button>
      <button id="uiSurfaceTextBad" class="uiSurfaceTextBad" style="position:relative;isolation:isolate;display:block;width:80px;height:44px;border:0;background:none;color:#111">Pill</button>
      <button id="uiPseudoGood" role="checkbox" aria-checked="false" style="display:block;width:44px;height:32px;border:0;background:transparent"></button>
      <button id="uiPseudoBad" role="checkbox" aria-checked="false" style="display:block;width:44px;height:32px;border:0;background:transparent"></button>
      <style>
        #uiSelectedMark::before,#uiRequiredSelectedMark::before{content:"";position:absolute;left:0;top:0;width:4px;height:100%;background:#111}
        #uiPseudoGood::before,#uiPseudoBad::before{content:"";display:inline-block;width:16px;height:16px;border-radius:50%}
        #uiPseudoGood::before{border:2px solid #6e6a63}
        #uiPseudoBad::before{border:2px solid #ddd}
        #uiSelectedDotGood::before,#uiSelectedDotBad::before{content:"";position:absolute;right:4px;top:4px;width:8px;height:8px;border-radius:50%}
        #uiSelectedDotGood::before{background:#111}
        #uiSelectedDotBad::before{background:#f1f1f1}
        #uiSurfaceTextGood::before,#uiSurfaceTextBad::before{content:"";position:absolute;inset:4px;z-index:-1;border-radius:999px;background:#1b1a17}
        #uiSelectedSurface::before{content:"";position:absolute;inset:4px;z-index:-1;border:1px solid #111;border-radius:999px;background:#f3f2ef}
      </style>
    </div>`));
  const contextualRoles = await opened.page.evaluate(measureRenderedRoles, { components: [
    { selector: ".radio-card", roles: { control: "selection", boundary: "required" } },
    { selector: "#uiSelectedMark", roles: { control: "selection" } },
    { selector: "#uiRequiredSelectedMark", roles: { control: "selection", boundary: "required" } },
    { selector: "#uiSelectedDotGood", roles: { control: "selection", boundary: "required" } },
    { selector: "#uiSelectedDotBad", roles: { control: "selection", boundary: "required" } },
    { selector: "#uiSelectedSurface", roles: { control: "selection", boundary: "required" } },
    { selector: "#uiOwnMarkGood", roles: { elevation: "selected", boundary: "decorative" } },
    { selector: "#uiOwnMarkBad", roles: { elevation: "selected", boundary: "decorative" } },
    { selector: "#uiPseudoGood", roles: { control: "selection", boundary: "required" } },
    { selector: "#uiPseudoBad", roles: { control: "selection", boundary: "required" } },
  ] });
  const groupedMarks = contextualRoles.filter((item) => item.selector.includes("radio-card__mark"));
  assert.deepEqual(groupedMarks.map((item) => item.status).sort(), ["fail", "pass"],
    `grouped choices measure their actual marks without treating transparent rows as boundaries: ${JSON.stringify(contextualRoles)}`);
  // Contract, choice rows (owner 2026-10-24): a choice row's required boundary is its mark, not a box or its group.
  assert.ok(!contextualRoles.some((item) => item.kind === "boundary" && item.selector.includes("onb__opts.onb__list")),
    "a choice row's group is not measured as its boundary: the mark is");
  assert.equal(contextualRoles.find((item) => item.selector.includes("#uiPseudoGood") && item.kind === "boundary")?.status, "pass",
    `required pseudo-element boundaries use their rendered border: ${JSON.stringify(contextualRoles)}`);
  assert.equal(contextualRoles.find((item) => item.selector.includes("#uiPseudoBad") && item.kind === "boundary")?.status, "fail",
    `a low-contrast pseudo-element boundary remains a deliberate rendered-role failure: ${JSON.stringify(contextualRoles)}`);
  assert.equal(contextualRoles.find((item) => item.kind === "state-mark" && item.selector.includes("uiSelectedMark"))?.status, "pass",
    "selected state measures its visible stripe rather than its quiet background wash");
  assert.equal(contextualRoles.find((item) => item.kind === "state-mark" && item.selector.includes("uiRequiredSelectedMark"))?.status, "pass",
    "a required control boundary does not suppress selected state-mark contrast");
  // A surface-sized pseudo-element (the filter chip's drawn pill) is the control's surface, measured by its boundary;
  // a small one is a state mark and is still measured, so a faint dot or tick cannot pass as a surface.
  assert.equal(contextualRoles.find((item) => item.kind === "state-mark" && item.selector.includes("uiSelectedDotGood"))?.status, "pass",
    `a small selected dot is measured as a state mark: ${JSON.stringify(contextualRoles)}`);
  assert.equal(contextualRoles.find((item) => item.kind === "state-mark" && item.selector.includes("uiSelectedDotBad"))?.status, "fail",
    `a faint small selected dot is still a deliberate state-mark failure: ${JSON.stringify(contextualRoles)}`);
  assert.equal(contextualRoles.find((item) => item.kind === "state-mark" && item.selector.includes("uiOwnMarkGood"))?.status, "pass",
    `a selected row is told by the mark it names: ${JSON.stringify(contextualRoles)}`);
  assert.equal(contextualRoles.find((item) => item.kind === "state-mark" && item.selector.includes("uiOwnMarkBad"))?.status, "fail",
    `a faint named mark is still a deliberate state-mark failure: ${JSON.stringify(contextualRoles)}`);
  assert.ok(!contextualRoles.some((item) => item.kind === "state-mark" && item.selector.includes("uiSelectedSurface")),
    `a pseudo-element covering the control is its surface, not a state mark: ${JSON.stringify(contextualRoles)}`);
  assert.equal(contextualRoles.find((item) => item.kind === "boundary" && item.selector.includes("uiSelectedSurface"))?.status, "pass",
    `the surface pseudo-element's boundary is what is measured: ${JSON.stringify(contextualRoles)}`);
  const surfaceText = (await opened.page.evaluate(measureRenderedRoles, { components: [] })).filter((item) => item.kind === "text" && item.selector.includes("uiSurfaceText"));
  assert.equal(surfaceText.find((item) => item.selector.includes("uiSurfaceTextGood"))?.status, "pass",
    `a label is measured on the surface drawn behind it: ${JSON.stringify(surfaceText)}`);
  assert.equal(surfaceText.find((item) => item.selector.includes("uiSurfaceTextBad"))?.status, "fail",
    `a label lost in the surface drawn behind it is still a failure: ${JSON.stringify(surfaceText)}`);
  await opened.page.evaluate(() => document.querySelector("#uiSystemFaults")?.remove());
  // A heading is read whole (R7 V-05): a line clamp that cuts one short fails the audit; one that only reserves room does not.
  await opened.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="uiClampFixtures" style="position:fixed;top:60px;left:20px;width:90px;background:#fff;z-index:999">
      <h2 id="uiClampCut" style="margin:0;font-size:16px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden">A long day title that needs many lines</h2>
      <div id="uiClampRole" role="heading" aria-level="2" style="margin:0;font-size:16px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden">Another long heading in a role</div>
      <h2 id="uiClampRoom" style="margin:0;font-size:16px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden">Short</h2>
      <h2 id="uiClampNone" style="margin:0;font-size:16px">A heading with no clamp wraps in full</h2>
    </div>`));
  const clampFindings = await opened.page.evaluate(measureClampedHeadings);
  const clampStatus = (id) => clampFindings.find((item) => item.selector.startsWith(`#${id}:`))?.status;
  assert.equal(clampStatus("uiClampCut"), "fail", `a clamp that cuts a heading short fails: ${JSON.stringify(clampFindings)}`);
  assert.equal(clampStatus("uiClampRole"), "fail", "a role=heading element is held to the same rule");
  assert.equal(clampStatus("uiClampRoom"), "pass", "a clamp that cuts nothing passes");
  assert.equal(clampStatus("uiClampNone"), undefined, "an unclamped heading is not a clamp finding");
  assert.equal(renderedRoleProblems("fixture", clampFindings).length, 2, "exactly the two cut headings become audit problems");
  assert.match(renderedRoleProblems("fixture", clampFindings)[0], /-webkit-line-clamp 2 cuts the heading short/, "the finding names the clamp and the cut");
  await opened.page.evaluate(() => document.querySelector("#uiClampFixtures")?.remove());
  await opened.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `
    <div id="uiSystemFaults" style="position:fixed;top:100px;left:20px;background:#fff;z-index:999">
      <button id="uiUnmapped">Unmapped</button>
      <button id="uiWrongIntent" data-action-role="removal">Remove</button>
      <div id="uiOuter" style="width:100px;height:100px;box-shadow:0 3px 8px #555">
        <div id="uiInner" style="width:50px;height:50px;box-shadow:0 2px 4px #555"></div>
      </div>
      <div id="uiMissingProgress" class="segbar" style="width:100px;height:10px"></div>
      <progress id="uiNativeProgress" max="3" value="1" style="width:100px;height:10px"></progress>
    </div>`));
  const fixtureComponent = (selector, roles) => ({ id: selector, selector, roles, catalogStates: ["onboarding-start/first-run"] });
  const coverage = await opened.page.evaluate(inspectRoleCoverage, {
    key: "onboarding-start/first-run", components: [
      ...inventory.components,
      fixtureComponent("#uiOuter", { elevation: "flat" }),
      fixtureComponent("#uiInner", { elevation: "flat" }),
      fixtureComponent("#uiWrongIntent", { control: "secondary" }),
      { ...fixtureComponent("#uiMissingProgress", { progress: "task" }), progressScopes: { "entry-route-step": "task" } },
    ], exceptions: inventory.exceptions, progressCandidateSelectors: inventory.progressCandidateSelectors,
  });
  assert.ok(coverage.problems.some((item) => item.includes("#uiUnmapped has no inventory role")), "visible control without a role fails");
  assert.ok(coverage.problems.some((item) => item.includes("#uiWrongIntent removal action is secondary, expected destructive")),
    "same-looking Replace and Remove actions cannot share a semantic role");
  assert.ok(coverage.problems.some((item) => item.includes("#uiInner creates nested elevation")), "nested outward shadows fail");
  assert.ok(coverage.problems.some((item) => item.includes("#uiMissingProgress progress needs declared dimension/scope")), "missing progress dimension fails");
  assert.ok(coverage.problems.some((item) => item.includes("#uiNativeProgress has no inventory role")),
    "a new native progress mark cannot evade the inventory selector list");
  await opened.page.evaluate(() => {
    const node = document.querySelector("#uiMissingProgress");
    node.dataset.progressDimension = "task";
    node.dataset.progressScope = "invented-scope";
  });
  const wrongScope = await opened.page.evaluate(inspectRoleCoverage, {
    key: "onboarding-start/first-run", components: [
      ...inventory.components,
      { ...fixtureComponent("#uiMissingProgress", { progress: "task" }), progressScopes: { "entry-route-step": "task" } },
    ], exceptions: inventory.exceptions, progressCandidateSelectors: inventory.progressCandidateSelectors,
  });
  assert.ok(wrongScope.problems.some((item) => item.includes("#uiMissingProgress progress needs declared dimension/scope")),
    "an invented scope fails even when its dimension is valid");
  const ambiguousRendered = await opened.page.evaluate(inspectRoleCoverage, {
    key: "onboarding-start/first-run", components: [
      ...inventory.components,
      fixtureComponent("#uiUnmapped", { control: "secondary" }),
      fixtureComponent("button#uiUnmapped", { control: "destructive" }),
    ], exceptions: inventory.exceptions, progressCandidateSelectors: inventory.progressCandidateSelectors,
    allowProgressDebt: true,
  });
  assert.ok(ambiguousRendered.problems.some((item) => item.includes("#uiUnmapped ambiguous roles")), "overlapping selectors fail instead of guessing by order");
  for (const sharedCapture of [
    { ...capture, flow: "onboarding-shared", screen: "preview", viewport: "phone-320" },
    { ...capture, flow: "onboarding-shared", screen: "preview", text: "text200" },
  ]) {
    const sharedPage = await openPage(browser, manifest, sharedCapture, onboardingState("onboarding-shared/preview", "en"));
    try {
      await ONBOARDING_SCENARIOS["onboarding-shared/preview"](sharedPage.page);
      const geometry = await sharedPage.page.evaluate(() => {
        const strip = document.querySelector(".entry__strip");
        const metrics = [...document.querySelectorAll(".entry__strip .entry__strip-cell")];
        const rects = metrics.map((node) => {
          const rect = node.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
            text: node.textContent.trim(), scrollWidth: node.scrollWidth, clientWidth: node.clientWidth,
            scrollHeight: node.scrollHeight, clientHeight: node.clientHeight };
        });
        const overlaps = [];
        for (let left = 0; left < rects.length; left++) for (let right = left + 1; right < rects.length; right++) {
          const a = rects[left], b = rects[right];
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps.push([a.text, b.text]);
        }
        return { viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth,
          stripWidth: strip?.scrollWidth || 0, stripClientWidth: strip?.clientWidth || 0,
          metricCount: metrics.length, overlaps, overflowingMetrics: rects.filter((item) => item.scrollWidth > item.clientWidth + 1 || item.scrollHeight > item.clientHeight + 1) };
      });
      assert.equal(geometry.metricCount, 4, `${sharedCapture.viewport}/${sharedCapture.text}: all four shared summary facts render`);
      assert.ok(geometry.document <= geometry.viewport, `${sharedCapture.viewport}/${sharedCapture.text}: no document overflow: ${JSON.stringify(geometry)}`);
      assert.ok(geometry.stripWidth <= geometry.stripClientWidth + 1,
        `${sharedCapture.viewport}/${sharedCapture.text}: summary metrics fit their strip: ${JSON.stringify(geometry)}`);
      assert.deepEqual(geometry.overlaps, [],
        `${sharedCapture.viewport}/${sharedCapture.text}: summary metric rows do not overlap: ${JSON.stringify(geometry)}`);
      assert.deepEqual(geometry.overflowingMetrics, [],
        `${sharedCapture.viewport}/${sharedCapture.text}: summary metric text remains inside each item: ${JSON.stringify(geometry)}`);
    } finally { await sharedPage.context.close(); }
  }
  // Words and figures share the language font (the Focus treatment, 2026-12-25; R7 V-18 set figures in Mono). On the
  // onboarding review lines (a day's meta and the Before / Now change grid) every digit run still sits in a `.num`
  // element, set in tabular figures. The catalogue card's own facts strip
  // (`.entry-prog__facts`/`.entry__facts`) retired with the Browse route.
  const FIGURE_LINES = [".onb__dayname > span:not(.onb__daynum)", ".entry__change-grid dd", ".review__daymeta"];
  for (const locale of ["en", "pt"]) {
    for (const key of ["onboarding-recommend/result-corrected", "onboarding-import/preview", "onboarding-shared/preview"]) {
      const figureCapture = { flow: key.split("/")[0], screen: key.split("/")[1], viewport: "phone-390", theme: "light", locale, text: "normal", motion: "normal" };
      const figurePage = await openPage(browser, manifest, figureCapture, onboardingState(key, locale));
      try {
        await ONBOARDING_SCENARIOS[key](figurePage.page);
        await settle(figurePage.page);
        const lines = await figurePage.page.evaluate((selectors) => {
          const visible = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";
          const mono = (node) => /mono/i.test(getComputedStyle(node).fontFamily);
          return [...document.querySelectorAll(selectors.join(","))].filter(visible).map((node) => {
            const loose = [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.textContent).join(" ");
            const figures = [...node.querySelectorAll(".num")];
            return { text: node.textContent.trim(), wordsMono: mono(node), looseDigits: /\d/.test(loose), figures: figures.length,
              figuresMono: figures.some(mono), figuresTabular: figures.every((figure) => getComputedStyle(figure).fontVariantNumeric.includes("tabular-nums")), figuresText: figures.map((figure) => figure.textContent).join(" ") };
          });
        }, FIGURE_LINES);
        const at = `${locale} ${key}`;
        assert.ok(lines.length > 0, `${at}: the review lines render`);
        for (const line of lines) {
          assert.equal(line.wordsMono, false, `${at}: the words of "${line.text}" are set in the language font, not Plex Mono`);
          assert.equal(line.looseDigits, false, `${at}: every figure of "${line.text}" is wrapped in .num`);
          if (/\d/.test(line.text)) assert.ok(line.figures > 0 && !line.figuresMono && line.figuresTabular,
            `${at}: the figures of "${line.text}" (${line.figuresText}) are tabular figures of the language font`);
          else assert.equal(line.figures, 0, `${at}: "${line.text}" has no figure to set`);
        }
      } finally { await figurePage.context.close(); }
    }
  }
  console.log("ui-system: exact import-door and import-subview contracts, preference and radius contracts, shared-preview responsive metrics, live ownership, AA failures, and deliberate contract negatives passed");
} finally { await context?.close(); await browser.close(); preview.cleanup(); }
