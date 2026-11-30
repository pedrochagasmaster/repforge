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
const { NEW, APPROVED } = await import(pathToFileURL(join(ROOT, "docs/design/trainer-site/strings.mjs")).href);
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

test("the #841 strings the site reuses are the ones the owner approved for the site, word for word", () => {
  // Approved 2026-11-29 in docs/design/trainer-site/strings.md ("Approved in the app-side candidates") and drawn on the
  // approved update-unavailable sheet. That table is generated from the app's candidate strings, which later took the
  // client's wording ("Your trainer received nothing."), untrue on the trainer's side; the site keeps the approved words.
  assert.deepEqual({ ...Strings.REUSED_EN }, { "relay.send.unavailable": "Couldn't create the link. Nothing left this device." });
  assert.deepEqual({ ...Strings.REUSED_PT }, { "relay.send.unavailable": "Não foi possível criar o link. Nada saiu deste dispositivo." });
  for (const key of ["relay.update.tag.swapped", "relay.send.unavailable_hint"]) {
    assert.equal(Strings.SHARED_EN[key], app.en[key], key);
    assert.equal(Strings.SHARED_PT[key], app.pt[key], key);
  }
});

test("the #841 rows are frozen at the approved values: regenerating strings.md cannot take the app's later wording", () => {
  const md = readFileSync(join(ROOT, "docs/design/trainer-site/strings.md"), "utf8");
  const section = md.slice(md.indexOf("## Approved in the app-side candidates"), md.indexOf("## Existing app strings"));
  const rows = Object.fromEntries([...section.matchAll(/^\| `([a-z_.]+)` \| (.+?) \| (.+?) \|$/gm)].map((match) => [match[1], [match[2], match[3]]]));
  assert.deepEqual(rows, { ...APPROVED }, "strings.md lists exactly the frozen values");
  assert.ok(Object.isFrozen(APPROVED));
  assert.deepEqual(APPROVED["relay.send.unavailable"], [Strings.REUSED_EN["relay.send.unavailable"], Strings.REUSED_PT["relay.send.unavailable"]]);
  const generator = readFileSync(join(ROOT, "docs/design/trainer-site/strings-table.mjs"), "utf8");
  assert.equal(/trainer-loop-app\/strings\.mjs/.test(generator), false, "the table no longer reads the app's candidates file");
});

test("strings still waiting for the owner are named as such, apart from the approved ones", () => {
  for (const [key, value] of Object.entries(Strings.PENDING_OWNER_STRINGS)) {
    assert.equal(key in NEW || key in Strings.SHARED_EN || key in Strings.REUSED_EN, false, key + " is pending, not approved");
    assert.equal(value.length, 2, key + " has EN and PT");
  }
});

test("every key the screens ask for exists in both languages", () => {
  const source = readFileSync(join(ROOT, "studio/studio-ui.js"), "utf8");
  const keys = new Set([...source.matchAll(/\bt\("([a-z_.]+)"/g)].map((match) => match[1]));
  for (const match of source.matchAll(/"((?:studio|relay|settings|program|dialog|toast|entry|picker|plural|rest|summary)\.[a-z_.]+)"/g)) keys.add(match[1]);
  assert.ok(keys.size > 100);
  for (const key of keys) {
    const known = (table, shared, reused) => table[key] !== undefined || shared[key] !== undefined || reused[key] !== undefined
      || Strings.PENDING_OWNER_STRINGS[key] !== undefined;
    assert.ok(known(Strings.EN, Strings.SHARED_EN, Strings.REUSED_EN), "missing " + key);
    assert.ok(known(Strings.PT, Strings.SHARED_PT, Strings.REUSED_PT), "missing " + key);
  }
  for (const key of ["light", "dark", "system"]) assert.ok(Strings.SHARED_EN["settings.appearance." + key]);
});

test("each count that takes a singular noun finds the approved plural words in its sentence, in both languages", () => {
  const Ui = require(join(ROOT, "studio/studio-ui.js"));
  assert.ok(Object.keys(Ui.COUNTED_NOUNS).length >= 4);
  for (const [key, nouns] of Object.entries(Ui.COUNTED_NOUNS)) {
    for (const [index, table] of [Strings.EN, Strings.PT].entries()) {
      for (const [name, noun] of Object.entries(nouns)) {
        // A noun still waiting for the owner is pending in both forms (the screen keeps the plural until approved).
        const words = (form) => table[`studio.count.${noun}.${form}`] ?? Strings.PENDING_OWNER_STRINGS[`studio.count.${noun}.${form}`]?.[index];
        const plural = words("other").replace("{count}", `{${name}}`);
        assert.ok(table[key].includes(plural), `${key} has "${plural}"`);
        assert.ok(words("one"), `studio.count.${noun}.one`);
      }
    }
  }
  // "1 client, 3 programs": each count varies on its own.
  const one = (table, key, name, noun) => table[key].replace(table[`studio.count.${noun}.other`].replace("{count}", `{${name}}`), table[`studio.count.${noun}.one`]);
  assert.equal(one(Strings.EN, "studio.backup.last", "n", "client"), "Last backup {when} · 1 client, {p} programs");
  assert.equal(one(Strings.PT, "studio.program.meta", "d", "day_per_week"), "1 dia por semana · {w} semanas");
});
