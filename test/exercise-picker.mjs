#!/usr/bin/env node
/**
 * The exercise library picker: choosing and replacing movements, authoring
 * custom exercises, and linking an imported split.
 * Run: node test/exercise-picker.mjs   (requires the app served over HTTP)
 */
import { pathToFileURL } from "url";
import { SHEET, applyInstalledEditor, editorSettled, openExerciseSheet, openInstalledEditor, showEditorDay } from "./fixtures/installed-editor.mjs";
import { launchChromium } from "./browser.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT } from "./lib/storage-names.mjs";
import { seedDurableState } from "./lib/seed-state.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";

const results = { passed: 0, failed: 0 };
// Catalog identities of the movements the picker journey chooses by name.
const PEC_DECK_FLY = "1a15c6f170d8804d834cef49a7b23f12";
const HORIZONTAL_CABLE_FLY = "1a05c6f170d880df946bdd6f42f0901c";
const OVERHAND_LAT_PULLDOWN = "1a15c6f170d8800d8fc9d2c235673bf6";

function assert(cond, name, detail) {
  if (cond) {
    results.passed++;
    console.log(`  ✓ ${name}`);
  } else {
    results.failed++;
    console.log(`  ✗ ${name}`);
    if (detail != null) console.log(`    ${detail}`);
  }
}

async function waitForApp(page) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.evaluate(() => {
    const el = document.querySelector("#onboarding");
    window.closeFirstRun?.();
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function") window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function") window.closeTour();
  });
  await page.waitForFunction(() => typeof window.__repforgeExerciseLibrary === "object", { timeout: 15000 });
}

async function clearState(page) {
  await page.evaluate(
    async ({ k, d }) => {
      localStorage.removeItem(k);
      localStorage.removeItem(d);
      await new Promise((res) => {
        const req = indexedDB.deleteDatabase("repforge");
        req.onsuccess = () => res();
        req.onerror = () => res();
        req.onblocked = () => res();
      });
    },
    { k: KEY, d: DRAFT }
  );
}

async function freshPage(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await clearState(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  // A cleared device has no program: install the one the picker edits.
  await installSeedProgram(page, { key: KEY, waitFor: waitForApp });
  return { context, page };
}

const getState = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), KEY);
async function openEditor(page) {
  // Applying the first edit may start the product tour. Dismiss it before
  // reopening the editor: endTour's first-run cleanup navigates to Log, so
  // doing this after navigating would race the editor mount.
  await page.evaluate(() => window.closeTour?.());
  await page.waitForFunction(() => !document.querySelector("#tour") || document.querySelector("#tour").classList.contains("hidden"), { timeout: 5000 });
  await page.waitForFunction(() => !document.body.classList.contains("is-sheet-open"), { timeout: 5000 });
  await openInstalledEditor(page);
}

async function finishEditor(page) {
  await applyInstalledEditor(page);
}

async function openDetails(page, id) {
  await page.evaluate(() => window.closeTour?.());
  await page.waitForFunction(() => !document.querySelector("#tour") || document.querySelector("#tour").classList.contains("hidden"), { timeout: 5000 });
  await openExerciseSheet(page, id);
}

/** + Add exercise sits at the foot of the day's tab. */
async function clickAdd(page, day) {
  await showEditorDay(page, day);
  await page.click(`#programEditor [data-role="add-exercise"][data-day="${day}"]`);
}

/** Search narrows loosely, so rows are chosen by their exact displayed name. */
async function pickExact(page, name) {
  await page.fill("#exPickSearch", name);
  await pickerRendered(page);
  const ok = await page.evaluate((n) => {
    const rows = [...document.querySelectorAll("#exPickList .pickrow")];
    const row = rows.find((r) => (r.querySelector(".pickrow__name")?.textContent || "").trim().toLowerCase() === n.toLowerCase());
    if (!row) return false;
    row.click();
    return true;
  }, name);
  return ok;
}

const pickerRendered = (page) => page.waitForFunction(() => document.querySelector("#exPickList")?.getAttribute("aria-busy") === "false");
const settle = (page) => page.evaluate(async () => {
  await new Promise(requestAnimationFrame);
  const animations = document.documentElement.getAnimations({ subtree: true })
    .filter((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime));
  await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
});

