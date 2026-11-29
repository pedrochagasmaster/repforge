// Capture the trainer-site candidates across the review matrix: light and dark, EN and PT; phones at 390 and 320
// wide with normal and 200% text; a laptop at 1280 × 800. The site does not exist yet, so each frame opens a real
// catalog state of the app through the screen catalog's own harness (test/fixtures/catalog-state.mjs) and draws one
// state from states.mjs with the app's stylesheet, tokens, fonts and components.
//
//   REPFORGE_URL=http://127.0.0.1:<port>/ node docs/design/trainer-site/capture.mjs [--only id,id] [--text normal|text200] [--width 390,320] [--out dir] [--quick] [--sheets-only]
//
// Serve the repository root first (python3 -m http.server 0 --bind 127.0.0.1). Frames go to --out (a temporary
// directory by default); ./sheets/<state>.webp is the phone contact sheet and ./sheets/<state>-laptop.webp the
// laptop one. Mock data only: the links and QR codes point at no record. PW_CHROMIUM names a Chromium binary when
// the Playwright under test/ has no browser of its own installed. --quick draws one frame per width, for a look.
import { createRequire } from "node:module";
import { mkdtemp, readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { STATES } from "./states.mjs";
import { NEW, APPROVED, EXISTING, DEMO } from "./strings.mjs";
import { NEW as APP_NEW } from "../trainer-loop-app/strings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const require = createRequire(join(root, "test/package.json"));
const { chromium } = require("playwright");
const QR = createRequire(join(root, "services/trainer-relay/package.json"))("qrcode");
const { openCatalogState, inPool } = await import(join(root, "test/fixtures/catalog-state.mjs"));
const { appState } = await import(join(root, "tools/ui-screens/screens-app.mjs"));
const { loadManifest } = await import(join(root, "tools/ui-screens/manifest.mjs"));
if (!process.env.REPFORGE_URL) throw new Error("REPFORGE_URL must name a server rooted at this repository");

const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
const only = arg("--only")?.split(",");
const quick = process.argv.includes("--quick");
const out = arg("--out") || await mkdtemp(join(tmpdir(), "trainer-site-"));
await mkdir(out, { recursive: true });

const i18n = { en: JSON.parse(await readFile(join(root, "i18n-en.json"), "utf8")), pt: JSON.parse(await readFile(join(root, "i18n-pt.json"), "utf8")) };
const translator = (lang) => (key, vars = {}) => {
  const pair = NEW[key] || (APPROVED.includes(key) ? APP_NEW[key] : null);
  let text = pair ? pair[lang === "pt" ? 1 : 0] : EXISTING.includes(key) ? i18n[lang][key] : null;
  if (text == null) throw new Error(`no string ${key}`);
  for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, v);
  return text;
};
const demo = (lang) => (key) => { if (!DEMO[key]) throw new Error(`no demo ${key}`); return DEMO[key][lang === "pt" ? 1 : 0]; };

// Exercise names come from the catalogue the site reuses, by the ids of the catalog fixture's program.
const catalogue = require(join(root, "exercises.js"));
const library = new Map(catalogue.EXERCISE_LIBRARY.map((entry) => [entry.id, entry]));
const NEW_PRESS = "1a05c6f170d88000945dfdee74e96234"; // Seated neutral grip dumbbell overhead press
const SLOTS = { hack: "1a25c6f170d88008a9adde9f71881c36", legcurl: "1a35c6f170d88029bc9ff9ded538758c", legpress: "1a25c6f170d88079a926dde776766181",
  rdl: "1a35c6f170d880bebc64f4dce0d5f5f1", mpress: "1a15c6f170d880fc9e97e840aa8098c7", pulldown: "2ae5c6f170d8805da4e1d8dc785bc9ea",
  pecdeck: "1a15c6f170d8804d834cef49a7b23f12", curl: "1a15c6f170d880b08845d6f0fe186dd1", newpress: NEW_PRESS };
