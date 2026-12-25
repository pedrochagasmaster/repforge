#!/usr/bin/env node
/** Focused Playwright checks for History indexing and operability. Requires the app HTTP server. */
import { pathToFileURL } from "url";
import { launchChromium } from "./browser.mjs";
import { installSeedProgram } from "./fixtures/seed-program.mjs";
import { openCatalogState } from "./fixtures/catalog-state.mjs";
import { metricLogRow } from "./fixtures/history-metric-rows.mjs";
import { STATE_KEY as KEY } from "./lib/storage-names.mjs";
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

async function waitForApp(page) {
  await page.waitForFunction(() => window.__repforgeBooted === true, undefined, { timeout: 15000 });
  await page.waitForFunction(
    () => typeof window.__repforgeStorage === "object" && typeof window.__repforgeStorage.flush === "function",
    { timeout: 15000 }
  );
  await page.evaluate(() => {
    const el = document.querySelector("#onboarding");
    window.closeFirstRun?.();
    if (el?.classList.contains("active") && typeof window.closeOnboarding === "function")
      window.closeOnboarding();
    const tour = document.querySelector("#tour");
    if (tour && !tour.classList.contains("hidden") && typeof window.closeTour === "function")
      window.closeTour();
  });
  await page.waitForFunction(() => typeof window.detectPRs === "function", { timeout: 10000 });
}

async function clearState(page) {
  await page.evaluate(async (k) => {
    localStorage.removeItem(k);
    await new Promise((res) => {
      const req = indexedDB.deleteDatabase("repforge");
      req.onsuccess = () => res();
      req.onerror = () => res();
      req.onblocked = () => res();
    });
  }, KEY);
}

const HISTORY_INDEX_SCRIPT = `(() => {
  function makeCountingLog(rows) {
    let revoked = false;
    let visits = 0;
    const target = rows;
    const proxy = new Proxy(target, {
      get(obj, prop, recv) {
        if (revoked) throw new Error("post-build source access: " + String(prop));
        if (prop === Symbol.iterator) {
          return function* () {
            for (let i = 0; i < obj.length; i++) {
              if (revoked) throw new Error("post-build iterator access");
              visits++;
              yield obj[i];
            }
          };
        }
        if (typeof prop === "string" && /^\\d+$/.test(prop)) {
          visits++;
          return obj[prop];
        }
        return Reflect.get(obj, prop, recv);
      },
    });
    return {
      proxy,
      visits: () => visits,
      revoke() { revoked = true; },
    };
  }
  function buildFixture() {
    const rows = [];
    const start = Date.UTC(2018, 0, 1);
    for (let i = 0; i < 5000; i++) {
      const d = new Date(start + i * 86400000);
      const date = d.toISOString().slice(0, 10);
      const created = date + "T12:00:00.000Z";
      const session = "sess-" + String(i).padStart(4, "0");
      const day = i % 3 === 0 ? "Push" : i % 3 === 1 ? "Day 1" : "Day 2";
      const loadA = 50 + Math.floor(i / 10);
      const lifts = [
        ["Alpha Press", "ex-alpha", loadA, "Chest"],
        ["Beta Row", "ex-beta", 40, "Mid/upper back"],
      ];
      for (const [name, id, load, primary] of lifts) {
        for (let set = 1; set <= 2; set++) {
          rows.push({
            session, date, day, name, exerciseId: id, set, load, reps: 8, rir: 1,
            notes: "", created, primary, secondary: "",
          });
        }
      }
    }
    return rows;
  }
  function summarize(index) {
    const sessions = index.sessions || [];
    const first = sessions[0], last = sessions[sessions.length - 1];
    const s0 = sessions.find((s) => s.session === "sess-0000");
    const s1 = sessions.find((s) => s.session === "sess-0001");
    const s10 = sessions.find((s) => s.session === "sess-0010");
    const jan = index.months && (index.months.get ? index.months.get("2018-01") : index.months["2018-01"]);
    const byDay = jan && (jan.byDay instanceof Map ? Object.fromEntries(jan.byDay) : jan.byDay);
    const table = index.tableRows || [];
    return {
      sessionCount: sessions.length,
      firstSession: first && first.session,
      lastSession: last && last.session,
      firstDate: first && first.date,
      lastDate: last && last.date,
      s0delta: s0 && s0.delta,
      s1delta: s1 && s1.delta,
      s10delta: s10 && s10.delta,
      s0search: s0 && s0.searchText,
      janSessions: jan && (jan.sessions.size != null ? jan.sessions.size : jan.sessions.length),
      janSets: jan && jan.sets,
      janPr1: !!(byDay && byDay[1] && byDay[1].pr),
      janPr2: !!(byDay && byDay[2] && byDay[2].pr),
      janPr11: !!(byDay && byDay[11] && byDay[11].pr),
      tableCount: table.length,
      tableFirst: table[0] && { session: table[0].session, name: table[0].name || table[0].exerciseId, set: table[0].set },
      ids: sessions.slice(0, 3).map((s) => s.session),
    };
  }
  return { makeCountingLog, buildFixture, summarize };
})()`;

