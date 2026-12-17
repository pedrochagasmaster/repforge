#!/usr/bin/env node
/**
 * Plain-text program export: the readable copy of the program a lifter can read
 * in the sheet, copy into a chat, or save as a .txt. Requires the app HTTP server.
 * Run: node test/program-text-export.mjs
 */
import { launchChromium } from "./browser.mjs";
import { seedProgram, seedProgramMeta } from "./fixtures/seed-program.mjs";
import { STATE_KEY as KEY, DRAFT_KEY as DRAFT } from "./lib/storage-names.mjs";
import { seedDurableState } from "./lib/seed-state.mjs";

const BASE = process.env.REPFORGE_URL || "http://localhost:8000/";

const results = { passed: 0, failed: 0 };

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

/**
 * Two days, one of them with a fixed rep target, so both range shapes are
 * covered. Each row is a seed-program slot under a Portuguese program alias,
 * re-dosed in the canonical ProgramDefinition the export reads.
 * [day, seed slot, alias, sets, min, max]
 */
const TEMPLATES = [
  ["Dia 1", "seed-ex-1", "Hack squat", 3, 4, 8],
  ["Dia 1", "seed-ex-7", "Leg press 45", 3, 6, 10],
  ["Dia 1", "seed-ex-2", "Cadeira flexora", 2, 6, 10],
  ["Dia 2", "seed-ex-8", "RDL", 3, 4, 8],
  ["Dia 2", "seed-ex-6", "Cadeira adutora", 2, 12, 12],
];
const DAYS = [...new Set(TEMPLATES.map(([day]) => day))];
/* "Hack squat" is the movement's own catalog name rather than an alias, so a
   Portuguese export shows the catalog's Portuguese name for it. */
const PT_NAMES = { "Hack squat": "Agachamento hack" };

function fixture(lang) {
  const meta = seedProgramMeta();
  const definition = meta.programDefinition;
  const slots = new Map(definition.days.flatMap((day) => day.slots).map((slot) => [slot.id, slot]));
  const rows = new Map(seedProgram().map((row) => [row.id, row]));
  const program = [];
  definition.days.forEach((day, index) => {
    const label = DAYS[index];
    const entries = TEMPLATES.filter(([dayName]) => dayName === label);
    day.kind = entries.length ? "training" : "rest";
    if (label) day.name = label;
    day.slots = entries.map(([, id, alias, sets, min, max], slotIndex) => {
      const slot = structuredClone(slots.get(id));
      slot.order = slotIndex + 1;
      slot.displayName = alias;
      for (const cycle of slot.prescriptionsByCycle) {
        const template = cycle.sets[0];
        cycle.sets = Array.from({ length: sets }, (_, setIndex) => ({
          ...structuredClone(template),
          id: `${template.id}-${setIndex + 1}`,
          setIndex: setIndex + 1,
          targets: { reps: { min, max } },
        }));
      }
      program.push({ ...rows.get(id), day: label, dayId: day.id, order: slotIndex + 1, name: alias,
        displayName: alias, sets, min, max, alternates: [] });
      return slot;
    });
  });
  return {
    settings: {
      jumpPct: 2.5, minJump: 2.5, rirHigh: 2, hardRir: 4, restSec: 120, lastExport: "",
      unit: "kg", lang, rirMode: "numeric", voiceInputEnabled: false,
      notify: { enabled: false, timer: true, session: true, unfinished: true, missed: true },
    },
    programMeta: { ...meta, id: "prog-text", name: "Treino Cecela", daysPerWeek: DAYS.length, programDefinition: definition },
    program,
    customExercises: [],
    log: [],
    programHistory: [],
  };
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
}

async function seed(page, state) {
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
  await seedDurableState(page, state);
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
}

/** openModal marks body-level children inert, so probe the branch holding the view. */
function programBranchInert() {
  const view = document.querySelector("#program");
  const root = [...document.body.children].find((c) => c.contains(view));
  return root?.inert === true;
}

async function openSheet(page) {
  await page.click('nav button[data-view="program"]');
  await page.waitForSelector("#exportProgramText", { timeout: 10000 });
  await page.click("#exportProgramText");
  await page.waitForSelector("#programTextSheet.is-open", { timeout: 5000 });
  return (await page.textContent("#programTextOut")) || "";
}