// English shows the fixture's own row names, as the editor does; Portuguese shows the catalogue's.
const fixtureNames = new Map(appState("program/progression-editor", "en").program.map((entry) => [entry.libraryId, entry.name]));
const names = (lang) => Object.fromEntries(Object.entries(SLOTS).map(([k, id]) => [k, lang === "pt" ? library.get(id).namePt : fixtureNames.get(id) || library.get(id).name]));

// A sample link of the measured length (90 characters for the app); no such record exists.
const id = "Qm9vdHN0cmFwRGVtb0lk".padEnd(22, "A"), key = "ZGVtby1rZXktbm90LXJlYWwtbm90LWEtcmVjb3JkLXh5".slice(0, 43);
const qr = await QR.toString(`https://taurifer.com/#r=${id}.${key}`, { type: "svg", errorCorrectionLevel: "M", margin: 0, color: { dark: "#000000", light: "#ffffff" } });
const css = await readFile(join(here, "mock.css"), "utf8");
const manifest = loadManifest();

/** Runs inside the app page: put one state on the real page. */
function render(spec) {
  const html = document.documentElement, wide = window.innerWidth >= 1024;
  html.classList.add("ts");
  html.classList.toggle("ts-wide", wide);
  html.classList.toggle("ts-large", html.style.fontSize === "200%");
  const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const tabs = ["clients", "programs", "backup"];
  const icons = { clients: "clients", programs: "program", backup: "backup" };
  // The app's dock, with the site's three destinations.
  const nav = document.querySelector("body > nav");
  nav.removeAttribute("data-lens");
  nav.querySelectorAll(":scope > :not(button)").forEach((node) => node.remove());
  nav.innerHTML = tabs.map((tab) => `<button type="button" class="${tab === spec.tab ? "active" : ""}"${tab === spec.tab ? ' aria-current="page"' : ""}><span class="nav__icon" data-i="${icons[tab]}"></span><span data-i18n>${escape(spec.labels[tab])}</span></button>`).join("");
  const rail = `<aside class="ts-rail"><div class="ts-rail__brand"><img src="icons/icon-192.png" alt=""><b>${escape(spec.labels.name)}</b></div>
    ${tabs.map((tab) => `<button type="button" class="ts-rail__item${tab === spec.tab ? " is-on" : ""}"><span class="nav__icon" data-i="${icons[tab]}"></span>${escape(spec.labels[tab])}</button>`).join("")}
    <p class="ts-rail__foot">${escape(spec.labels.local)}</p></aside>`;

  if (spec.kind === "editor") {
    // The frame is the app's installed editor. Only what the site adds is placed on it.
    const editor = document.querySelector("#programEditor");
    if (spec.forName) {
      editor.querySelector('[data-role="facts"]')?.insertAdjacentHTML("beforeend", ` · ${escape(spec.forName)}`);
    }
    const rowOf = (slot) => editor.querySelector(`[data-role="exercise-row"][data-id="${slot}"]`)?.closest(".native-editor-row");
    if (spec.note && !spec.note.sheet) rowOf(spec.note.slot)?.insertAdjacentHTML("afterend", `<div class="ts-ednote"><p class="ts-ednote__label">${escape(spec.note.label)}</p><p class="ts-ednote__text">${escape(spec.note.text)}</p></div>`);
    if (spec.note?.sheet) {
      const body = document.querySelector("#reviewSheet .sheet__body, #reviewSheet [data-pe-sheet='exercise']");
      body?.insertAdjacentHTML("afterbegin", `<div class="ts-ednote"><p class="ts-ednote__label">${escape(spec.note.label)}</p><p class="ts-ednote__text">${escape(spec.note.text)}</p></div>`);
    }
    if (spec.changed) rowOf(spec.changed.slot)?.insertAdjacentHTML("afterend", `<p class="ts-edtag"><b>${escape(spec.changed.tag)}</b><s>${escape(spec.changed.was)}</s></p>`);
    const target = spec.changed || (spec.note && !spec.note.sheet ? spec.note : null);
    if (target) rowOf(target.slot)?.scrollIntoView({ block: "center" });
    if (wide) document.body.insertAdjacentHTML("beforeend", `<div class="ts-shell ts-shell--under">${rail}<section class="ts-pane ts-list">${spec.list || ""}</section><section class="ts-pane ts-main"></section></div>`);
    return;
  }

  for (const view of document.querySelectorAll("main > .view")) view.classList.remove("active");
  const show = spec.main ? "main" : "list";
  html.classList.toggle("ts-pushed", show === "main" && !spec.single || !!spec.bare);
  const foot = spec.foot ? `<div class="ts-foot-space"></div><div class="ts-foot${spec.footRow ? " ts-foot--row" : ""}">${spec.foot}</div>` : "";
  const section = document.createElement("section");
  section.className = "view active";
  section.id = "studio";
  section.innerHTML = `<div class="ts-shell${spec.single ? " ts-shell--single" : ""}${spec.bare ? " ts-shell--bare" : ""}" data-show="${show}">${rail}
    <section class="ts-pane ts-list">${spec.list || ""}</section>
    <section class="ts-pane ts-main"><div class="ts-main__inner">${spec.main || spec.placeholder || ""}${foot}</div></section></div>`;
  document.querySelector("main").append(section);
  const bar = section.querySelector(".ts-foot");
  if (bar) section.style.setProperty("--ts-foot-h", `${bar.getBoundingClientRect().height}px`);
  if (spec.dialog) {
    const dialog = document.querySelector("#importChoice");
    dialog.classList.add("ts-dialog");
    dialog.querySelector(".importchoice__title").textContent = spec.dialog.title;
    dialog.querySelector(".importchoice__body").textContent = spec.dialog.body;
    dialog.querySelector(".btnrow").innerHTML = spec.dialog.buttons;
    dialog.showModal();
    document.activeElement?.blur?.();
    dialog.scrollTop = 0;
  }
  window.scrollTo(0, 0);
  if (spec.scroll) { section.querySelector(spec.scroll)?.scrollIntoView({ block: "start" }); window.scrollBy(0, -64); }
}