export async function runHistoryIndexChecks(page, check = assert) {
  const hookReady = await page.evaluate(
    () =>
      !!(
        window.__repforgeHistory &&
        typeof window.__repforgeHistory.buildIndex === "function" &&
        typeof window.__repforgeHistory.indexFor === "function"
      )
  );
  check(hookReady, "window.__repforgeHistory exposes the pure index/search/render test seam", hookReady ? "" : "hook missing");
  if (!hookReady) return;

  const built = await page.evaluate((helperSrc) => {
    const helpers = eval(helperSrc);
    const rows = helpers.buildFixture();
    const counted = helpers.makeCountingLog(rows);
    const t0 = performance.now();
    const index = window.__repforgeHistory.buildIndex(counted.proxy);
    const buildMs = performance.now() - t0;
    counted.revoke();
    const H = window.__repforgeHistory;
    const qPush = H.searchIndex(index, "push");
    const qAlpha = H.searchIndex(index, "alpha");
    const qDay2 = H.searchIndex(index, "day 2");
    const qNone = H.searchIndex(index, "nomatchxyz");
    const qBeta = H.searchIndex(index, "beta row");
    const afterSearchVisits = counted.visits();
    return {
      visits: counted.visits(),
      afterSearchVisits,
      buildMs,
      summary: helpers.summarize(index),
      search: {
        push: qPush.length,
        alpha: qAlpha.length,
        day2: qDay2.length,
        none: qNone.length,
        beta: qBeta.length,
      },
    };
  }, HISTORY_INDEX_SCRIPT);

  console.log(`    History index build ${built.buildMs.toFixed(1)}ms, source visits ${built.visits}`);
  check(
    built.visits === 20000,
    "buildHistoryIndex consumes exactly 20,000 source rows (one visit per row)",
    `visits=${built.visits}`
  );
  check(
    built.summary.sessionCount === 5000 &&
      built.summary.firstSession === "sess-4999" &&
      built.summary.lastSession === "sess-0000",
    "History index session ordering is newest date/created first",
    JSON.stringify({
      count: built.summary.sessionCount,
      first: built.summary.firstSession,
      last: built.summary.lastSession,
    })
  );
  check(
    built.summary.s0delta &&
      built.summary.s0delta.new === 2 &&
      built.summary.s0delta.improved === 0 &&
      built.summary.s0delta.flat === 0,
    "Oldest session precomputes two new-lift deltas",
    JSON.stringify(built.summary.s0delta)
  );
  check(
    built.summary.s1delta && built.summary.s1delta.flat === 2 && built.summary.s1delta.new === 0,
    "Next session precomputes two flat predecessor comparisons",
    JSON.stringify(built.summary.s1delta)
  );
  check(
    built.summary.s10delta &&
      built.summary.s10delta.improved === 1 &&
      built.summary.s10delta.flat === 1,
    "Load-increase session precomputes one improved and one flat delta",
    JSON.stringify(built.summary.s10delta)
  );
  check(
    typeof built.summary.s0search === "string" &&
      built.summary.s0search.includes("push") &&
      built.summary.s0search.includes("alpha press"),
    "Session search text includes day and displayed exercise names",
    built.summary.s0search
  );
  check(
    built.summary.janSessions === 31 &&
      built.summary.janSets === 124 &&
      built.summary.janPr1 === true &&
      built.summary.janPr2 === false &&
      built.summary.janPr11 === true,
    "Month grouping and calendar PR marks come from indexed rows",
    JSON.stringify({
      sessions: built.summary.janSessions,
      sets: built.summary.janSets,
      pr1: built.summary.janPr1,
      pr2: built.summary.janPr2,
      pr11: built.summary.janPr11,
    })
  );
  check(
    built.summary.tableCount === 20000 &&
      built.summary.tableFirst &&
      built.summary.tableFirst.session === "sess-4999",
    "Every-set table ordering is date desc from the indexed rows",
    JSON.stringify(built.summary.tableFirst) + ` count=${built.summary.tableCount}`
  );
  check(
    built.search.push === 1667 &&
      built.search.alpha === 5000 &&
      built.search.day2 === 1666 &&
      built.search.none === 0 &&
      built.search.beta === 5000 &&
      built.afterSearchVisits === 20000,
    "Five search queries use indexed search text, not the source iterable",
    JSON.stringify({ ...built.search, afterSearchVisits: built.afterSearchVisits })
  );

  const rendered = await page.evaluate((helperSrc) => {
    const helpers = eval(helperSrc);
    const rows = helpers.buildFixture();
    const counted = helpers.makeCountingLog(rows);
    const H = window.__repforgeHistory;
    H.diagnostics.reset();
    H.diagnostics.onBuilt = () => counted.revoke();
    const originalLog = state.log;
    const t0 = performance.now();
    let threw = false;
    let throwMsg = "";
    try {
      H.renderWithSource(counted.proxy);
    } catch (e) {
      threw = true;
      throwMsg = String(e && e.message || e);
    }
    const renderMs = performance.now() - t0;
    const articles = [...document.querySelectorAll("#sessions article.session, #sessions .session[data-sess]")];
    const toggles = [...document.querySelectorAll("#sessions .session__open")];
    const editIds = [...document.querySelectorAll("#sessions [data-edit]")].map((b) => b.getAttribute("data-edit"));
    // Deleting a session is not a feed control: it lives inside the session the
    // row opens, so a plain render carries no destructive target at all.
    const delIds = [...document.querySelectorAll("#sessions [data-del]")].map((b) => b.getAttribute("data-del"));
    const qPush = H.searchIndex(H.diagnostics.last, "push").length;
    const result = {
      threw,
      throwMsg,
      renderMs,
      visits: counted.visits(),
      builds: H.diagnostics.builds,
      sourceUntouched: state.log === originalLog,
      articleCount: articles.length,
      firstSess: articles[0] && articles[0].getAttribute("data-sess"),
      lastSess: articles.at(-1) && articles.at(-1).getAttribute("data-sess"),
      toggleCount: toggles.length,
      editIds: editIds.slice(0, 3),
      delIds: delIds.slice(0, 3),
      qPush,
      summary: helpers.summarize(H.diagnostics.last),
    };
    H.diagnostics.disable();
    return result;
  }, HISTORY_INDEX_SCRIPT);

  console.log(`    History renderWithSource ${rendered.renderMs.toFixed(1)}ms, visits ${rendered.visits}`);
  check(!rendered.threw, "renderWithSource does not throw after index construction", rendered.throwMsg);
  check(rendered.builds === 1, "renderWithSource performs one index build", `builds=${rendered.builds}`);
  check(
    rendered.visits === 20000,
    "renderWithSource consumes exactly 20,000 source rows",
    `visits=${rendered.visits}`
  );
  check(
    rendered.sourceUntouched === true,
    "renderWithSource never replaces the live state.log on success",
    String(rendered.sourceUntouched)
  );
  check(
    rendered.summary.sessionCount === 5000 &&
      rendered.summary.firstSession === "sess-4999" &&
      rendered.summary.s10delta &&
      rendered.summary.s10delta.improved === 1 &&
      rendered.qPush === 1667 &&
      rendered.editIds[0] === "sess-4999" &&
      rendered.delIds.length === 0,
    "renderWithSource yields the same ordering, deltas, search, and session identities",
    JSON.stringify({
      first: rendered.summary.firstSession,
      delta: rendered.summary.s10delta,
      qPush: rendered.qPush,
      edit: rendered.editIds[0],
      del: rendered.delIds.length,
    })
  );

  // What a session is *called* in History is immutable — it is what was
  // performed. Renaming the movement in the program only widens what finds the
  // session, and only for rows that carry movement identity: a row linked to
  // the slot alone must never inherit the slot's current name.
  const cached = await page.evaluate(() => {
    const H = window.__repforgeHistory;
    const exercise = state.program[0];
    const rows = [
      { session: "cache-a", date: "2026-01-01", day: exercise.day, exerciseId: exercise.id, name: "Historical name", performedName: "Historical name", performedLibraryId: exercise.libraryId, performedMovementId: exercise.movementId, set: 1, load: 10, reps: 8, rir: 1, created: "2026-01-01T12:00:00.000Z" },
      { session: "cache-b", date: "2026-01-02", day: exercise.day, exerciseId: exercise.id, name: "Slot only name", set: 1, load: 10, reps: 8, rir: 1, created: "2026-01-02T12:00:00.000Z" },
    ];
    H.diagnostics.reset();
    const first = H.indexFor(rows);
    const second = H.indexFor(rows);
    const renamed = "ZZZ Memo Renamed Lift";
    const originalProgram = state.program;
    state.program = state.program.map((entry) =>
      entry.id === exercise.id ? { ...entry, name: renamed } : entry
    );
    const afterProgramChange = H.indexFor(rows);
    const renamedHits = H.searchIndex(afterProgramChange, renamed).map((s) => s.session);
    const result = {
      same: first === second,
      rebuilt: afterProgramChange !== first,
      renamedMatches: renamedHits.length,
      aliasedSession: renamedHits[0] || null,
      performedStillMatches: H.searchIndex(afterProgramChange, "Historical name").length,
      slotOnlyStillMatches: H.searchIndex(afterProgramChange, "Slot only name").length,
      staleMatches: H.searchIndex(afterProgramChange, exercise.name).length,
      builds: H.diagnostics.builds,
    };
    state.program = originalProgram;
    H.diagnostics.disable();
    return result;
  });
  check(
    cached.same &&
      cached.rebuilt &&
      cached.renamedMatches === 1 &&
      cached.aliasedSession === "cache-a" &&
      cached.performedStillMatches === 1 &&
      cached.slotOnlyStillMatches === 1 &&
      cached.staleMatches === 0 &&
      cached.builds === 2,
    "History index memoizes by log and program identity, aliasing renames only through movement identity",
    JSON.stringify(cached)
  );

  const replaced = await page.evaluate(() => {
    const H = window.__repforgeHistory;
    const exercise = state.program[0];
    const rows = [
      { session: "replaced-a", date: "2026-01-03", day: exercise.day, exerciseId: exercise.id, name: "Historical name", performedName: "Historical name", performedLibraryId: exercise.libraryId, performedMovementId: exercise.movementId, set: 1, load: 10, reps: 8, rir: 1, created: "2026-01-03T12:00:00.000Z" },
    ];
    const successor = "ZZZ Successor Movement";
    const originalProgram = state.program;
    // What replaceExercise does to the slot: same structural id, brand new
    // movement identity. The old rows belong to the movement, not the slot.
    state.program = state.program.map((entry) =>
      entry.id === exercise.id
        ? { ...entry, name: successor, libraryId: undefined, movementId: "successor-movement" }
        : entry
    );
    const index = H.buildIndex(rows);
    const result = {
      successorMatches: H.searchIndex(index, successor).length,
      performedMatches: H.searchIndex(index, "Historical name").length,
      displayedName: index.sessions[0].rows[0].name,
    };
    state.program = originalProgram;
    return result;
  });
  check(
    replaced.successorMatches === 0 &&
      replaced.performedMatches === 1 &&
      replaced.displayedName === "Historical name",
    "A replaced slot never lends its new movement's name to the previous movement's sessions",
    JSON.stringify(replaced)
  );

  const errored = await page.evaluate((helperSrc) => {
    const helpers = eval(helperSrc);
    const rows = helpers.buildFixture();
    const counted = helpers.makeCountingLog(rows);
    const H = window.__repforgeHistory;
    H.diagnostics.reset();
    const originalLog = state.log;
    H.diagnostics.onBuilt = () => {
      counted.revoke();
      throw new Error("injected-index-error");
    };
    let threw = false;
    try {
      H.renderWithSource(counted.proxy);
    } catch (e) {
      threw = String(e && e.message || e).includes("injected-index-error");
    }
    const result = { threw, sourceUntouched: state.log === originalLog, visits: counted.visits() };
    H.diagnostics.disable();
    return result;
  }, HISTORY_INDEX_SCRIPT);
  check(errored.threw, "injected renderWithSource error still surfaces", JSON.stringify(errored));
  check(
    errored.sourceUntouched === true,
    "renderWithSource never replaces the live state.log when index construction throws",
    String(errored.sourceUntouched)
  );
}

