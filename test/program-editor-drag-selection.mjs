#!/usr/bin/env node
/**
 * Regression for native text selection while exercise reordering is active.
 *
 * Requires the repository root at REPFORGE_URL (default http://localhost:8000/).
 */
import { launchChromium, waitForAppBoot } from "./browser.mjs";
import { openInstalledEditor } from "./fixtures/installed-editor.mjs";
import { STATE_KEY as KEY, DB_NAME as DB, STORE_NAME as STORE } from "./lib/storage-names.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";
const failures = [];
let passed = 0;

function check(condition, message, detail) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${message}`);
    return;
  }
  failures.push(message);
  console.error(`  ✗ ${message}`);
  if (detail !== undefined) console.error(`    ${JSON.stringify(detail)}`);
}

function fixture() {
  return {
    settings: {
      jumpPct: 2.5,
      minJump: 2.5,
      rirHigh: 2,
      hardRir: 4,
      restSec: 0,
      lastExport: "",
      unit: "kg",
      lang: "en",
      rirMode: "numeric",
      voiceInputEnabled: false,
      notify: { enabled: false, timer: true, session: true, unfinished: true, missed: true },
    },
    programMeta: {
      id: "drag-selection-program",
      name: "Drag selection fixture",
      started: "2026-09-01",
      created: "2026-09-01T00:00:00.000Z",
      updated: "2026-09-01T00:00:00.000Z",
      onboarded: true,
      mesocycleStatus: "active",
      mesocycleLengthWeeks: 6,
      goal: null,
      experience: null,
      daysPerWeek: 1,
      splitType: "full_body",
      equipment: ["machines"],
      priorityMuscles: [],
      sessionLength: "short",
      completedAt: null,
    },
    program: [
      {
        id: "drag-selection-row-1",
        name: "Seated row machine",
        day: "Day 1",
        order: 1,
        sets: 3,
        min: 4,
        max: 8,
        primary: "Mid/upper back",
        secondary: "",
        notes: "",
        alternates: [],
      },
      {
        id: "drag-selection-row-2",
        name: "Romanian deadlift",
        day: "Day 1",
        order: 2,
        sets: 3,
        min: 8,
        max: 12,
        primary: "Hamstrings",
        secondary: "",
        notes: "",
        alternates: [],
      },
    ],
    log: [],
    programHistory: [],
    _storageRevision: 1,
  };
}

async function writeFixture(page) {
  const state = fixture();
  await page.evaluate(() => window.__repforgeStorage.flush());
  await page.evaluate(
    async ({ key, dbName, storeName, state }) => {
      localStorage.setItem(key, JSON.stringify(state));
      localStorage.removeItem("repforge_draft_v1");
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(storeName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).put(state, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { key: KEY, dbName: DB, storeName: STORE, state }
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForAppBoot(page, { base: BASE });
}

async function main() {
  console.log("Program editor drag-selection regression");
  console.log(`Target: ${BASE}\n`);

  const browser = await launchChromium();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  const page = await context.newPage();

  try {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await waitForAppBoot(page, { base: BASE });
    await writeFixture(page);
    await page.evaluate(() => window.__repforgeLeaveWorkout?.());
    await openInstalledEditor(page);

    // Plan 074: exercises are reordered from the day menu's Reorder exercises list.
    const editor = page.locator("#programEditor");
    // Rows are buttons, and controls never select (styles.css); the day's plain text does.
    const name = editor.locator('[data-role="day-meta"]').first();
    const before = await name.evaluate((element) => getComputedStyle(element).userSelect);
    check(before !== "none", "the day's text remains selectable during ordinary editing", { userSelect: before });

    await editor.locator('[data-role="day-menu"]').click();
    await page.locator('#reviewSheet [data-role="day-action"][data-action="reorder"]').click();
    await editor.locator('[data-role="reorder-list"]').waitFor({ timeout: 5000 });
    const listed = editor.locator('[data-role="reorder-row"] .review__ro-name').first();
    const during = await listed.evaluate((element) => ({
      userSelect: getComputedStyle(element).userSelect,
      webkitUserSelect: getComputedStyle(element).webkitUserSelect,
    }));
    check(
      during.userSelect === "none" && during.webkitUserSelect === "none",
      "exercise text cannot be selected while reorder mode is active",
      during
    );

    const firstRow = editor.locator('[data-role="reorder-row"][data-id="drag-selection-row-1"]');
    const secondRow = editor.locator('[data-role="reorder-row"][data-id="drag-selection-row-2"]');
    await page.waitForFunction(() => document.querySelector('#programEditor [data-role="drag-handle"]')?.hasAttribute("aria-describedby"),
      undefined, { timeout: 5000 }).catch(() => {});
    const handleBox = await firstRow.locator('[data-role="drag-handle"]').boundingBox();
    const secondBox = await secondRow.boundingBox();
    if (!handleBox || !secondBox) throw new Error("drag controls have no browser geometry");
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(120);
    await page.mouse.move(handleBox.x + handleBox.width / 2, secondBox.y + secondBox.height - 4, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() =>
      document.querySelector('#programEditor [data-role="reorder-row"]')?.dataset.id === "drag-selection-row-2"
    );
    check(
      await page.evaluate(() => window.getSelection()?.toString() === ""),
      "a completed pointer reorder leaves no native text selection"
    );

    await editor.locator('[data-role="reorder-done"]').click();
    const after = await editor.locator('[data-role="day-meta"]').first().evaluate((element) => getComputedStyle(element).userSelect);
    check(after !== "none", "leaving reorder mode restores normal text selection", { userSelect: after });
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
