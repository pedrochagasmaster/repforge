#!/usr/bin/env node
/**
 * Plan 078 PR 1: the two effort stages on the real Focus screen.
 *
 * - Stage A sets its word with one tap on a chip; the numeric stage offers 0 · 1 · 2 · 3 · 4 · 5+.
 * - The effort field's arrow opens the menu: the two stages, the app's checked, and "Not sure" for this set (OD-2).
 * - A switch applies app-wide from the next set on (OD-5): sets already logged keep what was entered and how, the
 *   live draft takes the new mode in the same commit, and the retired `effortScale` is removed.
 * - The stage tip (OD-6) shows in a rest only, after 6 qualifying workouts, never once the next set is being entered;
 *   a dismissal keeps it quiet for 4 weeks and a second ends it.
 *
 * Run: node test/effort-stages.mjs   (REPFORGE_URL points at a static server)
 */
import { launchChromium } from "./browser.mjs";
import { seedProgram, seedProgramMeta } from "./fixtures/seed-program.mjs";
import { finishEarly } from "./fixtures/focus-workout.mjs";
import { STATE_KEY as KEY, STATE_WRITE_LOCK } from "./lib/storage-names.mjs";
import { holdLock } from "./lib/locks.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const SHELF = "#workout .exercise.is-current .focus-shelf";