export async function runHistoryOperabilityChecks(page, check = assert) {
  const state = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), KEY);
  if (!state?.program?.length) {
    check(false, "History operability has a program to attach sessions to", "no program");
    return;
  }
  const day1 = state.program.find((e) => e.day === "Day 1") || state.program[0];
  const day2 = state.program.find((e) => e.day === "Day 2") || state.program[1] || day1;
  // A lift the current program no longer names: its rows keep the name it was performed under.
  const former = state.program.find((e) => e.day === "Day 3") || state.program.at(-1);
  // Saved rows in the shape a finished DraftV2 workout commits (metric composition and values).
  // Nothing saved yet: one note says where sessions come from, and the list's tools have nothing to act on.
  await seedDurableState(page, { ...state, log: [] });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await page.evaluate(() => {
    document.body.classList.remove("is-settings", "is-exercise", "is-onboarding");
    document.querySelector('nav button[data-view="history"]')?.click();
  });
  await page.waitForSelector('#history.view.active #sessions [data-hist-empty="none"]', { timeout: 5000 });
  const empty = await page.evaluate(() => {
    const shown = (sel) => { const el = document.querySelector(sel); return !!el && el.getClientRects().length > 0; };
    return {
      title: document.querySelector('[data-hist-empty="none"] h3')?.textContent.trim() || "",
      want: window.RepForgeI18n?.t?.("history.empty.title") || "",
      body: document.querySelector('[data-hist-empty="none"] p')?.textContent.trim() || "",
      tools: ["#historySearchBtn", "#historyCalBtn", "#historyExportBtn", "#history details.advanced", "#historyFreq"].filter(shown),
    };
  });
  check(!!empty.title && empty.title === empty.want && empty.body.length > 0,
    "With nothing saved, History shows a titled note saying where sessions come from", JSON.stringify(empty));
  check(empty.tools.length === 0,
    "With nothing saved, search, the calendar, Every set, Export and the frequency counts are not drawn", JSON.stringify(empty));

  const log = [
    metricLogRow(state.programMeta, day1, { session: "ui-a", date: "2026-03-03", set: 1, load: 80, reps: 8, rir: 1 }),
    metricLogRow(state.programMeta, day2, { session: "ui-b", date: "2026-03-02", set: 1, load: 60, reps: 10, rir: 2 }),
    metricLogRow(state.programMeta, former, { session: "ui-c", date: "2026-03-01", day: "Push", set: 1, load: 40, reps: 12, rir: 1,
      extra: { name: "Unique Lift Zeta", performedName: "Unique Lift Zeta", exerciseId: "ex-zeta" } }),
  ];
  await seedDurableState(page, { ...state, log });
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForApp(page);
  await page.evaluate(() => {
    document.body.classList.remove("is-settings", "is-exercise", "is-onboarding");
    document.querySelector('nav button[data-view="history"]')?.click();
  });
  await page.waitForSelector("#history.view.active", { timeout: 5000 });

  const initialCount = await page.locator("#sessions article.session, #sessions .session[data-sess]").count();
  check(initialCount === 3, "History lists three seeded sessions", `count=${initialCount}`);

  const searchBtn = page.locator("#historySearchBtn");
  check(
    (await searchBtn.getAttribute("aria-controls")) === "historySearchWrap",
    "Search button has aria-controls pointing at the search wrap",
    await searchBtn.getAttribute("aria-controls")
  );

  await searchBtn.click();
  await page.waitForSelector("#historySearchWrap:not(.hidden)", { timeout: 3000 });
  check(
    (await searchBtn.getAttribute("aria-expanded")) === "true",
    "Opening search sets aria-expanded true",
    await searchBtn.getAttribute("aria-expanded")
  );
  const searchAria = await page.locator("#historySearch").getAttribute("aria-label");
  check(!!searchAria && searchAria.trim().length > 0, "Search input has a translated accessible name", searchAria);

  await page.fill("#historySearch", day1.day);
  await page.waitForFunction(() => document.querySelectorAll("#sessions article.session, #sessions .session[data-sess]").length < 3, undefined, { timeout: 3000 }).catch(() => {});
  const byDay = await page.locator("#sessions article.session, #sessions .session[data-sess]").count();
  check(byDay >= 1 && byDay < 3, "Search by day filters sessions", `visible=${byDay}`);
  const searchFocus = await page.evaluate(() => {
    const input = document.querySelector("#historySearch");
    return {
      active: document.activeElement?.id || document.activeElement?.tagName,
      current: document.activeElement === input,
      connected: !!document.activeElement?.isConnected,
    };
  });
  check(
    searchFocus.current && searchFocus.connected,
    "History search rerender keeps focus on the live search input",
    JSON.stringify(searchFocus)
  );

  await page.fill("#historySearch", "Unique Lift Zeta");
  await page.waitForFunction(() => document.querySelectorAll('#sessions [data-sess="ui-c"]').length === 1
    && document.querySelectorAll("#sessions article.session, #sessions .session[data-sess]").length === 1, undefined, { timeout: 3000 }).catch(() => {});
  const byName = await page.evaluate(() =>
    [...document.querySelectorAll("#sessions article.session, #sessions .session[data-sess]")].map((el) =>
      el.getAttribute("data-sess")
    )
  );
  check(byName.length === 1 && byName[0] === "ui-c", "Search by exercise name keeps the matching session", JSON.stringify(byName));

  await page.fill("#historySearch", "zzzz-no-session");
  await page.waitForSelector('[data-hist-empty="nomatch"]', { timeout: 3000 });
  const noMatch = await page.locator('[data-hist-empty="nomatch"]').textContent();
  const emptyFirst = await page.evaluate(() => window.RepForgeI18n?.t?.("history.empty.title"));
  const emptyNone = await page.evaluate(() => window.RepForgeI18n?.t?.("history.empty.no_match"));
  check(
    !!noMatch && noMatch.trim() === (emptyNone || "").trim() && noMatch.trim() !== (emptyFirst || "").trim(),
    "No-match copy is distinct from the first-run empty state",
    `shown=${noMatch} none=${emptyNone} first=${emptyFirst}`
  );

  await searchBtn.click();
  const stayedOpen = await page.evaluate(() => !document.querySelector("#historySearchWrap")?.classList.contains("hidden"));
  check(stayedOpen, "Search cannot collapse while the query is non-empty", `open=${stayedOpen}`);

  const clearVisible = await page.locator("#historySearchClear").isVisible();
  check(clearVisible, "Clear search action is visible", `visible=${clearVisible}`);
  await page.click("#historySearchClear");
  await page.waitForFunction(() => document.querySelector("#historySearch")?.value === ""
    && document.querySelectorAll("#sessions article.session, #sessions .session[data-sess]").length === 3, undefined, { timeout: 3000 }).catch(() => {});
  const afterClear = await page.locator("#sessions article.session, #sessions .session[data-sess]").count();
  const queryEmpty = await page.locator("#historySearch").inputValue();
  check(afterClear === 3 && queryEmpty === "", "Clear empties the query and rerenders all sessions", `count=${afterClear} q=${queryEmpty}`);

  const wrapHidden = await page.evaluate(() => document.querySelector("#historySearchWrap")?.classList.contains("hidden"));
  if (!wrapHidden) {
    await searchBtn.click();
  }
  const collapsed = await page.evaluate(() => document.querySelector("#historySearchWrap")?.classList.contains("hidden"));
  check(collapsed, "Empty search may collapse after Clear", `hidden=${collapsed}`);

  // The feed is a list of records, not a list of disclosures. A row used to
  // expand to reveal a single link into the session, and its panel was drawn
  // whether the row was open or not, because `display:flex` outranks `hidden`.
  const feed = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#sessions [data-sess]")];
    const leaked = [...document.querySelectorAll("#sessions [hidden]")]
      .filter((el) => getComputedStyle(el).display !== "none")
      .map((el) => el.className);
    const row = document.querySelector("#sessions [data-sess='ui-a']");
    const controls = [...(row?.querySelectorAll("button") || [])];
    return {
      rows: rows.length,
      disclosures: document.querySelectorAll("#sessions [aria-expanded], #sessions [aria-controls]").length,
      leaked,
      controlsPerRow: controls.length,
      controlClass: controls[0]?.className || "",
      name: controls[0]?.getAttribute("aria-label") || "",
      opensSession: controls[0]?.getAttribute("data-edit") || "",
    };
  });
  check(feed.rows === 3, "the feed lists every session", `rows=${feed.rows}`);
  check(feed.disclosures === 0, "no row claims to be a disclosure", `found=${feed.disclosures}`);
  check(
    feed.leaked.length === 0,
    "nothing inside the feed carries hidden while still being drawn",
    JSON.stringify(feed.leaked)
  );
  check(
    feed.controlsPerRow === 1 && feed.controlClass === "session__open" && feed.opensSession === "ui-a",
    "one control per row, and it is the way into that session",
    JSON.stringify(feed)
  );
  check(/session/i.test(feed.name), "the row names what it opens", feed.name);
  // Owner rule: History says what a session was, never how much it weighed.
  const rowsRead = await page.evaluate(() => [...document.querySelectorAll("#sessions .session__open")].map((b) => b.textContent));
  check(rowsRead.every((text) => !/\d\s*(kg|lb)\b/i.test(text)) && rowsRead.every((text) => /\d/.test(text)),
    "a session row shows its set count and no weight total", JSON.stringify(rowsRead));
  const exportRow = await page.evaluate(() => {
    const b = document.querySelector("#historyExportBtn");
    return { text: b?.textContent.trim() || "", inBar: !!b?.closest(".pagehead"), drawn: !!b && b.getClientRects().length > 0 };
  });
  check(exportRow.drawn && !exportRow.inBar && exportRow.text.length > 0,
    "Export CSV is a labelled row at the end of the list, not a bar icon", JSON.stringify(exportRow));

  const openRow = page.locator("#sessions [data-sess='ui-a'] .session__open");
  await openRow.focus();
  await page.keyboard.press("Enter");
  const reading = await page.locator('.session--read[data-reading="ui-a"]').count();
  check(reading === 1, "Enter on the row opens its read view first", `readers=${reading}`);
  const readEdit = await page.locator('[data-history-edit="ui-a"]').count();
  const readerDelete = await page.locator('.session--read[data-reading="ui-a"] [data-del="ui-a"]').count();
  check(readEdit === 1 && readerDelete === 1, "The read view owns explicit Edit and Delete actions", `edit=${readEdit} delete=${readerDelete}`);
  await page.click('[data-history-edit="ui-a"]');
  const editing = await page.locator('.session--edit[data-editing="ui-a"]').count();
  check(editing === 1, "Edit enters a separate working state", `editors=${editing}`);
  await page.click("[data-edcancel]");
  const backToRead = await page.evaluate(() => ({
    rows: document.querySelectorAll("#sessions [data-sess]").length,
    editors: document.querySelectorAll(".session--edit").length,
    readers: document.querySelectorAll(".session--read").length,
  }));
  check(
    backToRead.rows === 1 && backToRead.readers === 1 && backToRead.editors === 0,
    "Cancel returns the exact read view without a durable edit",
    JSON.stringify(backToRead)
  );
  await page.click("[data-history-back]");

  await page.locator("#sessions [data-sess='ui-b'] .session__open").press(" ");
  await page.click('[data-history-edit="ui-b"]');
  await page.click('[data-edcancel]');
  await page.click('[data-reading="ui-b"] [data-del="ui-b"]');
  await page.click('[data-history-delete-confirm="ui-b"]');
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem("repforge_v1") || "{}").log?.some((row) => row.session === "ui-b"));
  // The durable delete lands first; the confirmation then gives way to the feed.
  await page.waitForFunction(() => !document.querySelector("#sessions .session--delete") &&
    document.querySelectorAll("#sessions [data-sess]").length > 0, undefined, { timeout: 5000 });
  const remaining = await page.evaluate(() =>
    [...document.querySelectorAll("#sessions [data-sess]")].map((el) => el.getAttribute("data-sess"))
  );
  check(!remaining.includes("ui-b") && remaining.includes("ui-a"), "Delete removes only the targeted session", JSON.stringify(remaining));
}

