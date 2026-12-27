#!/usr/bin/env node
/**
 * Canonical syntax gate for the browser application's JavaScript modules.
 *
 * Keep the inventory derived from git so a newly added production module cannot
 * quietly fall outside CI. Test-only modules are intentionally .mjs and have
 * their own gate; the generated, ignored PostHog config is checked after its
 * build step by the config contract.
 */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { MODULE_LAYERS, expectedRootModules, readRepository } from "./check-architecture.mjs";

const files = execFileSync("git", ["ls-files", "-z", "--", "*.js"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean)
  .filter((file) => !file.includes("/"));
// The expected modules are derived from the release inventory: every root script index.html loads, plus the declared
// non-page scripts (tools/check-architecture.mjs, NOT_PAGE_SCRIPTS). A root script outside both fails here and there.
const expected = expectedRootModules(readRepository());
const missing = expected.filter((file) => !files.includes(file));
const unexpected = files.filter((file) => !expected.includes(file));
if (missing.length || unexpected.length) {
  console.error(JSON.stringify({ missing, unexpected, files }, null, 2));
  process.exit(1);
}
// Parsed here as the classic scripts the browser loads. `node --check` cost one Node start per file, and it accepts a
// file with a top-level export or await by re-reading it as a module, which a <script> tag refuses.
for (const file of files) {
  try { new vm.Script(readFileSync(file, "utf8"), { filename: file }); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.error(error.stack);
    process.exit(1);
  }
}
console.log(`production syntax: ${files.length} modules pass`);

// Architecture/security guard: product code emits through the closed telemetry
// facade. This is a repository invariant, not a product-behavior unit test.
const require = createRequire(import.meta.url);
const Telemetry = require("../telemetry.js");
const allowedEvents = new Set(Telemetry.getEventNames("all"));
// Producers are the coordinator and the layer 3 UI modules, taken from the layer map so a screen that leaves app.js
// keeps its events (Plan 088: the Why sheet's recommendation_explained moved to why-sheet.js).
const producerFiles = [...MODULE_LAYERS].filter(([, layer]) => layer >= 3).map(([file]) => file);
const producers = producerFiles.map((file) => readFileSync(file, "utf8")).join("\n");
const captured = [...producers.matchAll(/captureEvent\("([^"]+)"/g)].map((match) => match[1]);
const unknownEvents = [...new Set(captured)].filter((name) => !allowedEvents.has(name));
if (unknownEvents.length) {
  console.error(`Unknown telemetry event producer(s): ${unknownEvents.join(", ")}`);
  process.exit(1);
}
const app = readFileSync("app.js", "utf8");
const telemetry = readFileSync("telemetry.js", "utf8");
const adapter = readFileSync("posthog-init.js", "utf8");
if (/(?:window|globalThis)\.posthog|\.capture\([^\n]*telemetry_schema_version/.test(app) ||
    /(?:window|globalThis)\.posthog/.test(telemetry) ||
    !/window\.RepForgeTelemetry\?\.capture/.test(app) ||
    !/browser\.posthog/.test(adapter)) {
  console.error("Telemetry producer bypasses the reviewed RepForgeTelemetry boundary.");
  process.exit(1);
}
console.log(`telemetry boundary: ${captured.length} reviewed producer call(s) use declared events`);

// The converse guard: every declared event has a producer or an explicit
// reserved reason. A declared event nobody emits reads as "nobody did it" in a
// funnel, so the alpha scorecard would mistake a dead producer for behaviour.
// Reserving an event says the feature behind it does not exist yet; when it
// ships, its change drops the entry and adds the producer.
const RESERVED = new Map([]);
const produced = new Set(captured);
// Events outside the product phases (the late install transfer) are emitted by
// telemetry.js itself, so its own capture() call counts as their producer.
const productEvents = new Set(Telemetry.getEventNames());
for (const name of allowedEvents) {
  if (!productEvents.has(name) && new RegExp(`\\bcapture\\("${name}"`).test(telemetry)) produced.add(name);
}
// The program-entry funnel events are built by telemetry.js's pure
// entryFunnelEvents projection and forwarded by app.js's step observer.
if (/RepForgeTelemetry\?\.entryFunnelEvents\?\.\(/.test(app)) {
  for (const [, name] of telemetry.matchAll(/events\.push\(\["([a-z_]+)"/g)) produced.add(name);
}
const orphaned = [...allowedEvents].filter((name) => !produced.has(name) && !RESERVED.has(name));
const unknownReserved = [...RESERVED.keys()].filter((name) => !allowedEvents.has(name));
const staleReserved = [...RESERVED.keys()].filter((name) => produced.has(name));
if (orphaned.length || unknownReserved.length || staleReserved.length) {
  if (orphaned.length) console.error(`Declared telemetry event(s) without a producer or a reserved reason: ${orphaned.join(", ")}`);
  if (unknownReserved.length) console.error(`RESERVED names undeclared event(s): ${unknownReserved.join(", ")}`);
  if (staleReserved.length) console.error(`Event(s) both produced and reserved; drop them from RESERVED: ${staleReserved.join(", ")}`);
  process.exit(1);
}
console.log(`telemetry producers: ${allowedEvents.size - RESERVED.size} of ${allowedEvents.size} declared events produced, ${RESERVED.size} reserved`);