/** R7 J-08: what the lifter's focus and the live region say after an editor commit: the app's
    toast, or the editor's own toast with Undo (Plan 074), which stands in for it. */
const watchAnnouncements = (page) => page.evaluate(() => {
  window.__editorToasts = [];
  if (window.__editorToastObserver) window.__editorToastObserver.disconnect();
  if (window.__editorUndoToastObserver) window.__editorUndoToastObserver.disconnect();
  window.__editorToastObserver = new MutationObserver(() => {
    const text = document.querySelector("#toast")?.textContent?.trim();
    if (text) window.__editorToasts.push(text);
  });
  window.__editorToastObserver.observe(document.querySelector("#toast"), { childList: true, characterData: true, subtree: true });
  window.__editorUndoToastObserver = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes)
      if (node.dataset?.role === "editor-toast") window.__editorToasts.push(node.textContent.trim());
  });
  window.__editorUndoToastObserver.observe(document.body, { childList: true });
});
const landed = (page, { rowId = null, day = null } = {}) => page.evaluate(({ rowId, day }) => {
  const el = document.activeElement;
  return {
    tag: el?.tagName, role: el?.dataset?.role || null,
    inRow: !!rowId && el?.closest?.('[data-role="exercise-row"]')?.dataset.id === rowId,
    addForDay: !!day && el?.matches?.('[data-role="add-exercise"]') && el.dataset.day === day,
    live: !!el && el !== document.body && !el.closest("[hidden],[aria-hidden='true']"),
    toasts: window.__editorToasts || [],
  };
}, { rowId, day });