const results = { passed: 0, failed: 0 };
function assert(cond, name, detail) {
  if (cond) { results.passed++; console.log(`  ✓ ${name}`); }
  else {
    results.failed++; console.log(`  ✗ ${name}`);
    if (detail !== undefined) console.log(`    ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }
}
const phase = (n) => console.log(`\n${n}`);

/** Six earlier workouts whose working sets the lifter gave a word: enough for the words-to-numbers tip. */
const qualifyingLog = (source = "effort") => Array.from({ length: 6 }, (_, i) => [1, 2, 3].map((set) => {
  const date = `2026-10-${String(10 + i).padStart(2, "0")}`;
  return { session: `earlier-${i}`, date, day: "Day 1", name: "Earlier lift", exerciseId: "earlier", set, load: 50, reps: 8, rir: 1,
    notes: "", created: `${date}T10:00:00.000Z`, primary: "Chest", secondary: "", effortSource: source };
})).flat();

async function boot(page, { settings = {}, log = [], uiPrefs = null, targetRir = null } = {}) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 20000 });
  await page.evaluate(async ({ k, settings, program, meta, log, uiPrefs }) => {
    RestDialUi.stopRest();
    for (const key of Object.keys(localStorage)) if (key.startsWith("repforge_draft")) localStorage.removeItem(key);
    const s = JSON.parse(localStorage.getItem(k) || "{}");
    // The test-set prompt (Plan 077 PR 3) takes the rest-tip slot first; these lifters' lifts would qualify, so it is
    // off here unless a phase turns it on to prove that order.
    s.settings = { ...(s.settings || {}), lang: "en", rirMode: "numeric", effortScale: "feel", maxSetPrompts: false, ...settings };
    s.program = program; s.programMeta = meta; s.log = log;
    localStorage.setItem(k, JSON.stringify(s));
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open("repforge", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    await new Promise((res, rej) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(s, k); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
    window.__repforgeUi?.setPref?.("stageTip", uiPrefs?.stageTip ?? {});
  }, { k: KEY, settings, program: seedProgram(), meta: (() => {
    const meta = seedProgramMeta();
    if (targetRir != null) for (const cycle of meta.programDefinition.days[0].slots[0].prescriptionsByCycle)
      for (const set of cycle.sets) set.rir = targetRir;
    return meta;
  })(), log, uiPrefs });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 20000 });
  await page.evaluate(() => window.closeFirstRun?.());
  const day = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).program[0].day, KEY);
  await page.evaluate((day) => window.__repforgeEnterWorkout({ day }), day);
  await page.waitForSelector(`${SHELF} .saveset`, { timeout: 20000 });
  // Load and reps for the first set only: the next set stays untouched, the way a lifter meets it in the rest.
  await page.evaluate(async () => {
    const api = window.__repforgeWorkoutDraft, d = api.current();
    const exId = d.exerciseOrder[0], setId = d.exercises[exId].setOrder[0], set = d.exercises[exId].sets[setId];
    if (Array.isArray(set.programmed.metrics) && set.programmed.metrics.length) {
      for (const m of set.programmed.metrics) await api.dispatch("editMetricValue", { exerciseInstanceId: exId, setId, metricId: m.id, value: /rep/i.test(m.semantic) ? "8" : "60" });
    } else {
      await api.dispatch("editSetField", { exerciseInstanceId: exId, setId, field: "load", value: "60" });
      await api.dispatch("editSetField", { exerciseInstanceId: exId, setId, field: "reps", value: "8" });
    }
    await api.flush();
    window.__repforgeFocus?.to?.(0);
  });
  await page.waitForFunction(() => !!document.querySelector("#workout .exercise.is-current .saveset"));
}

const shelfState = (page) => page.evaluate((shelf) => ({
  label: document.querySelector(`${shelf} [data-field="rir"] .shelf__lab`)?.textContent?.trim(),
  value: document.querySelector(`${shelf} [data-field="rir"] .shelf__val`)?.textContent?.trim(),
  chips: [...document.querySelectorAll(`${shelf} .shelf__chip`)].map((b) => b.textContent.trim()),
  offered: [...document.querySelectorAll(`${shelf} .shelf__chip.is-offered`)].map(b => b.textContent.trim()),
  pressed: [...document.querySelectorAll(`${shelf} .shelf__chip[aria-pressed="true"]`)].map((b) => b.textContent.trim()),
  head: [...document.querySelectorAll("#workout .exercise.is-current .ledgerline__head .fx-col")].map((s) => s.textContent.trim()).at(-1),
  open: document.querySelector(`${shelf} .saveset`)?.dataset.save,
}), SHELF);
const firstSets = (page) => page.evaluate(() => {
  const d = window.__repforgeWorkoutDraft.current(), ex = d.exercises[d.exerciseOrder[0]];
  return { mode: d.program.rirMode, sets: ex.setOrder.map((id) => {
    const set = ex.sets[id];
    return { effort: set.edited.effort ?? null, rir: set.edited.rir ?? null, source: set.completion === "pending" ? null : set.completion.effortSource };
  }) };
});
const settings = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).settings, KEY);
async function chooseInMenu(page, value) {
  await page.locator(`${SHELF} [data-effmenu]`).click();
  await page.waitForSelector("#nativeContextMenu[open]");
  const menu = await page.evaluate(() => ({
    title: document.querySelector("#nativeContextMenu .native-context__title")?.textContent?.trim(),
    items: [...document.querySelectorAll("#nativeContextMenu [data-menu-value]")].map((b) => ({
      value: b.dataset.menuValue, checked: b.getAttribute("aria-checked"), group: b.classList.contains("is-group") })),
  }));
  await page.locator(`#nativeContextMenu [data-menu-value="${value}"]`).click();
  await page.waitForSelector("#nativeContextMenu", { state: "detached" });
  await page.evaluate(async () => { await window.__repforgeWorkoutDraft.flush(); await window.__repforgeStorage?.flush?.(); });
  await page.waitForFunction(() => !document.querySelector("#nativeContextMenu"));
  return menu;
}
const logOpenSet = async (page) => {
  await page.locator(`${SHELF} .saveset`).click();
  await page.evaluate(async () => { await window.__repforgeWorkoutDraft.flush(); });
  await page.evaluate(async () => { await window.__repforgeWorkoutDraft.flush(); await window.__repforgeStorage?.flush?.(); });
};
const tip = (page) => page.evaluate(() => {
  const el = document.querySelector(".resttip");
  return el ? { id: el.dataset.tip, to: el.dataset.to, text: el.textContent.trim() } : null;
});
const tipPrefs = (page) => page.evaluate(() => window.__repforgeUi?.loadUiPrefs?.()?.stageTip ?? null);

const browser = await launchChromium();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));