async function run() {
  const browser = await launchChromium();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await waitForApp(page);

  console.log("\nplain-text program export (pt)");
  await seed(page, fixture("pt"));
  const text = await openSheet(page);
  const lines = text.split("\n");
  const parsed = await page.evaluate((value) => window.__repforgeParseProgramSource(value, "program.txt"), text);
  const readBack = (parsed?.exercises || []).map(({ day, name, sets, min, max }) => [day, name, sets, min, max]);
  const authored = TEMPLATES.map(([day, , alias, sets, min, max]) => [day, PT_NAMES[alias] || alias, sets, min, max]);
  assert(JSON.stringify(readBack) === JSON.stringify(authored),
    "text import reads back every exercise with its day, sets and rep range", JSON.stringify(readBack));
  assert(parsed?.meta?.name === "Treino Cecela", "text import reads back the program name", parsed?.meta?.name);

  assert(lines[0] === "TREINO CECELA, 2 dias/semana", "header carries the program name and days per week", lines[0]);
  assert(lines[1] === "", "a blank line separates the header from the first day");
  assert(
    lines[2] === "DIA 1: Quadríceps · Glúteos · Posteriores",
    "day headers are uppercased and list their localized muscles",
    lines[2]
  );
  assert(lines[3] === "1. Agachamento hack: 3× 4 a 8", "exercise templates are numbered with sets × rep range", lines[3]);
  assert(!lines.includes("TAURIFER-DATA"), "the export is the readable copy alone, with no machine appendix");
  assert(
    lines.includes("2. Cadeira adutora: 2× 12"),
    "a single-value rep target is not printed as a range",
    lines.filter((l) => l.includes("adutora")).join(" | ")
  );
  assert(lines.filter((l) => /^DIA /.test(l)).length === 2, "every training day gets a header");
  assert(!/undefined|NaN|\[object/.test(text), "the export has no placeholder leakage");
  assert(!/[—“”‘’]/u.test(text), "the export uses plain punctuation");

  const focused = await page.evaluate(() => document.activeElement?.id);
  assert(focused === "programTextCopy", "opening the sheet moves focus into it", focused);
  const trapped = await page.evaluate(programBranchInert);
  assert(trapped, "the page behind the sheet is inert while it is open");

  const copiedExpected = await page.evaluate(() => window.RepForgeI18n.t("toast.program_text_copied"));
  await page.click("#programTextCopy");
  await page.waitForFunction(
    (expected) => {
      const toast = document.querySelector("#toast");
      return !!toast && !toast.classList.contains("hidden") && toast.textContent === expected;
    },
    copiedExpected,
    { timeout: 5000 }
  );
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  assert(clip === text, "Copy puts the exact export on the clipboard");

  // #880: when navigator.clipboard.writeText rejects and document.execCommand
  // throws, the fallback removes its temporary readonly textarea and shows the
  // failure toast.
  const copyFailExpected = await page.evaluate(() => {
    window.__origClipboardWriteText = navigator.clipboard.writeText;
    window.__origExecCommand = document.execCommand;
    navigator.clipboard.writeText = () => Promise.reject(new Error("clipboard denied"));
    document.execCommand = () => { throw new Error("execCommand failed"); };
    return window.RepForgeI18n.t("toast.program_text_copy_failed");
  });
  try {
    await page.click("#programTextCopy");
    await page.waitForFunction(
      (expected) => {
        const toast = document.querySelector("#toast");
        return !!toast && !toast.classList.contains("hidden") && toast.textContent === expected;
      },
      copyFailExpected,
      { timeout: 5000 }
    );
    const afterCopyThrow = await page.evaluate(() => ({
      strayTextareas: [...document.body.querySelectorAll("textarea[readonly]")]
        .filter((ta) => ta.style.position === "fixed" && ta.style.opacity === "0")
        .length,
      toastText: document.querySelector("#toast")?.textContent || "",
      toastVisible: !document.querySelector("#toast")?.classList.contains("hidden"),
    }));
    assert(
      afterCopyThrow.strayTextareas === 0,
      "a throwing clipboard fallback removes its temporary readonly textarea (#880)",
      JSON.stringify(afterCopyThrow)
    );
    assert(
      afterCopyThrow.toastVisible && afterCopyThrow.toastText === copyFailExpected,
      "a throwing clipboard fallback still shows the failure toast (#880)",
      JSON.stringify(afterCopyThrow)
    );
  } finally {
    await page.evaluate(() => {
      if (window.__origClipboardWriteText) navigator.clipboard.writeText = window.__origClipboardWriteText;
      if (window.__origExecCommand) document.execCommand = window.__origExecCommand;
      delete window.__origClipboardWriteText;
      delete window.__origExecCommand;
    });
  }

  const download = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.click("#programTextShare"),
  ]).then(([d]) => d);
  const filename = download.suggestedFilename();
  assert(/^taurifer_program_treino-cecela_\d{4}-\d{2}-\d{2}\.txt$/.test(filename), "the saved file is a named .txt", filename);

  // Share outcomes (#825): a closed share sheet (AbortError) is the lifter saying no, so nothing downloads; a share the
  // browser refuses (NotAllowedError) still falls back to a download. share() runs inside the tap.
  const stubShare = (mode) => page.evaluate((mode) => {
    window.__textShareProbe = { downloads: 0, shares: 0 };
    if (!window.__textShareProbeInstalled) {
      window.__textShareProbeInstalled = true;
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => { if (blob?.type?.startsWith("text/plain")) window.__textShareProbe.downloads++; return create(blob); };
    }
    Object.defineProperty(navigator, "canShare", { configurable: true, value: (data) => Array.isArray(data?.files) });
    Object.defineProperty(navigator, "share", { configurable: true, value: () => {
      window.__textShareProbe.shares++;
      return Promise.reject(new DOMException("stub", mode));
    } });
  }, mode);
  const shareTextOnce = async (expectDownload = false) => {
    await page.click("#programTextShare");
    await page.waitForFunction(
      (wantDownload) => window.__textShareProbe?.shares === 1 && (!wantDownload || window.__textShareProbe?.downloads === 1),
      expectDownload,
      { timeout: 5000 }
    );
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    return page.evaluate(() => ({ ...window.__textShareProbe }));
  };
  await stubShare("AbortError");
  let shareProbe = await shareTextOnce(false);
  assert(shareProbe.shares === 1 && shareProbe.downloads === 0, "a closed share sheet downloads nothing", JSON.stringify(shareProbe));
  await stubShare("NotAllowedError");
  shareProbe = await shareTextOnce(true);
  assert(shareProbe.shares === 1 && shareProbe.downloads === 1, "a share the browser refuses falls back to a download", JSON.stringify(shareProbe));

  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector("#programTextSheet")?.hidden === true, undefined, { timeout: 5000 });
  const closed = await page.evaluate(() => ({
    hidden: document.querySelector("#programTextSheet")?.hidden === true,
    focus: document.activeElement?.id,
    locked: document.body.classList.contains("is-sheet-open"),
  }));
  closed.inert = await page.evaluate(programBranchInert);
  assert(closed.hidden && !closed.locked && !closed.inert, "Escape closes the sheet and releases the page", JSON.stringify(closed));
  assert(closed.focus === "exportProgramText", "focus returns to the button that opened the sheet", closed.focus);

  console.log("\nplain-text program export (en)");
  await seed(page, fixture("en"));
  const en = (await openSheet(page)).split("\n");
  assert(en[0] === "TREINO CECELA, 2 days/week", "the header is localized", en[0]);
  assert(en[2] === "DIA 1: Quads · Glutes · Hamstrings", "muscles follow the UI language", en[2]);
  assert(en[3] === "1. Hack squat: 3× 4 to 8", "the rep range follows the UI language", en[3]);

  assert(!errors.length, "no uncaught page errors", errors.slice(0, 3).join(" | "));

  await browser.close();
  console.log(`\nprogram text export: ${results.passed} passed, ${results.failed} failed`);
  process.exit(results.failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