/**
 * R7 V-11: the History page head at double-size text in Portuguese on a 390px phone. The title is a word wider than the
 * room the three actions leave it, so it must take its own row above them instead of drawing under the search button.
 */
async function runHistoryHeadAtLargeText(browser) {
  console.log("\nHistory head at 390px PT 200%");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await clearState(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await installSeedProgram(page, { key: KEY, waitFor: waitForApp });
    // One saved session, so the bar carries its search and calendar actions.
    const seeded = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
    await seedDurableState(page, { ...seeded, settings: { ...(seeded.settings || {}), lang: "pt" },
      log: [metricLogRow(seeded.programMeta, seeded.program[0], { session: "head-a", date: "2026-03-03", set: 1, load: 80, reps: 8, rir: 1 })] });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; document.querySelector('nav [data-view="history"]').click(); });
    await page.waitForSelector("#history.active .page-title");
    await page.evaluate(async () => {
      await document.fonts?.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const animations = document.documentElement.getAnimations({ subtree: true })
        .filter((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime));
      await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
    });
    const m = await page.evaluate(() => {
      const title = document.querySelector("#history .page-title"), range = document.createRange();
      range.selectNodeContents(title);
      const text = [...range.getClientRects()].filter((r) => r.width > 0);
      const actions = [...document.querySelectorAll("#history .pagehead__actions .icon-btn")].filter((b) => b.getClientRects().length).map((b) => ({ id: b.id, box: b.getBoundingClientRect() }));
      const hits = actions.filter(({ box }) => text.some((r) => Math.min(r.right, box.right) - Math.max(r.left, box.left) > 1 && Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) > 1)).map((a) => a.id);
      const column = title.closest(".pagehead__titles").getBoundingClientRect();
      return { lang: document.documentElement.lang, text: title.textContent.trim(), hits, spills: text.some((r) => r.right > column.right + 1 || r.left < column.left - 1),
        wide: document.documentElement.scrollWidth > innerWidth, actions: actions.length };
    });
    assert(m.lang === "pt-BR" && m.actions === 2, "the History head is drawn in Portuguese with its two actions", JSON.stringify(m));
    assert(m.hits.length === 0, "the History title does not overlap the search or calendar button", JSON.stringify(m));
    assert(!m.spills, "the History title stays inside its own column", JSON.stringify(m));
    assert(!m.wide, "the History head does not scroll the page sideways", JSON.stringify(m));
  } finally {
    await context.close();
  }
}

