// The site's cache revision moves with its bytes: a release is one consistent set, so a change to any file the
// service worker precaches must come with a new REVISION (studio/README.md "Service worker"). The fingerprint of
// the inventory is recorded here for the current revision; change a file, and this test names the two lines to move.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { studioFiles } from "../../scripts/build-studio-dist.mjs";
import { ROOT } from "./fixtures.mjs";

const Assets = createRequire(import.meta.url)(join(ROOT, "studio/studio-assets.js"));
const RECORDED = { revision: 12, sha256: "2bffe679882f236b79e30d067c185b02e149f9e6cfa369aa38e08f6ad8196890" };

function fingerprint() {
  const hash = createHash("sha256");
  for (const [from, to] of studioFiles(Assets).sort(([, a], [, b]) => a.localeCompare(b))) {
    // The inventory file carries the revision itself; everything else it lists is fingerprinted.
    if (from === "studio/studio-assets.js") continue;
    hash.update(to).update("\0").update(readFileSync(join(ROOT, from))).update("\0");
  }
  return hash.digest("hex");
}

test("REVISION moves whenever a precached file's bytes change", () => {
  const now = fingerprint();
  assert.equal(Assets.REVISION, RECORDED.revision,
    `REVISION is ${Assets.REVISION}; record it here with the fingerprint ${now}`);
  assert.equal(now, RECORDED.sha256,
    `the site's files changed: move REVISION in studio/studio-assets.js to ${RECORDED.revision + 1} and record { revision: ${RECORDED.revision + 1}, sha256: "${now}" } in studio/test/sw.test.mjs`);
});