/** Editor steps run against the real editor, as the catalog's own scenarios do. */
async function editorSteps(page, steps) {
  const idle = () => page.waitForSelector('#programEditor [data-role="editor"][data-layout="review"]:not([aria-busy="true"])', { timeout: 20000 });
  const openSheet = async () => {
    await page.locator('#programEditor [data-role="exercise-row"][data-id="seed-ex-9"]').click();
    await page.waitForSelector('#reviewSheet.is-open [data-pe-sheet="exercise"][data-id="seed-ex-9"]', { timeout: 20000 });
    await page.waitForTimeout(700);
  };
  for (const step of steps) {
    if (step === "day2") { await page.locator('#programEditor [data-role="day-tab"]').nth(1).click(); await idle(); }
    if (step === "sheet") await openSheet();
    if (step === "swap") {
      await openSheet();
      await page.locator('#reviewSheet [data-role="swap-open"]').click();
      await page.locator('#reviewSheet [data-role="swap-search"]').click();
      await page.waitForSelector("#exPickSheet.is-open", { timeout: 20000 });
      await page.fill("#exPickSearch", library.get(NEW_PRESS).name);
      // At 200% text on a small phone the picker's own search field and footer cover the row, so the row is activated directly.
      await page.locator(`#exPickList [data-pick="${NEW_PRESS}"]`).first().waitFor({ timeout: 20000 });
      await page.locator(`#exPickList [data-pick="${NEW_PRESS}"]`).first().evaluate((node) => node.click());
      await page.waitForSelector("#exPickSheet", { state: "hidden", timeout: 20000 });
      await idle();
      await page.waitForFunction(() => document.querySelector("#toast")?.classList.contains("hidden") !== false, undefined, { timeout: 20000 });
    }
  }
  await page.waitForTimeout(400);
}