/**
 * R7 V-14: counts take their singular form. The month heading and the calendar subtitle read "1 session · 1 set" /
 * "1 sessão · 1 série" for one and "2 sessions · 2 sets" / "2 sessões · 2 séries" for two, in both languages, and the count
 * catalog (`count.*`, `<key>_one`) answers for exactly 1.
 */
export async function runCountFormChecks(page, check = assert) {
  const expected = {
    en: { one: "1 session · 1 set", two: "2 sessions · 2 sets", exercise: ["1 exercise", "2 exercises"], added: ["1 exercise added.", "2 exercises added."], days: ["1 day per week", "2 days per week"] },
    pt: { one: "1 sessão · 1 série", two: "2 sessões · 2 séries", exercise: ["1 exercício", "2 exercícios"], added: ["1 exercício adicionado.", "2 exercícios adicionados."], days: ["1 dia por semana", "2 dias por semana"] },
  };
  for (const lang of ["en", "pt"]) {
    const read = await page.evaluate((language) => {
      window.RepForgeI18n.setLang(language);
      const row = (session, date, set) => ({ session, date, day: "Push", name: "Alpha Press", exerciseId: "ex-alpha", set, load: 60, reps: 8, rir: 1,
        notes: "", created: `${date}T12:00:00.000Z`, primary: "Chest", secondary: "" });
      // March 2026: one session with one set. April 2026: two sessions with one set each.
      window.__repforgeHistory.renderWithSource([row("c-1", "2026-03-10", 1), row("c-2", "2026-04-07", 1), row("c-3", "2026-04-14", 1)]);
      const t = (key, vars) => window.RepForgeI18n.t(key, vars);
      return {
        months: [...document.querySelectorAll("#sessions .hist-month")].map((heading) => heading.querySelector("span")?.textContent.trim()),
        exercise: [1, 2].map((n) => t(n === 1 ? "today.exercise_count_one" : "today.exercise_count", { n })),
        added: [1, 2].map((n) => t(n === 1 ? "toast.exercises_added_one" : "toast.exercises_added", { n })),
        days: [1, 2].map((n) => t(n === 1 ? "program.days_per_week_one" : "program.days_per_week", { n })),
      };
    }, lang);
    const want = expected[lang];
    check(read.months.includes(want.one), `[${lang}] a month with one session and one set reads "${want.one}"`, JSON.stringify(read.months));
    check(read.months.includes(want.two), `[${lang}] a month with two sessions and two sets reads "${want.two}"`, JSON.stringify(read.months));
    check(!read.months.some((text) => /\b1 (sessions|sessões|sets|séries)\b/.test(text)), `[${lang}] no month heading reads a plural for one`, JSON.stringify(read.months));
    check(JSON.stringify(read.exercise) === JSON.stringify(want.exercise), `[${lang}] exercise counts: ${want.exercise.join(" / ")}`, JSON.stringify(read.exercise));
    check(JSON.stringify(read.added) === JSON.stringify(want.added), `[${lang}] added-exercise toast: ${want.added.join(" / ")}`, JSON.stringify(read.added));
    check(JSON.stringify(read.days) === JSON.stringify(want.days), `[${lang}] days per week: ${want.days.join(" / ")}`, JSON.stringify(read.days));
  }
  await page.evaluate(() => window.RepForgeI18n.setLang("en"));
}

/**
 * #524: "Every set" on a phone. A mixed log (a flat row, a warm-up, per-side source metrics, long names, a session from
 * another year) opened under the disclosure at 320/390/430px, 100% and 200% text, EN and PT: one readable line per set
 * under its session's head, every set present with its figures, nothing wider than the column, no word or date broken
 * into pieces, and no row absurdly tall.
 */
/**
 * A History session page is a pushed page: it holds one browser history entry, so the browser's Back (Android back,
 * Safari's back button) closes it to the list instead of leaving the app.
 */
async function runSessionPageBackChecks(browser) {
  console.log("\nHistory session page holds a Back entry");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await clearState(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await installSeedProgram(page, { key: KEY, waitFor: waitForApp });
    const state = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), KEY);
    const day1 = state.program.find((e) => e.day === "Day 1") || state.program[0];
    // Six sets, so at 200% text the page is taller than the phone whatever the layout and Delete starts below the fold.
    await seedDurableState(page, { ...state, log: [1, 2, 3, 4, 5, 6].map((set) =>
      metricLogRow(state.programMeta, day1, { session: "back-a", date: "2026-03-03", set, load: 80, reps: 8, rir: 1 })) });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    await page.evaluate(() => document.querySelector('nav button[data-view="history"]')?.click());
    await page.waitForSelector("#history.view.active #sessions .session__open", { timeout: 5000 });
    await page.locator("#sessions .session__open").first().click();
    await page.waitForSelector("#history.is-session-page", { timeout: 5000 });
    await page.waitForFunction(() => !document.body.classList.contains("is-pushing"), undefined, { timeout: 5000 });
    const entry = await page.evaluate(() => history.state?.tauriferRoute?.view ?? null);
    assert(entry === "history", "opening a session pushes its history entry", `state=${entry}`);
    if (entry === "history") {
      await page.goBack({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => !document.querySelector("#history")?.classList.contains("is-session-page"), undefined, { timeout: 5000 }).catch(() => {});
      const after = await page.evaluate(() => ({
        session: document.querySelector("#history")?.classList.contains("is-session-page") ?? null,
        list: !!document.querySelector("#sessions .session__open"),
      }));
      assert(after.session === false && after.list, "browser Back closes the session page to the list", JSON.stringify(after));
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
      await page.locator("#sessions .session__open").first().click();
      await page.waitForFunction(() => history.state?.tauriferRoute?.view === "history"
        && !document.body.classList.contains("is-pushing"));
      await page.locator("[data-del]").scrollIntoViewIfNeeded();
      const sessionScroll = await page.evaluate(() => scrollY);
      assert(sessionScroll > 0, "200% text scrolls the session before Delete", `scrollY=${sessionScroll}`);
      await page.locator("[data-del]").click();
      await page.waitForSelector("[data-history-delete-confirm]");
      // Let the nested History route observer settle before the browser traversal.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.waitForFunction(() => !document.body.classList.contains("is-pushing"));
      const confirmationScroll = await page.evaluate(() => scrollY);
      assert(confirmationScroll === 0, "delete confirmation opens at the top at 200% text", `scrollY=${confirmationScroll}`);
      const deleteEntry = await page.evaluate(() => history.state?.tauriferRoute?.view ?? null);
      assert(deleteEntry === "history", "delete confirmation retains the session's Back entry", `state=${deleteEntry}`);
      await page.goBack({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => !!document.querySelector("#sessions .session__open")
        && !document.querySelector("[data-history-delete-confirm]"), undefined, { timeout: 5000 }).catch(() => {});
      const deleteBack = await page.evaluate(() => ({ url: location.href,
        list: !!document.querySelector("#sessions .session__open"),
        confirming: !!document.querySelector("[data-history-delete-confirm]"),
        route: history.state?.tauriferRoute ?? null }));
      assert(deleteBack.list && !deleteBack.confirming && deleteBack.route === null,
        "Back from delete confirmation returns within History in one traversal", JSON.stringify(deleteBack));
    } else {
      assert(false, "browser Back closes the session page to the list", "no history entry to go back to");
    }
  } finally {
    await context.close();
  }
}