try {
  phase("Stage A: one tap on the word");
  await boot(page, { settings: { rirMode: "effort" } });
  await page.locator(`${SHELF} [data-shelf-field="rir"]`).click();
  let st = await shelfState(page);
  assert(st.label === "Effort" && st.chips.join() === "Easy,Hard,Max" && st.pressed.length === 0 && st.head === "Effort",
    "stage A offers Easy, Hard and Max as chips, none pressed before the lifter chooses", st);
  const wordsLayout = await page.locator(`${SHELF} [data-field="rir"]`).evaluate(field => {
    const label = getComputedStyle(field.querySelector(".shelf__lab"));
    const other = getComputedStyle(field.closest(".focus-shelf").querySelector(".shelf__field[data-metric] .shelf__lab"));
    const menu = getComputedStyle(field.querySelector(".shelf__menu"));
    return { lineHeight: label.lineHeight, otherLineHeight: other.lineHeight,
      reserved: parseFloat(label.paddingRight), arrowTop: parseFloat(menu.paddingTop) };
  });
  assert(wordsLayout.lineHeight === wordsLayout.otherLineHeight && wordsLayout.reserved === 14 && wordsLayout.arrowTop === 7,
    "words keep the existing caption leading, arrow reservation and arrow position", wordsLayout);
  if (process.env.EFFORT_STAGES_ONLY !== "words-layout") {
  await page.locator(`${SHELF} .shelf__chip[data-e="max"]`).click();
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  st = await shelfState(page);
  let draft = await firstSets(page);
  assert(st.value === "Max" && st.pressed.join() === "Max" && draft.sets[0].effort === "max",
    "a chip sets the word in the field, the chips and the draft", { st, draft });

  phase("The arrow menu switches to reps left from the next set");
  let menu = await chooseInMenu(page, "c");
  assert(menu.title === "How you log effort" && menu.items.map((i) => i.value).join() === "a,c,unsure" &&
    menu.items[0].checked === "true" && menu.items[2].group && menu.items[2].checked === null,
    "the menu lists the two stages, the current one checked, and Not sure under them", menu);
  draft = await firstSets(page);
  let s = await settings(page);
  assert(s.rirMode === "numeric" && !("effortScale" in s) && draft.mode === "numeric",
    "reps left uses numeric mode, retires effortScale, and the live draft agrees", { s, mode: draft.mode });
  st = await shelfState(page);
  assert(st.value === "Max" && st.chips.join() === "Easy,Hard,Max",
    "the set the lifter already entered keeps its word", st);
  await logOpenSet(page);
  draft = await firstSets(page);
  st = await shelfState(page);
  assert(draft.sets[0].effort === "max" && draft.sets[0].source === "effort",
    "set 1 logs the word it was entered with", draft.sets[0]);
  await page.locator(`${SHELF} [data-shelf-field="rir"]`).click();
  st = await shelfState(page);
  assert(st.label === "Reps left" && st.chips.join() === "0,1,2,3,4,5+" && st.head === "Left",
    "the next set asks for reps left: 0 · 1 · 2 · 3 · 4 · 5+, and the column is named Left", st);
  const numericField = page.locator(`${SHELF} [data-effspin]`);
  for (const [key, value] of [["Home", "0"], ["End", "5"], ["ArrowLeft", "4"], ["ArrowRight", "5"]]) {
    await numericField.press(key);
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    assert((await firstSets(page)).sets[1].rir === value, `${key} selects reps left ${value}`);
  }
  for (const [width, font] of [[320, "16px"], [320, "32px"], [390, "32px"]]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(font => { document.documentElement.style.fontSize = font; }, font);
    await page.waitForFunction((scaled) => document.querySelector("#workout .exercise.is-current")?.classList.contains("is-text-scaled") === scaled,
      font === "32px", { timeout: 5000 });
    const boxes = await page.locator(`${SHELF} .shelf__chip`).evaluateAll(chips => chips.map(chip => {
      const r = chip.getBoundingClientRect();
      return { top: r.top, left: r.left, right: r.right, width: r.width, height: r.height, clipped: chip.scrollWidth > chip.clientWidth };
    }));
    assert(boxes.length === 6 && boxes.every(r => r.left >= 0 && r.right <= width && r.width >= 44 && r.height >= 44 && !r.clipped),
      `six numeric choices fit at ${width}px and ${font} text`, boxes);
    if (font === "32px") assert(boxes.slice(0, 3).every(r => Math.abs(r.top - boxes[0].top) < 1) &&
      boxes.slice(3).every(r => Math.abs(r.top - boxes[3].top) < 1) && boxes[3].top > boxes[0].top,
      `enlarged numeric choices form two equal rows at ${width}px`, boxes);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await page.locator(`${SHELF} .shelf__chip[data-e="5"]`).click();
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  await logOpenSet(page);
  draft = await firstSets(page);
  assert(draft.sets[1].rir === "5" && draft.sets[1].source === "reps_left_5plus",
    "5+ logs as reps_left_5plus", draft.sets[1]);
  const rows = await page.evaluate(() => [...document.querySelectorAll("#workout .exercise.is-current .ledgerline[data-editn]")]
    .map((row) => [...row.querySelectorAll(".ledgerline__vals > .fx-col")].at(-1)?.textContent?.trim()));
  assert(rows.join() === "Max,5+", "each logged row reads back in its own vocabulary", rows);

  phase("Not sure for this set, then reps left");
  await boot(page, { settings: { rirMode: "effort", effortScale: "reps" } });
  await chooseInMenu(page, "unsure");
  st = await shelfState(page);
  draft = await firstSets(page);
  assert(st.value === "Not sure" && draft.sets[0].effort === "unsure" && draft.mode === "numeric",
    "Not sure is this set's value and leaves the stage as it was", { st, draft });
  await logOpenSet(page);
  draft = await firstSets(page);
  assert(draft.sets[0].source === "unsure", "a Not sure set logs as unsure", draft.sets[0]);
  menu = await chooseInMenu(page, "c");
  draft = await firstSets(page);
  s = await settings(page);
  st = await shelfState(page);
  assert(s.rirMode === "numeric" && !("effortScale" in s) && draft.mode === "numeric" && st.label === "Reps left" && st.head === "Left",
    "the numeric stage labels the field Reps left and the column Left", { s, mode: draft.mode, st });
  await page.locator(`${SHELF} [data-shelf-field="rir"]`).click();
  await page.locator(`${SHELF} .shelf__chip[data-e="2"]`).click();
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  await logOpenSet(page);
  await finishEarly(page);
  const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).log.filter((row) => row.session)
    .slice(0, 2).map((row) => ({ rir: row.rir, source: row.effortSource })), KEY);
  assert(saved[0]?.rir === null && saved[0]?.source === "unsure" && Number.isFinite(saved[1]?.rir) && saved[1]?.source === "reps_left",
    "History keeps Not sure as unknown effort and the next set as reps left", saved);

  phase("Settings keeps the stage on this device");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 20000 });
  s = await settings(page);
  const shared = await page.evaluate(() => window.__repforgeUi?.sharedSettings?.() ?? null);
  assert(!("effortScale" in s) && shared && !("effortScale" in shared) && shared.rirMode === s.rirMode,
    "effortScale remains absent after reload and shared settings keep the numeric mode", { s, shared });

  phase("The stage tip, between sets only");
  await boot(page, { settings: { rirMode: "effort" }, log: qualifyingLog("prefilled") });
  await logOpenSet(page);
  assert(await tip(page) === null, "no tip when the earlier words were only accepted, not chosen");
  await boot(page, { settings: { rirMode: "effort" }, log: qualifyingLog() });
  assert(await tip(page) === null, "no tip before a set is logged: there is no rest");
  await logOpenSet(page);
  let shown = await tip(page);
  assert(shown?.id === "stage-tip" && shown.to === "c" && /reps left/i.test(shown.text),
    "after 6 qualifying workouts the tip suggests reps left during the rest", shown);
  const first = await page.evaluate(() => { state.settings.maxSetPrompts = true; RestDialUi.syncRestTab(); return document.querySelector(".resttip")?.dataset.tip || null; });
  assert(first === "max-set", "where a test set is also on offer, its prompt takes the slot first", first);
  await page.evaluate(() => { state.settings.maxSetPrompts = false; RestDialUi.syncRestTab(); });
  const cta = await page.evaluate((shelf) => {
    const button = document.querySelector(`${shelf} .saveset`), r = button.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const t = document.querySelector(".resttip").getBoundingClientRect(), fields = document.querySelector(`${shelf} .shelf__fields`).getBoundingClientRect();
    return { live: !button.disabled && button.contains(at), clear: t.bottom <= fields.top };
  }, SHELF);
  assert(cta.live && cta.clear, "the tip leaves the shelf clear and Log set live under it", cta);
  await page.locator(`${SHELF} [data-shelf-field="rir"]`).click();
  await page.waitForSelector(".resttip", { state: "detached" });
  assert(await tip(page) === null, "entering the next set puts the tip away");

  await boot(page, { settings: { rirMode: "effort" }, log: qualifyingLog() });
  await logOpenSet(page);
  await page.locator(".resttip .resttip__no").click();
  let pref = await tipPrefs(page);
  const days = pref?.c?.until ? (Date.parse(pref.c.until) - Date.now()) / 864e5 : 0;
  assert(await tip(page) === null && pref?.c?.n === 1 && days > 27.9 && days <= 28,
    "Not now hides it and keeps it quiet for 4 weeks", pref);
  await boot(page, { settings: { rirMode: "effort" }, log: qualifyingLog(), uiPrefs: { stageTip: pref } });
  await logOpenSet(page);
  assert(await tip(page) === null, "inside the 4 weeks it stays quiet");
  await boot(page, { settings: { rirMode: "effort" }, log: qualifyingLog(), uiPrefs: { stageTip: { c: { n: 1, until: "2020-01-01T00:00:00.000Z" } } } });
  await logOpenSet(page);
  shown = await tip(page);
  assert(shown?.to === "c", "after the 4 weeks it comes back", shown);
  await page.locator(".resttip .resttip__x").click();
  pref = await tipPrefs(page);
  await boot(page, { settings: { rirMode: "effort" }, log: qualifyingLog(), uiPrefs: { stageTip: pref } });
  await logOpenSet(page);
  assert(pref?.c?.n === 2 && await tip(page) === null, "a second dismissal ends it", pref);

  await boot(page, { settings: { rirMode: "effort" }, log: qualifyingLog() });
  await logOpenSet(page);
  await page.evaluate(async () => {
    await window.__repforgeStorage.flush();
    const local = Storage.prototype.setItem, put = IDBObjectStore.prototype.put;
    window.restoreStageStorage = () => { Storage.prototype.setItem = local; IDBObjectStore.prototype.put = put; };
    Storage.prototype.setItem = function (key, ...args) {
      if (key === "repforge_v1") throw new DOMException("stage write blocked", "QuotaExceededError");
      return local.call(this, key, ...args);
    };
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "repforge_v1") throw new DOMException("stage write blocked", "QuotaExceededError");
      return put.apply(this, arguments);
    };
  });
  await page.locator(".resttip .resttip__yes").click();
  await page.evaluate(async () => { await window.__repforgeStorage.flush(); RestDialUi.syncRestTab(); });
  pref = await tipPrefs(page);
  shown = await tip(page);
  s = await settings(page);
  assert(pref?.c?.n !== 2 && shown?.to === "c" && s.rirMode === "effort",
    "a failed stage save leaves the tip unaccepted and available to retry", { pref, shown, scale: s.effortScale });
  await page.evaluate(() => window.restoreStageStorage());
  if (shown) {
    await page.locator(".resttip .resttip__yes").click();
    await page.waitForFunction(() => window.__repforgeUi.loadUiPrefs()?.stageTip?.c?.n === 2);
  }
  await page.evaluate(() => window.__repforgeStorage.flush());
  s = await settings(page);
  st = await shelfState(page);
  assert(s.rirMode === "numeric" && await tip(page) === null && st.label === "Reps left",
    "Try it switches to reps left from the next set", { s, st });
  await boot(page, { settings: { rirMode: "effort", effortScale: "reps" }, log: qualifyingLog("reps_left") });
  await logOpenSet(page);
  shown = await tip(page);
  assert(shown === null, "the numeric stage never offers another rung", shown);
  await boot(page, { settings: { rirMode: "numeric" }, log: qualifyingLog("rir") });
  await logOpenSet(page);
  assert(await tip(page) === null, "it never suggests a stage down");
  phase("A programmed count above five is offered as 5+");
  await boot(page, { settings: { rirMode: "numeric" }, targetRir: 6 });
  await page.locator(`${SHELF} [data-shelf-field="rir"]`).click();
  st = await shelfState(page);
  assert(st.value === "5+" && st.pressed.length === 0, "the programmed count offers 5+ without claiming a choice", st);
  await logOpenSet(page);
  draft = await firstSets(page);
  assert(draft.sets[0].rir === "5" && draft.sets[0].source === "prefilled",
    "accepting the offered 5+ stores 5 and remains a prefill", draft);

  phase("Programmed decimal targets are offered as chips");
  await boot(page, { targetRir: 2.5 });
  await page.locator(`${SHELF} [data-shelf-field="rir"]`).click();
  st = await shelfState(page);
  assert(st.value === "3" && st.offered.join() === "3" && st.pressed.length === 0,
    "an untouched decimal target offers its nearest chip", st);
  await logOpenSet(page);
  draft = await firstSets(page);
  assert(draft.sets[0].rir === "3" && draft.sets[0].source === "prefilled",
    "accepting a decimal target saves the offered chip as prefilled", draft);

  const resume = async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__repforgeBooted === true);
    await page.evaluate(async () => { await window.__repforgeEnterWorkout({}); window.__repforgeFocus.to(0); });
    await page.locator(`${SHELF} [data-shelf-field="rir"]`).click();
  };
  const editRir = async value => {
    await page.evaluate(async value => {
      const api = window.__repforgeWorkoutDraft, d = api.current(), id = d.exerciseOrder[0], ex = d.exercises[id];
      await api.dispatch("editSetField", { exerciseInstanceId: id, setId: ex.setOrder[0], field: "rir", value });
      await api.flush();
    }, value);
  };
  for (const value of ["", "abc"]) {
    await boot(page);
    await page.evaluate(value => {
      for (const key of Object.keys(localStorage)) if (key.startsWith("repforge_draft_v1")) localStorage.removeItem(key);
      localStorage.setItem("repforge_draft_v1", JSON.stringify({
        "seed-ex-1_1_load": "60", "seed-ex-1_1_reps": "8", "seed-ex-1_1_rir": value, __day: "Day 1"
      }));
    }, value);
    await resume();
    st = await shelfState(page);
    assert(st.value !== "0" && !st.offered.length && !st.pressed.length,
      `legacy ${JSON.stringify(value)} is visibly missing or invalid, with no zero offer`, st);
    await logOpenSet(page);
    await resume();
    draft = await firstSets(page);
    assert(draft.sets[0].source === null && draft.sets[0].rir === value,
      `legacy ${JSON.stringify(value)} cannot complete as zero and survives reload`, draft.sets[0]);
  }
  await boot(page);
  await editRir("");
  await resume();
  st = await shelfState(page);
  assert(st.value === "—" && !st.pressed.length && !st.offered.length,
    "a resumed cleared V2 field has no selected or offered zero", st);
  await logOpenSet(page);
  await resume();
  draft = await firstSets(page);
  assert(draft.sets[0].rir === "" && draft.sets[0].source === null,
    "cleared V2 effort remains pending after Log set and reload", draft.sets[0]);
  await page.locator(`${SHELF} [data-effchip][data-e="0"]`).click();
  await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
  await logOpenSet(page);
  draft = await firstSets(page);
  assert(draft.sets[0].rir === "0" && draft.sets[0].source === "reps_left",
    "an explicit zero tap replaces the cleared field and completes as a real zero", draft.sets[0]);

  for (const [value, chip] of [["2.5", "3"], ["8", "5"]]) {
    await boot(page);
    await editRir(value);
    await resume();
    st = await shelfState(page);
    assert(st.value === value && !st.pressed.length && !st.offered.length,
      `held ${value} is shown exactly with no canonical chip selected`, st);
    await logOpenSet(page);
    await resume();
    const ledger = await page.locator('#workout .exercise.is-current [data-editn="1"] [data-lv="rir"]').textContent();
    draft = await firstSets(page);
    assert(ledger.trim() === value && draft.sets[0].rir === value,
      `completed historical ${value} keeps its exact ledger value after reload`, { ledger, draft });

    await boot(page);
    await editRir(value);
    await resume();
    await page.locator(`${SHELF} [data-effchip][data-e="${chip}"]`).click();
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    await logOpenSet(page);
    await resume();
    draft = await firstSets(page);
    assert(draft.sets[0].rir === chip && draft.sets[0].source === (chip === "5" ? "reps_left_5plus" : "reps_left"),
      `an explicit ${chip} chip replaces held ${value} with matching provenance`, draft.sets[0]);
  }

  phase("Completed legacy counts without touch markers");
  for (const value of ["8", "2.5"]) {
    await boot(page);
    await page.evaluate(value => {
      for (const key of Object.keys(localStorage)) if (key.startsWith("repforge_draft_v1")) localStorage.removeItem(key);
      localStorage.setItem("repforge_draft_v1", JSON.stringify({
        "seed-ex-1_1_load": "60", "seed-ex-1_1_reps": "8", "seed-ex-1_1_rir": value,
        __day: "Day 1", __done: ["seed-ex-1_1"], __lastCommitAt: Date.now()
      }));
    }, value);
    for (const pass of ["migration", "reload"]) {
      await resume();
      const actual = await page.evaluate(() => {
        const d = window.__repforgeWorkoutDraft.current(), ex = d.exercises[d.exerciseOrder[0]], set = ex.sets[ex.setOrder[0]];
        return { rir: set.edited.rir, touched: !!set.touched.effort, completed: typeof set.completion === "object",
          ledger: document.querySelector('#workout .exercise.is-current [data-editn="1"] [data-lv="rir"]').textContent.trim() };
      });
      assert(actual.rir === value && !actual.touched && actual.completed && actual.ledger === value,
        `completed untouched legacy ${value} is exact after ${pass}`, actual);
    }
    await finishEarly(page);
    const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)).log.find(row => row.exerciseId === "seed-ex-1" && row.set === 1), KEY);
    assert(saved?.rir === Number(value), `final Finish preserves completed untouched legacy ${value}`, saved);
  }

  phase("An effort acknowledgement preserves open sheet anchors");
  for (const kind of ["rest", "why", "wheel"]) {
    await boot(page);
    await logOpenSet(page);
    await page.locator(`${SHELF} [data-shelf-field="rir"]`).click();
    const sheetWrite = await holdLock(page, STATE_WRITE_LOCK);
    await page.locator(`${SHELF} [data-effchip][data-e="2"]`).click();
    const anchor = kind === "rest" ? "#restTab" : kind === "why" ? '#workout .exercise.is-current [data-why]' : `${SHELF} [data-shelf-field^="metric_"]`;
    if (kind === "wheel") await page.locator(anchor).first().click();
    await page.evaluate(sel => { window.__effortReturnAnchor = document.querySelector(sel); }, anchor);
    const clock = await page.evaluate(() => window.__repforgeRest.state());
    await page.locator(anchor).first().click();
    const sheet = kind === "rest" ? "#restSheet" : kind === "why" ? "#whySheet" : "#wheelSheet";
    await page.waitForSelector(`${sheet}.is-open`);
    await sheetWrite.release();
    await page.evaluate(() => window.__repforgeWorkoutDraft.flush());
    const acknowledged = await page.evaluate(sheet => {
      const d = window.__repforgeWorkoutDraft.current(), ex = d.exercises[d.exerciseOrder[0]];
      return { connected: window.__effortReturnAnchor.isConnected, inside: document.querySelector(sheet).contains(document.activeElement),
        rir: ex.sets[ex.setOrder[1]].edited.rir, clock: window.__repforgeRest.state() };
    }, sheet);
    assert(acknowledged.connected && acknowledged.inside && acknowledged.rir === "2" && acknowledged.clock.active && acknowledged.clock.endMs === clock.endMs,
      `${kind}: held effort acknowledges without replacing the opener, stealing focus or changing the clock`, acknowledged);
    await page.locator(kind === "rest" ? "#restSheetClose" : kind === "why" ? "#whyClose" : "#wheelDone").click();
    await page.waitForSelector(sheet, { state: "hidden" });
    const returned = await page.evaluate(() => ({ same: document.activeElement === window.__effortReturnAnchor,
      connected: document.activeElement.isConnected, tag: document.activeElement.tagName }));
    assert(returned.same && returned.connected, `${kind}: closing returns focus to its live opener after the held write`, returned);
    if (kind === "rest") {
      await page.locator("#restTab").click();
      await page.waitForSelector("#restSheet.is-open");
      await page.locator("#restSheetClose").click();
      await page.waitForSelector("#restSheet", { state: "hidden" });
      assert(await page.evaluate(() => document.activeElement === document.querySelector("#restTab")),
        "an ordinary settled Rest open/close also returns focus to the live Rest tab");
    }
  }

  phase("Voice and held numeric input");
  await boot(page, { settings: { rirMode: "numeric", voiceInputEnabled: true } });
  assert(await page.evaluate(() => window.__repforgeApplyCommandText("60 x 8 @9")),
    "a spoken set reaches the production command handler");
  draft = await firstSets(page);
  assert(draft.sets[0].rir === "5", "voice caps a count above five to stored 5", draft);
  await chooseInMenu(page, "a");
  st = await shelfState(page);
  draft = await firstSets(page);
  assert(draft.mode === "effort" && draft.sets[0].rir === "5" && st.label === "Reps left" && st.value === "5+",
    "a held numeric set keeps its value and control after switching to words", { st, draft });
  }
  assert(errors.length === 0, "no page errors", errors);
} finally {
  await browser.close();
}
console.log(`\n${results.passed} passed, ${results.failed} failed`);
process.exit(results.failed ? 1 : 0);