const variants = [];
for (const width of [390, 320]) for (const text of ["normal", "text200"]) for (const lang of ["en", "pt"]) for (const theme of ["light", "dark"]) variants.push({ width, text, lang, theme });
for (const lang of ["en", "pt"]) for (const theme of ["light", "dark"]) variants.push({ width: 1280, height: 800, text: "normal", lang, theme });
// The narrowest laptop the layout serves; below 1024 the site falls back to the phone layout.
variants.push({ width: 1024, height: 768, text: "normal", lang: "en", theme: "light" }, { width: 1024, height: 768, text: "normal", lang: "pt", theme: "dark" });
const onlyText = arg("--text"), onlyWidth = arg("--width")?.split(",").map(Number);
const chosen = (quick ? variants.filter((v) => v.lang === "en" && v.theme === "light" && v.text === "normal") : variants)
  .filter((v) => (!onlyText || v.text === onlyText) && (!onlyWidth || onlyWidth.includes(v.width)));
const states = STATES.filter((s) => !only || only.includes(s.id));
// --sheets-only lays the sheets out again from the frames already in --out.
const jobs = process.argv.includes("--sheets-only") ? [] : states.flatMap((state) => chosen.map((v) => ({ state, ...v })));
const cells = [];
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
try {
  await inPool(jobs, 3, async (job) => {
    const t = translator(job.lang), d = demo(job.lang);
    const spec = job.state.build(t, d, { qr, names: names(job.lang) });
    spec.labels = { clients: t("studio.nav.clients"), programs: t("studio.nav.programs"), backup: t("studio.nav.backup"), name: t("studio.name"), local: t("studio.rail.local") };
    const base = spec.kind === "editor" ? "program/progression-editor" : "history/empty";
    // The editor frames show the demo program under its own name; everything else of the fixture is untouched.
    const seeded = appState(base, manifest.locales[job.lang].lang);
    const snapshot = spec.kind === "editor" ? { ...seeded, programMeta: { ...seeded.programMeta, name: d("program") } } : seeded;
    const opened = await openCatalogState(browser, base, job.width, job.lang, job.text, { theme: job.theme, snapshot, ...(job.height ? { height: job.height, safe: { top: 0, bottom: 0 } } : {}) });
    try {
      const { page } = opened;
      await page.addStyleTag({ content: css });
      if (spec.kind === "editor") await editorSteps(page, spec.steps);
      await page.evaluate(render, spec);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      const file = join(out, `${job.state.id}__${job.width}-${job.theme}-${job.lang}-${job.text}.png`);
      await page.screenshot({ path: file });
      cells.push({ state: job.state.id, title: job.state.title, slice: job.state.slice, width: job.width, theme: job.theme, lang: job.lang, text: job.text, file });
    } finally { await opened.context.close(); }
  });
} finally { await browser.close(); }
// The sheets are laid out from every frame in --out, so a partial run (--only, --text, --width) into the same
// directory refreshes its frames and rebuilds whole sheets.
const titles = new Map(STATES.map((s) => [s.id, s]));
const all = (await readdir(out)).filter((name) => name.endsWith(".png")).map((name) => {
  const [state, rest] = name.slice(0, -4).split("__"), [width, theme, lang, text] = rest.split("-");
  return titles.has(state) && (!only || only.includes(state)) ? { state, title: titles.get(state).title, slice: titles.get(state).slice, width: Number(width), theme, lang, text, file: join(out, name) } : null;
}).filter(Boolean);
await writeFile(join(out, "cells.json"), JSON.stringify(all, null, 1));
if (!quick) execFileSync("python3", [join(here, "contact-sheets.py"), join(out, "cells.json"), join(here, "sheets")], { stdio: "inherit" });
console.log(`${cells.length} frames in ${out}`);