async function runEverySetChecks(browser) {
  console.log("\nEvery set on a phone (#524)");
  const rows = [
    { session: "es-1", date: "2026-10-26", day: "Workout A", name: "Standing dumbbell lateral raise", exerciseId: "ex-lat", set: 1, load: 14, reps: 12, rir: 1,
      notes: "", created: "2026-10-26T12:10:00.000Z", primary: "Shoulders", secondary: "" },
    { session: "es-1", date: "2026-10-26", day: "Workout A", name: "Barbell bench press", exerciseId: "ex-bench", set: 1, load: 40, reps: 10, rir: null, warmup: true,
      notes: "", created: "2026-10-26T12:00:00.000Z", primary: "Chest", secondary: "" },
    { session: "es-0", date: "2025-12-30", day: "Upper body and conditioning", name: "Single-arm dumbbell row on an incline bench with a pause at the top", exerciseId: "ex-row", set: 2,
      load: 14, reps: 7, rir: 2, notes: "", created: "2025-12-30T12:00:00.000Z", primary: "Back", secondary: "",
      metricType: "source_metrics@1", metricIds: ["m-reps-side", "m-load-side"],
      metricDefinitions: [{ id: "m-reps-side", semantic: "repsPerSide", unit: "reps" }, { id: "m-load-side", semantic: "loadPerSideKg", unit: "kg" }],
      metricValues: [{ metricId: "m-reps-side", value: 7, unit: "reps" }, { metricId: "m-load-side", value: 14, unit: "kg" }] },
  ];
  const expected = { en: ["Set 1", "Warm-up 1", "Set 2", "Reps per side: 7", "Load per side: 14 kg", "Reps left 2"], pt: ["Série 1", "Aquecimento 1", "Série 2", "Reps sobrando 2"] };
  for (const lang of ["en", "pt"]) for (const width of [320, 390, 430]) for (const scale of [1, 2]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: "block" });
    try {
      const page = await context.newPage();
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await clearState(page);
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForApp(page);
      await installSeedProgram(page, { key: KEY, waitFor: waitForApp });
      const m = await page.evaluate(async ({ rows, lang, scale }) => {
        window.RepForgeI18n.setLang(lang);
        document.documentElement.style.fontSize = scale === 1 ? "" : `${scale * 100}%`;
        document.querySelector('nav [data-view="history"]').click();
        await document.fonts?.ready;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        window.__repforgeHistory.renderWithSource(rows);
        const details = document.querySelector("#historyTable").closest("details");
        details.open = true;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const column = document.querySelector("#historyTable").getBoundingClientRect();
        /** Line breaks inside an element's text that do not fall at a space or a hyphen. */
        const brokenWords = (el) => {
          const text = el.textContent, node = el.firstChild, out = [];
          if (!node || node.nodeType !== 3) return out;
          let top = null;
          for (let i = 0; i < text.length; i++) {
            const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
            const rect = range.getClientRects()[0]; if (!rect) continue;
            if (top !== null && rect.top > top + 2 && !/[\s-]/.test(text[i - 1]) && !/\s/.test(text[i])) out.push(text.slice(Math.max(0, i - 4), i + 4));
            top = rect.top;
          }
          return out;
        };
        const lines = [...document.querySelectorAll(".everyset__row")].map((row) => {
          const r = row.getBoundingClientRect(), lh = parseFloat(getComputedStyle(row.querySelector(".everyset__ex")).lineHeight);
          const perLine = [...row.children].map((c) => c.textContent.length / Math.max(1, Math.round(c.getBoundingClientRect().height / parseFloat(getComputedStyle(c).lineHeight))));
          return { text: row.textContent, height: r.height, lineHeight: lh, perLine, inside: r.left >= column.left - 0.5 && r.right <= column.right + 0.5,
            overflow: [...row.children].some((c) => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > r.right + 0.5),
            broken: brokenWords(row.querySelector(".everyset__ex")) };
        });
        const heads = [...document.querySelectorAll(".everyset__head")].map((h) => ({ text: h.textContent, broken: brokenWords(h),
          inside: h.getBoundingClientRect().right <= column.right + 0.5 }));
        return { lang: document.documentElement.lang, table: !!document.querySelector("#historyTable table"), lines, heads,
          groups: document.querySelectorAll("#historyTable section.everyset__group[aria-label] > h3").length,
          wide: document.documentElement.scrollWidth > innerWidth, column: column.width };
      }, { rows, lang, scale });
      const tag = `[${lang} ${width}px ${scale * 100}%]`;
      const all = m.lines.map((l) => l.text).join(" | ").replace(/\u00a0/g, " ");
      assert(!m.table && m.lines.length === 3 && m.groups === 2 && m.lang.startsWith(lang),
        `${tag} every set is one line under its session's head, with no table`, JSON.stringify({ table: m.table, lines: m.lines.length, groups: m.groups, lang: m.lang }));
      assert(expected[lang].every((piece) => all.includes(piece)) && all.includes("14 kg × 12"),
        `${tag} each set carries its set or warm-up marker, its figures and its RIR`, all);
      assert(m.heads.some((h) => h.text.includes("2025")) && m.heads.every((h) => h.text.includes("·")),
        `${tag} each head names its session's date (with the year when it is not this one) and its day`, JSON.stringify(m.heads.map((h) => h.text)));
      assert(m.lines.every((l) => l.inside && !l.overflow) && m.heads.every((h) => h.inside) && !m.wide,
        `${tag} nothing runs past the column or the page`, JSON.stringify(m.lines.filter((l) => !l.inside || l.overflow)));
      assert(m.lines.every((l) => !l.broken.length) && m.heads.every((h) => !h.broken.length),
        `${tag} names and heads wrap only between words`, JSON.stringify([...m.lines.flatMap((l) => l.broken), ...m.heads.flatMap((h) => h.broken)]));
      // Rows are as tall as their words need: every line of a row holds at least ten characters on average.
      assert(m.lines.every((l) => l.perLine.every((n) => n >= 10)),
        `${tag} no row is absurdly tall for what it says`, JSON.stringify(m.lines.map((l) => [Math.round(l.height), l.perLine.map((n) => Math.round(n))])));
    } finally {
      await context.close();
    }
  }
}

