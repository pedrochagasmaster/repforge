#!/usr/bin/env node
/* Offline runtime, loading, motion and dialog contracts. Source checks protect
 * integration boundaries; exported behavior protects values and live decisions.
 * No browser, network, or additional dependencies. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRootScripts } from "./lib/load-root.mjs";
import { testMotionCallers } from "./lib/motion-callers.mjs";
import { testEditorRuntime } from "./lib/editor-runtime.mjs";
import { parseIndexHtml, parseServiceWorker } from "../tools/release-inventory.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = file => readFileSync(join(ROOT, file), "utf8");
const runtime = read("vendor/motion/motion.js");
const pin = JSON.parse(read("vendor/motion/motion.pin.json"));
const dnd = read("vendor/dnd-kit/dnd-kit.js");
const dndPin = JSON.parse(read("vendor/dnd-kit/dnd-kit.pin.json"));
const index = read("index.html");
const sw = read("sw.js");
const polish = read("motion-polish.css");
const notice = read("NOTICE.md");
const styles = read("styles.css");
let passed = 0, failed = 0;
function assert(condition, name, detail = "") {
  if (condition) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}`); if (detail) console.log(`    ${detail}`); }
}

// Record what the actual integration layer installs and sends to the runtime.
function loadLayer() {
  const query = { matches: false };
  const styles = [], ready = [], runs = [];
  const banner = { role: "dialog", getAttribute() { return this.role; }, setAttribute(_, value) { this.role = value; } };
  let mediaCalls = 0, stops = 0;
  const sandbox = {
    addEventListener() {},
    document: {
      readyState: "loading",
      getElementById: id => id === "installBanner" ? banner : null,
      createElement: () => ({}),
      head: { append: node => styles.push(node.textContent) },
      addEventListener: (event, fn) => { if (event === "DOMContentLoaded") ready.push(fn); },
    },
    setInterval: () => 1, clearInterval() {},
    matchMedia(value) { assert(value === "(prefers-reduced-motion: reduce)", "the live preference query is reduced motion"); mediaCalls++; return query; },
    Motion: {
      animate(target, keyframes, options) {
        return new Promise(resolve => runs.push({ target, keyframes, options, finish: resolve }));
      },
      motionValue(initial) {
        let value = initial;
        return { get: () => value, set: (next) => { value = next; }, stop: () => { stops++; }, on: () => () => {} };
      },
    },
  };
  loadRootScripts(["motion-layer.js"], { globals: sandbox, timeout: 1000 });
  return { api: sandbox.RepForgeMotion, query, styles, ready, banner, runs, mediaCalls: () => mediaCalls, stops: () => stops };
}
const motion = loadLayer();

console.log("vendored runtimes");
for (const [label, bundle, meta, file] of [
  ["Motion", runtime, pin, "vendor/motion/motion.js"],
  ["@dnd-kit", dnd, dndPin, "vendor/dnd-kit/dnd-kit.js"],
]) {
  assert(/^\d+\.\d+\.\d+$/.test(meta.version) && /^\d+\.\d+\.\d+$/.test(meta.esbuild), `${label} pins exact package and bundler versions`);
  assert(createHash("sha256").update(bundle, "utf8").digest("hex") === meta.sha256, `the committed ${label} bundle hashes to its pin`);
  assert(bundle.startsWith(`/* ${meta.package} ${meta.version} —`), `${label} names its build version`);
  let parses = true;
  try { execFileSync(process.execPath, ["--check", join(ROOT, file)], { stdio: "pipe" }); } catch { parses = false; }
  assert(parses, `${label} is syntactically valid browser JavaScript`);
}
{
  let checked = true;
  try { execFileSync(process.execPath, [join(ROOT, "tools/build-vendor-runtimes.mjs"), "--check"], { stdio: "pipe" }); } catch { checked = false; }
  assert(checked, "the offline build check agrees with both committed bundles");
}
assert(!/https?:\/\/(cdn|unpkg|esm|jsdelivr)/i.test(index), "the document loads no runtime from a CDN");
assert(notice.includes("Motion animation runtime") && notice.includes("Copyright (c) 2018 Framer B.V.") && notice.includes("Drag and drop") && notice.includes("@dnd-kit/dom"), "both runtimes carry MIT attribution");

{
  const { scripts } = parseIndexHtml(index);
  const entries = parseServiceWorker(sw).assets;
  const layerRevision = String(scripts.find(script => script.path === "/motion-layer.js")?.revision ?? "");
  const asset = (path) => entries.find(entry => entry.url === `./${path}`);
  const releaseKeys = entries.map(entry => `${entry.path}${entry.search}`);
  assert(new Set(releaseKeys).size === releaseKeys.length, "each release URL has one cache-policy owner");
  const unownedScripts = scripts.flatMap(({ src, path, search, optionalRuntime }) => {
    const contract = entries.find(entry => entry.path === path && entry.search === search);
    const optionalOwner = optionalRuntime || "";
    if (!contract) return [src];
    if (optionalOwner && (contract.required !== false || contract.owner !== optionalOwner)) return [src];
    if (!optionalOwner && contract.required === false) return [src];
    return [];
  });
  assert(unownedScripts.length === 0, "every document script URL has one matching required/optional precache owner", unownedScripts.join(", "));
  const motionAsset = asset("vendor/motion/motion.js");
  const dndBootstrap = asset("vendor/dnd-kit/dnd-kit.js");
  const dndRuntimeAsset = asset("vendor/dnd-kit/dnd-kit.runtime.js");
  const telemetryConfig = asset("posthog-config.js");
  assert(sw.includes('"./motion-layer.js"') && entries.some(entry => entry.url === "./vendor/motion/motion.js"), "the runtime and layer are atomically precached");
  assert(layerRevision && sw.includes(`"./motion-layer.js?v=${layerRevision}"`), "the layer query revision matches its precached URL", layerRevision);
  assert(motionAsset?.owner === "RepForgeMotion" && motionAsset.required === false && motionAsset.immutable === true,
    "Motion is optional immutable code owned by the Motion integration layer");
  assert(dndBootstrap?.owner === "RepForgeDndRuntime" && dndBootstrap.required === false &&
    dndRuntimeAsset?.owner === "RepForgeDndRuntime" && dndRuntimeAsset.required === false && dndRuntimeAsset.immutable === true,
    "both dnd runtime layers are optional and share their guarded caller owner");
  assert(telemetryConfig?.owner === "RepForgeTelemetry" && telemetryConfig.required === false,
    "deploy-generated PostHog config is an optional owned runtime asset");
  assert(index.includes('src="vendor/motion/motion.js" data-optional-runtime="RepForgeMotion"') &&
    index.includes('src="vendor/dnd-kit/dnd-kit.js" data-optional-runtime="RepForgeDndRuntime"'),
  "document runtime tags record the optional owners used by the release inventory");
  assert(!/const\s+SHELL\s*=|const\s+IMMUTABLE_RUNTIMES\s*=/.test(sw) && /APP_SHELL_PATHS\s*=\s*new Set\(RELEASE_ASSETS/.test(sw),
    "shell routing and immutable behavior derive from the release inventory");
  const runtimeAt = index.indexOf('src="vendor/motion/motion.js"');
  const layerAt = index.indexOf('src="motion-layer.js?v=');
  const editorAt = index.indexOf('src="program-editor.js?v=');
  const appAt = index.indexOf('src="app.js?v=');
  assert(runtimeAt > 0 && runtimeAt < layerAt && layerAt < editorAt && layerAt < appAt, "runtime precedes layer, which precedes its callers");
}
{
  const vocabulary = motion.api.vocabulary;
  assert(vocabulary && typeof vocabulary === "object", "one named motion vocabulary is exposed");
  for (const name of ["gestureSettle", "gestureExit", "layoutShift", "navPush", "pressRelease", "revealIn", "revealOut", "restRoll", "restFlick", "profileFill"]) {
    assert(Object.hasOwn(vocabulary, name), `the vocabulary names ${name}`);
  }
  const values = Object.values(vocabulary);
  // The rest timer redesign (owner 2026-10-23): the bell's flick is 500–700ms; Plan 084 permits exactly 500ms linear for one saved-profile change.
  const tweens = Object.entries(vocabulary).filter(([, v]) => Object.hasOwn(v, "duration"));
  assert(tweens.length === 5 && tweens.every(([name, v]) => Number.isFinite(v.duration) && (name === "restFlick" ? v.duration >= 0.5 && v.duration <= 0.7 : name === "profileFill" ? v.duration === 0.5 && v.ease === "linear" : v.duration <= 0.3)),
    "the tweens stay within 300ms, except the rest flick and exactly 500ms linear profile fill", JSON.stringify(Object.fromEntries(tweens)));
  const springs = values.filter((v) => v.type === "spring");
  assert(springs.length === 5 && springs.every((s) => s.stiffness > 0 && s.damping > 0 && s.mass > 0) && values.every((v) => !Object.hasOwn(v, "visualDuration") && !Object.hasOwn(v, "bounce")), "all springs use physics parameters, not duration or bounce");
  const zeta = (s) => Math.round(s.damping / (2 * Math.sqrt(s.stiffness * s.mass)) * 100) / 100;
  // pressRelease is never handed to Motion: it is sampled into the CSS press release curve (ADR 0023).
  const ratios = Object.entries(vocabulary).filter(([name, v]) => v.type === "spring" && name !== "pressRelease").map(([, s]) => zeta(s));
  assert(ratios.length === 4 && ratios.every((z) => z >= 0.75 && z <= 1.05), "the Motion springs are damped between 0.75 and critical", ratios.join(", "));
  assert(vocabulary.pressRelease.stiffness === 900 && vocabulary.pressRelease.damping === 42 && zeta(vocabulary.pressRelease) === 0.7,
    "the press release is the approved k=900, c=42 spring, ζ≈0.7", JSON.stringify(vocabulary.pressRelease));
  assert(springs.every((s) => Number.isFinite(s.restDelta) && s.restDelta > 0), "each spring has a pixel-scale rest threshold");
}
{
  const preferenceStyles = motion.styles.join("\n");
  assert(preferenceStyles.includes("@media (prefers-reduced-transparency: reduce)") &&
    /--dock-glass: var\(--dock-glass-opaque\)/.test(preferenceStyles) &&
    /backdrop-filter: none !important/.test(preferenceStyles),
  "reduced transparency swaps glass for the opaque dock material");
  assert(preferenceStyles.includes("@media (prefers-contrast: more)") &&
    /--rule: var\(--ink-faint\)/.test(preferenceStyles) &&
    /--dock-edge: var\(--ink-soft\)/.test(preferenceStyles),
  "increased contrast strengthens shared boundaries");
  assert(motion.mediaCalls() === 1, "the layer asks the reduced-motion question once");
  assert(motion.api.reducedMotion() === false, "the initial preference is read");
  motion.query.matches = true;
  assert(motion.api.reducedMotion() === true, "a preference change takes effect live");
  const classes = new Set();
  const el = {
    offsetHeight: 200, dataset: { id: "row" },
    style: { removeProperty(name) { this[name === "will-change" ? "willChange" : name] = ""; } },
    classList: { remove: name => classes.delete(name), toggle: (name, on) => on ? classes.add(name) : classes.delete(name) },
    getBoundingClientRect: () => ({ left: 20, top: 20, width: 50, height: classes.has("is-open") ? 100 : 40 }),
  };
  const other = { left: 5, top: 5, width: 40, height: 30 };
  const beforeReorder = new Map([[el.dataset.id, other]]);
  for (const [name, run] of [
    ["settle", () => motion.api.trackSheetGesture(el, null).settle()],
    ["dismiss", () => motion.api.trackSheetGesture(el, null).dismiss()],
    ["settleFocusDeck", () => motion.api.settleFocusDeck(el, { from: 20 })],
    ["animateExerciseReorder", () => motion.api.animateExerciseReorder([el], beforeReorder)],
    ["animateIndicator", () => motion.api.animateIndicator(el, other)],
    ["animateCoordinates", () => motion.api.animateCoordinates(el, [0], [20], () => { throw new Error("unexpected intermediate paint"); })],
    ["animateDisclosure", () => motion.api.animateDisclosure(el, true, () => classes.add("is-open"))],
    ["animateSlot", () => motion.api.animateSlot(el, () => classes.delete("is-open"))],
  ]) {
    const result = run();
    assert(motion.runs.length === 0, `${name} has a reduced-motion path that starts no animation`);
    motion.runs.splice(0).forEach(run => run.finish());
    await result;
  }
  motion.query.matches = false;
  const stops = motion.stops();
  const handle = motion.api.trackSheetGesture(el, null);
  handle.cancel(); handle.cancel();
  assert(motion.stops() === stops + 1 && !el.style.willChange, "a gesture is disposed once and releases its layer hint");

  classes.add("is-open");
  const closing = motion.api.animateDisclosure(el, false, () => classes.delete("is-open"));
  assert(classes.has("is-collapsing") && !classes.has("is-open") && /\.settings-panel\.is-collapsing\{display:block\}/.test(styles),
    "a closing disclosure changes state at the tap and stays measurable");
  const opening = motion.api.animateDisclosure(el, true, () => classes.add("is-open"));
  motion.runs.shift().finish();
  await closing;
  assert(classes.has("is-open") && el.style.height && el.style.willChange === "height",
    "a superseded disclosure leaves the replacement's height and layer hint in place");
  motion.runs.shift().finish();
  await opening;
  assert(!classes.has("is-collapsing") && !el.style.height && !el.style.overflow && !el.style.willChange,
    "the final disclosure releases its geometry and layer hint");

  const moved = motion.api.animateExerciseReorder([el], beforeReorder);
  const [reorder] = motion.runs;
  assert(moved && motion.runs.length === 1 && reorder.target.get() === -15 && reorder.keyframes === 0 &&
    reorder.options === motion.api.vocabulary.layoutShift, "normal motion animates the same row delta with the layout spring");
  motion.runs.splice(0).forEach(run => run.finish());
}
// R7 C-03: the set-landing beat belongs to the live ledger row (`.ledgerline.is-fresh`, which app.js marks); the old
// `.ledger__row.is-fresh` rules named markup that no longer exists and are gone from motion-polish.css.
assert(`${styles}\n${polish}`.includes(".ledgerline.is-fresh{animation:") && !/\.ledger__row|\.ledger__tick|\.ledger__check|\.focus-ex__setof/.test(`${styles}\n${polish}`),
  "CSS still owns frequent surfaces: the set-landing beat is on .ledgerline.is-fresh and no retired ledger selector remains");
// Motion amendment M2 (owner decision on #295): the session summary keeps its 600 ms count ramp and nothing else
// moves. No staged class, no row stagger, no crest animation, no overshoot and no odometer digits remain anywhere
// a stylesheet or the app could start one.
assert(!/is-played|sum-settle|sum-crest|taurifer-sum-strike|sum-ring/.test(styles + polish),
  "the session summary has no staged-entry, stagger or crest animation in CSS");
assert(!/sumsheet[^{]*\{[^}]*animation/.test(styles + polish) && !/\.statrow[^{]*\{[^}]*(animation|transition)/.test(styles + polish),
  "the summary's blocks and stat row have no CSS animation or transition");
await testMotionCallers(assert);
await testEditorRuntime(assert);
{
  const en = JSON.parse(read("i18n-en.json")), pt = JSON.parse(read("i18n-pt.json"));
  const keys = ["program.editor.drag.instructions", "program.editor.drag.picked_up", "program.editor.drag.over", "program.editor.drag.dropped", "program.editor.drag.cancelled"];
  assert(keys.every((key) => en[key] && pt[key] && en[key] !== pt[key]), "drag announcements are translated");
  assert(/\.program-editor__exercise\[data-dnd-dragging\]/.test(styles) && /\.program-editor__exercise\[data-dnd-placeholder\]/.test(styles),
    "library feedback styles the carried row and its gap");
}
{
  const dialog = (id) => new RegExp(`<dialog id="${id}"[^>]*>`).test(index);
  const divDialog = (id) => new RegExp(`<div id="${id}"[^>]*role="dialog"`).test(index);
  for (const id of ["importChoice", "storageRecovery", "programEditorLeave"]) assert(dialog(id), `#${id} is a native dialog`);
  assert(!/<dialog[^>]*\bclass="[^"]*\bhidden\b/.test(index), "no hidden class fights the native dialog display rule");
  for (const id of ["importChoice"]) assert(!new RegExp(`<dialog id="${id}"[^>]*(aria-modal=|role="dialog")`).test(index), `#${id} does not restate native semantics`);
  assert(/\.importchoice::backdrop\{background:var\(--scrim\)\}/.test(styles) && /\.storage-recovery::backdrop\{background:var\(--scrim\)\}/.test(styles) && /\.program-editor-leave::backdrop\{background:var\(--scrim\)\}/.test(styles), "live native dialogs share the scrim token");
  for (const id of ["whySheet", "exNoteSheet", "dayPickSheet", "programTextSheet", "shareSetupSheet", "exPickSheet", "exCustomSheet", "restSheet", "iosInstallSheet", "sessionSummary", "firstRun", "glossary"]) assert(divDialog(id), `#${id} retains its deliberately custom dialog behavior`);
  motion.ready.forEach(fn => fn());
  assert(divDialog("installBanner") && motion.banner.role === "region", "install banner becomes a region at runtime");
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
