#!/usr/bin/env node
/** The proof's rendered phone uses the same catalog as the workout it depicts. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { launchChromium, waitForAppBoot } from "./browser.mjs";
import { readLandingCopy } from "./lib/landing-copy.mjs";
import { uiCatalogReaders } from "../tools/check-architecture.mjs";

// Include the alternate calibration outcomes even when the authored example
// shows only one. That keeps both catalogs complete for the proof contract.
const keys = ["focus.exmeta.range","focus.cue.up","focus.cue.reps",
  "focus.evidence.target","focus.evidence.why","log.set","log.reps","focus.col.left","focus.field.left",
  "focus.prev_line","focus.next_row","focus.metric.load_kg","focus.metric.reps","focus.shelf.pad_load","focus.shelf.log_set",
  "rest.inline.label","rest.inline.done","landing.outcomes.next_label","landing.outcomes.target","landing.outcomes.did_same",
  "maxset.invite_title","maxset.invite_body","maxset.not_now","maxset.bar_label","maxset.bar_label_short","maxset.invite_reason_learning","maxset.guess_q","maxset.guess_from","maxset.fail_rule","maxset.safety","maxset.press_line","maxset.start","maxset.cue_head","maxset.cue_sub","maxset.tag","maxset.guessed","maxset.did","maxset.result_more","maxset.result_fewer","maxset.result_same","maxset.status_wait_one","maxset.status_wait",
  "dialog.done","log.note","session.sheet.title","ex.actions.open"];
const required = ["session.sheet.title", "ex.actions.open", "focus.cue.up", "focus.cue.reps", "focus.evidence.target", "rest.inline.label", "rest.inline.done", "maxset.invite_title", "maxset.guess_q", "maxset.fail_rule", "maxset.press_line", "maxset.tag", "maxset.guessed", "maxset.did", "maxset.status_wait"];
const catalogs = Object.fromEntries(["en", "pt"].map(lang =>
  [lang, JSON.parse(readFileSync(new URL(`../i18n-${lang}.json`, import.meta.url), "utf8"))]));
const base = process.env.REPFORGE_URL || "http://localhost:8000/";

test("all proof strings and alternate results have EN and PT translations and shared strings still have app readers", () => {
  for (const [lang, catalog] of Object.entries(catalogs)) {
    const missing = keys.filter(key => typeof catalog[key] !== "string" || !catalog[key].trim());
    assert.deepEqual(missing, [], lang);
  }
  const shared = keys.filter(key => !key.startsWith("landing."));
  assert.deepEqual(uiCatalogReaders(shared, { excluding: "landing-ui.js" }), shared);
});

test("the rendered phone uses the catalog contract through the running and completed rest frames", async () => {
  const browser = await launchChromium();
  try {
    for (const locale of ["en-US", "pt-BR"]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale });
      try {
        const page = await context.newPage();
        await page.goto(base);
        await waitForAppBoot(page, { base });
        await page.evaluate(() => window.openFirstRun());
        await page.locator("#firstRunDemo .firstrun-demo__test-result").waitFor({ state: "attached" });
        const { rendered } = await readLandingCopy(page, "#firstRunDemo", [8, 13]);
        assert.deepEqual(rendered.filter(key => !keys.includes(key)), [], `${locale}: unexpected phone keys`);
        assert.deepEqual(required.filter(key => !rendered.includes(key)), [], `${locale}: missing proof copy`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
});