async function runMetricGridGeometryChecks(browser) {
  console.log("\nHistory metric grid: decimal and integer loads, EN/PT, 320/390px");
  for (const lang of ["en", "pt"]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    try {
      const page = await context.newPage();
      await page.goto(BASE, { waitUntil: "domcontentloaded" });
      await waitForApp(page);
      await installSeedProgram(page, { key: KEY, waitFor: waitForApp });
      const state = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
      const exercise = state.program[0];
      const log = [12.5, 125.5, 80].map((load, i) => metricLogRow(state.programMeta, exercise,
        { session: "metric-grid", date: "2026-03-03", set: i + 1, load, reps: 14, rir: 2 }));
      log.push(metricLogRow(state.programMeta, exercise, { session: "metric-overflow", date: "2026-03-02", set: 1, load: 999.5, reps: 999999999, rir: 2 }));
      await seedDurableState(page, { ...state, settings: { ...state.settings, lang }, log });
      await page.reload({ waitUntil: "domcontentloaded" });
      await waitForApp(page);
      await page.locator('nav [data-view="history"]').click();
      await page.locator('#sessions .session__open').first().click();
      await page.waitForFunction(() => !!document.querySelector('.session--read .histlift__sets') && !document.body.classList.contains('is-pushing'));
      for (const width of [390, 320]) for (const scale of [1, 2]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate(async scale => {
          document.documentElement.style.fontSize = `${scale * 100}%`;
          await document.fonts.ready;
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }, scale);
        const m = await page.evaluate(() => {
          const problems = [], values = [], tracks = [];
          const ledger = document.querySelector('.histlift__ledger');
          const port = (ledger || document.querySelector('.histlift')).getBoundingClientRect();
          if (port.left < 0 || port.right > innerWidth + 1) problems.push('ledger outside viewport');
          for (const grid of document.querySelectorAll('.histpage__cols .history-metric-grid, .histlift__sets .history-metric-grid')) {
            tracks.push([...grid.children].map(cell => cell.getBoundingClientRect().right));
            const boxes = [];
            for (const cell of grid.children) {
              const box = cell.getBoundingClientRect(), walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (!node.textContent.trim()) continue;
                const range = document.createRange(); range.selectNodeContents(node);
                const rects = [...range.getClientRects()].filter(r => r.width > 0);
                for (const r of rects) {
                  if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1)
                    problems.push(`cell spills: ${cell.textContent}`);
                  boxes.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, cell });
                }
                if (cell.closest('.histlift__sets') && rects.length !== 1) problems.push(`value wraps: ${node.textContent}`);
              }
              if (cell.dataset.historyMetricId) values.push(cell.dataset.metricValue);
            }
            for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
              const a = boxes[i], b = boxes[j];
              if (a.cell !== b.cell && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
                problems.push(`overlap: ${a.cell.textContent} / ${b.cell.textContent}`);
            }
          }
          if (tracks.some(row => row.some((right, i) => Math.abs(right - tracks[0][i]) > 1))) problems.push('headers and rows misaligned');
          if (ledger) {
            ledger.scrollLeft = ledger.scrollWidth;
            const end = ledger.querySelector('.histlift__sets .ledgerline:last-child .fx-col:last-child').getBoundingClientRect();
            if (end.right > port.right + 1 || end.left < port.left - 1) problems.push('last metric unreachable by scrolling');
            ledger.scrollLeft = 0;
          }
          return { problems, values, wide: document.documentElement.scrollWidth > innerWidth };
        });
        const tag = `${lang} ${width}px ${scale * 100}%`;
        assert(["12.5", "125.5", "80"].every(value => m.values.includes(value)), `${tag}: geometry includes decimal and integer source loads`, JSON.stringify(m));
        assert(!m.problems.length && !m.wide, `${tag}: History headers, loads, units and reps stay separate and whole`, JSON.stringify(m));
      }
      await page.locator('[data-history-back]').click();
      await page.waitForFunction(() => !!document.querySelector('#sessions .session__open') && !document.body.classList.contains('is-pushing'));
      await page.locator('#sessions [data-sess="metric-overflow"] .session__open').click();
      await page.waitForFunction(() => !!document.querySelector('.session--read .histlift__ledger') && !document.body.classList.contains('is-pushing'));
      const ledger = page.locator('.histlift__ledger');
      const overflow = await ledger.evaluate(el => {
        const cue = el.parentElement.querySelector('.histlift__overflow');
        return { scrolls: el.scrollWidth > el.clientWidth + 1, cue: !!cue && cue.getBoundingClientRect().height > 0 && getComputedStyle(cue).visibility !== 'hidden',
          text: cue?.textContent, width: el.clientWidth, content: el.scrollWidth };
      });
      assert(overflow.scrolls && overflow.cue && !!overflow.text, `${lang}: values that genuinely cannot fit have a visible overflow cue`, JSON.stringify(overflow));
      await ledger.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.querySelector('.histlift__ledger').scrollLeft > 0);
      assert(await ledger.evaluate(el => el.getAttribute('role') === 'region' && !!el.getAttribute('aria-label') && el.tabIndex === 0), `${lang}: last-resort scrolling is keyboard reachable and named`);
    } finally { await context.close(); }
  }
}

async function runCatalogMetricFitChecks(browser) {
  console.log("\nHistory catalog ledgers fit before horizontal scrolling");
  for (const key of ["history/session", "history/ramp-rows", "history/per-side-session", "history/metric-overflow"])
    for (const lang of ["en", "pt"]) for (const width of [320, 390, 430]) for (const text of ["normal", "text200"]) {
      if (key === "history/metric-overflow" && (width !== 390 || text !== "text200")) continue;
      if (process.env.HISTORY_METRIC_CASE && process.env.HISTORY_METRIC_CASE !== `${key}:${lang}:${width}:${text}`) continue;
      const opened = await openCatalogState(browser, key, width, lang, text, { height: 844, safe: { top: 0, bottom: 0 } });
      try {
        const read = await opened.page.evaluate(() => [...document.querySelectorAll('.histlift__ledger')].map(ledger => {
          const port = ledger.getBoundingClientRect(), problems = [], headers = [], edges = [];
          for (const row of ledger.querySelectorAll('.history-metric-grid')) {
            const cells = [...row.children], textBoxes = [];
            edges.push(cells.map(cell => cell.getBoundingClientRect().right));
            for (const cell of cells) {
              const box = cell.getBoundingClientRect(), walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (!node.textContent.trim()) continue;
                const range = document.createRange(); range.selectNodeContents(node);
                const rects = [...range.getClientRects()].filter(r => r.width > 0);
                for (const r of rects) {
                  if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) problems.push(`spill: ${cell.textContent}`);
                  textBoxes.push({ cell, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
                }
                if (cell.closest('.histlift__sets') && rects.length !== 1) problems.push(`wrapped value: ${node.textContent}`);
              }
              if (cell.closest('.histpage__cols')) headers.push({ text: cell.textContent, font: getComputedStyle(cell).fontSize, lines: box.height / parseFloat(getComputedStyle(cell).lineHeight) });
            }
            for (let i = 0; i < textBoxes.length; i++) for (let j = i + 1; j < textBoxes.length; j++) {
              const a = textBoxes[i], b = textBoxes[j];
              if (a.cell !== b.cell && Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1) problems.push('overlapping metric text');
            }
          }
          if (edges.some(row => row.some((right, i) => Math.abs(right - edges[0][i]) > 1))) problems.push('header/row alignment');
          const cue = ledger.parentElement.querySelector('.histlift__overflow');
          const last = ledger.querySelector('.histlift__sets .ledgerline:last-child .fx-col:last-child').getBoundingClientRect();
          return { name: ledger.getAttribute('aria-label'), width: ledger.clientWidth, content: ledger.scrollWidth,
            allVisible: ledger.scrollLeft === 0 && ledger.scrollWidth <= ledger.clientWidth + 1 && last.right <= port.right + 1,
            valueFont: getComputedStyle(ledger.querySelector('.histlift__sets .ledgerline__vals')).fontSize, cue: !!cue && cue.getBoundingClientRect().height > 0, headers, problems };
        }));
        const label = `${key} ${lang} ${width}px ${text}`;
        const mustFit = key !== "history/metric-overflow" && (text === "normal" || (width >= 390 && key !== "history/per-side-session"));
        assert(read.length > 0 && read.every(x => !x.problems.length), `${label}: no metric overlaps, clips or wraps and headers align`, JSON.stringify(read));
        assert(read.every(x => x.valueFont === (text === "text200" ? "36px" : "18px")), `${label}: values retain their enlarged text size`, JSON.stringify(read));
        if (width === 390 && text === "text200" && key !== "history/per-side-session" && key !== "history/metric-overflow") assert(read.every(x => x.headers.every(h => h.lines <= 2.05)), `${label}: headings fit in at most two lines`, JSON.stringify(read));
        if (mustFit) assert(read.every(x => x.allVisible), `${label}: every column including reps left is visible without scrolling`, JSON.stringify(read));
        if (key === "history/metric-overflow") assert(read.every(x => x.headers.every(h => h.lines <= 2.05)), `${label}: last-resort scrolling keeps whole-word headings on two lines`, JSON.stringify(read));
        if (key === "history/metric-overflow") assert(read.every(x => !x.allVisible && x.cue), `${label}: unavoidably wide values show a clear overflow cue`, JSON.stringify(read));
        console.log(`  layout ${label}: ${JSON.stringify(read)}`);
      } finally { await opened.context.close(); }
    }
}

