// The trainer site's words: every site string is the approved one (docs/design/trainer-site/strings.mjs, owner
// 2026-11-29), every shared string is the app's own (i18n-en.json, i18n-pt.json), and every key the screens ask
// for exists in both languages.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { ROOT } from "./fixtures.mjs";

const require = createRequire(import.meta.url);
const Strings = require(join(ROOT, "studio/studio-strings.js"));
const { NEW } = await import(pathToFileURL(join(ROOT, "docs/design/trainer-site/strings.mjs")).href);
const app = { en: JSON.parse(readFileSync(join(ROOT, "i18n-en.json"), "utf8")), pt: JSON.parse(readFileSync(join(ROOT, "i18n-pt.json"), "utf8")) };

test("the site's strings are the approved ones, word for word, and nothing else", () => {
  assert.deepEqual(Object.keys(Strings.EN).sort(), Object.keys(NEW).sort());
  for (const [key, [en, pt]] of Object.entries(NEW)) {
    assert.equal(Strings.EN[key], en, key);
    assert.equal(Strings.PT[key], pt, key);
  }
});

test("the strings shared with the app are the app's own, in both languages", () => {
  assert.deepEqual(Object.keys(Strings.SHARED_EN).sort(), Object.keys(Strings.SHARED_PT).sort());
  for (const key of Object.keys(Strings.SHARED_EN)) {
    assert.equal(Strings.SHARED_EN[key], app.en[key], key);
    assert.equal(Strings.SHARED_PT[key], app.pt[key], key);
  }
});

test("every key the screens ask for exists in both languages", () => {
  const source = readFileSync(join(ROOT, "studio/studio-ui.js"), "utf8");
  const keys = new Set([...source.matchAll(/\bt\("([a-z_.]+)"/g)].map((match) => match[1]));
  for (const match of source.matchAll(/"((?:studio|relay|settings|program|dialog|toast|entry|picker|plural|rest|summary)\.[a-z_.]+)"/g)) keys.add(match[1]);
  assert.ok(keys.size > 100);
  for (const key of keys) {
    assert.ok(Strings.EN[key] !== undefined || Strings.SHARED_EN[key] !== undefined, "missing " + key);
    assert.ok(Strings.PT[key] !== undefined || Strings.SHARED_PT[key] !== undefined, "missing " + key);
  }
  for (const key of ["light", "dark", "system"]) assert.ok(Strings.SHARED_EN["settings.appearance." + key]);
});
