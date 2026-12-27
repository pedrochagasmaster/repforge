#!/usr/bin/env node
/**
 * The static half of contracts whose suites also need a browser or test packages, so a missed inventory row or a raw
 * CSS value shows before the push instead of in a CI browser shard. tools/check-architecture.mjs runs it.
 *
 *   node tools/check-inventories.mjs
 *
 * - every catalog state in docs/ui-screens/manifest.json has its row in tools/ui-role-inventory.json (test/ui-system-checker.mjs)
 * - styles.css and motion-polish.css use tokens, not raw colours, radii, sizes or weights (test/ui-system-checker.mjs)
 * - the trainer site's REVISION and recorded fingerprint match the files it ships (studio/test/sw.test.mjs)
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./asset-revisions.mjs";
import { moveStudio, studioFingerprint } from "./bump-revisions.mjs";
import { loadManifest } from "./ui-screens/manifest.mjs";
import { cssCompatibilityAliasDebt, cssLiteralDebt, loadRoleInventory, validateRoleInventory } from "./ui-system-core.mjs";

const read = (file) => readFileSync(join(ROOT, file), "utf8");

/** Raw values and retired aliases in a stylesheet, one line each. */
export function cssErrors(file, css, exceptions = []) {
  return [
    ...cssLiteralDebt(css, exceptions).map((item) => `${file}:${item.line} ${item.selector} uses a raw value (${item.property ?? item.kind}: ${item.value}); use a token from the :root block`),
    ...cssCompatibilityAliasDebt(css).map((item) => `${file}: retired token alias ${JSON.stringify(item)}; use the current token`),
  ];
}

export function inventoryErrors() {
  const inventory = loadRoleInventory();
  const studio = moveStudio({ assets: read("studio/studio-assets.js"), record: read("studio/test/sw.test.mjs"), mainRevision: 0, sha256: studioFingerprint() });
  return [
    ...validateRoleInventory(inventory, loadManifest()).map((error) => `tools/ui-role-inventory.json: ${error}`),
    ...["styles.css", "motion-polish.css"].flatMap((file) => cssErrors(file, read(file), inventory.exceptions)),
    ...(studio ? ["studio/studio-assets.js: a file the trainer site ships changed but its REVISION did not; run node tools/bump-revisions.mjs"] : []),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const errors = inventoryErrors();
  for (const error of errors) console.error(error);
  if (errors.length) process.exit(1);
  console.log("inventories: catalog states, stylesheet tokens and the trainer site revision agree");
}