async function runSummaryGeometryChecks(browser) {
  console.log("\nHistory summary tiles at accepted numeric boundaries");
  for (const width of [320, 390, 430]) for (const lang of ["en", "pt"]) for (const text of ["normal", "text200"]) {
    const label = `${width}px ${lang} ${text}`;
    const opened = await openCatalogState(browser, "history/metric-overflow", width, lang, text,
      { height: { 320: 568, 390: 844, 430: 932 }[width], safe: { top: 0, bottom: 0 } });
    try {
      const m = await opened.page.evaluate((lang) => {
        const totals = document.querySelector('.histpage__totals');
        const cells = [...totals.children], boxes = [], problems = [], frameProblems = [];
        const visibleBottom = Math.min(innerHeight, document.querySelector('nav').getBoundingClientRect().top);
        const figures = cells.map((cell, index) => {
          const bounds = cell.getBoundingClientRect();
          const value = cell.querySelector('b'), caption = cell.querySelector(':scope > span'), unit = value.querySelector('small');
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent.trim()) continue;
            const range = document.createRange(); range.selectNodeContents(node);
            for (const rect of range.getClientRects()) {
              if (rect.width <= 0 || rect.height <= 0) continue;
              const box = { index, text: node.textContent.trim(), left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
              boxes.push(box);
              if (rect.top < -0.5 || rect.bottom > visibleBottom + 0.5)
                frameProblems.push({ box, visibleBottom });
              if (rect.left < -0.5 || rect.right > innerWidth + 0.5 || rect.left < bounds.left - 0.5 || rect.right > bounds.right + 0.5)
                problems.push({ kind: 'clipped text', box, cell: { left: bounds.left, right: bounds.right } });
            }
          }
          return { value: value.textContent.trim(), caption: caption.textContent.trim(),
            valueFont: getComputedStyle(value).fontSize, captionFont: getComputedStyle(caption).fontSize,
            unitFont: unit ? getComputedStyle(unit).fontSize : null };
        });
        const overlaps = [];
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (across > 0.5 && down > 0.5) overlaps.push({ a, b });
        }
        const chars = [], badBreaks = [];
        const number = cells[1].querySelector('b');
        const textNodes = document.createTreeWalker(number, NodeFilter.SHOW_TEXT);
        for (let node = textNodes.nextNode(); node; node = textNodes.nextNode()) {
          for (let i = 0; i < node.textContent.length; i++) {
            if (!node.textContent[i].trim()) continue;
            const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
            const rect = range.getBoundingClientRect();
            chars.push({ char: node.textContent[i], top: rect.top, bottom: rect.bottom });
          }
        }
        const separator = lang === 'pt' ? '.' : ',';
        for (let i = 1; i < chars.length; i++) {
          const before = chars[i - 1], after = chars[i];
          const sameLine = Math.min(before.bottom, after.bottom) > Math.max(before.top, after.top) + 0.5;
          if (!sameLine && before.char !== separator) badBreaks.push({ before, after });
        }
        return { figures, problems, frameProblems, overlaps, badBreaks,
          pageWide: document.documentElement.scrollWidth > innerWidth + 1 };
      }, lang);
      console.log(`  ${label}: ${JSON.stringify(m)}`);
      // Owner rule (no volume): the summary says what the session was. One exercise, one set, and no zero record tile.
      assert(m.figures.length === 2 && m.figures[0].value === '1' && m.figures[1].value === '1'
        && !/999/.test(JSON.stringify(m.figures)),
        `${label}: the summary counts exercises and sets and never shows a weight total or a zero record count`, JSON.stringify(m));
      assert(!m.problems.length && !m.overlaps.length && !m.pageWide,
        `${label}: summary figures and labels never overlap or clip at the viewport or cell edge`, JSON.stringify(m));
      assert(!m.frameProblems.length,
        `${label}: catalog framing keeps every summary figure and label whole above navigation`, JSON.stringify(m));
      assert(!m.badBreaks.length,
        `${label}: the total breaks only after thousands separators and keeps its unit with the last group`, JSON.stringify(m));
      const scale = text === 'text200' ? 2 : 1;
      // --font-size-stat: 28px from 360px wide, 22px below it, and never under the 22px role at enlarged text.
      const stat = text === 'text200' || width < 360 ? 22 * scale : 28;
      assert(m.figures.every(figure => figure.valueFont === `${stat}px` && figure.captionFont === `${14 * scale}px`
        && (!figure.unitFont || figure.unitFont === `${14 * scale}px`)),
        `${label}: summary figures, captions and units retain their role sizes`, JSON.stringify(m));
    } finally { await opened.context.close(); }
  }
}

async function main() {
  const browser = await launchChromium();
  try {
    if (process.env.HISTORY_METRIC_CASE) {
      if (process.env.HISTORY_METRIC_CASE === "summary") await runSummaryGeometryChecks(browser);
      else if (process.env.HISTORY_METRIC_CASE === "overflow") await runMetricGridGeometryChecks(browser);
      else await runCatalogMetricFitChecks(browser);
      console.log(`history geometry: ${results.passed} passed, ${results.failed} failed`);
      process.exitCode = results.failed ? 1 : 0;
      return;
    }
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await clearState(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForApp(page);
    // History describes sessions against a program; a cleared device has none.
    await installSeedProgram(page, { key: KEY, waitFor: waitForApp });

    console.log("\nHistory index");
    await runHistoryIndexChecks(page, assert);
    console.log("\nHistory operability");
    await runHistoryOperabilityChecks(page, assert);
    console.log("\nCount forms (singular and plural, both languages)");
    await runCountFormChecks(page, assert);

    await context.close();
    await runHistoryHeadAtLargeText(browser);
    await runSessionPageBackChecks(browser);
    await runEverySetChecks(browser);
    await runMetricGridGeometryChecks(browser);
    await runCatalogMetricFitChecks(browser);
    await runSummaryGeometryChecks(browser);
  } finally {
    await browser.close();
  }

  console.log(`\nhistory: ${results.passed} passed, ${results.failed} failed`);
  process.exit(results.failed > 0 ? 1 : 0);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((err) => {
    console.error("history.mjs crashed:", err);
    process.exit(2);
  });
}