async function main() {
  const browser = await launchChromium();
  const { context, page } = await freshPage(browser);
  try {
    // ---- picking into a program slot ----
    await openEditor(page);
    let state = await getState(page);
    const day = state.program[0].day;
    const idsBefore = new Set(state.program.map((e) => e.id));
    await clickAdd(page, day);
    await page.waitForSelector("#exPickSheet.is-open .pickrow", { timeout: 5000 });

    // + Add exercise opens the quick sheet: a short contextual list, with the
    // whole library one tap away. Typing searches everything from here.
    const sections = await page.evaluate(() =>
      [...document.querySelectorAll("#exPickList .pick__section")].map((s) => s.textContent.trim())
    );
    assert(sections.includes("Suggested for this day"), "the quick sheet opens on suggestions",
      JSON.stringify(sections));
    await page.fill("#exPickSearch", "press");
    await pickerRendered(page);
    const searched = await page.evaluate(() =>
      [...document.querySelectorAll("#exPickList .pick__section")].map((s) => s.textContent.trim()));
    assert(searched.includes("Matches for \"press\""), "typing searches the whole library from the quick sheet",
      JSON.stringify(searched));
    await page.fill("#exPickSearch", "");
    await pickerRendered(page);

    // Both languages are searchable whichever one the UI is in, because gyms
    // label machines in either.
    await page.fill("#exPickSearch", "puxada frontal pegada pronada");
    await page.waitForFunction(() =>
      [...document.querySelectorAll("#exPickList .pickrow__name")].some((n) => n.textContent.trim() === "Overhand grip cable lat pulldown"),
    undefined, { timeout: 5000 }).catch(() => {});
    const ptHit = await page.evaluate(() =>
      [...document.querySelectorAll("#exPickList .pickrow__name")].map((n) => n.textContent.trim())
    );
    assert(ptHit.includes("Overhand grip cable lat pulldown"), "Portuguese names are searchable from the English UI", JSON.stringify(ptHit.slice(0, 4)));

    // Filters narrow to the equipment actually in front of the lifter.
    await page.fill("#exPickSearch", "");
    await page.evaluate(() =>
      [...document.querySelectorAll("#exPickFilters .pchip")].find((b) => b.textContent.trim() === "Barbell")?.click()
    );
    await pickerRendered(page);
    const barbellTags = await page.evaluate(() =>
      [...document.querySelectorAll("#exPickList .pickrow__eq")].map((e) => e.textContent.trim())
    );
    // An empty list once passed this check: the filter has to find barbell work, and only that.
    assert(barbellTags.length > 0 && barbellTags.every((tag) => tag === "Barbell"),
      "an equipment filter keeps barbell work and excludes everything else", JSON.stringify(barbellTags.slice(0, 6)));
    await page.evaluate(() =>
      [...document.querySelectorAll("#exPickFilters .pchip")].find((b) => b.textContent.trim() === "All")?.click()
    );
    await pickerRendered(page);

    await watchAnnouncements(page);
    const picked = await pickExact(page, "Pec deck fly");
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });
    await settle(page);
    const newRowId = await page.evaluate((before) =>
      [...document.querySelectorAll('#programEditor [data-role="exercise-row"]')].map((r) => r.dataset.id).find((id) => !before.includes(id)),
    [...idsBefore]);
    const afterAdd = await landed(page, { rowId: newRowId });
    assert(afterAdd.inRow && afterAdd.live && afterAdd.toasts.length === 1,
      "picking an exercise lands focus on the new row and announces it once (R7 J-08)", JSON.stringify(afterAdd));
    await finishEditor(page);
    state = await getState(page);
    // Found by id, not by name: the seed program can already contain the name,
    // and a wrong row here would make the next assertions lie.
    const added = state.program.find((e) => !idsBefore.has(e.id));
    assert(
      picked && added && added.libraryId === PEC_DECK_FLY && added.primary === "Chest" && added.day === day,
      "a picked movement arrives named, linked and muscle-tagged",
      JSON.stringify(added)
    );

    // ---- replacing the movement in a structural slot ----
    const slotId = added.id;
    await openEditor(page);
    await openDetails(page, slotId);
    await page.click(`${SHEET} [data-role="swap-open"]`);
    await page.click(`${SHEET} [data-role="swap-search"]`);
    await page.waitForSelector("#exPickSheet.is-open .pickrow", { timeout: 5000 });
    await watchAnnouncements(page);
    await pickExact(page, "Horizontal cable fly");
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });
    await settle(page);
    const afterReplace = await landed(page, { rowId: slotId });
    assert(afterReplace.inRow && afterReplace.live && afterReplace.toasts.length === 1,
      "replacing an exercise lands focus on its row and announces it once (R7 J-08)", JSON.stringify(afterReplace));
    await finishEditor(page);
    state = await getState(page);
    const swapped = state.program.find((e) => e.id === slotId);
    assert(
      swapped && swapped.name === "Horizontal cable fly" && swapped.libraryId === HORIZONTAL_CABLE_FLY,
      "changing a slot repoints it at the new movement",
      JSON.stringify(swapped)
    );
    assert(
      state.program.filter((e) => !idsBefore.has(e.id)).length === 1,
      "changing a slot replaces rather than adds",
      JSON.stringify(state.program.filter((e) => !idsBefore.has(e.id)).map((e) => e.name))
    );

    // Draft fields and ordering keep the structural id. Performed history uses
    // the library movement id and is covered by performed-attribution.mjs.
    assert(swapped.id === slotId, "the structural slot keeps its id across a replacement", `${swapped.id} vs ${slotId}`);

    // ---- a catalog movement keeps its catalog name (ADR 0021 decision 5) ----
    await openEditor(page);
    await openDetails(page, slotId);
    assert(await page.locator(`${SHEET} [data-role="exercise-field"][data-id="${slotId}"][data-field="name"]`).count() === 0,
      "a linked slot offers no name box: only custom movements are renamed");
    await page.locator(`${SHEET} [data-role="more-details"] summary`).click();
    const musclesLocked = await page.evaluate((id) =>
      ["primary", "secondary"].every((f) =>
        document.querySelector(`#reviewSheet [data-role="exercise-field"][data-id="${id}"][data-field="${f}"]`)?.readOnly), slotId);
    assert(musclesLocked, "a linked slot's muscle fields are not editable in place");
    await finishEditor(page);

    // ---- removing an exercise hands focus to the day's Add control (R7 J-08) ----
    await openEditor(page);
    await openDetails(page, slotId);
    await watchAnnouncements(page);
    await page.locator(`${SHEET} [data-role="remove-exercise"][data-id="${slotId}"]`).click();
    await page.waitForSelector(SHEET, { state: "hidden", timeout: 5000 });
    await editorSettled(page);
    await settle(page);
    const slotDay = await page.evaluate((id) => document.querySelector(`#programEditor [data-role="exercise-row"][data-id="${id}"]`) ? "present" : null, slotId);
    const afterRemove = await landed(page, { day });
    assert(slotDay === null && afterRemove.addForDay && afterRemove.live && afterRemove.toasts.length === 1,
      "removing an exercise lands focus on the day's Add control and announces it once (R7 J-08)", JSON.stringify({ slotDay, ...afterRemove }));
    await finishEditor(page);

    // ---- custom exercises ----
    await openEditor(page);
    await clickAdd(page, day);
    await page.waitForSelector("#exPickSheet.is-open", { timeout: 5000 });
    await page.evaluate(() =>
      [...document.querySelectorAll("#exPickFilters .pchip")].find((b) => b.textContent.trim() === "Machine")?.click());
    await page.fill("#exPickSearch", "Belt squat");
    await pickerRendered(page);
    const emptyCopy = await page.evaluate(() => document.querySelector("#exPickList .pick__empty")?.textContent || "");
    assert(emptyCopy.includes("Belt squat"), "a search with no hits offers to create it", emptyCopy);

    await page.click("#exPickCustom");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    const openHandoffLock = await page.evaluate(() => ({
      pickerHidden: document.querySelector("#exPickSheet")?.hidden === true,
      customOpen: document.querySelector("#exCustomSheet")?.classList.contains("is-open") === true,
      bodyLocked: document.body.classList.contains("is-sheet-open"),
    }));
    assert(
      openHandoffLock.pickerHidden && openHandoffLock.customOpen && openHandoffLock.bodyLocked,
      "picker-to-custom handoff keeps body.is-sheet-open after the picker hides (#879)",
      JSON.stringify(openHandoffLock)
    );
    assert(
      (await page.inputValue("#exCustomName")) === "Belt squat",
      "the typed search becomes the custom exercise's name"
    );
    await page.click("#exCustomCancel");
    await page.waitForSelector("#exPickSheet.is-open", { timeout: 5000 });
    const resumedPicker = await page.evaluate(() => ({
      query: document.querySelector("#exPickSearch")?.value,
      machine: [...document.querySelectorAll("#exPickFilters .pchip")]
        .some((b) => b.textContent.trim() === "Machine" && b.classList.contains("is-active")),
    }));
    assert(resumedPicker.query === "Belt squat" && resumedPicker.machine,
      "cancelling a custom detour restores the picker search and filters", JSON.stringify(resumedPicker));

    // Handoff while the outgoing picker is already closing (#879).
    const wasClosing = await page.evaluate(() => {
      document.querySelector("#exPickCancel")?.click();
      const closing = window.__repforgeModalState?.() === "closing";
      document.querySelector("#exPickCustom")?.click();
      return closing;
    });
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    const closingHandoffLock = await page.evaluate(() => ({
      pickerHidden: document.querySelector("#exPickSheet")?.hidden === true,
      customOpen: document.querySelector("#exCustomSheet")?.classList.contains("is-open") === true,
      bodyLocked: document.body.classList.contains("is-sheet-open"),
    }));
    assert(
      wasClosing && closingHandoffLock.pickerHidden && closingHandoffLock.customOpen && closingHandoffLock.bodyLocked,
      "picker-to-custom handoff keeps body.is-sheet-open when the picker was already closing (#879)",
      JSON.stringify({ wasClosing, ...closingHandoffLock })
    );
    await page.click("#exCustomCancel");
    await page.waitForSelector("#exPickSheet.is-open", { timeout: 5000 });

    await page.click("#exPickCustom");
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    // R7 J-21: an empty name is reported on the field, not by a toast alone.
    await page.fill("#exCustomName", "");
    await page.click("#exCustomSave");
    const emptyName = await page.evaluate(() => {
      const el = document.activeElement;
      const note = document.getElementById(el?.getAttribute?.("aria-describedby")?.split(/\s+/).at(-1) || "");
      return { id: el?.id, invalid: el?.getAttribute?.("aria-invalid"), note: note?.textContent?.trim() || "",
        sheetOpen: document.querySelector("#exCustomSheet")?.classList.contains("is-open") };
    });
    assert(emptyName.id === "exCustomName" && emptyName.invalid === "true" && emptyName.note.length > 0 && emptyName.sheetOpen,
      "saving a custom exercise with no name focuses the field, marks it invalid and explains why inline (R7 J-21)", JSON.stringify(emptyName));
    await page.fill("#exCustomName", "Belt squat");
    assert(await page.getAttribute("#exCustomName", "aria-invalid") !== "true",
      "typing a name clears the invalid state (R7 J-21)");
    await page.evaluate(() => {
      // Equipment and a primary muscle are required: the wizard filters on one
      // and the volume audit groups by the other.
      [...document.querySelectorAll("#exCustomEquip .pchip")].find((b) => b.textContent.trim() === "Machine")?.click();
      [...document.querySelectorAll("#exCustomPrimary .pchip")].find((b) => b.textContent.trim() === "Quads")?.click();
      [...document.querySelectorAll("#exCustomSecondary .pchip")].find((b) => b.textContent.trim() === "Glutes")?.click();
    });
    const customIdsBefore = await page.evaluate(() =>
      [...document.querySelectorAll('#programEditor [data-role="exercise-row"]')].map((r) => r.dataset.id));
    await watchAnnouncements(page);
    await page.click("#exCustomSave");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await page.waitForFunction(() => window.__repforgeModalState?.() === "closed", undefined, { timeout: 5000 });
    assert(
      await page.evaluate(() => !document.body.classList.contains("is-sheet-open")),
      "closing the last sheet clears body.is-sheet-open (#879)"
    );
    await settle(page);
    const customRowId = await page.evaluate((before) =>
      [...document.querySelectorAll('#programEditor [data-role="exercise-row"]')].map((r) => r.dataset.id).find((id) => !before.includes(id)),
    customIdsBefore);
    const afterCustom = await landed(page, { rowId: customRowId });
    assert(afterCustom.inRow && afterCustom.live && afterCustom.toasts.length === 1,
      "saving a custom exercise from the picker lands focus on its row and announces once (R7 J-08)", JSON.stringify(afterCustom));
    await finishEditor(page);
    state = await getState(page);
    const custom = (state.customExercises || [])[0];
    const inProgram = state.program.find((e) => e.name === "Belt squat");
    assert(
      custom && custom.name === "Belt squat" && custom.primary === "Quads" && custom.secondary === "Glutes",
      "a custom exercise is stored with its muscle tags",
      JSON.stringify(custom)
    );
    assert(
      inProgram && inProgram.libraryId === custom.id && inProgram.primary === "Quads",
      "creating one from the picker drops it straight into the slot",
      JSON.stringify(inProgram)
    );

    // A custom exercise outlives the program that introduced it. Asked for on
    // another day, since a day never offers what it already holds.
    const otherDay = state.program.map((e) => e.day).find((d) => d !== day);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await openEditor(page);
    await clickAdd(page, otherDay);
    await page.waitForSelector("#exPickSheet.is-open .pickrow", { timeout: 5000 });
    await page.evaluate(() =>
      [...document.querySelectorAll("#exPickTabs .picktab")].find((b) => b.textContent.trim() === "Yours")?.click());
    await pickerRendered(page);
    const yourSection = await page.evaluate(() =>
      [...document.querySelectorAll("#exPickList .pickrow__name")].map((n) => n.textContent.trim()));
    assert(
      yourSection.includes("Belt squat"),
      "custom exercises survive a reload and fill the Yours tab",
      JSON.stringify(yourSection)
    );
    await page.click("#exPickCancel");
    await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 5000 });

    // A definition a program slot still points at is visibly archived rather
    // than deleted: exercise history keeps its meaning, while Yours hides it.
    await page.evaluate((d) => window.__repforgeOpenLibrary({ day: d }), otherDay);
    await page.waitForSelector("#library.active", { timeout: 5000 });
    await page.evaluate(() =>
      [...document.querySelectorAll("#libTabs .picktab")].find((b) => b.textContent.trim() === "Yours")?.click());
    await settle(page);
    await page.evaluate((id) => document.querySelector(`[data-lib-edit="${id}"]`)?.click(), custom.id);
    await page.waitForSelector("#exCustomSheet.is-open", { timeout: 5000 });
    const archiveUi = await page.evaluate(() => ({
      note: !document.querySelector("#exCustomInUse")?.classList.contains("hidden"),
      button: document.querySelector("#exCustomDelete")?.textContent?.trim(),
      visible: !document.querySelector("#exCustomDelete")?.classList.contains("hidden"),
    }));
    assert(archiveUi.note && archiveUi.visible && /archive/i.test(archiveUi.button),
      "the in-use editor exposes an Archive action and explains it", JSON.stringify(archiveUi));
    await page.click("#exCustomDelete");
    await page.waitForSelector("#exCustomSheet", { state: "hidden", timeout: 5000 });
    await settle(page);
    const archived = await page.evaluate((id) => {
      const all = window.__repforgeCustomExercises?.() || [];
      const pickable = window.__repforgePickableExercises?.() || [];
      return { archived: all.find((e) => e.id === id)?.archived === true,
        stillStored: all.some((e) => e.id === id), offered: pickable.some((e) => e.id === id) };
    }, custom.id);
    assert(
      archived.archived && archived.stillStored,
      "a custom exercise in use is archived, not destroyed",
      JSON.stringify(archived)
    );
    assert(
      !archived.offered,
      "an archived definition stops being offered in the pickers",
      JSON.stringify(archived)
    );

    // A custom definition can be referenced only by an archived program. Boot
    // normalization must resolve that historical link against the snapshot's
    // custom list, or Delete will incorrectly destroy the definition.
    const historyId = "custom:history-only";
    state = await getState(page);
    state.customExercises.push({
      id: historyId, name: "History-only row", namePt: "History-only row", archived: false,
      equipment: ["machine"], primary: "Lats", secondary: "Biceps", notes: "",
    });
    state.programHistory.push({
      id: "history-custom-program",
      program: [{
        id: "history-custom-slot", movementId: `library:${historyId}`, libraryId: historyId,
        name: "History-only row", day: "Archived Day", order: 1, sets: 3, min: 8, max: 12,
        primary: "Lats", secondary: "Biceps", notes: "", alternates: [],
      }],
    });
    await seedDurableState(page, state);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    const historyDelete = await page.evaluate(async (id) => {
      const result = await window.__repforgeDeleteCustomExercise(id);
      const stored = window.__repforgeCustomExercises().find((e) => e.id === id);
      const raw = JSON.parse(localStorage.getItem("repforge_v1") || "{}");
      const durable = await window.RepForgeDurableState.readDurableState();
      const durableDefinition = durable.head?.customExercises?.find((e) => e.id === id) || null;
      const idb = await window.RepForgeDurableState.readIdbStatus();
      const idbDefinition = idb.parsed?.customExercises?.find((e) => e.id === id) || null;
      return {
        outcome: {
          status: result?.status,
          committed: result?.committed,
          settled: result?.settled,
          rejected: result?.rejected,
          conflict: result?.conflict,
          code: result?.code,
          localOk: result?.localOk,
          idbOk: result?.idbOk,
          revision: result?.revision,
          alreadyCommitted: result?.alreadyCommitted,
          pendingJournalCleanup: result?.pendingJournalCleanup,
        },
        resultArchived: result?.archived === true,
        storedArchived: stored?.archived === true,
        durableArchived: raw.customExercises?.find((e) => e.id === id)?.archived === true,
        idbArchived: idbDefinition?.archived === true,
        memoryDefinition: stored,
        durableDefinition,
        historyLinked: raw.programHistory?.some((h) => h.program?.some((e) => e.libraryId === id)),
      };
    }, historyId);
    assert(
      historyDelete.outcome.committed === true && historyDelete.outcome.settled === true &&
      historyDelete.resultArchived && historyDelete.storedArchived && historyDelete.durableArchived &&
      historyDelete.idbArchived && historyDelete.historyLinked,
      "a history-only custom exercise remains linked and is archived rather than deleted after reload",
      JSON.stringify(historyDelete)
    );
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(`\nexercise picker: ${results.passed} passed, ${results.failed} failed`);
  if (results.failed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
